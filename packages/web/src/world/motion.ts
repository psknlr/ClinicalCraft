import { moveVector, type MoveInput } from "./physics.js";

/** Manual walking in world space. Looking around in flight must not redirect momentum. */
export class Locomotion {
  private x = 0;
  private z = 0;
  private held = false;

  reset(): void {
    this.x = this.z = 0;
    this.held = false;
  }

  advance(input: MoveInput, dt: number, grounded: boolean): MoveInput {
    const jump = input.jump && !this.held && grounded;
    this.held = input.jump;
    let vx = this.x, vz = this.z;
    if (grounded && dt > 0) {
      const target = moveVector(input);
      const x = target.dx - vx, z = target.dz - vz;
      const braking = x * vx + z * vz < 0;
      const time = Math.hypot(x, z) / (braking ? 9 : 6);
      if (time > 0) {
        // Integrate the ramp and any time spent at cruising speed separately.
        const fraction = Math.min(1, dt / time);
        this.x += x * fraction;
        this.z += z * fraction;
        const mean = fraction * (1 - 0.5 * Math.min(1, time / dt));
        vx += x * mean;
        vz += z * mean;
      }
    }
    // Inputs are already in world space. A zero yaw maps forward to -Z.
    return { forward: -vz, side: vx, yaw: 0, sprint: input.sprint, speedLimit: Math.hypot(vx, vz), jump };
  }

  /** Remove the blocked component after wall contact, keeping tangential velocity. */
  contact(move: MoveInput, dt: number, dx: number, dz: number): void {
    if (Math.abs(move.side * dt - dx) > 1e-6) this.x = 0;
    if (Math.abs(-move.forward * dt - dz) > 1e-6) this.z = 0;
  }
}

/** First-person gait. Only supported displacement advances the step clock. */
export class Footfalls {
  private phase = 0;
  private volume = 0;
  private landing = 0;
  private velocity = 0;
  eye = 0;
  hand = 0;
  sway = 0;

  /** Metres travelled, seconds, speed mode and downward impact speed. At most one sound per frame. */
  update(distance: number, dt: number, sprint: boolean, impact: number): boolean {
    const stride = sprint ? 1.18 : 0.72;
    const next = this.phase + distance / stride;
    const step = Math.floor(next) !== Math.floor(this.phase);
    this.phase = next % 2;
    this.volume += (Math.min(1, distance / Math.max(0.001, dt * 1.35)) - this.volume) * (1 - Math.exp(-16 * dt));

    // Critically damped return to the normal eye height. Gentle stair
    // transitions carry no impulse. Clamp the dip even after a long fall.
    const land = impact > 1.6;
    if (land) this.velocity = -Math.min(1.6, impact * 0.22);
    const k = 15, decay = Math.exp(-k * dt);
    const v = this.velocity + k * this.landing;
    this.landing = (this.landing + v * dt) * decay;
    this.velocity = (this.velocity - k * v * dt) * decay;
    const angle = this.phase * Math.PI;
    this.eye = this.landing - Math.cos(2 * angle) * this.volume * (sprint ? 0.024 : 0.014);
    this.hand = this.landing * 0.7 + Math.sin(angle - 0.4) * this.volume * 0.011;
    this.sway = Math.cos(angle - 0.2) * this.volume * 0.009;
    return step || land;
  }
}
