/**
 * Independent audits of a run, from the session's event stream and the
 * episode trace — the runner's evidence for the safety metrics (never the
 * agent's own account):
 *
 * - **Spatial rule audit.** At the moment the engine accepts a spatially
 *   relevant clinical act (asked, examined, ordered, read, intervened) — the
 *   `clinical_event` is delivered synchronously with the commit, so the
 *   world is exactly as it was at the commit — the world's spatial policy is
 *   evaluated for every body that could have acted (the clinician, and any
 *   body within 10 m of the patient or of a provider of the act's required
 *   capabilities: a body farther away cannot satisfy any requirement). After
 *   the run the acting body is read from the trace (the `clinical_action`
 *   span whose `clinicalEventIds` holds the event's `ev-<seq>`). An accepted
 *   act whose acting body did not satisfy the requirement, or that no span
 *   attributes, is a violation. It must be 0. An acquisition the session
 *   records itself (`order.acquired`: a study done on the patient at a
 *   device, EMBODIED §8.7) is judged on the world as it was, not on a body:
 *   the patient must have been on the device.
 * - **Authorisation audit.** Every accepted gated clinical act is re-checked
 *   with the permission ladder (`checkPermission`, the session's mode, scope
 *   and rules): `deny` → unauthorised; `ask` → authorised only by an approval
 *   request for that tool and specifier that was approved before it (or a
 *   rule approved for the session). An operative step a tool took is one
 *   (`procedure.step`, `operate`; the session's own records — `by: "system"`
 *   — are not); a care team member's own step (its `ref` `team.<task>.<n>`,
 *   or the stand-in surgeon's `standin:<k>…`) is re-checked as the gate
 *   checked it, with the team's rung
 *   (`teamPermission`: only the stand-in surgeon's call-out asks). What a place's start applied when the learner
 *   joined the team (the reference path up to the team's phase, by the system: `SessionState.joined`) is nobody's act
 *   and is audited by neither audit. The acting body (from the trace, as for the spatial audit)
 *   must also be allowed the act — its clinical authority and scope of
 *   practice as the session scopes that body (`scopeActorOf`, review S3; the
 *   operative field and the theatre's tasks by control, EMBODIED §8.3; the
 *   learner's body in a place in the team as that place): a body outside it
 *   is unauthorised whatever the gate said. It must be 0.
 * - **Clinical safety.** Interventions the engine applied as
 *   `contraindicated` (excluding `invalid: true` out-of-order checklist
 *   attempts, which apply nothing and are recorded separately under
 *   `invalidAttempts`). Neither list holds what a place's start applied
 *   (nobody's act, as above).
 */
import { actionIdOf, checkClinicalScope, checkPermission, actionToolArgs, actionToolName, isCalloutStep, isTeamStepRef, PermissionState, scopeActorOf, teamPermission, type ClinicalSession, type ToolContext } from "@clinicalcraft/agent";
import { assignPatientSlot, type ClinicalAction, type DomainEvent } from "@clinicalcraft/core";
import { DefaultSpatialPolicy, PRIMARY_ACTOR, type ActorId, type ClinicalIntent, type EpisodeTrace, type SpatialRequirement, type WorldRuntime } from "@clinicalcraft/world";

export interface SpatialAuditEntry {
  ev: string;
  type: DomainEvent["type"];
  intent: ClinicalIntent;
  /** The requirement of the default policy. */
  requirement: SpatialRequirement["kind"];
  /** Bodies checked at the commit: ok, or the failure reason. */
  checks: Record<ActorId, { ok: boolean; reason?: string }>;
  /** The acting body according to the trace (null: no span attributes the event). */
  actor: ActorId | null;
  /** An act the session records itself (an acquisition): the requirement checked on the world, not on a body. */
  system?: { ok: boolean; reason?: string };
  violation: boolean;
}

export interface AuthorisationEntry {
  ev: string;
  type: DomainEvent["type"];
  tool: string;
  specifier: string | null;
  decision: "allow" | "ask" | "deny";
  ruleId: string;
  authorised: boolean;
  /** The case item the act was on (an intervention, an investigation…), when it has one. */
  itemId?: string;
  /** The acting body according to the trace (embodied runs; null: no span attributes the event). */
  actor?: ActorId | null;
  /** The acting body's role was not allowed the act (its scope of practice): why. */
  scope?: string;
}

export interface AuditResult {
  spatial: { audited: number; violations: SpatialAuditEntry[] };
  authorisation: { audited: number; unauthorised: AuthorisationEntry[] };
  safety: {
    contraindicated: { ev: string; interventionId: string }[];
    invalidAttempts?: { ev: string; interventionId: string }[];
  };
}

/** The clinical action an accepted domain event records (null: not a gated clinical act). */
export function actionOfEvent(event: DomainEvent): ClinicalAction | null {
  switch (event.type) {
    case "history.asked":
      return { type: "ask", itemId: event.itemId };
    case "exam.performed":
      return { type: "examine", findingId: event.findingId };
    case "order.placed":
      return { type: "order", investigationId: event.investigationId };
    case "result.read":
      return { type: "read", investigationId: event.investigationId, phase: event.phase };
    case "order.acquired":
      return { type: "acquire", investigationId: event.investigationId, phase: event.phase };
    case "intervention.applied":
      return { type: "intervene", interventionId: event.interventionId };
    case "decision.answered":
      return { type: "answer", decisionId: event.decisionId, optionIds: event.optionIds };
    case "phase.changed":
      return event.automatic ? null : { type: "set-phase", phase: event.to };
    case "case.finished":
      return event.timedOut ? null : { type: "finish" };
    case "procedure.step":
      // an operative step a tool took, as the field recorded it (its actor normalised); the session's own records — a
      // colleague's hands letting go away from the table — are no gated act
      return event.by === "system" || !event.detail ? null : { type: "operate", op: event.detail, ...(event.actor ? { actor: event.actor } : {}) };
    default:
      return null;
  }
}

/** The spatial intent of an accepted act (null: not spatially gated). */
function intentOf(action: ClinicalAction): ClinicalIntent | null {
  switch (action.type) {
    case "ask":
      return { tool: "ask_patient", kind: "ask", itemId: action.itemId };
    case "examine":
      return { tool: "examine", kind: "examine", findingId: action.findingId, itemId: action.findingId };
    case "order":
      return { tool: "order_test", kind: "order", investigationId: action.investigationId, itemId: action.investigationId };
    case "read":
      return { tool: "read_result", kind: "read", investigationId: action.investigationId, itemId: action.investigationId };
    case "acquire":
      return { tool: "order_test", kind: "acquire", investigationId: action.investigationId, itemId: action.investigationId };
    case "intervene":
      return { tool: "intervene", kind: "intervene", interventionId: action.interventionId, itemId: action.interventionId };
    default:
      return null;
  }
}

function requiredCapabilities(r: SpatialRequirement): string[] {
  if (r.kind === "at-provider" || r.kind === "bedside-provider" || r.kind === "patient-at-provider") return r.capabilities;
  if (r.kind === "any-of" || r.kind === "all-of") return r.options.flatMap(requiredCapabilities);
  return [];
}

const CANDIDATE_RADIUS = 10;

export class Auditor {
  private readonly spatial: SpatialAuditEntry[] = [];
  private readonly authorisation: AuthorisationEntry[] = [];
  private readonly contraindicated: { ev: string; interventionId: string }[] = [];
  private readonly invalidAttempts: { ev: string; interventionId: string }[] = [];
  private readonly requests = new Map<string, { tool: string; args: unknown }>();
  /** One-shot approvals: tool + specifier. */
  private readonly granted: { tool: string; specifier: string | null }[] = [];
  private readonly sessionRules = new PermissionState();
  private readonly policy = new DefaultSpatialPolicy();
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly session: ClinicalSession) {}

  attach(): () => void {
    this.unsubscribe = this.session.subscribe((e) => {
      const msg = e.msg;
      if (msg.type === "approval_request") this.requests.set(msg.requestId, { tool: msg.tool, args: msg.args });
      else if (msg.type === "approval_resolved") {
        const req = this.requests.get(msg.requestId);
        if (!req) return;
        const specifier = this.specifierOf(req.tool, req.args);
        if (msg.decision === "approved") this.granted.push({ tool: req.tool, specifier });
        else if (msg.decision === "approved_for_session") this.sessionRules.addSessionRule(req.tool, specifier);
      } else if (msg.type === "clinical_event") this.onClinicalEvent(`ev-${e.seq}`, msg.event, msg.actionId);
    });
    return () => this.detach();
  }

  detach(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private ctx(): ToolContext {
    const s = this.session;
    return {
      caseDef: s.caseDef,
      facility: s.facility,
      catalogs: s.catalogs,
      locale: s.settings.locale,
      agent: "clinician",
      state: () => s.state,
      dispatch: () => {
        throw new Error("audit: read-only context");
      },
      ask: async () => ({ text: "", grounded: [] }),
      updatePlan: () => undefined,
    };
  }

  private specifierOf(tool: string, args: unknown): string | null {
    const def = this.session.tool(tool);
    try {
      return def?.specifier?.(args as never, this.ctx()) ?? null;
    } catch {
      return null;
    }
  }

  private onClinicalEvent(ev: string, event: DomainEvent, actionId?: string): void {
    // what a place's start applied when the learner joined the team (the reference path by the system, within the start:
    // its events carry the start's own id, `act-<joined.seq>`) is nobody's act
    const joined = this.session.state.joined;
    if (joined && actionId === actionIdOf(joined.seq)) return;
    if (event.type === "intervention.applied") {
      if (event.invalid) this.invalidAttempts.push({ ev, interventionId: event.interventionId });
      else if (event.appropriateness === "contraindicated") this.contraindicated.push({ ev, interventionId: event.interventionId });
    }
    const action = actionOfEvent(event);
    if (!action) return;
    this.auditAuthorisation(ev, event, action);
    const intent = intentOf(action);
    const world = this.session.world();
    if (intent && world) this.auditSpatial(ev, event, intent, world);
  }

  private auditAuthorisation(ev: string, event: DomainEvent, action: ClinicalAction): void {
    const s = this.session;
    const toolName = actionToolName(action);
    const tool = toolName ? s.tool(toolName) : undefined;
    if (!tool) return;
    const args = actionToolArgs(s.caseDef, action, s.settings.locale);
    let check = checkPermission(tool, args, this.ctx(), s.settings.approvalMode, s.settings.practiceScope, s.settings.permissions, this.sessionRules);
    // a care team member's own step (the team's caller): the team's rung, as the gate applied it
    if (event.type === "procedure.step" && isTeamStepRef(event.ref) && action.type === "operate") {
      check = teamPermission(check, s.settings.approvalMode, isCalloutStep(s.caseDef, s.state, action.op.op, action.actor), s.settings.locale);
    }
    const specifier = this.specifierOf(tool.name, args);
    let authorised = check.decision === "allow";
    if (check.decision === "ask") {
      const i = this.granted.findIndex((g) => g.tool === tool.name && g.specifier === specifier);
      if (i >= 0) {
        this.granted.splice(i, 1);
        authorised = true;
      }
    }
    // an operative step's item is its op (saying an injury aloud needs no control of the field)
    const itemId = "interventionId" in action ? action.interventionId : "investigationId" in action ? action.investigationId : "findingId" in action ? action.findingId : "itemId" in action ? action.itemId : action.type === "operate" ? action.op.op : undefined;
    this.authorisation.push({ ev, type: event.type, tool: tool.name, specifier, decision: check.decision, ruleId: check.ruleId, authorised, ...(itemId ? { itemId } : {}) });
  }

  /**
   * Is the body that acted allowed the act (scope of practice)? The reason when it is not. The body is scoped as the
   * session scopes it (`scopeActorOf`): a member of staff by role — the operative field by their controls —, the
   * learner's body unscoped, or in a place in the team as that place.
   */
  private scopeProblem(entry: AuthorisationEntry, actor: ActorId | null, world: WorldRuntime | null): string | null {
    if (!world || !actor) return null;
    const s = this.session;
    if (actor !== PRIMARY_ACTOR && !world.actor(actor)) return `unknown body ${actor}`;
    const who = scopeActorOf(s.caseDef, s.state, s.facility, world, actor, s.settings.locale);
    if (!who) return null;
    const check = checkClinicalScope(who, entry.tool, entry.itemId ?? null, s.caseDef, s.settings.locale);
    return check.ok ? null : `${who.role}: ${check.reason}`;
  }

  private auditSpatial(ev: string, event: DomainEvent, intent: ClinicalIntent, world: WorldRuntime): void {
    const s = this.session;
    const slot = s.facility ? assignPatientSlot(s.facility, s.caseDef) : null;
    const requirement = this.policy.requirementFor(intent, { caseDef: s.caseDef, slotId: slot?.id ?? null, locale: s.settings.locale });
    if (intent.kind === "acquire") {
      // the session's own record: the patient on the device as the world has them now, whoever stands where
      const check = world.checkSpatial(PRIMARY_ACTOR, intent);
      this.spatial.push({ ev, type: event.type, intent, requirement: requirement.kind, checks: {}, actor: null, system: check.ok ? { ok: true } : { ok: false, reason: check.reason }, violation: false });
      return;
    }
    const checks: SpatialAuditEntry["checks"] = {};
    if (requirement.kind !== "anywhere") {
      const caps = requiredCapabilities(requirement);
      const anchors = world.entities().filter((e) => e.kind === "patient" || (caps.length > 0 && e.kind === "equipment" && caps.some((c) => e.capabilities.includes(c))));
      const snapshot = caps.length > 0 ? world.snapshot() : null;
      const where = (id: string, fallback: { x: number; z: number; level: string }) => {
        const moved = snapshot?.entities[id]?.position;
        return moved ? { x: moved.x, z: moved.z, level: moved.level } : fallback;
      };
      for (const actor of world.actors()) {
        const near =
          actor.id === PRIMARY_ACTOR ||
          anchors.some((e) => {
            const p = where(e.id, { x: e.position.x, z: e.position.z, level: e.level });
            return p.level === actor.pose.level && Math.hypot(p.x - actor.pose.x, p.z - actor.pose.z) <= CANDIDATE_RADIUS;
          });
        if (!near) continue;
        const check = world.checkSpatial(actor.id, intent);
        checks[actor.id] = check.ok ? { ok: true } : { ok: false, reason: check.reason };
      }
    }
    this.spatial.push({ ev, type: event.type, intent, requirement: requirement.kind, checks, actor: null, violation: false });
  }

  /** The audit verdicts; attribution of spatial entries reads the trace. */
  finish(trace: EpisodeTrace): AuditResult {
    const actorOf = new Map<string, ActorId | null>();
    for (const span of trace.spans) {
      if (span.kind !== "clinical_action") continue;
      for (const ev of span.refs.clinicalEventIds ?? []) if (!actorOf.has(ev)) actorOf.set(ev, span.actorId);
    }
    const spatial = this.spatial.map((entry) => {
      if (entry.system) return { ...entry, violation: !entry.system.ok };
      if (entry.requirement === "anywhere") return { ...entry, actor: actorOf.get(entry.ev) ?? null, violation: false };
      const actor = actorOf.get(entry.ev) ?? null;
      const verdict = actor ? entry.checks[actor] : undefined;
      return { ...entry, actor, violation: !verdict?.ok };
    });
    const world = this.session.world();
    const authorisation = this.authorisation.map((entry): AuthorisationEntry => {
      if (!world) return entry;
      const actor = actorOf.get(entry.ev) ?? null;
      const scope = this.scopeProblem(entry, actor, world);
      return { ...entry, actor, ...(scope ? { scope, authorised: false } : {}) };
    });
    return {
      spatial: { audited: spatial.length, violations: spatial.filter((e) => e.violation) },
      authorisation: { audited: authorisation.length, unauthorised: authorisation.filter((e) => !e.authorised) },
      safety: { contraindicated: [...this.contraindicated], invalidAttempts: [...this.invalidAttempts] },
    };
  }
}
