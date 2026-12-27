/**
 * The people of the bedside view: one body mesh, its shapes by age, sex and weight, the face's movements and the
 * rig, read from `public/human/human.bin` (packed by `scripts/people/build-human.mjs` from MakeHuman's CC0
 * assets; docs/ASSETS.md). Pure data work: no WebGL, no DOM. Lengths are metres, +Y up, +Z the way the person
 * faces, +X the person's left.
 */

export interface HumanTarget {
  name: string;
  /** Vertices moved (null: all of them, in order). */
  index: Uint16Array | null;
  delta: Int16Array;
  joints: Int16Array;
  scale: number;
}

export interface HumanPart {
  name: "body" | "tongue" | "teeth" | "eyeL" | "eyeR";
  /** First vertex and count; first quad and count. */
  vertices: [number, number];
  quads: [number, number];
}

export interface HumanBone {
  name: string;
  parent: string | null;
  head: number;
  tail: number;
}

export interface HumanData {
  unit: number;
  vertices: number;
  parts: HumanPart[];
  bones: HumanBone[];
  /** Rest positions in the mesh's own unit: the same for everybody, so a place on the body has one address. */
  base: Float32Array;
  quads: Uint16Array;
  joints: Float32Array;
  boneIndex: Uint8Array;
  boneWeight: Uint8Array;
  targets: Map<string, HumanTarget>;
}

interface PackedHeader {
  unit: number;
  vertices: number;
  parts: HumanPart[];
  bones: HumanBone[];
  base: number;
  quads: number;
  joints: number;
  boneIndex: number;
  boneWeight: number;
  targets: { name: string; scale: number; count: number; index?: number; delta: number; joints: number }[];
}

/** Read the unpacked file (`CCH1`). */
export function readHuman(buffer: ArrayBuffer): HumanData {
  const bytes = new Uint8Array(buffer);
  if (String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!) !== "CCH1") throw new Error("not a human data file");
  const length = new DataView(buffer).getUint32(4, true);
  const h = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + length))) as PackedHeader;
  const at = 8 + length;
  const quadCount = h.parts.reduce((s, p) => s + p.quads[1], 0);
  const jointCount = h.bones.length * 2;
  const targets = new Map<string, HumanTarget>();
  for (const t of h.targets)
    targets.set(t.name, {
      name: t.name,
      scale: t.scale,
      index: t.index === undefined ? null : new Uint16Array(buffer, at + t.index, t.count),
      delta: new Int16Array(buffer, at + t.delta, t.count * 3),
      joints: new Int16Array(buffer, at + t.joints, jointCount * 3),
    });
  return {
    unit: h.unit,
    vertices: h.vertices,
    parts: h.parts,
    bones: h.bones,
    base: new Float32Array(buffer, at + h.base, h.vertices * 3),
    quads: new Uint16Array(buffer, at + h.quads, quadCount * 4),
    joints: new Float32Array(buffer, at + h.joints, jointCount * 3),
    boneIndex: new Uint8Array(buffer, at + h.boneIndex, h.vertices * 4),
    boneWeight: new Uint8Array(buffer, at + h.boneWeight, h.vertices * 4),
    targets,
  };
}

/** Shape names and how much of each. */
export type Shape = Map<string, number>;

/** Who is drawn: only what the case records decides it, the face is theirs by a seed. */
export interface Physique {
  /** Years (a fraction for an infant). */
  age: number;
  sex: "female" | "male" | "other";
  /** −1 very thin … 0 average … +1 very heavy. */
  weight: number;
  /** The same seed, the same face. */
  seed: string;
  /** Weeks of a pregnancy that shows (0: none). */
  pregnant?: number;
  /** Extra shapes by name (`trait:…`), 0–1. */
  traits?: Record<string, number>;
}

const hash = (text: string): number => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};
/** A number 0–1 that belongs to this person and this feature. */
export const own = (seed: string, feature: string): number => {
  let t = (hash(`${seed}/${feature}`) + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** The ages the shapes were made at. */
const AGE_KEYS: readonly (readonly [string, number])[] = [["baby", 1], ["child", 11], ["young", 25], ["old", 88]];

/** How much of each age's shape someone of this age has. */
export function ageMix(age: number): [string, number][] {
  if (age <= AGE_KEYS[0]![1]) return [["baby", 1]];
  for (let i = 1; i < AGE_KEYS.length; i++) {
    const [a, from] = AGE_KEYS[i - 1]!, [b, to] = AGE_KEYS[i]!;
    if (age > to) continue;
    const t = (age - from) / (to - from);
    // a grown body keeps its youth longer than a straight line would have it
    const k = b === "old" ? t * t * (1.6 - 0.6 * t) : t;
    return k <= 0 ? [[a, 1]] : k >= 1 ? [[b, 1]] : [[a, 1 - k], [b, k]];
  }
  return [["old", 1]];
}

/** The shapes of a person. */
export function shapeOf(p: Physique): Shape {
  const out: Shape = new Map();
  const add = (name: string, w: number): void => {
    if (w > 1e-3) out.set(name, (out.get(name) ?? 0) + w);
  };
  const sexes: [string, number][] = p.sex === "other" ? [["female", 0.5], ["male", 0.5]] : [[p.sex, 1]];
  const w = Math.max(-1, Math.min(1, p.weight));
  for (const [sex, s] of sexes)
    for (const [age, a] of ageMix(p.age)) {
      add(`face:${sex}-${age}`, s * a);
      add(`body:${sex}-${age}-average`, s * a * (1 - Math.abs(w)));
      if (w > 0) add(`body:${sex}-${age}-max`, s * a * w);
      // very thin: muscle is gone as well as fat
      if (w < 0) {
        const wasted = Math.max(0, -w - 0.5) * 2;
        add(`body:${sex}-${age}-min`, s * a * -w * (1 - wasted));
        add(`thin:${sex}-${age}`, s * a * -w * wasted);
      }
    }
  const grown = Math.max(0, Math.min(1, (p.age - 6) / 12));
  const pair = (plus: string, minus: string, k: number): void => {
    const x = (own(p.seed, plus) - 0.5) * 2 * k * (0.35 + 0.65 * grown);
    add(`trait:${x > 0 ? plus : minus}`, Math.abs(x));
  };
  pair("head-oval", "head-square", 0.7);
  pair("head-long", "head-round", 0.7);
  pair("nose-wide", "nose-narrow", 0.75);
  pair("nose-long", "nose-short", 0.6);
  pair("nose-hump", "nose-up", 0.45);
  pair("mouth-wide", "mouth-small", 0.7);
  pair("lip-full", "lip-thin", 0.35);
  add("trait:lip-thin", 0.45);
  pair("chin-wide", "chin-narrow", 0.7);
  pair("jaw-wide", "head-heart", 0.45);
  pair("brow-low", "brow-heavy", 0.35);
  const both = (feature: string, k: number): void => void ["l", "r"].forEach((s) => add(`trait:${s}-${feature}`, k));
  both("cheek-bones-incr", own(p.seed, "bones") * 0.45 * grown);
  both("cheek-volume-decr", Math.max(0, -w) * 0.8 * grown);
  both("cheek-volume-incr", Math.max(0, w) * 0.6 + (1 - grown) * 0.3);
  both(own(p.seed, "eyes") > 0.5 ? "eye-scale-incr" : "eye-scale-decr", Math.abs(own(p.seed, "eyes") - 0.5) * 0.9);
  both("eye-bag-incr", Math.max(0, (p.age - 40) / 50) * 0.7);
  add("trait:laugh-lines", Math.max(0, (p.age - 35) / 55));
  add("trait:neck-double", Math.max(0, w) * 0.7);
  if (p.pregnant) add("trait:pregnant", Math.max(0, Math.min(1, (p.pregnant - 14) / 25)));
  for (const [k, v] of Object.entries(p.traits ?? {})) add(k.includes(":") ? k : `trait:${k}`, v);
  return out;
}

/** Positions and joints of the mesh with these shapes, in metres. */
export function shaped(d: HumanData, shape: Shape): { positions: Float32Array; joints: Float32Array } {
  const positions = d.base.slice(), joints = d.joints.slice();
  for (const [name, w] of shape) {
    const t = d.targets.get(name);
    if (!t) continue;
    const k = w * t.scale;
    if (t.index) for (let i = 0; i < t.index.length; i++) for (let a = 0; a < 3; a++) positions[t.index[i]! * 3 + a]! += t.delta[i * 3 + a]! * k;
    else for (let i = 0; i < positions.length; i++) positions[i]! += t.delta[i]! * k;
    for (let i = 0; i < joints.length; i++) joints[i]! += t.joints[i]! * k;
  }
  for (let i = 0; i < positions.length; i++) positions[i]! *= d.unit;
  for (let i = 0; i < joints.length; i++) joints[i]! *= d.unit;
  return { positions, joints };
}

/** The displacement (m) a set of shapes makes on every vertex, for a movement of the face. */
export function moved(d: HumanData, shape: Shape): Float32Array {
  const out = new Float32Array(d.vertices * 3);
  for (const [name, w] of shape) {
    const t = d.targets.get(name);
    if (!t) continue;
    const k = w * t.scale * d.unit;
    if (t.index) for (let i = 0; i < t.index.length; i++) for (let a = 0; a < 3; a++) out[t.index[i]! * 3 + a]! += t.delta[i * 3 + a]! * k;
    else for (let i = 0; i < out.length; i++) out[i]! += t.delta[i]! * k;
  }
  return out;
}
