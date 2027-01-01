#!/usr/bin/env npx tsx
/**
 * Build the hospital page (src/hospital/page.ts, docs/HOSPITAL.md) into a folder of files fetched when needed:
 *
 *   npx tsx --conditions=source packages/web/scripts/hospital-page.ts --out /tmp/hospital [--cases id,id]
 *
 *   index.html  app.js  page.css
 *   data/hospitals.json  data/<hospital>.json  data/patients.json  data/human.json
 *   cases/<n>.json       the cases, a few dozen to a file: each with its scene, typical findings, body and operation, as
 *                        the bedside page packs them, compressed
 *   operations/<id>.html the operation worked by hand (scripts/operation-page.ts)
 *   models/<type>.glb    equipment whose look has layers, if the hospitals hold any (the rest is made in the page)
 *
 * Everything is read from packages/content. `local-assets/` is never read, and the build refuses a model whose
 * record does not clear it for publication.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { build } from "esbuild";
import { BodyModelSchema, createSession, ExamPatternsSchema, OperationModelSchema, parseCase, patientAgeText, reduce, vitalsAt, withBody, withPatterns, type CaseDefinition } from "@clinicalcraft/core";
import type { Entry } from "../src/hospital/rounds.js";
import { initLocale, tr } from "../src/i18n/index.js";
import { presentationOfSex } from "../src/world/figure/looks.js";
import { CONTENT, HOSPITALS, readHospitals } from "./hospital-data.js";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args: Record<string, string> = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i]!.replace(/^--/, "")] = process.argv[i + 1] ?? "";
const out = args.out;
if (!out) {
  console.error("usage: hospital-page.ts --out <folder> [--cases id,id]");
  process.exit(2);
}
const json = (file: string): unknown => JSON.parse(fs.readFileSync(path.join(CONTENT, file), "utf8"));
const has = (file: string): boolean => fs.existsSync(path.join(CONTENT, file));
for (const d of ["data", "cases", "operations", "models"]) fs.mkdirSync(path.join(out, d), { recursive: true });
const put = (file: string, data: unknown): number => {
  const text = typeof data === "string" ? data : JSON.stringify(data);
  fs.writeFileSync(path.join(out, file), text);
  return text.length;
};

/* ---------- the hospitals ---------- */
const { facilities, catalogs } = readHospitals();
const TABLE: Record<(typeof HOSPITALS)[number], string> = { "general-hospital": "or-table", "teaching-hospital": "theatre.table" };
put("data/hospitals.json", { list: facilities.map((f) => ({ id: f.id, name: f.name, table: TABLE[f.id as (typeof HOSPITALS)[number]] })) });
const placed = new Set(facilities.flatMap((f) => f.placements.map((p) => p.type)));
const models = new Set<string>();
for (const f of facilities) put(`data/${f.id}.json`, { facility: f, catalogs });
for (const e of catalogs.flatMap((c) => c.equipment)) {
  const m = e.model as { uri?: string; use?: string } | undefined;
  // the page makes its equipment from the catalog's parts (world/lifelike/equipment.ts); only a model with layers comes from its file
  if (!placed.has(e.id) || !m?.uri || !Object.values(e.behavior?.states ?? {}).some((s) => s.look?.layers)) continue;
  if (m.use !== "cleared") throw new Error(`${m.uri}: not cleared for publication`);
  models.add(m.uri);
}

/* ---------- the patients ---------- */
const wanted = args.cases ? new Set(args.cases.split(",")) : null;
const ids = fs.readdirSync(path.join(CONTENT, "cases")).filter((id) => has(`cases/${id}/case.json`) && has(`bedside/${id}.json`) && (!wanted || wanted.has(id))).sort();
const both = <T>(fn: (l: "en" | "zh-CN") => T): { en: T; "zh-CN": T } => {
  const at = (l: "en" | "zh-CN"): T => {
    initLocale(l);
    return fn(l);
  };
  return { en: at("en"), "zh-CN": at("zh-CN") };
};
const text = (x: unknown, l: "en" | "zh-CN"): string => (typeof x === "string" ? x : ((x as Record<string, string>)[l] ?? (x as Record<string, string>).en ?? ""));
const VISITOR = { shirt: "#8c6d9e", pants: "#3d3a4a", hairStyle: "short", stature: "adult", gown: false, accessory: "none" } as const;
const entries: Entry[] = [];
/** Patients to a file: one file each would be a hundred, and one for all is more than the first patient needs. */
const SHELF = 22;
const shelves: Record<string, string>[] = [];
let size = 0;
for (const id of ids) {
  const raw = json(`cases/${id}/case.json`) as Record<string, unknown>;
  const patterns = has(`patterns/${id}.json`) ? json(`patterns/${id}.json`) : undefined, body = has(`body/${id}.json`) ? json(`body/${id}.json`) : undefined;
  const operation = has(`operations/${id}.json`) ? (json(`operations/${id}.json`) as { procedure: { name: Entry["name"] } }) : undefined;
  if (operation) OperationModelSchema.parse(operation);
  const parsed = parseCase(raw);
  if (!parsed.ok) throw new Error(`${id}: ${parsed.issues.map((i) => i.message).join("; ")}`);
  const c: CaseDefinition = withBody(withPatterns(parsed.value, patterns ? ExamPatternsSchema.parse(patterns) : null), body ? BodyModelSchema.parse(body) : null);
  const p = c.patient, buddy = p.persona.companion;
  const shelf = Math.floor(entries.length / SHELF);
  entries.push({
    id,
    file: `cases/${shelf}.json`,
    setting: c.setting,
    name: both((l) => text(p.displayName, l)),
    about: both((l) => (l === "en" ? `${patientAgeText(p, l)} ${tr(`sex.${p.sex}` as "sex.male")}` : `${patientAgeText(p, l)}${tr(`sex.${p.sex}` as "sex.male")}`)),
    complaint: both((l) => text(p.chiefComplaint, l)),
    tag: both((l) => tr("patient.tag", { age: patientAgeText(p, l), sex: tr(`sex.${p.sex}` as "sex.male") })),
    appearance: { ...p.appearance, presentation: p.appearance.presentation ?? presentationOfSex(p.sex) },
    ...(p.posture ? { posture: p.posture } : {}),
    ...(buddy
      ? { companion: { appearance: { ...VISITOR, ...(buddy.appearance ?? {}), presentation: buddy.appearance?.presentation ?? "neutral" }, label: both((l) => tr("companion.tag", { role: tr(`companionRole.${buddy.role}` as "companionRole.parent"), name: text(buddy.name, l) })) } }
      : {}),
    vitals: vitalsAt(c, reduce(c, createSession(c), { type: "start" }).state),
    ...(operation ? { operation: operation.procedure.name } : {}),
    minutes: c.estimatedMinutes,
  } as Entry);
  // the recorded answer path stays out of the page
  (shelves[shelf] ??= {})[id] = zlib.gzipSync(JSON.stringify({ c: { ...raw, solution: [] }, scene: json(`bedside/${id}.json`), ...(patterns ? { patterns } : {}), ...(body ? { body } : {}), ...(operation ? { operation } : {}) }), { level: 9 }).toString("base64");
}
shelves.forEach((s, i) => (size += put(`cases/${i}.json`, s)));
put("data/patients.json", entries);
put("data/human.json", { human: fs.readFileSync(path.join(web, "src/bedside/human.bin")).toString("base64") });

/* ---------- the equipment ---------- */
const records = path.join(CONTENT, "assets");
let weight = 0;
for (const uri of [...models].sort()) {
  const from = path.join(records, uri);
  if (!fs.existsSync(from)) throw new Error(`${uri}: not in packages/content/assets`);
  fs.copyFileSync(from, path.join(out, uri));
  weight += fs.statSync(from).size;
}

/* ---------- the operations ---------- */
const run = promisify(execFile);
const withOperations = entries.filter((e) => e.operation);
await Promise.all(
  withOperations.map(async (e) => {
    const file = path.join(out, `operations/${e.id}.html`);
    await run(process.execPath, [...process.execArgv, path.resolve(web, "../../scripts/operation-page.ts"), "--case", e.id, "--out", file], { cwd: path.resolve(web, "../..") });
    // the page that holds it loads nothing from elsewhere
    const title = e.operation!.en.replace(/[<&]/g, "");
    put(`operations/${e.id}.html`, fs.readFileSync(file, "utf8").replace(/<link[^>]*fonts\.googleapis[^>]*>/g, "").replace(/<title>.*?<\/title>/, `<title>${title}</title>`).replace(/<meta name="claude:search"[^>]*>/, ""));
  }),
);

/* ---------- the program ---------- */
const js = await build({ entryPoints: [path.join(web, "src/hospital/page.ts")], bundle: true, outfile: path.join(out, "app.js"), format: "esm", target: "es2022", minify: true, conditions: ["source"], logLevel: "error", legalComments: "none", metafile: true });
const css = ["src/styles/bedside.css", "src/bedside/page.css", "src/hospital/page.css"].map((f) => fs.readFileSync(path.join(web, f), "utf8")).join("\n");
put("page.css", css);
put(
  "index.html",
  `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>ClinicalCraft hospital</title>
<meta name="claude:search" content="A hospital you walk through in 3D to ${entries.length} teaching patients. Go up to a bed, then talk to the patient, examine and treat them by hand, and for ${withOperations.length} of them do the operation yourself. For one or two players, with keyboard, touch or game controllers, in English and Chinese. Also called a medical simulator or virtual hospital game.">
<meta name="description" content="Walk a hospital, and examine, treat and operate on teaching patients.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="page.css">
</head>
<body>
<div id="hospital"><p class="ho-fail">Getting the hospital ready…</p></div>
<!-- Body: MakeHuman base mesh and targets, CC0 1.0. three.js and the equipment models: MIT. Case texts: see each case's source. -->
<script type="module" src="app.js"></script>
</body>
</html>
`,
);
const mb = (n: number): string => `${(n / 1e6).toFixed(1)} MB`;
const count = (dir: string): number => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(path.join(dir, e.name)) : 1), 0);
console.log(`${out}: ${count(out)} files. Program ${mb(Object.values(js.metafile.outputs)[0]!.bytes)}, ${entries.length} patients ${mb(size)}, ${models.size} models ${mb(weight)}, ${withOperations.length} operations.`);
