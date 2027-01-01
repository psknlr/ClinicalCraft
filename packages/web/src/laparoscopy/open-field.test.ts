/**
 * An instrument in an open wound has to read as one thing. If the skin hides the middle of its shaft, the
 * learner sees a handle lying on the skin and a working end in the wound, and cannot tell what is being
 * held or where. These two rules are checked at every step of every operation, rather than by eye.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { OperationModelSchema, createProcedureState, observeField, operate, parseCase, resolveProcedure, withOperation } from "@clinicalcraft/core";
import { lapScene } from "../ui/panels/surgery-scene.js";
import { entryOver, inSight, onFloor, planOpenField, splitBySkin, underSkin } from "./open-field.js";

const content = join(dirname(fileURLToPath(import.meta.url)), "../../../content");
const OPERATIONS = ["cmcr-1653409", "cmcr-1322371", "cmcr-1067457", "cmcr-33736"] as const;

const load = (id: string) => {
  const parsed = parseCase(JSON.parse(readFileSync(join(content, "cases", id, "case.json"), "utf8")));
  if (!parsed.ok) throw new Error(`${id}: the case does not parse`);
  const model = OperationModelSchema.parse(JSON.parse(readFileSync(join(content, "operations", `${id}.json`), "utf8")));
  const merged = withOperation(parsed.value, model);
  return { def: resolveProcedure(merged.procedure!, null), path: model.path };
};

describe("no instrument is cut in two by the skin", () => {
  for (const id of OPERATIONS)
    it(`${id}: every instrument is whole and its working end in sight, at every step`, () => {
      const { def, path } = load(id);
      let state = createProcedureState();
      let minutes = 0;
      const split: string[] = [];
      const hidden: string[] = [];
      for (const [i, op] of path.entries()) {
        const done = operate(def, state, op as never, minutes);
        expect(done.rejected, `${id} step ${i + 1}`).toBeUndefined();
        state = done.state;
        minutes += done.minutes;
        const spec = lapScene(def, state, observeField(def, state));
        const field = planOpenField(spec);
        expect(field, `${id}: an open operation must lay out a field`).not.toBeNull();
        for (const s of spec.shafts) {
          const tip = onFloor(field!, new Vector3(...s.to));
          const station = new Vector3(...s.from);
          const where = `${id} step ${i + 1} ${s.instrument} at ${s.port}`;
          if (!inSight(field!, tip)) hidden.push(`${where} (${(underSkin(field!, tip) * 1000).toFixed(1)} mm under the skin)`);
          else if (splitBySkin(field!, tip, entryOver(field!, tip, station))) split.push(where);
        }
      }
      expect(hidden, "working ends the skin hides").toEqual([]);
      expect(split, "shafts the skin cuts in two").toEqual([]);
    });
});

describe("the way in", () => {
  it("leans away from the hand only as far as the wound allows", () => {
    const { def, path } = load("cmcr-33736");
    let state = createProcedureState();
    let minutes = 0;
    for (const op of path) {
      const done = operate(def, state, op as never, minutes);
      state = done.state;
      minutes += done.minutes;
    }
    const spec = lapScene(def, state, observeField(def, state));
    const field = planOpenField(spec)!;
    // a fasciotomy's wounds are long and narrow: an instrument still has to be able to lean off the vertical
    const w = field.wounds[0]!;
    const deep = w.at.clone().addScaledVector(field.out, -0.01);
    const entry = entryOver(field, deep, w.at.clone().addScaledVector(w.across, 0.1));
    const lean = entry.clone().sub(deep);
    lean.addScaledVector(field.out, -lean.dot(field.out));
    expect(lean.length()).toBeGreaterThan(0.004);
    expect(splitBySkin(field, deep, entry)).toBe(false);
  });
});
