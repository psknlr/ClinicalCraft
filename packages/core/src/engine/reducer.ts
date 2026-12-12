/**
 * The pure session reducer (docs/ARCHITECTURE.md §3.1).
 *
 * `reduce(case, state, action)` never mutates its inputs, never reads the
 * wall clock and never draws random numbers: replaying the same actions
 * always yields a deep-equal state and the same events.
 */
import type { CaseDefinition } from "../schema/case.js";
import {
  ClinicalActionSchema,
  SESSION_SCHEMA_ID,
  type ClinicalAction,
  type ClinicalActionType,
  type DomainEvent,
  type DoseErrorRecord,
  type JoinRecord,
  type ReduceResult,
  type WrittenOrder,
  type RejectionCode,
  type ReduceOptions,
  type SessionState,
  type StartRefusal,
} from "../schema/session.js";
import type { Intervention } from "../schema/case.js";
import type { Place } from "../schema/positions.js";
import type { ProcedureOp, RefusalReason } from "../schema/procedure.js";
import { canJoinTeam, initialPhase, joinPath, normaliseStep, passingRequired, placeMember, placePartIn, seatCheck, seatsOf, standInOf, stepPartyRefusal } from "./seats.js";
import { partJudged } from "./place-part.js";
import { t } from "../i18n.js";
import { activeHolds, awaitingAcquisition, evaluate, maxDosesReached, resultFor, resultKey } from "./conditions.js";
import { currentObjective, progress } from "./queries.js";
import { historyVoice } from "./speech.js";
import { advanceClock, openTimeline, settle } from "./timeline.js";
import { supersededIn } from "./twins.js";
import { createProcedureState, operate, procedureFor, procedureStateOf, waitingPass, type ProcedureStepResult } from "./procedure/index.js";
import { applyCount, closureOnOpenCount, countLedger, countStatus } from "./count.js";
import { applyStudy } from "./study.js";
import { reachPhase, recordAvailability } from "./records.js";
import { applyAnaesthesia } from "./anaesthesia.js";
import { applyAlarm } from "./alarm.js";
import { checkOrder, formatDose, type DoseQueryReason, type OrderCheck } from "./dose.js";
import { BASE_VARIANT } from "../schema/procedure.js";
import { IdSchema } from "../schema/common.js";
import type { ReplayRejection, ReplayResult } from "./types.js";

type Action<T extends ClinicalActionType> = Extract<ClinicalAction, { type: T }>;

/** What an action handler decided. */
type Outcome =
  | { kind: "accepted"; cost: number }
  /** Accepted, but nothing changed (e.g. duplicate order): the input state is returned untouched. */
  | { kind: "unchanged" }
  | { kind: "rejected"; code: RejectionCode; message: string; reason?: RefusalReason };

interface Ctx {
  c: CaseDefinition;
  /** State before the action (read-only). */
  before: SessionState;
  /** Private draft copy (mutable). */
  s: SessionState;
  events: DomainEvent[];
  /** The action replays a record an engine accepted before (`ReduceOptions.recorded`). */
  recorded?: boolean;
}

/** Actions allowed before `start` (V4: browsing phases, notes and flags). */
const PRE_START_ALLOWED: ReadonlySet<ClinicalActionType> = new Set(["start", "set-phase", "note", "flag"]);

/* ------------------------------------------------------------------ */
/* Session lifecycle                                                   */
/* ------------------------------------------------------------------ */

/** A fresh, not-yet-started session at minute 0 in the case's initial phase. */
export function createSession(c: CaseDefinition): SessionState {
  return {
    schema: SESSION_SCHEMA_ID,
    caseId: c.id,
    caseVersion: c.version,
    started: false,
    finished: false,
    clock: 0,
    phase: c.initialPhase ?? c.phases[0].id,
    phasesReached: [c.initialPhase ?? c.phases[0].id],
    asked: [],
    examined: [],
    orders: [],
    seen: [],
    decisions: {},
    attempts: [],
    interventions: [],
    flags: [],
    hints: 0,
    notes: [],
    firedEvents: {},
    trendStops: {},
    objectivesDone: {},
    baselineOverrides: {},
    seq: 0,
  };
}

/** Copy every mutable container of a state (records inside are immutable by convention). */
function cloneState(s: SessionState): SessionState {
  return {
    ...s,
    asked: [...s.asked],
    ...(s.phasesReached ? { phasesReached: [...s.phasesReached] } : {}),
    examined: [...s.examined],
    orders: [...s.orders],
    seen: [...s.seen],
    decisions: { ...s.decisions },
    attempts: [...s.attempts],
    interventions: [...s.interventions],
    flags: [...s.flags],
    notes: [...s.notes],
    firedEvents: { ...s.firedEvents },
    trendStops: { ...s.trendStops },
    objectivesDone: { ...s.objectivesDone },
    baselineOverrides: { ...s.baselineOverrides },
    ...(s.holds ? { holds: [...s.holds] } : {}),
  };
}

/** Simulated minutes an action consumes (0 on a static clock). */
function actionCost(c: CaseDefinition, type: ClinicalActionType): number {
  if (c.clock.mode !== "simulated") return 0;
  const costs = c.clock.actionCosts;
  switch (type) {
    case "ask":
    case "examine":
    case "order":
    case "read":
    case "intervene":
    case "answer":
      return costs[type];
    default:
      return 0;
  }
}

const accepted = (cost = 0): Outcome => ({ kind: "accepted", cost });
const rejected = (code: RejectionCode, message: string, reason?: RefusalReason): Outcome => ({ kind: "rejected", code, message, ...(reason ? { reason } : {}) });
const has = (record: Record<string, unknown>, key: string) => Object.prototype.hasOwnProperty.call(record, key);

/* ------------------------------------------------------------------ */
/* Action handlers                                                     */
/* ------------------------------------------------------------------ */

/** A start's refusal reason (`START_REFUSALS`, docs/TEAM.md §1): what a front-end words in the learner's language. */
function startReason(key: StartRefusal, params: Record<string, string> = {}): RefusalReason {
  return { key, params };
}

/** A start's choice as it was asked (`asked`: at most 80 characters, as typed). */
function asked(value: unknown): Record<string, string> {
  return { asked: String(value).slice(0, 80) };
}

function onStart(ctx: Ctx, a: Action<"start">): Outcome {
  if (ctx.s.started) return rejected("invalid", "session already started", startReason("already-started"));
  if (a.variant != null && a.variant !== BASE_VARIANT) {
    if (!ctx.c.procedure?.variants.some((v) => v.id === a.variant)) return rejected("unknown-id", `this case has no procedure variant "${a.variant}"`, startReason("unknown-variant", asked(a.variant)));
    ctx.s.variant = a.variant;
  }
  if (a.team != null) {
    if (!ctx.c.team?.scenarios.some((x) => x.id === a.team)) return rejected("unknown-id", `this case has no team scenario "${a.team}"`, ctx.c.team ? startReason("unknown-scenario", asked(a.team)) : startReason("no-team"));
    ctx.s.teamScenario = a.team;
  }
  if (a.lineup != null) {
    if (!ctx.c.team) return rejected("invalid", `this case has no care team (no line-up "${a.lineup}" to choose)`, startReason("no-team"));
    if (!(ctx.c.team.lineups ?? []).some((l) => l.id === a.lineup)) return rejected("unknown-id", `this case's team has no line-up "${a.lineup}"`, startReason("unknown-lineup", asked(a.lineup)));
    ctx.s.lineup = a.lineup;
  }
  // the operating surgeon's seat is the learner as always: recorded as no place
  if (a.seat != null && a.seat !== "surgeon") {
    const refusal = placeRefusal(ctx.c, ctx.s, a.seat, ctx.recorded === true);
    if (refusal) return rejected("invalid", refusal.message, refusal.reason);
    ctx.s.seat = a.seat;
  }
  ctx.s.started = true;
  ctx.events.push({ type: "session.started" });
  return accepted();
}

/**
 * The first choice of team that offers a place in this encounter's team scenario (`offered`: the case's own team — an
 * empty id — first, then its line-ups in order; core `seatsOf`), or nothing when none does.
 */
function offeredFor(c: CaseDefinition, s: SessionState, place: Place): { offered?: string } {
  for (const lineup of ["", ...(c.team?.lineups ?? []).map((l) => l.id)]) {
    if (seatsOf(c, { ...(lineup ? { lineup } : {}), ...(s.teamScenario ? { teamScenario: s.teamScenario } : {}) }).includes(place)) return { offered: lineup };
  }
  return {};
}

/**
 * Why a place in the team cannot be taken in this encounter (null: it can; docs/TEAM.md §1): the engine's English
 * message, and the reason a front-end words in the learner's language (`START_REFUSALS`). `recorded`: the start replays
 * a record (`ReduceOptions.recorded`) — the place's part, an offer rule of a new encounter, is not judged again.
 */
function placeRefusal(c: CaseDefinition, s: SessionState, place: Place, recorded = false): { message: string; reason: RefusalReason } | null {
  const said = (message: string, key: StartRefusal, params: Record<string, string> = {}) => ({ message, reason: startReason(key, params) });
  const team = c.team;
  if (!team) return said(`this case has no care team: the learner operates (there is no ${place} place)`, "no-team");
  if (!standInOf(c)) return said(`nobody in this case's team stands in for the surgeon (the surgeon member's "standIn"): the learner operates (there is no ${place} place)`, "place-no-stand-in", { place });
  // the join applies the reference path from its beginning: nothing may have been done before (a phase switched to,
  // a note, a flag)
  if (s.seq !== 0 || s.phase !== initialPhase(c)) {
    return said(`a place in the team is taken at the start of an untouched encounter: the team's work up to its phase follows the reference path from the beginning (${s.seq} action${s.seq === 1 ? "" : "s"} came before this start)`, "place-untouched", { place });
  }
  if (!canJoinTeam(c)) return said(`this case was loaded without its reference solution, which a place in the team joins along: only the operating surgeon's place is offered`, "place-no-reference", { place });
  if ((s.variant ?? BASE_VARIANT) !== BASE_VARIANT) return said(`the ${place} place is offered with the base anatomy only: the stand-in surgeon follows the reference path`, "place-variant", { place });
  const lineup = s.lineup ?? "";
  const member = placeMember(c, place, s.lineup);
  if (!member) return said(`this case's team${s.lineup ? ` with line-up "${s.lineup}"` : ""} has no ${place}: there is no such place`, "place-no-member", { place, lineup, ...offeredFor(c, s, place) });
  const scenario = s.teamScenario ? team.scenarios.find((x) => x.id === s.teamScenario) : undefined;
  if (scenario?.absent.includes(member.staff)) return said(`"${member.staff}" is absent in team scenario "${scenario.id}": the ${place} place is not offered`, "place-away", { place, who: member.staff });
  // nothing along the operation's reference path asked of the place: its learner would stand by with nothing to do —
  // judged for a new start only (a record taken in it before the rule replays as it was)
  if (!recorded && partJudged(c) && placePartIn(c, place, s) === null) {
    return said(`the ${place} place has no part in this case's operation ${s.lineup ? `with line-up "${s.lineup}"` : "with its own team"}: nothing along the reference path is asked of it`, "place-no-part", { place, lineup, ...offeredFor(c, s, place) });
  }
  return null;
}

/**
 * A place in the team joins the encounter at the team's phase (docs/TEAM.md §1): the case's reference path after its
 * own start (`joinPath`) is applied action by action, each by the system, while the case is in none of the team's
 * phases. What it did is recorded (`SessionState.joined`): the assessment reports it as the team's. A refused action,
 * or a path that ends before the team's phases, refuses the start — the case's checks report either
 * (`checkTeamDefinition`).
 */
function joinTeam(c: CaseDefinition, started: SessionState): { state: SessionState; events: DomainEvent[] } | { refused: string } {
  const phases = c.team?.phases ?? [];
  let state = started;
  const events: DomainEvent[] = [];
  let actions = 0;
  for (const a of joinPath(c)) {
    if (phases.includes(state.phase) || state.finished) break;
    const r = reduce(c, state, { ...a, by: "system" });
    if (r.rejected) return { refused: `the case's reference path cannot bring the team to its phase: its "${a.type}" was refused (${r.rejected.message})` };
    state = r.state;
    events.push(...r.events);
    actions += 1;
  }
  if (!phases.includes(state.phase)) return { refused: `the case's reference path never reaches the team's phases (${phases.join(", ")})` };
  // what the team did before the learner joined is nobody's part to credit — neither their place's nor the stand-in's:
  // the tally of whose steps a `steps` condition counts starts here (docs/PROCEDURE.md §6)
  if (state.procedure?.stepsBy) {
    const { stepsBy: _joined, ...procedure } = state.procedure;
    state = { ...state, procedure };
  }
  const joined: JoinRecord = {
    actions,
    seq: state.seq,
    at: state.clock,
    asked: [...state.asked],
    examined: [...state.examined],
    orders: state.orders.map((o) => o.key),
    decisions: Object.keys(state.decisions),
    objectives: Object.keys(state.objectivesDone),
  };
  return { state: { ...state, joined }, events };
}

function onAsk(ctx: Ctx, a: Action<"ask">): Outcome {
  const { c, s } = ctx;
  const item = c.history.find((h) => h.id === a.itemId);
  if (!item) return rejected("unknown-id", `unknown history item "${a.itemId}"`);
  if (item.phases && !item.phases.includes(s.phase)) return rejected("phase-locked", `history item "${item.id}" is not available in phase "${s.phase}"`);
  const twin = supersededIn(c, item.id, s.phase);
  if (twin) return rejected("phase-locked", `history item "${item.id}" is superseded by "${twin}" in phase "${s.phase}"`);
  // The patient cannot speak (`patient.nonVerbalWhen`) and no companion can answer: nothing is learned — unless a
  // colleague learned it earlier and the team relayed it (`via: "team"`, docs/TEAM.md §4.7).
  if (a.via !== "team" && historyVoice(c, s, item.id) === "none") return rejected("cannot-answer", `the patient cannot speak now and the case has no companion to answer "${item.id}"`);
  const firstTime = !s.asked.includes(item.id);
  if (firstTime) s.asked.push(item.id);
  ctx.events.push({ type: "history.asked", itemId: item.id, firstTime, disclosure: item.disclosure, ...(a.via === "team" ? { via: "team" as const } : {}) });
  return accepted(actionCost(c, "ask"));
}

function onExamine(ctx: Ctx, a: Action<"examine">): Outcome {
  const { c, s } = ctx;
  const finding = c.exam.find((e) => e.id === a.findingId);
  if (!finding) return rejected("unknown-id", `unknown exam finding "${a.findingId}"`);
  if (finding.phases && !finding.phases.includes(s.phase)) {
    return rejected("phase-locked", `exam finding "${finding.id}" is not available in phase "${s.phase}"`);
  }
  const firstTime = !s.examined.includes(finding.id);
  if (firstTime) s.examined.push(finding.id);
  // when it was last examined: a reassessment after a dose (`{ examined, afterLast }`)
  s.lastExamined = { ...(s.lastExamined ?? {}), [finding.id]: { at: s.clock, seq: s.seq + 1 } };
  ctx.events.push({ type: "exam.performed", findingId: finding.id, firstTime });
  return accepted(actionCost(c, "examine"));
}

function onOrder(ctx: Ctx, a: Action<"order">): Outcome {
  const { c, s } = ctx;
  const investigation = c.investigations.find((i) => i.id === a.investigationId);
  if (!investigation) return rejected("unknown-id", `unknown investigation "${a.investigationId}"`);
  // a document written later in the encounter (the operation record, the pathology report) does not exist yet
  if (investigation.performedAt === "records" && recordAvailability(c, s, investigation.id).kind === "not-yet")
    return rejected("not-ready", `"${investigation.id}" does not exist yet at this stage of care: nothing was retrieved`);
  const key = resultKey(investigation.id, s.phase);
  if (s.orders.some((o) => o.key === key)) {
    ctx.events.push({ type: "order.duplicate", investigationId: investigation.id, phase: s.phase, key });
    return { kind: "unchanged" };
  }
  const placed = { key, investigationId: investigation.id, phase: s.phase, orderedAt: s.clock, ...(a.at != null ? { at: a.at } : {}), ...(a.by ? { by: a.by } : {}), seq: s.seq + 1 };
  // in-world, a study done on the patient at a device waits for them there: no acquisition, no result clock yet
  if (a.modality?.length) {
    s.orders.push({ ...placed, modality: [...a.modality] });
    ctx.events.push({ type: "order.placed", investigationId: investigation.id, phase: s.phase, key, modality: [...a.modality] });
    return accepted(actionCost(c, "order"));
  }
  // otherwise the acquisition is implied at the order (text mode's abstraction, recorded as such)
  const readyAt = c.clock.mode === "simulated" ? s.clock + investigation.turnaroundMinutes : s.clock;
  s.orders.push({ ...placed, readyAt, acquired: { at: s.clock, seq: s.seq + 1, implied: true } });
  ctx.events.push({ type: "order.placed", investigationId: investigation.id, phase: s.phase, key, readyAt });
  const result = resultFor(c, investigation.id, s.phase);
  if (readyAt <= s.clock && result) {
    ctx.events.push({ type: "result.ready", key, investigationId: investigation.id, phase: s.phase, critical: result.critical });
  }
  return accepted(actionCost(c, "order"));
}

/**
 * The study of an order placed with a `modality`, done with the patient on the device (docs/EMBODIED.md §8.7): the
 * result's clock starts here — released after the turnaround. No action cost (the scan's time is the turnaround).
 * Recorded directly after its order (the patient was already on the device when it was placed), the scan starts as
 * the order arrives: at the order's minute, released a turnaround later — as an order in text mode. Already acquired,
 * or implied at the order: nothing changes.
 */
function onAcquire(ctx: Ctx, a: Action<"acquire">): Outcome {
  const { c, s } = ctx;
  const investigation = c.investigations.find((i) => i.id === a.investigationId);
  if (!investigation) return rejected("unknown-id", `unknown investigation "${a.investigationId}"`);
  const phase = a.phase ?? s.phase;
  const key = resultKey(investigation.id, phase);
  const index = s.orders.findIndex((o) => o.key === key);
  if (index < 0) return rejected("not-ordered", `"${investigation.id}" has not been ordered in phase "${phase}"`);
  const order = s.orders[index]!;
  if (!awaitingAcquisition(order)) return { kind: "unchanged" };
  const at = order.seq === s.seq ? order.orderedAt : s.clock;
  const readyAt = c.clock.mode === "simulated" ? at + investigation.turnaroundMinutes : at;
  const acquired = { at, seq: s.seq + 1, ...(a.collector ? { collector: a.collector } : {}), ...(a.where ? { where: a.where } : {}) };
  s.orders[index] = { ...order, readyAt, acquired };
  ctx.events.push({ type: "order.acquired", investigationId: investigation.id, phase, key, readyAt, ...(a.collector ? { collector: a.collector } : {}), ...(a.where ? { where: a.where } : {}) });
  const result = resultFor(c, investigation.id, phase);
  if (readyAt <= s.clock && result) ctx.events.push({ type: "result.ready", key, investigationId: investigation.id, phase, critical: result.critical });
  return accepted();
}

function onRead(ctx: Ctx, a: Action<"read">): Outcome {
  const { c, s } = ctx;
  const investigation = c.investigations.find((i) => i.id === a.investigationId);
  if (!investigation) return rejected("unknown-id", `unknown investigation "${a.investigationId}"`);
  const phase = a.phase ?? s.phase;
  if (!c.phases.some((p) => p.id === phase)) return rejected("unknown-id", `unknown phase "${phase}"`);
  const key = resultKey(investigation.id, phase);
  const index = s.orders.findIndex((o) => o.key === key);
  const order = s.orders[index];
  if (!order) return rejected("not-ordered", `"${investigation.id}" has not been ordered in phase "${phase}"`);
  // ordered, not done: the patient was never on the device — there is no result to read
  if (awaitingAcquisition(order)) return rejected("not-ready", `"${key}" has not been acquired: the patient must be at the device (${order.modality!.join(", ")})`);
  if (c.clock.mode === "simulated" && s.clock < (order.readyAt ?? order.orderedAt)) {
    return rejected("not-ready", `result "${key}" is not ready until minute ${order.readyAt}`);
  }
  if (!resultFor(c, investigation.id, phase)) return rejected("no-record", `the case has no "${investigation.id}" record for phase "${phase}"`);
  const firstTime = !s.seen.includes(key);
  if (firstTime) s.seen.push(key);
  // the clinician review: the first read (who, when) — the act after it is the resulting action
  if (!order.reviewed) s.orders[index] = { ...order, reviewed: { at: s.clock, seq: s.seq + 1, ...(a.by ? { by: a.by } : {}) } };
  ctx.events.push({ type: "result.read", key, investigationId: investigation.id, phase, firstTime });
  return accepted(actionCost(c, "read"));
}

/**
 * Acts that change management — the "resulting action" of a review (`OrderRecord.next`): an intervention (given, or
 * refused as a dose error), an order, a decision, a hold or its release, an operative step, a new investigation.
 * Gathering information (asking, examining, reading), time and bookkeeping are not.
 */
export const RESULTING_ACTS: ReadonlySet<ClinicalActionType> = new Set<ClinicalActionType>(["intervene", "order", "answer", "hold", "release-hold", "operate", "study"]);

/** The item an act concerns (an intervention, investigation, decision or study id), for `OrderRecord.next`. */
function actItem(a: ClinicalAction): string | undefined {
  switch (a.type) {
    case "intervene":
    case "hold":
    case "release-hold":
      return a.interventionId;
    case "order":
      return a.investigationId;
    case "answer":
      return a.decisionId;
    case "study":
      return a.study.op === "order" ? a.study.code : undefined;
    default:
      return undefined;
  }
}

/** Record `a` (committed at `s.seq`) as the resulting action of every reviewed order that has none yet. */
function noteResultingAct(s: SessionState, a: ClinicalAction): void {
  if (!RESULTING_ACTS.has(a.type) || a.by === "system") return;
  if (a.type === "study" && a.study.op !== "order") return;
  if (!s.orders.some((o) => o.reviewed && !o.next && o.reviewed.seq < s.seq)) return;
  const id = actItem(a);
  s.orders = s.orders.map((o) => (o.reviewed && !o.next && o.reviewed.seq < s.seq ? { ...o, next: { type: a.type, ...(id ? { id } : {}), at: s.clock, seq: s.seq } } : o));
}

function onSetPhase(ctx: Ctx, a: Action<"set-phase">): Outcome {
  const { c, s } = ctx;
  const phase = c.phases.find((p) => p.id === a.phase);
  if (!phase) return rejected("unknown-id", `unknown phase "${a.phase}"`);
  // A locked phase opens to the learner once the case has reached it (its `enterWhen` holds): a learner who looked
  // back at an earlier phase can return — the automatic transition fires only on a false→true edge.
  const reached = phase.enterWhen != null && evaluate(c, s, phase.enterWhen);
  if (!phase.learnerSwitchable && !reached) return rejected("phase-locked", `phase "${phase.id}" cannot be selected manually`);
  if (s.phase !== phase.id) {
    ctx.events.push({ type: "phase.changed", from: s.phase, to: phase.id, automatic: false });
    s.phase = phase.id;
    reachPhase(s, phase.id);
  }
  return accepted();
}

function onHint(ctx: Ctx): Outcome {
  ctx.s.hints += 1;
  ctx.events.push({ type: "hint.used", objectiveId: currentObjective(ctx.c, ctx.before)?.id ?? null });
  return accepted();
}

function onAnswer(ctx: Ctx, a: Action<"answer">): Outcome {
  const { c, s, before } = ctx;
  const decision = c.decisions.find((d) => d.id === a.decisionId);
  if (!decision) return rejected("unknown-id", `unknown decision "${a.decisionId}"`);
  const unknown = a.optionIds.filter((id) => !decision.options.some((o) => o.id === id));
  if (unknown.length) return rejected("unknown-id", `unknown option(s) ${unknown.map((u) => `"${u}"`).join(", ")} for decision "${decision.id}"`);
  const chosen = [...new Set(a.optionIds)];
  if (decision.kind === "single" && chosen.length !== 1) return rejected("invalid", `decision "${decision.id}" takes exactly one option`);
  if (has(s.decisions, decision.id)) return rejected("already-decided", `decision "${decision.id}" was already answered correctly`);
  if (!evaluate(c, before, decision.requires)) {
    return rejected("requirements-unmet", t(decision.need, c.locales[0]) || `decision "${decision.id}" is locked`);
  }
  const correctIds = decision.options.filter((o) => o.correct).map((o) => o.id);
  // single: the chosen option is correct; multiple: the chosen set equals the set of correct options (§3.1)
  const correct =
    decision.kind === "single"
      ? correctIds.includes(chosen[0])
      : chosen.length === correctIds.length && chosen.every((id) => correctIds.includes(id));
  const firstTry = !s.attempts.some((x) => x.decisionId === decision.id);
  s.attempts.push({ decisionId: decision.id, optionIds: chosen, correct, at: s.clock });
  if (correct) s.decisions[decision.id] = s.clock;
  ctx.events.push({ type: "decision.answered", decisionId: decision.id, correct, firstTry, optionIds: chosen });
  return accepted(actionCost(c, "answer"));
}

function onIntervene(ctx: Ctx, a: Action<"intervene">): Outcome {
  const { c, s, before } = ctx;
  const intervention = c.interventions.find((i) => i.id === a.interventionId);
  if (!intervention) return rejected("unknown-id", `unknown intervention "${a.interventionId}"`);
  // a checklist step's out-of-order attempts are logged but use none of its doses (`dosesGiven`, as front-ends count)
  if (maxDosesReached(s, intervention)) {
    return rejected("max-doses", `"${intervention.id}" may be given at most ${intervention.maxDoses} time(s)`);
  }
  // an explicit hold (who placed it, why) stands until its holder records a reassessment and releases it
  const hold = activeHolds(s, intervention.id)[0];
  if (hold) {
    return rejected(
      "on-hold",
      `"${intervention.id}" is on hold — placed by ${hold.placedBy}: ${hold.reason}. It needs a recorded reassessment and release by ${hold.placedBy}.`,
    );
  }
  // the order as written (`checkOrder`, read from its words whatever dose the client sent): a dose that cannot be read
  // or compared is asked about — nothing given, nothing recorded; one that conflicts with the preset is not given — a
  // dose error, kept for the debrief
  let ordered: WrittenOrder | undefined;
  if (a.ordered) {
    const check = checkOrder(a.ordered, intervention, c.patient.weightKg);
    if (check.outcome === "query") return rejected("dose-unclear", doseQueryMessage(a.ordered.text, check, intervention));
    if (check.outcome === "conflict") {
      recordDoseError(ctx, intervention, a.ordered.text, check);
      return accepted(actionCost(c, "intervene"));
    }
    ordered = { text: a.ordered.text, ...(check.dose ? { dose: { ...check.dose } } : {}) };
  }
  const appropriateness =
    intervention.contraindicatedWhen && evaluate(c, before, intervention.contraindicatedWhen)
      ? "contraindicated"
      : intervention.indicatedWhen && evaluate(c, before, intervention.indicatedWhen)
        ? "indicated"
        : "neutral";
  const invalid = intervention.checklist === true && appropriateness === "contraindicated";
  // a critical intervention given while contraindicated: the critical safety failure (an invalid attempt gave nothing)
  const critical = appropriateness === "contraindicated" && !invalid && intervention.critical === true;
  s.interventions.push({ interventionId: intervention.id, at: s.clock, appropriateness, seq: s.seq + 1, ...(invalid ? { invalid: true as const } : {}), ...(ordered ? { ordered } : {}) });
  ctx.events.push({ type: "intervention.applied", interventionId: intervention.id, appropriateness, ...(invalid ? { invalid: true as const } : {}), ...(critical ? { critical: true as const } : {}) });
  if (invalid) return accepted(actionCost(c, "intervene"));
  for (const flag of intervention.setFlags) {
    if (s.flags.includes(flag)) continue;
    s.flags.push(flag);
    ctx.events.push({ type: "flag.changed", flag, value: true });
  }
  return accepted(actionCost(c, "intervene"));
}

/** Why an order's dose is asked about (`dose-unclear`), technically: the words, and the preset they could not be checked against. */
function doseQueryMessage(text: string, check: Extract<OrderCheck, { outcome: "query" }>, intervention: Intervention): string {
  const preset = formatDose(intervention.doseSpec!);
  const dose = check.dose ? formatDose(check.dose) : "its dose";
  const why: Record<DoseQueryReason, string> = {
    strength: `${dose} cannot be compared with ${preset} without the strength`,
    weight: `${dose} cannot be compared with ${preset} without the patient's weight`,
    rate: `${dose} and ${preset} are not both rates (or both single doses)`,
    range: `"${check.words}" is a range across the preset's ends — which dose was meant is not known`,
    "no-unit": `"${check.words}" states no unit`,
    unit: `"${check.words}" is in a unit no preset is counted in`,
    count: `"${check.words}" is a count of tablets, ampoules or puffs, not an amount`,
    several: `the order states more than one dose for it (${check.words}) — which one was meant is not known`,
    partial: `${dose} is only part of ${preset}, a dose given in parts — is that the whole dose?`,
    total: `"${check.words}" is a daily total or a dose per m², not the dose to give now`,
    unreadable: `"${check.words}" cannot be read as a dose`,
  };
  return `the dose of the order "${text}" for "${intervention.id}" is not clear: ${why[check.reason]}; nothing was given — order it again with the dose as a number and its unit`;
}

/**
 * An order whose dose conflicts with the intervention's preset (`checkOrder`, through the patient's weight): records
 * the dose error and emits `dose.error` — nothing is given.
 */
function recordDoseError(ctx: Ctx, intervention: Intervention, text: string, check: Extract<OrderCheck, { outcome: "conflict" }>): void {
  const { s } = ctx;
  const preset = intervention.doseSpec!;
  // the record and the event each get their own copies (records are immutable by convention, events go out)
  const fields = () => ({ interventionId: intervention.id, text, ordered: { ...check.dose }, preset: { ...preset }, ratio: check.ratio, conflicts: [...check.conflicts], severity: check.severity });
  const record: DoseErrorRecord = { ...fields(), at: s.clock, seq: s.seq + 1 };
  s.doseErrors = [...(s.doseErrors ?? []), record];
  ctx.events.push({ type: "dose.error", ...fields() });
}

const sameHolder = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** An explicit hold on an intervention: who placed it and why (see the `hold` action). */
function onHold(ctx: Ctx, a: Action<"hold">): Outcome {
  const { c, s } = ctx;
  const intervention = c.interventions.find((i) => i.id === a.interventionId);
  if (!intervention) return rejected("unknown-id", `unknown intervention "${a.interventionId}"`);
  if (maxDosesReached(s, intervention)) return rejected("invalid", `"${intervention.id}" has already been given; there is nothing left to hold`);
  if (activeHolds(s, intervention.id).some((h) => sameHolder(h.placedBy, a.placedBy))) {
    return rejected("invalid", `${a.placedBy} already holds "${intervention.id}"`);
  }
  s.holds = [...(s.holds ?? []), { interventionId: intervention.id, placedBy: a.placedBy, reason: a.reason, at: s.clock, seq: s.seq + 1 }];
  ctx.events.push({ type: "hold.placed", interventionId: intervention.id, placedBy: a.placedBy, reason: a.reason });
  return accepted();
}

/** Release a hold after a recorded reassessment: only whoever placed it can (another holder's hold still stands). */
function onReleaseHold(ctx: Ctx, a: Action<"release-hold">): Outcome {
  const { c, s } = ctx;
  if (!c.interventions.some((i) => i.id === a.interventionId)) return rejected("unknown-id", `unknown intervention "${a.interventionId}"`);
  const standing = activeHolds(s, a.interventionId);
  if (standing.length === 0) return rejected("invalid", `"${a.interventionId}" is not on hold`);
  const mine = standing.filter((h) => sameHolder(h.placedBy, a.releasedBy));
  if (mine.length === 0) {
    const by = [...new Set(standing.map((h) => h.placedBy))].join(", ");
    return rejected("requirements-unmet", `the hold on "${a.interventionId}" was placed by ${by}; only ${by} can release it, after a recorded reassessment`);
  }
  const released = { by: a.releasedBy, reassessment: a.reassessment, at: s.clock, seq: s.seq + 1 };
  s.holds = (s.holds ?? []).map((h) => (mine.includes(h) ? { ...h, released } : h));
  ctx.events.push({ type: "hold.released", interventionId: a.interventionId, releasedBy: a.releasedBy, reassessment: a.reassessment });
  return accepted();
}

function onAdvanceTime(a: Action<"advance-time">): Outcome {
  return accepted(a.minutes);
}

function onFlag(ctx: Ctx, a: Action<"flag">): Outcome {
  const { s } = ctx;
  const present = s.flags.includes(a.flag);
  if (a.value && !present) s.flags.push(a.flag);
  if (!a.value && present) s.flags = s.flags.filter((f) => f !== a.flag);
  if (a.value !== present) ctx.events.push({ type: "flag.changed", flag: a.flag, value: a.value });
  return accepted();
}

function onNote(ctx: Ctx, a: Action<"note">): Outcome {
  ctx.s.notes.push({ at: ctx.s.clock, text: a.text });
  ctx.events.push({ type: "note.added" });
  return accepted();
}

/** Why the engine refuses a step: its code, its English message and the reason a front-end words. */
export interface StepRefusal {
  code: RejectionCode;
  message: string;
  reason?: RefusalReason;
}

/**
 * What the field answers an operative step (`onOperate` before anything is recorded): its refusal, or the step it takes
 * (and the open count at a closure, recorded with it).
 */
function operateStep(c: CaseDefinition, s: SessionState, a: Action<"operate">): { refused: StepRefusal } | { step: ProcedureStepResult; open: ReturnType<typeof closureOnOpenCount> } {
  const refuse = (code: RejectionCode, message: string, reason?: RefusalReason) => ({ refused: { code, message, ...(reason ? { reason } : {}) } });
  const def = procedureFor(c, s);
  if (!def) return refuse("invalid", "this case has no operation");
  if (!def.phases.includes(s.phase)) return refuse("phase-locked", `the operation is not under way in phase "${s.phase}"`);
  const open = a.op.op === "close" ? closureOnOpenCount(c, s) : null;
  if (open?.policy === "refuse") return refuse("requirements-unmet", openCountMessage(open));
  // the operation's first step: it opens with the equipment as recorded so far (a fault before it stays a fault)
  const field = procedureStateOf(s);
  const gate = stepPartyRefusal(c, s, a.op, a.actor) ?? seatCheck(c, { ...s, procedure: field }, a.op, a.actor);
  if (gate) return refuse(gate.code, gate.message, gate.reason);
  if (a.op.op === "insert" && passingRequired(c, s) && waitingPass(field, a.op.instrument, a.actor) < 0) {
    const to = a.actor ?? "the operator";
    return refuse("requirements-unmet", `The ${a.op.instrument} has not been passed to ${to}: in the scrub nurse's place every instrument is passed before it goes in.`, { key: "pass-first", params: { instrument: a.op.instrument, to: a.actor ?? "" } });
  }
  const step = operate(def, field, a.op, s.clock, a.actor, a.ref);
  if (step.rejected) return refuse(step.rejected.code, step.rejected.message, step.rejected.reason);
  return { step, open };
}

/**
 * Why the engine would refuse an operative step now — the reducer's own verdict on `{type: "operate", op, actor}`,
 * without taking it (docs/PROCEDURE.md §3): the step normalised as the record keeps it, the encounter started and not
 * finished, the operation under way, the count at closure, the field's gates (who takes part, the controls), the
 * passing rule and the physics. Null: it would be taken. Pure — what a front-end offers is what the engine takes (the
 * web's surgery window by place).
 */
export function operateRefusal(c: CaseDefinition, s: SessionState, op: ProcedureOp, actor?: string): StepRefusal | null {
  const a = normalised(c, s, { type: "operate", op, ...(actor !== undefined ? { actor } : {}) } as ClinicalAction) as Action<"operate">;
  const blocked = guard(s, "operate");
  if (blocked) return blocked;
  const v = operateStep(c, s, a);
  return "refused" in v ? v.refused : null;
}

/**
 * One step of the operation (docs/PROCEDURE.md §5): the field changes only here. The step comes normalised (`reduce`:
 * the stand-in surgeon is the operator, a `to` the operator no `to`); the gates only refuse — nobody the team scenario
 * makes absent takes part and someone the step hands or passes to must be of the team as it is (`stepPartyRefusal`), a
 * colleague needs the control the step is worked with (`seatCheck`), and in the scrub
 * nurse's place every instrument is passed before it goes in (`passingRequired`) — and then the field's own physics,
 * whose every change depends only on the state, the op and the actor (the web's playback replays it so). Closure reads
 * the count (docs/TEAM.md §4.3): while it is not settled, closure is refused (`team.count.closure: "refuse"`) or carried
 * out and recorded as an unsafe progression — kept for the debrief whatever is pressed later. The verdict is
 * `operateStep`'s, which `operateRefusal` asks without taking the step.
 */
function onOperate(ctx: Ctx, a: Action<"operate">): Outcome {
  const v = operateStep(ctx.c, ctx.s, a);
  if ("refused" in v) return rejected(v.refused.code, v.refused.message, v.refused.reason);
  const { step, open } = v;
  ctx.s.procedure = step.state;
  const n = step.state.counters.steps;
  ctx.events.push({ type: "procedure.step", op: a.op.op, signals: step.signals, id: `op-${n}`, step: n, seq: ctx.s.seq + 1, at: ctx.s.clock, ...(a.by ? { by: a.by } : {}), ...(a.actor ? { actor: a.actor } : {}), detail: structuredClone(a.op), ...(a.ref ? { ref: a.ref } : {}) });
  if (open && ctx.s.count) {
    ctx.s.count = { ...ctx.s.count, unsafe: [...ctx.s.count.unsafe, { what: "closure", status: open.status, missing: open.missing, unexpected: open.unexpected, at: ctx.s.clock, seq: ctx.s.seq + 1 }] };
    ctx.events.push({ type: "count.unsafe", what: "closure", status: open.status, missing: open.missing, unexpected: open.unexpected });
  }
  return accepted(ctx.c.clock.mode === "simulated" ? step.minutes : 0);
}

function openCountMessage(open: { status: string; missing: string[]; unexpected: string[] }): string {
  const parts = [open.missing.length ? `missing: ${open.missing.join(", ")}` : "", open.unexpected.length ? `not in the count: ${open.unexpected.join(", ")}` : ""].filter(Boolean);
  return `the count is ${open.status}${parts.length ? ` (${parts.join("; ")})` : ""}: closure waits for a reconciled count, or an escalation and a clear scan of the patient`;
}

/** A count's figures for its event: stage, accounted for of the items in the count, missing, not in the count. */
function countFigures(r: NonNullable<SessionState["count"]>, e: Extract<NonNullable<SessionState["count"]>["entries"][number], { op: "count" }>) {
  const { expected, transferred } = countLedger(r);
  const of = expected.filter((id) => !transferred.includes(id)).length;
  const missing = e.missing ?? [];
  return { stage: e.stage, accounted: of - missing.length, of, missing, unexpected: e.unexpected ?? [] };
}

/** A new investigation's order, acquisition, release or review (docs/STUDIES.md). A retried order is unchanged. */
function onStudy(ctx: Ctx, a: Action<"study">): Outcome {
  const r = applyStudy(ctx.c, ctx.s, a.study);
  if (!r.ok) return rejected(r.code, r.message);
  if (!r.changed) return { kind: "unchanged" };
  ctx.s.studies = r.record;
  const code = a.study.op === "order" ? a.study.code : (r.record.orders.find((o) => o.id === r.id || o.accessions.includes(r.id ?? ""))?.code ?? "");
  ctx.events.push({ type: "study.recorded", op: a.study.op, code, id: r.id ?? "", ...(a.study.op === "wait" ? { reason: a.study.reason } : {}) });
  return accepted();
}

/** A step of anaesthesia responsibility: a relief requested or arrived, a hand-over accepted (`engine/anaesthesia.ts`). */
function onAnaesthesia(ctx: Ctx, a: Action<"anaesthesia">): Outcome {
  const r = applyAnaesthesia(ctx.c, ctx.s, a.anaesthesia);
  if (!r.ok) return rejected(r.code, r.message);
  ctx.s.anaesthesia = r.record;
  ctx.events.push({ type: "anaesthesia.recorded", op: a.anaesthesia.op, responsible: r.record.responsible, ...(r.record.relief ? { relief: r.record.relief } : {}) });
  return accepted();
}

/**
 * The operation's equipment supply (docs/PROCEDURE.md "Equipment"): no picture without a working camera and light
 * source; without gas the pneumoperitoneum is lost at once. The same supply again changes nothing.
 */
/**
 * What the equipment supplies, recorded apart from the operation (`SessionState.equipment`); an operation under way
 * follows it (no gas: the pneumoperitoneum is lost). Before the operation opens it is an equipment fault only — no
 * operative state is made, nothing counts as begun.
 */
function onProcedureSupply(ctx: Ctx, a: Action<"procedure-supply">): Outcome {
  const p = ctx.s.procedure;
  const was = p?.supply ?? ctx.s.equipment;
  const now = { image: was?.image !== false, gas: was?.gas !== false };
  if (now.image === a.supply.image && now.gas === a.supply.gas) return { kind: "unchanged" };
  ctx.s.equipment = { image: a.supply.image, gas: a.supply.gas, ...(a.supply.source ? { source: a.supply.source } : {}) };
  let deflated = false;
  if (p) {
    const next = structuredClone(p);
    next.supply = { image: a.supply.image, gas: a.supply.gas };
    deflated = !a.supply.gas && next.insufflated;
    if (deflated) {
      next.insufflated = false;
      next.pressure = 0;
    }
    ctx.s.procedure = next;
  }
  ctx.events.push({ type: "procedure.supply", image: a.supply.image, gas: a.supply.gas, ...(a.supply.source ? { source: a.supply.source } : {}), ...(deflated ? { deflated: true as const } : {}) });
  return accepted();
}

/** A step of a staff member's response to a critical alarm (`engine/alarm.ts`); an unchanged one changes nothing. */
function onAlarmResponse(ctx: Ctx, a: Action<"alarm-response">): Outcome {
  const r = applyAlarm(ctx.s, a.alarm);
  if (!r.ok) return rejected(r.code, r.message);
  if (!r.changed) return { kind: "unchanged" };
  ctx.s.alarms = r.alarms;
  const by = "by" in a.alarm ? a.alarm.by : undefined;
  ctx.events.push({ type: "alarm.response", op: a.alarm.op, id: r.id, vital: a.alarm.vital, ...(by ? { by } : {}), ...(a.alarm.op === "blocked" ? { reason: a.alarm.reason } : {}) });
  return accepted();
}

/** An entry of the surgical count's record (docs/TEAM.md §4.3), by item identity. */
function onCount(ctx: Ctx, a: Action<"count">): Outcome {
  const { c, s } = ctx;
  const r = applyCount(c, s.count, a.count, s.clock, s.seq + 1);
  if (!r.ok) return rejected(r.code, r.message);
  s.count = r.record;
  const e = r.entry;
  ctx.events.push({
    type: "count.recorded",
    op: e.op,
    staff: e.staff,
    status: countStatus(r.record),
    ...(e.op === "count" ? countFigures(r.record, e) : {}),
    ...(e.op === "scan" ? { detected: e.detected } : {}),
  });
  return accepted();
}

function onFinish(ctx: Ctx): Outcome {
  const p = progress(ctx.c, ctx.s);
  if (!p.complete) return rejected("objectives-incomplete", `${p.total - p.done} objective(s) still open`);
  ctx.s.finished = true;
  ctx.events.push({ type: "case.finished", timedOut: false });
  return accepted();
}

function dispatch(ctx: Ctx, a: ClinicalAction): Outcome {
  switch (a.type) {
    case "start":
      return onStart(ctx, a);
    case "ask":
      return onAsk(ctx, a);
    case "examine":
      return onExamine(ctx, a);
    case "order":
      return onOrder(ctx, a);
    case "read":
      return onRead(ctx, a);
    case "acquire":
      return onAcquire(ctx, a);
    case "set-phase":
      return onSetPhase(ctx, a);
    case "hint":
      return onHint(ctx);
    case "answer":
      return onAnswer(ctx, a);
    case "intervene":
      return onIntervene(ctx, a);
    case "advance-time":
      return onAdvanceTime(a);
    case "flag":
      return onFlag(ctx, a);
    case "note":
      return onNote(ctx, a);
    case "operate":
      return onOperate(ctx, a);
    case "hold":
      return onHold(ctx, a);
    case "release-hold":
      return onReleaseHold(ctx, a);
    case "count":
      return onCount(ctx, a);
    case "study":
      return onStudy(ctx, a);
    case "anaesthesia":
      return onAnaesthesia(ctx, a);
    case "alarm-response":
      return onAlarmResponse(ctx, a);
    case "procedure-supply":
      return onProcedureSupply(ctx, a);
    case "finish":
      return onFinish(ctx);
  }
}

/* ------------------------------------------------------------------ */
/* reduce / replay                                                     */
/* ------------------------------------------------------------------ */

function rejection(s: SessionState, action: ClinicalActionType, code: RejectionCode, message: string, a?: ClinicalAction, reason?: RefusalReason): ReduceResult {
  // a refused operative step carries what was asked and where in the record (the scope shows it in order)
  const op = a?.type === "operate" ? { at: s.clock, after: s.seq, detail: structuredClone(a.op), ...(a.actor ? { actor: a.actor } : {}) } : {};
  const why = reason ? { reason: structuredClone(reason) } : {};
  return { state: s, events: [{ type: "action.rejected", action, code, message, ...op, ...why }], rejected: { code, message, ...why } };
}

/** An operative step as the field records it (`normaliseStep`: the stand-in is the operator, a `to` the operator none). */
function normalised(c: CaseDefinition, s: SessionState, a: ClinicalAction): ClinicalAction {
  if (a.type !== "operate") return a;
  const { op, actor } = normaliseStep(c, s, a.op, a.actor);
  if (op === a.op && actor === a.actor) return a;
  const { actor: _asked, ...rest } = a;
  return { ...rest, op, ...(actor !== undefined ? { actor } : {}) };
}

function guard(s: SessionState, type: ClinicalActionType): { code: RejectionCode; message: string } | null {
  if (s.finished) return { code: "finished", message: "the case has finished" };
  if (!s.started && !PRE_START_ALLOWED.has(type)) return { code: "not-started", message: "start the case first" };
  return null;
}

/**
 * Why a malformed start is refused when what it chose is not even an id — a variant, a team scenario or a line-up typed
 * as a name ("Three surgeons"): the reason of a choice the case does not have (`unknown-*`, the first such choice; a
 * line-up or a scenario of a case with no team: `no-team`) — what a front-end words, as for any id the case lacks.
 * Undefined for a start that parses, or is malformed otherwise. The reducer gives it to such a start's refusal; a
 * front-end that checks an action before sending it asks it too.
 */
export function malformedStartReason(c: CaseDefinition, action: unknown): RefusalReason | undefined {
  if (typeof action !== "object" || !action || (action as { type?: unknown }).type !== "start") return undefined;
  if (ClinicalActionSchema.safeParse(action).success) return undefined;
  const choice = action as Record<string, unknown>;
  for (const field of ["variant", "team", "lineup"] as const) {
    const value = choice[field];
    if (value === undefined || IdSchema.safeParse(value).success) continue;
    if (field === "variant") return startReason("unknown-variant", asked(value));
    if (!c.team) return startReason("no-team");
    return startReason(field === "team" ? "unknown-scenario" : "unknown-lineup", asked(value));
  }
  return undefined;
}

function describeInvalid(action: unknown, issues: { path: (string | number)[]; message: string }[]): string {
  const first = issues[0];
  const where = first && first.path.length ? `${first.path.join(".")}: ` : "";
  return `invalid action${typeof action === "object" && action && "type" in action ? ` "${String((action as { type: unknown }).type)}"` : ""}: ${where}${first?.message ?? "malformed"}`;
}

/**
 * Apply one action. Rejections return the input state unchanged with a
 * single `action.rejected` event and `rejected` set. Accepted actions return
 * a new state, the action's events and the events of everything that
 * followed from it (results ready, scenario events, alarms, phase changes,
 * objectives, timeout). `opts.recorded`: the action replays an accepted
 * record (`ReduceOptions`).
 */
export function reduce(c: CaseDefinition, s: SessionState, a: ClinicalAction, opts: ReduceOptions = {}): ReduceResult {
  const parsed = ClinicalActionSchema.safeParse(a);
  if (!parsed.success) {
    const type = (typeof a === "object" && a && "type" in a ? String(a.type) : "invalid") as ClinicalActionType;
    return rejection(s, type, "invalid", describeInvalid(a, parsed.error.issues), undefined, type === "start" ? malformedStartReason(c, a) : undefined);
  }
  const action = normalised(c, s, parsed.data);
  const blocked = guard(s, action.type);
  if (blocked) return rejection(s, action.type, blocked.code, blocked.message, action);

  const ctx: Ctx = { c, before: s, s: cloneState(s), events: [], ...(opts.recorded ? { recorded: true } : {}) };
  const outcome = dispatch(ctx, action);
  if (outcome.kind === "rejected") return rejection(s, action.type, outcome.code, outcome.message, action, outcome.reason);
  if (outcome.kind === "unchanged") return { state: s, events: ctx.events };

  ctx.s.seq += 1;
  noteResultingAct(ctx.s, action);
  if (ctx.s.started && !ctx.s.finished) {
    const timeline = openTimeline(c, s, ctx.s, ctx.events);
    settle(timeline);
    if (outcome.cost > 0) advanceClock(timeline, ctx.s.clock + outcome.cost);
  }
  // a place in the team: the reference path up to the team's phase is the team's work, done with the start
  if (action.type === "start" && ctx.s.seat) {
    const joined = joinTeam(c, ctx.s);
    if ("refused" in joined) return rejection(s, action.type, "invalid", joined.refused, action, startReason("place-join", { place: ctx.s.seat }));
    return { state: joined.state, events: [...ctx.events, ...joined.events] };
  }
  return { state: ctx.s, events: ctx.events };
}

/**
 * Replay actions from a fresh session. Rejected actions are recorded and skipped. `opts.recorded`: the actions are a
 * record an engine accepted before (a resume: `ReduceOptions`).
 */
export function replay(c: CaseDefinition, actions: ClinicalAction[], opts: ReduceOptions = {}): ReplayResult {
  let state = createSession(c);
  const events: DomainEvent[] = [];
  const rejections: ReplayRejection[] = [];
  actions.forEach((action, index) => {
    const result = reduce(c, state, action, opts);
    state = result.state;
    events.push(...result.events);
    if (result.rejected) rejections.push({ index, action, ...result.rejected });
  });
  return { state, events, rejections };
}
