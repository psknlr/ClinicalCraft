/**
 * The circulating nurse scans the patient for a retained item of the count (docs/TEAM.md §4.3), asked by the surgeon —
 * the stand-in, at closure on an escalated count: she reads it back, fetches the device that scans (the RF wand: an
 * operation whose clinical effect is the count's `scan`), walks to the patient, scans within its reach (the world
 * records what it finds in the count), puts it down, and says what the record then holds — none retained (the count
 * settled: excluded), or one found: the wound to check again (a hold), then the count taken again (a check of hers, the
 * room searched already). The scan done is read from the count's record (a scan since its latest escalation — what was
 * asked for), so a team restored older than the record never scans again, whether the ask was still unread or her scan
 * under way when it was saved. Pure: from her view only (`MemberView`).
 */
import { phrase, type Bilingual } from "./i18n.js";
import type { MemberView } from "./policy.js";
import type { Proposal, TaskPatch, TeamMessage, TeamTask } from "./types.js";

const TERMINAL = new Set(["done", "declined", "escalated"]);
/** World acts a scan may take (the wand fetched, the walk, the scan, the wand put down — and walks where the world pointed). */
const MAX_ACTS = 12;

/** The surgeon asks for a scan: read back, and a scan task of hers — or, one already under way, taken in. */
export function scanAsked(v: MemberView, m: TeamMessage): Proposal {
  const read: TaskPatch = { read: m.id };
  if (v.tasks.some((t) => t.kind === "scan" && !TERMINAL.has(t.status))) return { kind: "update", patch: [read] };
  const item = m.about.item ?? v.count?.item ?? "";
  const task: TeamTask = { id: v.newId("task"), kind: "scan", need: "count", item, for: m.from, owner: v.me.id, initiator: m.from, thread: m.thread, status: "accepted", since: v.round, tried: [], acts: 0 };
  const name = v.count?.name ?? v.itemName(item);
  return { kind: "say", to: m.from, message: { thread: m.thread, kind: "readback", text: phrase("scanReadback", { item: name }), about: { item, scan: true }, evidence: [], replyTo: m.id }, patch: [read, { create: task }] };
}

/** She cannot scan (nothing in the room to scan with, her hands full, the wand in someone else's hands, refused): said, and the task declined. */
function cannot(v: MemberView, task: TeamTask, reason: string, words: Bilingual): Proposal {
  return {
    kind: "say",
    to: task.initiator,
    message: { thread: task.thread, kind: "decline", text: phrase("scanCannot", { reason: words }), about: { need: task.need, item: task.item, for: task.for, reason }, evidence: [] },
    patch: [{ id: task.id, set: { status: "declined", since: v.round, reason } }],
  };
}

/** Her scan task's next step (null: nothing now). */
export function scanStep(v: MemberView, task: TeamTask): Proposal | null {
  const device = v.scanControl?.() ?? null;
  // scanned: as her task says, or as the count's record does (a scan since its latest escalation, whoever's)
  if (task.step === "scanned" || v.countScanned) return scanned(v, task, device?.id ?? null);
  if (!device || !v.count || !v.patient) return cannot(v, task, "not-found", phrase("why.scanNoDevice"));
  if (!v.me.inRoom) return { kind: "act", task: task.id, operation: "navigate", goal: { kind: "room", id: v.room } };
  if (task.goal) return { kind: "act", task: task.id, operation: "navigate", goal: task.goal, patch: [{ id: task.id, set: { goal: undefined } }] };
  if (!v.me.holding.includes(device.id)) {
    const seen = v.items(device.type).find((s) => s.id === device.id);
    if (seen?.holder && seen.holder !== v.me.id) return cannot(v, task, "held", phrase("why.scanHeld", { device: v.itemName(device.type) }));
    if (v.me.holding.length >= 2) return cannot(v, task, "hands-full", phrase("why.scanHandsFull"));
    return { kind: "act", task: task.id, operation: seen?.inReach ? "pick_up" : "approach", targetId: device.id };
  }
  // the wand in hand: to where the world's own check of the scan passes (the wand's operation, EMBODIED §7), then the scan
  if (task.step !== "near") return { kind: "act", task: task.id, operation: "navigate", goal: { kind: "interact", id: device.id, operation: device.operation }, patch: [{ id: task.id, set: { step: "near" } }] };
  return { kind: "act", task: task.id, operation: device.operation, targetId: device.id };
}

/**
 * Scanned: the wand put down, then what the count's record holds said to the surgeon — settled (no retained item: the
 * count excluded, or reconciled), or not: one found — a hold, the wound to check again, and a check of hers for the
 * count taken again (the room already searched).
 */
function scanned(v: MemberView, task: TeamTask, device: string | null): Proposal {
  if (device && v.me.holding.includes(device)) return { kind: "act", task: task.id, operation: "put_down", targetId: device };
  const name = v.count?.name ?? v.itemName(task.item);
  const done: TaskPatch = { id: task.id, set: { status: "done", since: v.round } };
  if (v.countSettled !== false || !v.count) {
    return { kind: "say", to: task.initiator, message: { thread: task.thread, kind: "report", text: phrase("scanClear", { item: name }), about: { item: task.item, scan: true }, evidence: [] }, patch: [done] };
  }
  const check: TeamTask = {
    id: v.newId("task"),
    kind: "check",
    need: "count",
    item: task.item,
    for: task.initiator,
    owner: v.me.id,
    initiator: v.me.id,
    thread: task.thread,
    status: "open",
    since: v.round,
    tried: [],
    acts: 0,
    count: { of: v.count.of, counted: [], searched: [...v.count.places], missing: [], unexpected: [] },
  };
  return { kind: "say", to: task.initiator, message: { thread: task.thread, kind: "request", text: phrase("scanDetected", { item: name }), about: { item: task.item, scan: true, hold: true }, evidence: [] }, patch: [done, { create: check }] };
}

/**
 * After an act of her scan: the scan done — scanned (what it found is read from the record next round); refused where
 * the world points (reach, sight, the patient out of the wand's reach) — walked there and tried again, a few acts at
 * most; anything else — said, and the task declined.
 */
export function afterScan(v: MemberView, task: TeamTask, outcome: { status: string; code?: string; message: string; operation: string; hint?: NonNullable<TeamTask["goal"]> }): Proposal | null {
  const scan = v.scanControl?.()?.operation;
  if (outcome.status === "completed") return outcome.operation === scan ? { kind: "update", patch: [{ id: task.id, set: { step: "scanned" } }] } : null;
  if (outcome.status === "cancelled") return null;
  if (outcome.code === "HANDS_FULL") return cannot(v, task, "hands-full", phrase("why.scanHandsFull"));
  if (outcome.hint && task.acts < MAX_ACTS) return { kind: "update", patch: [{ id: task.id, set: { goal: outcome.hint, ...(outcome.operation === "navigate" ? { step: undefined } : {}) } }] };
  if ((outcome.code === "NOT_IN_RANGE" || outcome.code === "NOT_VISIBLE" || outcome.code === "MOVEMENT_INTERRUPTED") && task.acts < MAX_ACTS) return null;
  const words = outcome.message.split("\n")[0]!.replace(/[.。]\s*$/u, "");
  return cannot(v, task, outcome.code ?? "failed", { en: words, "zh-CN": words });
}
