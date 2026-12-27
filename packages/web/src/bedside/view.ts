/**
 * The bedside view: a lifelike patient in their bed, examined and treated with the learner's own hand. The instrument
 * in the hand follows the pointer over the body, lies on the skin where it touches, presses in, is held, tapped or
 * drawn — and says which place was reached (`onPlace`). It knows no medicine: what a finding is, whether a step is
 * allowed and what it means is the case's and the engine's; what is seen, heard and how the patient answers is given
 * to it (docs/BEDSIDE.md).
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  AdditiveBlending,
  CanvasTexture,
  Color,
  Group,
  LinearSRGBColorSpace,
  Mesh,
  MeshBasicMaterial,
  NoToneMapping,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Quaternion,
  RingGeometry,
  Matrix4,
  Scene,
  SpotLight,
  Vector3,
  WebGLRenderer,
  type Object3D,
  type Texture,
} from "three";
import type { Asked, BodyResponse, BodyState } from "@clinicalcraft/core";
import { noiseVolume, vesselSheet } from "../laparoscopy/noise.js";
import { LEAST_DENSITY, Pacer } from "../laparoscopy/pace.js";
import { BED, createBed, type Bed } from "./bed.js";
import { gloveHand, type Grip } from "./hand-model.js";
import type { HumanData } from "./human-data.js";
import { clear, cuffGeometry, fluidBag, held, line, rubber, worn, type HeldId, type WornId } from "./instruments.js";
import { createPerson, type Face, type Person, type PersonSpec } from "./person.js";
import { bedsideCamera } from "./post.js";
import { between, LYING, posed, type BodyPose } from "./rig.js";
import { createRoom, type Room, type Setting } from "./room.js";
import type { SkinLook, SkinSign } from "./skin.js";
import { tapeWeave } from "./instruments.js";
import { placeAt, PLACES } from "./zones.js";
import { MeshStandardMaterial } from "three";

/** How the instrument in the hand is used. */
export type Gesture = "hold" | "tap" | "tap-twice" | "drag";
/** The part of a patient's look that changes while you watch. */
type SkinColour = { pallor: number; flush: number; cyanosis: number; jaundice: number; sweat: number };

export interface HandTool {
  id: string;
  held: HeldId | null;
  grip: Grip;
  gesture: Gesture;
  /** Seconds it is held at a place. */
  seconds: number;
  /** How deep it presses (m). */
  depth: number;
  /** A drag that moves the limb it is on (a range of movement). A wipe does not. */
  moves?: boolean;
}

/** The patient as they are now. */
export interface PatientShown {
  signs: readonly SkinSign[];
  states: Partial<Record<BodyState, number>>;
  /** Breaths a minute (null: they are not breathing by themselves or it is not known — drawn quietly). */
  breaths: number | null;
  worn: readonly { id: WornId | "cuff" | "leads"; place: string }[];
  /** A bag running into the cannula. */
  drip: boolean;
  /** How far the back is raised (degrees), or on the side, or sitting forward. */
  raise: number;
}

export type Exposed = "covered" | "belly" | "legs";
export type Framing = "whole" | "face" | "chest" | "belly" | "arm-left" | "arm-right" | "legs" | "feet";

export interface BedsideViewOptions {
  canvas: HTMLCanvasElement;
  human: HumanData;
  person: PersonSpec;
  setting: Setting;
  shown: PatientShown;
  quality?: "high" | "low";
  reducedMotion(): boolean;
  /** Draws the monitor's screen (absent: dark). */
  monitor?: { canvas: HTMLCanvasElement; draw(time: number): void };
  /** A place was reached with the tool in the hand. */
  onPlace(place: string, tool: HandTool): void;
  /** The hand came to a place, or left it (null): for what is heard there. */
  onTouch?(place: string | null, tool: HandTool): void;
  /** 0–1 of what is being done at the place under the hand, and where the pointer is (CSS pixels). */
  onProgress?(p: { place: string | null; progress: number; x: number; y: number } | null): void;
  /** Frames are drawn by the caller (tests, films). */
  manual?: boolean;
}

export interface BedsideView {
  setTool(tool: HandTool | null): void;
  /** The places still to reach with it (marked on the body when `marks`). */
  setPlaces(places: readonly string[], marks: boolean): void;
  show(p: PatientShown): void;
  expose(e: Exposed): void;
  /** The patient is somewhere else now. */
  place(s: Setting): void;
  frame(f: Framing, at?: string): void;
  /** The patient answers a touch, does what is asked, or speaks. */
  respond(r: BodyResponse, place: string | null): void;
  perform(a: Asked, r?: BodyResponse): void;
  speak(on: boolean): void;
  zoom(step: number): void;
  orbit(dx: number, dy: number): void;
  resize(): void;
  /** One frame, `dt` seconds on (with `manual`). */
  step(dt: number): void;
  /** Time goes on without a picture (with `manual`). */
  tick(dt: number): void;
  /** Where a place is on the canvas (CSS pixels; null: behind or out of the picture). */
  where(place: string): { x: number; y: number } | null;
  /** Whether the view has come to rest where it was sent. */
  settled(): boolean;
  /** The pointer, for a caller that has its own (a demonstration, a test). */
  point(kind: "move" | "down" | "up", x: number, y: number): void;
  dispose(): void;
}

const V = (x = 0, y = 0, z = 0): Vector3 => new Vector3(x, y, z);
const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
const ease = (t: number): number => t * t * (3 - 2 * t);
const toward = (now: number, to: number, rate: number, dt: number): number => now + (to - now) * (1 - Math.exp(-rate * dt));

interface Act {
  age: number;
  length: number;
  pose?(t: number): BodyPose;
  face?(t: number): Partial<Face>;
}

export function createBedside(o: BedsideViewOptions): BedsideView {
  const { canvas } = o;
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance", ...((canvas as { ctx?: WebGL2RenderingContext }).ctx ? { context: (canvas as unknown as { ctx: WebGL2RenderingContext }).ctx } : {}) });
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  const scene = new Scene();
  const camera = new PerspectiveCamera(32, 1, 0.04, 20);
  /** A machine with no graphics card draws this view in seconds a frame: start it plain, before it has to catch up. */
  const software = ((): boolean => {
    if (o.quality) return false; // the caller says how it should be drawn
    try {
      const gl = renderer.getContext();
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
      return /llvmpipe|softpipe|swiftshader|software|mesa offscreen|microsoft basic/i.test(name);
    } catch {
      return false;
    }
  })();
  let quality = o.quality ?? (software ? "low" : "high");
  const chain = bedsideCamera(renderer, quality);
  const owned: { dispose(): void }[] = [chain];

  /* ---------------- who and where ---------------- */
  const person: Person = createPerson(o.human, { ...o.person, detail: (o.person.detail ?? 1) * (quality === "low" ? 0.45 : 1) });
  const noise = noiseVolume(), vessels = vesselSheet();
  owned.push(noise, vessels, person);
  person.body.uNoise.value = noise;
  person.body.uVessels.value = vessels;
  const seed = [...o.person.seed].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 9973, 7);
  let setting = o.setting;
  const tall = person.rig.heads[person.rig.index.get("head")!]!.y - person.rig.heads[person.rig.index.get("foot.L")!]!.y;
  const scale = clamp(tall / 1.36, 0.36, 1.08);
  let room: Room = createRoom(person.body, setting, seed % 17);
  let bed: Bed = createBed(person.body, scale, seed % 13, setting === "garden");
  scene.add(room.root, bed.root, person.root);
  let env: { texture: Texture; dispose(): void } | null = null;
  const reflect = (): void => {
    const pmrem = new PMREMGenerator(renderer);
    env?.dispose();
    env = pmrem.fromScene(room.surroundings, 0.03);
    pmrem.dispose();
    scene.environment = env.texture;
    scene.environmentIntensity = 0.5;
  };
  reflect();
  person.root.rotation.x = -Math.PI / 2;
  const tex = o.monitor ? new CanvasTexture(o.monitor.canvas) : null;
  if (tex) owned.push(tex);
  const lightScreen = (): void => {
    if (!tex) return;
    const m = room.screen.material as MeshBasicMaterial;
    m.map = tex;
    m.color.setScalar(1.5);
    m.needsUpdate = true;
  };
  lightScreen();

  /* ---------------- the pose, the bedclothes ---------------- */
  let shown = o.shown;
  let raise = shown.raise, raiseTo = shown.raise;
  const resting = (): BodyPose => {
    const s = shown.states;
    const drowsy = s.unconscious ?? 0;
    return posed(LYING, { raise, head: { nod: 12 - raise * 0.10 + (drowsy ? -4 : 0), turn: -9 + (drowsy ? 16 : 0) } });
  };
  let base = resting();
  let current = base;
  const hip = person.rig.heads[person.rig.index.get("upperleg01.L")!]!;
  const world = new Float32Array(o.human.parts[0]!.vertices[1] * 3);
  let exposure: Exposed = "covered";
  const mix = { up: 1, down: 0, legs: 0 };
  const armVertex = Uint8Array.from({ length: o.human.parts[0]!.vertices[1] }, (_, v) => {
    let w = 0;
    for (let k = 0; k < 4; k++) if (/arm|wrist|finger|metac/.test(o.human.bones[o.human.boneIndex[v * 4 + k]!]!.name)) w += o.human.boneWeight[v * 4 + k]!;
    return w > 120 ? 1 : 0;
  });
  const settle = (): void => {
    const s = person.surface();
    let low = 9;
    for (let i = 0; i < s.positions.length; i += 3) if (!armVertex[i / 3] && Math.abs(s.positions[i + 1]! - hip.y) < 0.12 * scale) low = Math.min(low, s.positions[i + 2]!);
    person.root.position.set(0, BED.top - 0.014 - low, BED.hinge - 0.03 + hip.y);
    person.root.updateMatrixWorld(true);
  };
  const toWorld = (): void => {
    const s = person.surface(), v = V();
    for (let i = 0; i < world.length; i += 3) v.fromArray(s.positions, i).applyMatrix4(person.root.matrixWorld).toArray(world, i);
  };
  const at = (c: readonly [number, number, number]): { at: Vector3; out: Vector3 } => {
    const l = person.locate(c);
    return { at: person.root.localToWorld(l.at.clone()), out: l.out.clone().transformDirection(person.root.matrixWorld) };
  };
  const layBed = (): void => {
    bed.raise(raise);
    settle();
    toWorld();
    const s = person.surface();
    {
      // where their back and the back of their head are, over the raised part of the bed
      const a = (raise * Math.PI) / 180, back: number[] = [];
      let hb = 9, hz = 0, hn = 0;
      for (let i = 0; i < world.length; i += 3) {
        const cy = o.human.base[i + 1]!, dy = world[i + 1]! - (BED.top - 0.02), dz = world[i + 2]! - BED.hinge;
        const h = dy * Math.cos(a) + dz * Math.sin(a), l = dz * Math.cos(a) - dy * Math.sin(a);
        if (cy > 3 && cy < 5.2 && Math.abs(o.human.base[i]!) < 1.3) back.push(h);
        if (cy > 6.9) (hb = Math.min(hb, h)), (hz += l), hn++;
      }
      back.sort((p, q) => p - q);
      bed.fit(back[Math.floor(back.length * 0.02)] ?? 0.02, hb, hz / hn);
    }
    bed.cover(
      { positions: world, triangles: s.triangles, arms: (v) => armVertex[v] === 1, padding: (v) => { const y = o.human.base[v * 3 + 1]!, x = Math.abs(o.human.base[v * 3]!); return y > 0.2 && y < 5.4 && x < 1.95 ? 0.026 : 0; } },
      { up: at([0, 3.1, 1.5]).at.z, down: at([0, 0.86, 1.4]).at.z, thigh: at([1.4, -2.35, 0.7]).at.z },
    );
    bed.draw(mix.up, mix.down, mix.legs);
  };

  /* ---------------- what stays on the patient ---------------- */
  const wornNow = new Map<string, Object3D>();
  const lines: Mesh[] = [];
  const wire = rubber("#5b666d");
  const boneOf = (place: string): string => {
    const c = PLACES[place]!.at, S = c[0] >= 0 ? "L" : "R";
    if (/hand|wrist/.test(place)) return `wrist.${S}`;
    if (/fingertip/.test(place)) return `finger2-3.${S}`;
    if (/forearm/.test(place)) return `lowerarm02.${S}`;
    if (/elbow-crease|elbow/.test(place)) return `lowerarm01.${S}`;
    if (/upper-arm/.test(place)) return `upperarm02.${S}`;
    if (/face|mouth|nose|eye|\bear\b|forehead|cheek|chin|scalp|jaw/.test(place)) return "head";
    if (/thigh|groin/.test(place)) return `upperleg02.${S}`;
    if (/knee|shin|calf/.test(place)) return `lowerleg01.${S}`;
    if (/foot|toe|sole|ankle/.test(place)) return `foot.${S}`;
    return /lung-upper|shoulder|supra|neck|aortic|pulm/.test(place) ? "spine01" : "spine02";
  };
  /** The frame of a thing worn at a place: +Z out of the body, +Y the way that suits it. */
  const frameAt = (place: string, up?: Vector3): Matrix4 => {
    const l = person.locate(PLACES[place]!.at);
    const z = l.out.clone();
    let y = up ?? V(0, 1, 0);
    if (!up && /arm|elbow|wrist|hand|finger/.test(place)) {
      const S = PLACES[place]!.at[0] >= 0 ? "L" : "R";
      const a = person.bone(`lowerarm01.${S}`).getWorldPosition(V()), b = person.bone(`wrist.${S}`).getWorldPosition(V());
      y = person.root.worldToLocal(a).sub(person.root.worldToLocal(b)).normalize();
      if (/fingertip/.test(place)) y.negate();
    }
    y = y.clone().addScaledVector(z, -y.dot(z)).normalize();
    const x = V().crossVectors(y, z);
    return new Matrix4().makeBasis(x, y, z).setPosition(l.at);
  };
  const attach = (obj: Object3D, bone: string, inPerson: Matrix4): void => {
    const b = person.bone(bone);
    const local = b.matrixWorld.clone().invert().multiply(person.root.matrixWorld).multiply(inPerson);
    local.decompose(obj.position, obj.quaternion, obj.scale);
    b.add(obj);
  };
  const small = clamp(scale, 0.5, 1);
  const cuff = (place: string): Object3D => {
    const S = PLACES[place]!.at[0] >= 0 ? "L" : "R";
    const s = person.surface();
    const from = person.root.worldToLocal(person.bone(`upperarm01.${S}`).getWorldPosition(V())), to = person.root.worldToLocal(person.bone(`lowerarm01.${S}`).getWorldPosition(V()));
    const axis = to.clone().sub(from), len = axis.length();
    axis.normalize();
    const x = V(0, 0, 1).addScaledVector(axis, -axis.z).normalize(), y = V().crossVectors(axis, x);
    const rings: Vector3[][] = [];
    for (let j = 0; j < 12; j++) {
      const h = len * (0.52 + (0.36 * j) / 11), c = from.clone().addScaledVector(axis, h);
      const r = new Float32Array(28);
      for (let i = 0; i < s.positions.length; i += 3) {
        if (!armVertex[i / 3]) continue;
        const p = V().fromArray(s.positions, i).sub(c), d = p.dot(axis);
        if (Math.abs(d) > 0.03 * scale || p.length() > 0.075 * scale) continue;
        const u = p.dot(x), w = p.dot(y), k = Math.floor((Math.atan2(w, u) / (2 * Math.PI) + 1) * 28 + 0.5) % 28;
        r[k] = Math.max(r[k]!, Math.hypot(u, w));
      }
      for (let round = 0; round < 28 && r.some((q) => !q) && r.some((q) => q); round++) {
        const was = r.slice();
        for (let k = 0; k < 28; k++) if (!was[k]) r[k] = Math.max(was[(k + 1) % 28]!, was[(k + 27) % 28]!);
      }
      const some = [...r].filter((q) => q > 0), avg = some.reduce((a, b) => a + b, 0) / Math.max(1, some.length) || 0.045;
      const smooth = [...r].map((_, k) => { let t = 0; for (let d = -2; d <= 2; d++) t += r[(k + d + 28) % 28]! || avg; return t / 5 + 0.0035; });
      rings.push(smooth.map((q, k) => c.clone().addScaledVector(x, Math.cos((k / 28) * 2 * Math.PI) * q).addScaledVector(y, Math.sin((k / 28) * 2 * Math.PI) * q)));
    }
    const g = new Group();
    const m = new Mesh(cuffGeometry(rings), new MeshStandardMaterial({ color: "#2c4a63", roughness: 0.9, side: DoubleSide }));
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return g;
  };
  /** Cloth tape that holds a breathing tube: stuck along the cheeks and lips, following them, and wrapped once round the tube. */
  const tubeTape = (): Object3D => {
    const { positions: s, normals: ns, canon: c, triangles } = person.surface(), near: number[] = [];
    for (let t = 0; t < triangles.length; t += 3) {
      const v = triangles[t]!;
      if (Math.abs(c[v * 3]!) < 1.0 && c[v * 3 + 1]! > 6.0 && c[v * 3 + 1]! < 7.2 && c[v * 3 + 2]! > 0.4) near.push(t);
    }
    /** The outermost skin at a place on the face seen from the front. */
    const skinAt = (x: number, y: number, out: number): Vector3 => {
      let high = -9;
      const p = V(), n = V();
      for (const t of near) {
        const [a, b, d] = [triangles[t]! * 3, triangles[t + 1]! * 3, triangles[t + 2]! * 3];
        const area = (c[b]! - c[a]!) * (c[d + 1]! - c[a + 1]!) - (c[d]! - c[a]!) * (c[b + 1]! - c[a + 1]!);
        if (area < 1e-7) continue;
        const u = ((c[b]! - x) * (c[d + 1]! - y) - (c[d]! - x) * (c[b + 1]! - y)) / area, w = ((c[d]! - x) * (c[a + 1]! - y) - (c[a]! - x) * (c[d + 1]! - y)) / area, q = 1 - u - w;
        if (u < -1e-4 || w < -1e-4 || q < -1e-4) continue;
        const z = u * c[a + 2]! + w * c[b + 2]! + q * c[d + 2]!;
        if (z < high) continue;
        high = z;
        for (const [to, from] of [[p, s], [n, ns]] as const) to.set(u * from[a]! + w * from[b]! + q * from[d]!, u * from[a + 1]! + w * from[b + 1]! + q * from[d + 1]!, u * from[a + 2]! + w * from[b + 2]! + q * from[d + 2]!);
      }
      return p.addScaledVector(n.normalize(), out);
    };
    const g = new Group(), cloth = new MeshStandardMaterial({ map: tapeWeave(), color: "#e9e2d2", roughness: 0.92, side: DoubleSide });
    // one along the upper lip, one below the lower, each running out over both cheeks
    for (const [y0, rise, wide, reach] of [[6.762, 0.17, 0.092, 0.70], [6.40, 0.30, 0.10, 0.56]] as const) {
      const nx = 48, ny = 6, at: number[] = [], uv: number[] = [], ix: number[] = [];
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
        const t = (i / nx) * 2 - 1, ragged = (Math.abs(t) === 1 ? 0.012 * Math.sin(j * 5.1 + y0) : 0);
        const x = t * reach + ragged, y = y0 + rise * t * t + (j / ny - 0.5) * wide * (1 + 0.04 * Math.sin(i * 0.9 + y0));
        const p = skinAt(x, y, (0.0012 + 0.0002 * Math.sin(i * 1.3 + j)) * Math.max(0.6, scale));
        at.push(p.x, p.y, p.z);
        uv.push(t * 6, j / ny);
        if (i < nx && j < ny) {
          const a = i * (ny + 1) + j, b = a + ny + 1;
          ix.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
      const geo = new BufferGeometry();
      geo.setAttribute("position", new BufferAttribute(Float32Array.from(at), 3));
      geo.setAttribute("uv", new BufferAttribute(Float32Array.from(uv), 2));
      geo.setIndex(ix);
      geo.computeVertexNormals();
      const m = new Mesh(geo, cloth);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    g.name = "worn-tape";
    return g;
  };
  const ports = { right: V(), left: V(), any: false };
  const dressPatient = (): void => {
    for (const x of wornNow.values()) {
      x.removeFromParent();
      x.traverse((k) => (k as Mesh).isMesh && (x.name === "worn-cuff" || x.name === "worn-tape") && (k as Mesh).geometry.dispose());
    }
    wornNow.clear();
    for (const l of lines.splice(0)) {
      l.geometry.dispose();
      l.removeFromParent();
    }
    ports.any = false;
    person.root.updateMatrixWorld(true);
    const list = [...shown.worn];
    for (const w of list.filter((x) => x.id === "leads")) list.splice(list.indexOf(w), 1, ...["shoulder-right", "shoulder-left", "chest-side-left"].map((place) => ({ id: "electrode" as const, place })));
    for (const w of list) {
      const key = `${w.id}@${w.place}`;
      if (wornNow.has(key) || !PLACES[w.place]) continue;
      if (w.id === "cuff") {
        const c = cuff(w.place);
        c.name = "worn-cuff";
        attach(c, `upperarm02.${PLACES[w.place]!.at[0] >= 0 ? "L" : "R"}`, new Matrix4());
        wornNow.set(key, c);
        continue;
      }
      if (w.id === "leads") continue;
      const obj = worn(w.id);
      if (w.id === "electrode") {
        // on the skin at the edge of the gown
        const spot = ({ "shoulder-right": [-1.12, 5.42, 0.72], "shoulder-left": [1.12, 5.42, 0.72], "chest-side-left": [0.42, 5.55, 0.82] } as Record<string, [number, number, number]>)[w.place] ?? PLACES[w.place]!.at;
        const l = person.locate(spot), z = l.out, y = V(0, 1, 0).addScaledVector(z, -z.y).normalize();
        attach(obj, "spine01", new Matrix4().makeBasis(V().crossVectors(y, z), y, z).setPosition(l.at));
        obj.updateMatrixWorld(true);
        const p = obj.getWorldPosition(V()), out = V(0, 0, 1).transformDirection(obj.matrixWorld);
        const end = V(0.62, 1.42, -1.14);
        lines.push(line([p.clone().addScaledVector(out, 0.007), p.clone().addScaledVector(out, 0.02).add(V(0.02, 0, 0.02)), V(BED.half - 0.05, BED.top + 0.16 + raise * 0.004, -0.42), V(0.56, 1.05, -0.95), end], 0.0014, wire));
        scene.add(lines[lines.length - 1]!);
      } else if (w.id === "mask" || w.id === "prongs" || w.id === "nasal-tube" || w.id === "airway") {
        const nose = person.locate([0, w.id === "airway" ? 6.6 : w.id === "mask" ? 6.72 : 6.86, 1.62]).at;
        const m = new Matrix4().setPosition(nose);
        const hq = person.bone("head").getWorldQuaternion(new Quaternion()).premultiply(person.root.getWorldQuaternion(new Quaternion()).invert());
        if (w.id === "airway") {
          const strips = tubeTape();
          attach(strips, "head", new Matrix4());
          wornNow.set(`${key}-tape`, strips);
        }
        attach(obj, "head", new Matrix4().compose(nose, hq, V(1, 1, 1).multiplyScalar(clamp(scale * 1.25, 0.6, 1.04))).premultiply(new Matrix4()));
        void m;
      } else {
        attach(obj, boneOf(w.place), frameAt(w.place).scale(V(1, 1, 1).multiplyScalar(small * (w.id === "cannula" ? 0.72 : 1))));
        if (w.id === "cannula") {
          obj.updateMatrixWorld(true);
          ports.any = true;
          ports.right.copy(obj.localToWorld(V(0.022, -0.012, 0.010)));
        }
      }
      wornNow.set(key, obj);
    }
    if (shown.drip) {
      if (!bagShown) {
        bagShown = fluidBag();
        bagShown.position.copy(room.hook);
        scene.add(bagShown);
      }
      const from = room.hook.clone().add(V(0, -0.29, 0));
      const to = ports.any ? ports.right : V(-0.3, BED.top + 0.1, 0);
      lines.push(line([from, from.clone().add(V(0.01, -0.28, 0.02)), V(0.50, BED.top + 0.34, -0.42), V(0.22, BED.top + 0.36 + raise * 0.003, -0.20), to.clone().add(V(0.10, 0.06, 0.02)), to], 0.0017, clear("#dfe9ea", 0.8)));
      scene.add(lines[lines.length - 1]!);
    } else if (bagShown) {
      bagShown.removeFromParent();
      bagShown = null;
    }
  };
  let bagShown: Group | null = null;

  /* ---------------- how they look ---------------- */
  /**
   * Skin colour does not switch: it settles. How fast depends on what it is — sweat and a flush come and go in
   * seconds, pallor over half a minute, yellow over minutes, because bilirubin leaves the skin slowly. These are
   * the speeds the picture eases at, not a claim about how long any of it takes in a patient.
   */
  const SETTLE: Record<keyof SkinColour, number> = { pallor: 0.12, flush: 0.3, cyanosis: 0.45, jaundice: 0.02, sweat: 0.25 };
  let drawnLook: SkinColour | null = null, wantLook: SkinColour = { pallor: 0, flush: 0, cyanosis: 0, jaundice: 0, sweat: 0 };
  const settleSkin = (dt: number): void => {
    if (!drawnLook) return;
    let moved = false;
    for (const k of Object.keys(SETTLE) as (keyof SkinColour)[]) {
      const want = wantLook[k], have = drawnLook[k];
      if (Math.abs(want - have) < 0.002) {
        if (have !== want) {
          drawnLook[k] = want;
          moved = true;
        }
        continue;
      }
      drawnLook[k] = have + (want - have) * (1 - Math.exp(-SETTLE[k] * dt));
      moved = true;
    }
    if (moved) person.skin.look({ ...o.person.look, ...drawnLook });
  };

  const look = (): void => {
    const s = shown.states;
    wantLook = { pallor: s.pale ?? 0, flush: s.flushed ?? 0, cyanosis: s.blue ?? 0, jaundice: s.yellow ?? 0, sweat: s.sweating ?? 0 };
    // the first look, and a view that asks for no movement, is drawn as it is
    if (!drawnLook || o.reducedMotion()) drawnLook = { ...wantLook };
    const l: SkinLook = { ...o.person.look, ...drawnLook };
    person.skin.look(l);
    const belly = (s.distended ?? 0) * 0.055 * scale;
    // the bedclothes go over it too
    if (belly !== person.body.uBelly.value) poseDirty = true;
    person.body.uBelly.value = belly;
    person.body.uDraw.value = Math.max(0, (s.breathless ?? 0) - 0.25);
    person.body.uDepth.value = (0.005 + 0.006 * Math.max(s.breathless ?? 0, 1.3 * (s["breathing-deep"] ?? 0))) * scale;
    const extra: SkinSign[] = [];
    if (s["swollen-legs"]) for (const x of [1.95, -1.95]) extra.push({ kind: "lump", at: [x, -6.3, 0.2], size: [0.9, 1.9, 0.95], strength: 1, raised: 0.011 * s["swollen-legs"]! });
    if (s["swollen-face"]) for (const x of [0.36, -0.36]) extra.push({ kind: "lump", at: [x, 7.12, 1.3], size: [0.34, 0.24, 0.3], strength: 1, raised: 0.0042 * s["swollen-face"]! });
    if (s["neck-veins-full"]) extra.push({ kind: "lump", at: [-0.5, 5.95, 0.55], size: [0.11, 0.62, 0.3], strength: 1, raised: 0.0038 });
    if (s["red-eyes"]) for (const x of [0.32, -0.32]) extra.push({ kind: "redness", at: [x, 7.26, 1.3], size: [0.26, 0.17, 0.3], strength: 0.7 * s["red-eyes"]! });
    person.signs([...shown.signs, ...extra]);
  };

  /* ---------------- the hand and what it holds ---------------- */
  const hand = new Group();
  hand.visible = false;
  scene.add(hand);
  const beam = new SpotLight("#fff6e2", 0, 0.9, 0.24, 0.55, 1.6);
  scene.add(beam, beam.target);
  let tool: HandTool | null = null;
  let toolModel: Object3D | null = null, gloveMesh: Mesh | null = null;
  const holdTool = (h: HeldId | null, grip: Grip): void => {
    hand.clear();
    toolModel = null;
    gloveMesh = gloveHand(o.human, grip);
    if (h) {
      toolModel = held(h);
      hand.add(toolModel);
      // the fingers take it where it is taken hold of
      const grasp: Partial<Record<HeldId, [number, number, number]>> = { stethoscope: [0, 0, 0.026], torch: [0, -0.10, 0.10], scope: [0, -0.10, 0.10], hammer: [0, -0.12, 0.075], fork: [0, 0, 0.05], pin: [0, -0.015, 0.055], thermometer: [0, -0.06, 0.07], syringe: [0, -0.07, 0.055], cannula: [0, -0.045, 0.018], tube: [0, -0.07, 0.03], electrode: [0, -0.012, 0.006], cup: [0, -0.03, 0.03], inhaler: [0, -0.02, 0.11], mask: [0, -0.04, 0.035], prongs: [0, -0.05, 0.01], oximeter: [0, -0.02, 0.006], cuff: [0, -0.03, 0.035], tape: [0, -0.02, 0.03], "nasal-tube": [0, -0.02, 0.035], airway: [0, -0.03, 0.09], paddle: [0, -0.04, 0.012], dressing: [0, -0.04, 0.008], bag: [0, 0, 0.12] };
      gloveMesh.position.set(...(grasp[h] ?? [0, 0, 0.02]));
    }
    hand.add(gloveMesh);
  };
  const marks = new Map<string, Mesh>();
  const markMat = new MeshBasicMaterial({ color: new Color(0.5, 1.6, 1.5), transparent: true, opacity: 0.55, depthWrite: false, blending: AdditiveBlending });
  const markGeo = new RingGeometry(0.0115, 0.0142, 40);
  owned.push(markMat, markGeo);
  let places: readonly string[] = [], showMarks = true;
  const layMarks = (): void => {
    for (const m of marks.values()) m.removeFromParent();
    marks.clear();
    if (!showMarks || !tool) return;
    for (const id of places) {
      const p = PLACES[id];
      if (!p) continue;
      const l = at(p.at), m = new Mesh(markGeo, markMat);
      m.position.copy(l.at).addScaledVector(l.out, onGown(p.at) ? 0.026 : 0.006);
      m.quaternion.setFromUnitVectors(V(0, 0, 1), l.out);
      m.renderOrder = 3;
      m.scale.setScalar(clamp(scale * 1.1, 0.6, 1.1));
      scene.add(m);
      marks.set(id, m);
    }
  };
  const onGown = (c: readonly [number, number, number]): boolean => {
    const ax = Math.abs(c[0]);
    return c[1] > (exposure === "belly" ? 3.25 : 0.4) && c[1] < 5.36 + 0.1 * ax && ax < 2.42;
  };

  /* ---------------- aim ---------------- */
  interface Hit { at: Vector3; out: Vector3; canon: [number, number, number] }
  const ray = { o: V(), d: V() };
  const aim = (x: number, y: number): void => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    ray.o.copy(camera.position);
    ray.d.set((x / w) * 2 - 1, 1 - (y / h) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
  };
  const cast = (): Hit | null => {
    const s = person.surface(), t = s.triangles, p = world;
    const { o: O, d: D } = ray;
    let best = Infinity, bi = -1, bu = 0, bv = 0;
    for (let i = 0; i < t.length; i += 3) {
      const a = t[i]! * 3, b = t[i + 1]! * 3, c = t[i + 2]! * 3;
      const e1x = p[b]! - p[a]!, e1y = p[b + 1]! - p[a + 1]!, e1z = p[b + 2]! - p[a + 2]!;
      const e2x = p[c]! - p[a]!, e2y = p[c + 1]! - p[a + 1]!, e2z = p[c + 2]! - p[a + 2]!;
      const px = D.y * e2z - D.z * e2y, py = D.z * e2x - D.x * e2z, pz = D.x * e2y - D.y * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (det < 1e-12) continue;
      const tx = O.x - p[a]!, ty = O.y - p[a + 1]!, tz = O.z - p[a + 2]!;
      const u = (tx * px + ty * py + tz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const v = (D.x * qx + D.y * qy + D.z * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const d = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (d > 0.05 && d < best) (best = d), (bi = i), (bu = u), (bv = v);
    }
    if (bi < 0) return null;
    const mixOf = (arr: Float32Array): [number, number, number] => [0, 1, 2].map((k) => arr[t[bi]! * 3 + k]! * (1 - bu - bv) + arr[t[bi + 1]! * 3 + k]! * bu + arr[t[bi + 2]! * 3 + k]! * bv) as [number, number, number];
    return { at: V(...mixOf(p)), out: V(...mixOf(s.normals)).transformDirection(person.root.matrixWorld).normalize(), canon: mixOf(s.canon) };
  };
  let pointer: { x: number; y: number } | null = null;
  let down: { x: number; y: number; hit: Hit | null; place: string | null; travelled: number } | null = null;
  let hit: Hit | null = null, place: string | null = null, touching: string | null = null;
  let progress = 0, taps = 0, sinceTap = 9, pressed = 0, spent = false;
  const handAt = V(), handQ = new Quaternion();
  let moved = 0;

  /* ---------------- answers and requests ---------------- */
  const acts: Act[] = [];
  const S = (p: string | null): "L" | "R" => (p && /-left$/.test(p) ? "L" : "R");
  const face = { pain: 0, open: 0, smile: 0 };
  const respond = (r: BodyResponse, p: string | null): void => {
    const b = base;
    if (r === "wince" || r === "guard") acts.push({ age: 0, length: 1.6, face: (t) => ({ pain: Math.sin(Math.min(1, t * 1.25) * Math.PI) }), pose: (t) => posed(b, { head: { nod: b.head.nod + 7 * Math.sin(t * Math.PI) }, raise: b.raise + (r === "guard" ? 5 : 2) * Math.sin(t * Math.PI) }) });
    if (/^jerk/.test(r)) {
      const k = r === "jerk-brisk" ? 1.7 : r === "jerk-weak" ? 0.35 : r === "jerk-none" ? 0 : 1;
      const leg = /knee|ankle|shin/.test(p ?? "");
      acts.push({
        age: 0,
        length: r === "jerk-brisk" ? 1.5 : 0.8,
        pose: (t) => {
          const beat = r === "jerk-brisk" ? Math.exp(-t * 3) * Math.abs(Math.sin(t * Math.PI * 3)) : Math.sin(Math.min(1, t * 2.4) * Math.PI) * (t < 0.42 ? 1 : 0);
          if (leg) {
            const key = S(p) === "L" ? "legL" : "legR", l = b[key];
            return posed(b, { [key]: { ...l, lower: [l.lower[0], l.lower[1], l.lower[2] + 0.42 * k * beat] } });
          }
          const key = S(p) === "L" ? "armL" : "armR", a = b[key];
          return posed(b, { [key]: { ...a, lower: [a.lower[0], a.lower[1] + 0.05 * beat, a.lower[2] + 0.30 * k * beat] } });
        },
      });
    }
    if (r === "plantar-up" || r === "plantar-down") {
      const key = S(p) === "L" ? "legL" : "legR", l = b[key];
      acts.push({ age: 0, length: 1.6, pose: (t) => posed(b, { [key]: { ...l, foot: [l.foot[0], l.foot[1] + (r === "plantar-up" ? 0.35 : -0.30) * Math.sin(t * Math.PI), l.foot[2]] } }) });
    }
  };
  const perform = (a: Asked, r?: BodyResponse): void => {
    const b = base;
    const gone = /^paralysed/.test(r ?? "") ? 0 : 1;
    const weakL = /-(left|both)$/.test(r ?? "") && /^(weak|paralysed)/.test(r!), weakR = /-(right|both)$/.test(r ?? "") && /^(weak|paralysed)/.test(r!);
    const shakes = shown.states.tremor ?? 0;
    const hold = (t: number): number => ease(clamp(t / 0.22, 0, 1)) * (1 - ease(clamp((t - 0.82) / 0.18, 0, 1)));
    if (r === "cannot") return void acts.push({ age: 0, length: 2, face: (t) => ({ pain: 0.4 * hold(t) }) });
    if (a === "raise-arms" || a === "squeeze") {
      const up = { upper: [0.24, -0.55, 0.82], lower: [0.10, -0.62, 0.80], hand: [0.02, -0.6, 0.8], turn: 118, curl: a === "squeeze" ? 0.8 : 0.06 } as const;
      acts.push({
        age: 0,
        length: 5,
        pose: (t) => {
          const k = hold(t), fall = ease(clamp((t - 0.28) / 0.4, 0, 1));
          const arm = (side: BodyPose["armL"], weak: boolean): BodyPose["armL"] => between(posed(b, { armL: side }), posed(b, { armL: up }), weak ? gone * k * (0.62 - 0.42 * fall) : k).armL;
          const m = { armL: arm(b.armL, weakL), armR: arm(b.armR, weakR) }, j = 0.035 * shakes * k * Math.sin(t * 5 * 2 * Math.PI * 5);
          if (j) for (const x of [m.armL, m.armR]) (x.lower = [x.lower[0], x.lower[1], x.lower[2] + j]), (x.hand = [x.hand[0], x.hand[1], x.hand[2] - 2 * j]);
          return posed(b, m);
        },
      });
    } else if (a === "raise-legs") {
      const up = { upper: [0.05, -0.86, 0.50], lower: [0.03, -0.87, 0.49], foot: [0.12, -0.2, 0.95], out: 8 } as const;
      acts.push({ age: 0, length: 5, pose: (t) => { const k = hold(t); const leg = (side: BodyPose["legL"], w: boolean): BodyPose["legL"] => between(posed(b, { legL: side }), posed(b, { legL: up }), w ? gone * k * 0.22 : k).legL; return posed(b, { legL: t < 0.5 ? leg(b.legL, weakL) : b.legL, legR: t >= 0.5 ? leg(b.legR, weakR) : b.legR }); } });
    } else if (a === "finger-nose") {
      const out = { upper: [0.42, -0.35, 0.84], lower: [0.30, -0.2, 0.93], hand: [0.2, -0.1, 0.97], turn: 60, curl: 0.45 } as const;
      const inn = { upper: [0.52, -0.52, 0.68], lower: [-0.62, 0.62, 0.48], hand: [-0.55, 0.62, 0.40], turn: 70, curl: 0.55 } as const;
      const shake = r === "unsteady" ? 1 : 0;
      acts.push({ age: 0, length: 6, pose: (t) => { const k = hold(t), w = 0.5 - 0.5 * Math.cos(t * Math.PI * 6); const m = between(posed(b, { armR: out }), posed(b, { armR: inn }), w).armR; const j = shake * w * 0.10 * Math.sin(t * 150); return posed(b, { armR: between(posed(b, {}), posed(b, { armR: { ...m, lower: [m.lower[0] + j, m.lower[1] + j * 0.6, m.lower[2]] } }), k).armR }); } });
    } else if (a === "smile" || a === "tongue" || a === "count" || a === "cough" || a === "breathe-in") {
      acts.push({ age: 0, length: a === "count" ? 3.4 : 2.6, face: (t) => (a === "smile" ? { smile: hold(t), droopL: r === "droop-left" ? 0.8 * hold(t) : 0, droopR: r === "droop-right" ? 0.8 * hold(t) : 0 } : a === "count" ? { open: 0.35 * Math.abs(Math.sin(t * 22)) * hold(t) } : { open: 0.75 * hold(t) }), ...(a === "cough" ? { pose: (t: number) => posed(b, { raise: b.raise + 7 * Math.max(0, Math.sin(t * 19)) * hold(t) }) } : {}) });
      if (a === "breathe-in") deep = 1;
    } else if (a === "sit-up" || a === "walk") {
      acts.push({ age: 0, length: 4.5, pose: (t) => posed(b, { raise: b.raise + (Math.max(b.raise, 72) - b.raise) * hold(t), head: { nod: 2 } }) });
    } else if (a === "follow-finger") follow = 4.5;
  };
  let deep = 0, follow = 0;
  let speaking = false, talk = 0;

  /* ---------------- the camera ---------------- */
  const goal = { target: V(0, 0.95, -0.35), yaw: -0.92, pitch: 0.52, dist: 1.9 };
  const eye = { target: goal.target.clone(), yaw: goal.yaw, pitch: goal.pitch, dist: goal.dist + 0.25 };
  const frame = (f: Framing, p?: string): void => {
    const c = p ? at(PLACES[p]!.at).at : null;
    const set = (t: Vector3, yaw: number, pitch: number, dist: number): void => {
      goal.target.copy(t);
      goal.yaw = yaw;
      goal.pitch = pitch;
      goal.dist = dist * (canvas.clientWidth < canvas.clientHeight ? 1.35 : 1);
    };
    if (f === "whole") set(at([0, 4.2, 1.2]).at.add(V(0, 0, 0.22 * scale)), -0.92, 0.50, 0.92 + 0.86 * scale);
    else if (f === "face") set(c ?? at([0, 7.0, 1.3]).at, -0.55, 0.42 + raise * 0.002, 0.42 + 0.46 * scale);
    else if (f === "chest") set((c ?? at([0, 4.5, 1.2]).at), -0.72, 0.62, 0.62 + 0.52 * scale);
    else if (f === "belly") set((c ?? at([0, 2.0, 1.45]).at), -0.82, 0.72, 0.58 + 0.52 * scale);
    else if (f === "arm-right") set(c ?? at(PLACES["forearm-right"]!.at).at, -0.85, 0.80, 0.42 + 0.42 * scale);
    else if (f === "arm-left") set(c ?? at(PLACES["forearm-left"]!.at).at, 0.70, 0.80, 0.42 + 0.42 * scale);
    else if (f === "legs") set(c ?? at([0, -3.6, 0.7]).at, -1.12, 0.86, 0.85 + 0.62 * scale);
    else set(c ?? at([0, -7.6, 1]).at, -0.98, 0.80, 0.62 + 0.55 * scale);
  };

  /* ---------------- drawing ---------------- */
  let time = 0, breath = 0, blinkIn = 2.5, blink = 0, glance = 0;
  const gazeAt = V();
  let density = software ? Math.max(LEAST_DENSITY, 0.5) : Math.min(quality === "high" ? 1.75 : 1.1, typeof devicePixelRatio === "number" ? devicePixelRatio : 1);
  const pacer = new Pacer({ density, plain: quality === "low" });
  let plain = quality === "low";
  if (software) {
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    room.lights.key.shadow.mapSize.set(1024, 1024);
  }
  let w = 0, h = 0;
  const resize = (): void => {
    const cw = canvas.clientWidth || canvas.width, ch = canvas.clientHeight || canvas.height;
    w = Math.max(2, Math.round(cw * density));
    h = Math.max(2, Math.round(ch * density));
    renderer.setSize(w, h, false);
    camera.aspect = cw / ch;
    camera.updateProjectionMatrix();
    chain.resize(w, h);
  };
  let coverDirty = true, poseDirty = true, lastBed = -99;

  const step = (dt: number): void => {
    time += dt;
    settleSkin(dt);
    person.body.uTime.value = time;
    const still = o.reducedMotion();
    /* the bed's back */
    if (Math.abs(raise - raiseTo) > 0.05) {
      raise = still ? raiseTo : raise + clamp(raiseTo - raise, -26 * dt, 26 * dt);
      base = resting();
      poseDirty = coverDirty = true;
    }
    /* what they are doing */
    let p = base;
    const f: Partial<Face> = {};
    for (const a of acts) {
      a.age += dt;
      const t = clamp(a.age / a.length, 0, 1);
      if (a.pose) p = a.pose(t);
      if (a.face) Object.assign(f, a.face(t));
    }
    const busy = acts.length > 0;
    for (let i = acts.length - 1; i >= 0; i--) if (acts[i]!.age >= acts[i]!.length) acts.splice(i, 1);
    if (passive) p = passive(base);
    const fit = shown.states.convulsing ?? 0, restless = shown.states.restless ?? 0;
    if ((fit || restless) && !still && !busy && !passive) p = stirred(base, fit, restless, time);
    if (p !== current || poseDirty) {
      current = p;
      person.pose(p);
      if (poseDirty) layBed();
      else toWorld();
      person.root.updateMatrixWorld(true);
      if (poseDirty) {
        dressPatient();
        person.lift(exposure === "belly" ? 3.25 : null);
        layMarks();
      }
      poseDirty = false;
    } else if (busy) toWorld();
    /* the bedclothes */
    const want = { up: exposure === "covered" ? 1 : 0, down: exposure === "belly" ? 1 : 0, legs: exposure === "legs" ? 1 : 0 };
    let changed = coverDirty;
    for (const k of ["up", "down", "legs"] as const) {
      const n = still ? want[k] : Math.abs(want[k] - mix[k]) < 0.004 ? want[k] : toward(mix[k], want[k], 6, dt);
      if (n !== mix[k]) changed = true;
      mix[k] = n;
    }
    if (changed && time - lastBed > 0.02) {
      bed.draw(mix.up, mix.down, mix.legs);
      lastBed = time;
      coverDirty = false;
    }
    person.tuck(mix.up > 0.97 ? 2.7 : -99);
    /* breath, pulse, eyes, mouth */
    const s = shown.states;
    const rate = shown.breaths ?? 15;
    breath = (breath + (dt * rate) / 60) % 1;
    const inn = breath < 0.4 ? ease(breath / 0.4) : 1 - ease((breath - 0.4) / 0.6);
    deep = Math.max(0, deep - dt * 0.35);
    person.body.uBreath.value = still ? 0.3 : inn * (1 + 1.4 * Math.sin(Math.min(1, deep) * Math.PI));
    person.body.uBeat.value = Math.pow(Math.max(0, Math.sin(time * 7.5)), 6);
    const shut = Math.max(s.unconscious ?? 0, s["eyes-closed"] ?? 0) > 0.5 ? 1 : (s.drowsy ?? 0) * 0.62;
    blinkIn -= dt;
    if (blinkIn < 0) {
      blink = 1;
      blinkIn = 2.2 + 3.4 * Math.abs(Math.sin(time * 12.9));
    }
    blink = Math.max(0, blink - dt * 7);
    const lid = Math.max(shut, Math.sin(Math.min(1, blink) * Math.PI));
    const glare = beam.intensity > 0 && place && /eye|face/.test(place) ? 0.12 : 0;
    face.pain = toward(face.pain, Math.max(f.pain ?? 0, (s["in-pain"] ?? 0) * (0.45 + 0.25 * Math.sin(time * 0.7))), 9, dt);
    talk = toward(talk, speaking ? 1 : 0, 10, dt);
    const words = talk * (0.22 + 0.26 * Math.sin(time * 13.1) * Math.sin(time * 5.3) + 0.12 * Math.sin(time * 21));
    face.open = Math.max(0, f.open ?? 0, words, (s.breathless ?? 0) * 0.22 * (0.5 + 0.5 * inn));
    person.face({ blinkL: clamp(Math.max(lid, (s["ptosis-left"] ?? 0) * 0.75) + 0.08 + glare, 0, 1), blinkR: clamp(Math.max(lid, (s["ptosis-right"] ?? 0) * 0.75) + 0.08 + glare, 0, 1), pain: face.pain, open: face.open, smile: f.smile ?? 0, droopL: Math.max(s["droop-left"] ?? 0, f.droopL ?? 0), droopR: Math.max(s["droop-right"] ?? 0, f.droopR ?? 0) });
    if (time > glance) {
      glance = time + 1.6 + 2.4 * Math.abs(Math.sin(time * 3.3));
      gazeAt.set(0.02 * Math.sin(time * 9), 0.02 * Math.cos(time * 7), 0);
    }
    follow = Math.max(0, follow - dt);
    const aside = (s["gaze-left"] ? 1 : 0) - (s["gaze-right"] ? 1 : 0);
    const eyesTo = person.root.worldToLocal(aside ? at([0, 7.2, 1.4]).at.add(V(aside * 1.4, 0.7, 0)) : follow > 0 ? at([0, 7.2, 1.4]).at.add(V(0.45 * Math.sin(follow * 2.8), 0.5, 0.25)) : camera.position.clone()).add(gazeAt);
    const size = (left: boolean): number => {
      const b = s["pupils-large"] ? 6.2 : s["pupils-small"] ? 1.7 : 3.6;
      const mine = left ? (s["pupil-left-large"] ? 6.4 : b) : s["pupil-right-large"] ? 6.4 : b;
      return mine - lit * (left ? reacts.left : reacts.right) * Math.max(0, mine - 2.1);
    };
    lit = toward(lit, beam.intensity > 0.2 && !!hit && Math.hypot(Math.abs(hit.canon[0]) - 0.31, hit.canon[1] - 7.28) < 0.5 && hit.canon[2] > 0.9 ? 1 : 0, 5, dt);
    person.gaze(shut > 0.9 ? null : eyesTo, { left: size(true), right: size(false) });

    /* the camera comes round */
    const r = still ? 60 : 4.5;
    eye.target.lerp(goal.target, 1 - Math.exp(-r * dt));
    eye.yaw = toward(eye.yaw, goal.yaw, r, dt);
    eye.pitch = toward(eye.pitch, goal.pitch, r, dt);
    eye.dist = toward(eye.dist, goal.dist, r, dt);
    camera.position.set(Math.sin(eye.yaw) * Math.cos(eye.pitch), Math.sin(eye.pitch), Math.cos(eye.yaw) * Math.cos(eye.pitch)).multiplyScalar(eye.dist).add(eye.target);
    if (!still) camera.position.y += 0.0016 * Math.sin(time * 1.1);
    camera.lookAt(eye.target);
    camera.updateMatrixWorld();

    work(dt);
    if (o.monitor && room.screen) {
      if (time - screenAt > 0.066) {
        screenAt = time;
        o.monitor.draw(time);
        ((room.screen.material as MeshBasicMaterial).map as CanvasTexture).needsUpdate = true;
      }
    }
    if (bagShown) bagShown.rotation.z = 0.01 * Math.sin(time * 0.9);
    markMat.opacity = 0.42 + 0.22 * Math.sin(time * 3.4);
  };
  let lit = 0, screenAt = -1;
  const reacts = { left: 1, right: 1 };
  let passive: ((b: BodyPose) => BodyPose) | null = null;

  const work = (dt: number): void => {
    sinceTap += dt;
    if (!tool || !pointer) {
      hand.visible = false;
      beam.intensity = 0;
      if (touching) o.onTouch?.((touching = null), tool ?? NOTHING);
      return;
    }
    aim(pointer.x, pointer.y);
    // a limb being moved stays in the hand
    hit = tool.gesture === "drag" && down?.hit ? { ...down.hit, ...(() => { const l = at(down!.hit!.canon); return { at: l.at, out: l.out }; })() } : cast();
    place = hit ? placeAt(hit.canon, places, 1.25) : null;
    if ((canvas.dataset?.over ?? "") !== (place ?? "")) canvas.dataset.over = place ?? "";
    const torch = tool.held === "torch" || tool.held === "scope" || tool.id === "look";
    /* where the hand is */
    const goalAt = V(), n = V(), y = V();
    if (hit) {
      goalAt.copy(hit.at).addScaledVector(hit.out, onGown(hit.canon) ? 0.018 : 0.0015);
      n.copy(hit.out).lerp(ray.d.clone().negate(), torch ? 0.75 : 0.22).normalize();
    } else {
      goalAt.copy(ray.o).addScaledVector(ray.d, eye.dist * 0.93);
      n.copy(ray.d).negate();
    }
    // the forearm comes from the learner's side: low and to the right of the picture
    y.set(-0.42, 1, 0.06).transformDirection(camera.matrixWorld);
    y.addScaledVector(n, -y.dot(n)).normalize();
    const lifted = torch ? 0.13 : down ? 0 : tool.gesture === "tap" || tool.gesture === "tap-twice" ? 0.03 : 0.012;
    const swing = sinceTap < 0.22 && (tool.gesture === "tap" || tool.gesture === "tap-twice") ? 0.045 * Math.sin((sinceTap / 0.22) * Math.PI) : 0;
    goalAt.addScaledVector(n, lifted + swing - (hit ? pressed * tool.depth : 0));
    const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(V().crossVectors(y, n), y, n));
    const follows = 1 - Math.exp(-(hand.visible ? 26 : 9999) * dt);
    handAt.lerp(goalAt, follows);
    handQ.slerp(q, follows);
    hand.position.copy(handAt);
    hand.quaternion.copy(handQ);
    hand.visible = tool.id !== "look" || !hit;
    if (tool.id === "look") hand.visible = false;
    beam.intensity = torch && hit ? (tool.id === "look" ? 0.30 : 0.34) : 0;
    if (torch && hit) {
      beam.position.copy(hit.at).addScaledVector(n, tool.id === "look" ? 0.45 : 0.14);
      beam.angle = tool.id === "look" ? 0.30 : 0.24;
      beam.distance = tool.id === "look" ? 1.4 : 0.7;
      beam.target.position.copy(hit.at);
      beam.target.updateMatrixWorld();
    }
    /* pressing in */
    const pressing = !!down && !!hit && tool.gesture !== "drag";
    pressed = toward(pressed, pressing ? 1 : 0, 13, dt);
    const press = person.body.uPress.value[0]!;
    if (hit) press.set(hit.canon[0], hit.canon[1], hit.canon[2], pressed * tool.depth);
    else press.w = 0;
    /* what is reached */
    const now = pressing || (tool.gesture === "hold" && torch) ? place : null;
    if (now !== touching) {
      touching = now;
      spent = false;
      progress = 0;
      o.onTouch?.(now, tool);
    }
    if (tool.gesture === "hold") {
      if (now && !spent) {
        progress = Math.min(1, progress + dt / tool.seconds);
        if (progress >= 1) {
          spent = true;
          o.onPlace(now, tool);
        }
      } else if (!now) progress = 0;
    }
    // what the hand is doing now, kept here because landing a step can change the tool and let the finger go
    const dragged = tool.gesture === "drag" && down?.place ? { place: down.place, moves: tool.moves !== false } : null;
    if (dragged) {
      if (!spent && down) {
        moved = clamp(Math.hypot(pointer.x - down.x, pointer.y - down.y) / 90, 0, 1);
        progress = Math.max(progress, moved);
        if (progress >= 1) {
          spent = true;
          o.onPlace(dragged.place, tool);
        }
      }
      if (dragged.moves && down) passive = limb(dragged.place, moved);
    } else if (passive) {
      // the limb comes back to where it lay, even once the hand holds something else
      moved = toward(moved, 0, stiff === "limp" ? 14 : 6, dt);
      passive = moved < 0.02 ? null : limb(lastLimb, moved);
      if (!passive) current = posed(base, {});
    }
    o.onProgress?.({ place: now ?? place, progress: spent ? 1 : progress, x: pointer.x, y: pointer.y });
  };
  /** A fit's jerks, or someone who can't lie still. */
  const stirred = (b: BodyPose, fit: number, restless: number, t: number): BodyPose => {
    const beat = fit * Math.pow(Math.abs(Math.sin(t * 8.2)), 3), slow = restless * Math.sin(t * 1.3), other = restless * Math.sin(t * 0.9 + 2);
    const arm = (a: BodyPose["armL"], k: number, s1: number): BodyPose["armL"] => ({ ...a, upper: [a.upper[0], a.upper[1], a.upper[2] + 0.05 * beat + 0.03 * s1], lower: [a.lower[0], a.lower[1] + 0.05 * k * beat, a.lower[2] + 0.24 * beat + 0.10 * Math.max(0, s1)], curl: Math.min(1, (a.curl ?? 0.2) + 0.5 * fit) });
    const leg = (a: BodyPose["legL"], s1: number): BodyPose["legL"] => ({ ...a, lower: [a.lower[0] + 0.04 * s1, a.lower[1], a.lower[2] + 0.05 * beat] });
    return posed(b, { armL: arm(b.armL, 1, slow), armR: arm(b.armR, -1, other), legL: leg(b.legL, other), legR: leg(b.legR, slow), head: { nod: b.head.nod - 5 * beat, turn: b.head.turn + 12 * slow } });
  };
  let stiff: BodyResponse | null = null, lastLimb = "";
  /** A limb or the neck moved by the learner's hand, as far as it goes. */
  const limb = (p: string, k: number): ((b: BodyPose) => BodyPose) => {
    lastLimb = p;
    const t = ease(k);
    return (b) => {
      if (/neck|scalp|face/.test(p)) return stiff === "stiff" ? posed(b, { raise: b.raise + 14 * t, head: { nod: b.head.nod + 3 * t } }) : posed(b, { head: { nod: b.head.nod + 34 * t } });
      const side = S(p), leg = /hip|thigh|knee|shin|calf|ankle|foot|toe/.test(p);
      const reach = stiff === "stiff" ? 0.45 : 1;
      if (leg) {
        const key = side === "L" ? "legL" : "legR", l = b[key];
        return posed(b, { [key]: { ...l, upper: [l.upper[0], l.upper[1] * (1 - 0.3 * t * reach), l.upper[2] + 0.75 * t * reach], lower: [l.lower[0], l.lower[1], l.lower[2] - 0.55 * t * reach] } });
      }
      const key = side === "L" ? "armL" : "armR", a = b[key];
      return posed(b, { [key]: { ...a, lower: [a.lower[0], a.lower[1] * (1 - 0.85 * t * reach), a.lower[2] + 1.05 * t * reach], hand: [a.hand[0], a.hand[1] * (1 - 0.85 * t * reach), a.hand[2] + 1.05 * t * reach] } });
    };
  };

  const render = (): void => {
    const near = hit && tool ? eye.dist * 0.55 + camera.position.distanceTo(hit.at) * 0.45 : camera.position.distanceTo(eye.target);
    chain.render(scene, camera, { exposure: 0.74, time, focus: near, aperture: plain ? 0 : 0.5 });
  };

  /* ---------------- the pointer ---------------- */
  let orbiting: { x: number; y: number } | null = null;
  const point = (kind: "move" | "down" | "up", x: number, y: number): void => {
    pointer = { x, y };
    if (kind === "down") {
      aim(x, y);
      const h1 = cast();
      down = { x, y, hit: h1, place: h1 ? placeAt(h1.canon, places, 1.25) : null, travelled: 0 };
      // a fresh press starts afresh, even at the place the last one finished at
      if (tool?.gesture === "hold" || tool?.gesture === "drag") {
        progress = 0;
        spent = false;
      }
      if (tool && h1 && (tool.gesture === "tap" || tool.gesture === "tap-twice")) {
        sinceTap = 0;
        const p = down.place;
        if (p) {
          if (p !== touching) taps = 0;
          touching = p;
          taps++;
          o.onTouch?.(p, tool);
          if (taps >= (tool.gesture === "tap" ? 1 : 2)) {
            taps = 0;
            o.onPlace(p, tool);
          }
        }
      }
    } else if (kind === "up") {
      down = null;
      progress = 0;
      spent = false;
    }
  };
  const rect = (): DOMRect => canvas.getBoundingClientRect();
  const local = (e: PointerEvent): [number, number] => {
    const b = rect();
    return [e.clientX - b.left, e.clientY - b.top];
  };
  const fingers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  const onDown = (e: PointerEvent): void => {
    const [x, y] = local(e);
    fingers.set(e.pointerId, { x, y });
    canvas.setPointerCapture?.(e.pointerId);
    if (fingers.size === 2) {
      down = null;
      const [a, b] = [...fingers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
      orbiting = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      return;
    }
    aim(x, y);
    if (e.button === 2 || !tool || !cast()) orbiting = { x, y };
    else point("down", x, y);
  };
  const onMove = (e: PointerEvent): void => {
    const [x, y] = local(e);
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x, y });
    if (fingers.size === 2 && orbiting) {
      const [a, b] = [...fingers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      api.zoom((d - pinch) / 260);
      api.orbit(cx - orbiting.x, cy - orbiting.y);
      pinch = d;
      orbiting = { x: cx, y: cy };
    } else if (orbiting) {
      api.orbit(x - orbiting.x, y - orbiting.y);
      orbiting = { x, y };
      pointer = { x, y };
    } else point("move", x, y);
  };
  const onUp = (e: PointerEvent): void => {
    fingers.delete(e.pointerId);
    if (fingers.size) return;
    const [x, y] = local(e);
    if (!orbiting) point("up", x, y);
    orbiting = null;
    if (e.pointerType === "touch") pointer = null;
  };
  const onLeave = (): void => {
    if (!down && !fingers.size) pointer = null;
  };
  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    api.zoom(-e.deltaY / 900);
  };
  const noMenu = (e: Event): void => e.preventDefault();
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", noMenu);

  let running = true, last = 0, raf = 0;
  const loop = (now: number): void => {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (!cw || !ch) return;
    if (Math.abs(cw * density - w) > 1 || Math.abs(ch * density - h) > 1) resize();
    const dt = last ? (now - last) / 1000 : 0.016;
    last = now;
    // (every movement here is good for long steps: a slow machine shows fewer pictures, not a slower patient)
    step(Math.min(0.5, dt));
    render();
    const next = pacer.frame(dt);
    if (next) {
      density = next.density;
      if (next.plain && !plain) {
        plain = true;
        quality = "low";
        chain.setQuality("low");
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = true;
        room.lights.key.shadow.mapSize.set(1024, 1024);
        const hairs = person.root.getObjectByName("hair") as Mesh | undefined;
        hairs?.geometry.setDrawRange(0, Math.floor((hairs.geometry.index!.count * 0.5) / 6) * 6);
      }
      resize();
    }
  };

  const api: BedsideView = {
    setTool(t) {
      if (tool?.id === t?.id && tool?.held === t?.held) return void (tool = t);
      tool = t;
      progress = 0;
      taps = 0;
      down = null;
      if (touching) o.onTouch?.((touching = null), t ?? NOTHING);
      if (t) holdTool(t.held, t.grip);
      layMarks();
    },
    setPlaces(p, m) {
      places = p;
      showMarks = m;
      layMarks();
    },
    show(p) {
      const before = shown;
      shown = p;
      raiseTo = p.raise;
      look();
      if (JSON.stringify(before.worn) !== JSON.stringify(p.worn) || before.drip !== p.drip) dressPatient();
      if ((before.states.unconscious ?? 0) !== (p.states.unconscious ?? 0)) {
        base = resting();
        poseDirty = true;
      }
    },
    expose(e) {
      if (e === exposure) return;
      exposure = e;
      person.lift(e === "belly" ? 3.25 : null);
      layMarks();
    },
    place(s) {
      if (s === setting) return;
      setting = s;
      room.dispose();
      bed.dispose();
      room = createRoom(person.body, s, seed % 17);
      bed = createBed(person.body, scale, seed % 13, s === "garden");
      scene.add(room.root, bed.root);
      bagShown?.removeFromParent();
      bagShown = null;
      reflect();
      lightScreen();
      poseDirty = coverDirty = true;
    },
    frame,
    respond(r, p) {
      stiff = r === "stiff" || r === "limp" ? r : null;
      if (r === "pupils-fixed") reacts.left = reacts.right = 0;
      else if (r === "pupils-react") reacts.left = reacts.right = 1;
      respond(r, p);
    },
    perform,
    speak(on) {
      speaking = on;
    },
    zoom(k) {
      goal.dist = clamp(goal.dist * (1 - k), 0.38, 2.7);
    },
    orbit(dx, dy) {
      goal.yaw = clamp(goal.yaw - dx * 0.005, -2.0, 1.35);
      // (with the legs out, always from above)
      goal.pitch = clamp(goal.pitch + dy * 0.004, exposure === "legs" ? 0.7 : 0.12, 1.25);
    },
    resize,
    step(dt) {
      if (!w) resize();
      step(dt);
      render();
    },
    tick(dt) {
      if (!w) resize();
      step(dt);
    },
    where(id) {
      const p = PLACES[id];
      if (!p) return null;
      const v = at(p.at).at.project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return null;
      return { x: ((v.x + 1) / 2) * canvas.clientWidth, y: ((1 - v.y) / 2) * canvas.clientHeight };
    },
    settled: () => eye.target.distanceTo(goal.target) < 0.006 && Math.abs(eye.yaw - goal.yaw) < 0.012 && Math.abs(eye.pitch - goal.pitch) < 0.012 && Math.abs(eye.dist - goal.dist) < 0.012 && Math.abs(raise - raiseTo) <= 0.05,
    point,
    dispose() {
      running = false;
      if (!o.manual) cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", noMenu);
      for (const l of lines) l.geometry.dispose();
      room.dispose();
      bed.dispose();
      env?.dispose();
      for (const x of owned) x.dispose();
      renderer.dispose();
      renderer.forceContextLoss?.();
    },
  };
  look();
  person.pose(base);
  layBed();
  dressPatient();
  poseDirty = false;
  frame("whole");
  if (!o.manual) raf = requestAnimationFrame(loop);
  return api;
}

const NOTHING: HandTool = { id: "none", held: null, grip: "flat", gesture: "hold", seconds: 1, depth: 0 };
