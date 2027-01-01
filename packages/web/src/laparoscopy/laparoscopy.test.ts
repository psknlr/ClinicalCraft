/**
 * The lifelike laparoscopic view's own parts, off screen: the hand (what a gesture asks for and when), the
 * tissue that is dissected away (never more than the field shows), the surface it is meshed to, and how the
 * ducts and vessels divide between the patient and the specimen.
 */
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import type { LapGesture } from "../contracts.js";
import { Cover, type CoverRegion } from "./cover.js";
import { displacement, motionUniforms } from "./deform.js";
import { FORCE_AT, give, Hand, HOLD_S, pullForce } from "./hands.js";
import { netBuffers, surfaceNets } from "./nets.js";
import { LEAST_DENSITY, Pacer } from "./pace.js";
import type { Hit, Target } from "./pick.js";
import { CLIP_CLEARANCE, CLIP_DEPTH, clipKeepOut, clipPositions, GAP, onSpecimen, tubeField, tubeGeometry, type TubeSpec } from "./vessels.js";

const hit = (target: Target, at = new Vector3()): Hit => ({ target, rest: at, depth: 0.08 });
const DT = 1 / 60;

function hand(instrument: string, o: { energy?: boolean; region?: string | null; taken?: boolean } = {}) {
  const asked: LapGesture[] = [];
  const core = new Hand({
    instrument: () => instrument,
    port: () => "C",
    energy: () => !!o.energy,
    regionAt: () => o.region ?? null,
    act: (g) => (asked.push(g), o.taken ?? true),
  });
  const spend = (s: number, h: Hit | null, wander = 3): void => {
    for (let t = 0, i = 0; t < s; t += DT, i++) {
      core.move(h, new Vector3(), 100 + (i % 2) * wander, 100);
      core.tick(DT);
    }
  };
  return { core, asked, spend };
}

describe("the hand", () => {
  it("asks for one retraction when a grasped part is let go, with the pull's direction and force", () => {
    const { core, asked } = hand("grasper");
    const neck = hit({ kind: "organ", id: "neck" });
    core.press(neck, new Vector3(), 0, 0);
    core.move(neck, new Vector3(0.012, 0, 0), 60, 0);
    const f = core.tick(DT);
    expect(f.pull?.organ).toBe("neck");
    expect(f.pull!.pull.length()).toBeLessThan(0.012); // tissue gives less than the hand moves
    expect(asked).toEqual([]);
    core.release();
    expect(asked).toEqual([{ kind: "pull", port: "C", organ: "neck", direction: [1, 0, 0], force: "firm" }]);
  });

  it("asks for nothing when a grasp is let go where it was taken", () => {
    const { core, asked } = hand("grasper");
    core.press(hit({ kind: "organ", id: "neck" }), new Vector3(), 0, 0);
    core.tick(DT);
    core.release();
    expect(asked).toEqual([]);
  });

  it("grades a pull by its length", () => {
    expect(pullForce(FORCE_AT.firm / 2)).toBe("gentle");
    expect(pullForce((FORCE_AT.firm + FORCE_AT.excessive) / 2)).toBe("firm");
    expect(pullForce(FORCE_AT.excessive * 1.01)).toBe("excessive");
    expect(give(0.05)).toBeGreaterThan(give(0.02));
  });

  it("dissects by stroking: steps come with the work, slower for a hand held still", () => {
    const moving = hand("maryland", { region: "triangle" });
    moving.core.press(hit({ kind: "cover" }), new Vector3(), 0, 0);
    moving.spend(3, hit({ kind: "cover" }));
    const still = hand("maryland", { region: "triangle" });
    still.core.press(hit({ kind: "cover" }), new Vector3(), 0, 0);
    still.spend(3, hit({ kind: "cover" }), 0);
    expect(moving.asked[0]).toEqual({ kind: "stroke", port: "C", region: "triangle", energy: false });
    expect(moving.asked.length).toBeGreaterThanOrEqual(3);
    expect(still.asked.length).toBeLessThan(moving.asked.length);
  });

  it("stops stroking when a step is refused", () => {
    const { core, asked, spend } = hand("maryland", { region: "plate", taken: false });
    core.press(hit({ kind: "cover" }), new Vector3(), 0, 0);
    spend(4, hit({ kind: "cover" }));
    expect(asked).toHaveLength(1);
    expect(core.working).toBe(false);
  });

  it("clips, cuts and frees a tube once per hold, and only after the hold", () => {
    for (const [instrument, s] of [["clip-applier", HOLD_S.clip], ["scissors", HOLD_S.divide], ["maryland", HOLD_S.isolate]] as const) {
      const { core, asked, spend } = hand(instrument);
      const t2 = hit({ kind: "tube", handle: "T2" });
      core.move(t2, new Vector3(), 100, 100);
      core.press(t2, new Vector3(), 100, 100);
      spend(s * 0.7, t2);
      expect(asked).toEqual([]);
      spend(s + 1, t2);
      expect(asked).toEqual([{ kind: "tube", port: "C", handle: "T2", energy: false }]);
    }
  });

  it("stays on the tube it was put to while that breathes away, and leaves it when the hand moves off", () => {
    const { core, asked, spend } = hand("scissors", { region: "triangle" });
    const t2 = hit({ kind: "tube", handle: "T2" });
    core.move(t2, new Vector3(), 100, 100);
    core.press(t2, new Vector3(), 100, 100);
    spend(1, hit({ kind: "cover" }));
    expect(asked[0]).toMatchObject({ kind: "tube", handle: "T2" });
    core.move(hit({ kind: "tube", handle: "T3" }), new Vector3(), 180, 100);
    expect(core.state()?.over).toEqual({ kind: "tube", handle: "T3" });
  });

  it("does nothing with an empty hand", () => {
    const core = new Hand({ instrument: () => null, port: () => null, energy: () => false, regionAt: () => "triangle", act: () => { throw new Error("asked"); } });
    core.press(hit({ kind: "cover" }), new Vector3(), 0, 0);
    core.tick(2);
    core.release();
    expect(core.state()).toBeNull();
  });
});

const REGION: CoverRegion = { id: "triangle", centre: new Vector3(0.05, 0.095, 0.016), radius: 0.0137, cleared: 0, open: true };
const cover = (r: Partial<CoverRegion> = {}): Cover => new Cover({ regions: [{ ...REGION, ...r }], neck: [], view: new Vector3(0, 0.75, -0.66).normalize(), mobility: () => 0.5, cell: 0.0016 });
const drawn = (c: Cover): number => (c.tick(10), c.geometry.drawRange.count);

describe("the tissue over a region", () => {
  it("is worn by strokes, only as deep as the field's own state allows", () => {
    const c = cover();
    drawn(c);
    const at = REGION.centre.clone().addScaledVector(new Vector3(0, 0.75, -0.66).normalize(), -0.009);
    let first = 0;
    for (let i = 0; i < 200; i++) first += c.stroke(at, 0.004, 0.2);
    expect(first).toBeGreaterThan(0);
    expect(c.stroke(at, 0.004, 0.2)).toBe(0); // nothing more until the field says so
    c.update([{ ...REGION, cleared: 0.5 }], []);
    expect(c.stroke(at, 0.004, 0.2)).toBeGreaterThan(0);
  });

  it("goes away as the region is cleared, and belongs to no region then", () => {
    const c = cover();
    expect(c.regionAt(REGION.centre)?.id).toBe("triangle");
    const whole = drawn(c);
    c.update([{ ...REGION, cleared: 1 }], []);
    for (let i = 0; i < 4; i++) c.tick(10);
    expect(c.geometry.drawRange.count).toBeLessThan(whole);
    expect(c.regionAt(REGION.centre)).toBeNull();
  });
});

describe("the surface of a solid", () => {
  it("encloses its volume, facing outwards", () => {
    const n = 44, cell = 0.06, o = -1.32;
    const d = new Float32Array(n ** 3);
    let i = 0;
    for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d[i++] = Math.hypot(o + x * cell, o + y * cell, o + z * cell) - 1;
    const net = netBuffers(20000);
    surfaceNets({ nx: n, ny: n, nz: n, cell, origin: [o, o, o] }, d, net);
    const p = (k: number): Vector3 => new Vector3().fromArray(net.position, net.index[k] * 3);
    let volume = 0;
    for (let k = 0; k < net.indices; k += 3) volume += p(k).dot(p(k + 1).cross(p(k + 2))) / 6;
    expect(volume).toBeGreaterThan(4.0);
    expect(volume).toBeLessThan(4.3);
  });
});

describe("a divided tube", () => {
  const tube: TubeSpec = { points: [new Vector3(0, 0, 0), new Vector3(0.015, 0, 0), new Vector3(0.03, 0, 0)], radius: 0.002, clips: 3, divided: true, held: 1 };
  const reach = (t: TubeSpec): [number, number] => {
    const g = tubeGeometry(t, () => 0.2, () => 0.1, () => 0).geometry;
    g.computeBoundingBox();
    return [g.boundingBox!.min.x, g.boundingBox!.max.x];
  };

  it("leaves one piece on the specimen: it moves with it, and goes with it", () => {
    expect(onSpecimen(tube, 0.8)).toBe(true);
    expect(onSpecimen(tube, 0.2)).toBe(false);
    expect(onSpecimen({ ...tube, divided: false }, 0.8)).toBe(false);
    expect(tubeField(tube, 0.8, 0.2, 0.1)).toEqual([1, 0.1]);
    expect(tubeField(tube, 0.2, 0.2, 0.1)[0]).toBeLessThan(0.2);
    expect(reach(tube)[1]).toBeGreaterThan(0.029);
    expect(reach({ ...tube, gone: true })[1]).toBeLessThan(0.015);
  });

  it("keeps clips on both sides of the cut", () => {
    const at = clipPositions(3, 0.03, true);
    expect(at.filter((u) => u < 0.5)).toHaveLength(1);
    expect(at.filter((u) => u > 0.5)).toHaveLength(2);
  });

  it("keeps every clip clear of the tube that joins an end, and still off the cut", () => {
    // the case's cystic duct: 17.1 mm, 2.4 mm radius, three clips, the common bile duct (3.1 mm) at u = 1
    const L = 0.01711, CBD = 0.0031;
    const at = clipPositions(3, L, true, [0, CBD]);
    expect(at.filter((u) => u < 0.5)).toHaveLength(1); // one clip goes with the gallbladder
    expect(at.filter((u) => u > 0.5)).toHaveLength(2); // two stay on the stump
    for (const u of at) {
      expect((1 - u) * L).toBeGreaterThanOrEqual(CBD + CLIP_DEPTH / 2 + CLIP_CLEARANCE - 1e-9); // off the joined duct
      expect(Math.abs(u - 0.5) * L).toBeGreaterThanOrEqual(GAP / 2 + CLIP_DEPTH / 2 - 1e-9); // off the cut faces
      expect(u).toBeGreaterThan(0);
      expect(u).toBeLessThan(1);
    }
    const stump = at.filter((u) => u > 0.5).sort((x, y) => x - y);
    expect((stump[1] - stump[0]) * L).toBeGreaterThan(CLIP_DEPTH); // two clips, not one on top of the other
    expect((stump[1] - stump[0]) * L).toBeLessThanOrEqual(0.002); // packed close, as a short stump asks
    expect(clipKeepOut(CBD, L)).toBeCloseTo(0.004075, 6);
    expect(clipKeepOut(0, L)).toBeCloseTo(0.03 * L, 6); // a free end keeps only its own margin
    const free = clipPositions(3, L, true); // the same duct with nothing joining it
    expect(Math.max(...free)).toBeCloseTo(1 - 0.03, 6); // only its own margin from the end
    expect(Math.max(...at)).toBeLessThan(Math.max(...free)); // the joined duct pulls the clips back
  });
});

describe("the moving field", () => {
  it("pulls most at the grasp, and lifts only the specimen off its bed", () => {
    const m = motionUniforms();
    m.uGrabC.value[0].set(0, 0, 0, 0.02);
    m.uGrabV.value[0].set(0.01, 0, 0, 0);
    const near = displacement(m, new Vector3(), 1, -1, new Vector3()).x, far = displacement(m, new Vector3(0.04, 0, 0), 1, -1, new Vector3()).x;
    expect(near).toBeCloseTo(0.01, 6);
    expect(far).toBeLessThan(0.001);
    m.uPeel.value.set(0, 0, 0.01);
    m.uFreed.value = 1;
    expect(displacement(m, new Vector3(1, 0, 0), 1, 0.2, new Vector3()).z).toBeCloseTo(0.01, 6);
    expect(displacement(m, new Vector3(1, 0, 0), 0.1, 0.2, new Vector3()).z).toBe(0); // the liver stays
  });
});

describe("the pace", () => {
  const feed = (p: Pacer, s: number, n: number) => Array.from({ length: n }, () => p.frame(s)).filter((x) => x !== null);

  it("leaves a fast machine and a single hitch alone", () => {
    const p = new Pacer({ density: 1.5, plain: false });
    expect(feed(p, 1 / 60, 400)).toEqual([]);
    expect(p.frame(6)).toBeNull(); // back from another tab
    expect(feed(p, 1 / 60, 400)).toEqual([]);
  });

  it("takes pixels first, then the finer shading, from a slow one", () => {
    const steps = feed(new Pacer({ density: 1.5, plain: false }), 0.045, 1000);
    expect(steps[0]).toMatchObject({ plain: false });
    expect(steps[0]!.density).toBeLessThan(1.5);
    expect(steps[steps.length - 1]).toEqual({ density: LEAST_DENSITY, plain: true });
  });

  it("draws as lightly as it can within a few frames without a graphics card", () => {
    expect(feed(new Pacer({ density: 1, plain: false }), 4.4, 3)).toEqual([{ density: LEAST_DENSITY, plain: true }]);
  });
});
