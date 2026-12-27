/**
 * How near a case stands to the standard set by Case 126, on the three counts the standard is made of
 * (docs/BEDSIDE.md): what the learner does with their hands, what the case looks and sounds like, and whether the
 * body answers. Pure, and judged on the case as it is played — with its typical examinations and body model, if it
 * has them.
 *
 * This rule judges a case played at the bedside. It does not judge an operation: two of its three counts ask what
 * the patient looks like, sounds like and answers, and a patient under anaesthesia does none of that. Case 126 is
 * an operation and has no bedside scene, so it is not scored here. What it sets is the bar for the hands: its own
 * reference path, in engine/procedure/procedure.test.ts, takes about forty separate acts from the first port to
 * closing. The thresholds below are not read off that number — they are the floor set for a bedside case, where
 * ten examinations by hand is a full examination of a system or two and fifteen acts in all leaves room for the
 * treatments and their steps. A case well past the floor is not thereby as rich as the operation.
 */
import type { BedsideScene, TreatmentAct } from "../schema/bedside.js";
import type { CaseDefinition } from "../schema/case.js";
import { isTypical } from "./patterns.js";

/** Treatments whose act is a word, a signature or someone else's hands: not the learner's own. */
const SAID: ReadonlySet<TreatmentAct> = new Set(["call", "sign", "tell", "team", "private", "raise-bed", "lie-flat", "turn", "catheter", "ventilator"]);
/** Acts that are a procedure at the bedside, and so can be done step by step. */
const PROCEDURAL: ReadonlySet<TreatmentAct> = new Set(["cannula", "sample", "needle", "drain", "tube-nose", "airway", "shock", "compress-chest", "press", "dress"]);

export interface StandardCount {
  /** Each part of this count, and whether the case has it. */
  parts: Readonly<Record<string, boolean>>;
  met: boolean;
}
export interface Standard {
  /** What the learner does with their own hands. */
  hands: StandardCount;
  /** What there is to see, hear and feel. */
  looks: StandardCount;
  /** Whether the body answers, by itself and to treatment. */
  body: StandardCount;
  met: boolean;
  /** Counted along the way, for a table. */
  numbers: { examsByHand: number; exams: number; treatmentsByHand: number; treatments: number; steps: number; typicalExams: number; sounds: number; shows: number };
}

/**
 * `steps`: how many of the case's treatments are done in more than one step, and `livingLook`: whether the body
 * model makes the patient look different at some point (the view knows both; they are given to it, so that core
 * stays free of the view).
 */
export function standardOf(c: CaseDefinition, scene: BedsideScene, steps = 0, livingLook = false): Standard {
  const exams = Object.entries(scene.exam);
  const examsByHand = exams.filter(([, e]) => e.places.length).length;
  const byHand = Object.entries(scene.treat).filter(([, t]) => !SAID.has(t.act));
  const treatmentsByHand = byHand.length;
  const procedures = byHand.filter(([, t]) => PROCEDURAL.has(t.act)).length;
  const sounds = new Set(exams.map(([, e]) => e.sound).filter(Boolean)).size;
  const answers = exams.filter(([, e]) => e.response || e.ask).length;
  const shows = new Set([...scene.signs.map((s) => s.kind), ...scene.states.map((s) => s.what)]).size + (scene.pregnant ? 1 : 0);

  const hands = {
    examsByHand: examsByHand >= 10,
    handActions: examsByHand + treatmentsByHand + steps >= 15,
    stepByStep: steps > 0 || procedures === 0,
  };
  const looks = {
    shows: shows > 0 || livingLook,
    sounds: sounds > 0,
    answers: answers > 0,
  };
  const physiology = c.physiology;
  const moves = (physiology?.trends.length ?? 0) + (physiology?.events.length ?? 0) > 0;
  const answersTreatment = c.interventions.some((v) => v.effects.length > 0);
  // a case whose own author wrote its physiology is taken as they left it; a typical body model says itself when
  // the report gives one set of values and records nothing that would change them
  const theirs = !!physiology && !c.bodyPattern;
  const stable = c.bodyPattern?.stable === true;
  const body = {
    modelled: !!physiology,
    course: moves || answersTreatment || stable,
    answersTreatment: answersTreatment || stable || (theirs && moves),
  };
  const count = (parts: Record<string, boolean>): StandardCount => ({ parts, met: Object.values(parts).every(Boolean) });
  const out = { hands: count(hands), looks: count(looks), body: count(body) };
  return {
    ...out,
    met: out.hands.met && out.looks.met && out.body.met,
    numbers: { examsByHand, exams: exams.length, treatmentsByHand, treatments: Object.keys(scene.treat).length, steps, typicalExams: c.exam.filter(isTypical).length, sounds, shows },
  };
}

/** What each part means, for a table or a report. */
export const STANDARD_PARTS: Readonly<Record<string, string>> = {
  examsByHand: "at least 10 examinations done by hand on the patient",
  handActions: "at least 15 things done by hand in all, each step of a procedure counted",
  stepByStep: "a procedure done step by step, or no procedure to do",
  shows: "something of the illness shows on the patient, or shows as the body changes",
  sounds: "something to hear through the stethoscope",
  answers: "the patient answers what is done or asked",
  modelled: "the body has vital signs that run",
  course: "they change — with time or with treatment — or the report gives one set and nothing in the case changes them",
  answersTreatment: "they answer the treatments the case records, where the record has one that would move them",
};
