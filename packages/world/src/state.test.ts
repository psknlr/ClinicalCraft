import { describe, expect, it } from "vitest";
import { buildCollisionModel } from "./collision.js";
import { PRIMARY_ACTOR, type PatientPlaceState, type Pose, type WorldActionResult, type WorldEvent } from "./contracts.js";
import { buildRegistry } from "./registry.js";
import { WorldStateStore, canonical, spawnPose } from "./state.js";
import { loadFacility } from "./__fixtures__/content.js";
import { catalogs, counters, loadCase } from "./__fixtures__/world.js";

const f = loadFacility("general-hospital");
const registry = buildRegistry(f, catalogs(), { caseDef: loadCase("stemi-inferior-rv"), slotId: "resus-1", locale: "en" }, buildCollisionModel(f, catalogs(), {}));
const store = (extra: Partial<ConstructorParameters<typeof WorldStateStore>[0]> = {}) => new WorldStateStore({ facility: f, registry, newId: counters().newId, ...extra });
const doorId = buildCollisionModel(f, catalogs(), {}).doors[0]!.id;

describe("WorldStateStore: actors", () => {
  it("spawns the primary actor at the facility spawn and every staff member at their post", () => {
    const s = store();
    const me = s.actor(PRIMARY_ACTOR)!;
    expect(me).toMatchObject({ role: "clinician", controller: "agent", pose: spawnPose(f), task: null, holding: [], seen: [], handsCleanUntil: null });
    expect(s.actors().map((a) => a.id)).toEqual([PRIMARY_ACTOR, ...f.staff.map((st) => `staff:${st.id}`)].sort());
    const nurse = s.actor("staff:ed-nurse")!;
    expect(nurse).toMatchObject({ role: "nurse", controller: "npc", room: "ed-station", pose: { x: 21, z: -9.4, level: "L0" } });
  });

  it("a spawn option replaces the facility spawn and rejects an unknown floor", () => {
    const at: Pose = { x: 30, y: 0, z: -15, yaw: 1, pitch: 0, level: "L0" };
    expect(store({ spawn: at }).actor(PRIMARY_ACTOR)).toMatchObject({ pose: at, room: "ed-resus" });
    expect(() => store({ spawn: { ...at, level: "L999" } })).toThrow(/initial spawn: unknown level "L999"/);
  });
});

describe("WorldStateStore: reference validation", () => {
  const patientId = "patient:resus-1";
  const patientPlace: PatientPlaceState = {
    slot: "resus-1",
    provider: null,
    home: { slot: "resus-1", provider: null },
    spot: null,
    posture: null,
    trolley: null,
    support: null,
  };

  it("rejects unknown levels before mutating actor poses or obstacles", () => {
    const s = store();
    const version = s.version;
    const pose: Pose = { x: 30, y: 0, z: -15, yaw: 1, pitch: 0, level: "L999" };
    expect(() => s.setActorPose(PRIMARY_ACTOR, pose)).toThrow(/actor "actor:clinician" pose: unknown level "L999"/);
    expect(() => s.sensorPose(PRIMARY_ACTOR, pose)).toThrow(/actor "actor:clinician" pose: unknown level "L999"/);
    expect(() => s.patchEntity("eq:resus1-ecg", { position: { x: 1, y: 0, z: 2, level: "L999" } })).toThrow(/unknown level "L999"/);
    expect(() => s.patchEntity("eq:resus1-ecg", { position: { x: Number.NaN, y: 0, z: 2, level: "L0" } })).toThrow(/position coordinates and rotation must be finite/);
    expect(() => s.patchEntity("eq:resus1-ecg", { position: { y: 0, z: 2, level: "L0" } as never })).toThrow(/position coordinates and rotation must be finite/);
    const obstacle = { id: "ghost-floor", level: "L999", rect: { x: 0, z: 0, w: 1, d: 1 }, label: { en: "Ghost floor", "zh-CN": "幽灵楼层" } };
    expect(() => s.setObstacle(obstacle, true)).toThrow(/setObstacle "ghost-floor": unknown level "L999"/);
    expect(s.version).toBe(version);
    expect(s.obstacles()).toEqual([]);
    expect(s.actor(PRIMARY_ACTOR)!.pose.level).toBe("L0");
  });

  it("accepts door state only on a registered door; an uninitialised door remains at the closed default", () => {
    const s = store();
    expect(registry.entity(doorId)?.kind).toBe("door");
    expect(s.doorState(doorId)).toBeNull();
    expect(() => s.patchEntity("eq:resus1-ecg", { door: { open: false, locked: true } })).toThrow(/unknown door "eq:resus1-ecg"/);
    s.patchEntity(doorId, { door: { open: false, locked: true } });
    expect(s.doorState(doorId)).toEqual({ open: false, locked: true });
  });

  it("validates patient entity, slot, provider and spot-floor references", () => {
    const s = store();
    s.patchEntity(patientId, { patient: patientPlace });
    expect(s.entity(patientId)?.patient).toEqual(patientPlace);
    expect(() => s.patchEntity(patientId, { patient: { ...patientPlace, slot: "ghost-slot" } })).toThrow(/unknown patient slot "ghost-slot"/);
    expect(() => s.patchEntity(patientId, { patient: { ...patientPlace, provider: "eq:ghost" } })).toThrow(/unknown equipment "eq:ghost"/);
    expect(() => s.patchEntity(patientId, { patient: { ...patientPlace, spot: { level: "L999", x: 0, z: 0, rot: 0 } } })).toThrow(/unknown level "L999"/);
    expect(() => s.patchEntity(patientId, { patient: { ...patientPlace, spot: { level: "L0", x: Number.POSITIVE_INFINITY, z: 0, rot: 0 } } })).toThrow(/position coordinates and rotation must be finite/);
    expect(() => s.patchEntity(patientId, { patient: { ...patientPlace, escort: "actor:ghost" } })).toThrow(/unknown actor "actor:ghost"/);
    expect(() => s.patchEntity(patientId, {
      patient: {
        ...patientPlace,
        legs: [{
          by: PRIMARY_ACTOR,
          role: "clinician",
          from: { slot: "resus-1", provider: null, room: "ed-resus" },
          to: { slot: null, provider: null, room: "ghost-room" },
          departedAt: 0,
          arrivedAt: 1,
          monitor: null,
          status: "arrived",
          kind: "transport",
          mode: "bed",
          vehicle: null,
          distance: 1,
          receivedBy: null,
          receivedRole: null,
        }],
      },
    })).toThrow(/unknown room "room:ghost-room"/);
    expect(() => s.patchEntity("patient:ghost-slot", { patient: patientPlace })).toThrow(/unknown patient entity "patient:ghost-slot"/);
    expect(s.entity(patientId)?.patient).toEqual(patientPlace);
  });

  it("rejects invalid actor, entity and obstacle references while restoring a snapshot", () => {
    const actorSnapshot = store().snapshot();
    actorSnapshot.actors[0]!.pose.level = "L999";
    expect(() => store({ snapshot: actorSnapshot })).toThrow(/world snapshot actor .*unknown level "L999"/);

    const entitySnapshot = store().snapshot();
    entitySnapshot.entities["eq:resus1-ecg"] = { version: 1, position: { x: 1, y: 0, z: 2, level: "L999" } };
    expect(() => store({ snapshot: entitySnapshot })).toThrow(/world snapshot entity "eq:resus1-ecg".*unknown level "L999"/);

    const actorMemorySnapshot = store().snapshot();
    actorMemorySnapshot.actors[0]!.lastSeen = {
      "eq:resus1-ecg": { level: "L0", x: 0, y: 0, z: 0, toldBy: "actor:ghost" },
    };
    expect(() => store({ snapshot: actorMemorySnapshot })).toThrow(/unknown actor "actor:ghost"/);

    const validActorMemorySnapshot = store().snapshot();
    validActorMemorySnapshot.actors[0]!.lastSeen = {
      "eq:resus1-ecg": { level: "L0", x: 0, y: 0, z: 0, toldBy: validActorMemorySnapshot.actors[1]!.id },
    };
    expect(() => store({ snapshot: validActorMemorySnapshot })).not.toThrow();

    const invalidMemoryPositionSnapshot = store().snapshot();
    invalidMemoryPositionSnapshot.actors[0]!.lastSeen = {
      "eq:resus1-ecg": { level: "L0", x: Number.NaN, y: 0, z: 0 },
    };
    expect(() => store({ snapshot: invalidMemoryPositionSnapshot })).toThrow(/position coordinates and rotation must be finite/);

    const doorSnapshot = store().snapshot();
    doorSnapshot.entities["eq:resus1-ecg"] = { version: 1, door: { open: false, locked: false } };
    expect(() => store({ snapshot: doorSnapshot })).toThrow(/unknown door "eq:resus1-ecg"/);

    const obstacleSnapshot = store().snapshot();
    obstacleSnapshot.obstacles.push({ id: "ghost-floor", level: "L999", rect: { x: 0, z: 0, w: 1, d: 1 }, label: { en: "Ghost floor", "zh-CN": "幽灵楼层" } });
    expect(() => store({ snapshot: obstacleSnapshot })).toThrow(/world snapshot obstacle "ghost-floor": unknown level "L999"/);

    const patientStore = store();
    patientStore.patchEntity(patientId, { patient: patientPlace });
    const patientSnapshot = patientStore.snapshot();
    patientSnapshot.entities[patientId]!.patient!.home.slot = "ghost-slot";
    expect(() => store({ snapshot: patientSnapshot })).toThrow(/unknown patient slot "ghost-slot"/);
  });
});

describe("WorldStateStore: versions (EMBODIED R4)", () => {
  it("a committed pose bumps the global version and the actor's own version only", () => {
    const s = store();
    expect(s.version).toBe(0);
    expect(s.entityVersion(PRIMARY_ACTOR)).toBe(0);
    s.setActorPose(PRIMARY_ACTOR, { x: 0, y: 0, z: 20, yaw: 0, pitch: 0, level: "L0" });
    expect(s.version).toBe(1);
    expect(s.entityVersion(PRIMARY_ACTOR)).toBe(1);
    expect(s.entityVersion("eq:resus1-ecg")).toBe(0);
  });

  it("a sensor update bumps only the actor's version — never the global one, never another entity", () => {
    const s = store();
    s.patchEntity("eq:resus1-ecg", { state: "prepared" });
    const before = { global: s.version, device: s.entityVersion("eq:resus1-ecg") };
    const r = s.sensorPose(PRIMARY_ACTOR, { x: 31, y: 0, z: -15, yaw: 0, pitch: 0, level: "L0" });
    expect(r).toEqual({ roomChanged: true, room: "ed-resus" });
    expect(s.version).toBe(before.global);
    expect(s.entityVersion("eq:resus1-ecg")).toBe(before.device);
    expect(s.entityVersion(PRIMARY_ACTOR)).toBe(1);
    expect(s.actor(PRIMARY_ACTOR)!.room).toBe("ed-resus");
  });

  it("entity patches bump that entity; undefined members are removed; memory, tasks and events bump nothing", () => {
    const s = store();
    s.patchEntity("eq:resus1-ecg", { state: "prepared", reservedBy: PRIMARY_ACTOR });
    s.patchEntity("eq:resus1-ecg", { reservedBy: undefined });
    expect(s.entity("eq:resus1-ecg")).toEqual({ version: 2, state: "prepared" });
    expect(s.version).toBe(2);
    expect(s.remember(PRIMARY_ACTOR, ["eq:b", "eq:a", "eq:a", PRIMARY_ACTOR])).toEqual(["eq:a", "eq:b"]);
    expect(s.remember(PRIMARY_ACTOR, ["eq:a"])).toEqual([]);
    expect(s.actor(PRIMARY_ACTOR)!.seen).toEqual(["eq:a", "eq:b"]);
    s.setTask(PRIMARY_ACTOR, { id: "x", kind: "navigate", label: "go", startedAt: 1 });
    s.emit({ type: "hygiene", actorId: PRIMARY_ACTOR, until: 30 });
    expect(s.version).toBe(2);
    expect(s.entityVersion(PRIMARY_ACTOR)).toBe(0);
  });
});

describe("WorldStateStore: WorldDynamics", () => {
  it("doors, obstacles, displaced and removed entities, actor poses", () => {
    const s = store();
    expect(s.doorState("door:x")).toBeNull();
    expect(s.doorState(doorId)).toBeNull();
    expect(() => s.patchEntity("door:x", { door: { open: false, locked: true } })).toThrow(/unknown door "door:x"/);
    s.patchEntity(doorId, { door: { open: false, locked: true } });
    expect(s.doorState(doorId)).toEqual({ open: false, locked: true });
    const wet = { id: "wet", level: "L0", rect: { x: 0, z: 0, w: 2, d: 1 }, label: { "zh-CN": "湿滑", en: "Wet" } };
    expect(s.setObstacle(wet, true)).toBe(true);
    expect(s.obstacles()).toEqual([wet]);
    expect(s.setObstacle(wet, false)).toBe(true);
    expect(s.setObstacle(wet, false)).toBe(false);
    s.patchEntity("eq:resus1-ecg", { position: { x: 1, y: 0, z: 2, level: "L0" } });
    s.patchEntity("eq:b-item", { heldBy: PRIMARY_ACTOR });
    s.patchEntity("eq:a-cart", { position: { x: 5, y: 0, z: 5, level: "L0" } });
    expect(s.displaced().map((d) => d.id)).toEqual(["eq:a-cart", "eq:resus1-ecg"]);
    expect(s.removed()).toEqual(["eq:b-item"]);
    expect(s.actorPose("staff:lab-tech")).toMatchObject({ x: 9.5, z: -10 });
    expect(s.actorPose("nobody")).toBeNull();
  });
});

describe("WorldStateStore: events and idempotency window", () => {
  it("events get ids from newId, listeners see the version after the change, the log is bounded", () => {
    const s = store({ maxEvents: 3 });
    const seen: [WorldEvent["type"], number][] = [];
    const off = s.subscribe((e, v) => seen.push([e.type, v]));
    s.setHands(PRIMARY_ACTOR, 30);
    const e = s.emit({ type: "hygiene", actorId: PRIMARY_ACTOR, until: 30 });
    expect(e.id).toMatch(/^id-\d+$/);
    expect(seen).toEqual([["hygiene", 1]]);
    off();
    for (let i = 0; i < 5; i++) s.emit({ type: "hygiene", actorId: PRIMARY_ACTOR, until: i });
    expect(seen).toHaveLength(1);
    expect(s.recentEvents(10)).toHaveLength(3);
    // a throwing listener never breaks the world
    s.subscribe(() => {
      throw new Error("boom");
    });
    expect(() => s.emit({ type: "hygiene", actorId: PRIMARY_ACTOR, until: 1 })).not.toThrow();
  });

  it("keeps the last results by action id", () => {
    const s = store({ maxResults: 2 });
    const r = (id: string): WorldActionResult => ({ actionId: id, status: "completed", message: "", worldVersion: 0, events: [] });
    s.recordResult(r("a"));
    s.recordResult(r("b"));
    s.recordResult(r("c"));
    expect(s.result("a")).toBeNull();
    expect(s.result("c")).toMatchObject({ actionId: "c" });
  });
});

describe("WorldStateStore: snapshots", () => {
  const busy = () => {
    const s = store();
    s.setActorPose(PRIMARY_ACTOR, { x: 31, y: 0, z: -15.4, yaw: 0.5, pitch: 0, level: "L0" });
    s.patchEntity("eq:resus1-ecg", { state: "prepared", reservedBy: PRIMARY_ACTOR, data: { z: 1, a: [2, 1] } });
    s.patchEntity(doorId, { door: { open: true, locked: false } });
    s.setObstacle({ id: "wet", level: "L0", rect: { x: 1, z: 2, w: 3, d: 4 }, label: { "zh-CN": "湿", en: "Wet" } }, true);
    s.remember("staff:ed-nurse", ["eq:x"]);
    s.setHands(PRIMARY_ACTOR, 42);
    s.recordResult({ actionId: "a1", status: "completed", message: "ok", worldVersion: s.version, events: [] });
    return s;
  };

  it("are canonical JSON: sorted keys at every level, actors by id", () => {
    const snap = busy().snapshot();
    const keys = (o: object) => Object.keys(o);
    expect(keys(snap)).toEqual([...keys(snap)].sort());
    expect(keys(snap.entities)).toEqual([...keys(snap.entities)].sort());
    expect(keys(snap.entities["eq:resus1-ecg"])).toEqual(["data", "reservedBy", "state", "version"]);
    expect(keys(snap.entities["eq:resus1-ecg"].data!)).toEqual(["a", "z"]);
    expect(snap.actors.map((a) => a.id)).toEqual([...snap.actors.map((a) => a.id)].sort());
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap);
    expect(canonical({ b: 1, a: { d: undefined, c: [{ y: 1, x: 2 }] } })).toEqual({ a: { c: [{ x: 2, y: 1 }] }, b: 1 });
  });

  it("restore → snapshot is the identity; the same history gives the same bytes", () => {
    const snap = busy().snapshot();
    const restored = store({ snapshot: snap });
    expect(JSON.stringify(restored.snapshot())).toBe(JSON.stringify(snap));
    expect(restored.version).toBe(snap.version);
    expect(restored.result("a1")).toMatchObject({ actionId: "a1" });
    expect(restored.remembers("staff:ed-nurse", "eq:x")).toBe(true);
    expect(JSON.stringify(busy().snapshot())).toBe(JSON.stringify(snap));
  });

  it("refuses a snapshot of another facility or format", () => {
    const snap = busy().snapshot();
    expect(() => store({ snapshot: { ...snap, facilityId: "clinic-v4" } })).toThrow(/clinic-v4/);
    expect(() => store({ snapshot: { ...snap, format: "x" as never } })).toThrow(/format/);
  });
});
