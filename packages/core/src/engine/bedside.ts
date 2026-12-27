/**
 * The bedside scene of a case (schema/bedside.ts): the authored one checked against its case, or — for a case that
 * has none — one worked out from the words of its examinations and treatments. Pure.
 */
import { t } from "../i18n.js";
import type { CaseDefinition, ExamFinding, Intervention } from "../schema/case.js";
import { BEDSIDE_SCHEMA_ID, type BedsideExam, type BedsideScene, type BedsideTreatment, type BodyPlace } from "../schema/bedside.js";
import type { SessionState } from "../schema/session.js";

const both = (name: string): BodyPlace[] => [`${name}-left`, `${name}-right`] as BodyPlace[];
const LUNGS = [...both("lung-upper"), ...both("lung-base")];
const HEART: BodyPlace[] = ["aortic", "pulmonary", "tricuspid", "apex"];
const BELLY: BodyPlace[] = ["epigastrium", ...both("lower-belly"), "umbilical"];

/** The side a phrase names, if only one. */
function side(text: string): "left" | "right" | null {
  const l = /\bleft\b/.test(text), r = /\bright\b/.test(text);
  return l === r ? null : l ? "left" : "right";
}
const sided = (name: string, s: "left" | "right" | null): BodyPlace[] => (s ? [`${name}-${s}` as BodyPlace] : both(name));

/** How an examination is most naturally done, from its own words. */
export function draftExam(f: ExamFinding): BedsideExam {
  const m = t(f.maneuver, "en").toLowerCase(), s = side(m);
  const e = (tool: BedsideExam["tool"], places: BodyPlace[] = [], more: Partial<BedsideExam> = {}): BedsideExam => ({ tool, places, ...more });
  if (f.system === "genitourinary" && /genital|scrot|penis|testic|vagina|vulva|pelvic|specul/.test(m)) return e("private");
  if (f.system === "rectal" || /rectal|speculum|bimanual/.test(m)) return e("private");
  if (/fundosc|ophthalmoscop|optic disc|otoscop/.test(m)) return e("scope", sided(/otoscop/.test(m) ? "ear" : "eye", s));
  if (/pupil|pen torch/.test(m) || (/\beyes?\b/.test(m) && f.system === "heent")) return e("torch", both("eye"));
  if (/throat|oral|mouth|tonsil|tongue/.test(m) && f.system !== "neurological") return e("torch", ["mouth"]);
  if (/temperature/.test(m) && f.system === "vitals" && !/pulse|pressure|heart|vital/.test(m)) return e("thermometer", ["forehead"]);
  if (f.system === "vitals") return /weigh/.test(m) ? e("ask", [], { ask: "walk" }) : e("vitals", ["upper-arm-right", "fingertip-left", "forehead"]);
  if (/auscult|listen|heart sounds|breath sounds|bowel sounds/.test(m)) return e("listen", /bowel|abdom/.test(m) ? ["umbilical", "lower-belly-right"] : /heart|cardi|valve/.test(m) || f.system === "cardiovascular" ? HEART : f.system === "abdomen" ? ["umbilical", "lower-belly-right"] : LUNGS);
  if (/percuss|shifting dull/.test(m)) return e("percuss", f.system === "respiratory" ? LUNGS : both("flank"));
  if (/gait|walk|stand/.test(m)) return e("ask", [], { ask: "walk" });
  if (/finger.?nose|coordinat|heel/.test(m)) return e("ask", [], { ask: "finger-nose" });
  if (/smile|facial/.test(m)) return e("ask", [], { ask: "smile" });
  if (/reflex|tendon/.test(m)) return e("hammer", [...both("knee"), ...both("elbow")]);
  if (/plantar|babinski/.test(m)) return e("feel", both("sole"));
  if (/vibration|tuning/.test(m)) return e("fork", both("toe"));
  if (/sensation|pinprick|monofilament/.test(m)) return e("pin", [...both("foot"), ...both("hand")]);
  if (/neck stiff|kernig|mening/.test(m)) return e("move", ["neck"]);
  if (/power|tone|strength|drift/.test(m)) return e("move", [...both("wrist"), ...both("ankle")]);
  if (f.system === "mental-status" || /conscious|alert|responsive|gcs|memory|orient|speech/.test(m)) return e("speak", ["face"]);
  if (f.system === "neurological") return e("ask", [], { ask: "raise-arms" });
  if (/jvp|neck vein|jugular/.test(m)) return e("look", both("neck-vein"));
  if (/refill|perfusion|peripher|circulation|pulse/.test(m)) return e("feel", [...sided("wrist", s), ...sided("fingertip", s)]);
  if (f.system === "cardiovascular") return e("listen", HEART);
  if (f.system === "respiratory") return /inspect|observ|work|pattern|shape|look/.test(m) ? e("look", ["sternum", "neck"]) : e("listen", LUNGS);
  if (f.system === "lymphatic") return /groin|inguinal/.test(m) ? e("feel", sided("groin", s)) : e("feel", [...both("jaw"), ...both("supraclavicular")]);
  if (f.system === "neck") return e("feel", [/thyroid/.test(m) ? "thyroid" : /trachea/.test(m) ? "trachea" : "neck"]);
  if (f.system === "abdomen") {
    if (/renal angle|flank|loin/.test(m)) return e("percuss", sided("flank", s));
    if (/spleen/.test(m) && !/liver/.test(m)) return e("feel", ["upper-belly-left"]);
    if (/liver/.test(m) && !/spleen/.test(m)) return e("feel", ["upper-belly-right"]);
    if (/liver|spleen/.test(m)) return e("feel", both("upper-belly"));
    return /look|inspect/.test(m) && !/palp|feel/.test(m) ? e("look", BELLY) : e("feel", BELLY);
  }
  if (f.system === "musculoskeletal") return /calf|calves/.test(m) ? e("feel", sided("calf", s)) : /leg/.test(m) ? e("feel", [...sided("shin", s), ...sided("calf", s)]) : /chest wall/.test(m) ? e("feel", ["sternum", ...both("chest-side")]) : /hip/.test(m) ? e("move", sided("hip", s)) : e("feel", sided("knee", s));
  if (f.system === "skin") return /leg|calf/.test(m) ? e("look", [...sided("shin", s), ...sided("foot", s)]) : /hand|nail|feet/.test(m) ? e("look", [...both("hand"), ...both("foot")]) : e("look", ["face", ...both("forearm"), "umbilical"]);
  if (f.system === "heent") return e("look", ["face"]);
  if (f.system === "genitourinary") return e("feel", ["suprapubic"]);
  return e("look", ["face", "sternum"]);
}

/** How a treatment is most naturally given, from its kind and its words. */
export function draftTreatment(v: Intervention): BedsideTreatment {
  const n = `${t(v.name, "en")} ${v.dose ? t(v.dose, "en") : ""}`.toLowerCase();
  const a = (act: BedsideTreatment["act"], places: BodyPlace[] = []): BedsideTreatment => ({ act, places });
  switch (v.kind) {
    case "monitoring":
      return /ecg|cardiac|monitor/.test(n) ? a("monitor", ["shoulder-right", "shoulder-left", "chest-side-left", "fingertip-left"]) : a("team");
    case "oxygen":
      return /nasal|cannula/.test(n) && !/mask/.test(n) ? a("cannula-nose", ["nose"]) : a("mask", ["mouth"]);
    case "airway":
      return /intubat|laryngeal|bag/.test(n) ? a("airway", ["mouth"]) : /ventilat/.test(n) ? a("ventilator", ["mouth"]) : a("team");
    case "positioning":
      return /flat|supine|legs/.test(n) ? a("lie-flat") : /side|lateral|turn|prone/.test(n) ? a("turn") : a("raise-bed");
    case "fluid":
      return a("infuse", ["forearm-right"]);
    case "consult":
      return a("call");
    case "disposition":
      return a("sign");
    case "medication":
      if (/inhal|nebul|puff|spacer/.test(n)) return a("inhale", ["mouth"]);
      if (/\boral|tablet|capsule|by mouth|chew|\bpo\b|swallow/.test(n)) return a("swallow", ["mouth"]);
      if (/intramuscular|\bim\b/.test(n)) return a("inject", ["thigh-right"]);
      if (/subcutaneous|\bsc\b|insulin/.test(n)) return a("inject", ["lower-belly-left"]);
      return a(/infusion|over \d+|drip/.test(n) ? "infuse" : "inject", ["forearm-right"]);
    case "procedure":
      if (/iv access|cannula|venous access/.test(n)) return a("cannula", ["elbow-crease-right"]);
      if (/catheter/.test(n) && /urin|bladder/.test(n)) return a("private");
      if (/nasogastric|ng tube/.test(n)) return a("tube-nose", ["nose"]);
      if (/compression|cpr/.test(n)) return a("compress-chest", ["sternum"]);
      if (/defib|cardioversion|shock/.test(n)) return a("shock", ["shoulder-right", "chest-side-left"]);
      if (/dressing|wound care/.test(n)) return a("dress");
      if (/blood sample|cultures|bloods/.test(n)) return a("sample", ["elbow-crease-right"]);
      return a("team");
    default:
      return /explain|tell|discuss|inform|counsel|reassur|teach|educat/.test(n) ? a("tell") : /consent|form|record|document|report/.test(n) ? a("sign") : /call|refer|notify/.test(n) ? a("call") : a("team");
  }
}

/** A scene for a case nobody has written one for: its acts, and nothing seen beyond the words. */
export function draftBedside(c: CaseDefinition): BedsideScene {
  return {
    schema: BEDSIDE_SCHEMA_ID,
    case: c.id,
    caseVersion: c.version,
    raise: c.patient.posture === "lying" ? 25 : 45,
    signs: [],
    states: [],
    exam: Object.fromEntries(c.exam.map((f) => [f.id, draftExam(f)])),
    treat: Object.fromEntries(c.interventions.map((v) => [v.id, draftTreatment(v)])),
    inWords: [],
  };
}

/** What does not fit between a scene and its case (empty: it fits). */
export function bedsideIssues(c: CaseDefinition, s: BedsideScene): string[] {
  const out: string[] = [];
  if (s.case !== c.id) out.push(`is for ${s.case}, not ${c.id}`);
  const findings = new Map(c.exam.map((f) => [f.id, f])), acts = new Set(c.interventions.map((v) => v.id));
  for (const f of c.exam) if (!s.exam[f.id]) out.push(`examination "${f.id}" has no way to be done`);
  for (const v of c.interventions) if (!s.treat[v.id]) out.push(`treatment "${v.id}" has no way to be given`);
  for (const id of Object.keys(s.exam)) if (!findings.has(id)) out.push(`no examination "${id}" in the case`);
  for (const id of Object.keys(s.treat)) if (!acts.has(id)) out.push(`no treatment "${id}" in the case`);
  for (const [id, e] of Object.entries(s.exam)) {
    if (e.tool === "ask" && !e.ask) out.push(`examination "${id}" asks for nothing`);
    if (!["ask", "speak", "private"].includes(e.tool) && !e.places.length) out.push(`examination "${id}" has no place`);
  }
  for (const [i, x] of [...s.signs, ...s.states].entries()) for (const id of x.from) if (!findings.has(id)) out.push(`sign ${i + 1} comes from "${id}", which the case does not record`);
  return out;
}

/** Whether something that pictures these findings can be seen in the session's phase now. */
export function pictured(c: CaseDefinition, state: Pick<SessionState, "phase">, from: readonly string[]): boolean {
  return from.some((id) => {
    const f = c.exam.find((x) => x.id === id);
    return !!f && (!f.phases?.length || f.phases.includes(state.phase));
  });
}
