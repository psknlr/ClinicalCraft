/** A case with the typical examinations laid over it (schema/patterns.ts). Pure. */
import type { CaseDefinition, ExamFinding, Intervention } from "../schema/case.js";
import type { BedsideScene } from "../schema/bedside.js";
import { PATTERN_PREFIX, type ExamPatterns } from "../schema/patterns.js";
import type { LocalizedText } from "../i18n.js";

/** Shown with every typical finding, wherever it is shown. */
export const PATTERN_NOTE = {
  "zh-CN": "典型表现（合成数据）：不来自该病例的原始记录，未经临床医生审核。",
  en: "Typical pattern, synthetic: not from this patient's record, and not reviewed by a clinician.",
} as const satisfies LocalizedText;

export const isTypical = (f: Pick<ExamFinding, "pattern">): boolean => f.pattern !== undefined;

/** What does not fit between the patterns and their case (empty: they fit). */
export function patternIssues(c: CaseDefinition, p: ExamPatterns): string[] {
  const out: string[] = [];
  if (p.case !== c.id) out.push(`is for ${p.case}, not ${c.id}`);
  if (p.caseVersion !== c.version) out.push(`was checked against version ${p.caseVersion}, and the case is ${c.version}`);
  const own = new Set(c.exam.map((f) => f.id)), seen = new Set<string>(), named = new Set<string>(), sources = new Set(p.sources.map((s) => s.id));
  const facts = new Set([...c.history, ...c.exam, ...c.investigations, ...c.interventions].map((x) => x.id));
  if (sources.size !== p.sources.length) out.push("names a source twice");
  for (const f of c.exam) if (f.pattern || f.id.startsWith(PATTERN_PREFIX)) out.push(`the case itself holds the typical finding "${f.id}"`);
  for (const f of p.exam) {
    if (own.has(f.id) || seen.has(f.id)) out.push(`"${f.id}" is there twice`);
    seen.add(f.id);
    for (const ph of f.phases) if (!c.phases.some((x) => x.id === ph)) out.push(`"${f.id}" names the phase "${ph}", which the case does not have`);
    for (const s of f.sources) {
      named.add(s);
      if (!sources.has(s)) out.push(`"${f.id}" names the source "${s}", which is not listed`);
    }
    for (const id of f.fits) if (!facts.has(id)) out.push(`"${f.id}" is said to fit "${id}", which the case does not have`);
    if (f.abnormal && !f.sources.length && !f.fits.length) out.push(`"${f.id}" is abnormal and names neither a source nor what in the case it follows from`);
  }
  const ownTreat = new Set(c.interventions.map((v) => v.id));
  for (const v of c.interventions) if (v.pattern || v.id.startsWith(PATTERN_PREFIX)) out.push(`the case itself holds the typical treatment "${v.id}"`);
  for (const t of p.treat) {
    if (ownTreat.has(t.id) || seen.has(t.id)) out.push(`"${t.id}" is there twice`);
    seen.add(t.id);
    for (const ph of t.phases) if (!c.phases.some((x) => x.id === ph)) out.push(`"${t.id}" names the phase "${ph}", which the case does not have`);
    for (const s of t.sources) {
      named.add(s);
      if (!sources.has(s)) out.push(`"${t.id}" names the source "${s}", which is not listed`);
    }
    for (const id of t.fits) if (!facts.has(id)) out.push(`"${t.id}" is said to fit "${id}", which the case does not have`);
    if (!t.hand.places.length) out.push(`"${t.id}" says nowhere on the body it is done`);
  }
  for (const s of sources) if (!named.has(s)) out.push(`the source "${s}" is used by nothing`);
  for (const x of [...p.signs, ...p.states]) if (!x.from.some((id) => seen.has(id))) out.push(`a sign comes from ${x.from.join(", ")}, none of which is typical: it belongs in the case's own scene`);
  return out;
}

/** The case with its typical examinations after its own, each marked `pattern`. The case given is left as it is. */
export function withPatterns(c: CaseDefinition, p: ExamPatterns | null): CaseDefinition {
  if (!p) return c;
  const extra = p.exam.map(({ hand: _hand, fits: _fits, sources, ...f }): ExamFinding => ({ ...f, required: false, pattern: { sources: p.sources.filter((s) => sources.includes(s.id)).map(({ title, url }) => ({ title, ...(url ? { url } : {}) })) } }));
  return { ...c, exam: [...c.exam, ...extra], interventions: [...c.interventions, ...typicalTreatments(c, p)] };
}

/** The typical treatments of a patterns file, as interventions of the case, each marked `pattern`. */
function typicalTreatments(c: CaseDefinition, p: ExamPatterns): Intervention[] {
  return p.treat.map(({ hand: _hand, fits: _fits, phases: _phases, safeBecause: _safe, sources, ...t }): Intervention => ({
    ...t,
    setFlags: [],
    reports: [],
    mitigates: [],
    pattern: { sources: p.sources.filter((s) => sources.includes(s.id)).map(({ title, url }) => ({ title, ...(url ? { url } : {}) })) },
  }));
}

/** The case's scene with the way each typical examination is done, and what of it shows. */
export function sceneWithPatterns(scene: BedsideScene, p: ExamPatterns | null): BedsideScene {
  if (!p) return scene;
  return {
    ...scene,
    signs: [...scene.signs, ...p.signs],
    states: [...scene.states, ...p.states],
    exam: { ...scene.exam, ...Object.fromEntries(p.exam.map((f) => [f.id, f.hand])) },
    treat: { ...scene.treat, ...Object.fromEntries(p.treat.map((t) => [t.id, t.hand])) },
    inWords: [...scene.inWords, ...p.inWords],
  };
}
