/**
 * Every case's bedside, worked by hand without a picture: its scene fits it, each examination can be completed by
 * reaching its places and is then taken by the engine, each treatment has a way to be given, and nobody under
 * eighteen is uncovered at the trunk.
 */
import { readdirSync, readFileSync } from "node:fs";
import { bedsideIssues, BedsideSceneSchema, BODY_PLACES, createSession, parseCase, reduce, type BedsideScene, type CaseDefinition, type ClinicalAction, type SessionState } from "@clinicalcraft/core";
import { describe, expect, it } from "vitest";
import { EXAM_HANDS, examsNow, exposeFor, frameFor, handFor, isMinor, personOf, Reached, settingOf, shownNow, treatHand, TRAY_ORDER } from "./encounter.js";
import { PLACES } from "./zones.js";

const content = new URL("../../../content/", import.meta.url);
const ids = readdirSync(new URL("cases/", content), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const json = (path: string): unknown => JSON.parse(readFileSync(new URL(path, content), "utf8"));

function load(id: string): { c: CaseDefinition; scene: BedsideScene } {
  const parsed = parseCase(json(`cases/${id}/case.json`));
  if (!parsed.ok) throw new Error(id);
  return { c: parsed.value, scene: BedsideSceneSchema.parse(json(`bedside/${id}.json`)) };
}

it("every place of the body a scene may name is on the body", () => {
  expect(BODY_PLACES.filter((p) => !PLACES[p])).toEqual([]);
  expect(Object.keys(PLACES).filter((p) => !(BODY_PLACES as readonly string[]).includes(p))).toEqual([]);
});

it("every case has a bedside, and no bedside is without its case", () => {
  expect(readdirSync(new URL("bedside/", content)).map((f) => f.replace(/\.json$/, "")).sort()).toEqual([...ids].sort());
});

describe.each(ids)("%s", (id) => {
  const bed = load(id), { c, scene } = bed;

  it("has a scene that fits it", () => {
    expect(bedsideIssues(c, scene)).toEqual([]);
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
});
