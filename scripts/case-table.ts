/**
 * The case table: every bundled case measured against the standard (docs/BEDSIDE.md), as a spreadsheet.
 *
 *   npx tsx --conditions=source scripts/case-table.ts [--out cases.csv] [--groups groups.json]
 *
 * Each case is measured as it is played: with its typical examinations and its body model, if it has them.
 */
import fs from "node:fs";
import path from "node:path";
import {
  BedsideSceneSchema,
  BodyModelSchema,
  createSession,
  ExamPatternsSchema,
  isTypical,
  OperationModelSchema,
  parseCase,
  reduce,
  sceneWithPatterns,
  standardOf,
  STANDARD_PARTS,
  t,
  withBody,
  withPatterns,
  type CaseDefinition,
  type ClinicalAction,
} from "../packages/core/src/index.js";
import { bodyLook, procedure } from "../packages/web/src/bedside/encounter.js";

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, x, i, all) => (x.startsWith("--") ? [...a, [x.slice(2), all[i + 1] ?? ""]] : a), []));
const content = path.resolve(import.meta.dirname, "../packages/content");
const read = (p: string): unknown => JSON.parse(fs.readFileSync(path.join(content, p), "utf8"));
const has = (p: string): boolean => fs.existsSync(path.join(content, p));
const en = (x: Parameters<typeof t>[0]): string => t(x, "en");

const groups: Record<string, string> = {};
if (args.groups) for (const g of (JSON.parse(fs.readFileSync(args.groups, "utf8")) as { groups: { name: { en: string }; cases: string[] }[] }).groups) for (const id of g.cases) groups[id] = g.name.en;

const rows: string[][] = [];
const head = [
  "Case",
  "Title",
  "Group",
  "Examinations done by hand",
  "Of these, typical ones added (synthetic, not in the published case)",
  "Typical treatments added (synthetic, not in the published case)",
  "Treatments done by hand (of all the case holds)",
  "Hand actions in all (examinations, treatments and their steps)",
  "Procedures done step by step",
  "The operation, if the case records one",
  "What shows on the patient",
  "Sounds",
  "The patient answers",
  "Vital signs",
  "What moves them",
  "Meets the standard",
  "What is missing",
  "Against the old count (hands only)",
];
/** Whether the operation a case records can be performed here, and if not, why it stays told. */
function operationNote(c: CaseDefinition, id: string): string {
  const ops = c.interventions.filter((v) => v.kind === "procedure" && !/cannula|access|catheter and|sample/i.test(v.id));
  if (!ops.length) return "";
  if (has(`operations/${id}.json`)) {
    const m = OperationModelSchema.parse(read(`operations/${id}.json`));
    const def = m.procedure;
    return `can be performed: ${en(def.name)} (${def.regions.length} planes, ${def.anatomy.filter((a) => a.role === "critical").length} to spare, ${m.path.length} steps done well)`;
  }
  const safe = ops.filter((v) => !v.contraindicatedWhen);
  if (!safe.length) return "told in words: every operation this case records is one it argues against";
  return `told in words: ${safe.map((v) => en(v.name)).join("; ")}`;
}

const totals = { met: 0, hands: 0, looks: 0, body: 0, typical: 0, steps: 0, exams: 0, old: 0 };

for (const id of fs.readdirSync(path.join(content, "cases")).sort()) {
  const parsed = parseCase(read(`cases/${id}/case.json`));
  if (!parsed.ok) continue;
  const pat = has(`patterns/${id}.json`) ? ExamPatternsSchema.parse(read(`patterns/${id}.json`)) : null;
  const body = has(`body/${id}.json`) ? BodyModelSchema.parse(read(`body/${id}.json`)) : null;
  const c: CaseDefinition = withBody(withPatterns(parsed.value, pat), body);
  const scene = sceneWithPatterns(BedsideSceneSchema.parse(read(`bedside/${id}.json`)), pat);

  let steps = 0, procedures = 0;
  for (const treat of Object.values(scene.treat)) {
    const s = procedure(treat);
    if (s) {
      steps += s.length;
      procedures++;
    }
  }
  // does the body ever make the patient look different?
  let s = createSession(c);
  const looks = new Set(Object.keys(bodyLook(c, s)));
  for (const step of c.solution) s = reduce(c, s, step as ClinicalAction).state;
  for (const k of Object.keys(bodyLook(c, s))) looks.add(k);

  const st = standardOf(c, scene, steps, looks.size > 0);
  // the count this work started from: hands only, steps not counted
  const visible = scene.signs.length + scene.states.length > 0;
  const old = st.numbers.examsByHand >= 10 && st.numbers.treatmentsByHand >= 10 && visible ? "meets" : st.numbers.examsByHand + st.numbers.treatmentsByHand >= 10 && (visible || st.numbers.sounds > 0) ? "close" : "falls short";
  const missing = [st.hands, st.looks, st.body].flatMap((count) => Object.entries(count.parts).filter(([, ok]) => !ok).map(([part]) => STANDARD_PARTS[part] ?? part));
  const drawn = new Set([...scene.signs.map((x) => x.kind), ...scene.states.map((x) => x.what), ...looks]);
  const sounds = new Set(Object.values(scene.exam).map((e) => e.sound).filter(Boolean));
  const answers = Object.values(scene.exam).filter((e) => e.response || e.ask).length;
  const moves = c.physiology ? [c.physiology.trends.length ? `${c.physiology.trends.length} that change with time` : "", c.interventions.filter((v) => v.effects.length).length ? `${c.interventions.filter((v) => v.effects.length).length} treatments that move them` : ""].filter(Boolean).join("; ") : "";

  totals.met += st.met ? 1 : 0;
  totals.old += old === "meets" ? 1 : 0;
  totals.hands += st.hands.met ? 1 : 0;
  totals.looks += st.looks.met ? 1 : 0;
  totals.body += st.body.met ? 1 : 0;
  totals.typical += st.numbers.typicalExams;
  totals.steps += steps;
  totals.exams += st.numbers.examsByHand;

  rows.push([
    id,
    en(parsed.value.title),
    groups[id] ?? "",
    `${st.numbers.examsByHand} of ${st.numbers.exams}`,
    String(c.exam.filter(isTypical).length),
    String(c.interventions.filter((v) => v.pattern).length),
    `${st.numbers.treatmentsByHand} of ${st.numbers.treatments}`,
    String(st.numbers.examsByHand + st.numbers.treatmentsByHand + steps),
    String(procedures),
    operationNote(parsed.value, id),
    [...drawn].join(", ") || "nothing: the illness shows nothing on the body",
    [...sounds].join(", "),
    String(answers),
    c.bodyPattern ? "typical body model (synthetic)" : c.physiology ? "the case's own" : "none",
    moves || (c.bodyPattern?.stable ? "nothing in the case changes them" : ""),
    st.met ? "yes" : [st.hands.met ? "" : "hands", st.looks.met ? "" : "what shows", st.body.met ? "" : "the body"].filter(Boolean).join(" and ") + " short",
    missing.join("; "),
    old,
  ]);
}

const csv = [head, ...rows].map((r) => r.map((x) => (/[",\n]/.test(x) ? `"${x.replaceAll('"', '""')}"` : x)).join(",")).join("\n");
const out = args.out ?? "cases.csv";
fs.writeFileSync(out, "\uFEFF" + csv);
console.log(`${rows.length} cases → ${out}`);
console.log(`meeting all three counts ${totals.met}; hands ${totals.hands}, what shows ${totals.looks}, the body ${totals.body}`);
console.log(`by the old count, meeting it: ${totals.old}`);
console.log(`examinations by hand ${totals.exams}, of them typical ${totals.typical}; steps of procedures ${totals.steps}`);
