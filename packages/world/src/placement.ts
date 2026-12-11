/**
 * Where an operation that involves both a device and the patient can be
 * done (EMBODIED §6, C7): an operation with a clinical effect, or one that
 * declares both `actorWithin` (the device) and `patientWithin` (e.g. placing
 * ECG electrodes from the machine). Two placement rules meet: the
 * operation's own (within `actorWithin` of the device — else its reach —
 * and/or `patientWithin` of the patient) and the spatial policy's for its
 * clinical act (e.g. at the patient; none without a clinical effect).
 * Hinting each separately can alternate forever (the device's interaction
 * point is too far from the patient, the patient's too far from the
 * device), so a refusal hints a spot where BOTH hold:
 *
 * - such a spot exists → the operation's own refusal (`NOT_IN_RANGE` /
 *   `NOT_VISIBLE`) or the policy's (`SPATIAL_REQUIREMENT_UNMET`) with a
 *   `point` goal on it (the free cell nearest by walking);
 * - none exists (a cart parked across the room) → `PRECONDITION_FAILED`
 *   with a fetch hint: wheel the cart to the patient (`move_to`) — unless
 *   it already stands at the patient's side (within `ALREADY_BROUGHT`):
 *   wheeling it there again would leave it where it is, so the refusal says
 *   no reachable spot is free to work it from, without a hint (carts parked
 *   around a crowded bed can box the clinician in); a fixed
 *   device: the policy's own refusal when a walk lets the act be done
 *   without it (e.g. the sample at the patient), else `PRECONDITION_FAILED`
 *   without a hint (as for a handheld item lying elsewhere).
 *
 * A policy failure no walk fixes (a provider to fetch, a clinical
 * prerequisite, nothing in the facility) is left to the normal path.
 *
 * The same spot is where a walk to the operation ends (EMBODIED §7: an
 * `interact` goal with its `operation`, `operationSpot`): one function
 * finds it for the hint and for the walk, so a body that walks there can
 * do the operation from where it stopped.
 */
import { isPlacementPredicate, type OperationSpec } from "./behaviors.js";
import { selectClinical } from "./clinical.js";
import type { ActorState, EntityId, NavGoal, NavRequest, SpatialRequirement, WorldActionRequest } from "./contracts.js";
import { failed, type EffectsHost, type Outcome } from "./effects.js";
import { worldMessage } from "./i18n.js";
import { MIN_RANGE } from "./nav/backend.js";
import { cellPoint, distanceToArea } from "./raster.js";
import { BODY_FOOTPRINT } from "./registry.js";

/** Policy reasons a walk can fix (everything else is left to the operation's normal path). */
const POSITIONAL: ReadonlySet<string> = new Set(["not-near-patient", "not-at-patient", "patient-not-visible", "no-provider-in-reach", "monitor-not-in-view"]);

/** Candidate spots tried by planning before giving up on a hint. */
const PLAN_TRIES = 4;

/**
 * A cart this close to the patient (metres from their footprint) has already been brought: `move_to` leaves a cart
 * within 1.25 m of the body that wheeled it, who stands at the patient's side — another fetch cannot help.
 */
const ALREADY_BROUGHT = 2.5;

/** Does the operation place the actor by both the device (`actorWithin`) and the patient (`patientWithin`)? */
export function placesByBoth(o: OperationSpec): boolean {
  return o.requires.some((p) => "actorWithin" in p) && o.requires.some((p) => "patientWithin" in p);
}

/**
 * Does the patient alone place the operation (`patientWithin`, no `actorWithin`)? Its spot is then sought round the
 * patient (`jointSpot`'s band), and a walk to it ends at the patient (EMBODIED §7: named and faced as the patient).
 */
export function placedByPatient(o: OperationSpec): boolean {
  return !o.requires.some((p) => "actorWithin" in p) && o.requires.some((p) => "patientWithin" in p);
}

/**
 * Does where the actor stands decide whether the operation can be done: a placement predicate in its `requires`
 * (`actorWithin` / `patientWithin`, at any depth: `isPlacementPredicate`) or a clinical effect (the spatial policy's rule
 * for its act)? An operation that only its reach places (neither) is done from the thing's interaction point.
 */
export function placedOperation(o: OperationSpec): boolean {
  return !!o.clinical || !!o.toolByParam || o.requires.some(isPlacementPredicate);
}

/** Where the other bodies stand (`NavRequest.occupied`): a spot closer to one than a standing body's depth is taken. */
type Bodies = NonNullable<NavRequest["occupied"]>;

/**
 * The spatial policy's requirement for an operation's clinical act (EMBODIED §6), chosen with `parameters`: `anywhere`
 * for an operation without a clinical effect; null when its act cannot be chosen (its normal path refuses it).
 */
function clinicalRequirement(host: EffectsHost, id: EntityId, o: OperationSpec, parameters: WorldActionRequest["parameters"]): SpatialRequirement | null {
  if (!o.clinical && !o.toolByParam) return { kind: "anywhere" };
  const { checker, locator, caseDef, locale: L } = host.d;
  const sel = selectClinical({ effect: o.clinical ?? { tool: "order_test", select: "param" }, toolByParam: o.toolByParam, caps: locator.capabilities(id), match: o.toolByParam ? "intersect" : "subset", parameters, caseDef, locale: L, target: locator.name(id) });
  return sel.ok ? checker.requirement(sel.value.intent) : null;
}

/**
 * Where the actor can do an operation that where it stands decides (`placedOperation`; EMBODIED §7, an `interact` goal
 * with its `operation`): `here` when the operation's own placement (`rules.spatial`) and the policy's rule for its
 * clinical act hold where it stands; else the free spot nearest by walking where both hold — the spot a refusal's hint
 * names (`jointSpot`) —, never one another body stands on (`occupied`); else null (none). The act is chosen without
 * parameters: one that only its parameters choose is placed by the operation's own rule; a policy failure no walk fixes
 * (the patient not on the operating table) is the operation's own refusal, wherever the actor stands.
 */
export function operationSpot(host: EffectsHost, actor: ActorState, id: EntityId, o: OperationSpec, occupied?: Bodies): "here" | NavGoal | null {
  const { rules, checker } = host.d;
  const requirement = clinicalRequirement(host, id, o, undefined) ?? { kind: "anywhere" };
  const now = checker.evaluate(actor, requirement);
  // a policy failure no walk fixes is left to the operation's own refusal: only its own placement places it
  const walkFixes = now.ok || POSITIONAL.has(now.reason);
  const policyOk = (hypo: ActorState) => !walkFixes || checker.evaluate(hypo, requirement).ok;
  if (!rules.spatial(id, o, actor) && (now.ok || !walkFixes)) return "here";
  return jointSpot(host, actor, id, o, walkFixes ? patientBound(requirement) : Infinity, policyOk, occupied);
}

/**
 * The placement refusal of an operation involving the device and the
 * patient (see the module docs), or null when the actor may go on (both
 * rules hold, the policy's failure is not about where the actor stands, or
 * the operation involves only one of them).
 */
export function operationPlacement(host: EffectsHost, request: WorldActionRequest, actor: ActorState, id: EntityId, o: OperationSpec): Outcome | null {
  const { rules, checker, locator, locale: L } = host.d;
  const target = locator.name(id);
  if (!o.clinical && !o.toolByParam && !placesByBoth(o)) return null;
  const requirement = clinicalRequirement(host, id, o, request.parameters);
  if (!requirement) return null;
  const own = rules.spatial(id, o, actor);
  const policy = checker.evaluate(actor, requirement);
  if (!own && policy.ok) return null;
  if (!policy.ok && !POSITIONAL.has(policy.reason)) return null;
  const patient = locator.patientId ? locator.name(locator.patientId) : "—";
  const spot = jointSpot(host, actor, id, o, patientBound(requirement), (hypo) => checker.evaluate(hypo, requirement).ok);
  if (spot) {
    const hint = { goal: spot, label: worldMessage("hint.joint", L, { target, patient }) };
    if (own) return failed(own.code, own.message, { hint });
    return failed(policy.ok ? "SPATIAL_REQUIREMENT_UNMET" : policy.code, policy.ok ? "" : policy.message, { hint });
  }
  // no spot satisfies both: the device is too far from where the act must happen
  const place = locator.place(id);
  if (place?.entity?.portable === "cart" && !place.heldBy) {
    // already at the patient's side: say what is wrong instead of hinting the same fetch forever (review C7)
    const at = locator.patient();
    if (at && at.level === place.level && distanceToArea(place.position.x, place.position.z, at.area) <= ALREADY_BROUGHT) {
      return failed("PRECONDITION_FAILED", worldMessage("pre.noRoomToWork", L, { target, patient }), { hint: null });
    }
    const then = locator.patientId ? { operation: "move_to", targetId: id, goal: { kind: "interact", id: locator.patientId } as NavGoal } : undefined;
    return failed("PRECONDITION_FAILED", worldMessage("pre.notOperableCart", L, { target, patient }), { hint: host.verifyHint(actor, { kind: "interact", id }, worldMessage("hint.fetch", L, { provider: target, patient }), then) ?? null });
  }
  // a fixed device: the act itself can still be done where the policy says (at the patient, with what is there)
  if (!policy.ok && policy.hint) return failed(policy.code, policy.message, { hint: policy.hint });
  if (place?.entity?.portable === "handheld" && !place.heldBy) return failed("PRECONDITION_FAILED", worldMessage("pre.notOperableHandheld", L, { target, patient }), { hint: null });
  return failed("PRECONDITION_FAILED", worldMessage("pre.notOperableFixed", L, { target, patient }), { hint: null });
}

/**
 * The farthest an actor can stand from the patient and still satisfy a
 * requirement (Infinity when some way of satisfying it does not involve the
 * patient): `any-of` the largest of its options, `all-of` the smallest.
 */
export function patientBound(r: SpatialRequirement): number {
  switch (r.kind) {
    case "near-patient":
    case "at-patient":
      return Math.max(r.range, MIN_RANGE);
    case "bedside-provider":
      return Math.max(r.patientRange, MIN_RANGE);
    case "any-of":
      return r.options.length ? Math.max(...r.options.map(patientBound)) : Infinity;
    case "all-of":
      return r.options.length ? Math.min(...r.options.map(patientBound)) : Infinity;
    default:
      return Infinity;
  }
}

/**
 * A free spot (navigation cell centre) where the operation's own placement
 * holds and `policyOk` too, nearest to the actor by walking (else straight
 * line), that the planner can reach; null when there is none. `occupied`:
 * not a spot another body stands on (closer to one than a standing body's
 * depth, as `NavRequest.occupied`). The hint of a placement refusal and the
 * walk to an operation (`operationSpot`) both find their spot here.
 */
function jointSpot(host: EffectsHost, actor: ActorState, id: EntityId, o: OperationSpec, nearPatient: number, policyOk: (hypo: ActorState) => boolean, occupied?: Bodies): NavGoal | null {
  const { grids, locator, registry, rules, reach, backend } = host.d;
  const place = locator.place(id);
  if (!grids || !place) return null;
  const actorWithin = o.requires.find((p): p is { actorWithin: number } => "actorWithin" in p)?.actorWithin;
  const patientWithin = o.requires.find((p): p is { patientWithin: number } => "patientWithin" in p)?.patientWithin;
  // the band to search: around the device (its own range), or around the patient for an operation placed only by the patient
  const byPatient = placedByPatient(o);
  const anchor = byPatient ? locator.patient() : place;
  if (!anchor) return null;
  const band = Math.max(byPatient ? patientWithin! : (actorWithin ?? locator.reach(place)), MIN_RANGE) + 0.05;
  const g = grids.grid(anchor.level);
  if (!g) return null;
  const mask = grids.compose(anchor.level, { role: actor.role, allowZones: grids.zonesAt(actor.pose.level, actor.pose.x, actor.pose.z) });
  if (!mask) return null;
  const a = anchor.area;
  const x0 = Math.max(0, Math.floor((a.minX - band - g.minX) / g.cell)), x1 = Math.min(g.cols - 1, Math.floor((a.maxX + band - g.minX) / g.cell));
  const z0 = Math.max(0, Math.floor((a.minZ - band - g.minZ) / g.cell)), z1 = Math.min(g.rows - 1, Math.floor((a.maxZ + band - g.minZ) / g.cell));
  const walk = reach.walkField(actor);
  const patient = locator.patient();
  // the policy cannot hold farther than `nearPatient` from the patient: skip those cells before evaluating it
  const tooFar = (x: number, z: number) => Number.isFinite(nearPatient) && (!patient || patient.level !== anchor.level || distanceToArea(x, z, patient.area) > nearPatient + 1e-6);
  // a place to stand: never closer to another body than a standing body's depth (the planner's `occupied` rule)
  const bodies = (occupied ?? []).filter((b) => b.level === anchor.level);
  const taken = (x: number, z: number) => bodies.some((b) => Math.hypot(x - b.x, z - b.z) < BODY_FOOTPRINT.standing.d - 1e-9);
  const found: { i: number; d: number; x: number; z: number }[] = [];
  for (let iz = z0; iz <= z1; iz++)
    for (let ix = x0; ix <= x1; ix++) {
      const i = iz * g.cols + ix;
      if (mask[i]) continue;
      const c = cellPoint(g, i);
      const dist = distanceToArea(c.x, c.z, a);
      if (dist > band || dist === 0 || tooFar(c.x, c.z) || taken(c.x, c.z)) continue;
      const hypo: ActorState = { ...actor, pose: { ...actor.pose, x: c.x, z: c.z, y: g.elevation, level: anchor.level }, room: registry.roomAt(anchor.level, c.x, c.z) };
      if (rules.spatial(id, o, hypo) || !policyOk(hypo)) continue;
      const d = walk && walk.level === anchor.level && Number.isFinite(walk.field[i]) ? walk.field[i] * g.cell : 1e6 + Math.hypot(c.x - actor.pose.x, c.z - actor.pose.z);
      found.push({ i, d, x: c.x, z: c.z });
    }
  found.sort((p, q) => p.d - q.d || p.i - q.i);
  for (const f of found.slice(0, PLAN_TRIES)) {
    const goal: NavGoal = { kind: "point", x: f.x, z: f.z, level: anchor.level };
    if (backend.plan({ actorId: actor.id, from: actor.pose, goal, role: actor.role }).ok) return goal;
  }
  return null;
}
