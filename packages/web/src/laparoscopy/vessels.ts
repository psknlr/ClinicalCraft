/**
 * Ducts and vessels, their clips and their cut ends. A tube follows its centreline at rest and moves with
 * the shared displacement field; it narrows where a clip closes it and ends in an open stump where it was
 * divided. Tubes are known by handle only.
 */
import { BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Matrix4, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { noise3 } from "./noise.js";

/** Gap left where a tube is divided (m). */
export const GAP = 0.0055;

/** How far a closed clip reaches along the tube it sits on (m). */
export const CLIP_DEPTH = 0.00095;

/** Tissue left between a clip and whatever lies beyond the end it faces (m). */
export const CLIP_CLEARANCE = 0.0005;

/** The nominal spacing between two clips on the same side of the middle (m). */
const CLIP_STEP = 0.0032;

/**
 * How far from one of its ends a clip's centre must stay (m). Where another tube joins that end
 * (`joinedRadius` is its radius; 0 for an end that lies free) the clip has to clear that tube's wall as well,
 * or it is drawn lying across it — a clip on the common bile duct where the cystic duct runs in.
 */
export function clipKeepOut(joinedRadius: number, length: number): number {
  const join = joinedRadius > 0 ? joinedRadius + CLIP_DEPTH / 2 + CLIP_CLEARANCE : 0;
  return Math.max(0.03 * Math.max(length, 0.01), join);
}

/**
 * Where along a tube its clips sit (0–1), alternating either side of the middle (and of the gap when
 * divided). `joinedRadius` gives, for each end, the radius of the tube that joins there. A side with no room
 * left for the usual spread is packed inward from its keep-out instead, so that every clip stays on this tube.
 */
export function clipPositions(count: number, length: number, divided: boolean, joinedRadius: readonly [number, number] = [0, 0]): number[] {
  const len = Math.max(length, 0.01);
  const half = divided ? GAP / 2 + 0.0022 : 0.002;
  // nearest the middle a clip may sit: clear of the cut faces, which are GAP apart
  const inner = (divided ? GAP / 2 : 0) + CLIP_DEPTH / 2;
  const keep = [clipKeepOut(joinedRadius[0], len), clipKeepOut(joinedRadius[1], len)];
  const out: number[] = [];
  for (let k = 0; k < count; k++) {
    const side = k % 2 === 0 ? 1 : -1;
    const step = Math.floor(k / 2);
    const mine = side > 0 ? Math.ceil(count / 2) : Math.floor(count / 2);
    // the farthest from the middle this side may reach
    const far = len / 2 - keep[side > 0 ? 1 : 0];
    let d = half + step * CLIP_STEP;
    if (half + (mine - 1) * CLIP_STEP > far) {
      const pitch = mine > 1 ? Math.min(CLIP_STEP, Math.max(0, far - inner) / (mine - 1)) : 0;
      d = Math.max(inner, far - (mine - 1 - step) * pitch);
    }
    const u = 0.5 + (side * d) / len;
    const lo = keep[0] / len, hi = 1 - keep[1] / len;
    out.push(lo > hi ? 0.5 : Math.min(hi, Math.max(lo, u)));
  }
  return out;
}

/** A curve through a centreline (a 1-point centreline becomes a 2 mm stub). */
export function centreline(points: Vector3[]): CatmullRomCurve3 {
  const pts = points.map((p) => p.clone());
  if (pts.length === 1) pts.push(pts[0].clone().add(new Vector3(0.002, 0, 0)));
  return new CatmullRomCurve3(pts, false, "centripetal");
}

export interface TubeSpec {
  points: Vector3[];
  radius: number;
  clips: number;
  divided: boolean;
  /** Which end the specimen holds (once divided, that piece goes with it). */
  held?: 0 | 1 | null;
  /** The specimen is out of the field, and its piece of the tube with it. */
  gone?: boolean;
}

/** Whether the piece of a divided tube at `u` is the one left on the specimen. */
export const onSpecimen = (t: TubeSpec, u: number): boolean => t.divided && t.held != null && (t.held ? u > 0.5 : u < 0.5);

/** How a point of a tube moves (`aField` xy): its own mobility, or the specimen's for the piece left on it. */
export function tubeField(t: TubeSpec, u: number, mobility: number, along: number): [number, number] {
  if (!t.divided) return [mobility, -1];
  return onSpecimen(t, u) ? [1, along] : [mobility * 0.35, -1];
}

/**
 * The tube's wall (with `aField` from `mobility` and `along`), its stumps closed by a cut face, and where its
 * clips sit. `joined` gives the radius of the tube that joins at a point (0 where none does).
 */
export function tubeGeometry(t: TubeSpec, mobility: (p: Vector3) => number, along: (p: Vector3) => number, flare: (p: Vector3) => number, into?: Vector3, swell = 1, joined: (p: Vector3) => number = () => 0): { geometry: BufferGeometry; curve: CatmullRomCurve3; clips: number[] } {
  const curve = centreline(t.points);
  const length = curve.getLength();
  const joins: [number, number] = [joined(curve.getPointAt(0)), joined(curve.getPointAt(1))];
  // an end that lies free goes on into the tissue behind it: the last stretch bends away and thins out
  const loose = (p: Vector3, join: number): number => (into && flare(p) < 0.05 && join === 0 ? 1 : 0);
  const ends = [loose(curve.getPointAt(0), joins[0]), loose(curve.getPointAt(1), joins[1])];
  const clips = clipPositions(t.clips, length, t.divided, joins);
  const g = Math.min(0.2, GAP / 2 / Math.max(length, 0.01));
  const parts = (t.divided ? [[0, 0.5 - g], [0.5 + g, 1]] : [[0, 1]]).filter(([a, z]) => !(t.gone && onSpecimen(t, (a + z) / 2)));
  const pos: number[] = [], nor: number[] = [], field: number[] = [], index: number[] = [];
  const SEG = 18;
  const c = new Vector3(), n = new Vector3(), b = new Vector3(), tan = new Vector3(), v = new Vector3();
  const frames = curve.computeFrenetFrames(96, false);
  for (const [a, z] of parts) {
    const rings = Math.max(10, Math.round(84 * (z - a)));
    const base = pos.length / 3;
    for (let i = 0; i <= rings + 1; i++) {
      // one ring more at a cut end closes it: the wall turned in on the lumen
      const cut = t.divided && ((a > 0 && i === 0) || (z < 1 && i === rings + 1));
      const u = Math.min(z, Math.max(a, a + ((z - a) * (a > 0 ? i - 1 : i)) / rings));
      curve.getPointAt(u, c);
      const f = Math.min(95, Math.floor(u * 96));
      n.copy(frames.normals[f]);
      b.copy(frames.binormals[f]);
      curve.getTangentAt(u, tan);
      n.addScaledVector(tan, -n.dot(tan)).normalize();
      b.crossVectors(tan, n);
      let r = t.radius * (1 + 0.05 * noise3(u * 7, t.radius * 900, 2) + 0.025 * noise3(u * 21, 4, t.radius * 700));
      let flat = 1;
      for (const k of clips) {
        const near = Math.exp(-(((u - k) * length) ** 2) / (2 * 0.0011 ** 2));
        flat = Math.min(flat, 1 - 0.72 * near);
        r *= 1 + 0.16 * near;
      }
      if (t.held != null) r *= 1 + swell * flare(c) * Math.max(0, 1 - ((t.held ? 1 - u : u) * length) / 0.006);
      // a small vessel thins out into the wall it supplies
      if (swell < 1 && u > 0.5 && !ends[1]) r *= 1 - 0.75 * Math.max(0, 1 - ((1 - u) * length) / 0.011);
      if (into) {
        const near = Math.max(ends[0] * (1 - (u * length) / 0.009), ends[1] * (1 - ((1 - u) * length) / 0.009));
        if (near > 0) {
          c.addScaledVector(into, 0.013 * near * near);
          r *= 1 - 0.35 * near;
        }
      }
      if (cut) r *= 0.42;
      const [m, l] = tubeField(t, u, mobility(c), along(c));
      for (let j = 0; j <= SEG; j++) {
        const q = (j / SEG) * Math.PI * 2;
        const cx = Math.cos(q), sx = Math.sin(q);
        v.copy(n).multiplyScalar(cx * r).addScaledVector(b, sx * r * flat);
        pos.push(c.x + v.x, c.y + v.y, c.z + v.z);
        if (cut) nor.push(...tan.clone().multiplyScalar(a > 0 ? -1 : 1).toArray());
        else nor.push(...v.copy(n).multiplyScalar(cx * flat).addScaledVector(b, sx).normalize().toArray());
        field.push(m, l, cut ? 1 : 0);
      }
    }
    for (let i = 0; i <= rings; i++)
      for (let j = 0; j < SEG; j++) {
        const p = base + i * (SEG + 1) + j, q = p + SEG + 1;
        index.push(p, p + 1, q, q, p + 1, q + 1);
      }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  geometry.setAttribute("aField", new Float32BufferAttribute(field, 3));
  geometry.setIndex(index);
  return { geometry, curve, clips };
}

/** A titanium clip closed across a tube of `radius`: two legs joined at the crown, about the origin (tube along z). */
export function clipGeometry(radius: number): BufferGeometry {
  const half = radius * 1.16 + 0.0011;
  const leg = (y: number): BufferGeometry => new RoundedBoxGeometry(half * 2, 0.0005, CLIP_DEPTH, 2, 0.0002).applyMatrix4(new Matrix4().makeTranslation(0, y, 0));
  const gap = Math.max(0.00042, radius * 0.3);
  const crown = new RoundedBoxGeometry(0.0006, gap * 2 + 0.0005, CLIP_DEPTH, 2, 0.0002).applyMatrix4(new Matrix4().makeTranslation(half, 0, 0));
  return mergeGeometries([leg(gap), leg(-gap), crown])!;
}
