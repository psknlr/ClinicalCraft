import { Group, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";
import { Footfalls, Locomotion } from "./motion.js";
import { visibleInWorld } from "./interaction.js";

describe("footfall clock", () => {
  it("keeps the step count independent of frame rate and settles when blocked", () => {
    for (const hz of [20, 60, 144]) {
      const steps = new Footfalls();
      let count = 0;
      for (let i = 0; i < hz; i++) if (steps.update(1.55 / hz, 1 / hz, false, 0)) count++;
      expect(count).toBe(2);
      for (let i = 0; i < hz; i++) expect(steps.update(0, 1 / hz, false, 0)).toBe(false);
      expect(steps.eye).toBeCloseTo(0, 6);
      expect(steps.sway).toBeCloseTo(0, 6);
    }
  });

  it("absorbs a landing once and does not bounce on a stair", () => {
    const steps = new Footfalls();
    expect(steps.update(0, 0.05, false, 0.6)).toBe(false);
    expect(steps.eye).toBe(0);
    expect(steps.update(0, 0.05, false, 8)).toBe(true);
    expect(steps.eye).toBeLessThan(-0.02);
    expect(steps.eye).toBeGreaterThan(-0.05);
    for (let i = 0; i < 40; i++) expect(steps.update(0, 0.05, false, 0)).toBe(false);
    expect(steps.eye).toBeCloseTo(0, 6);
  });
});

it("can aim at an invisible proxy material only when the equipment itself is visible", () => {
  const parent = new Group(), inner = new Group(), proxy = new Mesh(undefined, new MeshBasicMaterial({ visible: false }));
  parent.add(inner);
  inner.add(proxy);
  expect(visibleInWorld(proxy)).toBe(true);
  parent.visible = false;
  expect(visibleInWorld(proxy)).toBe(false);
});

describe("manual momentum", () => {
  const input = { forward: 1, side: 0, yaw: 0, sprint: false, speedLimit: 1.55, jump: false };
  it("accelerates then brakes over the same distance at different frame rates", () => {
    for (const hz of [20, 60, 144]) {
      const walk = new Locomotion();
      let distance = 0;
      for (let i = 0; i < 2 * hz; i++) {
        const move = walk.advance({ ...input, forward: i < hz ? 1 : 0 }, 1 / hz, true);
        distance += move.forward / hz;
      }
      expect(distance).toBeCloseTo(1.55 - 1.55 ** 2 / 12 + 1.55 ** 2 / 18, 8);
    }
  });
  it("retains momentum in flight, rejects held jumps and stops at a wall", () => {
    const walk = new Locomotion();
    for (let i = 0; i < 10; i++) walk.advance(input, 0.05, true);
    const takeoff = walk.advance({ ...input, jump: true }, 0.05, true);
    expect(takeoff.jump).toBe(true);
    const airborne = walk.advance({ ...input, yaw: Math.PI, jump: true }, 0.05, false);
    expect(airborne.forward).toBeCloseTo(1.55);
    walk.contact(airborne, 0.05, 0, 0);
    expect(walk.advance(input, 0.05, false).forward).toBeCloseTo(0);
    expect(walk.advance({ ...input, jump: true }, 0.05, false).jump).toBe(false);
    expect(walk.advance({ ...input, jump: true }, 0.05, true).jump).toBe(false);
  });
});
