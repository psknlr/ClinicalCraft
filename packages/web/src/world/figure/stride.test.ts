import { describe, expect, it } from "vitest";
import { buildPerson, uniformOf } from "../npc.js";
import { frameOf, skeletonOf } from "./anatomy.js";
import { Stride, type Joint } from "./stride.js";
import type { V3 } from "./sculpt.js";

function at(joint: Joint, [, y, z]: V3) {
  return [y * joint.c - z * joint.s + joint.y, y * joint.s + z * joint.c + joint.z];
}

describe("articulated gait", () => {
  it.each(["adult", "teen", "child"] as const)("keeps the %s knee and ankle joined, plants the supporting foot and clears the swinging toe", (size) => {
    const leg = skeletonOf("standing", frameOf("average", size, 0.5), 0).legs[0];
    const gait = new Stride(leg);
    gait.advance(2 * gait.step, 1, Infinity);
    const start = gait.legs[0].forward;
    let maxLift = 0;
    for (let i = 1; i < 100; i++) {
      gait.advance(gait.step / 100, 0.005, Infinity);
      const [stance, swing] = gait.legs;
      expect(stance.forward + gait.step * i / 100).toBeCloseTo(start, 7);
      expect(stance.clearance).toBe(0);
      expect(swing.clearance).toBeGreaterThan(0);
      maxLift = Math.max(maxLift, swing.clearance);
      for (const foot of gait.legs) {
        for (const axis of [0, 1]) {
          expect(at(foot.thigh, leg.mid)[axis]).toBeCloseTo(at(foot.shin, leg.mid)[axis], 7);
          expect(at(foot.shin, leg.end)[axis]).toBeCloseTo(at(foot.shoe, leg.end)[axis], 7);
        }
        for (const offset of [-0.1, 0.22]) {
          const ground = at(foot.shoe, [0, 0, leg.end[2] + offset])[0] - gait.drop;
          expect(ground).toBeGreaterThanOrEqual(-1e-6);
        }
      }
    }
    expect(maxLift).toBeGreaterThan(0.07);
  });

  it("uses the same phase across frame rates and rolls to a stop", () => {
    const leg = skeletonOf("standing", frameOf("average", "adult", 0.5), 0).legs[0];
    const run = (hz: number) => {
      const gait = new Stride(leg);
      for (let i = 0; i < hz; i++) gait.advance(1.48 / hz, 1 / hz, Infinity);
      return gait;
    };
    const gait = run(30);
    expect(gait.phase).toBeCloseTo(run(144).phase, 8);
    gait.advance(0, 0.05, Infinity);
    expect(gait.weight).toBeGreaterThan(0);
    gait.advance(0, 0.15, Infinity);
    expect(gait.weight).toBe(0);
    expect(gait.drop).toBe(0);
  });

  it("restores merged positions and normals byte for byte, including a coat, with no new meshes", () => {
    const rig = buildPerson({}, { posture: "standing", wear: uniformOf("attending").wear });
    const parts = rig.body.children.slice();
    const arrays = () => rig.body.children.flatMap((child) => {
      if (!("geometry" in child && child.userData.figure)) return [];
      const g = (child as typeof rig.torso).geometry;
      return ["position", "normal"].map((name) => g.getAttribute(name).array.slice());
    });
    const rest = arrays();
    rig.walk!.advance(0.54, 0.05);
    const moving = arrays();
    for (let i = 0; i < rest.length; i++) {
      expect(moving[i].some((n, j) => n !== rest[i][j])).toBe(true);
      expect(moving[i].every(Number.isFinite)).toBe(true);
    }
    rig.walk!.rest();
    expect(rig.body.position.y).toBe(0);
    expect(parts).toEqual(rig.body.children);
    arrays().forEach((a, i) => expect(a.every((n, j) => n === rest[i][j])).toBe(true));
  });

  it("does not animate the arms of a scrubbed surgeon, or assign legs to a lying patient", () => {
    const rig = buildPerson({}, { posture: "standing", wear: uniformOf("attending", "surgeon").wear });
    const limbs = rig.body.children[0] as typeof rig.torso;
    const pos = limbs.geometry.getAttribute("position");
    const rest = pos.array.slice();
    rig.walk!.advance(0.6, 0.03);
    for (let i = 0; i < pos.count; i++) if (rest[i * 3 + 1] > 1) expect(pos.getZ(i)).toBe(rest[i * 3 + 2]);
    expect(buildPerson({}, { posture: "lying" }).walk).toBeUndefined();
  });
});
