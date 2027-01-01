/** Controllers while walking: one with the keyboard, two people with two, and nothing carried over from a window. */
import { describe, expect, it } from "vitest";
import { steerOf, stick, walkPads, type RawPad } from "./walk-pads.js";

const pad = (index: number, axes: number[] = [0, 0, 0, 0], down: number[] = []): RawPad => ({ index, axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i) })) });

function harness() {
  const got: string[] = [], now = { pads: [] as RawPad[], walking: true, two: false };
  const w = walkPads(
    {
      walking: () => now.walking,
      two: () => now.two,
      steer: (who, s) => got.push(s ? `steer ${who} ${s.forward.toFixed(1)}` : `free ${who}`),
      press: (b, who) => got.push(`${b} ${who}`),
      away: () => got.push("away"),
      join: () => ((now.two = true), got.push("join")),
      changed: (n) => got.push(`pads ${n}`),
    },
    { read: () => now.pads, frame: () => () => {} },
  );
  return { got, now, step: (...pads: RawPad[]) => { now.pads = pads; got.length = 0; w.tick(); return [...got]; } };
}

describe("sticks", () => {
  it("rests in the middle and still reaches full travel", () => {
    expect(stick(0.1, -0.1)).toEqual([0, 0]);
    expect(stick(0, -1)[1]).toBeCloseTo(-1, 5);
    expect(Math.hypot(...stick(0.9, 0.9))).toBeLessThanOrEqual(1.00001);
  });
  it("walks forward when pushed away, by stick or d-pad", () => {
    expect(steerOf(pad(0, [0, -1, 0, 0])).forward).toBeCloseTo(1, 5);
    expect(steerOf(pad(0, undefined, [12])).forward).toBe(1);
    expect(steerOf(pad(0, [1, 0, 0, 0])).side).toBeCloseTo(1, 5);
    expect(steerOf(pad(0, undefined, [10])).sprint).toBe(true);
  });
});

describe("who a controller is", () => {
  it("is the first player while there is one person", () => {
    const h = harness();
    expect(h.step(pad(0, [0, -1, 0, 0]))).toEqual(["pads 1", "steer 0 1.0"]);
    expect(h.step(pad(0, undefined, [0]))).toContain("use 0");
    expect(h.step(pad(0, undefined, [0]))).not.toContain("use 0");
    expect(h.step()).toEqual(["pads 0", "free 0"]);
  });
  it("lets a second one join, and gives each their own feet", () => {
    const h = harness();
    h.step(pad(0), pad(1));
    expect(h.step(pad(0), pad(1, undefined, [0]))).toContain("join");
    h.step(pad(0), pad(1));
    const r = h.step(pad(0, [0, -1, 0, 0]), pad(1, [0, 1, 0, 0], [0]));
    expect(r).toEqual(["steer 0 1.0", "use 1", "steer 1 -1.0"]);
  });
  it("hands a single one to the second player when two walk", () => {
    const h = harness();
    h.now.two = true;
    expect(h.step(pad(0, [0, -1, 0, 0]))).toContain("steer 1 1.0");
  });
  it("goes back to the walk by the menu button, once", () => {
    const h = harness();
    h.now.walking = false;
    h.step(pad(0));
    expect(h.step(pad(0, undefined, [9]))).toEqual(["away"]);
    expect(h.step(pad(0, undefined, [9]))).toEqual([]);
  });
  it("lets go while a window is open, and carries no button back out of it", () => {
    const h = harness();
    h.step(pad(0, [0, -1, 0, 0]));
    h.now.walking = false;
    expect(h.step(pad(0, [0, -1, 0, 0], [1]))).toEqual(["free 0"]);
    h.now.walking = true;
    expect(h.step(pad(0, undefined, [1]))).not.toContain("back 0");
  });
});
