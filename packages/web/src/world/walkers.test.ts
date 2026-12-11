import { Group } from "three";
import { describe, expect, it } from "vitest";
import { StaffWalkers } from "./walkers.js";
import { STAFF_RIDE_SECONDS, STAFF_SPEED } from "./embodiment.js";
import { Doors } from "./doors.js";
import { buildPerson } from "./npc.js";
import { boxCollider } from "./physics.js";
import type { DoorRecord, NpcRecord } from "./context.js";
import type { VoxelWorld } from "./voxel-world.js";

function fixture(pushing = false) {
  const upper = new Group();
  const walker = new StaffWalkers({
    levelRoot: () => upper, elevation: (level) => level === "up" ? 4 : 0,
    post: () => null, connectorKind: () => "elevator", pushing: () => pushing,
    doors: () => [], setDoorOpen() {}, doorwayOccupied: () => false, markShadows() {},
    addBody: (x, z, y) => boxCollider(x, y + 0.9, z, 0.5, 1.8, 0.5), removeCollider() {},
  });
  const rig = buildPerson({}, { posture: "standing" });
  const n = { id: "nurse", rig, x: 0, z: 0, rot: 0, level: "ground" } as NpcRecord;
  return { walker, upper, n, rig };
}

describe("staff and portable equipment", () => {
  it("turns before moving backwards on the route and restores the feet on cancellation", async () => {
    const { walker, n, rig } = fixture(true);
    const abort = new AbortController();
    const result = walker.start(n, [{ x: 0, z: -5, level: "ground" }], { signal: abort.signal });
    walker.update(0.1);
    expect(n.z).toBe(0);
    expect(Math.abs(rig.root.rotation.y)).toBeCloseTo(0.26);
    for (let i = 0; i < 14; i++) walker.update(0.1);
    expect(n.z).toBeLessThan(-0.4);
    expect(rig.walk!.stride.weight).toBeGreaterThan(0);
    abort.abort();
    expect((await result).arrived).toBe(false);
    expect(rig.walk!.stride.weight).toBe(0);
    expect(n.collider).toBeDefined();
  });

  it("spends only the leftover fraction of an elevator frame walking on the new floor", async () => {
    const { walker, upper, n, rig } = fixture();
    const done = walker.start(n, [
      { x: 0, z: 0, level: "up", via: "connector:lift" },
      { x: 0, z: 2, level: "up" },
    ]);
    walker.update(0.05);
    expect(rig.root.visible).toBe(false);
    walker.update(STAFF_RIDE_SECONDS - 0.1);
    expect(walker.riding(n.id)).toBe(true);
    walker.update(0.1);
    expect(rig.root.parent).toBe(upper);
    expect(rig.root.position.y).toBe(4);
    expect(n.z).toBeCloseTo(STAFF_SPEED * 0.05);
    for (let i = 0; i < 20; i++) walker.update(0.1);
    expect((await done).arrived).toBe(true);
    expect(rig.walk!.stride.weight).toBe(0);
  });

  it("keeps a doorway open until the trailing end of a bed has passed", () => {
    const bed = { id: "bed", level: "ground", hidden: false, x: 0, z: 1.1 };
    const ctx = { npcs: new Map(), portables: new Map([[bed.id, bed]]), placements: new Map([[bed.id, { solid: true, w: 1, d: 2.2 }]]) };
    const doors = new Doors({ ctx, player: { x: 0, z: 3 }, levels: { multi: false } } as unknown as VoxelWorld);
    const door = { level: "ground", area: { minX: -1, maxX: 1, minZ: -0.1, maxZ: 0.1 } } as DoorRecord;
    expect(doors.doorwayOccupied(door, null)).toBe(true);
    bed.hidden = true;
    expect(doors.doorwayOccupied(door, null)).toBe(false);
    bed.hidden = false;
    bed.z = 1.21;
    expect(doors.doorwayOccupied(door, null)).toBe(false);
  });
});
