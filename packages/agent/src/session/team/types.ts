/**
 * The team's records (docs/TEAM.md §3): what was said (messages, with delivery, read-back and the sender's
 * verification kept apart), what was done (action receipts: the stable action id, who acted, on what, for
 * whom, the outcome and the world version after it), what each member is doing (tasks) and what each member
 * knows (observations with an evidence reference). Plain JSON: the whole state is a checkpoint.
 */
import type { DirectionName, InjuryKind, InstrumentId, ProcedureOp, ProcedureOpType, TeamDuty, TeamInform, TeamNeed, ZoomLevel } from "@clinicalcraft/core";
import type { NavGoal } from "@clinicalcraft/world";
import type { Bilingual } from "./i18n.js";

/**
 * A member's body (core `memberBody`): `staff:<id>`; the learner's avatar for the learner's own member — the surgeon
 * while the learner operates, the place's member while they hold a place in the team —; the stand-in's staff body for
 * the surgeon while the learner holds a place.
 */
export type MemberId = string;

/**
 * What can be asked of a colleague in the operative field (docs/TEAM.md §4.4, `team ask`): hold traction with the
 * instrument in a port (`traction`: `port`, `structure`, `direction`, `force`), let go (`release`: a `port`, or all they
 * hold), take the camera (`camera`: the camera `port`), aim it (`aim`: a `region`, and a `zoom`), go closer or wider
 * (`zoom`), pass an instrument (`pass`: `instrument`).
 */
export type FieldAskOp = "traction" | "release" | "camera" | "aim" | "zoom" | "pass";

/** A request about the operative field, as it is said and read back (`TeamMessage.about.field`, `TeamTask.field`). */
export interface FieldAsk {
  op: FieldAskOp;
  port?: string;
  structure?: string;
  direction?: DirectionName[];
  force?: "gentle" | "firm" | "excessive";
  region?: string;
  zoom?: ZoomLevel;
  instrument?: InstrumentId;
}

/**
 * One step of the stand-in surgeon's plan (docs/TEAM.md §4.5): an operative step of the case's reference solution, in
 * order — `k`, its index among them, is the plan step's own number (`standin:<k>`, the ref the field records it with).
 * `actor`: the colleague the reference gives it to (their own step, not the stand-in's: asked of them). `joined`: done
 * by the system when the learner joined the team (the place's start, `SessionState.joined`) — recorded with no ref,
 * done all the same.
 */
export interface PlanStep {
  k: number;
  op: ProcedureOp;
  actor?: string;
  joined?: true;
}

/** An injury a member can tell is there (`MemberView.injuries`): the field shows it, or a colleague said it aloud. */
export interface SeenInjury {
  kind: InjuryKind;
  /** The operator has said it aloud (`recognise` with no actor). */
  recognised: boolean;
  /** The colleague who said it aloud first (a staff id), when one did. */
  calledBy?: string;
}

/**
 * A request of the stand-in surgeon's under way (`TeamTask.request`, one at a time; docs/TEAM.md §4.5): what it is for
 * (`key`: `camera:<k>` — the camera after its scope insert —, `aim:<k>`, `closer:<k>`, `wider:<k>`, `exposure:<k>` — a
 * traction lost before plan step `k` —, `scope:<k>` — the scope put back —, each of these asked a second time as
 * `<key>#2`; `pass:<ref>`; `step:<k>` — a colleague's own step of the reference, or one of its own it hands on —;
 * `stop:<k>` — after the learner stopped its call-out —, `cannot:<k>` — after it could not go on: both answered by the
 * learner's confirmation), to whom, the request about the field (none for `stop` and `cannot`), the thread it is said
 * in, how many times it was said, the round it was last said or confirmed in, whether its read-back was confirmed and
 * whether it was declined.
 */
export interface StandInRequest {
  key: string;
  to: MemberId;
  field?: FieldAsk;
  thread: string;
  times: number;
  since: number;
  confirmed?: boolean;
  declined?: boolean;
}

export type MessageKind =
  /** Ask a colleague to do something (an instrument for someone). */
  | "request"
  /** The receiver repeats the request back (TeamSTEPPS check-back, step 2). */
  | "readback"
  /** The sender confirms the read-back is right (check-back, step 3). */
  | "confirm"
  /** Something done or found, told to whoever is owed it. */
  | "report"
  /** The receiver cannot do it, and why. */
  | "decline"
  /** Raised to the surgeon or the person responsible: the team cannot resolve it alone. */
  | "escalate"
  /** Something noticed, said aloud (a need). */
  | "notice";

export interface TeamMessage {
  id: string;
  /** The conversation it belongs to (one task's exchange). */
  thread: string;
  from: MemberId;
  to: MemberId;
  kind: MessageKind;
  /** What was said, in both languages. */
  text: Bilingual;
  /**
   * What it is about: the need, the item type, the person it is for; a decline's reason code; a count (`count` of
   * `of` accounted for, by item: the `ids` counted at `stage`, what was `missing` or not in the count —
   * `unexpected`), a hold on closure (`hold`), a recount asked for (`recount`), an item set aside off the field
   * (`setAside`: not in the count); information (`info`: the case's history item, `fact`: its recorded answer as said);
   * a request about the operative field (`field`: traction, letting go, the camera, a pass — read back and confirmed
   * like any request); the call-out before the stand-in's critical step (`callout`: the step and the handle it is done
   * to — a bail-out's strategy —, said as a `notice`; a `request` about it is the stand-in's stop after the learner said
   * Stop: "Stopped — tell me what you see.", answered with a confirmation).
   */
  about: {
    need?: string;
    item?: string;
    info?: string;
    fact?: Bilingual;
    for?: MemberId;
    reason?: string;
    count?: number;
    of?: number;
    ids?: string[];
    missing?: string[];
    unexpected?: string[];
    stage?: "closing" | "recount";
    setAside?: string[];
    hold?: boolean;
    recount?: boolean;
    /** Scan the patient for a retained item of the count (the stand-in's ask at closure on an escalated count). */
    scan?: boolean;
    field?: FieldAsk;
    callout?: { op: ProcedureOpType; handle: string };
  };
  room: string;
  patient: string | null;
  /** Simulated minute and scheduler round when it was said. */
  at: number;
  round: number;
  /** Observation and receipt ids the sender relied on. */
  evidence: string[];
  replyTo?: string;
  /** Heard by the recipient (in the room, or a relief colleague by phone). */
  delivered: boolean;
  /** The recipient has taken it in. */
  read: boolean;
  /** For a request: the receiver read it back (check-back step 2) and the sender verified it (step 3). */
  readBack?: boolean;
  verified?: boolean;
}

/** One world act of a member, as the world recorded it. */
export interface ActionReceipt {
  /** The stable action id (a retried id returns the recorded result: exactly once). */
  id: string;
  actor: MemberId;
  /** A world operation (`navigate`, `hand_over`…), or `operate`: a step in the operative field (`step`). */
  operation: string;
  /** `operate`: the step, as it was asked of the field (its `op`). */
  step?: ProcedureOpType;
  target?: string;
  /** Who it was for (a hand-over's recipient). */
  recipient?: MemberId;
  /** Who set the task in motion (the true initiator, kept through every step). */
  initiator: MemberId;
  outcome: "completed" | "failed" | "cancelled";
  code?: string;
  message: string;
  /**
   * `operate`, refused: the field's reason in both languages, as the learner is told it (when the field gives one; a
   * front-end shows it in the learner's language — `code` and `message` are the tool's own, English).
   */
  reason?: Bilingual;
  /** `operate`, refused because the learner answered the stand-in's call-out Stop (not by a rule). */
  byLearner?: boolean;
  worldVersion: number;
  at: number;
  /** Simulated seconds the act took (walking, the operation). */
  seconds?: number;
  round: number;
  task: string;
}

export type TaskStatus = "open" | "asked" | "accepted" | "waiting" | "done" | "declined" | "escalated";

/** The circulating nurse's work on a count discrepancy: the hold, the search, the recount. */
export interface CountCheck {
  /** Items expected (the baseline). */
  of: number;
  /** Every count reported so far. */
  counted: number[];
  /** The surgeon read the hold back (check-back). */
  held?: boolean;
  /** The surgeon reported the wound checked. */
  wound?: boolean;
  /** Search places done, in order; the one being walked to. */
  searched: string[];
  at?: string;
  /** The latest count's missing items and items not in the count (by id). */
  missing?: string[];
  unexpected?: string[];
  /** Items not in the count the circulating nurse took off the field (documented). */
  setAside?: string[];
}

export interface TeamTask {
  id: string;
  /**
   * `supply`: see that someone gets an item (the circulator's); `deliver`: take an item to someone (the scrub
   * nurse's); `count`: a count (the counter's); `check`: a count discrepancy seen through — hold, search, recount
   * (the circulator's); `wound`: the surgeon checks the wound (the simulated surgeon's); `inform`: see that information
   * a colleague holds reaches the person who needs it, read back (the circulator's; `item` is the history item);
   * `assist`: a request about the operative field seen through — read back, walked to the table, the port taken, the
   * step done, reported (an assistant's, the scrub nurse's pass; `field`) — or the camera holder's own following of the
   * work (`followed`); `operate`: the operator's own plan (the stand-in surgeon's; `cursor`); `scan`: the patient
   * scanned for a retained item of the count with a device in the room, asked by the surgeon (the circulating nurse's).
   */
  kind: "supply" | "deliver" | "count" | "check" | "wound" | "inform" | "assist" | "operate" | "scan";
  need: string;
  /** Equipment type id. */
  item: string;
  /** The item chosen (once located). */
  itemId?: string;
  for: MemberId;
  owner: MemberId;
  initiator: MemberId;
  /** `supply`: the colleague asked. */
  assignee?: MemberId;
  thread: string;
  status: TaskStatus;
  /** Round of the last status change (deadlines count from it). */
  since: number;
  /** Colleagues already asked (rerouting skips them). */
  tried: MemberId[];
  /** World acts so far (the next action id). */
  acts: number;
  /** Verified against the world: the person it was for holds the item. */
  verified?: boolean;
  /** `supply`: items of that type the person already held when the need was noticed (they do not count). */
  had?: string[];
  /** Where a multi-step task has got to (`wound`: `searched` once the wound was searched). */
  step?: string;
  /** `wound`: what the search brought to light (the items it revealed), the items then taken out. */
  found?: string[];
  /** `deliver`: the items looked for where the member believed they lay out of sight (each once, `lookFor`). */
  looked?: string[];
  /** `count`: the number counted; `check`: the discrepancy's progress. */
  counted?: number;
  count?: CountCheck;
  /** Where the world pointed after a refusal for reach or sight (walk there, then act again). */
  goal?: NavGoal;
  /**
   * `inform`: who holds it, the interventions it holds up (the scenario's `blocks`, one or several), and when the case
   * recorded it as known to the person (the read-back confirmed).
   */
  holder?: MemberId;
  blocks?: string[];
  relayed?: { at: number; round: number };
  /** `inform`: the information as the holder reported it (said again if the read-back is wrong). */
  fact?: Bilingual;
  /** `assist`: what was asked of the operative field (the request's `about.field`). */
  field?: FieldAsk;
  /**
   * `assist`, the camera holder's own task of following the work (need `field:follow`; docs/TEAM.md §4.4): the
   * operator's working region and the camera's aim when they last looked — the work moved on since, they aim there; the
   * camera aimed elsewhere since (someone asked for it), it stays there until the work moves on.
   */
  followed?: { working: string | null; at: string | null };
  /**
   * `operate`: where the operator's plan has got to (the next reference step, `PlanStep.k`) — kept for the record only:
   * the plan is read from the field's own record (`ProcedureState.refs`) every round, never from here.
   */
  cursor?: number;
  /** `operate`: the stand-in's request about the field under way (one at a time). */
  request?: StandInRequest;
  /**
   * `operate`, closure on a count not settled (docs/TEAM.md §4.5): what the count needs (`count` — a count; `scan` — a
   * scan that excludes a retained item) at the count's status it was asked at (`at`), whom the stand-in asks now, how
   * many times (at most twice) and when last, the thread it last asked in (`thread`; absent in teams saved before), and
   * whom it gave up on before (in turn) — the learner's place among them: their count is no longer theirs to say.
   */
  countAsk?: { need: "count" | "scan"; at: string; to: MemberId; times: number; since: number; gaveUp: MemberId[]; thread?: string };
  /** `operate`: the requests already seen through, declined or given up, by key: never made again. */
  requested?: string[];
  /** `operate`: of those, the ones declined or given up — not done: the stand-in did, or does, the thing itself. */
  undone?: string[];
  /** `operate`: the step the field last refused (its ref), how many times in a row, and the refusal's code. */
  failed?: { ref: string; times: number; code?: string };
  /**
   * `operate`: the step through a device (its ref) the stand-in last walked for — to where the world's check of the
   * device's operation passes (`DeviceStep.at`): walked to once, then the step is done from where the walk ended.
   */
  walked?: string;
  /**
   * `operate`: the stand-in's post at the table that walk left (`DeviceStep.at.from`, a point goal with the heading it
   * stood with there): walked back to once that step is done, before the operation goes on, arriving turned as it stood
   * (to the patient) — unless another body stands there by then (it works on from where it is).
   */
  post?: NavGoal;
  /** Why it ended this way (declined, escalated): a short code, and what was said. */
  reason?: string;
  reasonText?: Bilingual;
}

export interface Observation {
  id: string;
  round: number;
  at: number;
  /** `inform`: an information need noticed; `info`: information this member holds (learned before: `ref` is the history item). */
  kind: "need" | "message" | "receipt" | "seen" | "holder" | "inform" | "info";
  /** The message, receipt, need or entity it refers to. */
  ref: string;
  fact: string;
}

export interface MemberState {
  id: MemberId;
  /** The facility staff id (`or-7.scrub-nurse`), or `surgeon`. */
  staff: string;
  duties: TeamDuty[];
  /** Unread messages addressed to this member. */
  inbox: string[];
  memory: Observation[];
  /** A colleague from outside the room the team may call (scenario `relief`). */
  relief: boolean;
  /** Not available (scenario `absent`). */
  absent: boolean;
}

export const TEAM_STATE_VERSION = 2 as const;

/**
 * Where the assigned scenario is (docs/TEAM.md §5): `pending` — the team's phases have not begun, nothing is set up
 * in the world yet (a session saved before the operation); `active` — set up once in the world, the team working;
 * `completed` — everything it set in motion has ended. Saved and restored with the team: a restore sets the scenario
 * up only while it is still pending, so a reload before the operation activates the same obligations as a run that
 * was never interrupted, and one after it never sets anything up twice.
 */
export type TeamLifecycle = "pending" | "active" | "completed";

export interface TeamState {
  version: typeof TEAM_STATE_VERSION;
  scenario: string | null;
  lifecycle: TeamLifecycle;
  /** When the scenario was set up in the world: the round, the simulated minute and the world version after it. */
  setup?: { round: number; at: number; worldVersion: number };
  round: number;
  /** Next id number (messages, observations, tasks). */
  seq: number;
  members: MemberState[];
  messages: TeamMessage[];
  receipts: ActionReceipt[];
  tasks: TeamTask[];
  /** Item entity → the task that claimed it (two tasks never carry one item). */
  claims: Record<string, string>;
  /** Action ids already carried out (never run twice, across a save and restore). */
  completed: string[];
  /** Needs already posted (by id). */
  posted: string[];
  /** Needs posted during the session beyond the scenario's (the surgeon asked for something). */
  extra: TeamNeed[];
  /** Information needs of the scenario posted (by id), once each's `when` held (absent until the first). */
  informed?: string[];
  /** The count (a case team with `count`): the baseline and what happened, for the record and the benchmark. */
  count?: CountLedger;
}

/**
 * The team's own record of its work on the count (docs/TEAM.md §4.3) — the timing and the holds, for the benchmark.
 * The count itself (which items, missing, not in the count, escalated, settled) is the case's count record
 * (`SessionState.count`); `outcome` and `closedOnHold` are read from it.
 */
export interface CountLedger {
  item: string;
  /** Items in the count (the baseline). */
  baseline: number;
  /** Round the count fell due; a discrepancy was raised (the hold asked for); the count was settled. */
  dueRound?: number;
  detectedRound?: number;
  settledRound?: number;
  /** `correct` first time; `reconciled` after a search; `unresolved` (escalated). */
  outcome?: "correct" | "reconciled" | "unresolved";
  /** Holds on closure asked for. */
  holds: number;
  /** Closure began while a discrepancy was unresolved. */
  closedOnHold?: boolean;
}

/** How the team advances: on its own after each act of the learner, one round at a time (`step` ops), or not at all. */
export type TeamAutonomy = "auto" | "step" | "off";
/** Who answers as the surgeon: the learner (learner mode), or the team's simulated surgeon (observer mode). */
export type SurgeonMode = "learner" | "simulated";

/**
 * The team, saved (a session snapshot's `team`, a transcript `team` item): everything a restored session needs to
 * carry on mid-task — inboxes, tasks, claims, receipts and the action ids already carried out (never run twice).
 */
export interface TeamCheckpoint {
  format: "clinicalcraft-team@1";
  state: TeamState;
  autonomy: TeamAutonomy;
  surgeon: SurgeonMode;
}

/**
 * What a member decides to do this round (at most one): say something; act in the world (`act`, the action bus); take
 * a step in the operative field (`operate`: the `operate` tool with the member's own body, through the team's caller —
 * carried out once, under the task's next action id, or under `ref` when the step is a plan step of the stand-in
 * surgeon's: `standin:<k>`, the field's own record of it); look at the field (`observe`: the `observe_field` tool,
 * through the team's caller); or change their own tasks. A world act with a `ref` is the stand-in's step of the
 * operation through a device that offers it (the tower's gas: docs/TEAM.md §4.5), recorded with that ref.
 */
export type Proposal =
  | { kind: "say"; to: MemberId; message: Pick<TeamMessage, "thread" | "kind" | "text" | "about" | "evidence"> & { replyTo?: string }; patch?: TaskPatch[] }
  | { kind: "act"; task: string; operation: string; targetId?: string; goal?: NavGoal; parameters?: Record<string, unknown>; recipient?: MemberId; ref?: string; patch?: TaskPatch[] }
  | { kind: "operate"; task: string; op: ProcedureOp; ref?: string; patch?: TaskPatch[] }
  | { kind: "observe"; task: string; patch?: TaskPatch[] }
  | { kind: "update"; patch: TaskPatch[] };

/** A change to the task list: a new task, or fields of an existing one. */
export type TaskPatch = { create: TeamTask } | { id: string; set: Partial<TeamTask> } | { claim: string; task: string } | { release: string } | { read: string };

/** An information need as the team knows it (the scenario's, once noticed). */
export interface KnownInform {
  need: TeamInform;
  /** The body the information is for, and the body that holds it. */
  forId: MemberId;
  holderId: MemberId;
  noticedBy: MemberId;
}

/** A need as the team knows it (the scenario's need, once noticed). */
export interface KnownNeed {
  need: TeamNeed;
  /** The body the need is for. */
  forId: MemberId;
  noticedBy: MemberId;
}
