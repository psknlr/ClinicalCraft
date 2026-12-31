#!/usr/bin/env npx tsx
/**
 * Build the stand-alone operation page for a case whose operation is written as an overlay
 * (packages/content/operations/<id>.json, schema clinicalcraft/operation@1).
 *
 *   npx tsx scripts/operation-page.ts --case cmcr-1653409 --out /tmp/excision.html
 *
 * The overlay is merged into the case in memory, as the app merges it at play time, and the merged case is handed
 * to packages/web/scripts/build-surgery-showcase.mjs. Nothing is written back into the published case.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createSession, OperationModelSchema, operationIssues, parseCase, reduce, withOperation } from "@clinicalcraft/core";

const args: Record<string, string> = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i]!.replace(/^--/, "")] = process.argv[i + 1] ?? "";
const id = args.case, out = args.out;
if (!id || !out) {
  console.error("usage: operation-page.ts --case <case id> --out <file.html> [--model anatomy.glb]");
  process.exit(2);
}

const root = new URL("../packages/content/", import.meta.url);
const read = (p: string): unknown => JSON.parse(readFileSync(new URL(p, root), "utf8"));
const parsed = parseCase(read(`cases/${id}/case.json`));
if (!parsed.ok) throw new Error(`${id}: ${parsed.issues.map((i) => i.message).join("; ")}`);
const model = OperationModelSchema.parse(read(`operations/${id}.json`));
const refused = operationIssues(parsed.value, model);
if (refused.length) throw new Error(`${id}: ${refused.join("; ")}`);

const merged = withOperation(parsed.value, model);

/*
 * The page shows the operation done well and opens with the field already made: it reads both from the case's own
 * recorded path. So the operation's path is put into the recorded path where the operation happens, which is
 * where the learner would reach it. The published case is untouched; this lives in the temporary file below.
 */
function withPath(c: typeof merged): typeof merged {
  if (!model.path.length) return c;
  const phases = new Set(model.procedure.phases);
  let s = createSession(c), at = c.solution.length;
  for (const [i, step] of c.solution.entries()) {
    if (phases.has(s.phase)) {
      at = i;
      break;
    }
    s = reduce(c, s, step).state;
  }
  if (!phases.has(s.phase) && at === c.solution.length) throw new Error(`${id}: the recorded path never reaches ${[...phases].join(", ")}`);
  return { ...c, solution: [...c.solution.slice(0, at), ...model.path.map((op) => ({ type: "operate" as const, op })), ...c.solution.slice(at)] };
}
const forPage = withPath(merged);
const dir = mkdtempSync(path.join(tmpdir(), "cc-operation-"));
const file = path.join(dir, "case.json");
writeFileSync(file, JSON.stringify(forPage, null, 2));
execFileSync(
  process.execPath,
  [path.join(path.dirname(new URL(import.meta.url).pathname), "../packages/web/scripts/build-surgery-showcase.mjs"), "--case", file, ...(args.model ? ["--model", args.model] : []), "--out", out],
  { stdio: "inherit" },
);
