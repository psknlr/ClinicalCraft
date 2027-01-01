/**
 * How an open operation's field is laid out: where the skin lies, where each wound is cut in it, and where
 * an instrument has to come in so that the skin never hides the middle of it.
 *
 * This is kept apart from the drawing so that it can be checked without a browser. A learner who sees a
 * handle above the skin and a working end in the wound, with nothing joining them, cannot tell what the
 * instrument is doing, so `splitBySkin` and `inSight` are the two rules the pictures have to keep.
 */
import { Vector3 } from "three";
import type { LapSceneSpec, LapVec3 } from "../contracts.js";
import { roll } from "./organs.js";

const v3 = (p: LapVec3): Vector3 => new Vector3(p[0], p[1], p[2]);

/** One wound cut in the skin: its rim lies in the skin, and it runs `stretch` times longer than it is wide. */
export interface OpenWound {
  /** The middle of the wound, in the plane of the skin. */
  at: Vector3;
  /** Half the width of the opening, across the cut. */
  cut: number;
  /** How much longer than wide the opening is. */
  stretch: number;
  /** The way the cut runs, and the way across it, both in the plane of the skin. */
  along: Vector3;
  across: Vector3;
  /** How deep the wound goes below its rim, and how far the rim has rolled down the side of the body. */
  down: number;
  sink: number;
  /** How wide the gathering of regions under this wound is: the opening is let out only so far. */
  wide: number;
}

export interface OpenField {
  target: Vector3;
  /** Where the surgeon's eye is: what the skin hides depends on where it is seen from. */
  camera: Vector3;
  /** Towards the surgeon: the skin's own normal. */
  out: Vector3;
  /** Across the body, the way the skin rolls away. */
  axis: Vector3;
  /** How far above the target the skin lies at the middle of the field. */
  high: number;
  skinOut: number;
  curve: number;
  wounds: OpenWound[];
}

/** How far above the target the skin has to lie: over the deepest and the highest of what the wound holds. */
export function skinLid(sp: LapSceneSpec, target: Vector3, out: Vector3): number {
  const widest = Math.max(0.02, ...(sp.regions ?? []).map((r) => r.radius));
  const over = Math.max(0, ...sp.organs.flatMap((o) => o.points.map((p) => o.radius - target.clone().sub(v3(p)).dot(out))));
  return Math.max(0.008, widest * 0.45, over + 0.004);
}

/**
 * Where the skin and the wounds lie, from the scene alone. An operation can have more than one wound (a
 * fasciotomy has two), so regions that lie together are gathered into one and each gathering is cut once.
 */
export function planOpenField(sp: LapSceneSpec): OpenField | null {
  if (!sp.open || !sp.camera) return null;
  const target = v3(sp.camera.target);
  const out = v3(sp.camera.at).sub(target).normalize();
  const high = skinLid(sp, target, out);
  const spots = (sp.regions ?? []).map((r) => ({ at: v3(r.centre), radius: r.radius }));
  if (!spots.length) spots.push({ at: target.clone(), radius: 0.025 });
  const clusters: { at: Vector3; radius: number }[] = [];
  for (const spot of spots) {
    const near = clusters.find((c) => c.at.distanceTo(spot.at) < Math.max(c.radius, spot.radius) * 2.2);
    if (near) {
      near.at.lerp(spot.at, 0.5);
      near.radius = Math.max(near.radius, spot.radius);
    } else clusters.push({ at: spot.at.clone(), radius: spot.radius });
  }
  const axis = new Vector3(0, 1, 0).cross(out).normalize();
  const bound = Math.max(...clusters.map((c) => c.at.distanceTo(target) + c.radius));
  const biggest = Math.max(0.02, ...clusters.map((c) => c.radius));
  const skinOut = Math.max(bound * 1.45, biggest * 3.2);
  // how round the part of the body is, across the line of the cuts: the wounds must stay on top of it
  const curve = Math.max(bound * 1.9, skinOut * 1.1);
  /*
   * What the wound has to lay bare: the tissue under it, and wherever the instruments are working. A tip
   * left under skin beside the opening is being worked blind, and its shaft is drawn cut in two by the skin.
   */
  const below = [...sp.organs.flatMap((o) => o.points.map((p) => v3(p))), ...sp.shafts.map((s) => v3(s.to))].map((at) => ({
    at,
    depth: target.clone().sub(at).dot(out),
  }));
  const lengthways = out.clone().cross(axis).normalize();
  const wounds: OpenWound[] = [];
  for (const c of clusters) {
    const wide = Math.max(0.02, c.radius);
    const mine = below.filter((b) => b.at.distanceTo(c.at) < wide * 2.5);
    const down = Math.min(wide, Math.max(0.005, ...mine.map((b) => b.depth + 0.006)));
    const reach = (dir: Vector3): number => Math.max(wide * 0.5, ...mine.map((b) => Math.abs(b.at.clone().sub(c.at).dot(dir))));
    // a cut runs the long way of what the wound holds and gapes the short way, and it lays all of it bare
    const long = reach(lengthways) >= reach(axis) ? lengthways : axis;
    const across = reach(lengthways) >= reach(axis) ? axis : lengthways;
    const cut = Math.min(wide * 0.95, Math.max(wide * 0.45, reach(across) * 0.95 + 0.0015));
    const stretch = Math.min(4.5, Math.max(1.4, (reach(long) * 0.95 + wide * 0.25) / cut));
    /*
     * The body is round, so a wound away from the middle sits lower. The rim has to start exactly where the
     * skin is, or the picture opens onto nothing at the edge of the wound.
     */
    const sink = roll(curve, c.at.clone().sub(target).dot(axis));
    const at = c.at.clone().addScaledVector(out, high - c.at.clone().sub(target).dot(out) - sink);
    wounds.push({ at, cut, stretch, along: long.clone(), across: across.clone(), down, sink, wide });
  }
  const field: OpenField = { target, camera: v3(sp.camera.at), out, axis, high, skinOut, curve, wounds };
  /*
   * Then the opening is let out to take in the instruments themselves. An instrument works where the
   * record says it worked, which can be at the very end of what the wound holds; if the opening stops
   * short of it, the tip is under skin and the shaft is drawn in two pieces.
   */
  for (const s of sp.shafts) {
    const tip = v3(s.to);
    const w = woundFor(field, tip);
    if (!w) continue;
    // the opening is let out, a little at a time, until the tip is well inside it and clear of the rim
    for (let i = 0; i < 8; i++) {
      const over = mouthReach(field, w, tip) / 0.78 + s.radius / w.cut;
      if (over <= 1) break;
      if (w.cut < w.wide * 1.5) w.cut = Math.min(w.wide * 1.5, w.cut * over);
      else if (w.stretch < 6) w.stretch = Math.min(6, w.stretch * over);
      else break;
    }
    w.down = Math.min(w.wide * 1.6, Math.max(w.down, w.at.clone().sub(tip).dot(out) + 0.006));
  }
  return field;
}

/** Where a point lies in a wound's own plane: across the cut, and along it. */
export function inWoundFrame(field: OpenField, w: OpenWound, p: Vector3): { u: number; v: number; out: number } {
  const d = p.clone().sub(w.at);
  return { u: d.dot(w.across), v: d.dot(w.along), out: d.dot(field.out) };
}

/** How far out of its opening a point is: 1 at the rim, less inside, more outside. */
export function mouthReach(field: OpenField, w: OpenWound, p: Vector3): number {
  const { u, v } = inWoundFrame(field, w, p);
  return Math.hypot(u / w.cut, v / (w.cut * w.stretch));
}

/** The wound an instrument at `p` is working in: the one whose opening it is nearest to. */
export function woundFor(field: OpenField, p: Vector3): OpenWound | null {
  let best: OpenWound | null = null;
  let how = Infinity;
  for (const w of field.wounds) {
    const r = mouthReach(field, w, p);
    if (r < how) {
      how = r;
      best = w;
    }
  }
  return best;
}

/**
 * How far the skin lies above a point, along the line of sight. Positive: the point is under the skin.
 * The skin and fat stand a little proud round the rim of a wound, and that collar hides a shaft crossing
 * it at a shallow angle, so it counts as part of the skin here.
 */
export function underSkin(field: OpenField, p: Vector3): number {
  const d = p.clone().sub(field.target);
  let lip = 0;
  for (const w of field.wounds) {
    const k = mouthReach(field, w, p);
    if (k > 1) lip = Math.max(lip, 0.004 * Math.exp(-(((k - 1) / 1.6) ** 2)));
  }
  return field.high + lip - roll(field.curve, d.dot(field.axis)) - d.dot(field.out);
}

/** Is this point in the mouth of a wound? `margin` shrinks the opening, to keep a shaft clear of its edge. */
export function inMouth(field: OpenField, p: Vector3, margin = 1): boolean {
  return field.wounds.some((w) => mouthReach(field, w, p) <= margin);
}

/**
 * Can the surgeon see this point? The line from the eye to it must either stay above the skin or come
 * down through the mouth of a wound. Looking into a deep wound from one side, the near rim hides a good
 * deal of what lies in it, which is true of a real wound and is why this is not simply a question of
 * depth.
 */
export function seen(field: OpenField, p: Vector3, margin = 1): boolean {
  if (underSkin(field, p) <= 0.0005) return true;
  let lo = 0, hi = 1;
  const at = new Vector3();
  // where the line of sight crosses the skin: the eye is above it and the point below, so there is a crossing
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (underSkin(field, at.copy(field.camera).lerp(p, mid)) > 0) hi = mid;
    else lo = mid;
  }
  return inMouth(field, at.copy(field.camera).lerp(p, hi), margin);
}

/** Can the surgeon see this point: is it above the skin, or in the mouth of a wound? */
export function inSight(field: OpenField, p: Vector3): boolean {
  return seen(field, p, 1.05);
}

/**
 * Where an instrument comes into the field: from the surgeon's own side, but leaning only as far over as
 * it can while still passing out through the mouth of the wound it is working in. A hand standing square
 * out to the side would have the middle of its shaft buried under the skin, and the learner would see a
 * handle and a working end with nothing between them.
 */
export function entryOver(field: OpenField, tip: Vector3, station: Vector3, rise = 0.1): Vector3 {
  const out = field.out;
  const flat = (x: Vector3): Vector3 => x.clone().addScaledVector(out, -x.dot(out));
  const w = woundFor(field, tip);
  let side = flat(station.clone().sub(tip));
  if (side.lengthSq() < 1e-8) side = w ? w.across.clone() : flat(new Vector3(1, 0, 0));
  side.normalize();
  if (!w) return tip.clone().addScaledVector(out, rise).addScaledVector(side, 0.02);
  const deep = w.at.clone().sub(tip).dot(out);
  /*
   * How far over the hand would stand if the wound let it: about a third of a right angle, so that the
   * instrument is seen along its length rather than end-on. A narrow or deep wound takes back some of it.
   */
  const want = Math.min(0.085, Math.max(0.05, w.cut * 2.4));
  /*
   * How far the shaft may lean before it would cross the skin outside the opening: the margin keeps it off
   * the rim. A long wound gives much more room along its length than across it, which is why a surgeon
   * works a long narrow wound from one end, so the lengthways way in is tried as well as the hand's own.
   */
  const edge = 0.82;
  const { u, v } = inWoundFrame(field, w, tip);
  const u0 = u / (w.cut * edge), v0 = v / (w.cut * w.stretch * edge);
  const roomFor = (dir: Vector3): number => {
    const su = dir.dot(w.across) / (w.cut * edge), sv = dir.dot(w.along) / (w.cut * w.stretch * edge);
    const a = su * su + sv * sv, b = 2 * (u0 * su + v0 * sv), c = u0 * u0 + v0 * v0 - 1;
    if (a < 1e-9) return Infinity;
    return Math.max(0, (-b + Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a));
  };
  const lengthways = w.along.clone().multiplyScalar(side.dot(w.along) < 0 ? -1 : 1);
  const ways = [side, lengthways.clone().lerp(side, 0.35).normalize(), lengthways];
  const whole = (way: Vector3, by: number): boolean => !splitBySkin(field, tip, tip.clone().addScaledVector(out, rise).addScaledVector(way, by));
  let best = side, lean = 0;
  for (const way of ways) {
    const most = deep > 0.0005 ? (roomFor(way) * rise) / deep : Infinity;
    // the widest lean this way allows, found by halving: wider is better to look at, but it must stay whole
    let lo = 0, hi = Math.max(0, Math.min(want, most));
    if (!whole(way, lo)) continue;
    for (let i = 0; i < 9 && hi > lo; i++) {
      const mid = (lo + hi) / 2;
      if (whole(way, mid)) lo = mid;
      else hi = mid - 1e-4;
    }
    // the hand's own side is kept unless leaning the other way buys a real angle
    if (lo > lean + 0.004) {
      lean = lo;
      best = way;
    }
  }
  return tip.clone().addScaledVector(out, rise).addScaledVector(best, lean);
}

/**
 * Where an instrument is drawn to be working. The record keeps where a tip went, which can be deeper than
 * the tissue the wound lays bare; drawn there, the instrument works below the floor of its own wound,
 * where nothing can be seen of it. It is drawn resting just above the floor instead.
 */
export function onFloor(field: OpenField, tip: Vector3): Vector3 {
  const w = woundFor(field, tip);
  if (!w) return tip.clone();
  const deep = w.at.clone().sub(tip).dot(field.out) - w.down;
  return deep > 0 ? tip.clone().addScaledVector(field.out, deep + 0.004) : tip.clone();
}

/**
 * Is any part of an instrument between its working end and the hand hidden by skin? That is what makes an
 * instrument read as two loose pieces. The whole length is walked, because a shaft can dip under the skin
 * between two wounds and come up again.
 */
export function splitBySkin(field: OpenField, tip: Vector3, entry: Vector3, margin = 0.95): boolean {
  const at = new Vector3();
  const reach = entry.clone().sub(tip).normalize().multiplyScalar(0.2).add(tip);
  let gone = false;
  for (let i = 0; i <= 64; i++) {
    at.copy(tip).lerp(reach, i / 64);
    const here = seen(field, at, margin);
    // the shaft may pass out of sight behind the rim as it leaves, but it may not come back: that is two pieces
    if (!here) gone = true;
    else if (gone) return true;
  }
  return false;
}
