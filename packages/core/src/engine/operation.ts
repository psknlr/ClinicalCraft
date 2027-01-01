/** A case with an operation laid over it (schema/operation.ts). Pure. */
import type { CaseDefinition } from "../schema/case.js";
import { OperationModelSchema, type OperationModel } from "../schema/operation.js";
import type { LocalizedText } from "../i18n.js";
import { createProcedureState, observeField, operate, resolveProcedure } from "./procedure/index.js";

/** Shown wherever the operation is shown. */
export const OPERATION_NOTE = {
  "zh-CN": "可操作手术（合成数据）：该手术本身来自病例记录，解剖位置、层次步数与风险结构为依据公开资料编写的教学模型。本项目所有者表示，已有临床医生审核过本手术。",
  en: "Operation you can perform, synthetic: the operation itself is the one the record names, while where each structure lies, how many steps a plane takes and what is at risk are a teaching model written from published sources. The project's owner reports that a clinician has reviewed this operation.",
} as const satisfies LocalizedText;

/**
 * Is the skin stitched now? Only an operation whose wound is closed at the end ends stitched: a fasciotomy and a
 * wound left open for another look are dressed and left open, however the operation was finished.
 */
export const woundStitched = (def: { wound?: "closed" | "left-open" }, state: { closed: boolean }): boolean => state.closed && def.wound !== "left-open";

export const hasBuiltOperation = (c: CaseDefinition): boolean => c.operationPattern !== undefined;

/** What does not fit between an operation model and its case (empty: it fits). */
export function operationIssues(c: CaseDefinition, m: OperationModel): string[] {
  const out: string[] = [];
  if (m.case !== c.id) out.push(`is for ${m.case}, not ${c.id}`);
  if (m.caseVersion !== c.version) out.push(`was checked against version ${m.caseVersion}, and the case is ${c.version}`);
  if (c.procedure) out.push("the case has an operation of its own: nothing may be laid over it");
  const iv = c.interventions.find((v) => v.id === m.intervention);
  if (!iv) out.push(`performs "${m.intervention}", which the case does not record`);
  else {
    if (iv.contraindicatedWhen) out.push(`"${m.intervention}" is what this case argues against: an operation it refuses is not one to perform`);
    if (iv.kind !== "procedure") out.push(`"${m.intervention}" is not a procedure in the case (it is ${iv.kind})`);
  }
  const facts = new Set([...c.history, ...c.exam, ...c.investigations, ...c.interventions].map((x) => x.id));
  for (const id of m.fits) if (!facts.has(id)) out.push(`is said to fit "${id}", which the case does not have`);
  const sources = new Set(m.sources.map((s) => s.id));
  if (sources.size !== m.sources.length) out.push("names a source twice");
  for (const ph of m.procedure.phases) if (!c.phases.some((p) => p.id === ph)) out.push(`the operation names the phase "${ph}", which the case does not have`);
  const known = new Set(m.procedure.instruments.map((i) => i.id));
  if (!known.size) out.push("the operation lists no instruments");
  if (m.procedure.approach === "open" && m.procedure.instruments.some((i) => i.id === "laparoscope")) out.push("an open operation has no laparoscope");
  out.push(...pathIssues(m));
  return out;
}

/**
 * What does not hold about the operation's own path: played from the start of the operation, nothing may be
 * refused, nothing hurt and nothing left open, because this is the path a learner is shown and measured against.
 */
export function pathIssues(m: OperationModel): string[] {
  if (!m.path.length) return [];
  const def = resolveProcedure(m.procedure, null);
  let state = createProcedureState(), minutes = 0;
  for (const [i, op] of m.path.entries()) {
    const r = operate(def, state, op, minutes);
    if (r.rejected) return [`step ${i + 1} of its own path (${op.op}) is refused: ${r.rejected.message}`];
    state = r.state;
    minutes += r.minutes;
  }
  const out: string[] = [];
  for (const p of state.pauses) {
    const said = Object.entries(p.claims).filter(([k, val]) => p.truth[k] !== val);
    if (said.length) out.push(`at its own safety pause it states what the field does not show: ${said.map(([k]) => k).join(", ")}`);
  }
  if (state.injuries.length) out.push(`its own path hurts something: ${state.injuries.map((x) => `${x.kind} (${x.structure})`).join(", ")}`);
  if (state.unsafe.length) out.push(`its own path does something unsafe: ${state.unsafe.map((x) => x.code).join(", ")}`);
  const v = observeField(def, state);
  if (def.specimen && v.specimen !== "extracted") out.push(`its own path leaves the ${def.specimen} ${v.specimen ?? "where it was"}`);
  if (!state.closed) out.push("its own path never closes");
  return out;
}

/** The case with the operation laid over it, marked `operationPattern`. The case given is left as it is. */
export function withOperation(c: CaseDefinition, m: OperationModel | null): CaseDefinition {
  if (!m || c.procedure) return c;
  return {
    ...c,
    procedure: OperationModelSchema.shape.procedure.parse(m.procedure),
    operationPattern: {
      intervention: m.intervention,
      sources: m.sources.map(({ title, url }) => ({ title, ...(url ? { url } : {}) })),
      ...(m.reviewNote ? { reviewNote: m.reviewNote } : {}),
    },
  };
}
