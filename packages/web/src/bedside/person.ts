/**
 * One person, whole: skin over their own shape, eyes that look and blink, teeth, hair, brows and lashes, a gown,
 * all moved by one rig. The body in its pose is also kept as plain triangles for the aim and for what lies on it.
 */
import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Vector3,
} from "three";
import { fbm3 } from "../laparoscopy/noise.js";
import { clothMaterial, type ClothMaterial } from "./cloth.js";
import { growHair, growLashes, hairMaterial, scalpDensity, type HairStyle } from "./hair.js";
import { moved, own, shapeOf, shaped, type HumanData, type Physique } from "./human-data.js";
import { jointsAt, LYING, rigOf, rotations, skin, type BodyPose, type Rig } from "./rig.js";
import { bodyUniforms, setSigns, skinMaterial, type BodyUniforms, type SkinLook, type SkinMaterial, type SkinSign } from "./skin.js";
import { carry, carryBones, normalsOf, refine, type Refinement } from "./subdivide.js";
import { covered, zonesOf } from "./zones.js";

export interface PersonSpec extends Physique {
  look: SkinLook;
  hairStyle: HairStyle;
  /** On a pillow (default), or upright: how the hair falls. */
  lying?: boolean;
  /** 0–1 of the hairs grey. */
  grey?: number;
  /** The belly may be uncovered (never for a minor). */
  belly?: boolean;
  gown?: { colour: string; print?: string };
  without?: "lower-leg-left" | "lower-leg-right";
  /** 0–1. */
  detail?: number;
}

/** What the face does (0–1 each). */
export interface Face {
  blinkL: number;
  blinkR: number;
  open: number;
  pain: number;
  smile: number;
  /** One half of the face not moving (droop). */
  droopL: number;
  droopR: number;
}
const FACES: Record<keyof Face, [string, number][]> = {
  blinkL: [["move:eye-left-closure", 1]],
  blinkR: [["move:eye-right-closure", 1]],
  open: [["move:mouth-open", 0.9]],
  pain: [["move:eyebrows-left-down", 0.8], ["move:eyebrows-right-down", 0.8], ["move:eyebrows-left-inner-up", 0.35], ["move:eyebrows-right-inner-up", 0.35], ["move:eye-left-slit", 0.55], ["move:eye-right-slit", 0.55], ["move:mouth-retraction", 0.6], ["move:nose-left-elevation", 0.5], ["move:nose-right-elevation", 0.5], ["move:mouth-parling", 0.35]],
  smile: [["move:mouth-corner-puller", 0.8]],
  droopL: [],
  droopR: [],
};

let shared: { data: HumanData; refined: Refinement; zones: Float32Array; canon: Float32Array } | null = null;
function commonTo(data: HumanData): NonNullable<typeof shared> {
  if (shared?.data === data) return shared;
  const [, quads] = data.parts[0]!.quads;
  const refined = refine(data.quads.subarray(0, quads * 4), data.parts[0]!.vertices[1]);
  return (shared = { data, refined, zones: carry(refined, zonesOf(data), 4), canon: carry(refined, data.base, 3) });
}

export interface Person {
  /** Person's frame: feet −Y, face +Z. Put it where the person is. */
  root: Group;
  body: BodyUniforms;
  skin: SkinMaterial;
  gown: ClothMaterial | null;
  rig: Rig;
  /** The bones by name (what is worn on the head or an arm hangs on them). */
  bone(name: string): Bone;
  /** Put them in a pose. */
  pose(p: BodyPose): void;
  face(f: Partial<Face>): void;
  /** Where they look (person's frame, m; null: straight ahead) and how wide their pupils are (mm). */
  gaze(at: Vector3 | null, pupils?: { left: number; right: number }): void;
  signs(list: readonly SkinSign[]): void;
  /** The gown drawn up to this height (canonical dm; null: down), its hem gathered there. */
  lift(hem: number | null): void;
  /** Out of sight under the sheet, the gown is not drawn below this height (canonical dm). */
  tuck(from: number): void;
  /** The body as it lies now, person's frame: for the aim and the sheet. */
  surface(): { positions: Float32Array; canon: Float32Array; triangles: Uint32Array; normals: Float32Array };
  /** A place on the body (canonical dm) as it is now, person's frame (m), with the way out of the body. */
  locate(canon: readonly [number, number, number]): { at: Vector3; out: Vector3 };
  dispose(): void;
}

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The body of someone who has lost a lower leg: what lay below the cut is drawn in to a rounded stump. */
function stump(d: HumanData, low: Float32Array, left: boolean): HumanData {
  const s = left ? 1 : -1, cut = -4.7, bone = d.bones.findIndex((b) => b.name === `lowerleg01.${left ? "L" : "R"}`);
  const index = d.boneIndex.slice(), weight = d.boneWeight.slice(), count = d.parts[0]!.vertices[1];
  const mine = (v: number): boolean => d.base[v * 3]! * s > 0.4;
  const mid = [0, 0, 0];
  let n = 0;
  for (let v = 0; v < count; v++) if (mine(v) && Math.abs(d.base[v * 3 + 1]! - cut) < 0.25) {
    for (let a = 0; a < 3; a++) mid[a]! += low[v * 3 + a]!;
    n++;
  }
  for (let a = 0; a < 3; a++) mid[a]! /= n || 1;
  for (let v = 0; v < count; v++) {
    const past = cut - d.base[v * 3 + 1]!;
    if (!mine(v) || past < 0) continue;
    const t = Math.min(1, past / 0.5), r = Math.sqrt(Math.max(0, 1 - t * t));
    low[v * 3] = mid[0]! + (low[v * 3]! - mid[0]!) * r * (past < 0.5 ? 1 : 0);
    low[v * 3 + 2] = mid[2]! + (low[v * 3 + 2]! - mid[2]!) * r * (past < 0.5 ? 1 : 0);
    low[v * 3 + 1] = mid[1]! - 0.028 * t;
    for (let k = 0; k < 4; k++) (index[v * 4 + k] = k ? 0 : bone), (weight[v * 4 + k] = k ? 0 : 255);
  }
  return { ...d, boneIndex: index, boneWeight: weight };
}

/** The polynomial of `n` terms that lies closest to these points. */
function fitted(points: (readonly [number, number])[], n: number): number[] {
  const m = Array.from({ length: n }, (_, i) => Array.from({ length: n + 1 }, (_, j) => points.reduce((sum, [x, y]) => sum + x ** i * (j < n ? x ** j : y), i === j ? 1e-6 : 0)));
  for (let i = 0; i < n; i++) {
    const best = m.slice(i).reduce((had, row, k) => (Math.abs(row[i]!) > Math.abs(m[had]![i]!) ? i + k : had), i);
    [m[i], m[best]] = [m[best]!, m[i]!];
    for (let k = 0; k < n; k++) if (k !== i) {
      const f = m[k]![i]! / m[i]![i]!;
      for (let j = i; j <= n; j++) m[k]![j]! -= f * m[i]![j]!;
    }
  }
  return m.map((row, i) => row[n]! / row[i]!);
}

export function createPerson(whole: HumanData, spec: PersonSpec, body: BodyUniforms = bodyUniforms()): Person {
  const { refined, zones, canon } = commonTo(whole);
  const { positions: low, joints } = shaped(whole, shapeOf(spec));
  const data = spec.without ? stump(whole, low, spec.without === "lower-leg-left") : whole;
  // lying down the chest's soft parts settle back and to the sides
  if (spec.lying !== false && spec.age >= 14)
    for (let v = 0; v < data.parts[0]!.vertices[1]; v++) {
      const cx = data.base[v * 3]!, cy = data.base[v * 3 + 1]!, cz = data.base[v * 3 + 2]!;
      const w = smoothstep(3.3, 3.75, cy) * smoothstep(5.0, 4.5, cy) * smoothstep(1.7, 1.2, Math.abs(cx)) * smoothstep(0.6, 1.0, cz);
      if (!w) continue;
      const flat = (0.118 - 0.028 * Math.abs(cx) * Math.abs(cx)) * (joints[data.bones.find((b) => b.name === "spine01")!.head * 3 + 1]! / 0.4);
      const z = low[v * 3 + 2]!;
      if (z > flat) low[v * 3 + 2] = z - (z - flat) * 0.62 * w;
    }
  const rig = rigOf(data, joints);
  const count = data.parts[0]!.vertices[1];
  const p = carry(refined, low.subarray(0, count * 3), 3);
  const n = normalsOf(p, refined.triangles);
  const bones = carryBones(refined, data.boneIndex, data.boneWeight);
  const root = new Group();
  const owned: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => (owned.push(x), x);

  /* ---------------- the rig in the scene ---------------- */
  const skeletonBones = data.bones.map((b) => Object.assign(new Bone(), { name: b.name }));
  data.bones.forEach((_, i) => {
    const q = rig.parent[i]!;
    skeletonBones[i]!.position.copy(rig.heads[i]!).sub(q < 0 ? new Vector3() : rig.heads[q]!);
    if (q < 0) root.add(skeletonBones[i]!);
    else skeletonBones[q]!.add(skeletonBones[i]!);
  });
  const inverses = rig.heads.map((h) => new Matrix4().makeTranslation(-h.x, -h.y, -h.z));
  const skeleton = new Skeleton(skeletonBones, inverses);
  owned.push(skeleton);

  /* ---------------- skin ---------------- */
  const belly = spec.belly ?? true;
  const middle = (t: number): [number, number, number] => [0, 1, 2].map((k) => (canon[refined.triangles[t]! * 3 + k]! + canon[refined.triangles[t + 1]! * 3 + k]! + canon[refined.triangles[t + 2]! * 3 + k]!) / 3) as [number, number, number];
  const shown: number[] = [];
  for (let t = 0; t < refined.triangles.length; t += 3) if (!covered(middle(t), belly)) shown.push(refined.triangles[t]!, refined.triangles[t + 1]!, refined.triangles[t + 2]!);
  const zone = zones.slice();
  const c3 = { x: 0, y: 0, z: 0 };
  for (let v = 0; v < refined.count; v++) {
    c3.x = canon[v * 3]!;
    c3.y = canon[v * 3 + 1]!;
    c3.z = canon[v * 3 + 2]!;
    zone[v * 4 + 2] = c3.y > 6.5 ? scalpDensity(c3) : 0;
  }
  // the edge of each lid is where the skin meets the ball (kept as a negative nail)
  const balls = (["L", "R"] as const).map((side) => {
    const part = data.parts.find((x) => x.name === `eye${side}`)!, lo = [9, 9, 9], hi = [-9, -9, -9];
    for (let i = part.vertices[0]; i < part.vertices[0] + part.vertices[1]; i++) for (let a = 0; a < 3; a++) (lo[a] = Math.min(lo[a]!, low[i * 3 + a]!)), (hi[a] = Math.max(hi[a]!, low[i * 3 + a]!));
    return { at: lo.map((x, a) => (x + hi[a]!) / 2), r: (hi[1]! - lo[1]!) / 2 };
  });
  for (let v = 0; v < refined.count; v++) {
    if (canon[v * 3 + 1]! < 6.9 || canon[v * 3 + 1]! > 7.6 || canon[v * 3 + 2]! < 0.9) continue;
    for (const b of balls) {
      const dx = p[v * 3]! - b.at[0]!, dy = p[v * 3 + 1]! - b.at[1]!, dz = p[v * 3 + 2]! - b.at[2]!;
      const off = (Math.hypot(dx, dy, dz) - b.r) / b.r;
      // the narrow ledge between the ball and the lid's front: it faces the opening
      if (dz > 0 && off < 0.36) zone[v * 4 + 1] = Math.min(zone[v * 4 + 1]!, -smoothstep(0.05, 0.6, n[v * 3 + 1]! * (dy > 0 ? -1 : 1)));
    }
  }
  const g = keep(new BufferGeometry());
  g.setAttribute("position", new BufferAttribute(p, 3));
  g.setAttribute("normal", new BufferAttribute(n, 3));
  g.setAttribute("canon", new BufferAttribute(canon, 3));
  g.setAttribute("zone", new BufferAttribute(zone, 4));
  g.setAttribute("skinIndex", new BufferAttribute(bones.index, 4));
  g.setAttribute("skinWeight", new BufferAttribute(bones.weight, 4));
  g.setIndex(new BufferAttribute(Uint32Array.from(shown), 1));
  // a smile is each side's own, and so is a side that hangs
  const names = ["blinkL", "blinkR", "open", "pain", "smileL", "smileR", "droopL", "droopR"] as const;
  const reachOf = (joints[data.bones.find((b) => b.name === "head")!.tail * 3 + 1]! - joints[data.bones.find((b) => b.name === "head")!.head * 3 + 1]!) / 0.2;
  const shape = (k: (typeof names)[number]): Float32Array => {
    if (k === "droopL" || k === "droopR") {
      const out = new Float32Array(count * 3), s = k === "droopL" ? 1 : -1;
      for (let v = 0; v < count; v++) {
        const cx = data.base[v * 3]! * s, cy = data.base[v * 3 + 1]!, cz = data.base[v * 3 + 2]!;
        if (cx < 0.02 || cy < 6.1 || cy > 7.3 || cz < 0.5) continue;
        const w = Math.exp(-(((cx - 0.3) / 0.26) ** 2) - ((cy - 6.62) / 0.3) ** 2) * smoothstep(0.02, 0.16, cx);
        out[v * 3 + 1] = -0.0085 * w * reachOf;
        out[v * 3] = -0.0016 * w * s * reachOf;
      }
      return out;
    }
    const out = moved(data, new Map(FACES[k === "smileL" || k === "smileR" ? "smile" : k])).subarray(0, count * 3);
    if (k === "smileL" || k === "smileR") for (let v = 0; v < count; v++) {
      const w = smoothstep(-0.12, 0.12, data.base[v * 3]! * (k === "smileL" ? 1 : -1));
      for (let a = 0; a < 3; a++) out[v * 3 + a] = out[v * 3 + a]! * w;
    }
    return out;
  };
  // the edges of the lids, from the inner corner to the outer one
  const rims = balls.flatMap((b, k) => [true, false].map((upper) => {
    const best = new Map<number, { at: Vector3; id: number; off: number }>(), out = k === 0 ? 1 : -1, N = 22;
    for (let v = 0; v < refined.count; v++) {
      if (canon[v * 3 + 1]! < 6.9 || canon[v * 3 + 1]! > 7.6 || canon[v * 3 + 2]! < 0.9) continue;
      const d = new Vector3(p[v * 3]! - b.at[0]!, p[v * 3 + 1]! - b.at[1]!, p[v * 3 + 2]! - b.at[2]!), len = d.length();
      if (d.z < 0.25 * b.r || upper !== d.y > -0.02 * b.r || len > b.r * 1.36 || len < b.r * 1.02 || n[v * 3 + 1]! * (upper ? -1 : 1) < 0.3) continue;
      // the rim is the front edge of the ledge
      const x = (d.x / b.r) * out, bin = Math.floor(((x + 1.02) / 2.04) * N);
      if (bin < 0 || bin >= N) continue;
      const off = -len / b.r, had = best.get(bin);
      if (!had || off < had.off) best.set(bin, { at: new Vector3(p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!), id: v, off });
    }
    return { points: [...best].sort((q, w) => q[0] - w[0]).map(([, x]) => x), ball: new Vector3(...(b.at as [number, number, number])), upper, out };
  }));
  /** Lids that meet: each slides over the ball to one line, however wide this face's eyes are and whatever their slant. */
  const shutting = (k: 0 | 1): Float32Array => {
    const by = new Float32Array(refined.count * 3), b = balls[k]!, r = b.r;
    const near: { v: number; x: number; y: number; z: number; len: number }[] = [];
    for (let v = 0; v < refined.count; v++) {
      if (canon[v * 3 + 1]! < 6.7 || canon[v * 3 + 1]! > 7.8 || canon[v * 3 + 2]! < 0.7) continue;
      const x = (p[v * 3]! - b.at[0]!) / r, y = (p[v * 3 + 1]! - b.at[1]!) / r, z = (p[v * 3 + 2]! - b.at[2]!) / r, len = Math.hypot(x, y, z);
      if (len < 2.2 && z > -0.2) near.push({ v, x, y, z, len });
    }
    // the line of each lid's edge, through the ledge that lies against the ball
    const line = (upper: boolean): { at: (x: number) => number; from: number; to: number } => {
      let pts = near.filter((q) => q.z > 0.2 && q.len < 1.25 && q.y > 0 === upper && zone[q.v * 4 + 1]! < -0.45);
      let c = [0, 0, 0, 0, 0];
      const at = (x: number): number => c.reduceRight((sum, a) => sum * x + a, 0);
      for (let round = 0; round < 3 && pts.length > 8; round++) {
        if (round) pts = pts.filter((q) => Math.abs(q.y - at(q.x)) < 0.14 / round);
        c = fitted(pts.map((q) => [q.x, q.y] as const), 5);
      }
      const xs = pts.map((q) => q.x).sort((m, w) => m - w);
      return { at, from: xs[0] ?? 0, to: xs[xs.length - 1] ?? 0 };
    };
    const up = line(true), low = line(false), from = Math.max(up.from, low.from), to = Math.min(up.to, low.to);
    if (to - from < 0.4) return by;
    for (const q of near) {
      const x = Math.min(to, Math.max(from, q.x)), beyond = Math.max(0, from - q.x, q.x - to);
      const yu = up.at(x), yl = low.at(x), gap = Math.max(0, yu - yl) * smoothstep(0.34, 0, beyond);
      const upper = q.y > (yu + yl) / 2;
      const away = upper ? q.y - yu : yl - q.y, w = 1 - smoothstep(0.02, upper ? 0.95 : 0.6, away);
      const dy = upper ? -(gap * 0.84 + 0.015) * w : gap * 0.16 * w;
      if (gap < 1e-4 || !w) continue;
      const y = q.y + dy, reach = q.len + 0.02 * w, z = Math.sqrt(Math.max(0.02, reach * reach - q.x * q.x - y * y));
      by[q.v * 3 + 1] = dy * r;
      if (q.z > 0.15) by[q.v * 3 + 2] = (z - q.z) * r * w;
    }
    return by;
  };
  g.morphAttributes.position = names.map((k) => {
    const a = new BufferAttribute(k === "blinkL" || k === "blinkR" ? shutting(k === "blinkL" ? 0 : 1) : carry(refined, shape(k), 3), 3);
    a.name = k;
    return a;
  });
  g.morphTargetsRelative = true;
  const skinMat = keep(skinMaterial(body, spec.look));
  const looks: Face = { blinkL: 0, blinkR: 0, open: 0, pain: 0, smile: 0, droopL: 0, droopR: 0 };
  const mesh = new SkinnedMesh(g, skinMat);
  mesh.name = "skin";
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.bind(skeleton, new Matrix4());
  root.add(mesh);

  /* ---------------- eyes, teeth, tongue ---------------- */
  const head = skeletonBones[rig.index.get("head")!]!;
  const headAt = rig.heads[rig.index.get("head")!]!;
  const eyes = (["L", "R"] as const).map((side) => {
    const part = data.parts.find((x) => x.name === `eye${side}`)!;
    const lo = new Vector3(9, 9, 9), hi = new Vector3(-9, -9, -9), v = new Vector3();
    for (let i = part.vertices[0]; i < part.vertices[0] + part.vertices[1]; i++) {
      v.fromArray(low, i * 3);
      lo.min(v);
      hi.max(v);
    }
    const r = (hi.y - lo.y) / 2;
    const at = lo.clone().add(hi).multiplyScalar(0.5);
    const mat = keep(eyeMaterial(spec.look.hair));
    const eye = new Mesh(keep(eyeGeometry()), mat);
    eye.scale.setScalar(r * 0.985);
    eye.position.copy(at).sub(headAt);
    eye.receiveShadow = true;
    head.add(eye);
    return { eye, mat, at, r };
  });
  for (const part of data.parts.filter((x) => x.name === "teeth" || x.name === "tongue")) {
    const tg = keep(new BufferGeometry());
    const [first, many] = part.vertices;
    tg.setAttribute("position", new BufferAttribute(low.slice(first * 3, (first + many) * 3).map((x, i) => x - headAt.getComponent(i % 3)), 3));
    const ix: number[] = [];
    for (let q = part.quads[0]; q < part.quads[0] + part.quads[1]; q++) {
      const [a, b, c, d] = [0, 1, 2, 3].map((k) => data.quads[q * 4 + k]! - first) as [number, number, number, number];
      ix.push(a, b, c, a, c, d);
    }
    tg.setIndex(ix);
    tg.computeVertexNormals();
    const m = new Mesh(tg, keep(new MeshPhysicalMaterial({ color: part.name === "teeth" ? "#6d6350" : "#7a322e", roughness: 0.5, envMapIntensity: 0.35 })));
    head.add(m);
  }

  let lashMesh: Mesh | null = null;

  /* ---------------- hair ---------------- */
  const centre = headAt.clone().add(new Vector3(0, 0.055, 0.022).multiplyScalar((rig.heads[rig.index.get("eye.L")!]!.y - headAt.y) / 0.031));
  const scalp = { positions: p, normals: n, canon, zone, triangles: refined.triangles };
  const infant = spec.age < 2.5;
  const brow = (spec.sex === "female" ? 0.42 : spec.sex === "male" ? 0.9 : 0.65) * (0.75 + 0.5 * own(spec.seed, "brow")) * (spec.age < 14 ? 0.7 : 1);
  skinMat.brow(brow, spec.grey ?? 0);
  const grown = growHair(scalp, centre, { style: infant ? "short" : spec.hairStyle, seed: Math.floor(own(spec.seed, "hair") * 1e6), down: spec.lying === false ? new Vector3(0, -1, -0.12) : new Vector3(0, -0.12, -1).normalize(), rest: spec.lying === false ? undefined : centre.z - 0.084, detail: (spec.detail ?? 1) * (infant ? 0.5 : 1), young: Math.max(0, 1 - spec.age / 14), brow, crop: infant ? 0.42 : 1, thin: infant ? 0.45 : Math.max(0, (spec.age - 55) / 60) * (spec.sex === "male" ? 1 : 0.6) });
  const hairMat = keep(hairMaterial(spec.look.hair, spec.grey ?? 0));
  for (const geo of [grown.hair, grown.fine]) {
    if (!geo) continue;
    keep(geo).translate(-headAt.x, -headAt.y, -headAt.z);
    const m = new Mesh(geo, hairMat);
    m.castShadow = geo === grown.hair;
    m.receiveShadow = true;
    m.name = geo === grown.hair ? "hair" : "brows";
    head.add(m);
  }

  /* ---------------- lashes ---------------- */
  {
    const lashes = growLashes(rims, 0.0078 * reachOf * (spec.sex === "male" ? 0.8 : 1), Math.floor(own(spec.seed, "lash") * 1e6));
    if (lashes) {
      const lg = keep(lashes.geometry);
      lg.translate(-headAt.x, -headAt.y, -headAt.z);
      lg.morphAttributes.position = g.morphAttributes.position!.map((whole) => {
        const a = whole.array, out = new Float32Array(lashes.from.length * 3);
        const shut = whole.name.startsWith("blink"), tips = lg.getAttribute("position");
        lashes.from.forEach((v, i) => void ((out[i * 3] = a[v * 3]!), (out[i * 3 + 1] = a[v * 3 + 1]!), (out[i * 3 + 2] = a[v * 3 + 2]!)));
        // an upper lash points down once its lid is shut
        if (shut) lashes.from.forEach((v, i) => {
          const rise = tips.getY(i) + headAt.y - p[v * 3 + 1]!;
          if (out[i * 3 + 1]! < -1e-5 && rise > 0) out[i * 3 + 1]! -= rise * 1.7;
        });
        const m = new BufferAttribute(out, 3);
        m.name = whole.name;
        return m;
      });
      lg.morphTargetsRelative = true;
      lashMesh = new Mesh(lg, keep(hairMaterial(spec.look.hair, 0)));
      lashMesh.name = "lashes";
      head.add(lashMesh);
    }
  }

  /* ---------------- the gown ---------------- */
  let gownMat: ClothMaterial | null = null, rollMat: ClothMaterial | null = null, gathered: Mesh | null = null;
  if (spec.gown) {
    gownMat = keep(clothMaterial(body, { ...spec.gown, print: spec.gown.print, worn: true, weave: 1, folds: 1 }));
    rollMat = keep(clothMaterial(body, { ...spec.gown, weave: 1, folds: 1.6 }));
    const gown = new SkinnedMesh(keep(gownGeometry(refined, p, canon, bones)), gownMat);
    gown.name = "gown";
    gown.castShadow = gown.receiveShadow = true;
    gown.frustumCulled = false;
    gown.bind(skeleton, new Matrix4());
    root.add(gown);
  }

  /* ---------------- lying there ---------------- */
  let now: { positions: Float32Array; canon: Float32Array; triangles: Uint32Array; normals: Float32Array } | null = null;
  let q: Quaternion[] = [], at: Vector3[] = [];
  const lowTri = ((): Uint32Array => {
    const [first, many] = data.parts[0]!.quads;
    const t: number[] = [];
    for (let i = first; i < first + many; i++) {
      const [a, b, c, d] = [0, 1, 2, 3].map((k) => data.quads[i * 4 + k]!) as [number, number, number, number];
      t.push(a, b, c);
      if (d !== c) t.push(a, c, d);
    }
    return Uint32Array.from(t);
  })();
  const pose = (b: BodyPose): void => {
    q = rotations(rig, b);
    at = jointsAt(rig, q);
    data.bones.forEach((_, i) => {
      const u = rig.parent[i]!;
      skeletonBones[i]!.quaternion.copy(u < 0 ? q[i]! : q[u]!.clone().invert().multiply(q[i]!));
    });
    now = null;
  };
  let bellied = 0;
  const surface = (): NonNullable<typeof now> => {
    if (now && bellied === body.uBelly.value) return now;
    bellied = body.uBelly.value;
    // the same dome as the drawn skin has (`bodyMove`), for what lies on it
    const full = bellied ? low.slice() : low;
    if (bellied)
      for (let v = 0; v < count; v++) {
        const dome = (1 - smoothstep(0, 1, Math.hypot(data.base[v * 3]! / 1.55, (data.base[v * 3 + 1]! - 1.75) / 1.6))) * smoothstep(0.1, 0.9, data.base[v * 3 + 2]!);
        full[v * 3 + 2]! += bellied * dome * (2 - dome);
      }
    const s = skin(rig, full, q, at, count);
    return (now = { positions: s, canon: data.base.subarray(0, count * 3) as Float32Array, triangles: lowTri, normals: normalsOf(s, lowTri) });
  };
  pose(LYING);
  const ahead = new Vector3(0, 0, 1);
  return {
    root,
    body,
    skin: skinMat,
    gown: gownMat,
    rig,
    bone: (name) => skeletonBones[rig.index.get(name)!]!,
    pose,
    face(f) {
      Object.assign(looks, f);
      const v = { ...looks, smileL: looks.smile * (1 - looks.droopL), smileR: looks.smile * (1 - looks.droopR) };
      names.forEach((k, i) => {
        mesh.morphTargetInfluences![i] = v[k];
        if (lashMesh) lashMesh.morphTargetInfluences![i] = v[k];
      });
    },
    gaze(target, pupils) {
      const hq = q[rig.index.get("head")!]!.clone().invert(), hp = at[rig.index.get("head")!]!;
      eyes.forEach((e, i) => {
        const d = target ? target.clone().sub(hp).applyQuaternion(hq).sub(e.eye.position).normalize() : ahead.clone();
        // eyes turn only so far
        const limit = 0.55;
        const yaw = Math.max(-limit, Math.min(limit, Math.atan2(d.x, d.z))), pitch = Math.max(-0.2, Math.min(0.2, Math.asin(d.y)));
        e.eye.quaternion.setFromUnitVectors(ahead, new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)));
        if (pupils) e.mat.userData.pupil.value = (i === 0 ? pupils.left : pupils.right) / 12;
      });
    },
    signs: (list) => setSigns(body, list),
    tuck(from) {
      if (gownMat && !gathered) gownMat.hem.value.x = from;
    },
    lift(hem) {
      if (!gownMat) return;
      gownMat.hem.value.x = hem ?? -99;
      gathered?.geometry.dispose();
      gathered?.removeFromParent();
      gathered = null;
      if (hem === null) return;
      const roll = gather(surface(), hem);
      if (!roll) return;
      gathered = new Mesh(roll, rollMat!);
      gathered.castShadow = gathered.receiveShadow = true;
      gathered.name = "hem";
      root.add(gathered);
    },
    surface,
    locate(c) {
      const s = surface();
      let best = 0, least = Infinity;
      for (let i = 0; i < count; i++) {
        const d = (s.canon[i * 3]! - c[0]) ** 2 + (s.canon[i * 3 + 1]! - c[1]) ** 2 + (s.canon[i * 3 + 2]! - c[2]) ** 2;
        if (d < least) (least = d), (best = i);
      }
      return { at: new Vector3().fromArray(s.positions, best * 3), out: new Vector3().fromArray(s.normals, best * 3) };
    },
    dispose() {
      gathered?.geometry.dispose();
      for (const x of owned) x.dispose();
      root.removeFromParent();
    },
  };
}

/* ---------------- the eye ---------------- */

/** A ball with the cornea's bulge in front (radius 1, looking +Z). */
function eyeGeometry(): BufferGeometry {
  const g = new SphereGeometry(1, 40, 28);
  g.rotateX(Math.PI / 2);
  const a = g.getAttribute("position");
  for (let i = 0; i < a.count; i++) {
    const r = Math.hypot(a.getX(i), a.getY(i));
    if (a.getZ(i) > 0) a.setZ(i, a.getZ(i) + 0.085 * (1 - smoothstep(0.2, 0.56, r)));
  }
  g.computeVertexNormals();
  return g;
}

function eyeMaterial(hair: string): MeshPhysicalMaterial {
  const m = new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.02 });
  const dark = new Color(hair).getHSL({ h: 0, s: 0, l: 0 }).l < 0.3;
  const pupil = { value: 3.2 / 12 };
  m.userData.pupil = pupil;
  m.onBeforeCompile = (s) => {
    s.uniforms.uPupil = pupil;
    s.uniforms.uIris = { value: new Color(dark ? "#4a2c1a" : "#6a4a2c") };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vBall;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvBall = position;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vBall; uniform float uPupil; uniform vec3 uIris;
        float eh(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float en(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(eh(i), eh(i + vec2(1.0, 0.0)), f.x), mix(eh(i + vec2(0.0, 1.0)), eh(i + vec2(1.0, 1.0)), f.x), f.y); }`)
      .replace("#include <color_fragment>", `
        float er = length(vBall.xy); float ea = atan(vBall.y, vBall.x);
        const float IR = 0.475;
        vec3 white = mix(vec3(0.70, 0.66, 0.62), vec3(0.62, 0.44, 0.38), smoothstep(0.55, 1.0, er) * 0.75);
        float vv = smoothstep(0.62, 0.72, en(vec2(ea * 9.0 + 2.0 * en(vec2(er * 9.0, ea * 3.0)), er * 3.0)));
        white = mix(white, vec3(0.55, 0.10, 0.08), vv * 0.35 * smoothstep(0.5, 0.95, er));
        float fib = en(vec2(ea * 26.0, er * 6.0)) * 0.6 + en(vec2(ea * 61.0, er * 13.0)) * 0.4;
        vec3 iris = uIris * (0.35 + 1.25 * fib) * (0.7 + 0.8 * smoothstep(IR, uPupil, er));
        iris *= 1.0 - 0.75 * smoothstep(IR * 0.80, IR, er);
        iris = mix(vec3(0.004), iris, smoothstep(uPupil - 0.02, uPupil + 0.02, er));
        diffuseColor.rgb = vBall.z > 0.0 ? mix(iris, white, smoothstep(IR - 0.035, IR + 0.03, er)) : white;
        /* the lids shade the ball */
        diffuseColor.rgb *= 0.45 + 0.55 * smoothstep(0.72, 0.10, abs(vBall.y - 0.06) + 0.28 * max(0.0, vBall.y));`)
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\nmaterial.clearcoat = 1.0;");
  };
  m.customProgramCacheKey = () => "bedside-eye";
  return m;
}

/* ---------------- the gown ---------------- */

/** A hospital gown cut from the body's own surface, let out and smoothed so nothing shows through, with its folds. */
function gownGeometry(r: Refinement, p: Float32Array, canon: Float32Array, bones: { index: Uint8Array; weight: Float32Array }): BufferGeometry {
  const inGown = (v: number): boolean => {
    const x = Math.abs(canon[v * 3]!), y = canon[v * 3 + 1]!, z = canon[v * 3 + 2]!;
    const neck = 5.50 + 0.2 * smoothstep(0.6, -0.2, z) + 0.1 * x;
    if (y > neck && x < 1.05) return false;
    if (y > 5.95) return false;
    return y > 0.2 && x < 2.75 && (x < 1.95 || y > 3.5);
  };
  const map = new Map<number, number>(), ids: number[] = [], tri: number[] = [];
  const id = (v: number): number => {
    let k = map.get(v);
    if (k === undefined) map.set(v, (k = ids.push(v) - 1));
    return k;
  };
  for (let t = 0; t < r.triangles.length; t += 3) {
    const f = [r.triangles[t]!, r.triangles[t + 1]!, r.triangles[t + 2]!];
    if (f.every(inGown)) tri.push(...f.map(id));
  }
  const near: Set<number>[] = ids.map(() => new Set());
  for (let t = 0; t < tri.length; t += 3) for (let k = 0; k < 3; k++) near[tri[t + k]!]!.add(tri[t + ((k + 1) % 3)]!).add(tri[t + ((k + 2) % 3)]!);
  // cloth follows the body's broad shape, not its detail: what it lies on is the surface with its small relief gone
  const tris = Uint32Array.from(tri);
  let on = new Float32Array(ids.length * 3);
  ids.forEach((v, i) => {
    for (let a = 0; a < 3; a++) on[i * 3 + a] = p[v * 3 + a]!;
  });
  // (the chest: each point at the mean depth of what lies within a few centimetres of it, by area)
  const chest = ids.map((v) => smoothstep(2.6, 3.2, canon[v * 3 + 1]!) * smoothstep(5.3, 4.8, canon[v * 3 + 1]!) * smoothstep(0.3, 0.8, canon[v * 3 + 2]!) * smoothstep(1.95, 1.6, Math.abs(canon[v * 3]!)));
  const area = new Float32Array(ids.length);
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t]! * 3, tris[t + 1]! * 3, tris[t + 2]! * 3];
    const size = Math.abs((on[b]! - on[a]!) * (on[c + 1]! - on[a + 1]!) - (on[c]! - on[a]!) * (on[b + 1]! - on[a + 1]!));
    for (const v of [a, b, c]) area[v / 3]! += size;
  }
  const front = ids.map((_, i) => i).filter((i) => canon[ids[i]! * 3 + 2]! > 0.3);
  const span = (k: number): number => on.reduce((m, x, i) => (i % 3 === k ? Math.max(m, x) : m), -9) - on.reduce((m, x, i) => (i % 3 === k ? Math.min(m, x) : m), 9);
  const reach = 0.021 * Math.min(1, span(1) / 0.6);
  const flat = on.slice();
  chest.forEach((w, i) => {
    if (!w) return;
    let sum = 0, all = 0;
    for (const k of front) {
      const d = ((on[k * 3]! - on[i * 3]!) ** 2 + (on[k * 3 + 1]! - on[i * 3 + 1]!) ** 2) / (reach * reach);
      if (d > 9) continue;
      const g = Math.exp(-d / 2) * area[k]!;
      sum += g * on[k * 3 + 2]!;
      all += g;
    }
    if (all) flat[i * 3 + 2] = on[i * 3 + 2]! + (sum / all - on[i * 3 + 2]!) * w;
  });
  on = flat;
  const off = normalsOf(on, tris);
  let q = on.map((x, i) => x + off[i]! * 0.012);
  // cloth spans the hollows: smoothing that only ever lets out
  for (let round = 0; round < 60; round++) {
    const next = q.slice();
    near.forEach((s, i) => {
      if (s.size < 5) return;
      for (let a = 0; a < 3; a++) {
        let m = 0;
        for (const k of s) m += q[k * 3 + a]!;
        next[i * 3 + a] = q[i * 3 + a]! * 0.4 + (m / s.size) * 0.6;
      }
      const d = [0, 1, 2].map((a) => next[i * 3 + a]! - on[i * 3 + a]!) as [number, number, number];
      const out = d[0] * off[i * 3]! + d[1] * off[i * 3 + 1]! + d[2] * off[i * 3 + 2]!;
      if (out < 0.008) for (let a = 0; a < 3; a++) next[i * 3 + a]! += off[i * 3 + a]! * (0.008 - out) * 0.8;
      // and never far from the body
      const far = Math.hypot(...d);
      if (far > 0.045) for (let a = 0; a < 3; a++) next[i * 3 + a] = on[i * 3 + a]! + (d[a]! * 0.045) / far;
    });
    q = next;
  }
  let nn = normalsOf(q, tris);
  ids.forEach((v, i) => {
    const x = q[i * 3]! * 100, y = q[i * 3 + 1]! * 100, z = q[i * 3 + 2]! * 100;
    const fold = fbm3(x * 0.17, y * 0.045, z * 0.17, 2) + 0.35 * fbm3(x * 0.34 + 9, y * 0.10, z * 0.32, 2);
    const h = 0.0062 * fold + 0.002;
    for (let a = 0; a < 3; a++) q[i * 3 + a]! += nn[i * 3 + a]! * Math.max(-0.002, h);
  });
  nn = normalsOf(q, tris);
  const g = new BufferGeometry();
  const pick = (src: Float32Array | Uint8Array, size: number): Float32Array | Uint8Array => {
    const out = src instanceof Uint8Array ? new Uint8Array(ids.length * size) : new Float32Array(ids.length * size);
    ids.forEach((v, i) => {
      for (let a = 0; a < size; a++) out[i * size + a] = src[v * size + a]!;
    });
    return out;
  };
  g.setAttribute("position", new BufferAttribute(q, 3));
  g.setAttribute("normal", new BufferAttribute(nn, 3));
  g.setAttribute("canon", new BufferAttribute(pick(canon, 3), 3));
  g.setAttribute("skinIndex", new BufferAttribute(pick(bones.index, 4), 4));
  g.setAttribute("skinWeight", new BufferAttribute(pick(bones.weight, 4), 4));
  g.setIndex(new BufferAttribute(tris, 1));
  return g;
}



/** The gown's hem gathered in a soft roll across the front of the trunk at a height (canonical dm). */
function gather(s: { positions: Float32Array; canon: Float32Array; normals: Float32Array; triangles: Uint32Array }, y: number): BufferGeometry | null {
  const cut: { a: number; at: Vector3; out: Vector3 }[] = [];
  const v = new Vector3(), n = new Vector3(), u = new Vector3();
  for (let t = 0; t < s.triangles.length; t++) {
    const i = s.triangles[t]!, j = s.triangles[t % 3 === 2 ? t - 2 : t + 1]!;
    const yi = s.canon[i * 3 + 1]!, yj = s.canon[j * 3 + 1]!;
    if (i > j || (yi - y) * (yj - y) > 0 || yi === yj) continue;
    const k = (y - yi) / (yj - yi);
    const cx = s.canon[i * 3]! + (s.canon[j * 3]! - s.canon[i * 3]!) * k, cz = s.canon[i * 3 + 2]! + (s.canon[j * 3 + 2]! - s.canon[i * 3 + 2]!) * k;
    if (Math.abs(cx) > 1.9) continue;
    v.fromArray(s.positions, i * 3).lerp(u.fromArray(s.positions, j * 3), k);
    n.fromArray(s.normals, i * 3).lerp(u.fromArray(s.normals, j * 3), k).normalize();
    cut.push({ a: Math.atan2(cx, cz - 0.45), at: v.clone(), out: n.clone() });
  }
  const line = cut.filter((c) => Math.abs(c.a) < 2.15).sort((p, q) => p.a - q.a);
  if (line.length < 8) return null;
  const N = 96, M = 14;
  const at = (a: number): { p: Vector3; o: Vector3 } => {
    const p = new Vector3(), o = new Vector3();
    let w = 0;
    for (const c of line) {
      const g = Math.exp(-((c.a - a) ** 2) / 0.02);
      p.addScaledVector(c.at, g);
      o.addScaledVector(c.out, g);
      w += g;
    }
    return { p: p.divideScalar(w || 1), o: o.normalize() };
  };
  const pts = Array.from({ length: N + 1 }, (_, i) => at(-2.1 + (4.2 * i) / N));
  const pos: number[] = [], ix: number[] = [];
  const tan = new Vector3(), up = new Vector3();
  pts.forEach((c, i) => {
    tan.copy(pts[Math.min(N, i + 1)]!.p).sub(pts[Math.max(0, i - 1)]!.p).normalize();
    up.crossVectors(tan, c.o).normalize();
    const r = 0.017 * (1 + 0.3 * fbm3(i * 0.16, 2, y, 2));
    for (let k = 0; k <= M; k++) {
      const b = (k / M) * Math.PI * 2;
      const f = 1 + 0.26 * fbm3(i * 0.33, Math.cos(b) * 1.3 + 4, Math.sin(b) * 1.3, 2);
      const q = c.p.clone().addScaledVector(c.o, 0.011 + Math.cos(b) * r * f * 0.85).addScaledVector(up, Math.sin(b) * r * f * 1.5);
      pos.push(q.x, q.y, q.z);
    }
  });
  for (let i = 0; i < N; i++)
    for (let k = 0; k < M; k++) {
      const a = i * (M + 1) + k;
      ix.push(a, a + M + 1, a + 1, a + 1, a + M + 1, a + M + 2);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(Float32Array.from(pos), 3));
  g.setIndex(ix);
  g.computeVertexNormals();
  return g;
}
