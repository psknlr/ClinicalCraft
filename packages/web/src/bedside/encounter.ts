/**
 * What the bedside view shows and offers, worked out from the case, its scene and the session: who lies there, what
 * is seen on them now, what each instrument can still find, how each treatment is given by hand. Pure: no DOM, no
 * WebGL — and no medicine of its own (docs/BEDSIDE.md).
 */
import { patientPosture, pictured, t, vitalsAt, vitalValue, type BedsideExam, type BedsideScene, type BedsideTreatment, type BodyPlace, type BodyState, type CaseDefinition, type ExamFinding, type ExamTool, type Intervention, type SessionState, type TreatmentAct } from "@clinicalcraft/core";
import type { Exposed, Framing, HandTool, PatientShown } from "./view.js";
import { own } from "./human-data.js";
import type { PersonSpec } from "./person.js";
import type { Setting } from "./room.js";
import type { SkinSign } from "./skin.js";
import { PLACES } from "./zones.js";

type Id = string;

/** Age in years. */
export const yearsOf = (c: CaseDefinition): number => c.patient.age / (c.patient.ageUnit === "days" ? 365 : c.patient.ageUnit === "months" ? 12 : 1);
export const isMinor = (c: CaseDefinition): boolean => yearsOf(c) < 18;

/** Tones and hair for a patient whose case says nothing of them: the figure's, not a fact of the case. */
const TONES = ["#d9b08e", "#d2a683", "#e0b898", "#c99c78"], HAIR = ["#1d1614", "#241a15", "#171214"];

export function personOf(c: CaseDefinition, scene: BedsideScene): PersonSpec {
  const p = c.patient, a = p.appearance, age = yearsOf(c), seed = c.id;
  const pick = (from: readonly string[], what: string): string => from[Math.floor(own(seed, what) * from.length)]!;
  const said = a.skin !== "#cba88a";
  const sex = a.presentation === "feminine" || (!a.presentation && p.sex === "female") ? "female" : a.presentation === "masculine" || p.sex === "male" ? "male" : "other";
  const bmi = p.weightKg && p.heightCm && age > 15 ? p.weightKg / (p.heightCm / 100) ** 2 : null;
  const has = (what: string): number => scene.states.find((s) => s.what === what)?.amount ?? 0;
  const weight = has("thin") ? -has("thin") : has("obese") ? has("obese") : bmi ? Math.max(-1, Math.min(1, (bmi - 22.5) / 9)) : a.build === "slim" ? -0.45 : a.build === "heavy" ? 0.7 : 0;
  const style = a.hairStyle !== "short" ? a.hairStyle : sex === "female" && age > 3 ? (["long", "bob", "ponytail"] as const)[Math.floor(own(seed, "style") * 3)]! : "short";
  const gowns = [["#a9c3cf", "#5b87a3"], ["#b5c8b4", "#5f8c72"], ["#c6bfd2", "#7d6f9d"], ["#c9c2b2", "#8b7a5a"]] as const;
  const gown = gowns[Math.floor(own(seed, "gown") * gowns.length)]!;
  return {
    seed,
    age,
    sex,
    weight,
    hairStyle: style,
    grey: Math.max(0, Math.min(0.9, (age - 42) / 38)),
    belly: age >= 18,
    ...(scene.without ? { without: scene.without } : {}),
    look: { tone: said ? a.skin : pick(TONES, "tone"), hair: a.hair !== "#3b3027" ? a.hair : pick(HAIR, "hair"), age, beard: sex === "male" && age > 17 ? 0.25 + 0.45 * own(seed, "beard") : 0 },
    // out of doors they wear their own shirt
    gown: c.setting === "community" ? { colour: a.shirt } : { colour: gown[0], print: gown[1] },
  };
}

/**
 * Which room the patient is in. The case says where the care happens, but a case runs through places: a patient
 * admitted to a ward goes to theatre and comes back, and sees a clinic weeks later. So the phase decides when its
 * own name says a place, and the case's setting decides the rest.
 */
const PHASE_ROOM: [RegExp, Setting][] = [
  [/theatre|theater|operat|intra-?op|surger/i, "theatre"],
  [/\bicu\b|critical|intensive|hdu|resus/i, "icu"],
  [/\bed\b|emergenc|casualty|triage|ambulance|arrival|presentation/i, "emergency"],
  [/follow-?up|clinic|outpatient|review|discharge|home|community/i, "clinic"],
  [/ward|post-?op|inpatient|admission|day-?\d/i, "ward"],
];

/** What a phase's own declared place means for the room drawn (`phase.location`, docs/CASE_AUTHORING.md §6). */
const PLACE_ROOM: Record<string, Setting> = {
  "operating-room": "theatre",
  theatre: "theatre",
  icu: "icu",
  hdu: "icu",
  resus: "emergency",
  emergency: "emergency",
  triage: "emergency",
  outpatient: "clinic",
  consult: "clinic",
  clinic: "clinic",
  ward: "ward",
  inpatient: "ward",
  bay: "ward",
  // a catheter or angiography suite is an intervention room, lit and draped like a theatre, not a bay in the emergency department
  fluoroscopy: "theatre",
  surgery: "theatre",
};

export function settingOf(c: CaseDefinition, phase: string): Setting {
  // what the case itself says of the phase's place comes first
  const at = c.phases.find((p) => p.id === phase)?.location;
  const said = at ? PLACE_ROOM[at.roomKind ?? at.setting ?? at.capability ?? ""] : undefined;
  if (said) return said;
  const here = PHASE_ROOM.find(([re]) => re.test(phase))?.[1];
  if (c.setting === "community") return here === "clinic" || !here ? "garden" : here;
  if (here) return here;
  return c.setting === "emergency" ? "emergency" : c.setting === "icu" ? "icu" : c.setting === "outpatient" ? "clinic" : c.setting === "operating-room" ? "theatre" : "ward";
}

/** What leaves something on the patient, and where. */
const WORN: Partial<Record<TreatmentAct, { id: PatientShown["worn"][number]["id"]; place?: string }>> = {
  cannula: { id: "cannula" },
  mask: { id: "mask", place: "mouth" },
  "cannula-nose": { id: "prongs", place: "nose" },
  airway: { id: "airway", place: "mouth" },
  ventilator: { id: "airway", place: "mouth" },
  monitor: { id: "leads", place: "sternum" },
  electrodes: { id: "leads", place: "sternum" },
  "tube-nose": { id: "nasal-tube", place: "nose" },
  dress: { id: "dressing" },
  shock: { id: "pad" },
};
const AIR = new Set(["mask", "prongs", "airway"]);

export interface Bedside {
  c: CaseDefinition;
  scene: BedsideScene;
}

/** The patient as the session has them. `extra`: put on in an examination (a cuff, a probe). */
/**
 * Marks on the skin that do not go when the stage does. A scar stays; a wound, a dead patch or a lump is still
 * there days later, fainter; a bruise fades away. How fast is this simulation's convention, not a measurement:
 * each stage the case has passed takes the mark down by the amount below, no further than its floor.
 */
const HEALS: Partial<Record<SkinSign["kind"], { each: number; floor: number }>> = {
  scar: { each: 1, floor: 1 },
  striae: { each: 1, floor: 1 },
  pigment: { each: 0.9, floor: 0.6 },
  wound: { each: 0.75, floor: 0.35 },
  ulcer: { each: 0.8, floor: 0.4 },
  necrosis: { each: 0.9, floor: 0.6 },
  crust: { each: 0.7, floor: 0.3 },
  lump: { each: 0.85, floor: 0.4 },
  bruise: { each: 0.55, floor: 0.15 },
  purpura: { each: 0.5, floor: 0.12 },
};

export function shownNow({ c, scene }: Bedside, s: SessionState, extra: PatientShown["worn"] = []): PatientShown {
  const order = c.phases.map((p) => p.id);
  const now = order.indexOf(s.phase);
  /** How much of a mark is left: 1 while the record still shows it, less for each stage since, 0 once it is gone. */
  const left = (x: (typeof scene.signs)[number]): number => {
    if (pictured(c, s, x.from, x.through)) return 1;
    const heals = HEALS[x.kind];
    if (!heals || now < 0) return 0;
    const was = order.findIndex((ph) => pictured(c, { ...s, phase: ph }, x.from, x.through));
    if (was < 0 || was >= now) return 0;
    return Math.max(heals.floor, Math.pow(heals.each, now - was));
  };
  const signs: SkinSign[] = scene.signs
    .map((x) => ({ x, k: left(x) }))
    .filter(({ k }) => k > 0)
    .map(({ x, k }) => ({ kind: x.kind, at: x.at ?? PLACES[x.place!]!.at, size: x.size, strength: x.strength * k, ...(x.raised !== undefined ? { raised: (x.raised / 1000) * k } : {}), ...(x.along ? { along: x.along } : {}) }));
  const states: PatientShown["states"] = {};
  for (const x of scene.states) if (pictured(c, s, x.from, x.through)) states[x.what] = Math.max(states[x.what] ?? 0, x.amount);
  let worn = [...extra], drip = false, raise = patientPosture(c, s) === "lying" ? scene.raise : Math.max(scene.raise, 45);
  const here = settingOf(c, s.phase);
  for (const r of s.interventions) {
    const t = scene.treat[r.interventionId];
    if (!t) continue;
    // a line, a tube or a mask put in during the admission is not still on the patient when they are next seen in
    // clinic or at home; the case's own phases are the only record of that, so the room the phase happens in decides
    if (r.phase && r.phase !== s.phase && (here === "clinic" || here === "garden") && settingOf(c, r.phase) !== here) continue;
    if (t.act === "infuse") drip = true;
    if (t.act === "raise-bed") raise = 60;
    if (t.act === "lie-flat" || t.act === "compress-chest") raise = 0;
    const w = WORN[t.act];
    if (w) {
      if (AIR.has(w.id)) worn = worn.filter((x) => !AIR.has(x.id));
      for (const place of w.place ? [w.place] : t.places.length ? t.places : ["forearm-right"]) if (!worn.some((x) => x.id === w.id && x.place === place)) worn.push({ id: w.id, place });
    }
    // what is given into a vein needs a way into it
    if ((t.act === "infuse" || t.act === "inject") && t.places.some((p) => /forearm|elbow|hand|wrist/.test(p)) && !worn.some((x) => x.id === "cannula")) worn.push({ id: "cannula", place: t.places.find((p) => /forearm|elbow|hand|wrist/.test(p))! });
  }
  const showing = scene.pregnant && scene.pregnant.phases.includes(s.phase) ? Math.min(1, Math.max(0.15, (scene.pregnant.weeks - 12) / 27)) : 0;
  if (showing) states.distended = Math.max(states.distended ?? 0, showing);
  if (states.ventilated && !worn.some((x) => x.id === "airway")) worn = [...worn.filter((x) => !AIR.has(x.id)), { id: "airway", place: "mouth" }];
  for (const [what, amount] of Object.entries(bodyLook(c, s))) {
    const key = what as BodyState;
    if (amount) states[key] = Math.max(states[key] ?? 0, amount);
  }
  const v = vitalsAt(c, s);
  return { signs, states, breaths: c.physiology ? (vitalValue(c, s, "rr") ?? null) : toldRates(c, s).breaths, worn, drip, raise };
}

/**
 * How the patient looks for the state their body is in now (docs/BEDSIDE.md): colour, breathing, sweat and how
 * awake they are follow the engine's own signal, whether or not anyone has attached a monitor. The case's own
 * recorded signs always win where they are stronger; nothing here is a number, and nothing here is a finding.
 */
export function bodyLook(c: CaseDefinition, s: SessionState): Partial<Record<string, number>> {
  if (!c.physiology) return {};
  const v = (k: "hr" | "sbp" | "rr" | "spo2" | "temp" | "gcs" | "pain"): number | undefined => vitalValue(c, s, k);
  const u = usualRates(yearsOf(c)), out: Partial<Record<string, number>> = {};
  const band = (x: number, from: number, to: number): number => Math.max(0, Math.min(1, (x - from) / (to - from)));
  const spo2 = v("spo2"), rr = v("rr"), sbp = v("sbp"), temp = v("temp"), gcs = v("gcs"), pain = v("pain"), hr = v("hr");
  // Central cyanosis needs about 5 g/dL of deoxygenated haemoglobin in the blood, so a patient with an ordinary
  // haemoglobin begins to look blue around a saturation of 90 and is plainly blue in the low 80s. A saturation of 92
  // is not a blue patient, and drawing one there teaches the eye wrongly.
  if (spo2 !== undefined && spo2 < 90) out.blue = 0.2 + 0.8 * band(spo2, 90, 75);
  if (rr !== undefined && rr > u.breaths * 1.35) out.breathless = 0.3 + 0.6 * band(rr, u.breaths * 1.35, u.breaths * 2.2);
  if (sbp !== undefined && sbp < u.systolic * 0.85) out.pale = 0.3 + 0.6 * band(sbp, u.systolic * 0.85, u.systolic * 0.6);
  if (temp !== undefined && temp > 38) out.flushed = 0.3 + 0.6 * band(temp, 38, 40);
  const wet = Math.max(temp !== undefined && temp > 38.5 ? band(temp, 38.5, 40.5) : 0, sbp !== undefined && sbp < u.systolic * 0.8 ? band(sbp, u.systolic * 0.8, u.systolic * 0.6) : 0, hr !== undefined && hr > u.heart * 1.5 ? band(hr, u.heart * 1.5, u.heart * 2) : 0);
  if (wet > 0) out.sweating = 0.25 + 0.6 * wet;
  if (gcs !== undefined && gcs <= 13) out[gcs <= 8 ? "unconscious" : "drowsy"] = gcs <= 8 ? Math.min(1, 0.6 + (9 - gcs) * 0.08) : 0.3 + 0.5 * band(13 - gcs, 0, 5);
  if (pain !== undefined && pain >= 5) out["in-pain"] = 0.3 + 0.6 * band(pain, 5, 9);
  return out;
}

/** The pulse and breaths a minute that a vital-signs finding of this phase gives, read from its own words. */
function toldRates(c: CaseDefinition, s: SessionState): { heart: number | null; breaths: number | null } {
  let heart: number | null = null, breaths: number | null = null;
  for (const f of c.exam) {
    if (f.system !== "vitals" || !findingNow(f, s)) continue;
    const x = t(f.finding, "en");
    heart ??= Number(/\b(?:pulse|heart rate)\D{0,12}?(\d{2,3})\b/i.exec(x)?.[1] ?? NaN) || null;
    breaths ??= Number(/\b(?:respiratory rate|breathing rate|breaths)\D{0,12}?(\d{1,3})\b/i.exec(x)?.[1] ?? NaN) || null;
  }
  return { heart, breaths };
}
/** Medians by age (years, heart, breaths) of healthy children: Fleming S et al., Lancet 2011;377:1011-8 (birth, one month, two years); a resting adult at eighteen. */
const BY_AGE = [[0, 127, 44, 70], [0.08, 145, 43, 75], [2, 113, 26, 90], [6, 98, 21, 98], [18, 76, 15, 118]] as const;
function usualRates(age: number): { heart: number; breaths: number; systolic: number } {
  const last = BY_AGE.length - 1;
  const i = Math.max(1, BY_AGE.findIndex((x) => x[0] >= age)), b = age >= 18 ? BY_AGE[last]! : BY_AGE[i]!, a = age >= 18 ? b : BY_AGE[i - 1]!;
  const k = b[0] === a[0] ? 0 : (age - a[0]) / (b[0] - a[0]);
  const at = (j: 1 | 2 | 3): number => Math.round(a[j] + (b[j] - a[j]) * k);
  return { heart: at(1), breaths: at(2), systolic: at(3) };
}
/** The rates that are heard: the monitor's, else those a finding gives, else the usual ones of that age. */
export function ratesNow({ c }: Bedside, s: SessionState): { heart: number; breaths: number } {
  // the body's own rates, whether or not a monitor is on it; then what a finding says; then the usual ones of that age
  const told = toldRates(c, s), usual = usualRates(yearsOf(c));
  // a measured 0 is a rate, not a missing value: a heart in ventricular fibrillation is not heard beating at 76
  const measured = (k: "hr" | "rr"): number | null => (c.physiology ? (vitalValue(c, s, k) ?? null) : null);
  const pick = (m: number | null, said: number | null, usualRate: number): number => (m !== null ? m : (said ?? usualRate));
  return { heart: pick(measured("hr"), told.heart, usual.heart), breaths: pick(measured("rr"), told.breaths, usual.breaths) };
}

/* ---------------- examining ---------------- */

/** An instrument on the tray. `ask`: words instead of a hand. */
export interface TrayTool {
  tool: ExamTool;
  hand: HandTool | null;
}
const T = (id: string, held: HandTool["held"], grip: HandTool["grip"], gesture: HandTool["gesture"], seconds: number, depth: number): HandTool => ({ id, held, grip, gesture, seconds, depth });
export const EXAM_HANDS: Readonly<Record<ExamTool, HandTool | null>> = {
  look: T("look", null, "flat", "hold", 1.1, 0),
  feel: T("feel", null, "press", "hold", 1.2, 0.016),
  percuss: T("percuss", null, "percuss", "tap-twice", 0.2, 0.003),
  listen: T("listen", "stethoscope", "press", "hold", 2.4, 0.003),
  torch: T("torch", "torch", "hold", "hold", 1.3, 0),
  scope: T("scope", "scope", "hold", "hold", 1.8, 0),
  hammer: T("hammer", "hammer", "hold", "tap", 0.2, 0.004),
  fork: T("fork", "fork", "pinch", "hold", 1.8, 0.001),
  pin: T("pin", "pin", "pinch", "tap", 0.2, 0.001),
  move: T("move", null, "hold", "drag", 1, 0),
  vitals: T("vitals", "cuff", "hold", "hold", 1.6, 0.002),
  cuff: T("cuff", "cuff", "hold", "hold", 1.6, 0.002),
  oximeter: T("oximeter", "oximeter", "pinch", "hold", 1.2, 0),
  thermometer: T("thermometer", "thermometer", "hold", "hold", 1.2, 0),
  tape: T("tape", "tape", "pinch", "hold", 1.4, 0),
  ask: null,
  speak: null,
  private: null,
};
export const TRAY_ORDER: readonly ExamTool[] = ["look", "feel", "listen", "percuss", "torch", "vitals", "thermometer", "cuff", "oximeter", "hammer", "move", "pin", "fork", "scope", "tape", "speak", "ask", "private"];

/** For the set of observations, each place takes its own instrument. */
export function handFor(tool: ExamTool, place: string | undefined): HandTool | null {
  if (tool !== "vitals" || !place) return EXAM_HANDS[tool];
  if (/fingertip|toe/.test(place)) return EXAM_HANDS.oximeter;
  if (/forehead|mouth|ear/.test(place)) return EXAM_HANDS.thermometer;
  if (/wrist/.test(place)) return EXAM_HANDS.feel;
  return EXAM_HANDS.cuff;
}

export const findingNow = (f: ExamFinding, s: SessionState): boolean => !f.phases?.length || f.phases.includes(s.phase);

export interface ExamChoice {
  f: ExamFinding;
  e: BedsideExam;
  done: boolean;
}
/** What can be examined now, by instrument. */
export function examsNow({ c, scene }: Bedside, s: SessionState): Map<ExamTool, ExamChoice[]> {
  const out = new Map<ExamTool, ExamChoice[]>();
  for (const tool of TRAY_ORDER) {
    const list = c.exam.filter((f) => findingNow(f, s) && scene.exam[f.id]?.tool === tool).map((f) => ({ f, e: scene.exam[f.id]!, done: s.examined.includes(f.id) }));
    if (list.length) out.set(tool, list);
  }
  return out;
}

/** Places reached for each finding; a finding is found once every one of its places is. */
export class Reached {
  private readonly at = new Map<Id, Set<string>>();
  /** The place counts for these findings; returns those now complete. */
  mark(choices: readonly ExamChoice[], place: string): ExamChoice[] {
    const out: ExamChoice[] = [];
    for (const x of choices) {
      if (!x.e.places.includes(place as BodyPlace)) continue;
      const set = this.at.get(x.f.id) ?? new Set<string>();
      this.at.set(x.f.id, set);
      set.add(place);
      if (x.e.places.every((p) => set.has(p))) {
        out.push(x);
        this.at.delete(x.f.id);
      }
    }
    return out;
  }
  has(id: Id, place: string): boolean {
    return this.at.get(id)?.has(place) ?? false;
  }
  /** The places still to reach, those of findings not made yet first. */
  left(choices: readonly ExamChoice[]): string[] {
    const open = choices.filter((x) => !x.done), from = open.length ? open : choices;
    return [...new Set(from.flatMap((x) => x.e.places.filter((p) => !this.has(x.f.id, p))))];
  }
}

/** How the bedclothes lie for a place, and how the camera stands. */
export function exposeFor(places: readonly string[], minor: boolean): Exposed {
  if (places.some((p) => /belly|epigast|umbil|suprap|flank/.test(p))) return minor ? "covered" : "belly";
  return places.some((p) => /thigh|knee|shin|calf|ankle|foot|sole|toe|hip/.test(p)) ? "legs" : "covered";
}
export function frameFor(place: string): Framing {
  // the arms first: "forearm" has an "ear" in it
  if (/arm|elbow|wrist|hand|finger/.test(place)) return /-left$/.test(place) ? "arm-left" : "arm-right";
  if (/face|forehead|mouth|nose|chin|scalp|eye|ear|cheek|jaw|neck|trachea|thyroid|supraclav/.test(place)) return "face";
  if (/belly|epigast|umbil|suprap|flank|groin/.test(place)) return "belly";
  if (/ankle|foot|sole|toe/.test(place)) return "feet";
  if (/thigh|knee|shin|calf|hip/.test(place)) return "legs";
  return "chest";
}

/* ---------------- treating ---------------- */

/** How an act is done with the hand (null: said, signed or left to others — one long press). `times`: how often at each place. */
export function treatHand(t: BedsideTreatment): { hand: HandTool; places: readonly string[]; times: number } | null {
  const at = (hand: HandTool, fallback: readonly string[], times = 1): { hand: HandTool; places: readonly string[]; times: number } | null => {
    const places = t.places.length ? t.places : fallback;
    return places.length ? { hand, places, times } : null;
  };
  switch (t.act) {
    case "cannula": return at(T("cannula", "cannula", "pinch", "hold", 2, 0.001), ["elbow-crease-right"]);
    case "inject": return at(T("inject", "syringe", "pinch", "hold", 2.2, 0.001), ["forearm-right"]);
    case "infuse": return at(T("infuse", "bag", "hold", "hold", 1.4, 0), ["forearm-right"]);
    case "swallow": return at(T("swallow", "cup", "pinch", "hold", 1.4, 0), ["mouth"]);
    case "inhale": return at(T("inhale", "inhaler", "hold", "hold", 2.4, 0), ["mouth"]);
    case "mask": return at(T("mask", "mask", "pinch", "hold", 1.2, 0), ["mouth"]);
    case "cannula-nose": return at(T("prongs", "prongs", "pinch", "hold", 1.2, 0), ["nose"]);
    case "airway": return at(T("airway", "airway", "pinch", "hold", 2.8, 0), ["mouth"]);
    case "monitor":
    case "electrodes": return at(T("electrode", "electrode", "pinch", "tap", 0.2, 0.002), ["shoulder-right", "shoulder-left", "chest-side-left"]);
    case "dress": return at(T("dress", "dressing", "press", "hold", 1.4, 0.003), []);
    case "apply": return at(T("apply", null, "pinch", "hold", 1.6, 0.003), []);
    case "press": return at(T("press", null, "press", "hold", 3, 0.014), []);
    case "compress-chest": return at(T("compress", null, "press", "tap", 0.2, 0.034), ["sternum"], 12);
    case "shock": return at(T("pads", "paddle", "press", "hold", 1, 0.002), ["shoulder-right", "chest-side-left"]);
    case "tube-nose": return at(T("tube-nose", "nasal-tube", "pinch", "hold", 2.6, 0), ["nose"]);
    case "sample": return at(T("sample", "tube", "pinch", "hold", 2, 0.001), ["elbow-crease-right"]);
    // a drain is put in where the case says, and nowhere else
    case "drain": return at(T("drain", "nasal-tube", "pinch", "hold", 2.6, 0.002), []);
    case "needle": return at(T("needle", "syringe", "pinch", "hold", 2.4, 0.001), []);
    case "warm":
    case "cool":
    case "wash":
    case "splint": return at(T(t.act, "dressing", "press", "hold", 1.6, 0.003), []);
    default: return null;
  }
}

/**
 * A treatment done by hand in more than one step (docs/BEDSIDE.md, "By hand, step by step"): ordinary technique, the
 * same for every patient, in the order it is done. Each step has its own instrument, its own place and its own
 * words; the treatment reaches the engine only once every step is done. Null: this act is done in one step.
 */
export function procedure(t: BedsideTreatment): { id: string; hand: HandTool; places: readonly string[]; times: number }[] | null {
  const one = treatHand(t);
  if (!one) return null;
  const at = (id: string, hand: HandTool, places: readonly string[] = one.places, times = 1) => ({ id, hand, places, times });
  const clean = (places = one.places) => at("clean", { ...T("clean", "dressing", "press", "drag", 1.4, 0.004), moves: false }, places);
  const numb = (places = one.places) => at("numb", T("numb", "syringe", "pinch", "hold", 1.8, 0.001), places);
  const secure = (places = one.places) => at("secure", T("secure", "dressing", "press", "hold", 1.2, 0.003), places);
  switch (t.act) {
    case "cannula": return [clean(), at("enter", one.hand), secure()];
    case "inject": return one.places.some((p) => /forearm|elbow|hand|wrist/.test(p)) ? null : [clean(), at("enter", one.hand)];
    case "sample": return [clean(), at("blood", one.hand), secure()];
    case "needle": return [clean(), numb(), at("aspirate", one.hand), secure()];
    case "drain": return [clean(), numb(), at("aspirate", T("needle", "syringe", "pinch", "hold", 2.4, 0.001)), at("tube", T("drain", "nasal-tube", "pinch", "hold", 2.6, 0.002)), secure()];
    case "tube-nose": return [at("measure", T("measure", "tape", "pinch", "hold", 1.2, 0)), at("pass", one.hand), at("listen", T("check", "stethoscope", "press", "hold", 1.8, 0.003), ["epigastrium"]), secure(["nose"])];
    case "airway": return [at("tilt", T("tilt", null, "hold", "drag", 1.2, 0), ["forehead"]), at("airwayIn", one.hand), at("listen", T("check", "stethoscope", "press", "hold", 1.8, 0.003), ["lung-mid-left", "lung-mid-right"]), secure(["cheek-right"])];
    case "shock": return [at("padOn", T("pad", "electrode", "pinch", "tap", 0.2, 0.002), one.places), at("clear", T("pads", "paddle", "press", "hold", 1.6, 0.002), ["sternum"])];
    default: return null;
  }
}

/** Treatments sorted for the list, as the case has them. */
export function treatmentsBy(c: CaseDefinition): Map<Intervention["kind"], Intervention[]> {
  const out = new Map<Intervention["kind"], Intervention[]>();
  for (const v of c.interventions) (out.get(v.kind) ?? out.set(v.kind, []).get(v.kind)!).push(v);
  return out;
}
