/**
 * The operation written for a bundled case (docs/PROCEDURE.md): a chunk of its own, laid over the case when it is
 * loaded, so the operation the record names can be performed. A file that does not fit its case is left out, and
 * the case is played as published.
 */
import { OperationModelSchema, operationIssues, type CaseDefinition, type OperationModel } from "@clinicalcraft/core";

const files = import.meta.glob("../../../content/operations/*.json", { import: "default" }) as Record<string, () => Promise<unknown>>;
const byCase = new Map(Object.entries(files).map(([file, load]) => [file.slice(file.lastIndexOf("/") + 1, -5), load]));

export async function loadOperation(c: CaseDefinition): Promise<OperationModel | null> {
  const load = byCase.get(c.id);
  if (!load) return null;
  try {
    const m = OperationModelSchema.parse(await load()), issues = operationIssues(c, m);
    if (!issues.length) return m;
    console.warn(`the operation written for ${c.id} does not fit it`, issues);
  } catch (err) {
    console.warn(`the operation written for ${c.id} could not be read`, err);
  }
  return null;
}
