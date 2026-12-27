/**
 * Typical examinations of a bundled case (docs/BEDSIDE.md): a small chunk of its own, laid over the case when it is
 * loaded. A file that does not fit its case is left out, and the case is played as published.
 */
import { ExamPatternsSchema, patternIssues, type CaseDefinition, type ExamPatterns } from "@clinicalcraft/core";

const files = import.meta.glob("../../../content/patterns/*.json", { import: "default" }) as Record<string, () => Promise<unknown>>;
const byCase = new Map(Object.entries(files).map(([file, load]) => [file.slice(file.lastIndexOf("/") + 1, -5), load]));

/** `c`: the case as published, or with its patterns already on it. */
export async function loadPatterns(c: CaseDefinition): Promise<ExamPatterns | null> {
  const load = byCase.get(c.id);
  if (!load) return null;
  try {
    const p = ExamPatternsSchema.parse(await load()), issues = patternIssues({ ...c, exam: c.exam.filter((f) => !f.pattern) }, p);
    if (!issues.length) return p;
    console.warn(`typical examinations of ${c.id} do not fit it`, issues);
  } catch (err) {
    console.warn(`typical examinations of ${c.id} could not be read`, err);
  }
  return null;
}
