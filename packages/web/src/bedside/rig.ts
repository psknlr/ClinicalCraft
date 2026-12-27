/**
 * How a person lies, sits and moves: the direction of every limb in the person's own frame, turned into bone
 * rotations, and the same body worked out on the CPU (for the aim, the sheet that falls over it and the bed it
 * rests on). Pure mathematics over three's vectors: no WebGL, no DOM.
 */
import { Matrix4, Quaternion, Vector3 } from "three";
import type { HumanData } from "./human-data.js";

/** Directions in the person's frame: +X their left, +Y towards the head, +Z the way they face. */
export type Dir = readonly [number, number, number];

export interface ArmPose {
  upper: Dir;
  lower: Dir;
  hand: Dir;
  /** Turn of the forearm and hand about their length (degrees; + turns the palm forward). */
  turn: number;
  /** How far the fingers curl (0 straight … 1 a fist). */
  curl: number;
}
export interface LegPose {
  upper: Dir;
  lower: Dir;
  foot: Dir;
  /** Turn of the whole leg outwards (degrees). */
  out: number;
}
export interface BodyPose {
  /** How far the trunk is raised from the legs (degrees): 0 flat, 90 upright. */
  raise: number;
  /** Turn and nod of the head against the trunk (degrees): + to the left, + chin down, + left ear down. */
  head: { turn: number; nod: number; tilt: number };
  armL: ArmPose;
  armR: ArmPose;
  legL: LegPose;
  legR: LegPose;
}

const ARM: ArmPose = { upper: [0.27, -0.95, -0.03], lower: [0.13, -0.97, 0.16], hand: [0.03, -0.98, 0.02], turn: 34, curl: 0.3 };
const LEG: LegPose = { upper: [0.045, -0.998, 0.03], lower: [0.02, -0.999, -0.04], foot: [0.16, -0.5, 0.85], out: 12 };

export const LYING: BodyPose = { raise: 0, head: { turn: 0, nod: 12, tilt: 0 }, armL: ARM, armR: ARM, legL: LEG, legR: LEG };

/** A pose with some of it changed. */
export function posed(base: BodyPose, change: Partial<Omit<BodyPose, "head">> & { head?: Partial<BodyPose["head"]> }): BodyPose {
  return { ...base, ...change, head: { ...base.head, ...change.head } };
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const lerpDir = (a: Dir, b: Dir, t: number): Dir => {
  const v = new Vector3(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t));
  if (v.lengthSq() < 1e-6) return b;
  v.normalize();
  return [v.x, v.y, v.z];
};
const mixArm = (a: ArmPose, b: ArmPose, t: number): ArmPose => ({ upper: lerpDir(a.upper, b.upper, t), lower: lerpDir(a.lower, b.lower, t), hand: lerpDir(a.hand, b.hand, t), turn: lerp(a.turn, b.turn, t), curl: lerp(a.curl, b.curl, t) });
const mixLeg = (a: LegPose, b: LegPose, t: number): LegPose => ({ upper: lerpDir(a.upper, b.upper, t), lower: lerpDir(a.lower, b.lower, t), foot: lerpDir(a.foot, b.foot, t), out: lerp(a.out, b.out, t) });
/** Part of the way from one pose to another. */
export function between(a: BodyPose, b: BodyPose, t: number): BodyPose {
  if (t <= 0) return a;
  if (t >= 1) return b;
  return {
    raise: lerp(a.raise, b.raise, t),
    head: { turn: lerp(a.head.turn, b.head.turn, t), nod: lerp(a.head.nod, b.head.nod, t), tilt: lerp(a.head.tilt, b.head.tilt, t) },
    armL: mixArm(a.armL, b.armL, t),
    armR: mixArm(a.armR, b.armR, t),
    legL: mixLeg(a.legL, b.legL, t),
    legR: mixLeg(a.legR, b.legR, t),
  };
}

const RAD = Math.PI / 180;
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);

export interface Rig {
  data: HumanData;
  /** Each bone's joint at rest (m). */
  heads: Vector3[];
  tails: Vector3[];
  parent: number[];
  index: Map<string, number>;
}

export function rigOf(data: HumanData, joints: Float32Array): Rig {
  const index = new Map(data.bones.map((b, i) => [b.name, i]));
  const at = (j: number): Vector3 => new Vector3(joints[j * 3], joints[j * 3 + 1], joints[j * 3 + 2]);
  return { data, index, heads: data.bones.map((b) => at(b.head)), tails: data.bones.map((b) => at(b.tail)), parent: data.bones.map((b) => (b.parent === null ? -1 : index.get(b.parent)!)) };
}

/** The rotation of every bone in the person's frame (rest is no rotation). */
export function rotations(rig: Rig, pose: BodyPose): Quaternion[] {
  const q: (Quaternion | null)[] = rig.parent.map(() => null);
  const at = (name: string): number => rig.index.get(name) ?? -1;
  const set = (name: string, value: Quaternion): void => {
    const i = at(name);
    if (i >= 0) q[i] = value;
  };
  const about = (axis: Vector3, deg: number): Quaternion => new Quaternion().setFromAxisAngle(axis, deg * RAD);
  // the trunk comes up from the hips: the pelvis takes over half, the lower back the rest
  const raise = pose.raise;
  set("root", about(X, raise * 0.62));
  set("spine05", about(X, raise * 0.72));
  set("spine04", about(X, raise * 0.84));
  set("spine03", about(X, raise * 0.94));
  const trunk = about(X, raise);
  for (const s of ["spine02", "spine01"]) set(s, trunk);
  const neck = (k: number): Quaternion => trunk.clone().multiply(about(Y, pose.head.turn * k)).multiply(about(X, pose.head.nod * k)).multiply(about(Z, -pose.head.tilt * k));
  set("neck01", neck(0.25));
  set("neck02", neck(0.45));
  set("neck03", neck(0.65));
  set("head", neck(1));
  for (const side of ["L", "R"] as const) {
    const m = side === "L" ? 1 : -1;
    const arm = side === "L" ? pose.armL : pose.armR, leg = side === "L" ? pose.legL : pose.legR;
    const dir = (d: Dir): Vector3 => new Vector3(d[0] * m, d[1], d[2]).normalize();
    /** Turn a bone's rest direction (from one joint to another) to a direction, with a twist about it. */
    const point = (from: string, to: string, d: Vector3, twist: number): Quaternion => {
      const rest = rig.heads[at(to)]!.clone().sub(rig.heads[at(from)]!).normalize();
      return new Quaternion().setFromAxisAngle(d, twist * RAD * m).multiply(new Quaternion().setFromUnitVectors(rest, d));
    };
    const inTrunk = (d: Dir): Vector3 => dir(d).applyQuaternion(trunk);
    const up = point(`upperarm01.${side}`, `lowerarm01.${side}`, inTrunk(arm.upper), 0);
    // the shoulder girdle goes part of the way with the arm
    const settle = new Quaternion().slerpQuaternions(trunk, up, 0.22);
    set(`clavicle.${side}`, new Quaternion().slerpQuaternions(trunk, up, 0.08));
    set(`shoulder01.${side}`, settle);
    set(`upperarm01.${side}`, up);
    set(`upperarm02.${side}`, up);
    const low = inTrunk(arm.lower);
    set(`lowerarm01.${side}`, point(`lowerarm01.${side}`, `wrist.${side}`, low, arm.turn * 0.35));
    set(`lowerarm02.${side}`, point(`lowerarm01.${side}`, `wrist.${side}`, low, arm.turn * 0.8));
    const hand = inTrunk(arm.hand);
    const wrist = point(`wrist.${side}`, `finger3-1.${side}`, hand, arm.turn);
    set(`wrist.${side}`, wrist);
    // fingers curl about the hand's own cross axis
    const across = rig.heads[at(`finger2-1.${side}`)]!.clone().sub(rig.heads[at(`finger5-1.${side}`)]!).normalize();
    for (let f = 2; f <= 5; f++)
      for (let j = 1; j <= 3; j++) {
        const bend = (arm.curl * (j === 1 ? 62 : j === 2 ? 88 : 58) + (f - 2) * 3 * arm.curl) * m;
        const prior = j === 1 ? wrist : q[at(`finger${f}-${j - 1}.${side}`)]!;
        set(`finger${f}-${j}.${side}`, prior.clone().multiply(new Quaternion().setFromAxisAngle(across, -bend * RAD)));
      }
    const flat = (d: Dir): Vector3 => dir(d);
    const u = flat(leg.upper);
    const thigh = point(`upperleg01.${side}`, `lowerleg01.${side}`, u, leg.out);
    set(`pelvis.${side}`, about(X, raise * 0.62));
    set(`upperleg01.${side}`, thigh);
    set(`upperleg02.${side}`, thigh);
    const shin = point(`lowerleg01.${side}`, `foot.${side}`, flat(leg.lower), leg.out);
    set(`lowerleg01.${side}`, shin);
    set(`lowerleg02.${side}`, shin);
    set(`foot.${side}`, point(`foot.${side}`, `toe1-1.${side}`, flat(leg.foot), 0));
  }
  return q.map((x, i) => {
    for (let k = i; k >= 0; k = rig.parent[k]!) if (q[k]) return q[k]!.clone();
    return new Quaternion();
  });
}

/** Where every joint is, given the rotations (the pelvis stays where it is at rest). */
export function jointsAt(rig: Rig, q: readonly Quaternion[]): Vector3[] {
  const out: Vector3[] = [];
  rig.parent.forEach((p, i) => {
    out[i] = p < 0 ? rig.heads[i]!.clone() : rig.heads[i]!.clone().sub(rig.heads[p]!).applyQuaternion(q[p]!).add(out[p]!);
  });
  return out;
}

/** The body's vertices in a pose (person's frame, m). */
export function skin(rig: Rig, positions: Float32Array, q: readonly Quaternion[], joints: readonly Vector3[], count = rig.data.vertices): Float32Array {
  const { boneIndex, boneWeight } = rig.data;
  const m = q.map((r, i) => new Matrix4().compose(joints[i]!, r, new Vector3(1, 1, 1)).multiply(new Matrix4().makeTranslation(-rig.heads[i]!.x, -rig.heads[i]!.y, -rig.heads[i]!.z)).elements);
  const out = new Float32Array(count * 3);
  for (let v = 0; v < count; v++) {
    const x = positions[v * 3]!, y = positions[v * 3 + 1]!, z = positions[v * 3 + 2]!;
    for (let k = 0; k < 4; k++) {
      const w = boneWeight[v * 4 + k]! / 255;
      if (!w) continue;
      const e = m[boneIndex[v * 4 + k]!]!;
      out[v * 3]! += w * (e[0]! * x + e[4]! * y + e[8]! * z + e[12]!);
      out[v * 3 + 1]! += w * (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!);
      out[v * 3 + 2]! += w * (e[2]! * x + e[6]! * y + e[10]! * z + e[14]!);
    }
  }
  return out;
}
