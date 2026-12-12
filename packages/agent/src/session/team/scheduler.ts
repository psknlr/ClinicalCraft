/**
 * The team scheduler (docs/TEAM.md §2): one per session, in the session layer. A round wakes the members who
 * have something to do — an unread message, a task under way, a need they noticed — in a fixed order
 * (answering first, then work under way, then noticing; then the oldest message; then the stable staff id).
 * Each awakened member proposes at most one thing from their own view (`policy.ts`); a message is said aloud
 * and delivered to whoever can hear it; a world act goes through the action bus with the member's own body,
 * under a stable action id (a retried id returns the recorded result, and a completed id is never run again),
 * and its receipt is kept and shown to the member before the next round.
 *
 * Time: rounds are logical. A browser and a headless runner advance the team the same way — `run` after the
 * learner's own acts (autonomy `auto`), or one `step` at a time (autonomy `step`); waiting counts rounds, so a
 * colleague who does not answer is rerouted or escalated after a bounded wait. The world charges simulated
 * time for walking and acting, as it does for everyone.
 *
 * Knowledge: a member's view is built from what their body perceives in the world (`find` with their own
 * awareness), what was said to them and their own tasks. The scenario's hidden set-up (where an item really
 * is, who is on a break) reaches the policies only through the world.
 */
import {
  bodyControls,
  cameraPort,
  compareCount,
  countLedger,
  countSettled,
  countStatus,
  memberBody,
  normaliseStep,
  observeField,
  passingRequired,
  POSITION_TITLES,
  procedureFor,
  refOfBody,
  t,
  vocabularyStructures,
  type CaseDefinition,
  type CaseTeam,
  type Condition,
  type CountRecord,
  type FacilityDefinition,
  type FieldView,
  type ProcedureOp,
  type SessionState,
  type TeamInform,
  type TeamNeed,
  type TeamScenario,
} from "@clinicalcraft/core";
import { atOperatingTable, behaviorOf, PRIMARY_ACTOR, RANGES, type ActorState, type NavGoal, type WorldActionRequest, type WorldActionResult, type WorldRuntime } from "@clinicalcraft/world";
import type { EventMsg, TeamEvent } from "../../protocol.js";
import { lookupStaff } from "../../tools/consult-target.js";
import { positionWord } from "../../tools/position-words.js";
import { checkTaskScope, THEATRE_TASK_CONTROL } from "../../tools/scope.js";
import { scopeActorOf } from "../../tools/scope-actor.js";
import { COUNT_TOOL, type SurgicalCount } from "../count.js";
import { afterFieldWalk, afterOperate, followStep } from "./assistant.js";
import { askText } from "./asks.js";
import { countGivenUp, learnerAwaited, owedByLearner, readBackOwed } from "./awaits.js";
import { both, phrase, SURGEON_NAME, type Bilingual } from "./i18n.js";
import { afterStandIn, type StandInOutcome } from "./operator.js";
import { requestDone } from "./operator-asks.js";
import { planOf } from "./operator-plan.js";
import { afterAct, learnerCount, propose, type ColleagueView, type DeviceStep, type ItemSighting, type MemberView } from "./policy.js";
import { validTeamCheckpoint } from "./checkpoint.js";
import { TEAM_STATE_VERSION, type ActionReceipt, type FieldAsk, type KnownInform, type KnownNeed, type MemberId, type MemberState, type Observation, type Proposal, type SeenInjury, type SurgeonMode, type TaskPatch, type TeamAutonomy, type TeamCheckpoint, type TeamMessage, type TeamState, type TeamTask } from "./types.js";

/**
 * How a step in the operative field went (`TeamHost.operate`): the tool's outcome, with where the world points after a
 * refusal for reach, and the field's reason for a refusal in both languages, as the learner is told it (when the field
 * gives one: the member says it in their decline).
 */
export interface OperateOutcome {
  status: "completed" | "failed" | "cancelled";
  code?: string;
  message: string;
  hint?: NavGoal;
  reason?: Bilingual;
  /** Refused because the learner answered its approval Stop (the stand-in's call-out), not by a rule. */
  byLearner?: boolean;
}

/** What one round did: something said or done (`busy`), and whether the stand-in surgeon took a step of the operation. */
export interface RoundReport {
  busy: boolean;
  operated: boolean;
}

/** What the scheduler needs from the session. */
export interface TeamHost {
  /** The case, the facility and the session's state (the learner's place, the line-up: who is whose body). */
  readonly caseDef: CaseDefinition;
  readonly facility: FacilityDefinition | null;
  state(): SessionState;
  world(): WorldRuntime;
  act(request: WorldActionRequest, signal: AbortSignal): Promise<WorldActionResult>;
  /**
   * A member's step in the operative field: the `operate` tool through the team's caller, with the member's own body, the
   * step recorded with `ref` (the action id: carried out once) — in a turn of its own that always ends.
   */
  operate(member: MemberId, op: ProcedureOp, ref: string, signal: AbortSignal): Promise<OperateOutcome>;
  /**
   * A member's look at the operative field (`observe_field` through the team's caller, with their own body) — the
   * stand-in's look after the learner stopped it — in a turn of its own that always ends.
   */
  observe(member: MemberId, signal: AbortSignal): Promise<OperateOutcome>;
  /**
   * A step of the operation done through a device that offers it (the tower's gas, docs/TEAM.md §4.5): the world act with
   * the member's own body, its clinical effect through the team's caller, the step recorded with `ref` — in a turn of its
   * own that always ends.
   */
  deviceStep(request: WorldActionRequest, ref: string, signal: AbortSignal): Promise<WorldActionResult>;
  /** Has the field recorded a step with this ref (`ProcedureState.refs`)? */
  stepDone(ref: string): boolean;
  /** Simulated minute now. */
  clock(): number;
  phase(): string;
  locale: string;
  emit(msg: EventMsg): void;
  /** A member's line, as the learner hears it (`member`: who spoke — their body). */
  say(speaker: string, text: string, member?: MemberId): void;
  /**
   * Model-driven members (docs/CHARACTERS.md, `characters.engine: "llm"`): the member's move this round, decided by
   * their model from the legal moves (`rules` is the policy's own proposal). Absent: the rules decide.
   */
  decide?(member: MemberState, view: MemberView, rules: Proposal | null, signal: AbortSignal): Promise<Proposal | null>;
  /** Does a condition hold on the case record now (a count falls due; closure has begun)? */
  holds(cond: Condition): boolean;
  /** The session's surgical count (the one writer of the case's count record), or null. */
  count(): SurgicalCount | null;
  /** The case's count record now. */
  record(): CountRecord | undefined;
  /** A history item of the case (docs/TEAM.md §4.7): what the team calls it (its question) and its recorded answer. */
  history?(id: string): { question: Bilingual; answer: Bilingual } | null;
  /** What the team calls an intervention of the case. */
  interventionName?(id: string): Bilingual | null;
  /**
   * Record in the case that a history item's answer reached `to` through the team (the read-back confirmed): the
   * clinician in charge knows it now (engine `ask` with `via: "team"`). True when recorded.
   */
  relay?(history: string, to: MemberId): boolean;
}

/** Closure has begun (the count's hold is broken when this holds before the count is settled). */
const CLOSURE: Condition = { procedure: { closed: true } };

const TERMINAL = new Set(["done", "declined", "escalated"]);

/** The operating table's delegation tasks (`checkTaskScope` by control): what a colleague may be handed there. */
const TABLE_TASKS: readonly string[] = Object.keys(THEATRE_TASK_CONTROL);

/** The kinds of task whose steps are the operative field's (an act's id may be in the field's record before the team's). */
const FIELD_TASKS: ReadonlySet<TeamTask["kind"]> = new Set(["assist", "operate"]);

export class TeamScheduler {
  state: TeamState;
  autonomy: TeamAutonomy;
  surgeon: SurgeonMode = "learner";
  private readonly scenario: TeamScenario | null;
  private setUp = false;

  constructor(
    private readonly host: TeamHost,
    readonly config: CaseTeam,
    scenarioId: string | null,
    autonomy: TeamAutonomy = "auto",
  ) {
    this.scenario = scenarioId ? (config.scenarios.find((s) => s.id === scenarioId) ?? null) : null;
    this.autonomy = autonomy;
    const absent = new Set(this.scenario?.absent ?? []);
    // each member is their body (core `memberBody`): the learner's own member — the surgeon, or the place they hold — is
    // the learner's avatar; the surgeon, while the learner holds a place, the stand-in's; the chosen line-up's
    // assistants join the base team; the colleague whose place the learner holds is not in it (they stand by)
    const lineup = host.state().lineup;
    const added = lineup ? ((config.lineups ?? []).find((l) => l.id === lineup)?.members ?? []) : [];
    const member = (m: { staff: string; duties: readonly CaseTeam["members"][number]["duties"][number][] }, relief: boolean): MemberState => ({ id: this.body(m.staff), staff: m.staff, duties: [...m.duties], inbox: [], memory: [], relief, absent: absent.has(m.staff) });
    const members: MemberState[] = [...config.members.map((m) => member(m, false)), ...added.map((m) => member(m, false)), ...(this.scenario?.relief ?? []).map((m) => member(m, true))];
    this.state = { version: TEAM_STATE_VERSION, scenario: this.scenario?.id ?? null, lifecycle: "pending", round: 0, seq: 0, members, messages: [], receipts: [], tasks: [], claims: {}, completed: [], posted: [], extra: [] };
  }

  /* ---------------------------------------------------------------- */
  /* Checkpoint                                                        */
  /* ---------------------------------------------------------------- */

  /** The whole team state (JSON): round, inboxes, tasks, claims, receipts, completed action ids. */
  checkpoint(): TeamCheckpoint {
    // closure on an open count is the case record's (its unsafe progression): the team's record follows it
    if (this.state.count && (this.record()?.unsafe.length ?? 0) > 0) this.state.count.closedOnHold = true;
    return structuredClone({ format: "clinicalcraft-team@1" as const, state: this.state, autonomy: this.autonomy, surgeon: this.surgeon });
  }

  /**
   * Restore a checkpoint: outstanding work resumes; completed actions are never run again. The scenario is set up
   * in the world only if it was still pending when saved (the world restored with an active one already holds it).
   */
  restore(cp: TeamCheckpoint): void {
    const valid = validTeamCheckpoint(cp);
    if (!valid) throw new Error(`not a team checkpoint (clinicalcraft-team@1, state version ${TEAM_STATE_VERSION})`);
    this.state = structuredClone(valid.state);
    this.autonomy = valid.autonomy;
    this.surgeon = valid.surgeon;
    this.setUp = this.state.lifecycle !== "pending";
    this.catchUpIds();
  }

  /**
   * A team restored older than the field's and the world's record (saved before acts it went on to do: a crash in the
   * middle of `team run`) never gives an id out again for something else: its next ids come after every task id those
   * records hold (`team.<task>.<n>` refs and world results), so a new task never takes a lost one's acts for its own.
   */
  private catchUpIds(): void {
    const used = [...(this.host.state().procedure?.refs ?? []), ...this.host.world().snapshot().results.map((r) => r.actionId)];
    for (const id of used) {
      const n = /^team\.[a-z]+-(\d+)\./u.exec(id)?.[1];
      if (n !== undefined) this.state.seq = Math.max(this.state.seq, Number(n));
    }
  }

  /* ---------------------------------------------------------------- */
  /* Running                                                           */
  /* ---------------------------------------------------------------- */

  /** Does the team work now (its phases)? */
  active(): boolean {
    return this.autonomy !== "off" && this.config.phases.includes(this.host.phase());
  }

  /**
   * The scenario's set-up in the world (items moved) and its needs, once, when the team's phases begin. The count's
   * baseline is taken first — the items opened onto the field, by identity, before anything is moved — and a
   * documented transfer of the scenario is recorded in the count as it is set up.
   */
  private prepare(): void {
    if (!this.setUp) {
      this.setUp = true;
      const w = this.host.world();
      this.state.lifecycle = "active";
      const count = this.config.count;
      const counter = this.state.members.find((m) => m.duties.includes("count") && !m.relief)?.staff ?? this.circulator()?.staff ?? "surgeon";
      if (count) this.host.count()?.ensureBaseline(counter);
      if (count && !this.state.count) this.state.count = { item: count.item, baseline: this.record() ? countLedger(this.record()!).expected.length : 0, holds: 0 };
      const patient = w.find(PRIMARY_ACTOR, { kind: "patient", limit: 1 })[0]?.id ?? null;
      for (const item of this.scenario?.items ?? []) {
        const beside = item.beside === "patient" ? patient : `eq:${item.beside}`;
        if (beside) w.placeItem(`eq:${item.placement}`, beside, { ...(item.concealed ? { concealed: true } : {}), ...(item.inside ? { inside: true } : {}) });
        if (item.transfer) this.host.count()?.transfer(item.transfer.by ?? this.circulator()?.staff ?? counter, [`eq:${item.placement}`], t(item.transfer.to, "en"), t(item.transfer.reason, "en"));
      }
      this.state.setup = { round: this.state.round, at: this.host.clock(), worldVersion: w.version };
      this.host.emit({ type: "team_event", event: this.statusEvent() });
    }
    for (const need of this.scenario?.needs ?? []) {
      if (this.state.posted.includes(need.id)) continue;
      this.state.posted.push(need.id);
      const by = this.noticer(need);
      if (by) this.observe(by, "need", need.id, `${need.for} needs ${need.item}`);
    }
    this.prepareInforms();
  }

  /**
   * Information the scenario routes through the team (docs/TEAM.md §4.7): the member who holds it knows it from the
   * start (they learned it before: an `info` observation of the history item); the need is noticed once its `when`
   * holds (thrombolysis being considered), by the member who circulates (or `noticedBy`).
   */
  private prepareInforms(): void {
    const informs = this.scenario?.inform ?? [];
    if (!informs.length) return;
    for (const n of informs) {
      const holder = this.member(this.body(n.heldBy));
      if (holder && !holder.memory.some((o) => o.kind === "info" && o.ref === n.history)) this.observe(holder, "info", n.history, `holds ${n.history}`);
    }
    const posted = (this.state.informed ??= []);
    for (const n of informs) {
      if (posted.includes(n.id) || (n.when && !this.host.holds(n.when))) continue;
      posted.push(n.id);
      const by = n.noticedBy ? this.member(this.body(n.noticedBy)) : this.circulator();
      if (by) this.observe(by, "inform", n.id, `${n.for} needs ${n.history} (held by ${n.heldBy})`);
    }
  }

  /** Information needs a member noticed that no task of theirs covers yet. */
  private pendingInforms(m: MemberState): KnownInform[] {
    const noticed = new Set(m.memory.filter((o) => o.kind === "inform").map((o) => o.ref));
    return (this.scenario?.inform ?? [])
      .filter((n) => noticed.has(n.id) && !this.state.tasks.some((t) => t.owner === m.id && t.kind === "inform" && t.need === n.id))
      .map((n: TeamInform) => ({ need: n, forId: this.body(n.for), holderId: this.body(n.heldBy), noticedBy: m.id }));
  }

  /** Post a need now (a request made in the room: "I need a needle holder"). */
  postNeed(need: TeamNeed): void {
    if (this.state.posted.includes(need.id)) return;
    this.state.posted.push(need.id);
    if (this.state.lifecycle === "completed") this.state.lifecycle = "active";
    this.state.extra.push(structuredClone(need));
    const by = this.noticer(need);
    if (by) this.observe(by, "need", need.id, `${need.for} needs ${need.item}`);
  }

  /** The case's count record (the session's), if any. */
  private record(): CountRecord | undefined {
    return this.host.record();
  }

  /** The member who circulates (in the room, not on a break). */
  private circulator(): MemberState | undefined {
    return this.state.members.find((m) => m.duties.includes("circulate") && !m.relief && !m.absent);
  }

  private needs(): TeamNeed[] {
    return [...(this.scenario?.needs ?? []), ...this.state.extra];
  }

  private noticer(need: TeamNeed): MemberState | null {
    if (need.noticedBy) return this.member(this.body(need.noticedBy));
    return this.state.members.find((m) => m.duties.includes("circulate") && !m.relief && !m.absent) ?? null;
  }

  /**
   * Run rounds until the team is idle (no message said, no act done in a round) — `untilIdle`, which also ends after a
   * round in which the stand-in surgeon took a step of the operation: the operation goes on one step at a time, with the
   * team's clock and each act of the learner, never in one burst — or until every need is settled, or `maxRounds`. A run
   * until idle takes no round while the team holds for the learner (`heldForLearner`: what the stand-in waits on them for
   * is still theirs to give), whatever else of the team's is under way. A run until settled ends too as soon as the
   * stand-in waits on the learner playing their place (`awaitsLearner`), or information told to the learner waits for
   * their read-back (`readBackOwed`, §4.7): a run never plays the learner's part, nor lets a colleague's wait for them run
   * out. Returns the rounds run.
   */
  async run(signal: AbortSignal, opts: { maxRounds?: number; untilIdle?: boolean } = {}): Promise<number> {
    if (!this.active()) return 0;
    const max = opts.maxRounds ?? 40;
    const untilIdle = opts.untilIdle !== false;
    let n = 0;
    for (; n < max && !signal.aborted; n++) {
      if (untilIdle && this.heldForLearner()) break;
      const r = await this.round(signal);
      if (untilIdle && (!r.busy || r.operated)) {
        n++;
        break;
      }
      if (!untilIdle && (this.settled() || this.awaitsLearner() || readBackOwed(this.state, this.surgeon) !== null)) {
        n++;
        break;
      }
    }
    return n;
  }

  /**
   * Whether the team holds for the learner playing their place (learner mode; docs/TEAM.md §2, §4.5): what the stand-in
   * waits on them for is still theirs to give (`owedByLearner`: a line of its request, its stop or its word that it cannot
   * go on, unanswered; the count while it is theirs to say) and their own act has not given it — the field does not show
   * what its request asked of them done. A run until idle (after an act of the learner, a `resume`, a need, an ask or a
   * count of theirs) takes no round then: a round would only let the stand-in's wait for them run on, whatever else of
   * the team's is under way. The same rule as a text front-end's `runHeld` and the browser's team clock; their act that
   * does what was asked lets the round run, in which the stand-in sees it done and goes on. Observing: never.
   */
  heldForLearner(): boolean {
    if (!owedByLearner(this.state, this.surgeon)) return false;
    const task = learnerAwaited(this.state, this.surgeon);
    const req = task?.request;
    const operator = task ? this.member(task.owner) : null;
    return !(req?.field && req.to === PRIMARY_ACTOR && operator && requestDone(this.view(operator), req));
  }

  /**
   * The stand-in surgeon waits on the learner playing their place (learner mode): its request said to them — a camera, a
   * traction, a pass —, its stop after their Stop, or its word that it cannot go on, open; or the closure, while the count
   * it waits for is the learner's to say.
   */
  awaitsLearner(): boolean {
    return learnerAwaited(this.state, this.surgeon) !== null;
  }

  /**
   * Something was set in motion, and all of it ended: every posted need's supply task, every information need's task, the
   * count once due, and the work in the operative field (`assist`, `operate` tasks: the stand-in's operation too) — one
   * waiting only on the learner is theirs to end (a read-back of theirs awaiting their confirmation; the stand-in's
   * request to them, or its stop, awaiting their answer or their step), so a `team run` stops there for the learner to
   * answer.
   */
  settled(): boolean {
    const posted = this.state.posted;
    const informed = this.state.informed ?? [];
    const ledger = this.state.count;
    const needsDone = posted.every((need) => this.state.tasks.some((t) => t.kind === "supply" && t.need === need && TERMINAL.has(t.status)));
    const informsDone = informed.every((need) => this.state.tasks.some((t) => t.kind === "inform" && t.need === need && TERMINAL.has(t.status)));
    const countDone = !ledger || ledger.dueRound === undefined || ledger.settledRound !== undefined;
    const field = this.state.tasks.filter((t) => FIELD_TASKS.has(t.kind));
    const learner = this.surgeon === "learner";
    const theirs = (t: TeamTask) => learner && ((t.status === "asked" && t.initiator === PRIMARY_ACTOR) || (t.kind === "operate" && t.request?.to === PRIMARY_ACTOR));
    const fieldDone = field.every((t) => TERMINAL.has(t.status) || theirs(t));
    return (posted.length > 0 || informed.length > 0 || ledger?.dueRound !== undefined || field.length > 0) && needsDone && informsDone && countDone && fieldDone;
  }

  /**
   * Could anything set the team to work now: a scenario assigned, a count to keep, or something asked of it — a need
   * posted, information to get to someone, anything said or under way in the team (a request about the operative field:
   * `team ask`) —; the stand-in surgeon's operation while the learner holds a place; a colleague holding the camera, who
   * follows the work. Nothing of these: the case played alone is as it was without a team (no round).
   */
  hasWork(): boolean {
    if (this.state.scenario !== null || !!this.config.count || this.state.posted.length > 0 || (this.state.informed?.length ?? 0) > 0) return true;
    if (this.state.messages.length > 0 || this.state.tasks.length > 0 || this.state.members.some((m) => this.isOperator(m))) return true;
    const procedure = this.host.state().procedure;
    return !!procedure && !!cameraPort(procedure)?.holder;
  }

  /**
   * One round: each awakened member proposes and carries out at most one thing. Reports whether something was said or
   * done, and whether the stand-in surgeon took a step of the operation (in the field, or through a device).
   */
  async round(signal: AbortSignal): Promise<RoundReport> {
    if (!this.active()) return { busy: false, operated: false };
    this.prepare();
    this.watchCount();
    this.syncSteps();
    let busy = false;
    let operated = false;
    for (const member of this.order()) {
      if (signal.aborted) break;
      // the member who circulates, posted outside the team's room (the ED nurse at the station), comes to it first
      if (this.outside(member)) {
        busy = (await this.join(member, signal)) || busy;
        continue;
      }
      const view = this.view(member);
      const rules = propose(view);
      const p = this.host.decide ? await this.host.decide(member, view, rules, signal) : rules;
      if (!p) continue;
      const did = await this.carryOut(member, p, signal);
      busy = did || busy;
      if (did && this.isOperator(member) && (p.kind === "operate" || (p.kind === "act" && p.ref !== undefined))) operated = true;
    }
    this.state.round++;
    if (this.state.lifecycle === "active" && this.settled()) this.state.lifecycle = "completed";
    this.host.emit({ type: "team_event", event: this.statusEvent() });
    return { busy, operated };
  }

  /** The stand-in surgeon: the surgeon member with a member of staff's body (while the learner holds a place). */
  private isOperator(m: MemberState): boolean {
    return m.duties.includes("surgeon") && m.id.startsWith("staff:");
  }

  /** The scheduler's status: the round, the pace, who answers as the surgeon, and the learner's place and line-up (when chosen). */
  statusEvent(): Extract<TeamEvent, { kind: "status" }> {
    const s = this.host.state();
    return { kind: "status", round: this.state.round, autonomy: this.autonomy, surgeon: this.surgeon, ...(s.seat ? { seat: s.seat } : {}), ...(s.lineup ? { lineup: s.lineup } : {}) };
  }

  /** A member who circulates whose body is outside the team's room (not a relief colleague, not on a break). */
  private outside(member: MemberState): boolean {
    if (!member.duties.includes("circulate") || member.relief || member.absent) return false;
    const room = this.host.world().actor(member.id)?.room;
    return room !== this.config.room;
  }

  /**
   * Walk to the team's room, under a stable action id (`team.join.<staff>.<n>`), with a receipt like any act. True when
   * the walk was done (a refused walk is tried again in a later round, not again and again in this one).
   */
  private async join(member: MemberState, signal: AbortSignal): Promise<boolean> {
    const n = this.state.receipts.filter((r) => r.actor === member.id && r.task === "join").length + 1;
    const actionId = `team.join.${member.staff}.${n}`;
    const w = this.host.world();
    let r: WorldActionResult | null = this.state.completed.includes(actionId) ? w.feedback(actionId) : null;
    r ??= await this.host.act({ actionId, actorId: member.id, operation: "navigate", goal: { kind: "room", id: this.config.room }, onBehalfOf: member.id }, signal);
    if (r.status === "completed" && !this.state.completed.includes(actionId)) this.state.completed.push(actionId);
    const receipt: ActionReceipt = {
      id: actionId,
      actor: member.id,
      operation: "navigate",
      target: `room:${this.config.room}`,
      initiator: member.id,
      outcome: r.status === "completed" ? "completed" : r.status === "cancelled" ? "cancelled" : "failed",
      ...(r.errorCode ? { code: r.errorCode } : {}),
      message: r.message.split("\n")[0] ?? "",
      worldVersion: w.version,
      at: this.host.clock(),
      ...(r.elapsedSeconds ? { seconds: r.elapsedSeconds } : {}),
      round: this.state.round,
      task: "join",
    };
    this.state.receipts.push(receipt);
    this.observe(member, "receipt", receipt.id, `navigate ${receipt.outcome}`);
    this.host.emit({ type: "team_event", event: { kind: "receipt", receipt: structuredClone(receipt) } });
    return r.status === "completed";
  }

  /** The count's timing: when it fell due; closure on an open count (read from the case's count record: its unsafe progression). */
  private watchCount(): void {
    const ledger = this.state.count;
    const count = this.config.count;
    if (!ledger || !count) return;
    if (ledger.dueRound === undefined && this.host.holds(count.when)) ledger.dueRound = this.state.round;
    if (!ledger.closedOnHold && ((this.record()?.unsafe.length ?? 0) > 0 || (ledger.detectedRound !== undefined && ledger.settledRound === undefined && this.host.holds(CLOSURE)))) ledger.closedOnHold = true;
  }

  /**
   * What was said goes into the case's count record first — a count (the ids, at its stage, by who counted), an
   * escalation (by who raised it), an item set aside off the field — then the team's timing follows: a hold asked
   * for, the count settled. The outcome is the record's status, never the team's say-so.
   */
  private noteCount(m: TeamMessage): void {
    const ledger = this.state.count;
    const count = this.host.count();
    if (!ledger || !count) return;
    const staff = this.member(m.from)?.staff ?? count.staffOf(m.from);
    const surgeon = this.surgeonBody();
    // a count is the word of whoever counted: a reply that repeats the count it answers (a hold read back, an escalation
    // acknowledged, a read-back confirmed) records nothing
    if (m.about.ids && m.about.stage && !this.repeatsCount(m)) count.record({ op: "count", ids: m.about.ids, staff, stage: m.about.stage });
    if (m.about.setAside?.length) count.transfer(staff, m.about.setAside, "set aside off the field", "not in this count");
    if (m.kind === "escalate" && m.about.count !== undefined) count.record({ op: "escalate", staff, to: m.to === surgeon ? "surgeon" : (this.member(m.to)?.staff ?? m.to), reason: m.text.en });
    if (m.kind === "request" && m.about.hold) {
      ledger.holds++;
      ledger.detectedRound ??= this.state.round;
      return;
    }
    if (m.to !== surgeon || m.about.count === undefined || m.about.of === undefined || ledger.settledRound !== undefined) return;
    if (m.kind !== "report" && m.kind !== "escalate") return;
    const status = countStatus(this.record());
    ledger.outcome = status === "correct" ? "correct" : status === "reconciled" ? "reconciled" : "unresolved";
    ledger.settledRound = this.state.round;
  }

  /**
   * A reply that repeats the count of the message it answers — the same items at the same stage (a read-back, an
   * acknowledgement, a confirmation carry what they answer) —, never a count of its own: a recount, or a count asked of
   * someone, answers a message that carried none.
   */
  private repeatsCount(m: TeamMessage): boolean {
    const answered = m.replyTo ? this.state.messages.find((x) => x.id === m.replyTo) : undefined;
    const ids = answered?.about.ids;
    return !!ids && answered!.about.stage === m.about.stage && ids.length === m.about.ids?.length && ids.every((id, i) => m.about.ids![i] === id);
  }

  /**
   * Awake members in order: answering, then work under way, then noticing — a need, the count due, the work to follow
   * with the camera they hold; oldest message; stable id.
   */
  private order(): MemberState[] {
    const following = this.following();
    const rank = (m: MemberState): [number, number, string] => {
      const unread = m.inbox.map((id) => this.state.messages.findIndex((x) => x.id === id)).filter((i) => i >= 0);
      if (unread.length) return [0, Math.min(...unread), m.id];
      if (this.state.tasks.some((t) => t.owner === m.id && !TERMINAL.has(t.status))) return [1, 0, m.id];
      // the stand-in surgeon with an operation to begin notices it (its plan task is made then)
      if (this.pendingNeeds(m).length || this.pendingInforms(m).length || this.countDue(m) || following(m) || (this.isOperator(m) && !this.state.tasks.some((t) => t.owner === m.id && t.kind === "operate"))) return [2, 0, m.id];
      return [3, 0, m.id];
    };
    return this.state.members
      .filter((m) => !m.absent && !(m.id === PRIMARY_ACTOR && this.surgeon === "learner"))
      .map((m) => ({ m, r: rank(m) }))
      .filter((x) => x.r[0] < 3)
      .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || (a.r[2] < b.r[2] ? -1 : a.r[2] > b.r[2] ? 1 : 0))
      .map((x) => x.m);
  }

  /** The count is due and this member counts and has not counted yet. */
  private countDue(m: MemberState): boolean {
    return m.duties.includes("count") && this.state.count?.dueRound !== undefined && !this.state.tasks.some((t) => t.owner === m.id && t.kind === "count");
  }

  /**
   * Who holds the camera with the work to follow (`followStep`, the same rule their policy follows: the field as the
   * record has it now and their own tasks) — read once a round, and only while a colleague holds the camera port and
   * the work has a region.
   */
  private following(): (m: MemberState) => boolean {
    const c = this.host.caseDef;
    const s = this.host.state();
    const def = procedureFor(c, s);
    const procedure = s.procedure;
    if (!def || !procedure || !procedure.working || !cameraPort(procedure)?.holder) return () => false;
    let field: FieldView | null = null;
    return (m) => {
      const ref = refOfBody(c, s, m.id);
      if (typeof ref !== "string" || ref !== cameraPort(procedure)?.holder) return false;
      field ??= observeField(def, procedure);
      return followStep(field, ref, this.state.tasks.filter((t) => t.owner === m.id)) !== null;
    };
  }

  /** Needs a member noticed that no task of theirs covers yet. */
  private pendingNeeds(m: MemberState): KnownNeed[] {
    const noticed = new Set(m.memory.filter((o) => o.kind === "need").map((o) => o.ref));
    return this.needs()
      .filter((n) => noticed.has(n.id) && !this.state.tasks.some((t) => t.owner === m.id && t.need === n.id))
      .map((n) => ({ need: n, forId: this.body(n.for), noticedBy: m.id }));
  }

  /* ---------------------------------------------------------------- */
  /* Carrying out a proposal                                           */
  /* ---------------------------------------------------------------- */

  private async carryOut(member: MemberState, p: Proposal, signal: AbortSignal): Promise<boolean> {
    if (p.kind === "update") {
      // taking a message in or changing one's own task is progress too (the next round has more to do)
      this.apply(member, p.patch);
      return p.patch.length > 0;
    }
    if (p.kind === "say") {
      this.apply(member, p.patch ?? []);
      this.send(member, p);
      return true;
    }
    if (p.kind === "operate") return this.carryOutStep(member, p, signal);
    if (p.kind === "observe") return this.carryOutLook(member, p, signal);
    // a world act, under a stable id: never twice, and a retry returns the recorded result
    this.apply(member, p.patch ?? []);
    const task = this.task(p.task);
    if (!task) return false;
    const actionId = `team.${task.id}.${task.acts + 1}`;
    const w = this.host.world();
    const request: WorldActionRequest = { actionId, actorId: member.id, operation: p.operation, ...(p.targetId ? { targetId: p.targetId } : {}), ...(p.goal ? { goal: p.goal } : {}), ...(p.parameters ? { parameters: p.parameters } : {}), onBehalfOf: task.initiator };
    // a step of the operation through a device (`ref`): never again once the field recorded it
    const stepped = p.ref !== undefined && this.host.stepDone(p.ref);
    let r: WorldActionResult | null = this.state.completed.includes(actionId) ? w.feedback(actionId) : stepped ? { actionId, status: "completed", message: "", worldVersion: w.version, events: [] } : null;
    if (!r) r = p.ref !== undefined ? await this.host.deviceStep(request, p.ref, signal) : await this.host.act(request, signal);
    task.acts++;
    if (r.status === "completed" && !this.state.completed.includes(actionId)) this.state.completed.push(actionId);
    const receipt: ActionReceipt = {
      id: actionId,
      actor: member.id,
      operation: p.operation,
      ...(p.targetId ? { target: p.targetId } : {}),
      ...(p.recipient ? { recipient: p.recipient } : {}),
      initiator: task.initiator,
      outcome: r.status === "completed" ? "completed" : r.status === "cancelled" ? "cancelled" : "failed",
      ...(r.errorCode ? { code: r.errorCode } : {}),
      message: r.message.split("\n")[0] ?? "",
      worldVersion: w.version,
      at: this.host.clock(),
      ...(r.elapsedSeconds ? { seconds: r.elapsedSeconds } : {}),
      round: this.state.round,
      task: task.id,
    };
    this.state.receipts.push(receipt);
    this.observe(member, "receipt", receipt.id, `${receipt.operation} ${receipt.outcome}`);
    this.host.emit({ type: "team_event", event: { kind: "receipt", receipt: structuredClone(receipt) } });
    // the member inspects the receipt at once: a hand-over done is reported; a refusal they cannot fix is said (a field
    // task's walk to the table, in its own words)
    // a search's finds: the items it brought to light (its `entity.concealed` events)
    const found = p.operation === "search" ? r.events.flatMap((e) => (e.type === "entity.concealed" && !e.concealed ? [e.entityId] : [])) : undefined;
    const outcome = { status: r.status, ...(r.errorCode ? { code: r.errorCode } : {}), message: r.message, operation: p.operation, ...(r.hint?.goal ? { hint: r.hint.goal } : {}), ...(found ? { found } : {}) };
    // (a device's step of the operation — the gas — is never a call-out: a denial of it is a rule's, never the learner's Stop)
    const follow =
      task.kind === "assist"
        ? afterFieldWalk(this.view(member), task, outcome)
        : task.kind === "operate"
          ? afterStandIn(this.view(member), task, { ...outcome, ...(p.ref !== undefined ? { ref: p.ref } : {}), ...(p.goal ? { goal: p.goal } : {}) })
          : afterAct(this.view(member), task, outcome);
    if (follow && follow.kind === "say") {
      this.apply(member, follow.patch ?? []);
      this.send(member, follow);
    } else if (follow?.kind === "update") this.apply(member, follow.patch);
    this.emitTask(task);
    return true;
  }

  /**
   * A step in the operative field, under a stable action id (`team.<task>.<n>`, the step's `ref` in the field's record):
   * carried out once — an id the record or the team holds as done is never run again —, through the member's own body
   * (`TeamHost.operate`); its receipt is kept and shown to the member, who inspects the outcome at once (`afterOperate`).
   */
  private async carryOutStep(member: MemberState, p: Extract<Proposal, { kind: "operate" }>, signal: AbortSignal): Promise<boolean> {
    this.apply(member, p.patch ?? []);
    const task = this.task(p.task);
    if (!task) return false;
    this.syncSteps();
    const actionId = `team.${task.id}.${task.acts + 1}`;
    // the field records the step with its plan step's ref (the stand-in's `standin:<k>…`), else with the action id
    const ref = p.ref ?? actionId;
    const done = this.state.completed.includes(actionId) || this.host.stepDone(ref);
    const r: OperateOutcome = done ? { status: "completed", message: "" } : await this.host.operate(member.id, p.op, ref, signal);
    task.acts++;
    if (r.status === "completed" && !this.state.completed.includes(actionId)) this.state.completed.push(actionId);
    const op = p.op;
    const target: string | undefined = "port" in op ? op.port : "instrument" in op ? op.instrument : undefined;
    const receipt: ActionReceipt = {
      id: actionId,
      actor: member.id,
      operation: "operate",
      step: op.op,
      ...(target ? { target } : {}),
      initiator: task.initiator,
      outcome: r.status,
      ...(r.code ? { code: r.code } : {}),
      message: r.message.split("\n")[0] ?? "",
      // why it was refused, as the learner is told it (the team window's "could not: clip (…)")
      ...(r.status !== "completed" && r.reason ? { reason: structuredClone(r.reason) } : {}),
      ...(r.status !== "completed" && r.byLearner ? { byLearner: true } : {}),
      worldVersion: this.host.world().version,
      at: this.host.clock(),
      round: this.state.round,
      task: task.id,
    };
    this.state.receipts.push(receipt);
    this.observe(member, "receipt", receipt.id, `${op.op} ${receipt.outcome}`);
    this.host.emit({ type: "team_event", event: { kind: "receipt", receipt: structuredClone(receipt) } });
    const view = this.view(member);
    const follow = task.kind === "operate" ? afterStandIn(view, task, { ...r, ref } satisfies StandInOutcome) : afterOperate(view, task, { ...r, op });
    if (follow?.kind === "say") {
      this.apply(member, follow.patch ?? []);
      this.send(member, follow);
    } else if (follow?.kind === "update") this.apply(member, follow.patch);
    this.emitTask(task);
    return true;
  }

  /** A member's look at the field (`observe_field`, the team's caller), under the task's next action id: its receipt kept. */
  private async carryOutLook(member: MemberState, p: Extract<Proposal, { kind: "observe" }>, signal: AbortSignal): Promise<boolean> {
    this.apply(member, p.patch ?? []);
    const task = this.task(p.task);
    if (!task) return false;
    const actionId = `team.${task.id}.${task.acts + 1}`;
    const r = this.state.completed.includes(actionId) ? ({ status: "completed", message: "" } as OperateOutcome) : await this.host.observe(member.id, signal);
    task.acts++;
    if (r.status === "completed" && !this.state.completed.includes(actionId)) this.state.completed.push(actionId);
    const receipt: ActionReceipt = {
      id: actionId,
      actor: member.id,
      operation: "observe_field",
      initiator: task.initiator,
      outcome: r.status,
      ...(r.code ? { code: r.code } : {}),
      message: r.message.split("\n")[0] ?? "",
      worldVersion: this.host.world().version,
      at: this.host.clock(),
      round: this.state.round,
      task: task.id,
    };
    this.state.receipts.push(receipt);
    this.observe(member, "receipt", receipt.id, `observe_field ${receipt.outcome}`);
    this.host.emit({ type: "team_event", event: { kind: "receipt", receipt: structuredClone(receipt) } });
    this.emitTask(task);
    return true;
  }

  /**
   * The team's record catching up with the field's and the world's (exactly once across a save): an action id of a
   * field task's that the field recorded as a step's `ref`, or the world as a result, is that act done — its counter moves
   * past it, so the next act never takes its id and nothing is done twice. What the field cannot show once it is done is
   * taken from the record too: a pass task with a step recorded has passed (the instrument may be in already), a letting
   * go with a step recorded was said.
   */
  private syncSteps(): void {
    const w = this.host.world();
    for (const task of this.state.tasks) {
      if (!FIELD_TASKS.has(task.kind)) continue;
      for (;;) {
        const next = `team.${task.id}.${task.acts + 1}`;
        const stepped = this.host.stepDone(next);
        if (!stepped && !w.feedback(next)) break;
        task.acts++;
        if (!this.state.completed.includes(next) && (stepped || w.feedback(next)?.status === "completed")) this.state.completed.push(next);
        if (stepped && task.kind === "assist" && task.field?.op === "pass") task.step = "passed";
        if (stepped && task.kind === "assist" && task.field?.op === "release") task.step ??= "announced";
      }
    }
  }

  /** Say a message: recorded, delivered to whoever can hear it, heard by the learner as the member's line. */
  private send(member: MemberState, p: Extract<Proposal, { kind: "say" }>): void {
    const to = this.member(p.to);
    const w = this.host.world();
    const sameRoom = (id: MemberId) => w.actor(id)?.room === this.config.room;
    // in the room aloud; a relief colleague by phone; the surgeon at the table (observer mode: the simulated surgeon)
    // an escalation reaches the person it is raised to wherever they are (they are called)
    const delivered = to ? !to.absent && (to.relief || sameRoom(to.id) || p.message.kind === "escalate") : p.to === PRIMARY_ACTOR;
    const id = `msg-${++this.state.seq}`;
    const message: TeamMessage = {
      id,
      ...p.message,
      from: member.id,
      to: p.to,
      room: this.config.room,
      patient: w.patientPlace() ? (w.find(PRIMARY_ACTOR, { kind: "patient", limit: 1 })[0]?.id ?? null) : null,
      at: this.host.clock(),
      round: this.state.round,
      delivered,
      read: false,
    };
    // check-back bookkeeping on the request a read-back or a confirmation answers: a read-back counts only from the
    // person the request was said to, about the same item for the same person
    const req = p.message.replyTo ? this.state.messages.find((m) => m.id === p.message.replyTo) : undefined;
    if (req && message.kind === "readback" && req.to === member.id && (message.about.item ?? null) === (req.about.item ?? null) && (message.about.for ?? null) === (req.about.for ?? null)) req.readBack = true;
    if (req && message.kind === "confirm") {
      const original = this.state.messages.find((m) => m.thread === message.thread && m.kind === "request");
      if (original) original.verified = true;
    }
    this.state.messages.push(message);
    this.noteCount(message);
    if (delivered && to) to.inbox.push(id);
    if (delivered && to) this.observe(to, "message", id, `${message.kind} from ${member.id}`);
    this.host.emit({ type: "team_event", event: { kind: "message", message: structuredClone(message) } });
    this.host.say(this.displayName(member.id), t(message.text, this.host.locale), member.id);
  }

  private apply(member: MemberState, patches: readonly TaskPatch[]): void {
    for (const patch of patches) {
      if ("create" in patch) {
        if (!this.state.tasks.some((t) => t.id === patch.create.id)) {
          this.state.tasks.push(structuredClone(patch.create));
          this.emitTask(this.state.tasks.at(-1)!);
        }
      } else if ("claim" in patch) {
        // two tasks never carry one item: the first claim holds
        if (!this.state.claims[patch.claim]) this.state.claims[patch.claim] = patch.task;
      } else if ("release" in patch) {
        delete this.state.claims[patch.release];
      } else if ("read" in patch) {
        const m = this.state.messages.find((x) => x.id === patch.read);
        if (m) m.read = true;
        member.inbox = member.inbox.filter((x) => x !== patch.read);
      } else {
        const task = this.task(patch.id);
        if (task) {
          Object.assign(task, patch.set);
          // information read back and confirmed: recorded in the case as known to the person (once), at that minute
          if (task.kind === "inform" && task.status === "done" && task.verified && !task.relayed) {
            const at = this.host.clock();
            if (this.host.relay?.(task.item, task.for)) task.relayed = { at, round: this.state.round };
          }
          this.emitTask(task);
        }
      }
    }
  }

  /* ---------------------------------------------------------------- */
  /* Learner as the surgeon                                            */
  /* ---------------------------------------------------------------- */

  /**
   * The surgeon (the learner) answers a message said to them — a read-back, a confirmation or a decline, recorded
   * like any member's: in their own words (`text`), else a confirmation says "Yes — go ahead.", a decline "No — not
   * now.", anything else repeats what it answers. A message said to someone else is theirs to answer (refused:
   * `notYours`); observing, nothing is answered (`observer`). A read-back is about what it names: an instrument named
   * (`item`, or in its words) other than the one asked for reads back nothing — the request is not read back, and the
   * sender asks again.
   */
  reply(messageId: string, kind: TeamMessage["kind"], text?: string, item?: string): { message: TeamMessage } | { refused: "unknown" } | { refused: "notYours"; to: MemberId } | { refused: "observer" } {
    // observing: the learner's part is played for them (the simulated surgeon answers)
    if (this.surgeon === "simulated") return { refused: "observer" };
    const to = this.state.messages.find((m) => m.id === messageId);
    if (!to) return { refused: "unknown" };
    if (to.to !== PRIMARY_ACTOR) return { refused: "notYours", to: to.to };
    const surgeon = this.learnerMember();
    // the learner's own words; without them a confirmation or a decline says so ("Yes — go ahead."), anything else repeats what it answers
    const said: Bilingual = text ? { en: text, "zh-CN": text } : kind === "confirm" ? phrase("reply.confirm") : kind === "decline" ? phrase("reply.decline") : to.text;
    // the reply is about the same thing (item, person); a count — its items, what was set aside — is only ever the counter's to report
    const { count: _count, of: _of, ids: _ids, stage: _stage, setAside: _setAside, ...about } = to.about;
    const named = item?.trim() || (text ? this.itemNamedIn(text) : null);
    if (named) about.item = named;
    this.send(surgeon, { kind: "say", to: to.from, message: { thread: to.thread, kind, text: said, about, evidence: [], replyTo: to.id } });
    to.read = true;
    return { message: this.state.messages.at(-1)! };
  }

  /** The learner's own member: the surgeon while they operate, the place's member while they hold one. */
  private learnerMember(): MemberState {
    return this.member(PRIMARY_ACTOR) ?? ({ id: PRIMARY_ACTOR, staff: "surgeon", duties: ["surgeon"], inbox: [], memory: [], relief: false, absent: false } satisfies MemberState);
  }

  /**
   * The learner asks a member of the team for something in the operative field (`team ask`): said aloud as a request
   * from the learner's own member (`about.field`), in both languages; the member reads it back, the learner confirms it
   * (`reply`), the member acts and reports — or declines at once, saying why. Refused: observing, nobody of that name in
   * the team (`to`: their staff id, `staff:<id>`, their name or the position they hold in words — several equally named:
   * `ambiguous`), the learner's own member, one away this encounter, the one who operates (the stand-in: the learner
   * answers what it asks, and its stop, with `reply`), one who is not in the team's room now (a relief colleague is called
   * by phone: asked all the same).
   */
  ask(to: string, field: FieldAsk): { message: TeamMessage } | { refused: "observer" } | { refused: "unknown" | "self" | "absent" | "operator" | "away"; to: string } | { refused: "ambiguous"; to: string; who: string[] } {
    if (this.surgeon === "simulated") return { refused: "observer" };
    const named = this.memberNamed(to);
    if (named && "ambiguous" in named) return { refused: "ambiguous", to, who: named.ambiguous };
    const target = named;
    if (!target) return { refused: "unknown", to };
    if (target.id === PRIMARY_ACTOR) return { refused: "self", to: target.id };
    if (target.absent) return { refused: "absent", to: target.id };
    if (target.id === this.surgeonBody()) return { refused: "operator", to: target.id };
    // said aloud in the room: one who is not there would never hear it (the same rule `send` delivers by)
    if (!target.relief && this.host.world().actor(target.id)?.room !== this.config.room) return { refused: "away", to: target.id };
    const me = this.learnerMember();
    const v = this.view(me);
    if (this.state.lifecycle === "completed") this.state.lifecycle = "active";
    this.send(me, { kind: "say", to: target.id, message: { thread: v.newId("thread"), kind: "request", text: askText(v, field, target.id), about: { field: structuredClone(field) }, evidence: [] } });
    return { message: this.state.messages.at(-1)! };
  }

  /**
   * The learner who holds the count says it (`team count`): exactly what the simulated counter's policy would say in
   * their place (`learnerCount`), from the same `CountView` — a recount asked of them, else the count once due — and the
   * items are the view's, what the team in the room can account for: never typed. Refused: observing, no count kept, the
   * count not theirs (`counters`: whose it is); nothing to count now — the count not due yet (`notDue`), said already
   * with no recount asked for (`said`), given up on them by the stand-in and asked of a colleague (`givenUp`), or the
   * operation closed (`closed`).
   */
  count(): { message: TeamMessage } | { refused: "observer" | "none" | "notDue" | "said" | "givenUp" | "closed" } | { refused: "notYours"; counters: MemberId[] } {
    if (this.surgeon === "simulated") return { refused: "observer" };
    if (!this.config.count || !this.host.count() || !this.record()) return { refused: "none" };
    const me = this.learnerMember();
    if (!me.duties.includes("count")) return { refused: "notYours", counters: this.state.members.filter((m) => m.duties.includes("count") && !m.absent).map((m) => m.id) };
    if (this.host.state().procedure?.closed) return { refused: "closed" };
    if (countGivenUp(this.state)) return { refused: "givenUp" };
    this.prepare();
    this.watchCount();
    const p = learnerCount(this.view(me));
    if (!p || p.kind !== "say") return { refused: this.state.count?.dueRound !== undefined && this.state.tasks.some((t) => t.owner === me.id && t.kind === "count") ? "said" : "notDue" };
    this.apply(me, p.patch ?? []);
    this.send(me, p);
    return { message: this.state.messages.at(-1)! };
  }

  /**
   * The member a learner names (`team ask {to}`): by staff id, as the facility names them, or by body (the stand-in is the
   * surgeon member's body); else by name or by a position in words — "Dr Abe", "first assistant", "一助", "扶镜手" —
   * through the one resolver every front-end shares (`lookupStaff`); several equally named: which ones.
   */
  private memberNamed(to: string): MemberState | { ambiguous: string[] } | null {
    const ref = to.replace(/^staff:/u, "");
    const direct = this.state.members.find((m) => m.id === to || m.id === `staff:${ref}` || m.staff === ref);
    if (direct) return direct;
    // whoever operates ("主刀", "术者", "surgeon"): the learner without a place, the stand-in with one
    if (positionWord(to) === "surgeon") return this.member(this.surgeonBody());
    const found = lookupStaff(this.host.facility, to, this.config.room, { caseDef: this.host.caseDef, state: this.host.state() });
    if (found.kind === "ambiguous") return { ambiguous: found.staff.map((x) => `staff:${x.id}`) };
    if (found.kind !== "one") return null;
    const id = found.staff.id;
    return this.state.members.find((m) => m.id === `staff:${id}` || m.staff === id) ?? null;
  }

  /** The equipment type a reply names in its words (the longest name of a type in the room's hospital), or null. */
  private itemNamedIn(text: string): string | null {
    const said = text.toLowerCase();
    let best: { type: string; length: number } | null = null;
    for (const e of this.host.world().entities()) {
      const type = e.equipmentType;
      if (!type || e.portable !== "handheld") continue;
      const plain = this.itemName(type.id);
      const words = plain.en.trim().split(/\s+/u);
      // what people call it: its name, without an eponym ("Mayo-Hegar needle holder" → "needle holder", "持针器")
      const spoken = [plain.en, plain["zh-CN"], words.length >= 3 ? words.slice(-2).join(" ") : "", plain["zh-CN"].replace(/^[A-Za-z0-9 .\-]+/u, "")];
      for (const n of [both(type.name).en, both(type.name)["zh-CN"], ...spoken]) {
        const name = n.toLowerCase().trim();
        if (name.length >= 2 && said.includes(name) && (!best || name.length > best.length)) best = { type: type.id, length: name.length };
      }
    }
    return best?.type ?? null;
  }

  /* ---------------------------------------------------------------- */
  /* A member's view (role-scoped)                                     */
  /* ---------------------------------------------------------------- */

  private view(me: MemberState): MemberView {
    const w = this.host.world();
    const body = w.actor(me.id);
    const room = this.config.room;
    const actorOf = (id: MemberId): ActorState | null => w.actor(id);
    const distance = (a: ActorState | null, b: ActorState | null) => (a && b && a.pose.level === b.pose.level ? Math.hypot(a.pose.x - b.pose.x, a.pose.z - b.pose.z) : Infinity);
    const sees = (id: MemberId) => id === me.id || w.canSee(me.id, id);
    const busy = (id: MemberId) => this.state.tasks.some((t) => t.owner === id && !TERMINAL.has(t.status) && t.status !== "asked");
    const c = this.host.caseDef;
    const s = this.host.state();
    const facility = this.host.facility;
    // a body's controls in the field and the operating table's tasks it may be handed (asked for only when needed)
    const controlsOf = (id: MemberId) => bodyControls(c, s, facility, id, "field");
    const handedTo = (id: MemberId): string[] => {
      const scope = scopeActorOf(c, s, facility, w, id, "en");
      return scope ? TABLE_TASKS.filter((task) => checkTaskScope(scope, task, c, "en").ok) : [...TABLE_TASKS];
    };
    const colleagues: ColleagueView[] = this.state.members
      .filter((m) => m.id !== me.id)
      .map((m) => {
        const colleague: ColleagueView = { id: m.id, duties: m.duties, present: !m.absent && actorOf(m.id)?.room === room, busy: busy(m.id), relief: m.relief, absent: m.absent, distance: distance(body, actorOf(m.id)) };
        return lazy(lazy(colleague, "controls", () => controlsOf(m.id)), "handed", () => handedTo(m.id));
      });
    const holderOf = (itemId: string) => w.actors().find((a) => a.holding.includes(itemId))?.id ?? null;
    const outOfService = new Set(Object.entries(w.snapshot().entities).filter(([, e]) => e.available === false).map(([id]) => id));
    // what the member's own body perceives or remembers (a remembered item is reported where it was last seen)
    const items = (type: string): ItemSighting[] =>
      w
        .find(me.id, { kind: "equipment", type, awareness: ["visible", "nearby", "remembered"], limit: 40 })
        .map((e) => {
          const perceived = e.awareness === "visible" || e.awareness === "nearby";
          const holder = holderOf(e.id);
          return {
            id: e.id,
            holder: holder && (perceived || holder === me.id) ? holder : null,
            perceived,
            inReach: e.inReach,
            inRoom: e.room === room || holder === me.id,
            distance: e.distance,
            usable: !outOfService.has(e.id),
          };
        })
        .sort((a, b) => a.distance - b.distance || (a.id < b.id ? -1 : 1));
    // where to look for one in the team's room: believed there (last seen, told, kept there), out of sight from here
    const unseen = (type: string): string[] =>
      w
        .find(me.id, { kind: "equipment", type, awareness: ["remembered", "mapped"], limit: 40 })
        .filter((e) => e.room === room && e.lastKnown !== undefined && e.lastKnown.kind !== "missing" && w.whereabouts(me.id, e.id)?.inSight === false)
        .sort((a, b) => a.distance - b.distance || (a.id < b.id ? -1 : 1))
        .map((e) => e.id);
    const count = this.config.count;
    const ledger = this.state.count;
    const record = this.record();
    const counting = this.host.count();
    const inCount = record ? (() => {
      const l = countLedger(record);
      return l.expected.filter((id) => !l.transferred.includes(id)).length;
    })() : (ledger?.baseline ?? 0);
    const def = procedureFor(c, s);
    const procedure = s.procedure;
    const view: Omit<MemberView, "controls" | "atTable" | "field" | "injuries"> = {
      me: { ...me, holding: body?.holding ?? [], inRoom: body?.room === room },
      room,
      unseen,
      count:
        count && ledger && counting && record
          ? {
              item: count.item,
              of: inCount,
              due: ledger.dueRound !== undefined,
              places: count.searchPlaces.map((p) => `eq:${p}`),
              name: count.name ? both(count.name) : this.itemName(count.item),
              // what the team in the room can account for now, item by item (lying in the room, or in anyone's hands there)
              seen: () => counting.accounted(),
              check: (ids) => compareCount(this.record() ?? record, ids),
            }
          : null,
      patient: w.find(me.id, { kind: "patient", limit: 1 })[0]?.id ?? null,
      round: this.state.round,
      waitRounds: this.config.waitRounds,
      inbox: me.inbox.map((id) => this.state.messages.find((m) => m.id === id)!).filter(Boolean),
      tasks: this.state.tasks.filter((t) => t.owner === me.id),
      needs: this.pendingNeeds(me),
      informs: this.pendingInforms(me),
      // what this member learned before (the scenario's holder): the case's recorded answer, never a new fact
      knows: (info) => (me.memory.some((o) => o.kind === "info" && o.ref === info) ? (this.host.history?.(info)?.answer ?? null) : null),
      actName: (id) => this.host.interventionName?.(id) ?? both(id),
      colleagues,
      items,
      heldBy: (who, type) => {
        const a = actorOf(who);
        if (!a || !sees(who)) return [];
        return a.holding.filter((h) => w.entity(h)?.type === type);
      },
      inRoom: (who) => actorOf(who)?.room === room,
      sees: (who) => sees(who),
      // the world's own measure (to the person's footprint), as a hand-over checks it
      near: (who) => (w.find(me.id, { kind: ["actor", "staff"], maxDistance: RANGES.contact + 1 }).find((e) => e.id === who)?.distance ?? Infinity) <= RANGES.contact,
      claims: this.state.claims,
      name: (who) => this.memberName(who),
      itemName: (type) => this.itemName(type),
      newId: (prefix) => `${prefix}-${++this.state.seq}`,
      surgeon: this.surgeonBody(),
      learner: PRIMARY_ACTOR,
      passingRequired: passingRequired(c, s),
      plan: this.isOperator(me) ? planOf(c.solution, { joined: s.joined?.actions ?? 0, normalise: (op, actor) => normaliseStep(c, s, op, actor) }) : null,
      refs: [...(procedure?.refs ?? [])],
      where: (handle) => {
        // a duct or vessel the screen shows, where it lies
        if (!def || !procedure || !field()?.tubes.some((x) => x.handle === handle)) return null;
        const structure = procedure.handles.find((h) => h.handle === handle)?.structure;
        return def.anatomy.find((a) => a.id === structure)?.in ?? null;
      },
      gasControl: (step) => this.gasControl(step, me.id),
      walkTo: (goal) => {
        const plan = w.plan(me.id, goal, { clear: true });
        return plan.ok ? plan.length : null;
      },
      countSettled: count && record ? countSettled(record) : null,
      countStatus: count && record ? countStatus(record) : null,
      countScanned: count && record ? scannedSinceEscalation(record) : false,
      scanControl: () => (count && record ? this.scanControl() : null),
      refOf: (who) => refOfBody(c, s, who) ?? undefined,
      bodyOf: (ref) => memberBody(c, s, ref ?? "surgeon"),
      label: (id) => this.label(id),
    };
    // what the member's body can work and see in the operative field: asked for only by work in the field
    const atTable = () => !!def && atOperatingTable(w, me.id);
    let seen: { f: FieldView | null } | null = null;
    const field = (): FieldView | null => (seen ??= { f: def && procedure && w.checkSpatial(me.id, { tool: "observe_field", kind: "observe" }).ok ? observeField(def, procedure) : null }).f;
    // what has gone wrong that the member can tell: what the screen shows them, what a colleague said aloud in the room
    const injuries = (): SeenInjury[] =>
      (procedure?.injuries ?? [])
        .filter((i) => (i.visible && field() !== null) || (i.recognisedBy !== undefined && body?.room === room))
        .map((i) => ({ kind: i.kind, recognised: i.recognised, ...(i.recognisedBy !== undefined ? { calledBy: i.recognisedBy } : {}) }));
    return lazy(lazy(lazy(lazy(view as MemberView, "controls", () => controlsOf(me.id)), "atTable", atTable), "field", field), "injuries", injuries);
  }

  /**
   * The device in the team's room that offers a step of the operation now — the operation whose clinical effect is that
   * step (`operate`: the tower's gas), offered in the state the device is in — or null (the step is done at the table);
   * with where `who` works it from: the world's own walk to the operation (`at`), on a spot no other body stands on, and
   * the spot that walk leaves, turned as `who` stands there (`at.from`).
   */
  private gasControl(step: "insufflate" | "desufflate", who: MemberId): DeviceStep | null {
    const w = this.host.world();
    const states = w.snapshot().entities;
    for (const e of w.entities()) {
      if (e.kind !== "equipment" || e.room !== this.config.room || states[e.id]?.available === false) continue;
      const state = w.stateOf(e.id);
      const op = behaviorOf(e).operations.find((o) => o.clinical?.tool === "operate" && o.clinical.item === step && (o.from === "*" || (state !== null && o.from.includes(state))));
      if (!op) continue;
      const goal: NavGoal = { kind: "interact", id: e.id, operation: op.id };
      const plan = w.plan(who, goal, { clear: true });
      // walked away for it: the spot left (where `who` stands now, turned as it stands), to come back to once the step
      // is done — facing the way it faced there (at the table: the patient)
      const pose = plan.ok && plan.length > 0 ? w.actor(who)?.pose : undefined;
      const from: NavGoal | undefined = pose ? { kind: "point", level: pose.level, x: pose.x, z: pose.z, yaw: pose.yaw } : undefined;
      return { id: e.id, operation: op.id, at: plan.ok ? { goal, walk: plan.length, ...(from ? { from } : {}) } : null };
    }
    return null;
  }

  /**
   * The device in the team's room that scans the patient for a retained item of the count — an operation whose clinical
   * effect is the count's `scan` (`surgical_count`: the RF wand), in service — with its type; null: none in the room.
   */
  private scanControl(): (DeviceStep & { type: string }) | null {
    const w = this.host.world();
    const states = w.snapshot().entities;
    for (const e of w.entities()) {
      if (e.kind !== "equipment" || e.room !== this.config.room || states[e.id]?.available === false || !e.equipmentType) continue;
      const op = behaviorOf(e).operations.find((o) => o.clinical?.tool === COUNT_TOOL && o.clinical.item === "scan");
      if (op) return { id: e.id, operation: op.id, type: e.equipmentType.id };
    }
    return null;
  }

  /** A part or a region of the operation by its name (the vocabulary's, the same whatever the anatomy), else its id. */
  private label(id: string): Bilingual {
    const def = procedureFor(this.host.caseDef, this.host.state());
    const named = def ? (vocabularyStructures(def).find((x) => x.id === id)?.name ?? def.regions.find((r) => r.id === id)?.name) : undefined;
    return named ? both(named) : { en: id, "zh-CN": id };
  }

  /** The body a member reference works with (core `memberBody`). */
  private body(ref: string): MemberId {
    return memberBody(this.host.caseDef, this.host.state(), ref);
  }

  /** Whoever operates: the learner's avatar, or the stand-in's body while the learner holds a place. */
  private surgeonBody(): MemberId {
    return this.body("surgeon");
  }

  /* ---------------------------------------------------------------- */
  /* Small helpers                                                     */
  /* ---------------------------------------------------------------- */

  private member(id: MemberId): MemberState | null {
    return this.state.members.find((m) => m.id === id) ?? null;
  }

  private task(id: string): TeamTask | undefined {
    return this.state.tasks.find((t) => t.id === id);
  }

  private observe(m: MemberState, kind: Observation["kind"], ref: string, fact: string): void {
    m.memory.push({ id: `obs-${++this.state.seq}`, round: this.state.round, at: this.host.clock(), kind, ref, fact });
  }

  private emitTask(task: TeamTask): void {
    this.host.emit({ type: "team_event", event: { kind: "task", task: structuredClone(task) } });
  }

  /**
   * What the team calls a member aloud, by their body: the learner holding a place by that place ("the first assistant
   * (you)"); else the case team's `name` for the member whose body it is ("the doctor" in an ED team — whoever operates is
   * the surgeon member: the learner, or the stand-in while the learner holds a place); else whoever operates as "the
   * surgeon" (术者) and anyone else by their name.
   */
  memberName(id: MemberId): Bilingual {
    const s = this.host.state();
    if (id === PRIMARY_ACTOR && s.seat) return phrase("clause.learner", { position: both(POSITION_TITLES[s.seat]) });
    const operates = id === this.surgeonBody();
    const ref = operates ? "surgeon" : id.startsWith("staff:") ? id.slice("staff:".length) : id;
    const added = s.lineup ? ((this.config.lineups ?? []).find((l) => l.id === s.lineup)?.members ?? []) : [];
    const named = [...this.config.members, ...added, ...(this.scenario?.relief ?? [])].find((m) => m.staff === ref)?.name;
    if (named) return both(named);
    if (operates) return SURGEON_NAME;
    return both(this.host.world().entity(id)?.name ?? id);
  }

  /** What the team calls an item type aloud: a need's `name`, else the type's name without its details; information: its `name`, else the history item's question. */
  private itemName(type: string): Bilingual {
    const info = this.scenario?.inform?.find((n) => n.history === type);
    if (info) return info.name ? both(info.name) : (this.host.history?.(type)?.question ?? both(type));
    const named = this.needs().find((n) => n.item === type && n.name);
    if (named?.name) return both(named.name);
    const e = this.host.world().entities().find((x) => x.equipmentType?.id === type);
    const name = both(e?.equipmentType?.name ?? e?.name ?? type);
    return { en: name.en.replace(/\s*\([^)]*\)\s*$/u, ""), "zh-CN": name["zh-CN"].replace(/\s*[（(][^）)]*[）)]\s*$/u, "") };
  }

  /** Who speaks a line: a member of staff by their own name; the learner as the surgeon, or by the place they hold. */
  private displayName(id: MemberId): string {
    if (id === PRIMARY_ACTOR) return t(this.memberName(id), this.host.locale);
    const e = this.host.world().entity(id);
    return e ? t(e.name, this.host.locale) : id;
  }
}

/** An object with a property computed on first read, then kept (the view's costly parts: only what a policy asks for). */
function lazy<T extends object, K extends string, V>(o: T, key: K, get: () => V): T & Record<K, V> {
  let value: { v: V } | null = null;
  return Object.defineProperty(o, key, {
    enumerable: true,
    configurable: true,
    get: () => (value ??= { v: get() }).v,
  }) as T & Record<K, V>;
}

/** The count's record holds a scan of the patient since its latest escalation (what a scan asked for on it is). */
function scannedSinceEscalation(record: CountRecord): boolean {
  const escalated = record.entries.findLastIndex((e) => e.op === "escalate");
  return escalated >= 0 && record.entries.slice(escalated + 1).some((e) => e.op === "scan");
}
