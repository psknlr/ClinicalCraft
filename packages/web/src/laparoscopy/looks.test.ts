/**
 * Dead tissue has to look dead. The record for the second look calls the fascia black, and a learner who
 * sees healthy cream in the wound is being told the wrong thing about what to cut out.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { OperationModelSchema, createProcedureState, observeField, operate, parseCase, resolveProcedure, withOperation } from "@clinicalcraft/core";
import { lapScene } from "../ui/panels/surgery-scene.js";
import { looksDead, paintFor, specimenTissue } from "./looks.js";

const content = join(dirname(fileURLToPath(import.meta.url)), "../../../content");

describe("how a structure is painted", () => {
  it("paints dead tissue dark and dull, whatever it is and whatever is being done with it", () => {
    for (const tint of ["plate", "fascia", "muscle", "gland", "liver", "bowel", "tissue"] as const) {
      expect(looksDead(paintFor({ tint, dead: true })), tint).toBe(true);
      expect(looksDead(paintFor({ tint, dead: true }, true)), `${tint}, matte`).toBe(true);
    }
  });

  it("paints the thing being taken out like any other tissue: a dead specimen is dark and dull", () => {
    const dead = specimenTissue({ tint: "fascia", dead: true });
    expect(looksDead(dead), "a dead specimen drawn as a healthy gallbladder").toBe(true);
    expect(dead.kind, "dead fascia is a sheet, not a sac").toBe("plate");
    const gall = specimenTissue({ tint: "gallbladder" });
    expect(gall.kind).toBe("gallbladder");
    expect(gall.tint).toBeUndefined();
  });

  it("leaves living tissue its own colour", () => {
    expect(looksDead(paintFor({ tint: "fascia" }))).toBe(false);
    expect(paintFor({ tint: "fascia" }).tint).toBeDefined();
    expect(paintFor({ tint: "bowel" })).toEqual({});
  });
});

describe("the dead fascia of the second look", () => {
  it("is dead in the field at every step until it is out of the wound, and gone after that", () => {
    const parsed = parseCase(JSON.parse(readFileSync(join(content, "cases/cmcr-1067457/case.json"), "utf8")));
    if (!parsed.ok) throw new Error("the case does not parse");
    const m = OperationModelSchema.parse(JSON.parse(readFileSync(join(content, "operations/cmcr-1067457.json"), "utf8")));
    const def = resolveProcedure(withOperation(parsed.value, m).procedure!, null);
    let state = createProcedureState();
    let minutes = 0;
    let seen = 0;
    for (const [i, op] of m.path.entries()) {
      const done = operate(def, state, op, minutes);
      state = done.state;
      minutes += done.minutes;
      const drawn = lapScene(def, state, observeField(def, state)).organs.find((o) => o.id === "necrotic-fascia");
      if (state.specimen === "extracted") {
        expect(drawn, `step ${i + 1}: the dead fascia is out of the wound and should not be drawn in it`).toBeUndefined();
        continue;
      }
      if (!drawn) continue;
      seen++;
      expect(drawn.dead, `step ${i + 1}: the dead fascia is drawn as living tissue`).toBe(true);
      expect(looksDead(paintFor(drawn, true)), `step ${i + 1}: the dead fascia is not painted dead`).toBe(true);
    }
    expect(seen, "the dead fascia is never in the field").toBeGreaterThan(5);
  });
});
