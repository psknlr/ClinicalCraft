/**
 * What hangs on a hospital's walls (docs/HOSPITAL.md): a light over the head of every bed, and framed landscapes where
 * people walk and wait. Drawn only, flat to the wall, and never where something stands or a window is.
 */
import { CanvasTexture, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from "three";
import { roomLevel } from "@clinicalcraft/core";
import type { WallSpec } from "@clinicalcraft/world";
import type { BuildContext } from "../context.js";
import { wallPoint } from "../geometry.js";

const PICTURE = { w: 1.05, h: 0.7, y: 1.72 };
/** Where pictures hang: where people pass, wait and talk. */
const HUNG = new Set(["corridor", "reception", "waiting", "consult", "conference", "office", "teaching", "nurse-station"]);

/** Four quiet views: water, hills, a wood, a field. */
const VIEWS: readonly { sky: [string, string]; far: string; near: string[]; sun: [number, number] | null }[] = [
  { sky: ["#c9dce6", "#f3e6cf"], far: "#9db4bd", near: ["#7e9ba3", "#5b7c86", "#3f5f6a"], sun: [0.7, 0.46] },
  { sky: ["#dfe7e2", "#f6efdd"], far: "#b9c7ae", near: ["#9ab08a", "#789468", "#54744b"], sun: null },
  { sky: ["#e9d9c6", "#f7ecd8"], far: "#caa98a", near: ["#b28563", "#8d6247", "#5f4234"], sun: [0.3, 0.5] },
  { sky: ["#b9cfe0", "#e8eef0"], far: "#a8b9cb", near: ["#8a9fb8", "#c8b673", "#a8934e"], sun: null },
];

function paint(v: (typeof VIEWS)[number], seed: number): HTMLCanvasElement {
  const c = document.createElement("canvas"), W = (c.width = 384), H = (c.height = 256), g = c.getContext("2d")!;
  const sky = g.createLinearGradient(0, 0, 0, H * 0.75);
  sky.addColorStop(0, v.sky[0]);
  sky.addColorStop(1, v.sky[1]);
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  if (v.sun) {
    g.fillStyle = "#fff6df";
    g.beginPath();
    g.arc(v.sun[0] * W, v.sun[1] * H, 15, 0, Math.PI * 2);
    g.fill();
  }
  [v.far, ...v.near].forEach((colour, i) => {
    const base = H * (0.52 + i * 0.13), tall = 30 - i * 5;
    g.fillStyle = colour;
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= W; x += 6) g.lineTo(x, base - tall * (0.6 * Math.sin(x * 0.011 * (1 + i * 0.35) + seed + i * 1.9) + 0.4 * Math.sin(x * 0.031 + seed * 2.3 + i)));
    g.lineTo(W, H);
    g.fill();
  });
  return c;
}

interface Hanging {
  views: MeshStandardMaterial[];
  plane: PlaneGeometry;
  next: number;
}
const hangings = new WeakMap<BuildContext, Hanging>();
function hanging(ctx: BuildContext): Hanging {
  let h = hangings.get(ctx);
  if (!h) {
    h = {
      views: VIEWS.map((v, i) => {
        const map = new CanvasTexture(paint(v, i * 2.1 + 0.7));
        map.colorSpace = SRGBColorSpace;
        map.anisotropy = 4;
        ctx.ownedTextures.push(map);
        return new MeshStandardMaterial({ map, roughness: 0.35 });
      }),
      plane: new PlaneGeometry(PICTURE.w, PICTURE.h),
      next: 0,
    };
    hangings.set(ctx, h);
  }
  return h;
}

/** Hang what belongs on both faces of a wall. */
export function dressWall(ctx: BuildContext, spec: WallSpec): void {
  const { wall, thickness: t, elevation: e, level, openings } = spec, f = ctx.facility, off = t / 2;
  const normal = (k: number): { x: number; z: number } => (wall.axis === "x" ? { x: 0, z: k } : { x: k, z: 0 });
  /** How far along the wall a point is, and how far out from its middle line. */
  const where = (x: number, z: number): { s: number; out: number } => {
    const o = wallPoint(wall, 0);
    return wall.axis === "x" ? { s: x - o.x, out: z - o.z } : { s: z - o.z, out: x - o.x };
  };
  const clear = (a: number, b: number, y0: number, y1: number): boolean => a >= wall.from && b <= wall.to && !openings.some((o) => o.a < b && o.b > a && o.y0 < y1 && o.y1 > y0);
  const box = (m: string, s: number, k: number, y: number, len: number, h: number, d: number): void => {
    const p = wallPoint(wall, s), n = normal(k), x = p.x + n.x * (off + d / 2), z = p.z + n.z * (off + d / 2);
    if (wall.axis === "x") ctx.batch.add(m, x, e + y, z, len, h, d);
    else ctx.batch.add(m, x, e + y, z, d, h, len);
  };

  // a light over the head of each bed against this wall
  for (const slot of f.patientSlots) {
    if (slot.posture !== "lying" || !slot.bed || (slot.level ?? roomLevel(f, f.rooms.find((r) => r.id === slot.room)!)) !== level) continue;
    const bed = f.placements.find((p) => p.id === slot.bed);
    if (!bed || /operating/.test(bed.type)) continue;
    const a = ((bed.rot ?? slot.rot ?? 0) * Math.PI) / 180, head = where(bed.x - Math.sin(a) * 1.05, bed.z - Math.cos(a) * 1.05), feet = where(bed.x + Math.sin(a), bed.z + Math.cos(a));
    const k = Math.sign(feet.out), gap = Math.abs(head.out) - off;
    if (gap > 1.1 || gap < -0.2 || Math.abs(feet.out) < Math.abs(head.out) + 1 || !clear(head.s - 0.62, head.s + 0.62, 1.86, 2.04)) continue;
    box("ll-trim", head.s, k, 1.95, 1.2, 0.13, 0.11);
    box("ll-panel", head.s, k, 1.874, 1.08, 0.02, 0.085);
  }

  // pictures, spaced along the clear stretches
  const h = hanging(ctx), len = wall.to - wall.from;
  if (len < 3.4) return;
  const count = Math.max(1, Math.round(len / 6.5));
  for (const k of [-1, 1])
    for (let i = 0; i < count; i++) {
      const s = wall.from + (len * (i + 0.5)) / count, p = wallPoint(wall, s), n = normal(k), x = p.x + n.x * (off + 0.4), z = p.z + n.z * (off + 0.4);
      const room = f.rooms.find((r) => roomLevel(f, r) === level && Math.abs(x - r.rect.x) < r.rect.w / 2 && Math.abs(z - r.rect.z) < r.rect.d / 2);
      if (!room || !HUNG.has(room.kind)) continue;
      if (!clear(s - PICTURE.w / 2 - 0.2, s + PICTURE.w / 2 + 0.2, PICTURE.y - 0.5, PICTURE.y + 0.5)) continue;
      const near = f.placements.some((q) => {
        const w = where(q.x, q.z);
        return (q.level ?? level) === level && Math.abs(w.s - s) < 1.3 && Math.sign(w.out) === k && Math.abs(w.out) < 1.3;
      });
      const sign = (f.signs ?? []).some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 1.5);
      if (near || sign) continue;
      box("ll-frame", s, k, PICTURE.y, PICTURE.w + 0.07, PICTURE.h + 0.07, 0.025);
      const m = new Mesh(h.plane, h.views[h.next++ % h.views.length]);
      m.position.set(p.x + n.x * (off + 0.028), e + PICTURE.y, p.z + n.z * (off + 0.028));
      m.rotation.y = Math.atan2(n.x, n.z);
      m.receiveShadow = true;
      ctx.root.add(m);
    }
}
