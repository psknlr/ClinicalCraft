import { describe, expect, it } from "vitest";
import { Box3, Group, type BufferAttribute, type Mesh } from "three";
import { canonicalPosition, STERILE_POSITIONS, StaffPositionSchema, TEAM_PLACES } from "@clinicalcraft/core";
import { heldWear } from "../app/places.js";
import { buildHeld, GLOVE } from "./figure/held.js";
import { rgb } from "./figure/sculpt.js";
import { STERILE_GOWN } from "./figure/wear.js";
import { isQualifiedName, staffTag } from "./strings.js";
import { frameOf } from "./figure/anatomy.js";
import { buildPerson, disposeRig, heightOf, looksOf, PATIENT_WEAR, PERSON_HEIGHT, presentationOf, presentationOfSex, ROLE_UNIFORMS, setBlink, setBreath, setDistressed, setMouth, STATURE_SCALE, uniformOf, type AppearanceLike, type PersonRig } from "./npc.js";

/** The drawn meshes of a rig (not the unseen aim box). */
function meshes(rig: PersonRig): Mesh[] {
  const out: Mesh[] = [];
  rig.root.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && m.userData.figure) out.push(m);
  });
  return out;
}

/** The box round what is drawn of a rig, in its root's frame. */
function drawnBox(rig: PersonRig): Box3 {
  rig.root.updateMatrixWorld(true);
  const box = new Box3();
  for (const m of meshes(rig)) box.union(new Box3().setFromObject(m, true));
  return box;
}

function finite(rig: PersonRig): boolean {
  return meshes(rig).every((m) => {
    for (const name of ["position", "normal", "color", "finish"]) {
      const a = m.geometry.getAttribute(name).array as Float32Array;
      for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false;
    }
    return true;
  });
}

/** Every position core knows: a position added there is dressed here or this test fails. */
const POSITIONS = StaffPositionSchema.options;

describe("people of the world (npc.ts)", () => {
  it("a standing adult is of real size: feet on the floor, the head at 1.74 m, three meshes of one material", () => {
    const rig = buildPerson(undefined, { posture: "standing" });
    const box = drawnBox(rig);
    expect(box.min.y).toBeGreaterThan(-0.005);
    expect(box.min.y).toBeLessThan(0.01);
    expect(box.max.y).toBeGreaterThan(PERSON_HEIGHT - 0.06);
    expect(box.max.y).toBeLessThan(PERSON_HEIGHT + 0.05);
    expect(box.max.x - box.min.x).toBeLessThan(0.62);
    const drawn = meshes(rig);
    expect(drawn).toHaveLength(3);
    expect(new Set(drawn.map((m) => m.material)).size).toBe(1);
    expect(finite(rig)).toBe(true);
    // the head group turns about the top of the neck, a little below the chin's height
    expect(rig.headBaseY).toBeGreaterThan(1.5);
    expect(rig.headBaseY).toBeLessThan(1.62);
    expect(rig.tagY).toBeGreaterThan(box.max.y);
  });

  it("every role and every position builds, within a triangle budget, and wears what the job wears", () => {
    for (const role of Object.keys(ROLE_UNIFORMS)) {
      for (const position of [undefined, ...POSITIONS]) {
        const uni = uniformOf(role, position);
        const id = `${role}-${position ?? "none"}`;
        const rig = buildPerson({ ...looksOf(id), shirt: uni.shirt, pants: uni.pants }, { posture: "standing", wear: uni.wear, seed: id, height: heightOf(id) });
        expect(finite(rig), id).toBe(true);
        expect(rig.triangles, id).toBeGreaterThan(6000);
        expect(rig.triangles, id).toBeLessThan(31500);
        disposeRig(rig);
      }
    }
    // nobody wears a white coat in theatre; whoever works scrubbed (core's sterile positions: the surgeon, both
    // assistants and the assistant surgeon, the scrub nurse) is gowned and gloved with their hands held in front
    expect([...STERILE_POSITIONS].sort()).toEqual(["assistant-surgeon", "first-assistant", "scrub-nurse", "second-assistant", "surgeon"]);
    for (const position of STERILE_POSITIONS) {
      const wear = uniformOf(canonicalPosition(position) === "scrub-nurse" ? "nurse" : "attending", position).wear;
      expect(wear, position).toMatchObject({ over: "sterile", gloves: true, cap: true, mask: true, hands: "clasped", stethoscope: false });
    }
    // and nobody outside them is
    for (const position of POSITIONS.filter((p) => !STERILE_POSITIONS.includes(p))) {
      for (const role of Object.keys(ROLE_UNIFORMS)) expect(uniformOf(role, position).wear.over, `${role} ${position}`).not.toBe("sterile");
    }
    for (const position of ["anaesthetist", "circulating-nurse"]) {
      const wear = uniformOf(position === "anaesthetist" ? "attending" : "nurse", position).wear;
      expect(wear).toMatchObject({ over: "none", top: "scrub", cap: true, mask: true });
    }
    expect(uniformOf("attending").wear).toMatchObject({ over: "coat", stethoscope: true });
    expect(uniformOf("attending", "physician").wear).toMatchObject({ over: "coat", stethoscope: true });
    expect(uniformOf("nurse").wear).toMatchObject({ over: "none", top: "scrub", watch: true, stethoscope: false });
    // an unknown role still dresses someone
    expect(uniformOf("visitor").wear.top).toBe("shirt");
  });

  it("statures, builds, hair styles and accessories all build", () => {
    const heights: number[] = [];
    for (const stature of ["infant", "child", "teen", "adult"] as const) {
      const rig = buildPerson({ stature }, { posture: "standing" });
      expect(rig.scale).toBe(STATURE_SCALE[stature]);
      heights.push(drawnBox(rig).max.y);
      expect(finite(rig)).toBe(true);
    }
    expect(heights[0]!).toBeLessThan(heights[1]!);
    expect(heights[1]!).toBeLessThan(heights[2]!);
    expect(heights[2]!).toBeLessThan(heights[3]!);
    expect(heights[0]!).toBeGreaterThan(0.6);
    const widths = (["slim", "average", "heavy"] as const).map((build) => {
      const b = drawnBox(buildPerson({ build }, { posture: "standing" }));
      return b.max.z - b.min.z;
    });
    expect(widths[0]!).toBeLessThan(widths[2]!);
    for (const hairStyle of ["short", "long", "bald", "bun", "ponytail", "curly"] as const) expect(finite(buildPerson({ hairStyle }, { posture: "standing" })), hairStyle).toBe(true);
    for (const accessory of ["none", "glasses", "mask", "nasal-cannula", "oxygen-mask", "sling", "cap"] as const) {
      const rig = buildPerson({ accessory, gown: true }, { posture: "standing", wear: PATIENT_WEAR });
      expect(finite(rig), accessory).toBe(true);
      // only an oxygen mask adds a see-through part
      expect(meshes(rig).length, accessory).toBe(accessory === "oxygen-mask" ? 4 : 3);
    }
    // an appearance that leaves a field undefined falls back to the default, not to nothing
    expect(finite(buildPerson({ hairStyle: undefined, shirt: undefined } as AppearanceLike, { posture: "standing" }))).toBe(true);
  });

  it("sitting puts the thighs on the seat and the feet on the floor; a child on the same seat lets them hang", () => {
    const adult = buildPerson({ gown: true }, { posture: "sitting", surfaceY: 0.5, wear: PATIENT_WEAR });
    const box = drawnBox(adult);
    expect(box.min.y).toBeGreaterThan(-0.01);
    expect(box.min.y).toBeLessThan(0.03);
    expect(box.max.y).toBeGreaterThan(1.25);
    expect(box.max.y).toBeLessThan(1.45);
    expect(box.max.z).toBeGreaterThan(0.45);
    const child = buildPerson({ stature: "child" }, { posture: "sitting", surfaceY: 0.5 });
    expect(drawnBox(child).min.y).toBeGreaterThan(0.1);
  });

  it("lying lays the figure on the mattress: head towards −Z, nothing under the bed, the covers low over it", () => {
    const surface = 0.62;
    const rig = buildPerson({ gown: true }, { posture: "lying", surfaceY: surface, wear: PATIENT_WEAR });
    const box = drawnBox(rig);
    rig.root.updateMatrixWorld(true);
    const head = rig.head.getWorldPosition(rig.head.position.clone());
    expect(head.z).toBeLessThan(-0.45);
    expect(head.y).toBeGreaterThan(surface);
    expect(head.y).toBeLessThan(surface + 0.3);
    expect(box.max.y).toBeLessThan(surface + 0.42);
    // the covers hang a little over the mattress's edge, never to the floor
    expect(box.min.y).toBeGreaterThan(surface - 0.12);
    expect(box.max.z - box.min.z).toBeGreaterThan(1.6);
    expect(box.max.z - box.min.z).toBeLessThan(2.05);
    expect(rig.tagY).toBeGreaterThan(box.max.y);
  });

  it("distress flushes the skin and nothing else, and lifts again exactly", () => {
    const rig = buildPerson({ shirt: "#336699" }, { posture: "standing", wear: uniformOf("nurse").wear });
    const before = meshes(rig).map((m) => (m.geometry.getAttribute("color").array as Float32Array).slice());
    const skinCount = rig.skin.reduce((n, s) => n + s.ranges.reduce((k, [, c]) => k + c, 0), 0);
    expect(skinCount).toBeGreaterThan(1000);
    setDistressed(rig, true);
    expect(rig.distressed).toBe(true);
    let changed = 0;
    meshes(rig).forEach((m, k) => {
      const now = m.geometry.getAttribute("color").array as Float32Array;
      for (let i = 0; i < now.length; i += 3) if (now[i] !== before[k]![i] || now[i + 1] !== before[k]![i + 1] || now[i + 2] !== before[k]![i + 2]) changed++;
    });
    expect(changed).toBeGreaterThan(skinCount * 0.9);
    expect(changed).toBeLessThanOrEqual(skinCount);
    setDistressed(rig, false);
    meshes(rig).forEach((m, k) => expect(Array.from(m.geometry.getAttribute("color").array as Float32Array)).toEqual(Array.from(before[k]!)));
  });

  it("the face moves: the jaw opens below the lips, the lids come down round the eyes, the trunk breathes", () => {
    const rig = buildPerson(undefined, { posture: "standing" });
    const morphs = rig.face.geometry.morphAttributes.position as BufferAttribute[];
    // the jaw, the lids, and the lids' way round the eyes
    expect(morphs).toHaveLength(3);
    expect(rig.face.geometry.morphAttributes.normal).toBeUndefined();
    expect(rig.face.geometry.morphTargetsRelative).toBe(true);
    expect(rig.face.morphTargetInfluences).toEqual([0, 0, 0]);
    const pos = rig.face.geometry.getAttribute("position");
    const moved = (target: BufferAttribute) => {
      let n = 0, top = -Infinity, bottom = Infinity, down = 0;
      for (let i = 0; i < target.count; i++) {
        if (Math.abs(target.getX(i)) + Math.abs(target.getY(i)) + Math.abs(target.getZ(i)) < 1e-7) continue;
        n++;
        top = Math.max(top, pos.getY(i));
        bottom = Math.min(bottom, pos.getY(i));
        down = Math.min(down, target.getY(i));
      }
      return { n, top, bottom, down };
    };
    const jaw = moved(morphs[0]!), lids = moved(morphs[1]!), round = moved(morphs[2]!);
    expect(jaw.n).toBeGreaterThan(400);
    expect(lids.n).toBeGreaterThan(200);
    // the jaw's vertices lie below the eyes' (the lids are up at eye height); both move down
    expect(jaw.top).toBeLessThan(lids.bottom);
    expect(jaw.down).toBeLessThan(-0.006);
    expect(lids.down).toBeLessThan(-0.01);
    // the way round is the lids' own, and only in depth
    expect(round.n).toBeGreaterThan(100);
    expect(round.n).toBeLessThanOrEqual(lids.n);
    expect(round.down).toBe(0);
    expect(round.bottom).toBeGreaterThanOrEqual(lids.bottom);
    setMouth(rig, 0.7);
    setBlink(rig, 1);
    expect(rig.face.morphTargetInfluences).toEqual([0.7, 1, 0]);
    setBlink(rig, 0.5);
    expect(rig.face.morphTargetInfluences).toEqual([0.7, 0.5, 1]);
    setBlink(rig, 0);
    expect(rig.face.morphTargetInfluences).toEqual([0.7, 0, 0]);
    setBreath(rig, 0.02);
    expect(rig.torso.scale.z).toBeCloseTo(1.02);
  });

  it("people with the same face share its form: a second one is built from the first one's casts, in colours of its own", () => {
    const a = buildPerson({ skin: "#d8b494", hair: "#1f1a17", hairStyle: "bun" }, { posture: "standing" });
    const b = buildPerson({ skin: "#a97c5a", hair: "#5a5651", hairStyle: "bun" }, { posture: "standing" });
    const pa = a.face.geometry.getAttribute("position").array as Float32Array, pb = b.face.geometry.getAttribute("position").array as Float32Array;
    expect(Array.from(pb)).toEqual(Array.from(pa));
    const ca = a.face.geometry.getAttribute("color").array as Float32Array, cb = b.face.geometry.getAttribute("color").array as Float32Array;
    let differ = 0;
    for (let i = 0; i < ca.length; i += 3) if (ca[i] !== cb[i] || ca[i + 1] !== cb[i + 1] || ca[i + 2] !== cb[i + 2]) differ++;
    // all but what is the same on everyone: the whites of the eyes, the lights in them, the teeth, the band round a bun
    expect(differ).toBeGreaterThan((ca.length / 3) * 0.85);
    expect(differ).toBeLessThan(ca.length / 3);
    // and each owns its geometry (one may be flushed, or given up, without the other)
    expect(a.face.geometry).not.toBe(b.face.geometry);
    setDistressed(a, true);
    expect(Array.from(b.face.geometry.getAttribute("color").array as Float32Array)).toEqual(Array.from(cb));
    disposeRig(a);
    disposeRig(b);
  });

  it("draws a woman, a man or neither: by what the appearance says, else — staff — by the hair; the people of a case by the sex it records", () => {
    // staff nobody described: cropped or no hair, a man's features; hair that is long, tied back, bobbed or permed, a woman's
    for (const style of ["short", "bald", undefined] as const) expect(presentationOf(style)).toBe("masculine");
    for (const style of ["long", "wavy", "bob", "bun", "ponytail", "curly"] as const) expect(presentationOf(style)).toBe("feminine");
    // the people of a case: by the sex the case records, whatever their hair — and as neither when it records none
    expect(presentationOfSex("female")).toBe("feminine");
    expect(presentationOfSex("male")).toBe("masculine");
    for (const sex of ["unspecified", "intersex", undefined]) expect(presentationOfSex(sex)).toBe("neutral");
    const face = (ap: AppearanceLike) => {
      const rig = buildPerson(ap, { posture: "standing" });
      const out = { position: Array.from(rig.face.geometry.getAttribute("position").array as Float32Array), box: drawnBox(rig) };
      disposeRig(rig);
      return out;
    };
    const man = face({ hairStyle: "short" }), woman = face({ hairStyle: "short", presentation: "feminine" });
    // what the appearance says wins over the hair, and it is another face
    expect(face({ hairStyle: "short", presentation: "masculine" }).position).toEqual(man.position);
    expect(woman.position).not.toEqual(man.position);
    expect(face({ hairStyle: "bob" }).position).toEqual(face({ hairStyle: "bob", presentation: "feminine" }).position);
    expect(face({ hairStyle: "bob", presentation: "masculine" }).position).not.toEqual(face({ hairStyle: "bob" }).position);
    // neither's in particular is a third face, between the two — whatever the hair
    const between = face({ hairStyle: "short", presentation: "neutral" });
    expect(between.position).not.toEqual(man.position);
    expect(between.position).not.toEqual(woman.position);
    const width = (f: typeof man) => f.box.max.x - f.box.min.x;
    expect(width(between)).toBeLessThan(width(man));
    expect(width(between)).toBeGreaterThan(width(woman));
    // and another frame: her shoulders are narrower than his, both of a height
    expect(woman.box.max.x - woman.box.min.x).toBeLessThan(man.box.max.x - man.box.min.x - 0.015);
    expect(woman.box.max.y).toBeCloseTo(man.box.max.y, 6);
    const hers = frameOf("average", "adult", 1), his = frameOf("average", "adult", 0), neither = frameOf("average", "adult");
    expect(hers.shoulders).toBeLessThan(his.shoulders);
    expect(hers.waist).toBeLessThan(his.waist);
    expect(hers.hips).toBeGreaterThan(his.hips);
    expect(hers.neck).toBeLessThan(his.neck);
    expect(hers.bust).toBeGreaterThan(0);
    expect(his.bust).toBe(0);
    expect([neither.shoulders, neither.waist, neither.hips, neither.neck, neither.bust]).toEqual([1, 1, 1, 1, 0]);
    // a child is neither yet: the same child whatever is said; a teenager is on the way
    expect(face({ stature: "child", hairStyle: "bob", presentation: "feminine" }).position).toEqual(face({ stature: "child", hairStyle: "bob", presentation: "masculine" }).position);
    const girl = frameOf("average", "teen", 1);
    expect(girl.shoulders).toBeLessThan(1);
    expect(girl.shoulders).toBeGreaterThan(hers.shoulders);
    expect(frameOf("average", "infant", 1).shoulders).toBe(1);
  });

  it("staff nobody described differ from one another, and are the same every time", () => {
    const ids = Array.from({ length: 40 }, (_, i) => `or-${i}.scrub-nurse`);
    const looks = ids.map((id) => JSON.stringify(looksOf(id)));
    expect(new Set(looks).size).toBeGreaterThan(20);
    expect(ids.map((id) => JSON.stringify(looksOf(id)))).toEqual(looks);
    // among enough of them every style of hair is worn, and both women and men are seen
    const many = Array.from({ length: 400 }, (_, i) => looksOf(`ward-${i}.nurse`));
    expect([...new Set(many.map((l) => l.hairStyle))].sort()).toEqual(["bald", "bob", "bun", "curly", "long", "ponytail", "short", "wavy"]);
    const women = many.filter((l) => presentationOf(l.hairStyle) === "feminine").length;
    expect(women).toBeGreaterThan(160);
    expect(women).toBeLessThan(300);
    for (const id of ids) {
      expect(heightOf(id)).toBeGreaterThanOrEqual(0.94);
      expect(heightOf(id)).toBeLessThanOrEqual(1.05);
    }
    const a = buildPerson(looksOf("a"), { posture: "standing", seed: "a" }), b = buildPerson(looksOf("a"), { posture: "standing", seed: "a" });
    expect(a.phase).toBe(b.phase);
    expect(Array.from(a.face.geometry.getAttribute("position").array as Float32Array)).toEqual(Array.from(b.face.geometry.getAttribute("position").array as Float32Array));
  });

  it("a rig takes the aim with one unseen box and gives up what it owns", () => {
    const parent = new Group();
    const rig = buildPerson(undefined, { posture: "standing" });
    parent.add(rig.root);
    const seen: Mesh[] = [], aim: Mesh[] = [];
    rig.root.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      (m.userData.figure ? seen : aim).push(m);
    });
    expect(aim).toHaveLength(1);
    let disposed = 0;
    for (const m of seen) m.geometry.addEventListener("dispose", () => disposed++);
    disposeRig(rig);
    expect(disposed).toBe(seen.length);
    expect(rig.root.parent).toBeNull();
  });
});

describe("the player's own hand, as their place dresses it (figure/held.ts)", () => {
  /** The colours a built hand is painted in (its one mesh's vertex colours), as `r,g,b` keys. */
  const colours = (wear?: "bedside" | "sterile"): Set<string> => {
    const g = buildHeld(undefined, wear);
    const mesh = g.children[0] as Mesh;
    const c = (mesh.geometry.getAttribute("color") as BufferAttribute).array as Float32Array;
    const out = new Set<string>();
    for (let i = 0; i < c.length; i += 3) out.add(`${c[i]!.toFixed(5)},${c[i + 1]!.toFixed(5)},${c[i + 2]!.toFixed(5)}`);
    return out;
  };
  const key = (hex: string) => rgb(hex).map((v) => v.toFixed(5)).join(",");

  it("in a sterile place — first or second assistant, scrub nurse — gloved, in a gown's sleeve, with no stethoscope; otherwise as always", () => {
    const bedside = colours();
    const sterile = colours("sterile");
    // as always: the white coat's sleeve and the stethoscope's tubing and steel
    for (const hex of ["#f1f2ee", "#1c252d", "#cdd2d5"]) expect(bedside.has(key(hex)), hex).toBe(true);
    // scrubbed: the glove and the gown, and nothing of the stethoscope or the coat
    expect(sterile.has(GLOVE.rgb.map((v) => v.toFixed(5)).join(","))).toBe(true);
    expect(sterile.has(key(STERILE_GOWN))).toBe(true);
    for (const hex of ["#f1f2ee", "#1c252d", "#cdd2d5", "#7fa9c4"]) expect(sterile.has(key(hex)), hex).toBe(false);
    expect((buildHeld(undefined, "sterile").children[0] as Mesh).userData.wear).toBe("sterile");
    // which places are scrubbed: core's sterile positions (the operating surgeon's place is no place: as always)
    expect(TEAM_PLACES.map((p) => heldWear(p))).toEqual(["sterile", "sterile", "sterile"]);
    expect([heldWear(null), heldWear(undefined)]).toEqual(["bedside", "bedside"]);
  });
});

describe("staff name tags (people.ts): the position the facility gives them", () => {
  it("the facility position's title, else the role; a name the facility already qualifies alone — in both languages", () => {
    expect(staffTag({ role: "nurse", position: "scrub-nurse", name: "Chen Yu" }, "en")).toBe("Scrub nurse · Chen Yu");
    expect(staffTag({ role: "nurse", position: "scrub-nurse", name: "陈雨" }, "zh-CN")).toBe("洗手护士 · 陈雨");
    expect(staffTag({ role: "attending", position: "first-assistant", name: "Dr Abe" }, "en")).toBe("First assistant · Dr Abe");
    expect(staffTag({ role: "attending", position: "surgeon", name: "伊藤医生" }, "zh-CN")).toBe("主刀医生 · 伊藤医生");
    // no position: the role, as always
    expect(staffTag({ role: "nurse", name: "Lin Xiao" }, "en")).toBe("Nurse · Lin Xiao");
    expect(staffTag({ role: "nurse", position: null, name: "林晓" }, "zh-CN")).toBe("护士 · 林晓");
    // the facility's name already says it: said once
    expect(staffTag({ role: "attending", position: "assistant-surgeon", name: "Dr Mori (assistant surgeon)" }, "en")).toBe("Dr Mori (assistant surgeon)");
    expect(staffTag({ role: "nurse", position: "scrub-nurse", name: "林护士（洗手）" }, "zh-CN")).toBe("林护士（洗手）");
    // an unknown position word: the role
    expect(staffTag({ role: "porter", position: "juggler", name: "Li Qiang" }, "en")).toBe("Porter · Li Qiang");
    // a qualified name with no position (or one with no title) stands alone too: never "{role} · {name}"
    expect(staffTag({ role: "attending", name: "Dr Ito (surgeon)" }, "en")).toBe("Dr Ito (surgeon)");
    expect(staffTag({ role: "nurse", position: "juggler", name: "林护士（洗手）" }, "zh-CN")).toBe("林护士（洗手）");
  });

  it("isQualifiedName: a name that ends in a bracketed qualifier, in either script", () => {
    expect(["Dr Ito (surgeon)", "林护士（洗手）", "Dr Mori (assistant surgeon) "].map(isQualifiedName)).toEqual([true, true, true]);
    expect(["Dr Ito", "林晓", "(locum) Dr Abe", "陈雨（"].map(isQualifiedName)).toEqual([false, false, false, false]);
  });
});
