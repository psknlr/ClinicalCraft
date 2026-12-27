/** Drafted bedside scenes: how an examination is done and a treatment given, read from the case's own words. */
import { describe, expect, it } from "vitest";
import type { ExamFinding, Intervention } from "../schema/index.js";
import { draftExam, draftTreatment } from "./bedside.js";

const both = (en: string) => ({ en, "zh-CN": en });
const finding = (system: ExamFinding["system"], maneuver: string, text: string): ExamFinding => ({ id: "x", system, maneuver: both(maneuver), finding: both(text) }) as ExamFinding;
const treatment = (kind: Intervention["kind"], name: string, dose = ""): Intervention => ({ id: "x", kind, name: both(name), ...(dose ? { dose: both(dose) } : {}) }) as Intervention;

describe("drafted examinations", () => {
  it("use the instrument and the places the manoeuvre names", () => {
    expect(draftExam(finding("respiratory", "Auscultate the lungs", "Crackles at the left base.")).tool).toBe("listen");
    expect(draftExam(finding("abdomen", "Palpate the liver", "Not enlarged."))).toMatchObject({ tool: "feel", places: ["upper-belly-right"] });
    expect(draftExam(finding("neurological", "Knee reflexes", "Absent."))).toMatchObject({ tool: "hammer", response: "jerk-none" });
  });
  it("hear only what the finding says is there, not what it denies", () => {
    expect(draftExam(finding("respiratory", "Auscultate the lungs", "Widespread wheeze.")).sound).toBe("wheeze");
    expect(draftExam(finding("respiratory", "Auscultate the lungs", "Clear, no wheeze or crackles.")).sound).toBe("breath");
  });
  it("never draw an intimate examination", () => {
    expect(draftExam(finding("rectal", "Digital rectal examination", "Normal."))).toEqual({ tool: "private", places: [] });
    expect(draftExam(finding("genitourinary", "Examine the genitalia", "Normal.")).tool).toBe("private");
  });
});

describe("drafted treatments", () => {
  it("are given the way their words say", () => {
    expect(draftTreatment(treatment("medication", "Adrenaline", "0.5 mg IM"))).toEqual({ act: "inject", places: ["thigh-right"] });
    expect(draftTreatment(treatment("medication", "Aspirin", "300 mg oral"))).toEqual({ act: "swallow", places: ["mouth"] });
    expect(draftTreatment(treatment("oxygen", "Nasal cannula", "2 L/min")).act).toBe("cannula-nose");
    expect(draftTreatment(treatment("consult", "Call the surgeon")).act).toBe("call");
  });
});
