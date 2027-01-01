/** A typical body model laid over a case (docs/BEDSIDE.md): always recognisable, never a measurement of the reported patient. */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BodyModelSchema, BODY_PREFIX, type BodyModel } from "../schema/body.js";
import type { CaseDefinition } from "../schema/case.js";
import { ExamPatternsSchema } from "../schema/patterns.js";
import { VITAL_KEYS } from "../schema/common.js";
import { createSession, reduce } from "./reducer.js";
import { parseCase } from "./parse.js";
import { withPatterns } from "./patterns.js";
import { signalAt } from "./signal.js";
import { vitalsAt } from "./physiology.js";
import { bodyIssues, hasTypicalBody, withBody } from "./body.js";

const content = new URL("../../../content/", import.meta.url);
const json = (p: string): unknown => JSON.parse(readFileSync(new URL(p, content), "utf8"));
const patterned = (id: string): CaseDefinition => {
  const r = parseCase(json(`cases/${id}/case.json`));
  if (!r.ok) throw new Error(id);
  const has = readdirSync(new URL("patterns/", content)).includes(`${id}.json`);
  return has ? withPatterns(r.value, ExamPatternsSchema.parse(json(`patterns/${id}.json`))) : r.value;
};
const files = readdirSync(new URL("body/", content)).map((f) => f.replace(/\.json$/, ""));

describe.each(files)("the typical body of %s", (id) => {
  const c = patterned(id), m = BodyModelSchema.parse(json(`body/${id}.json`)), before = JSON.stringify(c), all = withBody(c, m);

  it("fits the case, and says of every number where it comes from", () => {
    expect(bodyIssues(c, m)).toEqual([]);
    expect(m.synthetic && !m.clinicianReviewed).toBe(true);
    for (const x of [m.pattern]) expect(Object.keys(x).sort()).toEqual(["en", "zh-CN"]);
    for (const v of ["hr", "sbp", "dbp", "rr", "spo2", "temp"] as const) expect(typeof m.baseline[v], v).toBe("number");
    expect(m.sources.some((s) => s.kind === "teaching-model")).toBe(true);
    for (const s of m.sources) expect(s.kind === "teaching-model" || !!s.url, s.id).toBe(true);
  });

  it("leaves the case as it was, and is marked on the case it is laid over", () => {
    expect(JSON.stringify(c)).toBe(before);
    expect(c.physiology).toBeUndefined();
    expect(hasTypicalBody(c)).toBe(false);
    expect(hasTypicalBody(all)).toBe(true);
    expect(all.bodyPattern?.sources.length).toBe(m.sources.length);
    expect({ ...all, clock: c.clock, investigations: c.investigations, studies: c.studies, physiology: undefined, interventions: c.interventions, bodyPattern: undefined }).toEqual({ ...c, physiology: undefined, bodyPattern: undefined });
  });

  it("keeps the reports coming as soon as they are asked for, as they did before the minutes ran", () => {
    const waiting = all.clock.mode === "simulated" && c.clock.mode === "static";
    for (const [i, inv] of all.investigations.entries()) expect({ ...inv, turnaroundMinutes: 0 }, inv.id).toEqual({ ...c.investigations[i]!, turnaroundMinutes: 0 });
    if (waiting) {
      expect(all.investigations.every((i) => i.turnaroundMinutes === 0)).toBe(true);
      expect(all.studies.every((p) => p.turnaroundMinutes === 0)).toBe(true);
    } else {
      expect(all.investigations.map((i) => i.turnaroundMinutes)).toEqual(c.investigations.map((i) => i.turnaroundMinutes));
    }
    // the case plays out as it was written: its own path still reaches the end
    let s = createSession(all);
    for (const step of all.solution) s = reduce(all, s, step as never).state;
    expect(s.finished, "the recorded path finishes").toBe(true);
  });

  it("holds the numbers the report states, and moves them only within life", () => {
    const recorded = Object.entries(m.from).filter(([, where]) => where === "recorded").map(([v]) => v);
    expect(m.fits.length > 0 || recorded.length === 0).toBe(true);
    let s = createSession(all);
    for (const step of all.solution) s = reduce(all, s, step as never).state;
    for (const t of [0, 10, 30, 60, 120]) {
      const v = signalAt(all, s, t).values;
      expect(v.hr, `hr at ${t}`).toBeGreaterThan(20);
      expect(v.hr, `hr at ${t}`).toBeLessThan(230);
      expect(v.sbp, `sbp at ${t}`).toBeGreaterThan(45);
      expect(v.spo2, `spo2 at ${t}`).toBeGreaterThan(55);
      expect(v.rr, `rr at ${t}`).toBeGreaterThan(4);
      expect(v.temp, `temp at ${t}`).toBeGreaterThan(32);
      expect(v.temp, `temp at ${t}`).toBeLessThan(43);
    }
  });

  it("answers the treatments the case itself records, towards the usual values", () => {
    for (const r of m.responses) {
      const v = all.interventions.find((x) => x.id === r.intervention)!;
      expect(v.effects, r.intervention).toEqual(r.effects);
      for (const e of r.effects) {
        expect(VITAL_KEYS, e.vital).toContain(e.vital);
        // How large a single act may be: a rescue drug and a dangerous one both move a patient a long way (adrenaline in
        // anaphylaxis, a nitrate in right-ventricular infarction), so the limit is what one act can really do, and the
        // check below is that where it leaves the patient is still a living body.
        expect(Math.abs(e.delta ?? 0), `${r.intervention} ${e.vital}`).toBeLessThanOrEqual(e.vital === "temp" ? 2 : e.vital === "rr" ? 25 : e.vital === "spo2" ? 30 : 60);
        const from = m.baseline[e.vital];
        if (typeof from === "number") {
          const to = e.target ?? from + (e.delta ?? 0);
          // where one act may leave the patient. The saturation may be asked to rise past 100: the engine holds it at 100.
          const within: Partial<Record<string, [number, number]>> = { hr: [20, 230], sbp: [30, 260], dbp: [15, 160], rr: [4, 80], spo2: [40, 110], temp: [32, 43] };
          const band = within[e.vital];
          if (band) {
            expect(to, `${r.intervention} ${e.vital} ends at`).toBeGreaterThanOrEqual(band[0]);
            expect(to, `${r.intervention} ${e.vital} ends at`).toBeLessThanOrEqual(band[1]);
          }
        }
      }
    }
    for (const x of [...m.trends, ...m.events]) expect(x.id.startsWith(BODY_PREFIX), x.id).toBe(true);
  });

  it("shows its numbers on a monitor the learner can read", () => {
    const v = vitalsAt(all, createSession(all));
    expect(v.baselineOnly).toBeUndefined();
    // either a number is on the screen from the start, or the learner earns it: the staff's own readings, or a monitor
    // the recorded path attaches
    let attached = false;
    if (v.vitals.hr === undefined && !v.spotChecks?.length) {
      let s = createSession(all);
      for (const step of all.solution) {
        s = reduce(all, s, step as never).state;
        if (vitalsAt(all, s).vitals.hr !== undefined) attached = true;
      }
    }
    expect(v.vitals.hr ?? (v.monitorAttached === false && v.spotChecks?.length) ?? attached, "nothing the learner can read").toBeTruthy();
  });
});

it("a model that does not fit is refused, and a case keeps what it has", () => {
  const id = files[0]!, c = patterned(id), m = BodyModelSchema.parse(json(`body/${id}.json`));
  const says = (change: (x: BodyModel) => void): string => {
    const x = structuredClone(m);
    change(x);
    return bodyIssues(c, x).join(" | ");
  };
  expect(says((x) => (x.case = "another-case"))).toContain("is for another-case");
  expect(says((x) => (x.caseVersion = "0.0.1"))).toContain("checked against version 0.0.1");
  expect(says((x) => (x.fits = ["no-such-finding"]))).toContain("no-such-finding");
  expect(says((x) => (x.trends = [{ ...(x.trends[0] ?? { vital: "hr", perMinute: 1, startMinute: 0 }), id: "drift" }]))).toContain('"drift" does not begin with');
  expect(says((x) => (x.responses = [{ intervention: "no-such-treatment", sources: ["model"], effects: [{ vital: "hr", delta: -1, onsetMinutes: 0, rampMinutes: 1 }] }]))).toContain("no-such-treatment");
  expect(bodyIssues({ ...c, physiology: { baseline: m.baseline, trends: [], events: [], noise: 0, revealedBy: {} } }, m).join(" ")).toContain("physiology of its own");
  expect(withBody(c, null)).toBe(c);
});
