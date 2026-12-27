/** Typical examinations laid over a case (docs/BEDSIDE.md): always recognisable, never mixed into what the case records. */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCase } from "./parse.js";
import { ExamPatternsSchema, PATTERN_PREFIX, type ExamPatterns } from "../schema/patterns.js";
import type { CaseDefinition } from "../schema/case.js";
import { isTypical, patternIssues, sceneWithPatterns, withPatterns } from "./patterns.js";
import { draftBedside } from "./bedside.js";

const content = new URL("../../../content/", import.meta.url);
const json = (p: string): unknown => JSON.parse(readFileSync(new URL(p, content), "utf8"));
const caseOf = (id: string): CaseDefinition => {
  const r = parseCase(json(`cases/${id}/case.json`));
  if (!r.ok) throw new Error(id);
  return r.value;
};
const files = readdirSync(new URL("patterns/", content)).map((f) => f.replace(/\.json$/, ""));

describe.each(files)("typical examinations of %s", (id) => {
  const c = caseOf(id), p = ExamPatternsSchema.parse(json(`patterns/${id}.json`)), before = JSON.stringify(c), all = withPatterns(c, p);

  it("fit the case and are marked, one by one", () => {
    expect(patternIssues(c, p)).toEqual([]);
    expect(all.exam.length).toBe(c.exam.length + p.exam.length);
    expect(all.exam.filter(isTypical).map((f) => f.id)).toEqual(p.exam.map((f) => f.id));
    for (const f of all.exam) expect(isTypical(f), f.id).toBe(f.id.startsWith(PATTERN_PREFIX));
  });

  it("leave everything the case records as it was", () => {
    expect(JSON.stringify(c)).toBe(before);
    expect(all.exam.slice(0, c.exam.length)).toEqual(c.exam);
    expect({ ...all, exam: c.exam }).toEqual(c);
    expect(all.exam.filter((f) => isTypical(f) && f.required)).toEqual([]);
  });

  it("say what they are, in both languages, with a source for each abnormal one or the record it follows from", () => {
    expect(p.synthetic && !p.clinicianReviewed).toBe(true);
    for (const f of p.exam) {
      for (const x of [f.maneuver, f.finding]) expect(Object.keys(x as object).sort()).toEqual(["en", "zh-CN"]);
      if (f.abnormal) expect(f.sources.length + f.fits.length, f.id).toBeGreaterThan(0);
    }
    expect(p.exam.some((f) => !f.abnormal), "normal findings too").toBe(true);
    expect(p.sources.some((s) => s.kind === "clinical")).toBe(true);
  });
});

it("a pattern that does not fit is refused", () => {
  const id = files[0]!, c = caseOf(id), p = ExamPatternsSchema.parse(json(`patterns/${id}.json`));
  const says = (change: (x: ExamPatterns) => void): string => {
    const x = structuredClone(p);
    change(x);
    return patternIssues(c, x).join("; ");
  };
  expect(says((x) => (x.caseVersion = "0.0.1"))).toMatch(/version/);
  expect(says((x) => (x.exam[0]!.phases = ["nowhere"]))).toMatch(/does not have/);
  expect(says((x) => (x.exam[0]!.fits = ["nothing-like-this"]))).toMatch(/does not have/);
  expect(says((x) => Object.assign(x.exam[0]!, { abnormal: true, sources: [], fits: [] }))).toMatch(/names neither/);
  expect(says((x) => x.exam.push(x.exam[0]!))).toMatch(/twice/);
  expect(patternIssues(withPatterns(c, p), p).join()).toMatch(/itself holds/);
  expect(ExamPatternsSchema.safeParse({ ...p, clinicianReviewed: true }).success).toBe(false);
  expect(ExamPatternsSchema.safeParse({ ...p, exam: [{ ...p.exam[0]!, id: "heart" }] }).success).toBe(false);
});

it("a case without patterns is played as published", () => {
  const c = caseOf(files[0]!), scene = draftBedside(c);
  expect(withPatterns(c, null)).toBe(c);
  expect(sceneWithPatterns(scene, null)).toBe(scene);
});

it("no published case holds a typical finding", () => {
  for (const d of readdirSync(new URL("cases/", content))) expect(readFileSync(new URL(`cases/${d}/case.json`, content), "utf8"), d).not.toMatch(/"id":\s*"typical-|"pattern":\s*\{\s*"sources"/);
});
