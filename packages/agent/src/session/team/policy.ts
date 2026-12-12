/**
 * The team's offline policies (docs/TEAM.md §4): what each member does next, from their own view only —
 * what their body perceives, what was said to them, and the tasks they carry. Pure and deterministic: the
 * same view gives the same proposal, so a replay needs no model and a restored session decides as the
 * original did. A member proposes at most one thing per round: a message, a world act, or a change to
 * their tasks.
 *
 * - `circulate` (the circulating nurse): notices a need and says so; chooses whom to ask (a colleague whose
 *   duty it is, free and in the room — nearest first; a relief colleague after them; one who is busy is worth
 *   waiting for a while); verifies the read-back (check-back); watches for the result and verifies it
 *   physically (she sees the person it was for holding an item of that type); reroutes when the colleague
 *   does not answer or cannot do it; escalates to the person it was for when nobody can, saying why.
 * - `instruments` (the scrub nurse): reads a request back and waits for the confirmation; locates an item of
 *   that type she can see in the room (claiming it, so two tasks never carry one item), picks it up, reaches
 *   the person and hands it over, then reports; declines with the reason when she cannot. Asked for an instrument
 *   in the operative field ("Maryland, please"), she passes it into the asker's hand (`./assistant.ts`); never unasked.
 * - `assist` (an assistant at the table, `./assistant.ts`): reads back a request about the field — traction, letting go,
 *   the camera —, walks to the table, takes the port, does it and reports; holding the camera, follows the work.
 * - `surgeon`: the simulated surgeon of observer mode (`./surgeon.ts`) acknowledges what is escalated to them, reads back
 *   information told to them and checks the wound when asked; while the learner holds a place in the team, the stand-in
 *   surgeon (`./operator.ts`) — the surgeon duty on a member of staff's body — operates along the case's reference path,
 *   asking the team for its part (and reads back information told to it, as any surgeon does).
 * - information (docs/TEAM.md §4.7): whoever holds it reports it back when asked (any duty; `inform`: a colleague
 *   who holds information); the circulating nurse notices the need, asks the one named member who holds it, tells
 *   the person who needs it and confirms their read-back — or escalates, saying why, and what it held up still waits.
 *
 * A request about the operative field said to anyone else of the team is declined with the reason (their controls do
 * not cover it), naming who may be handed it instead.
 *
 * Knowledge: a member uses only what is in their view. An item is used only when the member perceives it
 * now (a remembered one may have been moved since: she looks where she last saw it, in the room she is in,
 * and it is not there).
 */
import { informBlocks, type Controls, type CountStatus, type FieldView, type TeamDuty } from "@clinicalcraft/core";
import { PRIMARY_ACTOR, type NavGoal } from "@clinicalcraft/world";
import { answerField, assist, fieldWork, isFieldMessage } from "./assistant.js";
import { bothList, phrase, type Bilingual, type TeamPhrase } from "./i18n.js";
import { operator } from "./operator.js";
import { afterScan, scanAsked, scanStep } from "./scan.js";
import { surgeon } from "./surgeon.js";
import type { KnownInform, KnownNeed, MemberId, MemberState, PlanStep, Proposal, SeenInjury, TaskPatch, TeamMessage, TeamTask } from "./types.js";

/** A step of the operation a device in the team's room offers now (a tower's gas: its operation, with the step's parameters). */
export interface DeviceStep {
  id: string;
  operation: string;
  parameters?: Record<string, unknown>;
  /**
   * Where the member works it from, as the world's own check of the operation has it (the walk to `{interact, id,
   * operation}`, planned with `clear`, EMBODIED §7): `goal` and the metres to walk there first (0: where they stand);
   * null: no spot it can be done from — they act where they are, and its refusal is said. Absent: not planned (the
   * walk is to the operation's goal itself, when it is time to go). `from`, with a walk: the spot they leave (a point
   * goal where they stand now, with the heading they stand with: `yaw`) — the stand-in surgeon's post at the table,
   * walked back to once the step is done, arriving turned as it stood (to the patient).
   */
  at?: { goal: NavGoal; walk: number; from?: NavGoal } | null;
}

/** An item of a type, as the member knows of it. */
export interface ItemSighting {
  id: string;
  /** Who holds it now, when the member can tell (null: it lies somewhere). */
  holder: MemberId | null;
  /** Perceived now (seen, or within sight nearby); else only remembered where it was last seen. */
  perceived: boolean;
  /** Within the member's reach now (they can pick it up). */
  inReach: boolean;
  /** Where the member believes it is: in the team's room. */
  inRoom: boolean;
  /** Metres from the member. */
  distance: number;
  /** In service (an item taken out of service is not used). */
  usable: boolean;
}

export interface ColleagueView {
  id: MemberId;
  duties: readonly TeamDuty[];
  /** In the team's room now, and not on a break. */
  present: boolean;
  /** Carrying a task of their own that is not finished. */
  busy: boolean;
  relief: boolean;
  /** Not available (a break): never asked. */
  absent: boolean;
  /** Metres from the member (Infinity: elsewhere). */
  distance: number;
  /** Their controls in the operative field (core `bodyControls`), when the view knows them. */
  controls?: Controls;
  /**
   * The operating table's tasks they may be handed now (`checkTaskScope`: by control — never the body that operates,
   * the colleague standing by, or one the field takes no part from), when the view knows them.
   */
  handed?: readonly string[];
}

/** The count as a member can know it (docs/TEAM.md §4.3): by item identity, from the case's count record. */
export interface CountView {
  /** Equipment type counted. */
  item: string;
  /** Items in the count: the baseline, plus documented additions, less documented transfers off the field. */
  of: number;
  /** The count is due now. */
  due: boolean;
  /** Where the circulating nurse searches, in order (entity ids). */
  places: readonly string[];
  name: Bilingual;
  /** The items of the type the team in the room can account for now (lying in the room, or in anyone's hands there), by id. */
  seen(): string[];
  /** Compared with the count record: expected items not there (`missing`), items there that are not in the count (`unexpected`). */
  check(ids: readonly string[]): { missing: string[]; unexpected: string[] };
}

/** What one member knows and can do now (built by the scheduler from the world, role-scoped). */
export interface MemberView {
  me: MemberState & { holding: readonly string[]; inRoom: boolean };
  /** The team's room (a facility room id). */
  room: string;
  /** The count the team keeps (null: none). */
  count: CountView | null;
  /** The patient's entity id, as the member knows it (the wound is searched there). */
  patient: string | null;
  round: number;
  waitRounds: number;
  /** Unread messages delivered to this member, oldest first. */
  inbox: readonly TeamMessage[];
  /** This member's tasks, every status. */
  tasks: readonly TeamTask[];
  /** Needs this member noticed that no task of theirs covers yet. */
  needs: readonly KnownNeed[];
  /** Information needs this member noticed that no task of theirs covers yet (docs/TEAM.md §4.7; absent: none). */
  informs?: readonly KnownInform[];
  /** What this member holds of a history item — the case's recorded answer, as they learned it — or null (absent: nothing). */
  knows?(info: string): Bilingual | null;
  /** What the team calls an intervention (an act held up until information comes; absent: its id). */
  actName?(id: string): Bilingual;
  colleagues: readonly ColleagueView[];
  /** Items of an equipment type the member knows of, nearest first. */
  items(type: string): ItemSighting[];
  /**
   * Where to look for an item of this type in the team's room (docs/TEAM.md §4.2): the items the member does not
   * perceive and believes lie there — where they last saw one, were told, or the department keeps it (the world's
   * whereabouts) — at a place out of their sight from where they stand (in sight, they would see it there), nearest
   * first; never one they looked for and did not find. Absent (a view built by hand): none.
   */
  unseen?(type: string): string[];
  /** Items of this type the member sees `who` holding (verification); empty when none, or out of sight. */
  heldBy(who: MemberId, type: string): string[];
  /** Is `who` in the team's room (the member can tell: they are there together, or it was said)? */
  inRoom(who: MemberId): boolean;
  /** Does the member see `who` from where they stand (line of sight, field of view)? */
  sees(who: MemberId): boolean;
  /** Within arm's reach of `who` (a hand-over), as the world measures it. */
  near(who: MemberId): boolean;
  /** Item claims of the team (item id → task id). */
  claims: Readonly<Record<string, string>>;
  /** Names in both languages (messages): whoever operates is "the surgeon" (术者), the learner in a place by that place. */
  name(who: MemberId): Bilingual;
  itemName(type: string): Bilingual;
  /** A new id (tasks, threads). */
  newId(prefix: string): string;
  /** The surgeon's body: whoever operates — the learner's avatar, the stand-in's while the learner holds a place. */
  surgeon: MemberId;
  /** The learner's body: their own member answers through them (in learner mode the policies never play it). */
  learner: MemberId;
  /** The member's controls in the operative field (core `bodyControls`; `all`: whoever operates). */
  controls: Controls;
  /** The operative field on the screen, when the member can see it (core `observeField`: handles, never names); else null. */
  field: FieldView | null;
  /** The member stands at the operating table with the patient on it (an operative step is done from there). */
  atTable: boolean;
  /** Every instrument is passed before it goes in (core `passingRequired`: the scrub nurse's place). */
  passingRequired: boolean;
  /**
   * The operator's own plan — the case's reference solution's operative steps, in order (`PlanStep`) — for the stand-in
   * surgeon (the surgeon duty on a member of staff's body); null for everyone else.
   */
  plan: readonly PlanStep[] | null;
  /** The plan steps the field has recorded (`ProcedureState.refs`, in order): what the team's steps there were. */
  refs: readonly string[];
  /** What the member can tell has gone wrong in the field: an injury the screen shows, or one a colleague said aloud. */
  injuries: readonly SeenInjury[];
  /** The region a duct or vessel in view lies in, as the screen shows it (null: not in view). */
  where(handle: string): string | null;
  /** A device in the team's room that offers this step of the operation now (the tower's gas), or null: done at the table. */
  gasControl(step: "insufflate" | "desufflate"): DeviceStep | null;
  /**
   * The metres of the member's walk to `goal` ending on a spot no other body stands on (the world's plan with `clear`),
   * or null: there is none (the spot is taken, no route). Absent (a view built by hand): none.
   */
  walkTo?(goal: NavGoal): number | null;
  /** The case's count is settled (correct, reconciled or excluded); null: the team keeps no count. */
  countSettled: boolean | null;
  /** The count record's status (core `countStatus`): what an open count needs; absent or null: the team keeps no count. */
  countStatus?: CountStatus | null;
  /**
   * The count's record holds a scan of the patient since its latest escalation (the RF wand's, whoever scanned): the scan
   * the surgeon asks for on the escalated count is done — read from the record, never from the team's memory alone (a
   * team restored older than the record, the ask unread or the wand in hand, never scans again). Absent: none.
   */
  countScanned?: boolean;
  /**
   * A device in the team's room that scans the patient for a retained item of the count (an operation whose clinical
   * effect is the count's `scan`: the RF wand), with its type; null or absent: none — a retained item is excluded only
   * by an X-ray before the patient leaves.
   */
  scanControl?(): (DeviceStep & { type: string }) | null;
  /** The field's name for a body (a hand-over's or a pass's `to`); undefined for the operator. */
  refOf(who: MemberId): string | undefined;
  /** The body a field reference works with (undefined: the operator's). */
  bodyOf(ref: string | undefined): MemberId;
  /** A part or a region of the operation by its name, in both languages (else its id). */
  label(id: string): Bilingual;
}

const TERMINAL = new Set(["done", "declined", "escalated"]);
/** The surgeon's body in a view: whoever operates (a view built without one is the learner's: they operate). */
const surgeonOf = (v: Pick<MemberView, "surgeon">): MemberId => v.surgeon ?? PRIMARY_ACTOR;
/** Colleagues asked in turn before the circulator escalates. */
const MAX_TRIES = 3;
/** Places the scrub nurse looks at for an item she does not see before she says none is here (each item once). */
const MAX_LOOKS = 3;

/** Why a colleague declined (the decline's code) → how the circulator tells it; `escalate`: rerouting cannot help. */
const WHY: Readonly<Record<string, { phrase: TeamPhrase; escalate: boolean }>> = {
  "not-found": { phrase: "why.notFound", escalate: false },
  "recipient-absent": { phrase: "why.notHere", escalate: true },
  "hands-full": { phrase: "why.handsFull", escalate: true },
};

const has = (d: readonly TeamDuty[], duty: TeamDuty) => d.includes(duty);

interface SayOptions {
  extra?: Record<string, Bilingual>;
  replyTo?: string;
  patch?: TaskPatch[];
  /** A decline's reason code (the circulator reads it). */
  reason?: string;
}

/** A message about a task, in both languages. */
function say(v: MemberView, to: MemberId, kind: TeamMessage["kind"], key: TeamPhrase, task: TeamTask, o: SayOptions = {}): Proposal {
  return {
    kind: "say",
    to,
    message: {
      thread: task.thread,
      kind,
      text: phrase(key, { item: v.itemName(task.item), for: v.name(task.for), to: v.name(to), ...o.extra }),
      about: { need: task.need, item: task.item, for: task.for, ...(o.reason ? { reason: o.reason } : {}) },
      evidence: [],
      ...(o.replyTo ? { replyTo: o.replyTo } : {}),
    },
    patch: o.patch ?? [],
  };
}

/**
 * The member's next step (null: nothing to do now). The oldest thing said to them comes first: a request about the
 * operative field — whatever their duty — is read back or declined (`answerField`); then information they hold, asked
 * for, is reported back (`tell`, whatever their duty); anything else is their duty's. Then their duty's own work; then
 * their work in the field (an assistant's, the scrub nurse's passes). Whoever operates reads back information told to
 * them first, then answers or works as the surgeon (`./surgeon.ts`, `./operator.ts`).
 */
export function propose(v: MemberView): Proposal | null {
  if (v.me.absent) return null;
  if (has(v.me.duties, "surgeon")) {
    // information told to whoever operates: read back first (check-back), as any surgeon answers what is said to them
    const heard = v.inbox[0] ? readBackInfo(v, v.inbox[0]) : null;
    if (heard) return heard;
    // whoever operates: the stand-in surgeon (a member of staff's body, while the learner holds a place) works its plan;
    // the simulated surgeon of observer mode only answers
    return v.me.id.startsWith("staff:") && v.plan ? operator(v) : surgeon(v);
  }
  const first = v.inbox[0];
  // the stand-in's stop after a call-out, said to the learner's place played in observer mode: no objection
  if (first && first.kind === "request" && first.about.callout && first.from === surgeonOf(v)) {
    return { kind: "say", to: first.from, message: { thread: first.thread, kind: "confirm", text: phrase("reply.confirm"), about: structuredClone(first.about), evidence: [], replyTo: first.id }, patch: [{ read: first.id }] };
  }
  if (first && isFieldMessage(v, first)) return answerField(v, first);
  // information I hold, asked for: reported back first, whatever my duty
  const told = tell(v);
  if (told) return told;
  if (has(v.me.duties, "circulate")) {
    const p = circulate(v);
    if (p) return p;
  }
  if (has(v.me.duties, "instruments") || has(v.me.duties, "count")) {
    const p = scrub(v);
    if (p) return p;
  }
  if (has(v.me.duties, "assist")) return assist(v);
  return fieldWork(v);
}

const num = (n: number): Bilingual => ({ en: String(n), "zh-CN": String(n) });

/* ------------------------------------------------------------------ */
/* circulate                                                           */
/* ------------------------------------------------------------------ */

function circulate(v: MemberView): Proposal | null {
  // 1. answers to my requests first (oldest first)
  for (const m of v.inbox) {
    // a count, from whoever counts (never the surgeon's word for one)
    if (m.kind === "report" && m.about.count !== undefined && m.about.of !== undefined && m.from !== surgeonOf(v)) return countReported(v, m);
    // the surgeon's ask at closure on a count not settled (the stand-in's): the count, or a scan of the patient
    if (m.kind === "request" && m.from === surgeonOf(v) && (m.about.recount || m.about.scan)) return m.about.scan ? scanAsked(v, m) : countAsked(v, m);
    const check = v.tasks.find((t) => t.thread === m.thread && t.kind === "check" && !TERMINAL.has(t.status));
    if (check) return checkMessage(v, check, m);
    const inform = v.tasks.find((t) => t.thread === m.thread && t.kind === "inform");
    if (inform) return informMessage(v, inform, m);
    const task = v.tasks.find((t) => t.thread === m.thread && t.kind === "supply");
    if (!task || TERMINAL.has(task.status)) return { kind: "update", patch: [{ read: m.id }] };
    if (m.kind === "readback") {
      // check-back: the read-back must say the same item for the same person
      if (m.about.item === task.item && m.about.for === task.for) return say(v, m.from, "confirm", "confirm", task, { replyTo: m.id, patch: [{ read: m.id }, { id: task.id, set: { status: "accepted", since: v.round } }] });
      return say(v, m.from, "request", "request", task, { replyTo: m.id, patch: [{ read: m.id }] });
    }
    if (m.kind === "decline") {
      const why = WHY[m.about.reason ?? ""] ?? { phrase: "why.failed" as const, escalate: false };
      const reasonText = phrase(why.phrase, { to: v.name(m.from), for: v.name(task.for), item: v.itemName(task.item) });
      const reason = m.about.reason ?? "declined";
      if (why.escalate) return escalate(v, { ...task, reason }, reasonText, [{ read: m.id }]);
      return { kind: "update", patch: [{ read: m.id }, { id: task.id, set: { status: "open", since: v.round, reason, reasonText } }] };
    }
    return { kind: "update", patch: [{ read: m.id }] };
  }
  // 2. a need noticed and not yet mine to see through: a supply task, acknowledged aloud to the person
  for (const n of v.needs) {
    const task: TeamTask = { id: v.newId("task"), kind: "supply", need: n.need.id, item: n.need.item, for: n.forId, owner: v.me.id, initiator: v.me.id, thread: v.newId("thread"), status: "open", since: v.round, tried: [], acts: 0, had: v.heldBy(n.forId, n.need.item) };
    return { kind: "say", to: n.forId, message: { thread: task.thread, kind: "notice", text: phrase("notice", { item: v.itemName(task.item), for: v.name(task.for) }), about: { need: task.need, item: task.item, for: task.for }, evidence: [] }, patch: [{ create: task }] };
  }
  // 2b. information needed: an inform task, said aloud to the person — with what it holds up meanwhile
  for (const n of v.informs ?? []) return noticeInform(v, n);
  // 3. a count discrepancy under way: search, then the recount; a scan of the patient the surgeon asked for
  for (const task of v.tasks) {
    if (task.kind === "check" && task.status === "open") {
      const p = searchStep(v, task);
      if (p) return p;
    }
    if (task.kind === "scan" && !TERMINAL.has(task.status)) {
      const p = scanStep(v, task);
      if (p) return p;
    }
  }
  // 4. my supply tasks (and information under way)
  for (const task of v.tasks) {
    if (task.kind === "inform" && !TERMINAL.has(task.status)) {
      const p = informStep(v, task);
      if (p) return p;
      continue;
    }
    if (task.kind !== "supply" || TERMINAL.has(task.status)) continue;
    // verified physical completion: I see the person it was for holding an item of that type — one they did not
    // have already, and not one that answered another request of theirs
    const credited = new Set(v.tasks.filter((x) => x.kind === "supply" && x.id !== task.id && x.verified && x.itemId).map((x) => x.itemId!));
    const held = v.heldBy(task.for, task.item).find((id) => !credited.has(id) && !(task.had ?? []).includes(id));
    if (held) return say(v, task.for, "report", "verified", task, { patch: [{ id: task.id, set: { status: "done", verified: true, since: v.round, itemId: held } }] });
    if (task.status === "open") {
      const p = ask(v, task);
      if (p) return p;
      continue;
    }
    // under way, and the person it is for is in the room but out of my sight: I turn (or step) to see for myself
    if (task.status === "accepted" && v.inRoom(task.for) && !v.sees(task.for)) return { kind: "act", task: task.id, operation: "navigate", goal: { kind: "look", id: task.for, sameRoom: true } };
    if (task.status === "asked" && v.round - task.since >= v.waitRounds) {
      // no read-back in time: ask the next colleague (or escalate when there is none)
      return { kind: "update", patch: [{ id: task.id, set: { status: "open", since: v.round, reason: "no-answer", reasonText: phrase("why.noAnswer", { to: v.name(task.assignee ?? "") }) } }] };
    }
    if (task.status === "accepted" && v.round - task.since >= v.waitRounds * 4) {
      // accepted, and nothing has come of it for long: raise it
      return escalate(v, { ...task, reason: "no-result" }, phrase("why.noAnswer", { to: v.name(task.assignee ?? "") }));
    }
  }
  return null;
}

/** Ask the right colleague, wait for one, or escalate. */
function ask(v: MemberView, task: TeamTask): Proposal | null {
  const qualified = v.colleagues.filter((c) => has(c.duties, "instruments") && !c.absent && !task.tried.includes(c.id));
  // free and in the room first (nearest), then a relief colleague (by phone)
  const free = qualified.filter((c) => c.present && !c.busy && !c.relief).sort((a, b) => a.distance - b.distance || (a.id < b.id ? -1 : 1));
  const relief = qualified.filter((c) => c.relief && !c.busy).sort((a, b) => (a.id < b.id ? -1 : 1));
  const pick = task.tried.length < MAX_TRIES ? (free[0] ?? relief[0]) : undefined;
  if (pick) return say(v, pick.id, "request", "request", task, { patch: [{ id: task.id, set: { status: "asked", assignee: pick.id, since: v.round, tried: [...task.tried, pick.id] } }] });
  // a colleague whose duty it is is busy in the room: worth waiting for, for a while
  if (qualified.some((c) => c.present && c.busy) && v.round - task.since < v.waitRounds * 2) return null;
  return escalate(v, task, task.reasonText ?? phrase("why.nobody"));
}

/** Raise a task the team cannot resolve to the person it is for, with the reason (the task ends `escalated`). */
export function escalateTask(v: MemberView, task: TeamTask, reason: Bilingual, patch: TaskPatch[] = []): Proposal {
  return escalate(v, task, reason, patch);
}

function escalate(v: MemberView, task: TeamTask, reason: Bilingual, patch: TaskPatch[] = []): Proposal {
  const clause = { en: reason.en.replace(/[.。]\s*$/u, ""), "zh-CN": reason["zh-CN"].replace(/[.。]\s*$/u, "") };
  return say(v, task.for, "escalate", "unresolved", task, { extra: { reason: clause }, patch: [...patch, { id: task.id, set: { status: "escalated", since: v.round, reason: task.reason ?? "unresolved", reasonText: reason } }] });
}

/* ------------------------------------------------------------------ */
/* information a colleague holds (docs/TEAM.md §4.7)                   */
/* ------------------------------------------------------------------ */

/** What the team calls an intervention (its id when the view cannot name it). */
const actName = (v: MemberView, id: string): Bilingual => v.actName?.(id) ?? { en: id, "zh-CN": id };

/** That the acts an information need holds up wait ("IV tenecteplase and IV alteplase wait until it's confirmed."); nothing when it holds up none. */
function waiting(v: MemberView, acts: readonly string[] | undefined, still: boolean): Bilingual {
  if (!acts?.length) return { en: "", "zh-CN": "" };
  const blocks = bothList(acts.map((id) => actName(v, id)));
  return phrase(acts.length > 1 ? (still ? "infoStillBlockedMany" : "infoBlockedMany") : still ? "infoStillBlocked" : "infoBlocked", { blocks });
}

/** What an information message is about (the need, the history item, the person; the fact as said). */
function infoAbout(task: TeamTask, fact?: Bilingual): TeamMessage["about"] {
  return { need: task.need, info: task.item, for: task.for, ...(fact ? { fact } : {}) };
}

/** A line about information, in the task's thread. */
function sayInfo(v: MemberView, to: MemberId, kind: TeamMessage["kind"], text: Bilingual, task: TeamTask, o: { fact?: Bilingual; replyTo?: string; patch?: TaskPatch[] } = {}): Proposal {
  return { kind: "say", to, message: { thread: task.thread, kind, text, about: infoAbout(task, o.fact), evidence: [], ...(o.replyTo ? { replyTo: o.replyTo } : {}) }, patch: o.patch ?? [] };
}

/** Asked for information I hold: I report it back (the case's recorded answer, as I learned it); else I say I do not have it. */
function tell(v: MemberView): Proposal | null {
  for (const m of v.inbox) {
    if (m.kind !== "request" || !m.about.info) continue;
    const info = m.about.info;
    const name = v.itemName(info);
    const fact = v.knows?.(info) ?? null;
    const about = { ...(m.about.need ? { need: m.about.need } : {}), info, ...(m.about.for ? { for: m.about.for } : {}) };
    if (fact) return { kind: "say", to: m.from, message: { thread: m.thread, kind: "report", text: phrase("infoReport", { info: name, fact }), about: { ...about, fact }, evidence: [], replyTo: m.id }, patch: [{ read: m.id }] };
    return { kind: "say", to: m.from, message: { thread: m.thread, kind: "decline", text: phrase("infoNotKnown", { info: name }), about: { ...about, reason: "not-known" }, evidence: [], replyTo: m.id }, patch: [{ read: m.id }] };
  }
  return null;
}

/** An information need noticed: the circulator's task, said aloud to the person who needs it — and what waits meanwhile. */
function noticeInform(v: MemberView, n: KnownInform): Proposal {
  const acts = informBlocks(n.need);
  const task: TeamTask = { id: v.newId("task"), kind: "inform", need: n.need.id, item: n.need.history, for: n.forId, owner: v.me.id, initiator: v.me.id, holder: n.holderId, ...(acts.length ? { blocks: acts } : {}), thread: v.newId("thread"), status: "open", since: v.round, tried: [], acts: 0 };
  const blocked = waiting(v, acts, false);
  return sayInfo(v, n.forId, "notice", phrase("infoNotice", { info: v.itemName(task.item), for: v.name(task.for), holder: v.name(n.holderId), blocked }), task, { patch: [{ create: task }] });
}

/** Raise information that has not come to the person who needs it, with the reason; what it holds up still waits. */
function escalateInform(v: MemberView, task: TeamTask, reason: string, reasonText: Bilingual, patch: TaskPatch[] = []): Proposal {
  const clause = { en: reasonText.en.replace(/[.。]\s*$/u, ""), "zh-CN": reasonText["zh-CN"].replace(/[.。]\s*$/u, "") };
  const blocked = waiting(v, task.blocks, true);
  const text = phrase("infoUnresolved", { info: v.itemName(task.item), for: v.name(task.for), reason: clause, blocked });
  return sayInfo(v, task.for, "escalate", text, task, { patch: [...patch, { id: task.id, set: { status: "escalated", since: v.round, reason, reasonText } }] });
}

/**
 * An inform task under way: ask the one who holds it (nobody else knows it); once they have answered, tell the person
 * who needs it as soon as they are in the room (`waiting` until then); watch for the answer and the read-back.
 */
function informStep(v: MemberView, task: TeamTask): Proposal | null {
  const holder = task.holder ?? "";
  if (task.status === "open") {
    const colleague = v.colleagues.find((c) => c.id === holder);
    if (!colleague || colleague.absent) return escalateInform(v, task, "holder-absent", phrase("why.infoAbsent", { to: v.name(holder) }));
    return sayInfo(v, holder, "request", phrase("infoRequest", { to: v.name(holder), for: v.name(task.for), info: v.itemName(task.item) }), task, { patch: [{ id: task.id, set: { status: "asked", assignee: holder, since: v.round, tried: [holder] } }] });
  }
  if (task.status === "asked" && v.round - task.since >= v.waitRounds) return escalateInform(v, task, "no-answer", phrase("why.noAnswer", { to: v.name(holder) }));
  if (task.status === "waiting" && task.fact) {
    // supplied: told to the person who needs it, as the holder said it, once they are here (a read-back is expected)
    if (v.inRoom(task.for)) return sayInfo(v, task.for, "report", phrase("infoRelay", { info: v.itemName(task.item), holder: v.name(holder), fact: task.fact }), task, { fact: task.fact, patch: [{ id: task.id, set: { status: "accepted", since: v.round } }] });
    if (v.round - task.since >= v.waitRounds * 4) return escalateInform(v, task, "recipient-absent", phrase("why.infoNotHere", { for: v.name(task.for) }));
    return null;
  }
  if (task.status === "accepted" && v.round - task.since >= v.waitRounds * 4) return escalateInform(v, task, "no-readback", phrase("why.noReadback", { for: v.name(task.for) }));
  return null;
}

/** A message in an inform task's thread: the holder's answer is told to the person; their read-back is confirmed. */
function informMessage(v: MemberView, task: TeamTask, m: TeamMessage): Proposal {
  const read: TaskPatch = { read: m.id };
  if (TERMINAL.has(task.status)) return { kind: "update", patch: [read] };
  const holder = task.holder ?? "";
  // supplied: kept as the holder said it, to be told to the person who needs it (`informStep`)
  if (m.from === holder && m.kind === "report" && m.about.info === task.item && m.about.fact) return { kind: "update", patch: [read, { id: task.id, set: { status: "waiting", since: v.round, fact: m.about.fact } }] };
  if (m.from === holder && m.kind === "decline") return escalateInform(v, task, "not-known", phrase("why.infoUnknown", { to: v.name(holder) }), [read]);
  if (m.from === task.for && m.kind === "readback" && task.status === "accepted") {
    // check-back: the read-back must be about the same information; then it is confirmed (and recorded in the case)
    if (m.about.info === task.item) return sayInfo(v, m.from, "confirm", phrase("infoConfirm", { info: v.itemName(task.item) }), task, { replyTo: m.id, patch: [read, { id: task.id, set: { status: "done", verified: true, since: v.round } }] });
    if (task.fact) return sayInfo(v, task.for, "report", phrase("infoRelay", { info: v.itemName(task.item), holder: v.name(holder), fact: task.fact }), task, { fact: task.fact, replyTo: m.id, patch: [read] });
  }
  return { kind: "update", patch: [read] };
}

/* ------------------------------------------------------------------ */
/* instruments                                                         */
/* ------------------------------------------------------------------ */

/** Items of the type the member could take now: perceived, in the room, in service, nobody's, not another task's. */
function takeable(v: MemberView, type: string, task?: TeamTask): ItemSighting[] {
  return v.items(type).filter((s) => s.perceived && s.inRoom && s.usable && !s.holder && (!v.claims[s.id] || v.claims[s.id] === task?.id));
}

function scrub(v: MemberView): Proposal | null {
  const instruments = has(v.me.duties, "instruments");
  // 1. requests and confirmations addressed to me
  for (const m of v.inbox) {
    if (m.kind === "request" && m.about.recount && has(v.me.duties, "count") && v.count) return recount(v, m);
    if (m.kind === "request" && m.about.item && m.about.for && instruments) {
      const existing = v.tasks.find((t) => t.thread === m.thread && t.kind === "deliver");
      if (existing) return { kind: "update", patch: [{ read: m.id }] }; // the same request again: already answered
      const task: TeamTask = { id: v.newId("task"), kind: "deliver", need: m.about.need ?? "", item: m.about.item, for: m.about.for, owner: v.me.id, initiator: m.from, thread: m.thread, status: "asked", since: v.round, tried: [], acts: 0 };
      // in the room, none of that type in sight (and none in my hands) and nowhere out of sight to look: say so at once
      const mine = v.items(task.item).some((s) => s.holder === v.me.id);
      if (v.me.inRoom && !mine && takeable(v, task.item).length === 0 && !v.unseen?.(task.item).length) {
        return say(v, m.from, "decline", "notFound", task, { replyTo: m.id, reason: "not-found", patch: [{ read: m.id }, { create: { ...task, status: "declined", reason: "not-found" } }] });
      }
      // check-back: repeat it to the sender before acting
      return say(v, m.from, "readback", "readback", task, { replyTo: m.id, patch: [{ read: m.id }, { create: task }] });
    }
    if (m.kind === "confirm") {
      const task = v.tasks.find((t) => t.thread === m.thread && t.kind === "deliver" && t.status === "asked");
      return { kind: "update", patch: [{ read: m.id }, ...(task ? [{ id: task.id, set: { status: "accepted" as const, since: v.round } }] : [])] };
    }
    return { kind: "update", patch: [{ read: m.id }] };
  }
  // 2. the count, when it falls due
  if (has(v.me.duties, "count") && v.count?.due && !v.tasks.some((t) => t.kind === "count")) return firstCount(v, v.count);
  // 3. my accepted deliveries
  for (const task of v.tasks) {
    if (task.kind !== "deliver" || (task.status !== "accepted" && task.status !== "waiting")) continue;
    const step = deliver(v, task);
    if (step) return step;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* the count (docs/TEAM.md §4.3)                                       */
/* ------------------------------------------------------------------ */

/** Whom a count is reported to: the circulating nurse in the room, else the surgeon. */
function countTo(v: MemberView): MemberId {
  return v.colleagues.find((c) => has(c.duties, "circulate") && c.present)?.id ?? surgeonOf(v);
}

/**
 * A count by item identity, as the counter says it: how many of the items in the count are accounted for, the ids
 * (the scheduler records them in the case's count — `stage`), and what is missing or not in the count.
 */
function countMessage(count: CountView, stage: "closing" | "recount"): { text: Bilingual; about: TeamMessage["about"]; n: number } {
  const ids = count.seen();
  const open = count.check(ids);
  const n = count.of - open.missing.length;
  const k = open.unexpected.length;
  const text = k ? phrase("countReportExtra", { item: count.name, n: num(n), of: num(count.of), k: num(k) }) : phrase("countReport", { item: count.name, n: num(n), of: num(count.of) });
  return { text, n, about: { item: count.item, count: n, of: count.of, ids, missing: open.missing, unexpected: open.unexpected, stage } };
}

/** The counter counts what the team can account for, item by item, and says it. */
function firstCount(v: MemberView, count: CountView): Proposal {
  const m = countMessage(count, "closing");
  const task: TeamTask = { id: v.newId("task"), kind: "count", need: "count", item: count.item, for: v.me.id, owner: v.me.id, initiator: v.me.id, thread: v.newId("thread"), status: "done", since: v.round, tried: [], acts: 0, counted: m.n };
  return { kind: "say", to: countTo(v), message: { thread: task.thread, kind: "report", text: m.text, about: m.about, evidence: [] }, patch: [{ create: task }] };
}

/** Asked to recount: count again, and say it in the same thread. */
function recount(v: MemberView, m: TeamMessage): Proposal {
  const said = countMessage(v.count!, "recount");
  const mine = v.tasks.find((t) => t.kind === "count");
  return {
    kind: "say",
    to: m.from,
    message: { thread: m.thread, kind: "report", text: said.text, about: said.about, evidence: [], replyTo: m.id },
    patch: [{ read: m.id }, ...(mine ? [{ id: mine.id, set: { counted: said.n } }] : [])],
  };
}

/**
 * The count said for the learner who holds it (`team count`): what the simulated counter's policy would say from the
 * same view and the same `CountView` — a recount asked of them, answered in its thread; else the count, once it is due
 * and not yet said. The items are the view's (`CountView.seen`: what the team in the room can account for, by item),
 * never typed. Null: nothing to count now (no count kept, not due, said already).
 */
export function learnerCount(v: MemberView): Proposal | null {
  const count = v.count;
  if (!count) return null;
  const asked = v.inbox.find((m) => m.kind === "request" && m.about.recount && !m.read);
  if (asked) return recount(v, asked);
  if (count.due && !v.tasks.some((t) => t.kind === "count")) return firstCount(v, count);
  return null;
}

/**
 * The circulating nurse hears a count — by item identity, never a bare number: every expected item there and none
 * that is not in the count — correct, said to the surgeon; otherwise (short, or six of five, or five of five made up
 * with an item that is not in the count) — the hold, then the search and the recount.
 */
function countReported(v: MemberView, m: TeamMessage): Proposal {
  const n = m.about.count!;
  const of = m.about.of!;
  const missing = m.about.missing ?? [];
  const unexpected = m.about.unexpected ?? [];
  const clean = missing.length === 0 && unexpected.length === 0;
  const name = v.count?.name ?? v.itemName(m.about.item ?? "");
  const surgeon = surgeonOf(v);
  const check = v.tasks.find((t) => t.kind === "check" && !TERMINAL.has(t.status));
  const params = { item: name, n: num(n), of: num(of), k: num(unexpected.length) };
  // my own recount (nobody else counts) carries its items, recorded with what I say
  const own = m.id === "self" && m.about.ids && m.about.stage ? { ids: m.about.ids, stage: m.about.stage } : {};
  const about = { item: m.about.item ?? "", count: n, of, missing, unexpected, ...own };
  if (check) {
    const c = { ...check.count!, counted: [...check.count!.counted, n], missing, unexpected };
    if (clean) return { kind: "say", to: surgeon, message: { thread: check.thread, kind: "report", text: phrase("countReconciled", params), about, evidence: [m.id] }, patch: [{ read: m.id }, { id: check.id, set: { status: "done", verified: true, since: v.round, count: c } }] };
    const text = missing.length ? phrase("countUnresolved", params) : phrase("countUnresolvedExtra", params);
    return { kind: "say", to: surgeon, message: { thread: check.thread, kind: "escalate", text, about, evidence: [m.id] }, patch: [{ read: m.id }, { id: check.id, set: { status: "escalated", since: v.round, reason: "count-unresolved", count: c } }] };
  }
  // a count already settled (the same report again): taken in
  if (v.tasks.some((t) => t.kind === "check")) return { kind: "update", patch: [{ read: m.id }] };
  const task: TeamTask = { id: v.newId("task"), kind: "check", need: "count", item: m.about.item ?? "", for: surgeon, owner: v.me.id, initiator: v.me.id, thread: v.newId("thread"), status: clean ? "done" : "open", since: v.round, tried: [], acts: 0, count: { of, counted: [n], searched: [], missing, unexpected } };
  if (clean) return { kind: "say", to: surgeon, message: { thread: task.thread, kind: "report", text: phrase("countCorrect", params), about, evidence: [m.id] }, patch: [{ read: m.id }, { create: { ...task, verified: true } }] };
  // not reconciled: stop the line — the surgeon holds closure and checks the wound (a read-back is expected)
  const text = missing.length ? phrase("countHold", params) : phrase("countHoldExtra", params);
  return { kind: "say", to: surgeon, message: { thread: task.thread, kind: "request", text, about: { ...about, hold: true }, evidence: [m.id] }, patch: [{ read: m.id }, { create: task }] };
}

/**
 * The surgeon asks for the count at closure (the stand-in, on a count not settled, docs/TEAM.md §4.5): a check of hers
 * under way — its search and recount answer it; else she counts herself and says it like any count, heard as one — a
 * first count (the check follows: correct, or the hold and the search), or, after a check of hers, a recount:
 * reconciled ("you may close"), or still open and escalated.
 */
function countAsked(v: MemberView, m: TeamMessage): Proposal {
  const read: TaskPatch = { read: m.id };
  const count = v.count;
  if (!count || v.tasks.some((t) => t.kind === "check" && !TERMINAL.has(t.status))) return { kind: "update", patch: [read] };
  const checked = v.tasks.some((t) => t.kind === "check");
  const said = countMessage(count, checked ? "recount" : "closing");
  if (!checked) {
    const self: TeamMessage = { id: "self", thread: m.thread, from: v.me.id, to: v.me.id, kind: "report", text: said.text, about: said.about, room: v.room, patient: null, at: 0, round: v.round, evidence: [], delivered: true, read: false };
    const p = countReported(v, self);
    return { ...p, patch: [read, ...(p.patch ?? [])] } as Proposal;
  }
  const missing = said.about.missing ?? [];
  const unexpected = said.about.unexpected ?? [];
  const params = { item: count.name, n: num(said.n), of: num(count.of), k: num(unexpected.length) };
  if (!missing.length && !unexpected.length) return { kind: "say", to: m.from, message: { thread: m.thread, kind: "report", text: phrase("countReconciled", params), about: said.about, evidence: [m.id], replyTo: m.id }, patch: [read] };
  const text = missing.length ? phrase("countUnresolved", params) : phrase("countUnresolvedExtra", params);
  return { kind: "say", to: m.from, message: { thread: m.thread, kind: "escalate", text, about: said.about, evidence: [m.id], replyTo: m.id }, patch: [read] };
}

/** The surgeon answers in the check's thread: the hold read back (confirmed: check-back), or the wound checked. */
function checkMessage(v: MemberView, check: TeamTask, m: TeamMessage): Proposal {
  const c = check.count!;
  // a read-back about another item reads back nothing: the request is said again, clearly
  if (m.kind === "readback" && m.about.item && check.item && m.about.item !== check.item) {
    const name = v.count?.name ?? v.itemName(check.item);
    return { kind: "say", to: m.from, message: { thread: check.thread, kind: "request", text: phrase("holdClarify", { item: name }), about: { item: check.item }, evidence: [], replyTo: m.id }, patch: [{ read: m.id }] };
  }
  if (m.kind === "readback") return { kind: "say", to: m.from, message: { thread: check.thread, kind: "confirm", text: phrase("holdConfirm"), about: m.about, evidence: [], replyTo: m.id }, patch: [{ read: m.id }, { id: check.id, set: { count: { ...c, held: true } } }] };
  if (m.kind === "report" || m.kind === "decline") return { kind: "update", patch: [{ read: m.id }, { id: check.id, set: { count: { ...c, wound: true } } }] };
  return { kind: "update", patch: [{ read: m.id }] };
}

/**
 * The search of the room, place by place (the same places whatever happened), then the recount. An item that is not
 * in the count is first taken off the field and set aside, said aloud (the scheduler documents it in the count).
 */
function searchStep(v: MemberView, check: TeamTask): Proposal | null {
  const count = v.count;
  const c = check.count!;
  if (!count) return null;
  const now = count.check(count.seen());
  const extra = now.unexpected.find((id) => !(c.setAside ?? []).includes(id));
  if (extra) {
    const sighting = v.items(count.item).find((s) => s.id === extra);
    // lying where I can see it: I take it off the field first (my hands free)
    if (sighting && sighting.perceived && !sighting.holder && v.me.holding.length < 2) {
      if (check.goal) return { kind: "act", task: check.id, operation: "navigate", goal: check.goal, patch: [{ id: check.id, set: { goal: undefined } }] };
      return { kind: "act", task: check.id, operation: sighting.inReach ? "pick_up" : "approach", targetId: extra };
    }
    const what = { en: `${count.name.en} ${extra.replace(/^eq:/u, "")}`, "zh-CN": `${count.name["zh-CN"]} ${extra.replace(/^eq:/u, "")}` };
    const counter = v.colleagues.find((x) => has(x.duties, "count") && x.present)?.id ?? surgeonOf(v);
    return { kind: "say", to: counter, message: { thread: check.thread, kind: "report", text: phrase("setAside", { what }), about: { item: count.item, setAside: [extra] }, evidence: [] }, patch: [{ id: check.id, set: { count: { ...c, setAside: [...(c.setAside ?? []), extra] } } }] };
  }
  const foundAll = now.missing.length === 0 && now.unexpected.length === 0;
  const next = foundAll ? undefined : count.places.find((p) => !c.searched.includes(p));
  if (next) {
    if (check.goal) return { kind: "act", task: check.id, operation: "navigate", goal: check.goal, patch: [{ id: check.id, set: { goal: undefined } }] };
    if (c.at !== next) return { kind: "act", task: check.id, operation: "approach", targetId: next, patch: [{ id: check.id, set: { count: { ...c, at: next } } }] };
    return { kind: "act", task: check.id, operation: "search", patch: [{ id: check.id, set: { count: { ...c, searched: [...c.searched, next] } } }] };
  }
  // the room is searched (or the missing one is in sight): wait a while for the surgeon's wound check, then a recount
  if (!foundAll && !c.wound && v.round - check.since < v.waitRounds * 3) return null;
  const counter = v.colleagues.find((x) => has(x.duties, "count") && x.present);
  if (!counter) {
    // nobody else counts: I count again myself
    const said = countMessage(count, "recount");
    return countReported(v, { id: "self", thread: check.thread, from: v.me.id, to: v.me.id, kind: "report", text: said.text, about: said.about, room: v.room, patient: null, at: 0, round: v.round, evidence: [], delivered: true, read: false });
  }
  return { kind: "say", to: counter.id, message: { thread: check.thread, kind: "request", text: phrase("recount", { to: v.name(counter.id), item: count.name }), about: { item: count.item, recount: true }, evidence: [] }, patch: [{ id: check.id, set: { status: "asked", since: v.round } }] };
}

function deliver(v: MemberView, task: TeamTask): Proposal | null {
  const release = task.itemId ? [{ release: task.itemId }] : [];
  const mine = v.items(task.item).find((s) => s.holder === v.me.id);
  if (!mine) {
    // called in from outside: go to the room first, then look
    if (!v.me.inRoom) return { kind: "act", task: task.id, operation: "navigate", goal: { kind: "room", id: v.room } };
    // the world pointed somewhere after a refusal: walk there first
    if (task.goal) return { kind: "act", task: task.id, operation: "navigate", goal: task.goal, patch: [{ id: task.id, set: { goal: undefined } }] };
    // locate one I can see: the one I claimed, else the nearest
    const free = takeable(v, task.item, task);
    const item = free.find((s) => s.id === task.itemId) ?? free[0];
    if (!item) {
      // none in sight: first look where one is believed to lie out of sight (the instrument table, the back table)
      const look = lookFor(v, task);
      if (look) return look;
      return say(v, task.initiator, "decline", "notFound", task, { reason: "not-found", patch: [{ id: task.id, set: { status: "declined", since: v.round, reason: "not-found" } }, ...release] });
    }
    const claim: TaskPatch[] = v.claims[item.id] === task.id ? [] : [{ claim: item.id, task: task.id }];
    const patch: TaskPatch[] = [...claim, { id: task.id, set: { itemId: item.id } }];
    return { kind: "act", task: task.id, operation: item.inReach ? "pick_up" : "approach", targetId: item.id, patch };
  }
  // holding it: the person must be at the table; then reach them and hand it over
  if (!v.inRoom(task.for)) {
    if (task.status !== "waiting") return { kind: "update", patch: [{ id: task.id, set: { status: "waiting", since: v.round } }] };
    if (v.round - task.since >= v.waitRounds) return say(v, task.initiator, "decline", "notHere", task, { reason: "recipient-absent", patch: [{ id: task.id, set: { status: "declined", since: v.round, reason: "recipient-absent" } }] });
    return null;
  }
  if (task.status === "waiting") return { kind: "update", patch: [{ id: task.id, set: { status: "accepted", since: v.round } }] };
  if (task.goal) return { kind: "act", task: task.id, operation: "navigate", goal: task.goal, patch: [{ id: task.id, set: { goal: undefined } }] };
  if (!v.near(task.for)) return { kind: "act", task: task.id, operation: "navigate", goal: { kind: "follow", id: task.for, range: 1 } };
  return { kind: "act", task: task.id, operation: "hand_over", targetId: mine.id, parameters: { to: task.for }, recipient: task.for };
}

/**
 * The scrub nurse looks for an item she does not see (docs/TEAM.md §4.2): she walks to where she believes one lies in the
 * room out of her sight — the world's rules lead the walk to the belief (last seen, told, where it is kept) —, each item
 * once and at most `MAX_LOOKS`; there she sees it (and takes it next round) or knows it is not there. Null: nowhere left.
 */
function lookFor(v: MemberView, task: TeamTask): Proposal | null {
  const looked = task.looked ?? [];
  if (looked.length >= MAX_LOOKS) return null;
  const id = (v.unseen?.(task.item) ?? []).find((x) => !looked.includes(x));
  if (!id) return null;
  return { kind: "act", task: task.id, operation: "navigate", goal: { kind: "interact", id }, patch: [{ id: task.id, set: { looked: [...looked, id] } }] };
}

/**
 * After an act: what the member does with its outcome (a refusal they cannot recover from is said, with the reason).
 * `found`: what a search brought to light (the items it revealed) — a wound check takes out those, and only those.
 */
export function afterAct(v: MemberView, task: TeamTask, outcome: { status: string; code?: string; message: string; operation: string; hint?: NavGoal; found?: string[] }): Proposal | null {
  if (task.kind === "scan") return afterScan(v, task, outcome);
  const release = task.itemId ? [{ release: task.itemId }] : [];
  if (outcome.status === "completed") {
    if (outcome.operation === "search" && task.kind === "wound") return { kind: "update", patch: [{ id: task.id, set: { step: "searched", found: outcome.found ?? [] } }] };
    if (outcome.operation === "hand_over") return say(v, task.initiator, "report", "handed", task, { patch: [{ id: task.id, set: { status: "done", since: v.round } }, ...release] });
    return null;
  }
  if (outcome.code === "HANDS_FULL") return say(v, task.initiator, "decline", "handsFull", task, { reason: "hands-full", patch: [{ id: task.id, set: { status: "declined", since: v.round, reason: "hands-full" } }] });
  // looked where it was believed to lie and it was not there: look on (or say none is here) next round
  if (outcome.code === "STALE_DESTINATION" && task.kind === "deliver" && outcome.operation === "navigate" && task.looked?.length) return null;
  // reach and sight: walk where the world points (if it does), then try again from a fresh view
  if (outcome.code === "NOT_IN_RANGE" || outcome.code === "NOT_VISIBLE" || outcome.code === "MOVEMENT_INTERRUPTED") return outcome.hint ? { kind: "update", patch: [{ id: task.id, set: { goal: outcome.hint } }] } : null;
  const reason = outcome.message.split("\n")[0]!.replace(/[.。]\s*$/u, "");
  return say(v, task.initiator, "decline", "failedAct", task, { extra: { reason: { en: reason, "zh-CN": reason } }, reason: outcome.code ?? "failed", patch: [{ id: task.id, set: { status: "declined", since: v.round, reason: outcome.code ?? "failed" } }, ...release] });
}

/* ------------------------------------------------------------------ */
/* the surgeon (observer mode, or the stand-in): information told      */
/* ------------------------------------------------------------------ */

/**
 * Information told to the surgeon (docs/TEAM.md §4.7) — the simulated surgeon of observer mode, or the stand-in while the
 * learner holds a place: read back (check-back), as it was said. Null for anything else (`./surgeon.ts` answers it).
 */
function readBackInfo(v: MemberView, m: TeamMessage): Proposal | null {
  if (m.kind !== "report" || !m.about.info || !m.about.fact) return null;
  // information told to me: read back (check-back), as it was said
  const about = { ...(m.about.need ? { need: m.about.need } : {}), info: m.about.info, ...(m.about.for ? { for: m.about.for } : {}), fact: m.about.fact };
  return { kind: "say", to: m.from, message: { thread: m.thread, kind: "readback", text: phrase("infoReadback", { info: v.itemName(m.about.info), fact: m.about.fact }), about, evidence: [m.id], replyTo: m.id }, patch: [{ read: m.id }] };
}
