/**
 * The equipment of a lifelike hospital (docs/HOSPITAL.md), made from the same catalog parts as the voxel one — the
 * same sizes in the same places, so what it is, where its screen is and what it takes up do not change — but as the
 * things those boxes stand for: a castor is a wheel, a pole is a tube, slabs laid crosswise to suggest a disc are a
 * disc, a stack of blocks round a hole is a scanner's ring, a folding curtain hangs in folds, a cushion is soft at
 * its edges, and every other edge is rounded off enough to catch the light.
 */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, ExtrudeGeometry, Group, LatheGeometry, Matrix4, Mesh, MeshStandardMaterial, Path, Shape, TorusGeometry, Vector2, Vector3 } from "three";
import type { EquipmentType, MaterialDef } from "@clinicalcraft/core";
import { dress, KIND, lifelikeMaterial, madeOf, type SurfaceKind } from "./surfaces.js";

type Part = EquipmentType["parts"][number];
type V3 = [number, number, number];

const DEG = Math.PI / 180;
const SOFT = new Set(["mattress", "scrubs"]);
/** What a thin bar of this is: a tube. */
const TUBE = new Set(["steel", "chrome", "plastic", "coal", "rubber", "black", "teal"]);

/* ---------- shapes ---------- */

class Builder {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly idx: number[] = [];

  add(g: BufferGeometry, m: Matrix4): void {
    const p = g.getAttribute("position"), n = g.getAttribute("normal"), base = this.pos.length / 3, v = new Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).transformDirection(m);
      this.nor.push(v.x, v.y, v.z);
    }
    const ix = g.getIndex();
    if (ix) for (let i = 0; i < ix.count; i++) this.idx.push(base + ix.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.nor), 3));
    g.setIndex(this.idx);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/**
 * A box with its edges taken off: 24 corners, and between them strips whose light runs from one face to the next, so
 * a narrow chamfer reads as a round edge. `r` 0: a plain box.
 */
export function easedBox([w, h, d]: V3, r: number): BufferGeometry {
  const k = Math.min(r, w * 0.49, h * 0.49, d * 0.49), half = [w / 2, h / 2, d / 2], pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const at = (axis: number, sx: number, sy: number, sz: number): number => ((sx > 0 ? 1 : 0) + (sy > 0 ? 2 : 0) + (sz > 0 ? 4 : 0)) * 3 + axis;
  for (let c = 0; c < 8; c++) {
    const s = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1];
    for (let axis = 0; axis < 3; axis++) {
      for (let i = 0; i < 3; i++) pos.push(s[i]! * (half[i]! - (i === axis ? 0 : k)));
      for (let i = 0; i < 3; i++) nor.push(i === axis ? s[i]! : 0);
    }
  }
  const quad = (a: number, b: number, c: number, e: number, out: V3): void => {
    const p = (i: number): Vector3 => new Vector3(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
    const n = p(b).sub(p(a)).cross(p(c).sub(p(a)));
    if (n.dot(new Vector3(...out)) >= 0) idx.push(a, b, c, a, c, e);
    else idx.push(a, c, b, a, e, c);
  };
  for (let axis = 0; axis < 3; axis++)
    for (const s of [-1, 1]) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      const corner = (a: number, b: number): number => {
        const q: V3 = [0, 0, 0];
        q[axis] = s;
        q[u] = a;
        q[v] = b;
        return at(axis, ...q);
      };
      const out: V3 = [0, 0, 0];
      out[axis] = s;
      quad(corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), out);
    }
  if (k > 0) {
    // the twelve edges
    for (let axis = 0; axis < 3; axis++)
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          const u = (axis + 1) % 3, v = (axis + 2) % 3;
          const corner = (face: number, along: number): number => {
            const q: V3 = [0, 0, 0];
            q[axis] = along;
            q[u] = a;
            q[v] = b;
            return at(face, ...q);
          };
          const out: V3 = [0, 0, 0];
          out[u] = a;
          out[v] = b;
          quad(corner(u, -1), corner(u, 1), corner(v, 1), corner(v, -1), out);
        }
    // the eight corners
    for (let c = 0; c < 8; c++) {
      const s = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1];
      const i = c * 3;
      if (s[0]! * s[1]! * s[2]! > 0) idx.push(i, i + 1, i + 2);
      else idx.push(i, i + 2, i + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setIndex(idx);
  return g;
}

/** A disc or a tube about Y, its rims eased. */
function round(radius: number, height: number, ease = Math.min(radius * 0.25, height * 0.3, 0.012)): BufferGeometry {
  const h = height / 2, e = Math.max(1e-4, ease);
  const profile = [new Vector2(0, -h), new Vector2(radius - e, -h), new Vector2(radius - e * 0.3, -h + e * 0.3), new Vector2(radius, -h + e), new Vector2(radius, h - e), new Vector2(radius - e * 0.3, h - e * 0.3), new Vector2(radius - e, h), new Vector2(0, h)];
  return new LatheGeometry(profile, radius > 0.2 ? 40 : radius > 0.06 ? 24 : 12);
}

const X_AXIS = new Matrix4().makeRotationZ(Math.PI / 2), Z_AXIS = new Matrix4().makeRotationX(Math.PI / 2), Y_AXIS = new Matrix4();
const ALONG = [X_AXIS, Y_AXIS, Z_AXIS] as const;
const near = (a: number, b: number, by = 0.004): boolean => Math.abs(a - b) <= by;

const placed = (p: Part): Matrix4 => new Matrix4().makeRotationY((p.r ?? 0) * DEG).setPosition(...(p.p as V3));

/** A castor: a wheel in a fork. */
function wheel(p: Part, put: (m: string, g: BufferGeometry, at: Matrix4) => void): void {
  const [w, h] = p.s as V3, at = placed(p);
  put(p.m, round(h / 2, Math.min(w * 0.42, 0.045), 0.006), at.clone().multiply(X_AXIS));
  if (h > 0.045) {
    for (const s of [-1, 1]) put("steel", easedBox([0.004, h * 0.62, h * 0.34], 0), at.clone().multiply(new Matrix4().makeTranslation(s * (Math.min(w * 0.42, 0.045) / 2 + 0.005), h * 0.26, 0)));
    put("steel", round(h * 0.13, Math.min(w * 0.42, 0.045) + 0.014), at.clone().multiply(X_AXIS));
  }
}

/** A curtain hanging in folds across the boxes that stood for it. */
function folds(parts: Part[], put: (m: string, g: BufferGeometry, at: Matrix4) => void): void {
  const x0 = Math.min(...parts.map((p) => p.p[0]! - p.s[0]! / 2)), x1 = Math.max(...parts.map((p) => p.p[0]! + p.s[0]! / 2));
  const y0 = Math.min(...parts.map((p) => p.p[1]! - p.s[1]! / 2)), y1 = Math.max(...parts.map((p) => p.p[1]! + p.s[1]! / 2));
  const z = parts.reduce((s, p) => s + p.p[2]!, 0) / parts.length, n = Math.max(24, Math.round((x1 - x0) / 0.018)), rows = 6;
  const pos: number[] = [], idx: number[] = [];
  for (let r = 0; r <= rows; r++)
    for (let i = 0; i <= n; i++) {
      const u = x0 + ((x1 - x0) * i) / n, t = r / rows, drop = 0.6 + 0.4 * t;
      const wave = Math.sin(u * 41 + 1.3 * Math.sin(u * 5.1)) * 0.03 * drop + Math.sin(u * 13 + t * 1.4) * 0.012 * t;
      pos.push(u, y1 - (y1 - y0) * t, z + wave);
    }
  for (let r = 0; r < rows; r++)
    for (let i = 0; i < n; i++) {
      const a = r * (n + 1) + i, b = a + n + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  put("curtain", g, new Matrix4());
}

/** Leaves where there were green blocks: each block a handful of them, drooping from its middle. */
function leaves(parts: Part[], put: (m: string, g: BufferGeometry, at: Matrix4) => void): void {
  let seed = 7;
  const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pos: number[] = [], idx: number[] = [];
  const LEN = 5;
  for (const p of parts) {
    const count = Math.max(3, Math.round(p.s[0]! * 42));
    for (let k = 0; k < count; k++) {
      const a = rnd() * Math.PI * 2, len = 0.15 + rnd() * 0.13, wide = len * (0.19 + rnd() * 0.08), up = 0.5 + rnd() * 0.7;
      const ox = p.p[0]! * 0.55 + (rnd() - 0.5) * 0.06, oz = p.p[2]! * 0.55 + (rnd() - 0.5) * 0.06, oy = p.p[1]! - 0.1 + rnd() * 0.1;
      const base = pos.length / 3, dx = Math.cos(a), dz = Math.sin(a);
      for (let i = 0; i <= LEN; i++) {
        const t = i / LEN, out = len * (t - 0.12 * t * t), y = oy + len * (up * t - 0.95 * t * t), w = wide * Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.94)) * (1 - 0.25 * t);
        pos.push(ox + dx * out - dz * w, y + w * 0.25, oz + dz * out + dx * w, ox + dx * out, y, oz + dz * out, ox + dx * out + dz * w, y + w * 0.25, oz + dz * out - dx * w);
        if (i < LEN) {
          const b = base + i * 3;
          idx.push(b, b + 1, b + 3, b + 1, b + 4, b + 3, b + 1, b + 2, b + 4, b + 2, b + 5, b + 4);
        }
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  put("leaf", g, new Matrix4());
}

/**
 * The ring of a scanner: blocks stacked either side of a hole, one stack per depth. Returns the parts it stands for.
 * The hole is as wide as the widest gap, its middle where that gap is; the outline is the blocks' own, rounded.
 */
function rings(parts: readonly Part[], put: (m: string, g: BufferGeometry, at: Matrix4) => void): Set<Part> {
  const used = new Set<Part>(), stacks = new Map<string, Part[]>();
  for (const p of parts) {
    if (p.r || p.s[2]! > 2) continue;
    const key = `${p.m}|${p.p[2]!.toFixed(3)}|${p.s[2]!.toFixed(3)}`;
    stacks.set(key, [...(stacks.get(key) ?? []), p]);
  }
  for (const stack of stacks.values()) {
    const sides = stack.filter((p) => p.p[0]! > 0.05 && stack.some((q) => near(q.p[0]!, -p.p[0]!) && near(q.p[1]!, p.p[1]!) && near(q.s[0]!, p.s[0]!) && near(q.s[1]!, p.s[1]!)));
    if (sides.length < 4) continue;
    const gap = (p: Part): number => p.p[0]! - p.s[0]! / 2, widest = sides.reduce((a, b) => (gap(b) > gap(a) ? b : a));
    const bore = gap(widest), cy = widest.p[1]!;
    if (bore < 0.15) continue;
    const mine = stack.filter((p) => near(p.p[0]!, 0) || sides.includes(p) || sides.some((q) => near(q.p[0]!, -p.p[0]!) && near(q.p[1]!, p.p[1]!)));
    const y0 = Math.min(...mine.map((p) => p.p[1]! - p.s[1]! / 2)), y1 = Math.max(...mine.map((p) => p.p[1]! + p.s[1]! / 2));
    const w = Math.max(...mine.map((p) => Math.abs(p.p[0]!) + p.s[0]! / 2)), top = mine.reduce((a, b) => (b.p[1]! > a.p[1]! ? b : a)), depth = stack[0]!.s[2]!, thin = depth < 0.08;
    const shape = new Shape(), lip = Math.min(0.03, depth * 0.3);
    const flat = Math.min(w, top.s[0]! / 2), fall = Math.min(y1 - cy, w - flat + 0.25), W = w - lip, Y0 = y0 + lip, Y1 = y1 - lip;
    if (thin) shape.absellipse(0, cy, W, Math.min(cy - Y0, Y1 - cy), 0, Math.PI * 2, false, 0);
    else {
      shape.moveTo(-W + 0.06, Y0);
      shape.lineTo(W - 0.06, Y0);
      shape.quadraticCurveTo(W, Y0, W, Y0 + 0.06);
      shape.lineTo(W, Y1 - fall);
      shape.bezierCurveTo(W, Y1 - fall * 0.35, flat + (W - flat) * 0.55, Y1, flat * 0.6, Y1);
      shape.lineTo(-flat * 0.6, Y1);
      shape.bezierCurveTo(-flat - (W - flat) * 0.55, Y1, -W, Y1 - fall * 0.35, -W, Y1 - fall);
      shape.lineTo(-W, Y0 + 0.06);
      shape.quadraticCurveTo(-W, Y0, -W + 0.06, Y0);
    }
    const hole = new Path();
    hole.absellipse(0, cy, bore + lip, bore + lip, 0, Math.PI * 2, true, 0);
    shape.holes.push(hole);
    const g = new ExtrudeGeometry(shape, { depth: Math.max(0.001, depth - lip * 2), bevelEnabled: true, bevelThickness: lip, bevelSize: lip, bevelSegments: 4, curveSegments: 40 });
    g.deleteAttribute("uv");
    put(stack[0]!.m, g, new Matrix4().makeTranslation(0, 0, stack[0]!.p[2]! - depth / 2 + lip));
    for (const p of mine) used.add(p);
  }
  return used;
}

/** The C of an image intensifier: blocks set round an arc in the plane across the arm. */
function arc(parts: readonly Part[], put: (m: string, g: BufferGeometry, at: Matrix4) => void): Set<Part> {
  const mine = parts.filter((p) => p.m === "steel" && near(p.p[0]!, 0) && near(p.s[0]!, 0.16) && p.p[2]! > -0.1);
  if (mine.length < 5) return new Set();
  const ys = mine.map((p) => p.p[1]!), cy = (Math.min(...ys) + Math.max(...ys)) / 2, back = Math.min(...mine.map((p) => p.p[2]!)), R = (Math.max(...ys) - Math.min(...ys)) / 2, cz = back + R;
  const g = new TorusGeometry(R, 0.055, 10, 48, Math.PI * 1.06);
  // a half ring open towards +z, standing in the y-z plane
  const m = new Matrix4().makeTranslation(0, cy, cz).multiply(new Matrix4().makeRotationY(-Math.PI / 2)).multiply(new Matrix4().makeRotationZ(Math.PI / 2 - Math.PI * 0.03)).multiply(new Matrix4().makeScale(1, 1, 1.3));
  put("steel", g, m);
  return new Set(mine);
}

/** The things a type is made of: one geometry per material. */
export function buildThing(type: Pick<EquipmentType, "id" | "parts">): Map<string, BufferGeometry> {
  const out = new Map<string, Builder>();
  const put = (m: string, g: BufferGeometry, at: Matrix4): void => {
    let b = out.get(m);
    if (!b) out.set(m, (b = new Builder()));
    b.add(g, at);
    g.dispose();
  };
  const parts = type.parts, done = new Set<Part>();
  for (const p of rings(parts, put)) done.add(p);
  if (type.id === "c-arm") for (const p of arc(parts, put)) done.add(p);
  const hung = parts.filter((p) => p.m === "curtain" && p.s[1]! > 0.8 && p.s[2]! < 0.12);
  if (hung.length > 2) {
    folds(hung, put);
    for (const p of hung) done.add(p);
  }
  const green = parts.filter((p) => p.m === "leaf" || p.m === "leaflight");
  if (green.length > 6) {
    leaves(green, put);
    for (const p of green) done.add(p);
  }

  for (const p of parts) {
    if (done.has(p)) continue;
    const s = p.s as V3, m = p.name === "screen" ? "black" : p.m;
    // slabs laid crosswise about one middle: a disc
    for (let axis = 0; axis < 3 && !done.has(p); axis++) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3, ratio = s[u]! / s[v]!;
      if (ratio > 2.7 || ratio < 1 / 2.7 || near(ratio, 1, 0.1)) continue;
      const about = parts.filter((q) => !done.has(q) && q.m === p.m && (q.r ?? 0) === (p.r ?? 0) && near(q.p[u]!, p.p[u]!) && near(q.p[v]!, p.p[v]!) && near(q.p[axis]!, p.p[axis]!, 0.006) && q.s[axis]! <= s[axis]! * 1.15 && q.s[axis]! >= Math.min(s[axis]! * 0.55, s[axis]! - 0.008) - 1e-6);
      const twin = about.find((q) => near(q.s[u]!, s[v]!, 0.008) && near(q.s[v]!, s[u]!, 0.008));
      if (!twin) continue;
      const R = Math.max(s[u]!, s[v]!) / 2;
      const all = about.filter((q) => Math.max(q.s[u]!, q.s[v]!) <= R * 2 + 0.01);
      put(m, round(R, Math.max(...all.map((q) => q.s[axis]!))), placed(p).multiply(ALONG[axis]!));
      for (const q of all) done.add(q);
    }
    if (done.has(p)) continue;
    done.add(p);
    const [w, h, d] = s, low = p.p[1]! - h / 2 < 0.02;
    if (p.m === "rubber" && low && h <= 0.2 && Math.max(w, d) <= 0.16 && Math.min(w, d) > h * 0.3) {
      wheel(p, put);
      continue;
    }
    // a thin bar about as deep as it is wide: a tube
    const long = w >= h && w >= d ? 0 : h >= d ? 1 : 2, a = s[(long + 1) % 3]!, b = s[(long + 2) % 3]!;
    if (TUBE.has(p.m) && Math.max(a, b) <= 0.066 && Math.min(a, b) >= 0.01 && Math.max(a, b) / Math.min(a, b) < 1.5 && s[long]! > Math.max(a, b) * 2) {
      put(m, round(Math.min(a, b) / 2, s[long]!, Math.min(0.004, Math.min(a, b) * 0.2)), placed(p).multiply(ALONG[long]!));
      continue;
    }
    const least = Math.min(w, h, d), soft = SOFT.has(p.m) || (p.m === "white" && h >= 0.06 && h <= 0.14 && p.p[1]! > 0.6 && w < 0.7 && d < 0.5);
    if (soft && least > 0.02) {
      put(m, pillow(s, least), placed(p));
      continue;
    }
    put(m, easedBox(s, least < 0.008 ? 0 : Math.min(least * 0.3, 0.012)), placed(p));
  }
  return new Map([...out].map(([m, b]) => [m, b.geometry()]));
}

/** A cushion: full in the middle, thinner and round at its edges. */
function pillow([w, h, d]: V3, least: number): BufferGeometry {
  const r = Math.min(least * 0.48, 0.06), n = 5, pos: number[] = [], idx: number[] = [];
  const line = (len: number): number[] => [-len / 2, ...Array.from({ length: n }, (_, i) => -len / 2 + r * (1 - Math.cos(((i + 1) / n) * (Math.PI / 2)))), ...Array.from({ length: n }, (_, i) => len / 2 - r * (1 - Math.cos(((n - i) / n) * (Math.PI / 2)))), len / 2];
  const xs = line(w), zs = line(d);
  const inset = (x: number, len: number): number => {
    const k = Math.max(0, 1 - (len / 2 - Math.abs(x)) / r);
    return Math.sqrt(Math.max(0, 1 - k * k));
  };
  for (const side of [1, -1])
    for (const z of zs) for (const x of xs) pos.push(x, side * (h / 2 - r + r * Math.min(inset(x, w), inset(z, d))), z);
  const nx = xs.length, nz = zs.length, half = nx * nz;
  for (let j = 0; j < nz - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
      const b = half + a;
      idx.push(b, b + 1, b + nx, b + 1, b + nx + 1, b + nx);
    }
  // the strip between the two halves
  const edge: number[] = [];
  for (let i = 0; i < nx - 1; i++) edge.push(i);
  for (let j = 0; j < nz - 1; j++) edge.push(j * nx + nx - 1);
  for (let i = nx - 1; i > 0; i--) edge.push((nz - 1) * nx + i);
  for (let j = nz - 1; j > 0; j--) edge.push(j * nx);
  edge.forEach((a, i) => {
    const b = edge[(i + 1) % edge.length]!;
    idx.push(a, b, a + half, b, b + half, a + half);
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* ---------- what they are made of ---------- */

const MADE: Readonly<Record<string, { color?: string; rough?: number; metal?: number; kind?: SurfaceKind }>> = {
  plastic: { color: "#e9ebe9", rough: 0.38 },
  white: { color: "#f1f2f0", rough: 0.45 },
  cream: { color: "#e3ddcd", rough: 0.5 },
  teal: { color: "#6fa39e", rough: 0.42 },
  mint: { color: "#b5d1c5", rough: 0.42 },
  blue: { color: "#7196b0", rough: 0.55 },
  navy: { color: "#2e4560", rough: 0.6 },
  purple: { color: "#77699c", rough: 0.5 },
  pink: { color: "#cf9aa4", rough: 0.5 },
  coal: { color: "#3a4044", rough: 0.5 },
  black: { color: "#16191b", rough: 0.28 },
  rubber: { color: "#2b2f31", rough: 0.8 },
  steel: { color: "#b3b9bd", rough: 0.36, metal: 0.8, kind: "steel" },
  chrome: { color: "#d3d8db", rough: 0.15, metal: 1 },
  leaf: { color: "#3f6f3a", rough: 0.55 },
  red: { color: "#a8493c", rough: 0.6 },
};

/** The material of a piece of equipment: the catalog's, as what it is when it is not a wall. */
function stuff(def: MaterialDef): MeshStandardMaterial {
  const s = MADE[def.id];
  if (!s || def.emissive) return lifelikeMaterial(def);
  const m = new MeshStandardMaterial({ color: new Color(s.color ?? def.color), roughness: s.rough ?? def.roughness, metalness: s.metal ?? 0 });
  if (def.id === "leaf") m.side = DoubleSide;
  if (s.kind) dress(m, s.kind, true);
  return m;
}

/** The lifelike models of a hospital's equipment: each type made once, shared by every placement. */
export class Things {
  /** What most of a piece of equipment is drawn with: every vertex says what it is made of. */
  private readonly many = new MeshStandardMaterial({ vertexColors: true });
  private readonly made = new Map<string, Group>();
  private readonly materials = new Map<string, MeshStandardMaterial>();

  constructor(private readonly def: (id: string) => MaterialDef | undefined) {
    dress(this.many, "many", true);
  }

  /** The type's model, in the frame of its catalog parts. */
  of(type: Pick<EquipmentType, "id" | "parts">): Group {
    let g = this.made.get(type.id);
    if (g) return g;
    g = new Group();
    g.name = type.id;
    const pos: number[] = [], nor: number[] = [], col: number[] = [], made: number[] = [], idx: number[] = [];
    for (const [id, geometry] of buildThing(type)) {
      const def = this.def(id), what = def && id !== "curtain" && id !== "leaf" ? this.what(def) : null;
      if (what) {
        const p = geometry.getAttribute("position"), n = geometry.getAttribute("normal"), ix = geometry.getIndex()!, base = pos.length / 3;
        for (let i = 0; i < p.count; i++) {
          pos.push(p.getX(i), p.getY(i), p.getZ(i));
          nor.push(n.getX(i), n.getY(i), n.getZ(i));
          col.push(what.color.r, what.color.g, what.color.b);
          made.push(what.rough, what.metal, what.kind, what.glow);
        }
        for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i));
        geometry.dispose();
        continue;
      }
      let m = this.materials.get(id);
      if (!m) {
        m = def ? stuff(def) : new MeshStandardMaterial({ color: "#cccccc" });
        if (id === "curtain") m.side = DoubleSide;
        this.materials.set(id, m);
      }
      const mesh = new Mesh(geometry, m);
      mesh.name = id;
      g.add(mesh);
    }
    if (idx.length) {
      const whole = new BufferGeometry();
      for (const [name, data, size] of [["position", pos, 3], ["normal", nor, 3], ["color", col, 3], ["lifeMade", made, 4]] as const) whole.setAttribute(name, new BufferAttribute(new Float32Array(data), size));
      whole.setIndex(idx);
      whole.computeBoundingBox();
      whole.computeBoundingSphere();
      const mesh = new Mesh(whole, this.many);
      mesh.name = "whole";
      g.add(mesh);
    }
    this.made.set(type.id, g);
    return g;
  }

  /** What a catalog material is on a piece of equipment (null: see-through, drawn by itself). */
  private what(def: MaterialDef): ReturnType<typeof madeOf> {
    const s = def.emissive ? undefined : MADE[def.id];
    if (!s) return madeOf(def);
    return { color: new Color(s.color ?? def.color), rough: s.rough ?? def.roughness, metal: s.metal ?? 0, kind: KIND[s.kind ?? "plain"], glow: 0 };
  }

  dispose(): void {
    this.many.dispose();
    for (const g of this.made.values()) for (const c of g.children) (c as Mesh).geometry.dispose();
    for (const m of this.materials.values()) m.dispose();
    this.made.clear();
    this.materials.clear();
  }
}
