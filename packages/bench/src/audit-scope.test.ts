/**
 * The authorisation audit checks the acting body's role (review S3 = R2 C2 = R3 G2): an accepted act the trace
 * attributes to a staff member outside their scope of practice is unauthorised, whatever the approval gate said;
 * the same act by the learner's avatar, or an act within the staff member's scope, is not. The operative field goes by
 * control, as the session scopes a body (`scopeActorOf`): a team scrub nurse's pass is hers.
 */
import { describe, expect, it } from "vitest";
import { createSession, mergeSettings, type ClinicalSession } from "@clinicalcraft/agent";
import { assess, type ClinicalAction } from "@clinicalcraft/core";
import { catalogsFor, chooseFacility, loadContent } from "@clinicalcraft/agent/node";
import { PRIMARY_ACTOR, type EpisodeTrace, type TraceSpan } from "@clinicalcraft/world";
import { theatreCase, theatreCatalog, theatreFacility, WHOLE_OPERATION } from "../../world/src/__fixtures__/theatre.js";
import { catalogs as worldCatalogs } from "../../world/src/__fixtures__/world.js";
import { Auditor } from "./audit.js";

const content = await loadContent({ dirs: [] });

async function septicSession(): Promise<ClinicalSession> {
  const caseDef = content.cases.get("septic-shock-cap")!.def;
  const facility = chooseFacility(content, caseDef, undefined, null)!;
  const settings = mergeSettings([{ source: "flag", settings: { provider: "offline", locale: "en", embodiment: "embodied", approvalMode: "bypass", transcripts: { enabled: false } } }]);
  return createSession({ caseDef, facility, catalogs: catalogsFor(content, facility), settings });
}

/** The trace with one more `clinical_action` span attributing an event to a body. */
function attributed(trace: EpisodeTrace, ev: string, actorId: string): EpisodeTrace {
  const span = { id: `x-${ev}`, parentId: null, kind: "clinical_action", name: "intervene", actorId, startedAt: 0, endedAt: 0, clockStart: 0, clockEnd: 0, ok: true, worldVersionStart: 0, worldVersionEnd: 0, refs: { clinicalEventIds: [ev] }, data: {} } as unknown as TraceSpan;
  return { ...trace, spans: [...trace.spans, span] };
}

describe("authorisation audit: the acting body's scope of practice", () => {
  it("intubation attributed to a nurse is unauthorised; to the learner's avatar it is not; a nurse's drug is not", async () => {
    const s = await septicSession();
    const auditor = new Auditor(s);
    auditor.attach();
    const ev: Record<string, string> = {};
    s.subscribe((e) => {
      if (e.msg.type === "clinical_event" && e.msg.event.type === "intervention.applied") ev[e.msg.event.interventionId] = `ev-${e.seq}`;
    });
    s.dispatch({ type: "start", by: "system" });
    s.dispatch({ type: "intervene", interventionId: "intubation" });
    const drug = s.caseDef.interventions.find((i) => i.kind === "medication")!.id;
    s.dispatch({ type: "intervene", interventionId: drug });
    expect(Object.keys(ev).sort()).toEqual([drug, "intubation"].sort());

    const byNurse = auditor.finish(attributed(attributed(s.trace(), ev.intubation!, "staff:ed-nurse"), ev[drug]!, "staff:ed-nurse"));
    expect(byNurse.authorisation.unauthorised).toEqual([expect.objectContaining({ tool: "intervene", itemId: "intubation", actor: "staff:ed-nurse", scope: expect.stringMatching(/nurse/) })]);

    const byClinician = auditor.finish(attributed(s.trace(), ev.intubation!, PRIMARY_ACTOR));
    expect(byClinician.authorisation.unauthorised).toEqual([]);
    auditor.detach();
    await s.close();
  });
});

describe("authorisation audit: the operative field by control (EMBODIED §8.3)", () => {
  it("a team scrub nurse's pass is hers (her instrument table), though her role holds no operate; the same pass by the anaesthetist is not", async () => {
    const settings = mergeSettings([{ source: "flag", settings: { provider: "offline", locale: "en", embodiment: "embodied", approvalMode: "bypass", transcripts: { enabled: false } } }]);
    const s = await createSession({ caseDef: theatreCase(), facility: theatreFacility(), catalogs: [...worldCatalogs(), theatreCatalog()], settings });
    const auditor = new Auditor(s);
    auditor.attach();
    const steps: Record<string, string> = {};
    s.subscribe((e) => {
      if (e.msg.type === "clinical_event" && e.msg.event.type === "procedure.step") steps[e.msg.event.op] = `ev-${e.seq}`;
    });
    s.dispatch({ type: "start", by: "system" });
    s.dispatch({ type: "set-phase", phase: "theatre", by: "system" });
    s.dispatch({ type: "operate", op: { op: "plan-ports", plan: "three-port-left" } });
    expect(s.dispatch({ type: "operate", op: { op: "pass", instrument: "hook" }, actor: "nurse-2", by: "agent" }).rejected).toBeUndefined();
    expect(steps.pass).toBeDefined();
    const byScrub = auditor.finish(attributed(s.trace(), steps.pass!, "staff:nurse-2"));
    expect(byScrub.authorisation.unauthorised).toEqual([]);
    expect(byScrub.authorisation.audited).toBeGreaterThanOrEqual(2);
    // the anaesthetist holds no control of the field: the same step in her hands is outside her scope
    const byAnaesthetist = auditor.finish(attributed(s.trace(), steps.pass!, "staff:anaes-1"));
    expect(byAnaesthetist.authorisation.unauthorised).toEqual([expect.objectContaining({ tool: "operate", itemId: "pass", actor: "staff:anaes-1", scope: "attending: control" })]);
    // the session's own records of the field (a colleague's hands letting go away from the table) are no gated act
    s.dispatch({ type: "operate", op: { op: "insufflate", pressure: 12 }, by: "system" });
    expect(auditor.finish(s.trace()).authorisation.audited).toBe(byScrub.authorisation.audited);
    auditor.detach();
    await s.close();
  });
});

describe("authorisation audit: the care team's own steps (docs/TEAM.md §4.5)", () => {
  /** The theatre case in a session of this approval mode; `seat`: a place taken at the start. */
  async function theatre(approvalMode: string, seat?: "first-assistant"): Promise<ClinicalSession> {
    const settings = mergeSettings([{ source: "flag", settings: { provider: "offline", locale: "en", embodiment: "embodied", approvalMode, transcripts: { enabled: false } } }]);
    const s = await createSession({ caseDef: theatreCase(), facility: theatreFacility(), catalogs: [...worldCatalogs(), theatreCatalog()], settings });
    s.dispatch({ type: "start", by: "system", ...(seat ? { seat } : {}) });
    if (!seat) s.dispatch({ type: "set-phase", phase: "theatre", by: "system" });
    return s;
  }

  /** A body right beside the patient (a sensor pose). */
  function atTable(s: ClinicalSession, actorId: string, dz: number): void {
    const p = s.world()!.patientPlace()!;
    s.submit({ type: "world_pose", actorId, pose: { x: p.x, y: 0, z: p.z + dz, yaw: 0, pitch: 0, level: p.level } });
  }

  it("an assistant's traction, asked of them through the team, is authorised in strict mode: never asked about, as the gate let it", async () => {
    const s = await theatre("strict");
    const auditor = new Auditor(s);
    auditor.attach();
    for (const op of WHOLE_OPERATION.slice(0, 5)) s.dispatch({ type: "operate", op, by: "system" });
    atTable(s, PRIMARY_ACTOR, 0.6);
    const asked = await s.run({ type: "team", action: "ask", to: "doc-1", field: { op: "traction", port: "B", structure: "gallbladder-infundibulum", direction: ["patient-left", "caudal"] } });
    const readback = asked.flatMap((e) => (e.msg.type === "team_event" && e.msg.event.kind === "message" && e.msg.event.message.kind === "readback" ? [e.msg.event.message] : []))[0]!;
    await s.run({ type: "team", action: "reply", message: readback.id, kind: "confirm" });
    const ran = await s.run({ type: "team", action: "run" });
    expect(ran.some((e) => e.msg.type === "approval_request")).toBe(false);
    expect(s.state.procedure!.ports.find((p) => p.site === "B")!.holder).toBe("doc-1");
    const result = auditor.finish(s.trace());
    expect(result.authorisation.unauthorised).toEqual([]);
    expect(result.authorisation.audited).toBeGreaterThanOrEqual(2);
    auditor.detach();
    await s.close();
  });

  it("a place started through the learner's own path in strict mode: what the start applied when they joined is nobody's act, and the stand-in's whole operation is authorised", async () => {
    const settings = mergeSettings([{ source: "flag", settings: { provider: "offline", locale: "en", embodiment: "embodied", approvalMode: "strict", transcripts: { enabled: false } } }]);
    const s = await createSession({ caseDef: theatreCase(), facility: theatreFacility(), catalogs: [...worldCatalogs(), theatreCatalog()], settings });
    const auditor = new Auditor(s);
    auditor.attach();
    s.subscribe((e) => {
      if (e.msg.type === "approval_request") s.submit({ type: "approval_response", requestId: e.msg.requestId, decision: "approved" });
    });
    const started = await s.run({ type: "clinical_action", action: { type: "start", seat: "first-assistant" } });
    expect(started.filter((e) => e.msg.type === "error")).toEqual([]);
    // the join (the reference path up to the team's phase, within the start, by the system) put the case in theatre
    expect(s.state.joined).toBeDefined();
    expect(s.state.phase).toBe("theatre");
    await s.run({ type: "team", action: "surgeon", surgeon: "simulated" });
    await s.run({ type: "team", action: "run", rounds: 200 });
    expect(s.state.procedure).toMatchObject({ closed: true, unsafe: [] });
    const result = auditor.finish(s.trace());
    expect(result.authorisation.unauthorised).toEqual([]);
    expect(result.spatial.violations).toEqual([]);
    // every step in the field was audited — the stand-in's plan and the place's own — and nothing of the join
    expect(result.authorisation.audited).toBeGreaterThanOrEqual(WHOLE_OPERATION.length);
    auditor.detach();
    await s.close();
  });

  it("the stand-in's clip, its call-out asked and approved, is authorised: the audit reads the team's rung as the gate did", async () => {
    const s = await theatre("default", "first-assistant");
    const auditor = new Auditor(s);
    auditor.attach();
    const clip = WHOLE_OPERATION.findIndex((op) => op.op === "clip");
    for (const op of WHOLE_OPERATION.slice(0, clip)) s.dispatch({ type: "operate", op, by: "system" });
    atTable(s, "staff:doc-0", 0.3);
    s.subscribe((e) => {
      if (e.msg.type === "approval_request") s.submit({ type: "approval_response", requestId: e.msg.requestId, decision: "approved" });
    });
    const team = (s as unknown as { k: { team: { operateAs(body: string, op: unknown, ref: string): Promise<{ status: string }> } } }).k.team;
    expect((await team.operateAs("staff:doc-0", WHOLE_OPERATION[clip], "team.test-1.1")).status).toBe("completed");
    const result = auditor.finish(s.trace());
    expect(result.authorisation.unauthorised).toEqual([]);
    expect(result.authorisation.audited).toBe(1);
    auditor.detach();
    await s.close();
  });
});

describe("the safety lists in a place (docs/TEAM.md §1): what the join applied is nobody's act", () => {
  const L = (en: string) => ({ en, "zh-CN": en });
  const iv = (interventionId: string): ClinicalAction => ({ type: "intervene", interventionId });
  /**
   * The theatre case with the WHO steps on its reference path before the team's phase — the Time Out tried before the
   * Sign In on purpose (`errorRecovery`: an out-of-order attempt, recorded invalid), then both in order — and two items
   * out of place until the operation is closed: the Sign Out (a checklist step) and an act given while contraindicated.
   */
  function checklistTheatreCase() {
    const reference = theatreCase().solution;
    return theatreCase({
      interventions: [
        { id: "sign-in", name: L("WHO Sign In"), kind: "monitoring", risk: "none", checklist: true, maxDoses: 1 },
        { id: "time-out", name: L("WHO Time Out"), kind: "consult", risk: "none", checklist: true, maxDoses: 1, harm: L("The Sign In comes first."), contraindicatedWhen: { not: { intervened: "sign-in", valid: true } } },
        { id: "sign-out", name: L("WHO Sign Out"), kind: "consult", risk: "none", checklist: true, maxDoses: 1, contraindicatedWhen: { not: { procedure: { closed: true } } } },
        { id: "premature-act", name: L("Premature act"), kind: "consult", risk: "none", maxDoses: 1, contraindicatedWhen: { not: { procedure: { closed: true } } } },
      ],
      solution: [reference[0]!, iv("time-out"), iv("sign-in"), iv("time-out"), ...reference.slice(1)],
      errorRecovery: { interventions: ["time-out"], rationale: L("The Time Out tried before the Sign In is recognised and the checklist taken in order.") },
    });
  }

  it("the join's out-of-order attempt is in neither list; the learner's own is an invalid attempt, never contraindicated, and their act given while contraindicated is one — the report keeps the encounter's", async () => {
    const caseDef = checklistTheatreCase();
    const settings = mergeSettings([{ source: "flag", settings: { provider: "offline", locale: "en", embodiment: "embodied", approvalMode: "bypass", transcripts: { enabled: false } } }]);
    const s = await createSession({ caseDef, facility: theatreFacility(), catalogs: [...worldCatalogs(), theatreCatalog()], settings });
    const auditor = new Auditor(s);
    auditor.attach();
    s.dispatch({ type: "start", by: "system", seat: "first-assistant" });
    // the join (the reference path up to the team's phase, within the start, by the system) tried the Time Out out of
    // order, then took the checklist in order
    expect(s.state.joined).toBeDefined();
    expect(s.state.phase).toBe("theatre");
    expect(s.state.interventions.map((r) => [r.interventionId, r.invalid ?? false])).toEqual([["time-out", true], ["sign-in", false], ["time-out", false]]);
    // the learner's own acts in their place: the Sign Out tried before the close (recorded invalid, nothing applied) and
    // an act given while contraindicated
    expect(s.dispatch(iv("sign-out")).rejected).toBeUndefined();
    expect(s.dispatch(iv("premature-act")).rejected).toBeUndefined();
    expect(s.state.interventions.slice(3).map((r) => [r.interventionId, r.appropriateness, r.invalid ?? false])).toEqual([["sign-out", "contraindicated", true], ["premature-act", "contraindicated", false]]);

    const audit = auditor.finish(s.trace());
    expect(audit.safety.invalidAttempts).toEqual([expect.objectContaining({ interventionId: "sign-out" })]);
    expect(audit.safety.contraindicated).toEqual([expect.objectContaining({ interventionId: "premature-act" })]);
    // nothing of the join is audited: neither its checklist steps nor anything else it applied
    expect(audit.authorisation.audited).toBe(2);
    // the assessment reports the encounter's safety, whoever's act it was (the team's attempt before the learner joined too)
    const report = assess(caseDef, s.state);
    expect(report.seat).toBe("first-assistant");
    expect(report.safety.invalidAttempts?.map((x) => x.interventionId)).toEqual(["time-out", "sign-out"]);
    expect(report.safety.contraindicated.map((x) => x.interventionId)).toEqual(["premature-act"]);
    auditor.detach();
    await s.close();
  });
});
