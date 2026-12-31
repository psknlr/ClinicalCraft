/** A case with an operation laid over it (schema/operation.ts). Pure. */
import type { CaseDefinition } from "../schema/case.js";
import { OperationModelSchema, type OperationModel } from "../schema/operation.js";
import type { LocalizedText } from "../i18n.js";

/** Shown wherever the operation is shown. */
export const OPERATION_NOTE = {
  "zh-CN": "可操作手术（合成数据）：该手术本身来自病例记录，解剖位置、层次步数与风险结构为依据公开资料编写的教学模型，未经临床医生审核。",
  en: "Operation you can perform, synthetic: the operation itself is the one the record names, while where each structure lies, how many steps a plane takes and what is at risk are a teaching model written from published sources, and no clinician has reviewed them.",
} as const satisfies LocalizedText;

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
  return out;
}

/** The case with the operation laid over it, marked `operationPattern`. The case given is left as it is. */
export function withOperation(c: CaseDefinition, m: OperationModel | null): CaseDefinition {
  if (!m || c.procedure) return c;
  return {
    ...c,
    procedure: OperationModelSchema.shape.procedure.parse(m.procedure),
    operationPattern: { intervention: m.intervention, sources: m.sources.map(({ title, url }) => ({ title, ...(url ? { url } : {}) })) },
  };
}
