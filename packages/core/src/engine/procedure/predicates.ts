/**
 * The `procedure` leaf of the condition DSL (docs/PROCEDURE.md §6): predicates over the field state
 * for rubric items, objectives, phases, scenario events and safety gates. They read what really
 * happened (the true anatomy), not what the operator claimed — except `identified`, which is the claim.
 */
import type { ColleagueStep, ProcedurePredicate, StepBy } from "../../schema/common.js";
import type { Place } from "../../schema/positions.js";
import { BASE_VARIANT, type ProcedureDefinition } from "../../schema/procedure.js";
import { pauseValid } from "./claims.js";
import { handleOf, viewCriteria, viewHolds } from "./field.js";
import type { ProcedureState } from "./state.js";

const inRange = (v: number, r: { gte?: number; lte?: number }) => (r.gte == null || v >= r.gte) && (r.lte == null || v <= r.lte);

/** Who stands in a place in the team as it is: their staff ids (the session's members — the condition evaluator's). */
export type PlaceMembers = (place: Place) => readonly string[];

/** A recorded step's `by` (a colleague's staff id; absent: the operator) is the one asked for (absent: anyone). */
function byMatches(by: string | undefined, want: StepBy | undefined, members: PlaceMembers | undefined): boolean {
  if (want === undefined) return true;
  if (want === "operator") return by === undefined;
  return by !== undefined && (members?.(want) ?? []).includes(by);
}

/**
 * How many accepted steps of a kind (several: their sum; `any`: every step) were whose (`by`; absent: anyone's): the
 * operator's own, or the steps of the members standing in a place (`ProcedureState.stepsBy`).
 */
function stepsOf(s: ProcedureState, kind: ColleagueStep | ColleagueStep[] | "any", by: StepBy | undefined, members: PlaceMembers | undefined): number {
  const kinds = kind === "any" ? null : new Set<string>(Array.isArray(kind) ? kind : [kind]);
  const sum = (t: Readonly<Record<string, number | undefined>> | undefined) => Object.entries(t ?? {}).reduce((n, [k, v]) => n + (kinds === null || kinds.has(k) ? (v ?? 0) : 0), 0);
  const colleague = (id: string) => sum(s.stepsBy?.colleagues?.[id]);
  if (by === undefined) return kinds === null ? s.counters.steps : sum(s.stepsBy?.operator) + Object.keys(s.stepsBy?.colleagues ?? {}).reduce((n, id) => n + colleague(id), 0);
  if (by === "operator") return kinds === null ? s.counters.steps - (s.counters.colleague ?? 0) : sum(s.stepsBy?.operator);
  return [...new Set(members?.(by) ?? [])].reduce((n, id) => n + colleague(id), 0);
}

/**
 * Evaluate a procedure predicate; false when the case has no procedure or the operation has not begun.
 * `variant` is the session's anatomical variant (absent: the base definition, `reference`); `members` resolves a place
 * named by an unsafe act's, an injury's or a `steps` count's `by` (without it a place matches nobody).
 */
export function evaluateProcedure(def: ProcedureDefinition | undefined, s: ProcedureState | undefined, p: ProcedurePredicate, variant?: string, members?: PlaceMembers): boolean {
  if ("variant" in p) return !!def && (variant ?? BASE_VARIANT) === p.variant;
  if (!def || !s) {
    // before the first step: only negative facts hold
    if ("insufflated" in p) return p.insufflated === false;
    if ("closed" in p) return p.closed === false;
    if ("inspected" in p) return p.inspected === false;
    if ("specimen" in p) return p.specimen === "in-situ";
    if ("counter" in p || "steps" in p) return inRange(0, p);
    return false;
  }
  if ("view" in p) return viewHolds(def, s, p.view);
  if ("criterion" in p) return def.views.some((v) => viewCriteria(def, s, v.id)[p.criterion] === true);
  if ("documented" in p) {
    const pauses = s.pauses.filter((x) => x.view === p.documented);
    if (p.valid == null) return pauses.length > 0;
    const valid = pauses.some((x) => pauseValid(def, x));
    return p.valid ? valid : pauses.length > 0 && !valid;
  }
  if ("injury" in p) {
    const hits = s.injuries.filter((i) => (p.injury === "any" || i.kind === p.injury) && byMatches(i.by, p.by, members));
    if (p.recognised == null) return hits.length > 0;
    return hits.some((i) => i.recognised === p.recognised);
  }
  if ("unsafe" in p) return s.unsafe.some((u) => (p.unsafe === "any" || u.code === p.unsafe) && byMatches(u.by, p.by, members));
  if ("clipped" in p) return (s.clips[p.clipped] ?? 0) >= (p.minCount ?? 1);
  if ("divided" in p) return s.divided.includes(p.divided);
  if ("isolated" in p) return s.isolated.includes(p.isolated);
  if ("identified" in p) {
    const handle = handleOf(s, p.identified);
    if (p.as == null) return handle != null && s.claims[handle] === p.identified;
    // some handle was named `as` while it was really `identified`
    return handle != null && s.claims[handle] === p.as;
  }
  if ("specimen" in p) return s.specimen === p.specimen;
  if ("bailout" in p) return p.bailout === "any" ? s.bailouts.length > 0 : s.bailouts.includes(p.bailout);
  if ("imaged" in p) return s.imaged.includes(p.imaged);
  if ("plan" in p) return s.plan === p.plan;
  if ("insufflated" in p) return s.insufflated === p.insufflated && (!p.pressure || (s.insufflated && inRange(s.pressure, p.pressure)));
  if ("bleeding" in p) {
    const hits = s.bleeding.filter((b) => p.bleeding === "any" || b.severity === p.bleeding);
    if (p.controlled == null) return hits.length > 0;
    return hits.some((b) => b.controlled === p.controlled);
  }
  if ("spillage" in p) {
    const spilled = p.spillage === "bile" ? s.spillage.bile : s.spillage.stones;
    return p.cleared == null ? spilled : spilled && s.spillage.cleared === p.cleared;
  }
  // counters a field recorded before they existed (`colleague`, `offView`) are 0
  if ("counter" in p) return inRange(s.counters[p.counter] ?? 0, p);
  if ("steps" in p) return inRange(stepsOf(s, p.steps, p.by, members), p);
  if ("inspected" in p) return s.inspected === p.inspected;
  if ("dissectedExposed" in p) return (s.exposedMax[p.dissectedExposed] ?? 0) >= p.atLeast;
  if ("closed" in p) return s.closed === p.closed;
  return false;
}
