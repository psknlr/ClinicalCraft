/**
 * How finely the view is drawn on this machine: a slow one gets fewer pixels, then a plainer picture (no crevice
 * shading, no thrown shadows), before it gets fewer frames; one without a graphics card gets all of it at once. A
 * single hitch (another tab, a shader being prepared) does not count.
 */

/** Drawn pixels per CSS pixel on the slowest machine. */
export const LEAST_DENSITY = 0.35;

export interface Pace {
  density: number;
  plain: boolean;
}

export class Pacer {
  private sum = 0;
  private n = 0;
  private late = 0;

  constructor(private now: Pace) {}

  /** One frame took `s` seconds: the new way to draw when it should change, else null. */
  frame(s: number): Pace | null {
    this.late = s >= 0.5 ? this.late + 1 : 0;
    if (this.late === 1) return null;
    this.sum += s;
    this.n++;
    if (this.n < 50 && this.sum < 2.5) return null;
    const mean = this.sum / this.n;
    this.sum = this.n = 0;
    if (mean < 0.03) return null;
    const { density, plain } = this.now;
    const next: Pace =
      mean > 0.4 ? { density: LEAST_DENSITY, plain: true } : { density: Math.max(LEAST_DENSITY, density * (mean > 0.12 ? 0.6 : 0.82)), plain: plain || mean > 0.12 || (mean > 0.04 && density <= 0.6) };
    if (next.density === density && next.plain === plain) return null;
    return (this.now = next);
  }
}
