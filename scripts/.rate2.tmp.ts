import fs from "node:fs";
import { BedsideSceneSchema, BodyModelSchema, ExamPatternsSchema, parseCase, sceneWithPatterns, standardOf, withBody, withPatterns } from "/home/claude/clinicalcraft/packages/core/src/index.js";
import { procedure } from "/home/claude/clinicalcraft/packages/web/src/bedside/encounter.js";
const R = "/home/claude/clinicalcraft/packages/content/";
const read = (p: string): any => JSON.parse(fs.readFileSync(R + p, "utf8"));
const miss: Record<string, string[]> = {};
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
  for (const k of ["hands", "looks", "body"] as const) for (const [part, ok] of Object.entries(st[k].parts)) if (!ok) (miss[part] ??= []).push(id);
}
for (const [part, ids] of Object.entries(miss)) console.log(part, ids.length, ids.slice(0, 40).join(" "));
