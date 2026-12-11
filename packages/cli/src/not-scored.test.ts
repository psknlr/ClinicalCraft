/**
 * An encounter nothing scores (core `isScored`: 0 of 0 — a place no rubric item names; docs/GLOSSARY.md "not
 * scored"): the CLI's assessment says "Not scored", never "Score 0%"; a scored encounter reads as always.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assess, createSession, reduce, type AssessmentReport } from "@clinicalcraft/core";
import { placesCase } from "../../core/src/engine/__fixtures__/team-places.js";
import { createPalette } from "./ansi.js";
import { EventRenderer } from "./render.js";

const MINI = JSON.parse(readFileSync(new URL("../../core/src/engine/__fixtures__/mini-anaphylaxis.case.json", import.meta.url), "utf8")) as Record<string, unknown>;
const c = placesCase(MINI);

function rendered(locale: "en" | "zh-CN", report: AssessmentReport): string[] {
  let out = "";
  const renderer = new EventRenderer({ out: { write: (s: string) => ((out += s), true) }, palette: createPalette(false), caseDef: c, locale: () => locale, interactive: false, verbose: false });
  renderer.renderAssessment(report, null, []);
  return out.split("\n");
}

describe("the CLI's assessment of an encounter nothing scores", () => {
  it("a place no rubric item names: Not scored, in both languages; the operating surgeon's score as always", () => {
    const placed = assess(c, reduce(c, createSession(c), { type: "start", seat: "first-assistant" }).state);
    expect(placed.score.possible).toBe(0);
    const en = rendered("en", placed);
    expect(en).toContain("Not scored · objectives 3/5 · decisions right first time 0/2");
    expect(en.join("\n")).not.toMatch(/Score 0%/);
    expect(rendered("zh-CN", placed)).toContain("未计分 · 目标 3/5 · 决策首次即正确 0/2");
    const operating = assess(c, reduce(c, createSession(c), { type: "start" }).state);
    expect(rendered("en", operating)).toContain("Score 33% (2/6) · objectives 0/5 · decisions right first time 0/2");
  });
});
