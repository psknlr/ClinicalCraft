/**
 * Addresses on the body. Every place is named in the mesh's own rest coordinates (`canon`, decimetres: +X the
 * patient's left, +Y towards the head, +Z the front), the same for everybody, whatever their size. Pure.
 */
import type { HumanData } from "./human-data.js";

export type Canon = readonly [number, number, number];

/** Named places the learner examines or treats: centre and how far round it counts (canonical decimetres). */
export interface Place {
  at: Canon;
  reach: number;
}

const both = (name: string, x: number, y: number, z: number, reach: number): [string, Place][] => [
  [`${name}-left`, { at: [x, y, z], reach }],
  [`${name}-right`, { at: [-x, y, z], reach }],
];

/** The body's places (`-left` / `-right`: the patient's own side). */
export const PLACES: Readonly<Record<string, Place>> = Object.fromEntries([
  ["face", { at: [0, 6.95, 1.45], reach: 0.75 }],
  ["forehead", { at: [0, 7.72, 1.42], reach: 0.42 }],
  ["mouth", { at: [0, 6.6, 1.55], reach: 0.3 }],
  ["nose", { at: [0, 6.95, 1.66], reach: 0.22 }],
  ["chin", { at: [0, 6.25, 1.42], reach: 0.25 }],
  ["scalp", { at: [0, 8.35, 0.9], reach: 0.7 }],
  ...both("eye", 0.31, 7.28, 1.36, 0.22),
  ...both("ear", 0.85, 7.2, 0.4, 0.32),
  ...both("cheek", 0.46, 6.95, 1.2, 0.3),
  ...both("jaw", 0.55, 6.5, 0.85, 0.3),
  ["neck", { at: [0, 5.95, 0.85], reach: 0.5 }],
  ["trachea", { at: [0, 5.72, 0.82], reach: 0.25 }],
  ["thyroid", { at: [0, 5.85, 0.85], reach: 0.32 }],
  ...both("neck-vein", 0.42, 5.95, 0.6, 0.35),
  ...both("supraclavicular", 0.6, 5.55, 0.55, 0.32),
  // the heart's listening places
  ["aortic", { at: [-0.32, 4.72, 1.2], reach: 0.34 }],
  ["pulmonary", { at: [0.32, 4.72, 1.2], reach: 0.34 }],
  ["tricuspid", { at: [0.24, 3.95, 1.42], reach: 0.34 }],
  ["apex", { at: [0.82, 3.7, 1.3], reach: 0.42 }],
  ["sternum", { at: [0, 4.3, 1.35], reach: 0.5 }],
  // the lungs'
  ...both("lung-upper", 0.72, 4.95, 1.0, 0.45),
  ...both("lung-mid", 0.95, 4.2, 1.25, 0.48),
  ...both("lung-base", 1.18, 3.4, 0.75, 0.55),
  ...both("chest-side", 1.3, 3.9, 0.45, 0.5),
  // the belly's nine regions
  ["epigastrium", { at: [0, 2.95, 1.55], reach: 0.45 }],
  ["umbilical", { at: [0, 2.0, 1.45], reach: 0.45 }],
  ["suprapubic", { at: [0, 1.05, 1.42], reach: 0.42 }],
  ...both("upper-belly", 0.72, 2.85, 1.35, 0.45),
  ...both("flank", 1.12, 2.1, 0.75, 0.5),
  ...both("lower-belly", 0.75, 1.25, 1.25, 0.45),
  ...both("groin", 0.72, 0.55, 1.15, 0.35),
  // the limbs
  ...both("shoulder", 1.75, 5.35, 0.3, 0.5),
  ...both("upper-arm", 2.3, 4.5, 0.3, 0.55),
  ...both("elbow", 3.1, 3.5, 0.2, 0.4),
  ...both("elbow-crease", 3.02, 3.5, 0.55, 0.42),
  ...both("forearm", 3.65, 2.95, 1.0, 0.55),
  ...both("wrist", 4.25, 2.4, 1.85, 0.32),
  ...both("hand", 4.55, 2.05, 2.25, 0.5),
  ...both("fingertip", 4.6, 1.5, 3.1, 0.4),
  ...both("hip", 1.65, 0.6, 0.4, 0.55),
  ...both("thigh", 1.4, -1.9, 0.75, 0.75),
  ...both("knee", 1.6, -3.7, 0.75, 0.5),
  ...both("shin", 1.8, -5.0, 0.55, 0.7),
  ...both("calf", 1.8, -4.9, -0.35, 0.75),
  ...both("ankle", 2.15, -7.2, 0.3, 0.45),
  ...both("foot", 2.2, -7.85, 1.1, 0.7),
  ...both("sole", 2.1, -8.1, 0.8, 0.8),
  ...both("toe", 1.95, -8.0, 1.75, 0.4),
  ["back", { at: [0, 4.2, -0.45], reach: 1.2 }],
  ["sacrum", { at: [0, 1.0, -0.7], reach: 0.6 }],
]);
export type PlaceId = keyof typeof PLACES & string;

/** The place a point on the body belongs to, among those asked for: the nearest within reach. */
export function placeAt(c: Canon, among: readonly string[], ease = 1): string | null {
  let best: string | null = null, least = 1;
  for (const id of among) {
    const p = PLACES[id];
    if (!p) continue;
    const d = Math.hypot(c[0] - p.at[0], c[1] - p.at[1], c[2] - p.at[2]) / (p.reach * ease);
    if (d <= least) {
      least = d;
      best = id;
    }
  }
  return best;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Lips, nails, palms and soles by vertex (scalp hair is `hair.ts`'s), 0–1 each: [lips, nails, 0, palms]. */
export function zonesOf(d: HumanData): Float32Array {
  const out = new Float32Array(d.vertices * 4);
  // the lips are what the shapes that fill the lips move
  for (const name of ["trait:lip-full", "trait:upperlip-full"]) {
    const t = d.targets.get(name);
    if (!t?.index) continue;
    let top = 0;
    const size: number[] = [];
    for (let i = 0; i < t.index.length; i++) {
      size[i] = Math.hypot(t.delta[i * 3]!, t.delta[i * 3 + 1]!, t.delta[i * 3 + 2]!);
      top = Math.max(top, size[i]!);
    }
    for (let i = 0; i < t.index.length; i++) {
      const v = t.index[i]!, z = d.base[v * 3 + 2]!;
      if (v < d.parts[0]!.vertices[1]) out[v * 4] = Math.max(out[v * 4]!, smooth(0.03, 0.22, size[i]! / top) * smooth(1.2, 1.35, z));
    }
  }
  const joint = (name: string, end: "head" | "tail"): Canon => {
    const b = d.bones.find((x) => x.name === name)!;
    return [d.joints[b[end] * 3]!, d.joints[b[end] * 3 + 1]!, d.joints[b[end] * 3 + 2]!];
  };
  const sub = (a: Canon, b: Canon): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a: Canon, b: Canon): [number, number, number] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a: Canon): [number, number, number] => {
    const l = Math.hypot(...a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  const dot = (a: Canon, b: Canon): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (const side of ["L", "R"] as const) {
    const m = side === "L" ? 1 : -1;
    const across = unit(sub(joint(`finger2-1.${side}`, "head"), joint(`finger5-1.${side}`, "head")));
    const along = unit(sub(joint(`finger3-2.${side}`, "head"), joint(`wrist.${side}`, "head")));
    const back = unit(cross(along, across)).map((x) => x * m) as [number, number, number];
    const tips = [1, 2, 3, 4, 5].map((f) => ({ f, from: joint(`finger${f}-3.${side}`, "head"), to: joint(`finger${f}-3.${side}`, "tail") }));
    const wrist = joint(`wrist.${side}`, "head");
    for (let v = 0; v < d.parts[0]!.vertices[1]; v++) {
      const p: Canon = [d.base[v * 3]!, d.base[v * 3 + 1]!, d.base[v * 3 + 2]!];
      if (p[0] * m < 3.6) continue;
      const from = sub(p, wrist);
      // the palm: the side of the hand away from its back
      if (dot(from, along) > -0.05) out[v * 4 + 3] = smooth(0.02, 0.1, -dot(from, back) - 0.02 * dot(from, along));
      for (const t of tips) {
        const dirn = unit(sub(t.to, t.from));
        const o = sub(p, t.from);
        const s = dot(o, dirn), len = Math.hypot(...sub(t.to, t.from));
        // the thumb's nail faces its own way
        const up = t.f === 1 ? unit([back[0] * 0.55 + across[0] * 0.8, back[1] * 0.55 + across[1] * 0.8, back[2] * 0.55 + across[2] * 0.8]) : back;
        const h = dot(o, up), w = Math.abs(dot(o, unit(cross(dirn, up))));
        if (s > len * 0.42 && s < len * 1.12 && h > 0.045 && w < 0.075) out[v * 4 + 1] = Math.max(out[v * 4 + 1]!, smooth(0.075, 0.05, w) * smooth(0.40, 0.52, s / len));
      }
    }
  }
  for (let v = 0; v < d.parts[0]!.vertices[1]; v++) if (d.base[v * 3 + 1]! < -8.02) out[v * 4 + 3] = Math.max(out[v * 4 + 3]!, smooth(-8.02, -8.1, d.base[v * 3 + 1]!));
  return out;
}

/** What is never uncovered: these parts of the mesh are not drawn at all (a gown or a sheet lies over them). */
export function covered(c: Canon, belly: boolean): boolean {
  const [x, y, z] = c, ax = Math.abs(x);
  // (out at the hip bone the skin goes on a little further, to where the turned-down sheet lies on someone sitting up)
  const edge = 0.52 - 0.8 * Math.min(1, Math.max(0, (ax - 0.95) / 0.35));
  if (y >= edge && y < 0.52) return !belly;
  if (y < edge && y > -1.25 && ax < 1.95) return true;
  if (y >= 0.52 && y < 3.3 && ax < 1.9) return !belly;
  return y >= 3.3 && y < 5.05 && ax < 1.42 && (z > -0.6 || y < 5);
}
