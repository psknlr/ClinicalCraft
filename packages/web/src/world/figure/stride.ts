/**
 * A two-link leg in the figure's sagittal plane (+Z forward). During support
 * the shoe moves back exactly one metre per metre of forward root travel.
 * Swing is a cycloid: zero ground velocity at lift-off and touchdown.
 */
import type { Limb } from "./anatomy.js";

const TAU = 2 * Math.PI;
const clamp = (n: number) => Math.max(0, Math.min(1, n));

/** A rotation about X taking a rest pivot (y,z) to a posed pivot. */
export class Joint {
  c = 1;
  s = 0;
  y = 0;
  z = 0;

  set(angle: number, y: number, z: number, toY = y, toZ = z): void {
    this.c = Math.cos(angle);
    this.s = Math.sin(angle);
    this.y = toY - y * this.c + z * this.s;
    this.z = toZ - y * this.s - z * this.c;
  }
}

/** One stance/swing cycle. All distances here are unscaled figure metres. */
export class LegPose {
  readonly thigh = new Joint();
  readonly shin = new Joint();
  readonly shoe = new Joint();
  forward = 0;
  clearance = 0;
  pitch = 0;

  target(phase: number, step: number, weight: number): void {
    const swing = Math.max(0, phase - 1);
    const arc = Math.sin(Math.PI * swing) ** 2;
    this.forward = step * weight * (0.5 - phase + 2 * (swing - Math.sin(TAU * swing) / TAU));
    this.clearance = 0.14 * step * arc * weight;
    this.pitch = 0.25 * Math.sin(TAU * swing) * arc * weight;
  }

  solve(leg: Limb, drop: number): void {
    const [, hy, hz] = leg.root, [, ky, kz] = leg.mid, [, ay, az] = leg.end;
    const a = Math.hypot(ky - hy, kz - hz), b = Math.hypot(ay - ky, az - kz);
    const fy = ay + drop + this.clearance, fz = az + this.forward;
    const dy = fy - hy, dz = fz - hz;
    const d = Math.hypot(dy, dz);
    const along = (a * a + d * d - b * b) / (2 * d);
    const bend = Math.sqrt(Math.max(0, a * a - along * along));
    const y = hy + (along * dy + bend * dz) / d;
    const z = hz + (along * dz - bend * dy) / d;
    const angle = (y: number, z: number) => Math.atan2(z, -y);
    this.thigh.set(angle(ky - hy, kz - hz) - angle(y - hy, z - hz), hy, hz);
    this.shin.set(angle(ay - ky, az - kz) - angle(fy - y, fz - z), ky, kz, y, z);
    this.shoe.set(this.pitch, ay, az, fy, fz);
  }
}

/** Distance clock and vertical pelvis travel. One cycle comprises two steps. */
export class Stride {
  readonly legs = [new LegPose(), new LegPose()] as const;
  readonly step: number;
  phase = 0;
  weight = 0;
  drop = 0;

  constructor(private readonly leg: Limb) {
    this.step = (leg.root[1] - leg.end[1]) * 0.74;
  }

  /** Travel and distance left are already divided by the figure's scale. */
  advance(metres: number, dt: number, left: number): void {
    const blend = this.step * 0.45;
    this.weight = metres > 0 ? clamp(Math.min(this.weight + metres / blend, left / blend)) : clamp(this.weight - dt * 6);
    this.phase = this.weight ? (this.phase + metres / this.step) % 2 : 0;
    this.legs[0].target(this.phase, this.step, this.weight);
    this.legs[1].target((this.phase + 1) % 2, this.step, this.weight);
    // Lower the pelvis only as far as needed to keep both ankles within
    // reach, plus a small amount of knee flexion under load.
    const length = this.leg.root[1] - this.leg.end[1];
    this.drop = 0;
    for (const foot of this.legs) {
      const z = foot.forward + this.leg.end[2] - this.leg.root[2];
      this.drop = Math.max(this.drop, length - Math.sqrt(length * length - z * z) - foot.clearance);
    }
    this.drop = (this.drop + 0.008 * this.weight) * Math.min(1, this.weight * 10);
    for (const foot of this.legs) foot.solve(this.leg, this.drop);
  }
}
