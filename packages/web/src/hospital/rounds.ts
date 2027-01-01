/**
 * Who lies in which bed (docs/HOSPITAL.md). Every case has a setting (emergency, inpatient…) and every bed space
 * says which settings it takes; a hospital has fewer beds than there are cases, so it opens full and admits anyone
 * else on request, in place of a patient nobody has touched. Pure: the page draws what this decides.
 */
import type { CaseDefinition, FacilityDefinition, VitalsSnapshot } from "@clinicalcraft/core";
import type { WorldPatient } from "../contracts.js";

type Words = { en: string; "zh-CN": string };
type Setting = CaseDefinition["setting"];

/** What the hospital knows of a case before anyone opens it (data/patients.json). */
export interface Entry {
  id: string;
  /** The file its case is in. */
  file: string;
  setting: Setting;
  name: Words;
  /** "29-year-old man", as clinicians write it. */
  about: Words;
  complaint: Words;
  tag: Words;
  appearance: WorldPatient["appearance"];
  /** The case's own posture (absent: the bed space's). */
  posture?: WorldPatient["posture"];
  companion?: { appearance: NonNullable<WorldPatient["companion"]>["appearance"]; label: Words };
  /** What a monitor shows when the case opens (absent: nothing measured yet). */
  vitals: VitalsSnapshot;
  /** The name of the operation written for it. */
  operation?: Words;
  minutes: number;
}

/** slot id → case id */
export type Seats = Record<string, string>;
type Slot = FacilityDefinition["patientSlots"][number];

/** A patient whose own kind of bed a hospital lacks goes to the next best one. */
const ELSEWHERE: Readonly<Record<Setting, readonly Setting[]>> = {
  community: ["outpatient", "emergency"],
  outpatient: ["community", "emergency"],
  emergency: ["ward", "inpatient"],
  inpatient: ["ward", "emergency"],
  ward: ["inpatient", "emergency"],
  icu: ["emergency", "inpatient"],
  "operating-room": ["inpatient", "emergency"],
};

/** The bed spaces that can take a case, the best kind first. */
export function bedsFor(e: Pick<Entry, "setting">, slots: readonly Slot[]): Slot[] {
  for (const want of [e.setting, ...(ELSEWHERE[e.setting] ?? [])]) {
    const found = slots.filter((s) => s.accepts.includes(want));
    if (found.length) return found;
  }
  return [...slots];
}

/** Fill every bed space: the patients with an operation first, then in the order given. */
export function fill(entries: readonly Entry[], slots: readonly Slot[]): Seats {
  const seats: Seats = {};
  for (const e of [...entries.filter((x) => x.operation), ...entries.filter((x) => !x.operation)]) {
    // only a bed of its own kind: a hospital that lacks it does not open with patients in the wrong place
    const free = slots.find((s) => s.accepts.includes(e.setting) && !(s.id in seats)) ?? (e.operation ? bedsFor(e, slots).find((s) => !(s.id in seats)) : undefined);
    if (free) seats[free.id] = e.id;
  }
  return seats;
}

export const slotOf = (seats: Seats, id: string): string | null => Object.keys(seats).find((k) => seats[k] === id) ?? null;

/**
 * The bed for a case asked for by name: its own if it has one, an empty one of the right kind, else the bed of a
 * patient nobody has started on (`busy`: the cases begun), the one with no operation first.
 */
export function admit(e: Entry, seats: Seats, slots: readonly Slot[], busy: ReadonlySet<string>, operations: ReadonlySet<string>): { seats: Seats; slot: string } {
  const has = slotOf(seats, e.id);
  if (has) return { seats, slot: has };
  const beds = bedsFor(e, slots);
  const weight = (s: Slot): number => {
    const who = seats[s.id];
    return !who ? 0 : busy.has(who) ? 3 : operations.has(who) ? 2 : 1;
  };
  const bed = [...beds].sort((a, b) => weight(a) - weight(b))[0]!;
  return { seats: { ...seats, [bed.id]: e.id }, slot: bed.id };
}

/** Keep only what still stands of a saved round: bed spaces and cases that exist, each patient once. */
export function keep(saved: unknown, entries: readonly Entry[], slots: readonly Slot[]): Seats | null {
  if (!saved || typeof saved !== "object") return null;
  const out: Seats = {}, used = new Set<string>();
  for (const s of slots) {
    const id = (saved as Record<string, unknown>)[s.id];
    if (typeof id !== "string" || used.has(id) || !entries.some((e) => e.id === id)) continue;
    used.add(id);
    out[s.id] = id;
  }
  return Object.keys(out).length ? out : null;
}

/** The patient as the world draws them. */
export function patientAt(e: Entry, slot: Slot, locale: "en" | "zh-CN"): WorldPatient {
  return {
    slotId: slot.id,
    caseId: e.id,
    name: e.name[locale],
    appearance: e.appearance,
    // someone who would sit in a clinic lies in a bed
    posture: slot.posture === "lying" ? "lying" : (e.posture ?? slot.posture ?? "standing"),
    tag: `${e.name[locale]} · ${e.about[locale]}`,
    ...(e.companion ? { companion: { appearance: e.companion.appearance, label: e.companion.label[locale] } } : {}),
  };
}

/** Where to stand to talk to whoever is at a bed space, and which way to look: beside them, clear of the bed. */
export function bedside(slot: { x: number; z: number; rot?: number; posture?: string }, bed: { w: number; d: number } | null, free: (x: number, z: number) => boolean): { x: number; z: number; yaw: number; pitch: number } {
  const a = ((slot.rot ?? 0) * Math.PI) / 180, ahead = { x: Math.sin(a), z: Math.cos(a) }, side = { x: Math.cos(a), z: -Math.sin(a) };
  const lying = slot.posture === "lying";
  // from standing eyes to a chest: on a pillow, on a chair, or upright
  const down = (x: number, z: number): number => -Math.atan2(lying ? 0.72 : slot.posture === "sitting" ? 0.45 : 0.2, Math.hypot(slot.x - x, slot.z - z));
  const half = (bed?.w ?? 0.9) / 2, long = (bed?.d ?? 2) / 2;
  const tries: [number, number][] = lying
    ? [[half + 0.75, 0.2], [-half - 0.75, 0.2], [half + 0.75, 0.9], [-half - 0.75, 0.9], [0.3, long + 0.8], [half + 1.2, 1.3], [-half - 1.2, 1.3]]
    : [[0, 1.5], [0.7, 1.3], [-0.7, 1.3], [1.4, 0.3], [-1.4, 0.3], [0, 2.1]];
  for (const [s, f] of tries) {
    const x = slot.x + side.x * s + ahead.x * f, z = slot.z + side.z * s + ahead.z * f;
    if (free(x, z)) return { x, z, yaw: Math.atan2(-(slot.x - x), -(slot.z - z)), pitch: down(x, z) };
  }
  const x = slot.x + ahead.x * 2, z = slot.z + ahead.z * 2;
  return { x, z, yaw: Math.atan2(ahead.x, ahead.z), pitch: down(x, z) };
}
