/** A case with a typical body model laid over it (schema/body.ts). Pure. */
import type { LocalizedText } from "../i18n.js";
import type { BodyModel } from "../schema/body.js";
import { BODY_PREFIX } from "../schema/body.js";
import type { CaseDefinition, Intervention, Physiology } from "../schema/case.js";
import { VITAL_KEYS } from "../schema/common.js";

/** Shown wherever the numbers of a typical body model are shown. */
export const BODY_NOTE = {
  "zh-CN": "典型生理模型（合成数据）：生命体征及其变化并非该病例的实测记录，未经临床医生审核。",
  en: "Typical body, synthetic: these vital signs and their changes are not measurements of this patient, and no clinician has reviewed them.",
} as const satisfies LocalizedText;

export const hasTypicalBody = (c: CaseDefinition): boolean => c.bodyPattern !== undefined;

/** What does not fit between a body model and its case (empty: it fits). */
export function bodyIssues(c: CaseDefinition, m: BodyModel): string[] {
  const out: string[] = [];
  if (m.case !== c.id) out.push(`is for ${m.case}, not ${c.id}`);
  if (m.caseVersion !== c.version) out.push(`was checked against version ${m.caseVersion}, and the case is ${c.version}`);
  if (c.physiology) out.push("the case has a physiology of its own, which a model may not replace");
  const sources = new Set(m.sources.map((s) => s.id)), used = new Set<string>();
  if (sources.size !== m.sources.length) out.push("names a source twice");
  const facts = new Set([...c.history, ...c.exam, ...c.investigations, ...c.interventions].map((x) => x.id));
  for (const id of m.fits) if (!facts.has(id)) out.push(`the baseline is said to come from "${id}", which the case does not have`);
  for (const key of Object.keys(m.from)) if (!(VITAL_KEYS as readonly string[]).includes(key)) out.push(`"${key}" is not a vital sign`);
  for (const v of VITAL_KEYS) if (typeof m.baseline[v] === "number" && !m.from[v]) out.push(`the baseline gives ${v} without saying where it comes from`);
  const byId = new Map(c.interventions.map((v) => [v.id, v]));
  const given = new Set<string>();
  for (const r of m.responses) {
    const v = byId.get(r.intervention);
    if (!v) out.push(`answers "${r.intervention}", which the case does not have`);
    else if (v.effects.length) out.push(`"${r.intervention}" has effects of its own, which a model may not replace`);
    if (given.has(r.intervention)) out.push(`answers "${r.intervention}" twice`);
    given.add(r.intervention);
    for (const s of r.sources) {
      used.add(s);
      if (!sources.has(s)) out.push(`"${r.intervention}" names the source "${s}", which is not listed`);
    }
  }
  for (const x of [...m.trends, ...m.events]) if (!x.id.startsWith(BODY_PREFIX)) out.push(`"${x.id}" does not begin with "${BODY_PREFIX}"`);
  for (const t of m.trends) if (m.baseline[t.vital] === undefined) out.push(`the trend "${t.id}" moves ${t.vital}, which the baseline does not give`);
  if (m.responses.length) for (const r of m.responses) for (const e of r.effects) if (m.baseline[e.vital] === undefined) out.push(`"${r.intervention}" changes ${e.vital}, which the baseline does not give`);
  if (m.stable && (m.trends.length || m.events.length || m.responses.length)) out.push("says that nothing in it moves, and then moves something");
  for (const s of sources) if (!used.has(s) && !m.sources.find((x) => x.id === s)?.kind.includes("reference")) continue;
  return out;
}

/**
 * The case with the model's physiology and its treatments' answers, marked `bodyPattern`. The case given is left as
 * it is, and so is everything it records: a case with its own physiology, and an intervention with its own effects,
 * keep them.
 */
export function withBody(c: CaseDefinition, m: BodyModel | null): CaseDefinition {
  if (!m || c.physiology) return c;
  const physiology: Physiology = {
    baseline: m.baseline,
    trends: m.trends,
    events: m.events,
    noise: m.noise,
    revealedBy: m.revealedBy,
    ...(m.alarms ? { alarms: m.alarms } : {}),
    ...(m.monitor ? { monitor: m.monitor } : {}),
  };
  const answers = new Map(m.responses.map((r) => [r.intervention, r]));
  const interventions: Intervention[] = c.interventions.map((v) => {
    const r = answers.get(v.id);
    return r && !v.effects.length ? { ...v, effects: r.effects } : v;
  });
  // the body answers over time, so a case that counted no minutes now counts them
  const clock = c.clock.mode === "static" && m.minutesPerAction != null ? { ...c.clock, mode: "simulated" as const, actionCosts: { ...c.clock.actionCosts, examine: m.minutesPerAction, intervene: m.minutesPerAction, ask: m.minutesPerAction / 2, order: m.minutesPerAction / 2, read: m.minutesPerAction / 2 } } : c.clock;
  // the case was written with its reports in hand the moment they are ordered: the model only lets the minutes pass,
  // so the waiting a simulated clock would add is not part of what was recorded
  const waited = clock !== c.clock;
  const investigations = waited ? c.investigations.map((i) => (i.turnaroundMinutes ? { ...i, turnaroundMinutes: 0 } : i)) : c.investigations;
  const studies = waited ? c.studies.map((p) => (p.turnaroundMinutes ? { ...p, turnaroundMinutes: 0 } : p)) : c.studies;
  return { ...c, clock, investigations, studies, physiology, interventions, bodyPattern: { sources: m.sources.map(({ title, url }) => ({ title, ...(url ? { url } : {}) })), ...(m.stable ? { stable: true } : {}) } };
}
