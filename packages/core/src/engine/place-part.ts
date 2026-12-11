/**
 * A place's part in a case's operation (docs/TEAM.md §1, §4.5): whether anything along the operation's reference path is
 * asked of the member whose place a learner would take, while the team's stand-in surgeon operates and asks the team as
 * its policy does — a colleague's own step, the camera after the scope goes in, the traction on an assist port, the
 * instruments passed in the scrub nurse's place, the count. A place with no part is not offered (`seatsOf`): its learner
 * would stand by with nothing to do. Read from the case alone; nothing here imports `./seats.ts`, which asks it
 * (`placePartIn`) with the team as it is in the encounter and its members' controls.
 */
import type { CaseDefinition } from "../schema/case.js";
import type { Place, SurgicalControl } from "../schema/positions.js";
import type { InstrumentId, PortPlan, ProcedureOp } from "../schema/procedure.js";
import type { TeamMember } from "../schema/team.js";

/**
 * What is asked of a place in the operation, the first that holds:
 * - `own-step` — a step of the reference its member does themselves that the stand-in asks of them: a traction or
 *   letting go of one, an aim at a region, a zoom, a pass to the operator, the laparoscope put into a camera port or
 *   taken in one handed to them;
 * - `camera` — its member is the camera holder (the first member of the team as it is, the surgeon aside, holding the
 *   camera) and the operator puts the laparoscope into a camera port or hands one over: the camera is asked of them;
 * - `traction` — its member is the traction assistant (the first other member, the camera holder aside, holding
 *   `retract`) and the operator pulls through an assist port or hands over a port with a grasper in it;
 * - `passes` — the scrub nurse's place, and the reference puts any instrument in: each is passed first in that place;
 * - `count` — its member holds the count and the team keeps one (`team.count`).
 */
export type PlacePart = "own-step" | "camera" | "traction" | "passes" | "count";

/** The member token of the operating surgeon. */
const SURGEON = "surgeon";

type PortRole = PortPlan["ports"][number]["role"];

/** A reference step as the field reads it with the learner in a place, with its port's role and what was in it before. */
interface ReferenceStep {
  op: ProcedureOp;
  /** Absent: the operator's. */
  actor?: string;
  role?: PortRole;
  inPort?: InstrumentId;
}

/**
 * Whether a case's operation can be read for a place's part: it has one (`procedure`) and reference steps to read
 * (`solution`; a case served without it, its place path — `withPlacePath`). A case that cannot be read keeps every
 * place its team has a member for.
 */
export function partJudged(c: CaseDefinition): boolean {
  return c.procedure !== undefined && c.solution.length > 0;
}

/**
 * The reference's operative steps as the field reads them with the learner in a place (core `normaliseStep`): the
 * stand-in or the `surgeon` token is no actor, and a hand-over or a pass to them has no `to` — each with the role its
 * port has in the plan the reference chose (`plan-ports`) and the instrument in that port before the step.
 */
function referenceSteps(c: CaseDefinition): ReferenceStep[] {
  const standIn = c.team?.members.find((m) => m.staff === SURGEON)?.standIn;
  const operator = (ref: string | undefined) => ref !== undefined && (ref === SURGEON || ref === standIn);
  const plans = c.procedure?.portPlans ?? [];
  let roles = new Map<string, PortRole>();
  const contents = new Map<string, InstrumentId>();
  const out: ReferenceStep[] = [];
  for (const a of c.solution) {
    if (a.type !== "operate") continue;
    let op = a.op;
    if ((op.op === "hand-over" || op.op === "pass") && operator(op.to)) {
      const { to: _operator, ...rest } = op;
      op = rest as ProcedureOp;
    }
    if (op.op === "plan-ports") {
      const plan = op.plan;
      roles = new Map((plans.find((p) => p.id === plan)?.ports ?? []).map((p) => [p.site, p.role]));
      contents.clear();
    }
    const port = "port" in op ? op.port : undefined;
    const role = port !== undefined ? roles.get(port) : undefined;
    const inPort = port !== undefined ? contents.get(port) : undefined;
    out.push({ op, ...(a.actor !== undefined && !operator(a.actor) ? { actor: a.actor } : {}), ...(role ? { role } : {}), ...(inPort ? { inPort } : {}) });
    if (op.op === "insert") contents.set(op.port, op.instrument);
    else if (op.op === "withdraw") contents.delete(op.port);
  }
  return out;
}

/** A colleague's own step the stand-in asks of them (the agent's `askOf`). */
function asked(x: ReferenceStep): boolean {
  const op = x.op;
  switch (op.op) {
    case "retract":
    case "release":
    case "zoom":
      return true;
    case "aim":
      return op.at !== undefined;
    case "pass":
      return op.to === undefined;
    case "insert":
      return x.role === "camera" && op.instrument === "laparoscope";
    case "hand-over":
      return x.role === "camera" && x.inPort === "laparoscope" && op.to === x.actor;
    default:
      return false;
  }
}

/** The operator's step that hands the camera on: the laparoscope put into a camera port, or a camera port with it handed over. */
function camerasOn(x: ReferenceStep): boolean {
  if (x.actor !== undefined || x.role !== "camera") return false;
  return (x.op.op === "insert" && x.op.instrument === "laparoscope") || (x.op.op === "hand-over" && x.op.to !== undefined && x.inPort === "laparoscope");
}

/** The operator's step that hands a traction on: a pull through an assist port, or a port with a grasper in it handed over. */
function tractionOn(x: ReferenceStep): boolean {
  if (x.actor !== undefined) return false;
  return (x.op.op === "retract" && x.role === "assist") || (x.op.op === "hand-over" && x.op.to !== undefined && x.inPort === "grasper");
}

/**
 * What is asked of a place in the case's operation (`PlacePart`; null: nothing) — `member`, the place's member in the
 * team as it is in the encounter (`team`, in its order: the base members, the line-up's, the relief colleagues), each
 * member's controls among them by `controlsOf`. A case whose operation cannot be read (`partJudged`) is asked nothing
 * here: the caller keeps its places.
 */
export function placePart(c: CaseDefinition, place: Place, member: TeamMember, team: readonly TeamMember[], controlsOf: (m: TeamMember) => readonly SurgicalControl[]): PlacePart | null {
  if (!partJudged(c)) return null;
  const steps = referenceSteps(c);
  if (steps.some((x) => x.actor === member.staff && asked(x))) return "own-step";
  const others = team.filter((m) => m.staff !== SURGEON);
  const holder = others.find((m) => controlsOf(m).includes("camera"));
  if (holder?.staff === member.staff && steps.some(camerasOn)) return "camera";
  const assistant = others.find((m) => m.staff !== holder?.staff && controlsOf(m).includes("retract"));
  if (assistant?.staff === member.staff && steps.some(tractionOn)) return "traction";
  if (place === "scrub-nurse" && steps.some((x) => x.op.op === "insert")) return "passes";
  if (c.team?.count && controlsOf(member).includes("count")) return "count";
  return null;
}
