/**
 * CLI assessment renderer must report blocked out-of-order checklist attempts
 * (`safety.invalidAttempts`) separately from applied contraindicated interventions.
 */
import { describe, expect, it } from "vitest";
import { loadContent } from "@clinicalcraft/agent/node";
import { assess, parseCase, replay, type CaseDefinition } from "@clinicalcraft/core";
import { createPalette } from "./ansi.js";
import { EventRenderer } from "./render.js";

const content = await loadContent({ dirs: [] });
const L = (en: string, zh = en) => ({ en, "zh-CN": zh });

function checklistCase(): CaseDefinition {
  const raw = structuredClone(content.cases.get("septic-shock-cap")!.def) as unknown as Record<string, any>;
  raw.id = "test-cli-invalid-attempt";
  raw.interventions = [
    ...raw.interventions,
    {
      id: "pre-check",
      name: L("Safety Checklist", "安全核查"),
      kind: "consult",
      risk: "none",
      checklist: true,
      harm: L("Monitoring must come first.", "请先连接监护。"),
      maxDoses: 1,
      contraindicatedWhen: { not: { intervened: "monitor" } },
      indicatedWhen: { intervened: "monitor" },
    },
  ];
  const parsed = parseCase(raw);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues.slice(0, 3)));
  return parsed.value;
}

function render(caseDef: CaseDefinition, actions: Parameters<typeof replay>[1], locale: string): string {
  const report = assess(caseDef, replay(caseDef, actions).state);
  let out = "";
  const renderer = new EventRenderer({
    out: { write: (s: string) => ((out += s), true) },
    palette: createPalette(false),
    caseDef,
    locale: () => locale,
    interactive: false,
  });
  renderer.renderAssessment(report, null, []);
  return out;
}

describe("CLI EventRenderer separates blocked checklist attempts from contraindicated interventions", () => {
  const c = checklistCase();

  it.each([
    ["en", "Safety Checklist", "not performed", "contraindicated intervention given"],
    ["zh-CN", "安全核查", "未执行", "给予了禁忌的处置"],
  ])("live warnings distinguish a blocked attempt, valid retry and real harm (%s)", (locale, name, blocked, warning) => {
    let out = "";
    const renderer = new EventRenderer({
      out: { write: (s: string) => ((out += s), true) },
      palette: createPalette(false), caseDef: c, locale: () => locale, interactive: false,
    });
    const run = replay(c, [{ type: "start" }, ...["pre-check", "monitor", "pre-check", "fluid-restrict"].map(
      (interventionId) => ({ type: "intervene" as const, interventionId }),
    )]);
    expect(run.rejections).toEqual([]);
    const lines = run.events.filter((e) => e.type === "intervention.applied").map((event, i) => {
      out = "";
      renderer.handle({ id: String(i), seq: i + 1, msg: { type: "clinical_event", event } });
      return out.toLowerCase();
    });
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain(name.toLowerCase());
    expect(lines[0]).toContain(blocked);
    expect(lines[0]).toContain(locale === "en" ? "monitoring must come first" : "请先连接监护");
    expect(lines[0]).not.toContain(warning);
    expect(lines[0]).not.toContain("☠");
    expect(lines[2]).toBe("");
    expect(lines[3]).toContain(warning);
    expect(lines[3]).toContain("☠");
  });

  it("out-of-order checklist attempt only: prints invalid-attempt line, never contraindicated given", () => {
    const en = render(c, [{ type: "start" }, { type: "intervene", interventionId: "pre-check" }], "en");
    expect(en).toContain("Out-of-order checklist attempts (not applied): 1.");
    expect(en).not.toContain("Contraindicated interventions given");

    const zh = render(c, [{ type: "start" }, { type: "intervene", interventionId: "pre-check" }], "zh-CN");
    expect(zh).toContain("顺序不符的核查尝试（未执行）：1 项。");
    expect(zh).not.toContain("给予了禁忌处置");
  });

  it("mixed path prints both counts distinctly", () => {
    const en = render(
      c,
      [
        { type: "start" },
        { type: "intervene", interventionId: "pre-check" },
        { type: "intervene", interventionId: "fluid-restrict" },
      ],
      "en",
    );
    expect(en).toContain("Contraindicated interventions given: 1.");
    expect(en).toContain("Out-of-order checklist attempts (not applied): 1.");
  });
});
