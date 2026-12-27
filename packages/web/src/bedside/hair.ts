/**
 * Hair as hair: thousands of thin strands rooted in the scalp, combed from the crown, lying on the skull and
 * falling with gravity, shaded along their length. Brows and lashes are made the same way.
 */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, MeshStandardMaterial, Vector3 } from "three";
import { fbm3, seeded } from "../laparoscopy/noise.js";

export type HairStyle = "short" | "long" | "bald" | "bun" | "ponytail" | "curly" | "bob" | "wavy";

/** What hair grows on: the head's surface (person's frame, m) with its addresses, normals and triangles. */
export interface Scalp {
  positions: Float32Array;
  normals: Float32Array;
  canon: Float32Array;
  zone: Float32Array;
  triangles: Uint32Array;
}

/** Radius of the head about its centre in every direction: what a strand lies on. */
class Skull {
  private readonly r = new Float32Array(72 * 36);
  constructor(
    readonly centre: Vector3,
    s: Scalp,
  ) {
    const v = new Vector3();
    for (let i = 0; i < s.positions.length; i += 3) {
      if (s.canon[i + 1]! < 6.4) continue;
      v.set(s.positions[i]!, s.positions[i + 1]!, s.positions[i + 2]!).sub(centre);
      const k = this.cell(v);
      if (v.length() > this.r[k]!) this.r[k] = v.length();
    }
    for (let round = 0; round < 6; round++) {
      const from = this.r.slice();
      for (let j = 0; j < 36; j++)
        for (let i = 0; i < 72; i++) {
          if (from[j * 72 + i]! > 0) continue;
          let sum = 0, n = 0;
          for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const q = from[Math.max(0, Math.min(35, j + b)) * 72 + ((i + a + 72) % 72)]!;
            if (q > 0) (sum += q), n++;
          }
          if (n) this.r[j * 72 + i] = sum / n;
        }
    }
  }
  private cell(v: Vector3): number {
    const l = v.length() || 1;
    return Math.min(35, Math.floor((Math.acos(Math.max(-1, Math.min(1, v.y / l))) / Math.PI) * 36)) * 72 + (Math.floor((Math.atan2(v.x, v.z) / (2 * Math.PI) + 1) * 72) % 72);
  }
  at(v: Vector3): number {
    const l = v.length() || 1;
    const fj = (Math.acos(Math.max(-1, Math.min(1, v.y / l))) / Math.PI) * 36 - 0.5, fi = (Math.atan2(v.x, v.z) / (2 * Math.PI) + 1) * 72 - 0.5;
    const j = Math.floor(fj), i = Math.floor(fi), a = fi - i, b = fj - j;
    const g = (jj: number, ii: number): number => this.r[Math.max(0, Math.min(35, jj)) * 72 + (((ii % 72) + 72) % 72)]!;
    return (g(j, i) * (1 - a) + g(j, i + 1) * a) * (1 - b) + (g(j + 1, i) * (1 - a) + g(j + 1, i + 1) * a) * b;
  }
}

/** Collects ribbons. */
class Ribbons {
  readonly p: number[] = [];
  readonly n: number[] = [];
  readonly t: number[] = [];
  readonly k: number[] = [];
  readonly ix: number[] = [];
  /** A strand through `points`: its width at the root, a number of its own, and the way its flat side faces. */
  add(points: readonly Vector3[], width: number, own: number, out: (p: Vector3, i: number) => Vector3): void {
    const base = this.p.length / 3, n = points.length;
    const tan = new Vector3(), side = new Vector3();
    points.forEach((p, i) => {
      tan.copy(points[Math.min(n - 1, i + 1)]!).sub(points[Math.max(0, i - 1)]!).normalize();
      const o = out(p, i);
      side.crossVectors(tan, o).normalize();
      const s = i / (n - 1);
      const w = width * (s < 0.65 ? Math.min(1, 0.3 + s * 4) : 1 - ((s - 0.65) / 0.35) * 0.85) * 0.5;
      for (const e of [-1, 1]) {
        this.p.push(p.x + side.x * w * e, p.y + side.y * w * e, p.z + side.z * w * e);
        this.n.push(o.x, o.y, o.z);
        this.t.push(tan.x, tan.y, tan.z);
        this.k.push(s, own);
      }
      if (i) this.ix.push(base + i * 2 - 2, base + i * 2 - 1, base + i * 2, base + i * 2, base + i * 2 - 1, base + i * 2 + 1);
    });
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(Float32Array.from(this.p), 3));
    g.setAttribute("normal", new BufferAttribute(Float32Array.from(this.n), 3));
    g.setAttribute("strand", new BufferAttribute(Float32Array.from(this.t), 3));
    g.setAttribute("along", new BufferAttribute(Float32Array.from(this.k), 2));
    g.setIndex(this.ix);
    return g;
  }
}

/** Roots spread evenly over the triangles where `density` says hair grows. */
function roots(s: Scalp, count: number, density: (canon: Vector3) => number, rnd: () => number): { at: Vector3; normal: Vector3; canon: Vector3 }[] {
  const area: number[] = [], tri: number[] = [];
  let total = 0;
  const v = [new Vector3(), new Vector3(), new Vector3()], c = new Vector3(), u = new Vector3(), w = new Vector3();
  const get = (a: Float32Array, i: number, into: Vector3): Vector3 => into.set(a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!);
  for (let t = 0; t < s.triangles.length; t += 3) {
    c.set(0, 0, 0);
    for (let k = 0; k < 3; k++) c.add(get(s.canon, s.triangles[t + k]!, u));
    c.divideScalar(3);
    if (c.y < 6.3) continue;
    const d = density(c);
    if (d <= 0) continue;
    for (let k = 0; k < 3; k++) get(s.positions, s.triangles[t + k]!, v[k]!);
    total += u.subVectors(v[1]!, v[0]!).cross(w.subVectors(v[2]!, v[0]!)).length() * 0.5 * d;
    area.push(total);
    tri.push(t);
  }
  const out: { at: Vector3; normal: Vector3; canon: Vector3 }[] = [];
  if (!tri.length) return out;
  for (let i = 0; i < count; i++) {
    const x = ((i + rnd()) / count) * total;
    let lo = 0, hi = area.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (area[m]! < x) lo = m + 1;
      else hi = m;
    }
    let a = rnd(), b = rnd();
    if (a + b > 1) (a = 1 - a), (b = 1 - b);
    const mix = (arr: Float32Array): Vector3 => {
      const r = new Vector3();
      [1 - a - b, a, b].forEach((q, k) => r.addScaledVector(get(arr, s.triangles[tri[lo]! + k]!, u), q));
      return r;
    };
    out.push({ at: mix(s.positions), normal: mix(s.normals).normalize(), canon: mix(s.canon) });
  }
  return out;
}

export interface HairSpec {
  style: HairStyle;
  seed: number;
  /** Which way hair falls (person's frame). */
  down: Vector3;
  /** 0–1: fewer strands on a slow machine. */
  detail: number;
  /** Lying: how far back the pillow is (person's frame, z). */
  rest?: number;
  /** How full the brows are (a man's 1). */
  brow?: number;
  /** A child's brows are fine and pale, 0–1. */
  young?: number;
  /** How long against the usual length for the style (a baby's: well under 1). */
  crop?: number;
  /** Thinning, 0–1. */
  thin?: number;
}

/** The hair of a head, brows and lashes, in the person's frame at rest. */
export function growHair(s: Scalp, centre: Vector3, spec: HairSpec): { hair: BufferGeometry | null; fine: BufferGeometry } {
  const rnd = seeded(spec.seed);
  const skull = new Skull(centre, s);
  // hair drawn back leaves the temples and the skin round the ears clear
  const drawn = spec.style === "bun" || spec.style === "ponytail";
  const zoneAt = (c: Vector3): number => (drawn && c.y < 7.45 && c.z > -0.1 ? 0 : scalpDensity(c));
  const strands = new Ribbons();
  if (spec.style !== "bald") {
    const crop = spec.crop ?? 1;
    const long = crop * (spec.style === "long" || spec.style === "wavy" ? (spec.rest === undefined ? 0.3 : 0.27) : spec.style === "bob" ? 0.17 : spec.style === "bun" || spec.style === "ponytail" ? 0.15 : spec.style === "curly" ? 0.075 : 0.052);
    const tied = spec.style === "bun" || spec.style === "ponytail";
    const wave = spec.style === "curly" ? 0.011 : spec.style === "wavy" ? 0.006 : 0.0014;
    const knot = centre.clone().add(new Vector3(0, 0.035, -0.118));
    const crown = centre.clone().add(new Vector3((spec.seed % 2 ? 1 : -1) * 0.012, 0.115, -0.045));
    const count = Math.round((tied ? 17000 : long > 0.12 ? 11000 : 15000) * spec.detail * (1 - 0.55 * (spec.thin ?? 0)));
    const steps = long > 0.12 ? 11 : 6;
    const p = new Vector3(), dir = new Vector3(), radial = new Vector3(), v = new Vector3();
    const comb = (r: { at: Vector3; normal: Vector3; canon: Vector3 }, own: number): Vector3[] => {
      const lock = fbm3(r.canon.x * 5, r.canon.y * 5, r.canon.z * 5, 2);
      const length = long * (0.72 + 0.42 * own) * (tied ? 1 : 1 + 0.35 * lock) * (!tied && long < 0.1 ? 0.55 + 0.45 * Math.min(1, Math.max(0, (r.canon.y - 7.0) / 0.9)) : 1);
      const points = [r.at.clone().addScaledVector(r.normal, -0.001)];
      p.copy(r.at);
      const lift = (tied ? 0.0035 : long > 0.12 ? 0.006 : 0.0075 * crop) * (0.25 + 0.9 * own);
      // combed away from the crown, along the skull, with the lie of its lock
      radial.copy(p).sub(centre).normalize();
      if (tied) dir.copy(knot).sub(p);
      else dir.copy(p).sub(crown);
      const front = Math.max(0, (r.canon.z - 0.9) / 0.6);
      if (!tied) {
        dir.normalize();
        const side = p.x - centre.x > (spec.seed % 2 ? 0.018 : -0.018) ? 1 : -1;
        if (long > 0.12) {
          // parted, and falling to the side and back: off the face of someone lying down
          dir.set(side * (0.9 + 0.3 * own), -0.18, -0.25 - 0.9 * front);
        } else {
          // cropped: swept over the forehead to one side
          dir.add(v.set((spec.seed % 2 ? 1 : -1) * 0.95 * front, 0.35 * front, 0.0));
        }
        dir.x += lock * 0.35;
        dir.z += 0.25 * fbm3(r.canon.y * 4, r.canon.x * 4, 2, 2);
      }
      dir.addScaledVector(radial, -dir.dot(radial)).normalize();
      const step = tied ? Math.min(length, knot.distanceTo(p) * 1.18) / steps : length / steps;
      const phase = rnd() * 6.28;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        if (tied) dir.copy(knot).sub(p).normalize();
        dir.addScaledVector(spec.down, (tied ? 0 : long > 0.12 ? 0.42 * t : 0.05)).normalize();
        dir.addScaledVector(r.normal, i === 1 && !tied ? 0.22 : 0).normalize();
        p.addScaledVector(dir, step);
        p.x += Math.sin(phase + t * 17) * wave * t;
        p.y += Math.cos(phase * 1.7 + t * 14) * wave * t;
        // never through the head: at least `lift` off it
        radial.copy(p).sub(centre);
        const at = radial.length(), least = skull.at(radial) + lift * Math.min(1, t * 2.2) + 0.0012;
        // and close to it: hair has weight. Behind the head it comes to rest on what the head lies on
        const loose = least + (long > 0.12 ? 0.004 + 0.012 * t * own : (0.005 + 0.012 * own * t) * crop);
        const past = spec.rest !== undefined && p.z < centre.z - 0.045;
        if (at < least) p.copy(centre).addScaledVector(radial.normalize(), least);
        else if (at > loose + (past ? 0.05 * t : 0) && !(long > 0.12 && p.y < centre.y - 0.09)) p.copy(centre).addScaledVector(radial.normalize(), loose);
        if (spec.rest !== undefined) {
          // the pillow comes up round the hollow the head makes in it
          const dx = p.x - centre.x, dy = p.y - centre.y;
          const floor = spec.rest + 0.036 * (1 - Math.exp(-(dx * dx) / 0.011 - (dy * dy) / 0.013));
          if (p.z < floor + 0.004) {
            p.z = floor + 0.004 + 0.014 * own * (1 - 0.5 * t);
            // and there it lies, running down beside the neck
            dir.z *= 0.1;
            dir.x *= 0.45;
            dir.y = Math.min(dir.y, 0) - 0.55;
            dir.normalize();
          }
        }
        points.push(p.clone());
      }
      return points;
    };
    // hair keeps together in locks: each strand is drawn towards the middle one of its lock
    const locks = roots(s, tied ? 60 : long > 0.12 ? 170 : 420, zoneAt, rnd).map((r) => ({ r, points: comb(r, 0.5) }));
    for (const r of roots(s, count, zoneAt, rnd)) {
      const own = rnd();
      const points = comb(r, own);
      let near = locks[0]!, least = Infinity;
      for (const l of locks) {
        const d = l.r.at.distanceToSquared(r.at);
        if (d < least) (least = d), (near = l);
      }
      const pull = (long > 0.12 ? 0.80 : 0.62) * (0.55 + 0.45 * rnd());
      const spread = new Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(long > 0.12 ? 0.013 : 0.006);
      points.forEach((q, i) => {
        const t = i / (points.length - 1);
        if (i) q.lerp(v.copy(near.points[i]!).addScaledVector(spread, 1 - 0.55 * t), pull * Math.pow(t, 0.8));
      });
      strands.add(points, (tied ? 0.6 : 1) * (0.0011 + 0.0006 * own), own, (q) => v.copy(q).sub(centre).normalize().add(radial.set((own - 0.5) * 0.5, 0, (rnd() - 0.5) * 0.5)).normalize().clone());
    }
    if (tied) {
      // the bun, or the tail
      for (let i = 0; i < 1500 * spec.detail; i++) {
        const own = rnd(), a = rnd() * 6.283, tilt = rnd() * 3.14159, pts: Vector3[] = [];
        for (let k = 0; k <= 8; k++) {
          const t = k / 8;
          if (spec.style === "bun") {
            const q = new Vector3(Math.cos(a + t * 3.4), Math.sin(a + t * 3.4) * Math.cos(tilt), Math.sin(a + t * 3.4) * Math.sin(tilt) * 0.6).multiplyScalar(0.026 + 0.004 * own);
            pts.push(q.add(knot).add(v.set(0, 0, -0.012)));
          } else {
            const rr = 0.012 + 0.010 * Math.sin(Math.min(1, t * 1.6) * 3.14) * (0.4 + own);
            pts.push(knot.clone().add(new Vector3(Math.cos(a) * rr, Math.sin(a) * rr, -0.01)).addScaledVector(spec.down, t * 0.17).add(v.set(0, -t * 0.09, 0)));
          }
        }
        strands.add(pts, 0.0014, own, (q) => q.clone().sub(knot).normalize());
      }
    }
  }
  const fine = new Ribbons();
  const thinning = (1 - 0.4 * (spec.thin ?? 0)) * (1 - 0.78 * (spec.young ?? 0));
  for (const side of [-1, 1]) {
    // a brow: from beside the nose up and out over the eye, its hairs turning along it
    for (const r of roots(s, Math.round(430 * thinning), (c) => browDensity(c, side, spec.brow ?? 1), rnd)) {
      const t = (Math.abs(r.canon.x) - 0.12) / 0.42;
      const d = new Vector3(side * (0.35 + 0.9 * t), 0.75 - 1.05 * t + (rnd() - 0.5) * 0.3, 0).addScaledVector(r.normal, 0.16);
      d.addScaledVector(r.normal, -d.dot(r.normal) * 0.9).normalize();
      const len = 0.0072 * (0.7 + 0.5 * rnd());
      const mid = r.at.clone().addScaledVector(d, len * 0.5).addScaledVector(r.normal, 0.0011);
      fine.add([r.at.clone(), mid, r.at.clone().addScaledVector(d, len).addScaledVector(r.normal, 0.0006)], 0.00019 * (1 - 0.35 * (spec.young ?? 0)), rnd(), () => r.normal);
    }
  }
  return { hair: strands.ix.length ? strands.geometry() : null, fine: fine.geometry() };
}

/**
 * Lashes along the lids' edges. `rim`: the edge from the inner corner to the outer one (rest frame, m), upper or lower.
 * Each goes with the point of the lid it grows from (`from`, for the lids' own movement).
 */
export function growLashes(rims: readonly { points: readonly { at: Vector3; id: number }[]; ball: Vector3; upper: boolean; out: number }[], length: number, seed: number): { geometry: BufferGeometry; from: Uint32Array } | null {
  const rnd = seeded(seed), hairs = new Ribbons(), from: number[] = [];
  for (const rim of rims) {
    const many = rim.upper ? 64 : 30, n = rim.points.length;
    if (n < 3) continue;
    for (let i = 0; i < many; i++) {
      const s = (i + 0.2 + 0.6 * rnd()) / many, f = s * (n - 1), k = Math.min(n - 2, Math.floor(f));
      const root = rim.points[k]!.at.clone().lerp(rim.points[k + 1]!.at, f - k);
      const away = root.clone().sub(rim.ball).normalize();
      const len = length * (rim.upper ? 1 : 0.5) * (0.55 + 0.45 * Math.sin(Math.PI * (0.12 + 0.78 * s))) * (0.8 + 0.35 * rnd()) * (0.75 + 0.4 * s);
      const lean = (s - 0.42) * 0.9 * rim.out + (rnd() - 0.5) * 0.25;
      const d = new Vector3(lean, rim.upper ? -0.12 : 0.05, 1).addScaledVector(away, 0.5).normalize();
      const up = new Vector3(lean * 0.4, rim.upper ? 1 : -1, 0.35).normalize();
      const pts = [0, 0.35, 0.7, 1].map((t) => root.clone().addScaledVector(away, -0.0002).addScaledVector(d, len * (t - 0.25 * t * t)).addScaledVector(up, len * 0.62 * t * t));
      hairs.add(pts, 0.00021, rnd(), () => away);
      for (let q = 0; q < pts.length * 2; q++) from.push(rim.points[f - k > 0.5 ? k + 1 : k]!.id);
    }
  }
  return hairs.ix.length ? { geometry: hairs.geometry(), from: Uint32Array.from(from) } : null;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** The hairline's height round the head: angle from straight ahead (radians) → canonical height. */
const LINE: readonly (readonly [number, number])[] = [[0, 7.98], [0.45, 7.97], [0.8, 7.82], [1.02, 7.62], [1.16, 7.22], [1.34, 7.12], [1.5, 7.46], [1.95, 7.5], [2.2, 7.05], [2.6, 6.8], [3.15, 6.72]];

/** Where hair grows on the scalp (0–1) by address. */
export function scalpDensity(c: { x: number; y: number; z: number }): number {
  if (c.y < 6.6) return 0;
  const a = Math.atan2(Math.abs(c.x), c.z - 0.32);
  let i = 1;
  while (i < LINE.length - 1 && LINE[i]![0] < a) i++;
  const [a0, y0] = LINE[i - 1]!, [a1, y1] = LINE[i]!;
  const line = y0 + (y1 - y0) * Math.min(1, Math.max(0, (a - a0) / (a1 - a0)));
  // not on the ear
  if (Math.abs(c.x) > 0.79 && c.y < 7.62) return 0;
  const at = c.y + 0.05 * fbm3(c.x * 7, c.y * 7, c.z * 7, 2) + 0.05 * fbm3(c.x * 19, c.y * 19, c.z * 19, 1);
  // few and fine at the edge, thick behind it
  return 0.16 * smooth(line - 0.07, line - 0.01, at) + 0.84 * smooth(line - 0.02, line + 0.17, at);
}

function browDensity(c: { x: number; y: number; z: number }, side: number, full: number): number {
  if (c.x * side < 0.1 || c.z < 0.9) return 0;
  const t = (c.x * side - 0.12) / 0.42;
  if (t < 0 || t > 1.02) return 0;
  const mid = 7.468 + 0.070 * Math.sin(Math.min(1, t * 1.2) * 1.75) - 0.055 * t * t;
  const half = 0.052 * (0.45 + 0.55 * full) * (1 - 0.62 * t) * smooth(0, 0.12, t + 0.03);
  return 1 - smooth(half * 0.55, half, Math.abs(c.y - mid));
}

export function hairMaterial(colour: string, grey: number): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: new Color(colour), roughness: 0.55, metalness: 0, side: DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uGrey = { value: grey };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 strand;\nattribute vec2 along;\nvarying vec3 vStrand;\nvarying vec2 vAlong;")
      .replace("#include <skinnormal_vertex>", "vec3 strandDir = strand;\n#ifdef USE_SKINNING\nmat4 sm = skinWeight.x * boneMatX + skinWeight.y * boneMatY + skinWeight.z * boneMatZ + skinWeight.w * boneMatW;\nsm = bindMatrixInverse * sm * bindMatrix;\nstrandDir = (sm * vec4(strand, 0.0)).xyz;\nobjectNormal = (sm * vec4(objectNormal, 0.0)).xyz;\n#endif")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvStrand = normalize(normalMatrix * strandDir);\nvAlong = along;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vStrand;\nvarying vec2 vAlong;\nuniform float uGrey;")
      .replace("#include <color_fragment>", `
        float own1 = fract(vAlong.y * 17.31), own2 = fract(vAlong.y * 91.7);
        diffuseColor.rgb *= 0.72 + 0.48 * own1;
        /* going grey: most hairs part of the way, a few not at all */
        float turned = clamp(uGrey * 1.35 + (own2 - 0.62) * 0.7, 0.0, 1.0) * step(0.001, uGrey);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.385, 0.365) * (0.82 + 0.3 * own1), turned);
        diffuseColor.rgb *= 0.60 + 0.40 * smoothstep(0.0, 0.5, vAlong.x);`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        {
          /* the two shines of hair, spread along the strand */
          vec3 T = normalize(vStrand);
          vec3 V = normalize(vViewPosition);
          #if NUM_SPOT_LIGHTS > 0
          for (int i = 0; i < NUM_SPOT_LIGHTS; i++) {
            vec3 L = normalize(spotLights[i].position - geometryPosition);
            float dl = length(spotLights[i].position - geometryPosition);
            vec3 H = normalize(L + V);
            float k = pow(max(dl, 0.1), -spotLights[i].decay);
            float s1 = sqrt(max(0.0, 1.0 - pow(dot(T, H) + 0.07 + 0.06 * own1, 2.0)));
            float s2 = sqrt(max(0.0, 1.0 - pow(dot(T, H) - 0.10 + 0.06 * own2, 2.0)));
            float face = smoothstep(-0.25, 0.4, dot(normal, L));
            reflectedLight.directSpecular += spotLights[i].color * k * face * 0.030 * (0.55 * pow(s1, 90.0) + (diffuseColor.rgb * 3.0 + 0.04) * pow(s2, 26.0));
          }
          #endif
          reflectedLight.directSpecular *= 0.8;
        }`);
  };
  m.customProgramCacheKey = () => "bedside-hair";
  return m;
}
