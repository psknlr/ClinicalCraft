/**
 * Every case's bedside, worked by hand without a picture: its scene fits it, each examination can be completed by
 * reaching its places and is then taken by the engine, each treatment has a way to be given, and nobody under
 * eighteen is uncovered at the trunk.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { bedsideIssues, BedsideSceneSchema, BODY_PLACES, createSession, ExamPatternsSchema, parseCase, patternIssues, reduce, sceneWithPatterns, withPatterns, type BedsideScene, type CaseDefinition, type ClinicalAction, type ExamPatterns, type SessionState } from "@clinicalcraft/core";
import { describe, expect, it } from "vitest";
import { EXAM_HANDS, examsNow, exposeFor, frameFor, handFor, isMinor, personOf, procedure, ratesNow, Reached, settingOf, shownNow, treatHand, TRAY_ORDER } from "./encounter.js";
import { STEP } from "./text.js";
import { PLACES } from "./zones.js";

const content = new URL("../../../content/", import.meta.url);
const ids = readdirSync(new URL("cases/", content), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const json = (path: string): unknown => JSON.parse(readFileSync(new URL(path, content), "utf8"));

/** The case as published and its own scene; its typical examinations, if any; and both together, as they are played. */
function load(id: string): { own: { c: CaseDefinition; scene: BedsideScene }; typical: ExamPatterns | null; c: CaseDefinition; scene: BedsideScene } {
  const parsed = parseCase(json(`cases/${id}/case.json`));
  if (!parsed.ok) throw new Error(id);
  const own = { c: parsed.value, scene: BedsideSceneSchema.parse(json(`bedside/${id}.json`)) }, file = `patterns/${id}.json`;
  const typical = existsSync(new URL(file, content)) ? ExamPatternsSchema.parse(json(file)) : null;
  return { own, typical, c: withPatterns(own.c, typical), scene: sceneWithPatterns(own.scene, typical) };
}

it("every place of the body a scene may name is on the body", () => {
  expect(BODY_PLACES.filter((p) => !PLACES[p])).toEqual([]);
  expect(Object.keys(PLACES).filter((p) => !(BODY_PLACES as readonly string[]).includes(p))).toEqual([]);
});

it("the view turns to the part of the body that is worked on", () => {
  expect(["forearm-left", "forearm-right", "ear-left", "elbow-crease-right", "forehead", "groin-left", "sole-right", "knee-left", "apex", "chest-side-left"].map(frameFor)).toEqual(["arm-left", "arm-right", "face", "arm-right", "face", "belly", "feet", "legs", "chest", "chest"]);
});

it("every case has a bedside, and no bedside is without its case", () => {
  expect(readdirSync(new URL("bedside/", content)).map((f) => f.replace(/\.json$/, "")).sort()).toEqual([...ids].sort());
});

it("no typical examinations are without their case", () => {
  expect(readdirSync(new URL("patterns/", content)).map((f) => f.replace(/\.json$/, "")).filter((id) => !ids.includes(id))).toEqual([]);
});

describe.each(ids)("%s", (id) => {
  const bed = load(id), { c, scene } = bed;

  it("has a scene that fits it", () => {
    expect(bedsideIssues(bed.own.c, bed.own.scene)).toEqual([]);
    expect(bedsideIssues(c, scene)).toEqual([]);
    if (bed.typical) expect(patternIssues(bed.own.c, bed.typical)).toEqual([]);
    expect(scene.caseVersion).toBe(c.version);
    const p = personOf(c, scene);
    expect(p.gown).toBeDefined();
    for (const x of c.phases) expect(settingOf(c, x.id)).toBeTruthy();
  });

  it("can be examined by hand in every phase", () => {
    const found = new Set<string>();
    for (const phase of c.phases) {
      let s: SessionState = createSession(c);
      const act = (a: ClinicalAction): string | null => {
        const r = reduce(c, s, a);
        if (!r.rejected) s = r.state;
        return r.rejected?.message ?? null;
      };
      act({ type: "start" });
      if (s.phase !== phase.id) act({ type: "set-phase", phase: phase.id });
      if (s.phase !== phase.id) s = { ...s, phase: phase.id }; // reached by the case's own course only
      for (const tool of TRAY_ORDER) {
        const reached = new Reached();
        for (let turn = 0; turn < 60; turn++) {
          const list = examsNow(bed, s).get(tool)?.filter((x) => !x.done) ?? [];
          if (!list.length) break;
          const place = EXAM_HANDS[tool] ? reached.left(list)[0] : undefined;
          if (EXAM_HANDS[tool]) expect(handFor(tool, place), `${tool} at ${place}`).toBeTruthy();
          for (const x of place ? reached.mark(list, place) : list) {
            expect(act({ type: "examine", findingId: x.f.id }), x.f.id).toBeNull();
            found.add(x.f.id);
          }
        }
        expect(examsNow(bed, s).get(tool)?.filter((x) => !x.done) ?? [], `${phase.id}: ${tool}`).toEqual([]);
      }
      expect(shownNow(bed, s).raise).toBeGreaterThanOrEqual(0);
    }
    expect(c.exam.filter((f) => !found.has(f.id)).map((f) => f.id)).toEqual([]);
  });

  it("gives each treatment a hand and a place, or words", () => {
    for (const v of c.interventions) {
      const way = treatHand(scene.treat[v.id]!);
      if (way) for (const p of way.places) expect(PLACES[p], `${v.id} at ${p}`).toBeDefined();
    }
  });

  it("keeps the patient covered", () => {
    const places = [...Object.values(scene.exam), ...Object.values(scene.treat)].flatMap((x) => x.places);
    for (const p of places) {
      expect(frameFor(p)).toBeTruthy();
      if (isMinor(c)) expect(exposeFor([p], true)).not.toBe("belly");
    }
  });

  it("is heard at a believable rate for its age", () => {
    for (const phase of c.phases) {
      const r = ratesNow(bed, { ...createSession(c), phase: phase.id });
      expect(r.heart).toBeGreaterThanOrEqual(0);
      if (r.heart > 0) expect(r.heart).toBeGreaterThan(20);
      expect(r.heart).toBeLessThan(230);
      expect(r.breaths).toBeGreaterThanOrEqual(0);
      if (r.breaths > 0) expect(r.breaths).toBeGreaterThan(3);
      expect(r.breaths).toBeLessThan(90);
    }
  });
});

it("the heart is heard as fast as the finding says, and a baby's as a baby's", () => {
  const at = (id: string, phase: string): { heart: number; breaths: number } => {
    const bed = load(id);
    return ratesNow(bed, { ...createSession(bed.c), phase });
  };
  expect(at("cmcr-33716", "initial")).toEqual({ heart: 120, breaths: 20 });
  expect(at("cmcr-639083", "first-low")).toEqual({ heart: 138, breaths: 46 });
  expect(at("cmcr-639083", "outcome").heart).toBeGreaterThan(115);
  expect(at("cmcr-1068535", "followup")).toEqual({ heart: 76, breaths: 15 });
});

describe("a treatment done step by step", () => {
  const scenes = readdirSync(new URL("../../../content/bedside/", import.meta.url));
  it("names real places and keeps the act's own instrument last", () => {
    let many = 0;
    for (const file of scenes) {
      const scene = BedsideSceneSchema.parse(JSON.parse(readFileSync(new URL(`../../../content/bedside/${file}`, import.meta.url), "utf8")));
      for (const [id, t] of Object.entries(scene.treat)) {
        const steps = procedure(t);
        if (!steps) continue;
        many++;
        expect(steps.length, `${file} ${id}`).toBeGreaterThan(1);
        for (const s of steps) {
          expect(s.places.length, `${file} ${id} ${s.id}`).toBeGreaterThan(0);
          for (const p of s.places) expect(PLACES[p], `${file} ${id} ${p}`).toBeTruthy();
          expect(STEP[s.id], s.id).toBeTruthy();
        }
      }
    }
    expect(many).toBeGreaterThan(80);
  });

  it("is one step for what is given in one", () => {
    expect(procedure({ act: "swallow", places: ["mouth"] })).toBeNull();
    expect(procedure({ act: "inject", places: ["forearm-right"] })).toBeNull();
    expect(procedure({ act: "team", places: [] })).toBeNull();
    expect(procedure({ act: "drain", places: [] })).toBeNull();
    expect(procedure({ act: "needle", places: ["sternum"] })?.map((s) => s.id)).toEqual(["clean", "numb", "aspirate", "secure"]);
  });
});

describe("marks on the skin that outlast the stage they were found in", () => {
  it("keeps a bruise, fainter, once the case has moved on, and lets a rash go with the record", () => {
    const { c, scene } = load("cmcr-1067457");
    const bruises = scene.signs.filter((x) => x.kind === "bruise");
    expect(bruises.length, "the case has bruises to follow").toBeGreaterThan(0);
    const first = createSession(c), later = { ...first, phase: c.phases[c.phases.length - 1]!.id };
    const at = (s: SessionState, kind: string): { where: string; strength: number }[] =>
      shownNow({ c, scene }, s).signs.filter((x) => x.kind === kind).map((x) => ({ where: x.at.join(","), strength: x.strength }));
    const early = at(first, "bruise"), late = at(later, "bruise");
    for (const b of early) {
      const still = late.find((x) => x.where === b.where);
      expect(still, "the bruise is still there").toBeTruthy();
      expect(still!.strength, "fainter than it was").toBeLessThan(b.strength);
      expect(still!.strength, "still visible").toBeGreaterThan(0.1);
    }
  });

  it("keeps a scar as it is, and leaves what the record shows alone while it shows it", () => {
    for (const id of ["cmcr-33632", "cmcr-860885"]) {
      const { c, scene } = load(id);
      const first = createSession(c), last = { ...first, phase: c.phases[c.phases.length - 1]!.id };
      const now = shownNow({ c, scene }, first).signs, then = shownNow({ c, scene }, last).signs;
      for (const kind of ["scar", "necrosis"]) {
        const a = now.filter((x) => x.kind === kind), b = then.filter((x) => x.kind === kind);
        if (!a.length) continue;
        expect(b.length, `${id} keeps its ${kind}`).toBe(a.length);
        if (kind === "scar") expect(b.map((x) => x.strength)).toEqual(a.map((x) => x.strength));
      }
    }
  });
});

it("every typical treatment is something the learner can do with their hands", () => {
  const files = readdirSync(new URL("patterns/", content)).map((f) => f.replace(/\.json$/, ""));
  let n = 0;
  for (const id of files) {
    const p = ExamPatternsSchema.parse(json(`patterns/${id}.json`));
    const { c, scene } = load(id);
    for (const t of p.treat) {
      const hand = treatHand(t.hand);
      expect(hand, `${id} ${t.id}`).toBeTruthy();
      for (const place of hand!.places) expect(PLACES[place], `${id} ${t.id} ${place}`).toBeTruthy();
      const v = c.interventions.find((x) => x.id === t.id);
      expect(v?.pattern?.sources.length, `${id} ${t.id} says it is typical`).toBeGreaterThan(0);
      expect(scene.treat[t.id], `${id} ${t.id} is in the scene`).toBeTruthy();
      n++;
    }
  }
  expect(n, "there are typical treatments to check").toBeGreaterThan(100);
});
