/**
 * ClinicalSession — the runtime core (Codex `Session` analogue, docs/PROTOCOL.md).
 *
 * Front-ends `submit(Op)` and consume `AgentEvent`s. Submissions are processed
 * serially; `interrupt`, `approval_response` and `dynamic_tool_response` are
 * handled the moment they arrive so a waiting turn can be cancelled or
 * answered. Every op, clinical action, conversation message and durable event
 * is written to the transcript; `snapshot()` / `resume` replay accepted
 * actions through the pure engine and restore conversations.
 *
 * This module is the public facade. The session's state and primitives are its
 * `SessionKernel` (kernel.ts), which lists the parts the session is built from:
 * op dispatch, the learner's tool path, agent turns, the tool path and approval
 * gate, agent models, conversations, external calls, the embodied wiring, resume.
 */
import { nextEvent, POSITION_TITLES, t, vitalsAt, type PendingEvent, type CaseDefinition, type ClinicalAction, type EquipmentCatalog, type FacilityDefinition, type Place, type ReduceResult, type SessionState } from "@clinicalcraft/core";
import { PRIMARY_ACTOR, type EpisodeTrace, type WorldActionResult, type WorldRuntime } from "@clinicalcraft/world";
import { TEAM_PROFILE } from "../agents/builtin.js";
import { RESERVED_COMMAND_NAMES } from "../commands.js";
import type { AgentProfile, SlashCommand } from "../agents/types.js";
import type { RoleState } from "./staff-autonomy.js";
import type { HookRunner } from "../hooks/runner.js";
import type { AgentEvent, AgentRole, Op, PlanItem } from "../protocol.js";
import type { RetryPolicy } from "../providers/factory.js";
import type { ChatMessage } from "../providers/types.js";
import type { HookEventName, ResolvedSettings } from "../settings/schema.js";
import { learnerVitals } from "../tools/format.js";
import type { ToolDefinition, VitalsView } from "../tools/types.js";
import { joinList, rt } from "./i18n.js";
import { SessionKernel } from "./kernel.js";
import { provenanceNow, restoreRuntime, restoreSession, sessionSnapshot } from "./resume.js";
import { placeStartRefusal as placeStartWords, standInRefusal as settingsRefusal } from "./team/places.js";
import { emptyTrace } from "./trace.js";
import type { ClinicalSessionApi, RecordProvenance, ReplayIssue, SessionOptions, SessionSnapshot } from "./types.js";
import type { TeamCheckpoint } from "./team/types.js";

/** Runtime version stamped into transcripts. */
export { CLINICALCRAFT_VERSION } from "./version.js";
import { CLINICALCRAFT_VERSION } from "./version.js";

/** Smallest real-time clock step dispatched by `advanceRealTime` (simulated minutes). */
export const REALTIME_MIN_STEP = 0.25;

export { MAX_NESTED_ASKS } from "./tool-path.js";

/** Options beyond the contract `SessionOptions`. */
export interface CreateSessionOptions extends SessionOptions {
  /** Retry policy for model calls (`false` disables; tests inject fast sleeps). */
  retry?: RetryPolicy | false;
  /** Write a `session_meta` item (default true). */
  writeSessionMeta?: boolean;
  /** Resume: runtime state beyond actions/messages (interlocutor, workup plan, patient/companion affect) — see `resumedRuntimeConfig`. */
  restore?: { interlocutor?: string; plan?: { items: PlanItem[]; explanation: string | null }; affect?: Partial<Record<"patient" | "companion", number>> };
}

export { cleanConfigPatch, sanitizeOp } from "./op-dispatch.js";

export { actionFromToolInput, actionToolArgs } from "./action-input.js";

export class ClinicalSession implements ClinicalSessionApi {
  readonly id: string;
  readonly caseDef: CaseDefinition;
  readonly facility: FacilityDefinition | null;
  readonly catalogs: EquipmentCatalog[];
  readonly hooks: { on(event: HookEventName, handler: Parameters<HookRunner["on"]>[1]): () => void };

  /** The session's state, primitives and parts (kernel.ts). */
  private readonly k: SessionKernel;
  private realtimeCarry = 0;

  constructor(opts: CreateSessionOptions) {
    const k = new SessionKernel(opts);
    this.k = k;
    this.id = k.id;
    this.caseDef = k.caseDef;
    this.facility = k.facility;
    this.catalogs = k.catalogs;
    this.hooks = { on: (event, handler) => k.hookRunner.on(event, handler) };
  }

  /* ---------------------------------------------------------------- */
  /* Public API                                                        */
  /* ---------------------------------------------------------------- */

  get settings(): ResolvedSettings {
    return this.k.settings;
  }

  get state(): SessionState {
    return this.k.state;
  }

  /** Session language. */
  get locale(): string {
    return this.k.locale;
  }

  /** True after `shutdown_complete`. */
  get isClosed(): boolean {
    return this.k.closed;
  }

  /** `clinical` or `embodied` (fixed for the encounter). */
  get embodiment(): "clinical" | "embodied" {
    return this.k.embodiment;
  }

  /** The encounter's world (embodied mode), or null. */
  world(): WorldRuntime | null {
    return this.k.embodied?.world() ?? null;
  }

  /**
   * The care team as it stands (docs/TEAM.md): messages, tasks, receipts, the count's record, autonomy and who answers
   * as the surgeon — null when the case has no team (or clinical mode), or before the encounter starts.
   */
  team(): TeamCheckpoint | null {
    return this.k.team.available() ? (this.k.team.get()?.checkpoint() ?? null) : null;
  }

  /**
   * Every staff member's role state now (docs/TEAM.md §5): goal, task, place, responsibility, held items,
   * reservations, pending requests, what blocks them — derived from the record and the world (empty in clinical mode).
   */
  staffStates(): RoleState[] {
    return this.k.staff.states();
  }

  /**
   * What the encounter is waiting for next (docs/PROTOCOL.md "Case time"): the soonest result or simulated report
   * ready at a known minute, and how many minutes away it is (null: nothing is waiting on time).
   */
  nextEvent(): (PendingEvent & { inMinutes: number }) | null {
    const e = nextEvent(this.k.caseDef, this.k.state);
    return e ? { ...e, inMinutes: Math.round((e.at - this.k.state.clock) * 100) / 100 } : null;
  }

  /** The episode trace (empty in clinical mode). */
  trace(): EpisodeTrace {
    return this.k.embodied?.trace.trace() ?? emptyTrace(this.id, this.caseDef.id, this.facility?.id ?? null);
  }

  /**
   * A registered tool by name — in embodied mode the spatially gated clinical tools and the world tools
   * (front-ends that run tools themselves, e.g. the MCP bridge, use these definitions).
   */
  tool(name: string): ToolDefinition<any> | undefined {
    return this.k.registry.get(name);
  }

  /**
   * Why the session's permission settings — its own, or `settings` — would stop the stand-in surgeon now, in the
   * session's words (`locale`: by default its language; docs/TEAM.md §1); null while the learner holds no place in the
   * team, once the encounter has finished or the operation is closed, or when the settings let the stand-in work. A
   * front-end resuming a saved encounter in a place asks before it goes on — as a start in a place is refused
   * (`place.standInRefused`) and a `configure` is (`place.configRefused`): the stand-in never meets a refusal by a rule
   * in the middle of the operation.
   */
  standInRefusal(settings?: ResolvedSettings, locale?: string): string | null {
    const k = this.k;
    const seat = k.state.seat;
    if (!seat || k.state.finished || k.state.procedure?.closed) return null;
    const L = locale ?? k.locale;
    const why = settingsRefusal(k, k.currentSubmission || k.id, seat, settings ?? k.settings, L);
    return why ? rt(L, "action.denied", { reason: rt(L, "place.resumeRefused", { place: t(POSITION_TITLES[seat], L), reason: why }) }) : null;
  }

  /**
   * Why the session would refuse a start in `seat` now before the engine judges it (docs/TEAM.md §1) — a clinical
   * session (`not_embodied`), settings that would stop the stand-in surgeon (`permission_denied`) —, in the words the
   * start's own refusal gives, in `locale` (by default the session's language); null when neither would. For a
   * front-end that shows a refused start again in another language.
   */
  placeStartRefusal(seat: Place, locale?: string): string | null {
    const k = this.k;
    return placeStartWords(k, k.currentSubmission || k.id, seat, locale ?? k.locale)?.message ?? null;
  }

  /** Where the learner's body is (embodied mode; the REPL status line), or null. */
  placeLabel(): string | null {
    return this.k.embodied?.roomName(PRIMARY_ACTOR, this.locale) ?? null;
  }

  /**
   * The bedside vitals as the learner may see them now (reviews G3/G11) — for front-ends' vitals channels (the
   * MCP state resource, the REPL status line): `learnerVitals` of the snapshot (no ECG morphology); in embodied
   * mode only where the learner's body can see them (`checkSpatial` vitals: the attached monitor's screen, hands
   * at the patient, a records terminal), else nothing and why. Audible alarms are announced regardless.
   */
  vitalsView(): VitalsView {
    const k = this.k;
    return k.embodied ? k.embodied.vitalsView(PRIMARY_ACTOR) : { inView: true, snapshot: learnerVitals(vitalsAt(k.caseDef, k.state)) };
  }

  /** Start-up: restore (resume), SessionStart hooks, session_meta, session_configured. Called by `createSession`. */
  async start(): Promise<void> {
    const k = this.k;
    const resume = k.opts.resume;
    const derivedDialogue = resume ? restoreSession(k, resume) : [];
    restoreRuntime(k, k.opts.restore);
    // a record made with other content or another engine: said, with what could not be replayed exactly
    const report = resume ? this.replayReport() : null;
    if (report?.createdWith && (report.issues.length || report.createdWith.caseVersion !== report.current.caseVersion || report.createdWith.engineVersion !== report.current.engineVersion)) {
      const params = { case: report.current.caseId, old: report.createdWith.caseVersion, new: report.current.caseVersion, oldEngine: report.createdWith.engineVersion, newEngine: report.current.engineVersion, n: report.issues.length };
      k.emit("", { type: "warning", message: rt(this.locale, report.issues.length ? "resume.migrated" : "resume.versionChanged", params) });
    } else if (report?.issues.length) k.emit("", { type: "warning", message: rt(this.locale, "resume.issues", { n: report.issues.length }) });
    if (k.opts.writeSessionMeta !== false) {
      k.recorder?.record("session_meta", {
        sessionId: this.id,
        caseId: this.caseDef.id,
        caseVersion: this.caseDef.version,
        facilityId: this.facility?.id ?? null,
        locale: this.locale,
        provider: k.settings.provider,
        model: k.settings.model ?? "",
        clinicalcraftVersion: CLINICALCRAFT_VERSION,
        ...(k.embodied ? { embodiment: "embodied" as const } : {}),
      });
    }
    for (const entry of derivedDialogue) k.recorder?.record("dialogue", { ...entry });
    const hook = await k.runHook({ hook_event_name: "SessionStart", source: resume ? "resume" : "startup" });
    for (const w of hook.warnings) k.emit("", { type: "warning", message: w });
    for (const issue of k.opts.skillIssues ?? []) k.emit("", { type: "warning", message: rt(this.locale, "embodied.skillIssue", { issue }) });
    // a user or project profile named like the care team's own caller: never used — said, so it is not lost silently
    if ((k.opts.agents ?? []).some((p) => p.name === TEAM_PROFILE.name)) k.emit("", { type: "warning", message: rt(this.locale, "team.profileReserved") });
    // a project's or user's command named like a built-in one (`/team`, `/seat`, `/operate`…): never run — said, likewise
    const reserved = (k.opts.commands ?? []).filter((c) => RESERVED_COMMAND_NAMES.has(c.name)).map((c) => `/${c.name}`);
    if (reserved.length) k.emit("", { type: "warning", message: rt(this.locale, "cmd.projectReserved", { commands: joinList(this.locale, [...new Set(reserved)]) }) });
    const untrusted = k.opts.skillsUntrusted;
    if (untrusted && k.embodied) k.emit("", { type: "warning", message: rt(this.locale, "embodied.skillsUntrusted", { files: untrusted.files, dir: untrusted.dir }) });
    k.sessionContext.push(...hook.additionalContext);
    k.emitConfigured("");
    k.emitSnapshot("");
    // a transport saved in the middle of its walk: the same walker carries it out now (one transfer, charged once),
    // while the session is already open to the learner
    if (resume && k.embodied)
      this.journeyRun = k.embodied.resumeJourney(new AbortController().signal).catch((err: unknown) => {
        k.emit("", { type: "warning", message: `journey: ${err instanceof Error ? err.message : String(err)}` });
        return null;
      });
  }

  private journeyRun: Promise<WorldActionResult | null> = Promise.resolve(null);

  /**
   * The restore's migration report (null: a fresh session): what the record was made with, what it runs on now, the
   * original actions (never edited), the migrated ones (what replays now) and each original action the current engine
   * could not replay exactly, with its index and reason.
   */
  replayReport(): { createdWith: RecordProvenance | null; current: RecordProvenance; originalActions: number; migratedActions: number; issues: ReplayIssue[] } | null {
    const r = this.k.restore;
    if (!r) return null;
    const original = r.original ? r.original.length : r.acceptedAtRestore;
    return { createdWith: r.createdWith, current: provenanceNow(this.k), originalActions: original, migratedActions: r.acceptedAtRestore, issues: r.issues.map((x) => ({ ...x })) };
  }

  /** A resumed session's transport carried on from the save (null: none was in progress), once it has arrived. */
  resumedJourney(): Promise<WorldActionResult | null> {
    return this.journeyRun;
  }

  submit(op: Op): string {
    const id = this.k.newId();
    void this.k.ops.accept(id, op);
    return id;
  }

  async run(op: Op): Promise<AgentEvent[]> {
    const k = this.k;
    const id = k.newId();
    if (k.closed) {
      // The event stream has ended: answer directly instead of emitting.
      return [{ id, seq: k.hub.lastSeq, msg: { type: "error", message: rt(this.locale, "error.closed"), code: "closed" } }];
    }
    const events: AgentEvent[] = [];
    const off = k.hub.subscribe((e) => {
      if (e.id === id) events.push(e);
    });
    try {
      await k.ops.accept(id, op);
    } finally {
      off();
    }
    return events;
  }

  subscribe(listener: (event: AgentEvent) => void): () => void {
    return this.k.hub.subscribe(listener);
  }

  events(): AsyncIterable<AgentEvent> {
    return this.k.hub.events();
  }

  dispatch(action: ClinicalAction): ReduceResult {
    return this.k.dispatch(action, this.k.currentSubmission);
  }

  toolsFor(agent: AgentRole): ToolDefinition<any>[] {
    return this.k.toolsFor(agent);
  }

  commands(): SlashCommand[] {
    return [...this.k.slash];
  }

  agents(): AgentProfile[] {
    return [...this.k.profiles.values()].map((p) => ({ ...p, tools: [...p.tools] }));
  }

  /** Names of the agents a learner can talk to in this case. */
  availableAgents(): string[] {
    return this.k.availableAgents();
  }

  /** Current workup plan. */
  workupPlan(): { items: PlanItem[]; explanation: string | null } {
    return this.k.workupPlan();
  }

  /** A copy of an agent's conversation. */
  conversationOf(agent: AgentRole): ChatMessage[] {
    return this.k.conversations.copyOf(agent);
  }

  snapshot(): SessionSnapshot {
    return sessionSnapshot(this.k);
  }

  async close(): Promise<void> {
    const k = this.k;
    if (k.closed || k.closing) return k.ops.queue;
    await k.ops.accept(k.newId(), { type: "shutdown" });
  }

  /**
   * Advance a simulated clock in real time (3D world): `ms` of wall time ×
   * `clock.realtimeScale`. Small steps accumulate; returns the dispatched
   * result or null when nothing was dispatched.
   */
  advanceRealTime(ms: number): ReduceResult | null {
    const k = this.k;
    const c = k.caseDef;
    const s = k.state;
    if (c.clock.mode !== "simulated" || c.clock.realtimeScale <= 0 || !s.started || s.finished || k.closed || k.closing || !(ms > 0)) return null;
    this.realtimeCarry += (ms / 60_000) * c.clock.realtimeScale;
    if (this.realtimeCarry < REALTIME_MIN_STEP) return null;
    const minutes = Math.min(Math.round(this.realtimeCarry * 100) / 100, 24 * 60);
    this.realtimeCarry = 0;
    return k.dispatch({ type: "advance-time", minutes, by: "system" }, "");
  }
}

/** Create and start a session (SessionStart hooks, `session_configured`). */
export async function createSession(opts: CreateSessionOptions): Promise<ClinicalSession> {
  const session = new ClinicalSession(opts);
  await session.start();
  return session;
}
