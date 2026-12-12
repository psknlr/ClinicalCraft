/**
 * An encounter nothing scores (core `isScored`: 0 of 0 — a place no rubric item names; docs/GLOSSARY.md "not
 * scored"): the CLI says "Assessment: not scored" / "评估：未计分" — `/assess`, `exec`'s summary and `sessions show` of
 * a saved report —, never "0%"; a scored encounter reads as always.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, describe, expect, it } from "vitest";
import { assess, createSession, reduce, type AssessmentReport } from "@clinicalcraft/core";
import { placesCase } from "../../core/src/engine/__fixtures__/team-places.js";
import { createPalette } from "./ansi.js";
import type { CliIO } from "./context.js";
import { execSummary } from "./exec.js";
import { m } from "./i18n.js";
import { main } from "./main.js";
import { EventRenderer } from "./render.js";

const root = mkdtempSync(join(tmpdir(), "cc-cli-not-scored-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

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
    expect(en).toContain("Assessment: not scored");
    expect(en).toContain("Objectives 3/5 · decisions right first time 0/2");
    expect(en.join("\n")).not.toMatch(/0\s?%/);
    const zh = rendered("zh-CN", placed);
    expect(zh).toContain("评估：未计分");
    expect(zh).toContain("目标 3/5 · 决策首次即正确 0/2");
    expect(zh.join("\n")).not.toMatch(/0\s?%/);
    const operating = assess(c, reduce(c, createSession(c), { type: "start" }).state);
    expect(rendered("en", operating)).toContain("Score 33% (2/6) · objectives 0/5 · decisions right first time 0/2");
  });

  it("exec's summary: Assessment: not scored, with the safety outcome — in both languages; the operating surgeon's score as always", () => {
    const placed = assess(c, reduce(c, createSession(c), { type: "start", seat: "first-assistant" }).state);
    const summary = (locale: string, report: AssessmentReport) => execSummary({ locale, t: (key, params) => m(locale, key, params) }, { finished: true, progress: { done: 3, total: 5 }, assessment: { report, narrative: null, judged: [] } });
    expect(summary("en", placed)).toEqual(["Finished: yes · objectives 3/5", "Assessment: not scored · Safety: passed"]);
    expect(summary("zh-CN", placed)).toEqual(["已结束：是 · 目标 3/5", "评估：未计分 · 安全性：通过"]);
    for (const locale of ["en", "zh-CN"]) expect(summary(locale, placed).join("\n")).not.toMatch(/0\s?%/);
    const operating = assess(c, reduce(c, createSession(c), { type: "start" }).state);
    expect(summary("en", operating)).toEqual(["Finished: yes · objectives 3/5 · score 33% · Safety: passed"]);
  });

  it("sessions show of a saved report nothing scores: Assessment: not scored, in both languages", async () => {
    const placed = assess(c, reduce(c, createSession(c), { type: "start", seat: "first-assistant" }).state);
    const dir = mkdtempSync(join(root, "s-"));
    const home = join(dir, "home");
    mkdirSync(home, { recursive: true });
    const file = join(dir, "placed.jsonl");
    const items = [
      { type: "session_meta", ordinal: 0, ts: "2026-01-01T00:00:00.000Z", payload: { sessionId: "placed-1", caseId: c.id, caseVersion: "1", facilityId: null, locale: "en", provider: "offline", model: "", clinicalcraftVersion: "5" } },
      { type: "event", ordinal: 1, ts: "2026-01-01T00:00:01.000Z", payload: { id: "a", msg: { type: "assessment", report: placed, narrative: null, judged: [] } } },
    ];
    writeFileSync(file, items.map((i) => JSON.stringify(i)).join("\n") + "\n");
    const show = async (lang: string) => {
      const stdout = new PassThrough();
      const stderr = new PassThrough();
      let out = "";
      stdout.on("data", (d: Buffer) => (out += d.toString("utf8")));
      stderr.resume();
      const code = await main(["sessions", "show", file, "--lang", lang], { io: { stdout, stderr, stdin: new PassThrough() } as unknown as CliIO, env: { CLINICALCRAFT_HOME: home, HOME: home, NO_COLOR: "1" }, cwd: dir });
      expect(code).toBe(0);
      return out;
    };
    const en = await show("en");
    expect(en).toContain("Assessment: not scored · Safety: passed");
    expect(en).not.toMatch(/0\s?%/);
    const zh = await show("zh-CN");
    expect(zh).toContain("评估：未计分 · 安全性：通过");
    expect(zh).not.toMatch(/0\s?%/);
  });
});
