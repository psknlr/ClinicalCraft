/**
 * The stand-alone operation: a case's procedure driven by the project's own engine (`operate`,
 * `observeField`), without the hospital round it. Every step — a gesture, a button, the demonstration — goes
 * through `send`; the engine decides, and what it records is what the review at the end reads. Pure: no DOM.
 */
import { observeField, operate, createProcedureState, resolveProcedure, viewCriteria, t, type FieldView, type LocalizedText, type ProcedureDefinition, type ProcedureOp, type ProcedureSignal, type ProcedureState } from "@clinicalcraft/core";

export interface ShowcaseCase {
  id: string;
  title: LocalizedText;
  patient: { age: number; name: LocalizedText; complaint: LocalizedText };
  citation: string;
  disclaimer: LocalizedText;
  procedure: ProcedureDefinition;
  /** The case's reference path: its `operate` steps in order. */
  reference: ProcedureOp[];
  /** Where the operation came from, when it was laid over the case: the intervention and what it was built from. */
  operationPattern?: { intervention: string; sources: { title: string; url?: string }[]; reviewNote?: LocalizedText };
}

export type Outcome = { ok: true; signals: ProcedureSignal[] } | { ok: false; message: string };

/** Steps of the reference path that open the field (ports, gas, scope, instruments): done before the page begins. */
export function opening(reference: readonly ProcedureOp[]): ProcedureOp[] {
  const n = reference.findIndex((o) => !["plan-ports", "insufflate", "insert"].includes(o.op));
  return reference.slice(0, n < 0 ? reference.length : n);
}

export class Operation {
  def: ProcedureDefinition;
  state: ProcedureState = createProcedureState();
  minutes = 0;
  readonly log: ProcedureOp[] = [];
  signals: ProcedureSignal[] = [];

  constructor(
    readonly c: ShowcaseCase,
    readonly variant: string | null = null,
  ) {
    this.def = resolveProcedure(c.procedure, variant);
    for (const op of opening(c.reference)) this.send(op);
  }

  send(op: ProcedureOp): Outcome {
    const r = operate(this.def, this.state, op, this.minutes);
    if (r.rejected) return { ok: false, message: r.rejected.message };
    this.state = r.state;
    this.minutes += r.minutes;
    this.signals = r.signals;
    this.log.push(op);
    return { ok: true, signals: r.signals };
  }

  field(): FieldView {
    return observeField(this.def, this.state);
  }

  get over(): boolean {
    return this.state.closed || this.state.bailouts.includes("convert-open") || this.state.bailouts.includes("abandon-refer");
  }
}

/** The stages of the operation, read from what the operator can see — never from the hidden anatomy. */
export type Stage = "expose" | "triangle" | "plate" | "free" | "name" | "pause" | "clip" | "divide" | "bed" | "bag" | "out" | "close" | "over" | "bleeding" | "spill" | "hold" | "work";

export const STAGES: readonly Stage[] = ["expose", "triangle", "plate", "free", "name", "pause", "clip", "divide", "bed", "bag", "out", "close"];

/** The stages of an open operation: hold the tissue, work each plane in turn, pause, take the specimen, close. */
export const OPEN_STAGES: readonly Stage[] = ["hold", "work", "pause", "bag", "out", "close"];

/** The plane the hands are working now: the first that is not finished. */
export function planeNow(def: ProcedureDefinition, v: FieldView): FieldView["regions"][number] | undefined {
  return v.regions.find((r) => r.dissection !== "cleared");
}

/**
 * An open operation has no scope, no ducts to name and often nothing to clip: the learner opens each plane in
 * turn, holding the tissue up as they go, pauses before the step that cannot be undone, and closes.
 */
function openStage(def: ProcedureDefinition, v: FieldView): Stage {
  if (v.closed || v.bailouts.includes("convert-open") || v.bailouts.includes("abandon-refer")) return "over";
  if (v.findings.includes("field-obscured") || v.findings.includes("bleeding") || v.findings.includes("major-bleeding")) return "bleeding";
  if (v.specimen === "extracted") return "close";
  if (v.specimen === "bagged") return "out";
  if (v.specimen === "detached") return "bag";
  const plane = planeNow(def, v);
  if (plane) return plane.exposure === "none" ? "hold" : "work";
  if (def.views.length && !v.pauses) return "pause";
  return "close";
}

export function stageOf(def: ProcedureDefinition, v: FieldView): Stage {
  if (def.approach === "open") return openStage(def, v);
  if (v.closed || v.bailouts.includes("convert-open")) return "over";
  if (v.findings.includes("field-obscured") || v.findings.includes("bleeding") || v.findings.includes("major-bleeding")) return "bleeding";
  if (v.findings.includes("bile")) return "spill";
  if (v.specimen === "extracted") return "close";
  if (v.specimen === "bagged") return "out";
  if (v.specimen === "detached") return "bag";
  if (v.bailouts.some((b) => b.startsWith("subtotal"))) return "close";
  const gate = def.views[0]?.criteria.flatMap((c) => ("cleared" in c.test ? [c.test.cleared] : [])) ?? [];
  const region = (id: string | undefined) => v.regions.find((r) => r.id === id);
  const [first, ...rest] = gate;
  const freed = v.tubes.filter((x) => x.isolated);
  const cut = freed.filter((x) => x.divided);
  if (cut.length >= 2) return "bed";
  if (region(first)?.dissection !== "cleared") return region(first)?.exposure === "good" ? "triangle" : "expose";
  if (rest.some((id) => region(id)?.dissection !== "cleared")) return "plate";
  if (freed.length < 2) return "free";
  if (freed.some((x) => !x.namedAs)) return "name";
  if (!v.pauses) return "pause";
  if (freed.filter((x) => x.clips >= 2).length < 2) return "clip";
  return "divide";
}

/** Which words the guide has for a stage: an open operation has no port and no gallbladder, and may end with its wound open. */
export function stageWords(def: ProcedureDefinition, stage: Stage): Stage | "leaveOpen" | "bagOpen" | "outOpen" | "closeOpen" | "pauseBefore" | "closeOwn" {
  if (stage === "pause" && def.words?.pause) return "pauseBefore";
  if (stage === "close" && def.wound === "left-open") return "leaveOpen";
  if (stage === "close" && def.words?.close) return "closeOwn";
  if (def.approach === "open" && stage === "bag") return "bagOpen";
  if (def.approach === "open" && stage === "out") return "outOpen";
  if (def.approach === "open" && stage === "close") return "closeOpen";
  return stage;
}

/** What the operation takes out, by its own name, as it stands inside a sentence. */
export function specimenName(def: ProcedureDefinition, locale: string): string {
  const st = def.anatomy.find((x) => x.id === def.specimen);
  return st ? t(st.name, locale).replace(/^The /, "the ") : "";
}

/** What fills {what} in a stage's words: the pause names what it comes before, the rest name the specimen. */
export function stageWhat(def: ProcedureDefinition, words: ReturnType<typeof stageWords>, locale: string): string {
  if (words === "pauseBefore") return def.words?.pause ? t(def.words.pause, locale) : "";
  if (words === "closeOwn") return def.words?.close ? t(def.words.close, locale) : "";
  return specimenName(def, locale);
}

export interface Review {
  /** The last safety pause: each criterion as claimed and as the field truly was; null: none recorded. */
  view: { name: LocalizedText; achieved: boolean; criteria: { name: LocalizedText; held: boolean }[] } | null;
  injuries: { kind: string; structure: string; recognised: boolean }[];
  unsafe: { code: string; structure: string; times: number }[];
  counters: { steps: number; exchanges: number; clashes: number };
  minutes: number;
  finished: boolean;
  anatomy: LocalizedText | null;
}

/** What really happened, for the review once the operation is over (the only place the hidden truth is read). */
export function review(o: Operation, locale: string): Review {
  const { def, state: s } = o;
  const name = (id: string | undefined): string => {
    const st = def.anatomy.find((x) => x.id === id);
    return st ? t(st.name, locale) : "";
  };
  const pause = s.pauses[s.pauses.length - 1];
  const view = pause && def.views.find((v) => v.id === pause.view);
  const unsafe = new Map<string, { code: string; structure: string; times: number }>();
  for (const u of s.unsafe) {
    const k = `${u.code}:${u.structure ?? ""}`;
    const have = unsafe.get(k);
    if (have) have.times++;
    else unsafe.set(k, { code: u.code, structure: name(u.structure), times: 1 });
  }
  const variant = o.c.procedure.variants?.find((v) => v.id === o.variant);
  return {
    view: pause && view ? { name: view.name, achieved: pause.achieved, criteria: view.criteria.map((c) => ({ name: c.name, held: !!pause.truth[c.id] })) } : null,
    injuries: s.injuries.map((i) => ({ kind: i.kind, structure: name(i.structure), recognised: i.recognised })),
    unsafe: [...unsafe.values()],
    counters: { steps: s.counters.steps, exchanges: s.counters.exchanges, clashes: s.counters.clashes },
    minutes: o.minutes,
    // an operation that takes nothing out is finished when every plane it opens is open and the wound is seen to
    finished: s.closed && (def.specimen || def.approach !== "open" ? s.specimen === "extracted" : !planeNow(def, o.field())),
    anatomy: variant ? variant.name : null,
  };
}

/** The safety view holds in the field now (tests and the demonstration's own check; never shown during play). */
export const viewNow = (o: Operation): Record<string, boolean> => viewCriteria(o.def, o.state, o.def.views[0].id);
