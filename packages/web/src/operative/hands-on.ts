/**
 * The hands-on operative field: a content pack may carry an operation for a case that the learner performs with the
 * pointer, on tissue that is cut, clipped, drilled and sutured, instead of choosing the step from a list
 * (docs/HANDS_ON.md). Only a build that was told where the pack is carries one; every other build has none.
 *
 * The field reports a step by the case's own intervention id, and an examination made on the body by the case's own
 * finding id, and a question put to the patient by the case's own history id, and this module turns each into the
 * learner's usual action. Nothing a field reports changes the session by itself: `app.act` still decides, as for any
 * other control.
 */
import type { ClinicalAction } from "@clinicalcraft/core";

/** A mounted field, which the panel disposes of when it closes. */
export interface HandsOnField {
  dispose(): void;
  resize(): void;
  pause(on: boolean): void;
}

/** What a pack's field offers. */
export interface HandsOnModule {
  /** The pack's own number for a case, or null when that case has no operation to perform. */
  operationOf(caseId: string): number | null;
  /** Put the operation into an element and begin. `onStep` fires once per recorded step, with its intervention id;
   * `onFound` once per examination made by hand (a tongue looked at, a pulse felt), with its finding id; `onAsked`
   * each time one of the case's own questions is put to the patient there, with its history id. */
  mount(
    root: HTMLElement,
    caseId: string,
    o: { onStep: (stepId: string) => void; onFound?: (findingId: string) => void; onAsked?: (historyId: string) => void; onEnd?: () => void; lang?: "en" | "zh" },
  ): Promise<HandsOnField>;
}

/** The action a finished step becomes: the same one the Treat tab sends. */
export function stepAction(stepId: string): ClinicalAction {
  return { type: "intervene", interventionId: stepId };
}

/** The action an examination made in the field becomes: the same one the Exam tab sends. */
export function foundAction(findingId: string): ClinicalAction {
  return { type: "examine", findingId };
}

/** The action a question put to the patient in the field becomes: the same one the conversation's own list sends. */
export function askAction(historyId: string): ClinicalAction {
  return { type: "ask", itemId: historyId, via: "button" };
}

/** Whether a case has a hands-on operation in this build. */
export function handsOnFor(field: HandsOnModule | null, caseId: string | null | undefined): boolean {
  return !!field && !!caseId && field.operationOf(caseId) !== null;
}

let loaded: Promise<HandsOnModule | null> | null = null;
let here: HandsOnModule | null = null;

/** The field this build carries, loaded once; null when it carries none. */
export function handsOn(): Promise<HandsOnModule | null> {
  loaded ??= import("virtual:clinicalcraft/hands-on")
    .then((m) => (here = m.field ?? null))
    .catch(() => null);
  return loaded;
}

/**
 * Whether to offer the window now, for the HUD, which cannot wait: the field this build carries (asked for on the
 * first call, so the first render of a session may be a frame early) and a case that has an operation in it.
 */
export function operativeOffered(caseId: string | null | undefined): boolean {
  void handsOn();
  return handsOnFor(here, caseId);
}
