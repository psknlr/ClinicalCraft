/**
 * A demonstration's report of an encounter nothing scores (core `isScored`: 0 of 0 — a place no rubric item names;
 * docs/GLOSSARY.md "not scored"): its score line says "Not scored" / "未计分", never 0 %; a scored one reads as always.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assess, createSession, reduce } from "@clinicalcraft/core";
import { placesCase } from "../../core/src/engine/__fixtures__/team-places.js";
import { demoScoreLine } from "./demo.js";

const MINI = JSON.parse(readFileSync(new URL("../../core/src/engine/__fixtures__/mini-anaphylaxis.case.json", import.meta.url), "utf8")) as Record<string, unknown>;
const c = placesCase(MINI);

describe("bench demo: the score line of an encounter nothing scores", () => {
  it("a place no rubric item names: Not scored, in both languages, never 0 %; the operating surgeon's score as always", () => {
    const placed = assess(c, reduce(c, createSession(c), { type: "start", seat: "first-assistant" }).state);
    expect(placed.score.possible).toBe(0);
    expect(demoScoreLine(placed, "en")).toBe("Not scored (nothing in this encounter is scored)");
    expect(demoScoreLine(placed, "zh-CN")).toBe("未计分（本次接诊中没有计分项）");
    for (const locale of ["en", "zh-CN"]) expect(demoScoreLine(placed, locale)).not.toMatch(/0\s?%/);
    const operating = assess(c, reduce(c, createSession(c), { type: "start" }).state);
    expect(demoScoreLine(operating, "en")).toBe("Score 2/6 (33 %)");
    expect(demoScoreLine(operating, "zh-CN")).toBe("得分 2/6（33%）");
  });
});
