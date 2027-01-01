/** The lifelike equipment: every catalog type makes a whole thing, as big as its parts and no bigger. */
import { describe, expect, it } from "vitest";
import { Box3, type BufferGeometry } from "three";
import { readHospitals } from "../../../scripts/hospital-data.js";
import { buildThing, easedBox, Things } from "./equipment.js";

const { catalogs } = readHospitals([]);
const types = catalogs.flatMap((c) => c.equipment), defs = new Map(catalogs.flatMap((c) => c.materials).map((m) => [m.id, m]));
const boundsOf = (gs: Iterable<BufferGeometry>): Box3 => {
  const b = new Box3();
  for (const g of gs) b.union(g.boundingBox!);
  return b;
};

describe("equipment made from its parts", () => {
  it.each(types.map((t) => [t.id, t] as const))("%s", (_id, type) => {
    const made = buildThing(type), b = boundsOf(made.values()), want = new Box3();
    for (const p of type.parts) {
      const a = ((p.r ?? 0) * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), w = (p.s[0]! * c + p.s[2]! * s) / 2, d = (p.s[0]! * s + p.s[2]! * c) / 2;
      for (const k of [-1, 1]) want.expandByPoint(b.min.clone().set(p.p[0]! + k * w, p.p[1]! + (k * p.s[1]!) / 2, p.p[2]! + k * d));
    }
    for (const g of made.values()) {
      const n = g.getAttribute("position").count;
      expect([...g.getAttribute("position").array].every(Number.isFinite)).toBe(true);
      expect([...g.getAttribute("normal").array].every(Number.isFinite)).toBe(true);
      expect(Math.max(...[...g.getIndex()!.array].slice(0, 60_000))).toBeLessThan(n);
    }
    // the same size: what it takes up is the collision model's, and that has not changed
    const plant = type.parts.some((p) => p.m === "leaf");
    for (const axis of ["x", "y", "z"] as const) {
      expect(b.max[axis], `${axis} max`).toBeLessThan(want.max[axis] + (plant ? 0.25 : 0.06));
      expect(b.min[axis], `${axis} min`).toBeGreaterThan(want.min[axis] - (plant ? 0.25 : 0.06));
      expect(b.max[axis] - b.min[axis], axis).toBeGreaterThan((want.max[axis] - want.min[axis]) * (plant ? 0.6 : 0.9));
    }
  });

  it("is one draw for all that is not see-through", () => {
    const things = new Things((id) => defs.get(id)), bed = things.of(types.find((t) => t.id === "hospital-bed")!);
    expect(bed.children.length).toBe(1);
    expect(things.of(types.find((t) => t.id === "hospital-bed")!)).toBe(bed);
    things.dispose();
  });

  it("closes an eased box: every edge is shared by two triangles", () => {
    const g = easedBox([1, 0.5, 2], 0.02), p = g.getAttribute("position"), at = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(5)).join();
    const edges = new Map<string, number>(), ix = g.getIndex()!;
    for (let i = 0; i < ix.count; i += 3)
      for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
        const key = [at(ix.getX(i + a)), at(ix.getX(i + b))];
        edges.set(key.join("|"), (edges.get(key.join("|")) ?? 0) + 1);
      }
    for (const [k] of edges) expect(edges.get(k.split("|").reverse().join("|")), k).toBe(1);
  });
});
