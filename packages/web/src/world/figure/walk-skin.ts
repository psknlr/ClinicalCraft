/**
 * Only a moving person needs a copy of the rest surface. Pose the existing
 * merged meshes directly: no new draws, shader variants or per-frame geometry.
 * A joint transforms normals with the same rotation as its bone.
 */
import type { BufferAttribute, BufferGeometry, Group } from "three";
import type { Figure } from "./figure.js";
import { Joint, Stride } from "./stride.js";

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

class Surface {
  private readonly pos: BufferAttribute;
  private readonly normal: BufferAttribute;
  readonly rest: Float32Array;
  private readonly normals: Float32Array;

  constructor(private readonly geometry: BufferGeometry) {
    this.pos = geometry.getAttribute("position") as BufferAttribute;
    this.normal = geometry.getAttribute("normal") as BufferAttribute;
    this.rest = new Float32Array(this.pos.array);
    this.normals = new Float32Array(this.normal.array);
  }

  vertex(i: number, a: Joint, b = a, weight = 0): void {
    const k = i * 3;
    const y = this.rest[k + 1]!, z = this.rest[k + 2]!;
    const ny = this.normals[k + 1]!, nz = this.normals[k + 2]!;
    const c = a.c + weight * (b.c - a.c), s = a.s + weight * (b.s - a.s);
    this.pos.setXYZ(i, this.rest[k]!, y * c - z * s + a.y + weight * (b.y - a.y), y * s + z * c + a.z + weight * (b.z - a.z));
    this.normal.setXYZ(i, this.normals[k]!, ny * c - nz * s, ny * s + nz * c);
  }

  publish(reset = false): void {
    if (reset) {
      this.pos.array.set(this.rest);
      this.normal.array.set(this.normals);
    }
    this.pos.needsUpdate = this.normal.needsUpdate = true;
    this.geometry.computeBoundingBox();
    this.geometry.computeBoundingSphere();
  }
}

/** Rig driver for a standing person. Stationary, seated and recumbent people do no vertex work. */
export class WalkSkin {
  readonly stride: Stride;
  private limbs?: Surface;
  private hem?: Surface;
  private readonly arm = new Joint();

  constructor(private readonly fig: Pick<Figure, "body" | "chest" | "skeleton" | "segments">, private readonly body: Group) {
    this.stride = new Stride(fig.skeleton.legs[0]);
  }

  /** Metres actually walked, seconds, remaining path length and whether both hands are occupied. */
  advance(distance: number, dt: number, left = Infinity, pushing = false): void {
    if (!distance && !this.stride.weight) return;
    const { fig, stride } = this;
    const scale = this.body.scale.y;
    stride.advance(distance / scale, dt, left / scale);
    if (!stride.weight) {
      this.limbs?.publish(true);
      this.hem?.publish(true);
      this.body.position.y = 0;
      return;
    }
    this.body.position.y = -stride.drop * scale;
    const limbs = this.limbs ??= new Surface(fig.body);
    for (const side of [0, 1] as const) {
      const { arm, leg, foot, end, free } = fig.segments[side];
      const { root } = fig.skeleton.arms[side];
      const pose = stride.legs[side];
      if (free) {
        // The opposite arm swings forward. When pushing, reach out instead.
        const rotation = pushing ? -0.54 * stride.weight : 0.25 * Math.cos(Math.PI * (stride.phase + side)) * stride.weight;
        this.arm.set(rotation, root[1], root[2]);
        for (let i = arm; i < fig.segments[side].armEnd; i++) limbs.vertex(i, this.arm);
      }
      const { mid, end: ankle } = fig.skeleton.legs[side];
      for (let i = leg; i < foot; i++) {
        const y = limbs.rest[i * 3 + 1]!;
        if (y < ankle[1] + 0.06) limbs.vertex(i, pose.shin, pose.shoe, smooth((ankle[1] + 0.06 - y) / 0.06));
        else limbs.vertex(i, pose.thigh, pose.shin, smooth((mid[1] + 0.075 - y) / 0.15));
      }
      for (let i = foot; i < end; i++) limbs.vertex(i, pose.shoe);
    }
    limbs.publish();
    // Below the hips a long coat or gown bridges the thighs. Let the
    // leading knee carry the front panel and the trailing knee the back.
    const [hx, hy] = fig.skeleton.legs[0].root;
    if (!this.hem && fig.chest.boundingBox!.min.y >= hy) return;
    const hem = this.hem ??= new Surface(fig.chest);
    const [l, r] = stride.legs;
    for (let k = 0; k < hem.rest.length; k += 3) {
      if (hem.rest[k + 1]! >= hy) continue;
      const side = hem.rest[k]! / hx;
      const lead = (r.thigh.s - l.thigh.s) * hem.rest[k + 2]! * 14;
      hem.vertex(k / 3, r.thigh, l.thigh, smooth(0.5 + 0.5 * side + lead * Math.max(0, 1 - side * side)));
    }
    hem.publish();
  }

  /** Restore the authored pose exactly on arrival, teleport, abort or elevator entry. */
  rest(): void {
    this.advance(0, 1);
  }
}
