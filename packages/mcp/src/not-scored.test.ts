/**
 * An encounter nothing scores (core `isScored`: 0 of 0; docs/GLOSSARY.md "not scored"): `get_debrief` says it is not
 * scored — in a place no rubric item names, or operating — never "Score 0%"; a scored encounter reads as always.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assess, createSession, reduce } from "@clinicalcraft/core";
import { placesCase } from "../../core/src/engine/__fixtures__/team-places.js";
import { assessmentText } from "./format.js";

const MINI = JSON.parse(readFileSync(new URL("../../core/src/engine/__fixtures__/mini-anaphylaxis.case.json", import.meta.url), "utf8")) as Record<string, unknown>;
const c = placesCase(MINI);

describe("get_debrief of an encounter nothing scores", () => {
  it("a place no rubric item names: not scored, in both languages", () => {
    const report = assess(c, reduce(c, createSession(c), { type: "start", seat: "first-assistant" }).state);
    expect(report.score).toEqual({ earned: 0, possible: 0, percent: 0 });
    const en = assessmentText(c, report, null, [], "en");
    expect(en.split("\n")).toContain("Not scored: nothing in this encounter scores your place; objectives 3/5; decisions right first time 0/2.");
    expect(en).not.toMatch(/Score 0%/);
    const zh = assessmentText(c, report, null, [], "zh-CN");
    expect(zh.split("\n")).toContain("未计分：本次接诊中没有计入你担任岗位的评分项；目标 3/5；决策首次答对 0/2。");
  });

  it("operating, with nothing scored: not scored; scored, the score as always", () => {
    const operating = assess(c, reduce(c, createSession(c), { type: "start" }).state);
    expect(assessmentText(c, operating, null, [], "en").split("\n")).toContain("Score 33% (2/6); objectives 0/5; decisions right first time 0/2.");
    const none = { ...operating, score: { earned: 0, possible: 0, percent: 0 } };
    expect(assessmentText(c, none, null, [], "en").split("\n")).toContain("Not scored: nothing in this encounter is scored; objectives 0/5; decisions right first time 0/2.");
    expect(assessmentText(c, none, null, [], "zh-CN").split("\n")).toContain("未计分：本次接诊中没有计分项；目标 0/5；决策首次答对 0/2。");
  });
});
