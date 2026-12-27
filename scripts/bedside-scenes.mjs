#!/usr/bin/env node
/**
 * Bedside scenes (packages/content/bedside/<case>.json) from short authoring notes, over the engine's own draft.
 *
 *   node scripts/bedside-scenes.mjs notes.json [--dry]
 *
 * notes.json: { "<case id>": { "raise": 30, "pregnant": { "weeks": 34, "phases": [] }, "without": "lower-leg-left",
 *   "signs": [{ "kind", "place" | "at", "size", "strength", "raised", "along", "from" }],
 *   "states": [["pale", 0.7, ["finding-id"]]],
 *   "exam": { "finding-id": ["feel", ["calf-right"], { "response": "wince" }] },
 *   "treat": { "treatment-id": ["inject", ["thigh-right"]] },
 *   "inWords": { "finding-id": "why it is told and not drawn" } } }
 * What a note leaves out stays as drafted; `sound`/`response` null takes a drafted one away. Refuses what does not fit
 * the case (docs/BEDSIDE.md).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), content = path.join(root, "packages/content");
const [file, flag] = process.argv.slice(2);
if (!file) {
  console.error("usage: bedside-scenes.mjs notes.json [--dry]");
  process.exit(2);
}
const bundle = await build({ stdin: { contents: 'export { parseCase, draftBedside, bedsideIssues, BedsideSceneSchema } from "@clinicalcraft/core";', resolveDir: path.join(root, "packages/web") }, bundle: true, write: false, format: "esm", platform: "node", conditions: ["source"], logLevel: "error" });
const { parseCase, draftBedside, bedsideIssues, BedsideSceneSchema } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);

let bad = 0;
for (const [id, n] of Object.entries(JSON.parse(fs.readFileSync(file, "utf8")))) {
  const p = parseCase(JSON.parse(fs.readFileSync(path.join(content, "cases", id, "case.json"), "utf8")));
  if (!p.ok) throw new Error(`${id} does not parse`);
  const s = draftBedside(p.value), issues = [];
  if (n.raise !== undefined) s.raise = n.raise;
  if (n.pregnant !== undefined) s.pregnant = n.pregnant;
  if (n.without !== undefined) s.without = n.without;
  s.signs = n.signs ?? [];
  s.states = (n.states ?? []).map(([what, amount, from, through]) => ({ what, amount, from, ...(through ? { through } : {}) }));
  for (const [k, [tool, places = [], more = {}]] of Object.entries(n.exam ?? {})) {
    if (!s.exam[k]) issues.push(`no examination "${k}"`);
    const keep = s.exam[k]?.tool === tool ? { sound: s.exam[k].sound, response: s.exam[k].response } : {};
    s.exam[k] = Object.fromEntries(Object.entries({ tool, places, ...keep, ...more }).filter(([, v]) => v != null));
  }
  for (const [k, [act, places = []]] of Object.entries(n.treat ?? {})) {
    if (!s.treat[k]) issues.push(`no treatment "${k}"`);
    s.treat[k] = { act, places };
  }
  s.inWords = Object.entries(n.inWords ?? {}).map(([i, why]) => ({ id: i, why }));
  for (const w of s.inWords) if (!p.value.exam.some((f) => f.id === w.id)) issues.push(`inWords names "${w.id}", which is no examination`);
  const r = BedsideSceneSchema.safeParse(s);
  if (!r.success) issues.push(...r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  else issues.push(...bedsideIssues(p.value, r.data));
  if (issues.length) {
    bad++;
    console.log(`✗ ${id}\n  ${issues.join("\n  ")}`);
    continue;
  }
  console.log(`✓ ${id}: ${r.data.signs.length} signs, ${r.data.states.length} states, ${r.data.exam ? Object.keys(r.data.exam).length : 0} examinations, ${Object.keys(r.data.treat).length} treatments`);
  if (flag !== "--dry") fs.writeFileSync(path.join(content, "bedside", `${id}.json`), `${JSON.stringify(r.data, null, 2)}\n`);
}
process.exit(bad ? 1 : 0);
