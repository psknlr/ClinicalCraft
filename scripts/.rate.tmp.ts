import fs from "node:fs";
import { BedsideSceneSchema, BodyModelSchema, ExamPatternsSchema, parseCase, sceneWithPatterns, standardOf, withBody, withPatterns } from "/home/claude/clinicalcraft/packages/core/src/index.js";
import { procedure } from "/home/claude/clinicalcraft/packages/web/src/bedside/encounter.js";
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
  rows.push({ id, ...standardOf(c, scene, steps) });
}
console.log("cases", rows.length, "meeting all three", rows.filter((r) => r.met).length);
for (const k of ["hands", "looks", "body"] as const) console.log(` ${k}: ${rows.filter((r) => r[k].met).length} —`, Object.keys(rows[0][k].parts).map((p) => `${p} ${rows.filter((r) => r[k].parts[p]).length}`).join(", "));
for (const k of ["hands", "looks", "body"] as const) console.log(` short on ${k}:`, rows.filter((r) => !r[k].met).map((r) => r.id + (k === "hands" ? `(${r.numbers.examsByHand}e/${r.numbers.treatmentsByHand}+${r.numbers.steps})` : "")).join(" "));
