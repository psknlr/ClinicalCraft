/**
 * What turns a voxel hospital's walls into rooms (docs/HOSPITAL.md): a suspended ceiling with its light panels, a
 * shaft of daylight under each skylight, skirting, a handrail along the walls, frames round the doors. Drawn only:
 * every collider stays the collision model's, and nothing here stands where someone walks.
 */
import { Group, Mesh, MeshStandardMaterial, type Object3D } from "three";
import { roomLevel, type FacilityDefinition } from "@clinicalcraft/core";
import { subtractAreas, type WallSpec } from "@clinicalcraft/world";
import type { BuildContext } from "../context.js";
import { segmentWall, wallPoint, type ResolvedOpening, type WallLine } from "../geometry.js";
import { dress } from "./surfaces.js";
import { UNIT_BOX } from "../voxels.js";

type Building = FacilityDefinition["buildings"][number];
type Area = { minX: number; maxX: number; minZ: number; maxZ: number };

/** Clear height of a room (m): a real storey's, under the voxel world's tall walls. */
export const CEILING = 3.3;
export const ceilingOf = (wallHeight: number): number => Math.min(wallHeight - 0.35, CEILING);

const PANEL = { w: 1.2, d: 0.6 };
/** The size of the light panel a fixture becomes: on the ceiling's 60 cm grid. */
export const panelAt = (x: number, z: number): { x: number; z: number } => ({ x: Math.round(x / 0.6) * 0.6, z: (Math.round(z / 0.6 - 0.5) + 0.5) * 0.6 });

const areaOf = (r: { x: number; z: number; w: number; d: number }): Area => ({ minX: r.x - r.w / 2, maxX: r.x + r.w / 2, minZ: r.z - r.d / 2, maxZ: r.z + r.d / 2 });

/** The ceiling of a building on one level: open under a skylight, over a stairwell and in a lift. */
export function buildCeiling(ctx: BuildContext, b: Building, level: string, top: boolean): void {
  const f = ctx.facility, H = b.walls?.height ?? 5, e = ctx.levels.elevation(level), y = e + ceilingOf(H);
  const skylights = top ? (b.roof?.skylights ?? []).map(areaOf) : [];
  const open = f.rooms.filter((r) => roomLevel(f, r) === level && (r.kind === "stairwell" || r.kind === "elevator")).map((r) => areaOf(r.rect));
  const flights = ctx.levels.flights.filter((fl) => fl.foot.level === level).map((fl) => fl.area);
  for (const a of subtractAreas(areaOf(b.rect), [...skylights, ...open, ...flights])) ctx.batch.add("ll-ceiling", (a.minX + a.maxX) / 2, y + 0.03, (a.minZ + a.maxZ) / 2, a.maxX - a.minX, 0.06, a.maxZ - a.minZ);
  // the shaft from the ceiling up to the glass
  for (const s of skylights) {
    const h = e + H - y, cy = y + h / 2, w = s.maxX - s.minX, d = s.maxZ - s.minZ, cx = (s.minX + s.maxX) / 2, cz = (s.minZ + s.maxZ) / 2;
    for (const k of [-1, 1]) {
      ctx.batch.add("ll-trim", cx, cy, cz + (k * (d + 0.06)) / 2, w + 0.12, h, 0.06);
      ctx.batch.add("ll-trim", cx + (k * (w + 0.06)) / 2, cy, cz, 0.06, h, d);
    }
  }
}

/** One light panel, flush with the ceiling, and where its light comes from. */
export function buildPanel(ctx: BuildContext, x: number, z: number, e: number, H: number, level: string): void {
  const y = e + ceilingOf(H), at = panelAt(x, z);
  for (const dx of [-0.6, 0.6]) {
    ctx.batch.add("ll-panel", at.x + dx, y - 0.004, at.z, PANEL.w - 0.06, 0.02, PANEL.d - 0.06);
    ctx.batch.add("ll-trim", at.x + dx, y + 0.002, at.z, PANEL.w, 0.02, PANEL.d);
  }
  ctx.lights.push({ x: at.x, y: y - 0.12, z: at.z, color: "#fff3df", intensity: 30, distance: 15, decay: 2, level });
}

/** A strip along a wall, standing out of both its faces — or, `inside` (−1 or 1: which way in is), only of the one indoors. */
function along(ctx: BuildContext, mat: string, wall: WallLine, a: number, b: number, y0: number, y1: number, thickness: number, inside = 0): void {
  const p = wallPoint(wall, (a + b) / 2), len = b - a, t = inside ? thickness / 2 : thickness, off = (inside * thickness) / 4;
  if (wall.axis === "x") ctx.batch.add(mat, p.x, (y0 + y1) / 2, p.z + off, len, y1 - y0, t);
  else ctx.batch.add(mat, p.x + off, (y0 + y1) / 2, p.z, t, y1 - y0, len);
}

/** Skirting and handrail along a wall, a frame round each of its doors and openings. */
export function trimWall(ctx: BuildContext, spec: WallSpec): void {
  const { wall, thickness, elevation: e, openings } = spec;
  // nobody holds a rail along the outside of the building
  const inside = spec.partition ? 0 : -wall.outward;
  for (const p of segmentWall(wall, spec.height, openings)) {
    if (p.y0 > 0.01) continue;
    along(ctx, "ll-skirting", wall, p.a, p.b, e + 0.01, e + 0.11, thickness + 0.03, inside);
  }
  // the rail stops clear of every doorway and window
  const taken = openings.filter((o) => o.y0 < 1.0).map((o) => [o.a - 0.12, o.b + 0.12] as const).sort((p, q) => p[0] - q[0]);
  let from = wall.from + 0.06;
  const rail = (a: number, b: number): void => {
    if (b - a < 0.5) return;
    along(ctx, "ll-rail", wall, a, b, e + 0.845, e + 0.965, thickness + 0.1, inside);
    along(ctx, "ll-trim", wall, a + 0.02, b - 0.02, e + 0.87, e + 0.94, thickness + 0.055, inside);
  };
  for (const [a, b] of taken) {
    rail(from, a);
    from = Math.max(from, b);
  }
  rail(from, wall.to - 0.06);
  for (const o of openings) if (o.kind !== "window") frameOpening(ctx, wall, o, thickness, e);
}

function frameOpening(ctx: BuildContext, wall: WallLine, o: ResolvedOpening, thickness: number, e: number): void {
  const t = thickness + 0.05, w = 0.07;
  along(ctx, "ll-frame", wall, o.a - 0.012, o.a + w, e + o.y0, e + o.y1, t);
  along(ctx, "ll-frame", wall, o.b - w, o.b + 0.012, e + o.y0, e + o.y1, t);
  along(ctx, "ll-frame", wall, o.a + w, o.b - w, e + o.y1 - w, e + o.y1 + 0.012, t);
}

/** A hinged leaf: laminate, a narrow pane, a steel kick plate and push plates, a lever. Its centre is the leaf's. */
export function doorLeaf(ctx: BuildContext, leaf: Group, width: number, height: number, side: number, colour: MeshStandardMaterial): Object3D[] {
  const steel = ctx.lib.get("steel"), glass = ctx.lib.get("glass"), dark = ctx.lib.get("ll-frame");
  const parts: Object3D[] = [];
  const box = (m: MeshStandardMaterial, x: number, y: number, z: number, sx: number, sy: number, sz: number, cast = true): void => {
    const mesh = new Mesh(UNIT_BOX, m);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    leaf.add(mesh);
    parts.push(mesh);
  };
  const w = width - 0.012, h = height - 0.02, t = 0.055;
  // the pane sits towards the free edge, where someone coming the other way is seen
  const free = -side, pw = Math.min(0.2, w * 0.26), px = free * (w / 2 - 0.16 - pw / 2), p0 = 1.0, p1 = Math.min(1.95, h - 0.3);
  const left = px - pw / 2 + w / 2, right = w / 2 - (px + pw / 2);
  box(colour, -w / 2 + left / 2, h / 2, 0, left, h, t);
  box(colour, w / 2 - right / 2, h / 2, 0, right, h, t);
  box(colour, px, p0 / 2, 0, pw, p0, t);
  box(colour, px, (p1 + h) / 2, 0, pw, h - p1, t);
  box(glass, px, (p0 + p1) / 2, 0, pw, p1 - p0, 0.012, false);
  for (const s of [-1, 1]) {
    for (const k of [-1, 1]) box(dark, px + (k * pw) / 2, (p0 + p1) / 2, s * (t / 2 + 0.003), 0.022, p1 - p0 + 0.03, 0.01, false);
    for (const y of [p0, p1]) box(dark, px, y, s * (t / 2 + 0.003), pw + 0.03, 0.022, 0.01, false);
    box(steel, 0, 0.16, s * (t / 2 + 0.002), w - 0.05, 0.28, 0.005, false);
    box(steel, free * (w / 2 - 0.09), 1.03, s * (t / 2 + 0.004), 0.05, 0.19, 0.008, false);
    box(steel, free * (w / 2 - 0.09), 1.06, s * (t / 2 + 0.035), 0.022, 0.022, 0.06, false);
    box(steel, free * (w / 2 - 0.15), 1.06, s * (t / 2 + 0.06), 0.14, 0.02, 0.018);
  }
  return parts;
}

let laminate: WeakMap<object, MeshStandardMaterial> | null = null;
/** The laminate of this world's door leaves: its grain moves with the door. */
export function laminateOf(ctx: BuildContext): MeshStandardMaterial {
  laminate ??= new WeakMap();
  let m = laminate.get(ctx.lib);
  if (!m) {
    m = ctx.lib.tinted("ll-door", "leaf", (x) => dress(x, "timber", true));
    laminate.set(ctx.lib, m);
  }
  return m;
}
