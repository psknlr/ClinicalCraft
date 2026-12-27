import fs from "node:fs";
import { BedsideSceneSchema, BodyModelSchema, ExamPatternsSchema, parseCase, sceneWithPatterns, standardOf, withBody, withPatterns } from "/home/claude/clinicalcraft/packages/core/src/index.js";
import { bodyLook } from "/home/claude/clinicalcraft/packages/web/src/bedside/encounter.js";
import { procedure } from "/home/claude/clinicalcraft/packages/web/src/bedside/encounter.js";
import { createSession, reduce } from "/home/claude/clinicalcraft/packages/core/src/index.js";
const R = "/home/claude/clinicalcraft/packages/content/";
const read = (p: string): any => JSON.parse(fs.readFileSync(R + p, "utf8"));
const rows: any[] = [];
for (const id of fs.readdirSync(R + "cases")) {
  const p = parseCase(read(`cases/${id}/case.json`));
  if (!p.ok) continue;
  const pat = fs.existsSync(`${R}patterns/${id}.json`) ? ExamPatternsSchema.parse(read(`patterns/${id}.json`)) : null;
  const bod = fs.existsSync(`${R}body/${id}.json`) ? BodyModelSchema.parse(read(`body/${id}.json`)) : null;
  const c = withBody(withPatterns(p.value, pat), bod);
  const scene = sceneWithPatterns(BedsideSceneSchema.parse(read(`bedside/${id}.json`)), pat);
  let steps = 0;
  for (const t of Object.values(scene.treat)) { const s = procedure(t as never); if (s) steps += s.length; }
  const st = standardOf(c, scene, steps);
  let s = createSession(c);
  const look0 = Object.keys(bodyLook(c, s)).length;
  for (const step of c.solution) s = reduce(c, s, step as never).state;
  const look1 = Object.keys(bodyLook(c, s)).length;
  rows.push({ id, ...st, look: look0 + look1 > 0, actions: st.numbers.examsByHand + st.numbers.treatmentsByHand + st.numbers.steps });
}
const n = (f: (r: any) => boolean) => rows.filter(f).length;
console.log("hand actions in all: min", Math.min(...rows.map((r) => r.actions)), "median", rows.map((r) => r.actions).sort((a, b) => a - b)[43], "max", Math.max(...rows.map((r) => r.actions)));
for (const k of [12, 15, 18, 20]) console.log(` at least ${k} hand actions: ${n((r) => r.actions >= k)}`);
console.log("shows nothing drawn:", n((r) => !r.looks.parts.shows), "of which the body model gives a look:", n((r) => !r.looks.parts.shows && r.look));
console.log("cases where the patient's look changes or shows:", n((r) => r.looks.parts.shows || r.look));
console.log("still short:", rows.filter((r) => !r.looks.parts.shows && !r.look).map((r) => r.id).join(" "));
