/** Game controllers: one works both hands, two work one each, and the page works with none. */
import { describe, expect, it } from "vitest";
import { padsAllowed, readPad, watchPads, type PadRead } from "./pad.js";

const pad = (index: number, over: Partial<PadRead> = {}): PadRead => ({ index, id: `pad ${index}`, y: 0, x: 0, press: false, back: false, nextHand: false, prevHand: false, ...over });

function harness(reads: PadRead[][]) {
  const got: string[] = [];
  let i = 0;
  const w = watchPads(
    {
      move: (by, player) => got.push(`move ${by} p${player}`),
      press: (player) => got.push(`press p${player}`),
      back: (player) => got.push(`back p${player}`),
      hand: (by, player) => got.push(`hand ${by} p${player}`),
      changed: (pads) => got.push(`pads ${pads.length}`),
    },
    { read: () => reads[Math.min(i, reads.length - 1)] ?? [], frame: () => () => {} },
  );
  return { got, step: (at: number) => { w.tick(at); i++; }, w };
}

describe("a controller at the bedside", () => {
  it("reads the standard mapping: the stick, the d-pad and the face buttons", () => {
    const g = { index: 0, id: "Standard", axes: [0, -0.9], buttons: [{ pressed: true }, { pressed: false }, {}, {}, { pressed: false }, { pressed: true }, {}, {}, {}, {}, {}, {}, { pressed: false }, { pressed: false }] } as unknown as Gamepad;
    const r = readPad(g);
    expect(r.y).toBeLessThan(0);
    expect(r.press).toBe(true);
    expect(r.nextHand).toBe(true);
    expect(r.back).toBe(false);
  });

  it("ignores a stick that barely moves", () => {
    const g = { index: 1, id: "x", axes: [0.1, 0.2], buttons: [] } as unknown as Gamepad;
    expect(readPad(g).y).toBe(0);
    expect(readPad(g).x).toBe(0);
  });

  it("moves once when the stick goes over, then repeats while it is held", () => {
    const h = harness([[pad(0, { y: 1 })], [pad(0, { y: 1 })], [pad(0, { y: 1 })], [pad(0, { y: 1 })]]);
    h.step(0);
    h.step(100);
    h.step(400);
    h.step(600);
    expect(h.got.filter((x) => x.startsWith("move"))).toEqual(["move 1 p0", "move 1 p0", "move 1 p0"]);
  });

  it("presses once for a press, not once a frame", () => {
    const h = harness([[pad(0)], [pad(0, { press: true })], [pad(0, { press: true })], [pad(0)], [pad(0, { press: true })]]);
    for (const at of [0, 16, 32, 48, 64]) h.step(at);
    expect(h.got.filter((x) => x === "press p0").length).toBe(2);
  });

  it("leaves a button already down when it starts to whoever it was pressed for", () => {
    const h = harness([[pad(0, { press: true, back: true })], [pad(0, { press: true })], [pad(0)], [pad(0, { press: true })]]);
    h.step(0);
    h.step(16);
    expect(h.got.filter((x) => /press|back/.test(x))).toEqual([]);
    h.step(32);
    h.step(48);
    expect(h.got).toContain("press p0");
  });

  it("gives the second controller its own player, and says so when one comes or goes", () => {
    const h = harness([[pad(0)], [pad(0), pad(1)], [pad(0), pad(1, { press: true })], [pad(0)]]);
    for (const at of [0, 16, 32, 48]) h.step(at);
    expect(h.got).toContain("pads 2");
    expect(h.got).toContain("press p1");
    expect(h.got.filter((x) => x.startsWith("pads"))).toEqual(["pads 1", "pads 2", "pads 1"]);
  });

  it("says plainly whether this page may read controllers at all", () => {
    expect(padsAllowed({ getGamepads: () => [] } as unknown as Navigator)).toBe(true);
    expect(padsAllowed({} as unknown as Navigator)).toBe(false);
    expect(padsAllowed({ getGamepads: () => { throw new Error("blocked"); } } as unknown as Navigator)).toBe(false);
  });
});
