/** What a finished step becomes, and when the window is offered at all. */
import { describe, expect, it } from "vitest";
import { ClinicalActionSchema } from "@clinicalcraft/core";
import { askAction, foundAction, handsOnFor, stepAction, type HandsOnModule } from "./hands-on.js";

const field = (has: string[]): HandsOnModule => ({
  operationOf: (id) => (has.includes(id) ? has.indexOf(id) + 1 : null),
  mount: () => Promise.reject(new Error("not in a test")),
});

describe("the hands-on operative field", () => {
  it("submits a finished step as the case's own intervention", () => {
    const action = stepAction("tibial-cut");
    expect(action).toEqual({ type: "intervene", interventionId: "tibial-cut" });
    // the engine takes it as it stands: the same action the Treat tab sends
    expect(ClinicalActionSchema.parse(action)).toEqual(action);
  });

  it("submits an examination made by hand as the case's own finding", () => {
    const action = foundAction("e-tongue");
    expect(action).toEqual({ type: "examine", findingId: "e-tongue" });
    expect(ClinicalActionSchema.parse(action)).toEqual(action);
  });

  it("submits a question put to the patient in the field as the case's own question", () => {
    const action = askAction("h-onset");
    expect(action).toEqual({ type: "ask", itemId: "h-onset", via: "button" });
    expect(ClinicalActionSchema.parse(action)).toEqual(action);
  });

  it("is offered only for a case this build has an operation for", () => {
    const f = field(["cmcr-1657430"]);
    expect(handsOnFor(f, "cmcr-1657430")).toBe(true);
    expect(handsOnFor(f, "cmcr-1654623")).toBe(false);
    expect(handsOnFor(f, null)).toBe(false);
  });

  it("is never offered by a build that carries no field", () => {
    expect(handsOnFor(null, "cmcr-1657430")).toBe(false);
  });
});
