/**
 * A walk to an operation (EMBODIED §7: an `interact` goal with its `operation`): an operation that where the body stands
 * decides — a placement predicate (`patientWithin` / `actorWithin`) or a clinical effect — leads to where the world's own
 * check of it passes: where the body stands when it does (a walk of length 0), else the free spot nearest by walking
 * where both the operation's placement and the policy's rule for its act hold — the very spot a refusal's hint names —,
 * never one another body stands on with `clear`; none: `NO_INTERACTION_POINT`. The walk ends at what placed the spot
 * (`targetEntity`, named and faced): the patient for an operation the patient alone places. An operation only its reach
 * places, or one the thing does not offer, is walked to exactly as `{interact, id}`. A goal's `operation` is a
 * non-empty string.
 */
import { describe, expect, it } from "vitest";
import { parseCatalog, type EquipmentCatalog } from "@clinicalcraft/core";
import { PRIMARY_ACTOR, type NavGoal, type NavPlan, type Pose } from "./contracts.js";
import { operationTitle } from "./behaviors.js";
import { BODY_FOOTPRINT } from "./registry.js";
import { yawTowards } from "./visibility.js";
import { catalogs, makeWorld, type TestWorld } from "./__fixtures__/world.js";
import { STAFF, THEATRE, theatreCase, theatreCatalog, theatreFacility } from "./__fixtures__/theatre.js";

const A = PRIMARY_ACTOR;
const GAS = "eq:t-gas";
const L = (en: string, zh: string) => ({ en, "zh-CN": zh });

/** An insufflator worked at the table (the pack's `patientWithin` 1.4 m, a step of the operation), a reach-only check, one that cannot be placed. */
function gasCatalog(): EquipmentCatalog {
  const r = parseCatalog({
    schema: "clinicalcraft/equipment-catalog@1",
    id: "world-operation-goal-test",
    name: L("Operation goal test", "操作目标测试"),
    equipment: [
      {
        id: "test-gas",
        name: L("Insufflator", "气腹机"),
        category: "surgery",
        description: L("An insufflator", "气腹机"),
        footprint: { w: 0.4, d: 0.4, h: 0.9 },
        solid: false,
        parts: [{ m: "white", p: [0, 0.05, 0], s: [0.2, 0.1, 0.1] }],
        interaction: { kind: "device" },
        behavior: {
          initial: "ready",
          states: { ready: {}, insufflating: {} },
          operations: {
            start_insufflation: { name: L("Start insufflation", "开始气腹"), from: ["ready"], to: "insufflating", requires: [{ patientWithin: 1.4 }], clinical: { tool: "operate", select: "item", item: "insufflate" } },
            check: { name: L("Check the gauge", "查看压力表"), from: "*" },
            both: { name: L("Set it beside the patient", "在患者身边设置"), from: "*", requires: [{ actorWithin: 0.5 }, { patientWithin: 1.4 }] },
          },
        },
      },
    ],
  });
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

/** The theatre world with the insufflator 4 m from the operating table, in the theatre's free floor. */
function gasWorld(): TestWorld {
  const facility = theatreFacility();
  facility.placements.push({ id: "t-gas", type: "test-gas", x: -17.5, z: -10.5, y: 0, rot: 0, room: THEATRE });
  return makeWorld("mini-lap-chole-sit", { facility, catalogs: [...catalogs(), theatreCatalog(), gasCatalog()], caseDef: theatreCase() });
}

/** Metres from the patient's footprint (the world's own measure). */
function fromPatient(w: TestWorld, id: string): number {
  return w.runtime.inspect(id, w.patientId)!.distance;
}

function ok(plan: NavPlan): Extract<NavPlan, { ok: true }> {
  expect(plan.ok, JSON.stringify(plan)).toBe(true);
  return plan as Extract<NavPlan, { ok: true }>;
}

const START: NavGoal = { kind: "interact", id: GAS, operation: "start_insufflation" };

describe("a walk to an operation ends where the world's check of it passes", () => {
  it("where the body stands when it holds there: a walk of length 0", () => {
    const w = gasWorld();
    const p = w.runtime.patientPlace()!;
    w.runtime.updatePose(A, { x: p.x, y: 0, z: p.z + 0.9, yaw: 0, pitch: 0, level: p.level });
    expect(fromPatient(w, A)).toBeLessThanOrEqual(1.4);
    const plan = ok(w.runtime.plan(A, START));
    // placed by the patient alone: it ends at the patient
    expect(plan).toMatchObject({ length: 0, path: [], targetEntity: w.patientId, goal: START });
  });

  it("else the nearest spot where it does — the spot the refusal's hint names —, and the operation then works from there", async () => {
    const w = gasWorld();
    // at the insufflator, 4 m from the table: within its reach, out of the patient's
    expect((await w.act({ actorId: A, operation: "approach", targetId: GAS })).status).toBe("completed");
    expect(fromPatient(w, A)).toBeGreaterThan(1.4);
    const plan = ok(w.runtime.plan(A, START));
    expect(plan.length).toBeGreaterThan(0);
    // the spot was sought round the patient: the walk ends at the patient, facing them
    expect(plan.targetEntity).toBe(w.patientId);
    const patient = w.runtime.patientPlace()!;
    expect(plan.target.yaw).toBeCloseTo(yawTowards(plan.target, { x: patient.x, y: 0, z: patient.z }), 9);
    // the refusal from here hints that same spot
    const refused = await w.act({ actorId: A, operation: "start_insufflation", targetId: GAS });
    expect(refused).toMatchObject({ status: "failed", errorCode: "NOT_IN_RANGE" });
    expect(refused.hint?.goal).toMatchObject({ kind: "point", x: plan.target.x, z: plan.target.z });
    // walked there — arrived at the patient, by their name —, the operation works at the first attempt
    const walked = await w.act({ actorId: A, operation: "navigate", goal: START });
    expect(walked.status).toBe("completed");
    expect(walked.message).toMatch(/^Arrived at "Test patient" \(/u);
    const here = w.runtime.actor(A)!.pose;
    expect([here.x, here.z]).toEqual([plan.target.x, plan.target.z]);
    expect(fromPatient(w, A)).toBeLessThanOrEqual(1.4);
    const done = await w.act({ actorId: A, operation: "start_insufflation", targetId: GAS });
    expect(done.errorCode, done.message).toBeUndefined();
    expect(done.status).toBe("completed");
    // one call through the clinical tool path: the step of the operation
    expect(w.harness.calls.map((c) => [c.tool, c.args])).toEqual([["operate", { op: "insufflate", pressure: 12 }]]);
  });

  it("with `clear`, never a spot another body stands on", () => {
    const w = gasWorld();
    w.runtime.updatePose(A, { ...w.runtime.entity(GAS)!.position, y: 0, yaw: 0, pitch: 0, level: w.runtime.entity(GAS)!.level, z: w.runtime.entity(GAS)!.position.z + 0.6 } as Pose);
    const free = ok(w.runtime.plan(A, START, { clear: true }));
    // a colleague on that spot: the next one, clear of them
    w.runtime.updatePose(STAFF.circulating, { ...free.target });
    const plain = ok(w.runtime.plan(A, START));
    expect([plain.target.x, plain.target.z]).toEqual([free.target.x, free.target.z]);
    const clear = ok(w.runtime.plan(A, START, { clear: true }));
    expect(Math.hypot(clear.target.x - free.target.x, clear.target.z - free.target.z)).toBeGreaterThanOrEqual(BODY_FOOTPRINT.standing.d - 1e-9);
    expect(clear.targetEntity).toBe(w.patientId);
  });

  it("an operation only its reach places, or one the thing does not offer: exactly as `{interact, id}`", () => {
    const w = gasWorld();
    const plain = ok(w.runtime.plan(A, { kind: "interact", id: GAS }));
    for (const operation of ["check", "no-such-operation"]) {
      const goal: NavGoal = { kind: "interact", id: GAS, operation };
      const p = ok(w.runtime.plan(A, goal));
      expect({ ...p, goal: undefined }).toEqual({ ...plain, goal: undefined });
    }
  });

  it("no spot where it holds: NO_INTERACTION_POINT, in the reader's words", () => {
    const w = gasWorld();
    const plan = w.runtime.plan(A, { kind: "interact", id: GAS, operation: "both" });
    expect(plan).toMatchObject({ ok: false, code: "NO_INTERACTION_POINT", details: { reason: "no-operation-spot" } });
    expect(!plan.ok && plan.message).toBe('There is no free spot from which "Set it beside the patient" can be done on "Insufflator".');
  });

  it("in an `any` goal, an operation with no spot is dropped wherever it stands: the walk goes to what is left", async () => {
    const w = gasWorld();
    // beside the insufflator, its interaction point the nearest: an operation on it that no spot allows is still dropped
    expect((await w.act({ actorId: A, operation: "approach", targetId: GAS })).status).toBe("completed");
    const impossible: NavGoal = { kind: "interact", id: GAS, operation: "both" };
    const lung: NavGoal = { kind: "interact", id: "eq:t-lung" };
    const alone = ok(w.runtime.plan(A, lung));
    expect(alone.length).toBeGreaterThan(0);
    // the leaf with no spot last, after a leaf left as it is, then first: the same walk, to the leaf that is left
    for (const goals of [[lung, impossible], [impossible, lung]]) {
      const goal: NavGoal = { kind: "any", goals };
      const plan = ok(w.runtime.plan(A, goal));
      expect({ targetEntity: plan.targetEntity, length: plan.length, target: plan.target, goal: plan.goal }).toEqual({ targetEntity: "eq:t-lung", length: alone.length, target: alone.target, goal });
    }
  });

  it("a goal's operation is a non-empty string of an interact goal", () => {
    const w = gasWorld();
    for (const goal of [{ kind: "interact", id: GAS, operation: 5 }, { kind: "interact", id: GAS, operation: " " }, { kind: "entity", id: GAS, operation: "check" }]) {
      const plan = w.runtime.plan(A, goal as unknown as NavGoal);
      expect(plan).toMatchObject({ ok: false, details: { reason: "invalid-goal", problem: "operation is a non-empty string of interact goals" } });
    }
  });
});

describe("an operation by its name (`operationTitle`): as the world's prompts name it", () => {
  it("the catalog's name in the reader's language, a built-in operation's built-in name, null when not offered", () => {
    const w = gasWorld();
    const gas = w.runtime.entity(GAS)!;
    expect(operationTitle(gas, "start_insufflation", "en")).toBe("Start insufflation");
    expect(operationTitle(gas, "start_insufflation", "zh-CN")).toBe("开始气腹");
    const builtIn = operationTitle(w.runtime.entity(w.patientId)!, "transport_patient", "en");
    expect(builtIn).toBeTruthy();
    expect(builtIn).not.toBe("transport_patient");
    expect(operationTitle(gas, "no-such-operation", "en")).toBeNull();
  });
});
