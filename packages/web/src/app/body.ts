/**
 * The typical body model of a bundled case (docs/BEDSIDE.md): a small chunk of its own, laid over the case when it
 * is loaded. A file that does not fit its case is left out, and the case is played as published.
 */
import { BodyModelSchema, bodyIssues, type BodyModel, type CaseDefinition } from "@clinicalcraft/core";

const files = import.meta.glob("../../../content/body/*.json", { import: "default" }) as Record<string, () => Promise<unknown>>;
const byCase = new Map(Object.entries(files).map(([file, load]) => [file.slice(file.lastIndexOf("/") + 1, -5), load]));

export async function loadBodyModel(c: CaseDefinition): Promise<BodyModel | null> {
  const load = byCase.get(c.id);
  if (!load) return null;
  try {
    const m = BodyModelSchema.parse(await load()), issues = bodyIssues(c, m);
    if (!issues.length) return m;
    console.warn(`the typical body model of ${c.id} does not fit it`, issues);
  } catch (err) {
    console.warn(`the typical body model of ${c.id} could not be read`, err);
  }
  return null;
}
