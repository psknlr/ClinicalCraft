#!/usr/bin/env node
/**
 * Build the stand-alone bedside page (src/bedside/page.ts) into one HTML file.
 *
 *   node packages/web/scripts/build-bedside-page.mjs --groups groups.json --out /tmp/bedside.html
 *
 * `groups.json`: { "title", "lead", "groups": [{ "name": {…}, "cases": ["id", …] }] }. Each case is embedded with its
 * bedside scene (packages/content/bedside/<id>.json) its typical examinations (packages/content/patterns) and its body model (packages/content/body) and the operation written for it (packages/content/operations), if any; a case without one is refused. Figures are not embedded.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), content = path.resolve(web, "../content");
const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, "")] = process.argv[i + 1];
if (!args.groups || !args.out) {
  console.error("usage: build-bedside-page.mjs --groups groups.json --out file.html");
  process.exit(2);
}
const plan = JSON.parse(fs.readFileSync(args.groups, "utf8"));
const cases = {};
for (const id of plan.groups.flatMap((g) => g.cases)) {
  const scene = path.join(content, "bedside", `${id}.json`);
  if (!fs.existsSync(scene)) throw new Error(`${id} has no bedside scene (${scene})`);
  const c = JSON.parse(fs.readFileSync(path.join(content, "cases", id, "case.json"), "utf8"));
  delete c.solution;
  const typical = path.join(content, "patterns", `${id}.json`), body = path.join(content, "body", `${id}.json`);
  const operation = path.join(content, "operations", `${id}.json`);
  cases[id] = {
    c: { ...c, solution: [] },
    scene: JSON.parse(fs.readFileSync(scene, "utf8")),
    ...(fs.existsSync(typical) ? { patterns: JSON.parse(fs.readFileSync(typical, "utf8")) } : {}),
    ...(fs.existsSync(body) ? { body: JSON.parse(fs.readFileSync(body, "utf8")) } : {}),
    ...(fs.existsSync(operation) ? { operation: JSON.parse(fs.readFileSync(operation, "utf8")) } : {}),
  };
}
const pack = zlib.gzipSync(JSON.stringify({ ...plan, cases }), { level: 9 }).toString("base64");
const human = fs.readFileSync(path.join(web, "src/bedside/human.bin")).toString("base64");
const js = await build({ entryPoints: [path.join(web, "src/bedside/page.ts")], bundle: true, write: false, format: "iife", target: "es2022", minify: true, conditions: ["source"], logLevel: "error", legalComments: "none" });
const css = ["src/styles/bedside.css", "src/bedside/page.css"].map((f) => fs.readFileSync(path.join(web, f), "utf8")).join("\n");
const safe = (s) => s.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
const title = plan.title.en ?? "Bedside";
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<meta name="claude:search" content="A medical teaching game: pick one of ${Object.keys(cases).length} virtual patients, talk to them, then examine and treat them by hand in a lifelike 3D ward, with a stethoscope, torch, reflex hammer and other instruments, and get a review at the end. In English and Chinese. A bedside simulator of ClinicalCraft cases.">
<meta name="description" content="Clinical teaching cases worked by hand at a lifelike 3D bedside.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&display=swap">
<style>
${css}</style>
</head>
<body>
<div id="bedside"><p class="wait">Getting the bedside ready…</p></div>
<!-- Body: MakeHuman base mesh and targets, CC0 1.0. three.js: MIT. Case texts: see each case's source. -->
<script>window.CC_BEDSIDE={pack:"${pack}",human:"${human}"};</script>
<script>${safe(js.outputFiles[0].text)}</script>
</body>
</html>
`;
fs.writeFileSync(args.out, html);
console.log(`${args.out}: ${(html.length / 1e6).toFixed(2)} MB (cases ${(pack.length / 1e6).toFixed(2)}, body ${(human.length / 1e6).toFixed(2)}, code ${(js.outputFiles[0].text.length / 1e6).toFixed(2)})`);
