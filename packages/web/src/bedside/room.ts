/**
 * The bay round the bed: walls, a window with daylight, a curtain on its rail, the service panel behind the head,
 * a monitor on its arm, a drip stand, a locker. Drawn to be seen a little out of focus behind the patient, and
 * drawn in code: no image, no outside asset.
 */
import {
  CircleGeometry,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Group,
  HemisphereLight,
  LinearFilter,
  Mesh,
  Euler,
  InstancedMesh,
  Matrix4,
  Quaternion,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  SphereGeometry,
  SpotLight,
  TubeGeometry,
  UnsignedByteType,
  Vector3,
  type Material,
  type Texture,
  Float32BufferAttribute,
  MirroredRepeatWrapping,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { fbm3 } from "../laparoscopy/noise.js";
import { BED } from "./bed.js";
import { clothMaterial } from "./cloth.js";
import type { BodyUniforms } from "./skin.js";

/** Where the case is seen. */
export type Setting = "ward" | "emergency" | "icu" | "clinic" | "garden" | "theatre";

export interface Room {
  root: Group;
  /** The monitor's screen: 0–1 across and up, for whoever draws on it. */
  screen: Mesh;
  /** Where a bag of fluid hangs, and where a pump sits. */
  hook: Vector3;
  /** Lights that follow the learner's eye (the near fill). */
  lights: { key: SpotLight; fill: SpotLight; lamp: SpotLight };
  /** What the shiny things in the room reflect. */
  surroundings: Scene;
  dispose(): void;
}

const LOOK: Record<Setting, { wall: string; lower: string; curtain: string; day: number; warm: string }> = {
  ward: { wall: "#dcdfd8", lower: "#b3c6c0", curtain: "#7fa7ae", day: 1, warm: "#ffe6c8" },
  emergency: { wall: "#d3d8d9", lower: "#a9bdc9", curtain: "#6f94b0", day: 0.75, warm: "#fff0dd" },
  icu: { wall: "#c4ced4", lower: "#9db2bf", curtain: "#88a0b8", day: 0.55, warm: "#fff1e0" },
  clinic: { wall: "#dcd9cf", lower: "#c8c1ae", curtain: "#a9bba0", day: 1.1, warm: "#ffe6c8" },
  garden: { wall: "#dfe6dc", lower: "#9db58e", curtain: "#c8d3b4", day: 1.5, warm: "#fff0cf" },
  theatre: { wall: "#c7d6d4", lower: "#a3c0bc", curtain: "#5f9a94", day: 0.35, warm: "#ffffff" },
};

export function createRoom(u: BodyUniforms, setting: Setting, seed: number): Room {
  const look = LOOK[setting];
  const root = new Group();
  const owned: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => (owned.push(x), x);
  const add = (g: BufferGeometry, m: Material, at: [number, number, number], rot: [number, number, number] = [0, 0, 0], shadow = false): Mesh => {
    const mesh = new Mesh(keep(g), m);
    mesh.position.set(...at);
    mesh.rotation.set(...rot);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  const paint = (c: string, rough = 0.85): MeshStandardMaterial => keep(new MeshStandardMaterial({ color: c, roughness: rough }));
  const plastic = (c: string, rough = 0.42): MeshPhysicalMaterial => keep(new MeshPhysicalMaterial({ color: c, roughness: rough, clearcoat: 0.35, clearcoatRoughness: 0.3 }));
  const steel = keep(new MeshStandardMaterial({ color: "#c2c7cb", roughness: 0.24, metalness: 0.92 }));
  const wall = paint(look.wall), lower = paint(look.lower, 0.6), white = plastic("#eceeee");
  const headZ = -1.62, farX = 2.35;

  const indoors = (): void => {
  /* walls and floor */
  add(new PlaneGeometry(7, 2.0), wall, [0, 2.0, headZ]);
  add(new PlaneGeometry(7, 1.0), lower, [0, 0.5, headZ + 0.002]);
  add(new BoxGeometry(7, 0.06, 0.03), plastic("#b9c3c4"), [0, 1.02, headZ + 0.015]);
  add(new PlaneGeometry(6, 3), wall, [farX, 1.5, 1.2], [0, -Math.PI / 2, 0]);
  add(new PlaneGeometry(6, 1), lower, [farX - 0.002, 0.5, 1.2], [0, -Math.PI / 2, 0]);
  add(new PlaneGeometry(7, 7), keep(new MeshPhysicalMaterial({ color: "#8d9694", roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.35 })), [0, 0, 1.6], [-Math.PI / 2, 0, 0]);
  add(new PlaneGeometry(7, 7), paint("#e6e8e6"), [0, 3.0, 1.6], [Math.PI / 2, 0, 0]);
  add(new PlaneGeometry(7, 3), wall, [0, 1.5, 4.6], [0, Math.PI, 0]);

  /* an operating theatre has no window; everywhere else, the far wall has one: sky, trees, frame and blind */
  if (setting === "theatre") {
    // the operating light overhead, on its arm
    add(new CylinderGeometry(0.03, 0.03, 0.9, 16), steel, [0.1, 2.55, -0.2]);
    add(new CylinderGeometry(0.035, 0.035, 1.1, 16), steel, [0.1, 2.5, 0.35], [Math.PI / 2, 0, 0]);
    const head = (at: [number, number, number], r: number): void => {
      add(new CylinderGeometry(r, r * 0.92, 0.07, 32), white, at);
      const glass = add(new CircleGeometry(r * 0.92, 32), keep(new MeshBasicMaterial({ color: new Color("#fff6e8").multiplyScalar(6) })), [at[0], at[1] - 0.037, at[2]], [Math.PI / 2, 0, 0]);
      glass.receiveShadow = false;
    };
    head([0.1, 2.08, -0.2], 0.33);
    head([0.1, 2.14, 0.62], 0.26);
  } else {
  /* the window on the far wall: sky, a line of trees, frame and blind */
    const view = keep(skyTexture(setting, seed));
    const pane = add(new PlaneGeometry(1.7, 1.25), keep(new MeshBasicMaterial({ map: view, color: new Color(1, 1, 1).multiplyScalar(5.5 * look.day) })), [farX - 0.03, 1.72, -0.35], [0, -Math.PI / 2, 0]);
    pane.receiveShadow = false;
    for (const z of [-1.2, -0.35, 0.5]) add(new BoxGeometry(0.06, 1.32, 0.05), white, [farX - 0.05, 1.72, z]);
    for (const y of [1.08, 2.36]) add(new BoxGeometry(0.08, 0.05, 1.76), white, [farX - 0.05, y, -0.35]);
    const slats = keep(new MeshStandardMaterial({ color: "#eef0ec", roughness: 0.7, side: DoubleSide }));
    for (let i = 0; i < 9; i++) add(new BoxGeometry(0.05, 0.003, 1.66), slats, [farX - 0.1, 2.32 - i * 0.045, -0.35], [0, 0, 0.5]);

  }
  /* the curtain, gathered on its rail beyond the foot of the bed and part of the far side */
  const cloth = keep(clothMaterial(u, { colour: look.curtain, weave: 0.5, folds: 0.4, sheen: 0.3 }));
  add(curtain([[1.55, 1.7], [1.5, 1.2], [1.42, 0.75]], 2.35, 26, seed), cloth, [0, 0, 0], [0, 0, 0], true);
  add(curtain([[-1.9, 2.4], [-0.8, 2.5], [0.4, 2.46], [1.5, 2.2]], 2.35, 60, seed + 3), cloth, [0, 0, 0], [0, 0, 0], true);
  add(new TubeGeometry(new CatmullRomCurve3([new Vector3(1.4, 2.4, -1.6), new Vector3(1.55, 2.4, 1.2), new Vector3(1.4, 2.4, 2.4), new Vector3(-2.2, 2.4, 2.45)], false, "catmullrom", 0.2), 60, 0.011, 8), steel, [0, 0, 0]);

  /* the service panel behind the head: gases, sockets, a reading light */
  add(new RoundedBoxGeometry(2.3, 0.26, 0.07, 4, 0.02), white, [0.1, 1.5, headZ + 0.05]);
  add(new BoxGeometry(2.3, 0.02, 0.075), plastic("#9fb2bb"), [0.1, 1.39, headZ + 0.05]);
  ["#e9ecec", "#2f6fb0", "#d2b43a", "#e9ecec"].forEach((c, i) => {
    add(new CylinderGeometry(0.032, 0.032, 0.03, 24), plastic(c), [-0.55 + i * 0.17, 1.51, headZ + 0.095], [Math.PI / 2, 0, 0]);
    add(new CylinderGeometry(0.016, 0.016, 0.034, 20), steel, [-0.55 + i * 0.17, 1.51, headZ + 0.098], [Math.PI / 2, 0, 0]);
  });
  for (let i = 0; i < 4; i++) {
    add(new RoundedBoxGeometry(0.075, 0.075, 0.012, 3, 0.006), plastic(i < 2 ? "#f3f3f0" : "#b3392f"), [0.45 + i * 0.1, 1.51, headZ + 0.09]);
    for (const dx of [-0.012, 0.012]) add(new CylinderGeometry(0.004, 0.004, 0.004, 10), paint("#22282b"), [0.45 + i * 0.1 + dx, 1.51, headZ + 0.097], [Math.PI / 2, 0, 0]);
  }
  add(new RoundedBoxGeometry(0.9, 0.05, 0.10, 3, 0.02), white, [0, 1.92, headZ + 0.06]);
  add(new PlaneGeometry(0.84, 0.05), keep(new MeshBasicMaterial({ color: new Color(look.warm).multiplyScalar(4) })), [0, 1.893, headZ + 0.07], [Math.PI / 2, 0, 0]);
  };
  /** A lawn, a hedge and trees out of focus, a stone path. */
  const outdoors = (): void => {
    const view = keep(skyTexture("garden", seed));
    const far = add(new CylinderGeometry(4.6, 4.6, 4.2, 48, 1, true, 0, Math.PI * 2), keep(new MeshBasicMaterial({ map: view, side: BackSide, color: new Color(1, 1, 1).multiplyScalar(1.5) })), [0, 1.9, 0]);
    far.receiveShadow = false;
    view.repeat.set(3, 1);
    view.wrapS = MirroredRepeatWrapping;
    /* the lawn: uneven ground, and the grass itself standing on it */
    const rise = (x: number, z: number): number => 0.022 * fbm3(x * 2.2 + seed, -z * 2.2, 1, 3);
    const shade = (x: number, z: number): number => 0.86 + 0.34 * fbm3(x * 1.1 + seed, z * 1.1, 4, 3);
    const ground = keep(new PlaneGeometry(11, 11, 110, 110)), p = ground.getAttribute("position"), tint: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), l = shade(x, -y) * (0.75 + 0.5 * fbm3(x * 17, y * 17, seed, 2));
      p.setZ(i, rise(x, -y));
      tint.push(0.19 * l, 0.29 * l, 0.065 * l);
    }
    ground.setAttribute("color", new Float32BufferAttribute(tint, 3));
    ground.computeVertexNormals();
    add(ground, keep(new MeshStandardMaterial({ vertexColors: true, roughness: 1 })), [0, 0, 0], [-Math.PI / 2, 0, 0]);
    let turn = seed * 7919 + 13;
    const dice = (): number => {
      turn = (turn + 0x6d2b79f5) | 0;
      let t = Math.imul(turn ^ (turn >>> 15), 1 | turn);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const stones: [number, number, number][] = [];
    for (let i = 0; i < 9; i++) stones.push([1.55 + 0.16 * Math.sin(i * 2.1), -2.6 + i * 0.62, 0.235 + 0.03 * Math.sin(i * 3.7)]);
    const m = new Matrix4(), q = new Quaternion(), e = new Euler(), c = new Color();
    /* a tuft is a few bent blades; thousands of them are one draw */
    const blades: number[] = [], bladeTint: number[] = [], bladeAt: number[] = [];
    for (let b = 0; b < 7; b++) {
      const a = b * 2.4, lean = 0.012 + 0.014 * ((b * 0.37) % 1), tall = 0.042 + 0.034 * ((b * 0.61) % 1), w = 0.0036;
      const ox = 0.017 * Math.cos(a * 1.7), oz = 0.017 * Math.sin(a * 1.7), dx = Math.cos(a), dz = Math.sin(a);
      const ring = [0, 0.5, 1].map((t) => [ox + dx * lean * t * t, tall * t * (1 - 0.12 * t), oz + dz * lean * t * t, w * (1 - t * 0.92)] as const);
      for (let k = 0; k < 2; k++) {
        const [lo, hi] = [ring[k]!, ring[k + 1]!];
        const at = (r: readonly [number, number, number, number], s: number): number[] => [r[0] - dz * r[3] * s, r[1], r[2] + dx * r[3] * s];
        for (const [r, s] of (k ? [[lo, -1], [lo, 1], [hi, 0]] : [[lo, -1], [lo, 1], [hi, 1], [lo, -1], [hi, 1], [hi, -1]]) as [typeof lo, number][]) {
          blades.push(...at(r, s));
          bladeAt.push(dx * 0.3, 0.95, dz * 0.3);
          const l = 0.32 + 0.9 * (r[1] / 0.07);
          bladeTint.push(l, l, l * 0.85);
        }
      }
    }
    const tuft = keep(new BufferGeometry());
    tuft.setAttribute("position", new Float32BufferAttribute(blades, 3));
    tuft.setAttribute("normal", new Float32BufferAttribute(bladeAt, 3));
    tuft.setAttribute("color", new Float32BufferAttribute(bladeTint, 3));
    const N = 15000, lawn = new InstancedMesh(tuft, keep(new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: DoubleSide })), N);
    let n = 0;
    for (let tries = 0; n < N && tries < N * 3; tries++) {
      // close to the bed it is thick, and thins out where the eye no longer finds the blades
      const a = dice() * Math.PI * 2, r = 0.25 + 3.1 * Math.pow(dice(), 0.72), x = Math.cos(a) * r + 0.3, z = Math.sin(a) * r;
      if (Math.abs(x) < 0.38 && Math.abs(z) < 0.95) continue;
      if (stones.some(([sx, sz, sr]) => Math.hypot(x - sx, z - sz) < sr * 0.97)) continue;
      const k = 0.75 + 0.55 * dice();
      m.compose(new Vector3(x, rise(x, z) - 0.002, z), q.setFromEuler(e.set((dice() - 0.5) * 0.35, dice() * 6.283, (dice() - 0.5) * 0.35)), new Vector3(k * 1.25, k, k * 1.25));
      lawn.setMatrixAt(n, m);
      const l = shade(x, z) * (0.82 + 0.36 * dice()), dry = dice() < 0.06 ? 1 : 0;
      lawn.setColorAt(n++, c.setRGB((0.36 + 0.34 * dry) * l, (0.62 - 0.04 * dry) * l, 0.125 * l));
    }
    lawn.count = n;
    lawn.receiveShadow = true;
    lawn.frustumCulled = false;
    owned.push(lawn);
    root.add(lawn);

    /* daisies, here and there */
    const petal: number[] = [], petalTint: number[] = [];
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * 6.283, d = 0.19, R = 0.0105, r = 0.003;
      for (const [ang, rad, y] of [[a, r, 0], [a - d, R, 0.0012], [a + d, R, 0.0012]] as const) {
        petal.push(Math.cos(ang) * rad, 0.052 + y, Math.sin(ang) * rad);
        petalTint.push(0.82, 0.82, 0.78);
      }
      for (const [ang, rad, y] of [[0, 0, 0.0025], [a, 0.0038, 0.0014], [a + 0.5712, 0.0038, 0.0014]] as const) {
        petal.push(Math.cos(ang) * rad, 0.052 + y, Math.sin(ang) * rad);
        petalTint.push(0.75, 0.48, 0.03);
      }
    }
    const daisy = keep(new BufferGeometry());
    daisy.setAttribute("position", new Float32BufferAttribute(petal, 3));
    daisy.setAttribute("normal", new Float32BufferAttribute(petal.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    daisy.setAttribute("color", new Float32BufferAttribute(petalTint, 3));
    const daisies = new InstancedMesh(daisy, keep(new MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: DoubleSide })), 90);
    for (let i = 0; i < 90; i++) {
      const g = i % 9, x = 0.75 + 0.5 * Math.sin(g * 4.1) + 0.22 * (dice() - 0.5) + (g > 5 ? 1.5 : 0), z = -1.9 + g * 0.42 + 0.5 * (dice() - 0.5);
      const on = stones.some(([sx, sz, sr]) => Math.hypot(x - sx, z - sz) < sr + 0.02) || Math.abs(x) < 0.45;
      daisies.setMatrixAt(i, m.compose(new Vector3(x, rise(x, z), z), q.setFromEuler(e.set((dice() - 0.5) * 0.7, dice() * 6, (dice() - 0.5) * 0.7)), new Vector3().setScalar(on ? 0 : 0.9 + 0.5 * dice())));
    }
    daisies.receiveShadow = true;
    daisies.frustumCulled = false;
    owned.push(daisies);
    root.add(daisies);

    /* stepping stones: split, worn at the edge, lichen on them and moss creeping in */
    const slab = keep(new MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }));
    stones.forEach(([sx, sz, sr], i) => {
      const rings = 22, around = 64, at: number[] = [], col: number[] = [], ix: number[] = [];
      for (let r = 0; r <= rings; r++) for (let k = 0; k < around; k++) {
        const a = (k / around) * 6.283, t = r / rings;
        const edge = 1 + 0.16 * fbm3(Math.cos(a) * 1.3 + i * 5, Math.sin(a) * 1.3, seed, 3) + 0.05 * fbm3(Math.cos(a) * 6 + i, Math.sin(a) * 6, 2, 2);
        const x = Math.cos(a) * sr * edge * Math.min(1, t * 1.06), z = Math.sin(a) * sr * edge * Math.min(1, t * 1.06), over = Math.max(0, (t - 0.88) / 0.12);
        const grain = fbm3(x * 45, z * 45, i, 3), layer = Math.round(3 * fbm3(x * 6 + i * 3, z * 6, seed, 3)) * 0.0022;
        at.push(x, 0.034 + layer + 0.0022 * grain - 0.045 * over * over, z);
        const mould = Math.max(0, fbm3(x * 19 + 7, z * 19, i, 3) - 0.18) * 2.2, moss = Math.max(0, over * 0.9 + 0.5 * fbm3(x * 30, z * 30, i, 2) - 0.25);
        const l = (0.78 + 0.45 * grain + 0.28 * fbm3(x * 9, z * 9, i, 3) + layer * 40) * (1 - 0.35 * over);
        const mix = (stone: number, lichen: number, green: number): number => { const b = stone * l * (1 - Math.min(1, mould)) + lichen * Math.min(1, mould); return b + (green - b) * Math.min(0.85, moss); };
        col.push(mix(0.56, 0.66, 0.16), mix(0.52, 0.65, 0.25), mix(0.44, 0.52, 0.07));
        if (r < rings) {
          const b = r * around + k, d = r * around + ((k + 1) % around);
          ix.push(b, d, b + around, d, d + around, b + around);
        }
      }
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(at, 3));
      g.setAttribute("color", new Float32BufferAttribute(col, 3));
      g.setIndex(ix);
      g.computeVertexNormals();
      add(g, slab, [sx, rise(sx, sz), sz], [0, 0, 0], true);
    });

    /* the hedge: a dark inside, and leaves all over it */
    const dark = paint("#3f6129", 1);
    const leafShape = keep(new BufferGeometry());
    leafShape.setAttribute("position", new Float32BufferAttribute([0, 0, 0, 0.011, 0.014, 0.003, 0, 0.016, -0.002, 0, 0.016, -0.002, 0.011, 0.014, 0.003, 0, 0.040, 0.004, 0, 0, 0, 0, 0.016, -0.002, -0.011, 0.014, 0.003, 0, 0.016, -0.002, 0, 0.040, 0.004, -0.011, 0.014, 0.003], 3));
    leafShape.computeVertexNormals();
    const H = 15000, leaves = new InstancedMesh(leafShape, keep(new MeshPhysicalMaterial({ roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.45, side: DoubleSide })), H);
    const along = (t: number): [number, number] => { const a = -2.6 + t * 4.4 + Math.PI; return [Math.sin(a) * -3.1, Math.cos(a) * 3.1]; };
    const deep = 0.27, high = 1.02;
    const core = new BufferGeometry(), cp: number[] = [], ci: number[] = [];
    for (let i = 0; i <= 60; i++) for (let k = 0; k <= 12; k++) {
      const [x, z] = along(i / 60), l = Math.hypot(x, z), b = (k / 12) * Math.PI, side = Math.cos(b) * deep * 0.86;
      cp.push(x + (x / l) * side, Math.pow(Math.sin(b), 0.45) * high * 0.95, z + (z / l) * side);
      if (i < 60 && k < 12) { const v = i * 13 + k; ci.push(v, v + 13, v + 1, v + 1, v + 13, v + 14); }
    }
    core.setAttribute("position", new Float32BufferAttribute(cp, 3));
    core.setIndex(ci);
    core.computeVertexNormals();
    dark.side = DoubleSide;
    add(core, dark, [0, 0, 0], [0, 0, 0], true);
    const out = new Vector3(), up = new Vector3(0, 1, 0);
    for (let i = 0; i < H; i++) {
      // only the side that is seen, and the top
      const [x, z] = along(dice()), l = Math.hypot(x, z), b = Math.PI * (0.30 + 0.70 * Math.pow(dice(), 0.8));
      const lump = 1 + 0.10 * fbm3(x * 2.4, Math.sin(b) * 3, z * 2.4, 3), side = Math.cos(b) * deep * lump, y = Math.pow(Math.sin(b), 0.45) * high * lump;
      out.set((x / l) * Math.cos(b), 0.35 + Math.sin(b) * 0.6, (z / l) * Math.cos(b)).add(new Vector3(dice() - 0.5, dice() - 0.5, dice() - 0.5).multiplyScalar(1.5)).normalize();
      const inside = dice() * 0.05, k = 0.8 + 0.7 * dice();
      m.compose(new Vector3(x + (x / l) * side - out.x * inside, Math.max(0.02, y - inside), z + (z / l) * side - out.z * inside), q.setFromUnitVectors(up, out), new Vector3(k, k, k));
      leaves.setMatrixAt(i, m);
      const light = (0.55 + 0.75 * dice()) * (1 - inside * 9) * (0.7 + 0.4 * y), young = dice() < 0.12 ? 1.5 : 1;
      leaves.setColorAt(i, c.setRGB(0.30 * light * young, 0.56 * light * young, 0.12 * light));
    }
    leaves.receiveShadow = true;
    leaves.frustumCulled = false;
    owned.push(leaves);
    root.add(leaves);
  };
  if (setting === "garden") outdoors();
  else indoors();

  /* the monitor on its arm, turned towards the learner */
  const mon = new Group();
  mon.position.set(0.98, 1.24, -1.18);
  mon.rotation.set(0.10, -0.92, 0);
  root.add(mon);
  const into = (g: BufferGeometry, m: Material, at: [number, number, number], rot: [number, number, number] = [0, 0, 0]): Mesh => {
    const mesh = add(g, m, at, rot, true);
    mon.add(mesh);
    return mesh;
  };
  into(new RoundedBoxGeometry(0.44, 0.33, 0.07, 5, 0.022), plastic("#dfe2e1"), [0, 0, 0]);
  into(new RoundedBoxGeometry(0.405, 0.27, 0.02, 4, 0.01), plastic("#15191c", 0.25), [0, 0.012, 0.030]);
  const screen = into(new PlaneGeometry(0.385, 0.25), keep(new MeshBasicMaterial({ color: "#05080a" })), [0, 0.012, 0.0412]);
  screen.receiveShadow = false;
  into(new CylinderGeometry(0.018, 0.018, 0.012, 20), plastic("#3d6f8c"), [0.16, -0.145, 0.036], [Math.PI / 2, 0, 0]);
  into(new BoxGeometry(0.10, 0.02, 0.05), plastic("#8b9499"), [0, -0.05, -0.05]);
  if (setting === "garden") mon.visible = false;
  else {
  const arm = new CatmullRomCurve3([new Vector3(1.0, 1.5, headZ + 0.08), new Vector3(1.04, 1.44, -1.42), new Vector3(1.05, 1.24, -1.25)]);
  add(new TubeGeometry(arm, 24, 0.018, 12), steel, [0, 0, 0], [0, 0, 0], true);
  }

  /* the drip stand on the far side */
  const px = 0.70, pz = -0.62;
  add(new CylinderGeometry(0.011, 0.011, 1.98, 16), steel, [px, 1.02, pz], [0, 0, 0], true);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    add(new CylinderGeometry(0.010, 0.013, 0.30, 10), steel, [px + Math.cos(a) * 0.15, 0.07, pz + Math.sin(a) * 0.15], [Math.sin(a) * 1.45, 0, -Math.cos(a) * 1.45]);
    add(new SphereGeometry(0.026, 14, 10), paint("#2a2f33"), [px + Math.cos(a) * 0.29, 0.03, pz + Math.sin(a) * 0.29]);
  }
  for (const s of [-1, 1]) add(new TubeGeometry(new CatmullRomCurve3([new Vector3(px, 2.0, pz), new Vector3(px + s * 0.07, 2.02, pz), new Vector3(px + s * 0.10, 2.0, pz), new Vector3(px + s * 0.115, 2.035, pz)]), 16, 0.005, 8), steel, [0, 0, 0]);
  const hook = new Vector3(px - 0.10, 1.99, pz);

  /* a locker with what stands on one */
  if (setting !== "garden") {
  add(new RoundedBoxGeometry(0.44, 0.76, 0.42, 4, 0.015), plastic("#d8d2c4", 0.6), [1.12, 0.38, -1.32], [0, 0, 0], true);
  add(new RoundedBoxGeometry(0.47, 0.03, 0.45, 4, 0.01), plastic("#b99c74", 0.5), [1.12, 0.775, -1.32], [0, 0, 0], true);
  add(new CylinderGeometry(0.032, 0.027, 0.10, 28), keep(new MeshPhysicalMaterial({ color: "#dff0f4", roughness: 0.06, transparent: true, opacity: 0.35, clearcoat: 1 })), [1.05, 0.84, -1.26], [0, 0, 0], true);
  add(new RoundedBoxGeometry(0.12, 0.07, 0.11, 3, 0.01), plastic("#6fa0c0"), [1.2, 0.825, -1.36], [0, 0.3, 0], true);
  }

  /* light: a big window from the patient's left, warm panels above, a lamp near the learner */
  const spot = (c: string, power: number, at: [number, number, number], to: [number, number, number], cast: boolean, angle = 0.55): SpotLight => {
    const l = new SpotLight(new Color(c), power, 0, angle, 0.9, 2);
    l.position.set(...at);
    l.target.position.set(...to);
    if (cast) {
      l.castShadow = true;
      l.shadow.mapSize.set(2048, 2048);
      l.shadow.radius = 7;
      l.shadow.bias = -0.0004;
      l.shadow.normalBias = 0.014;
      l.shadow.camera.near = 0.4;
      l.shadow.camera.far = 6;
    }
    root.add(l, l.target);
    return l;
  };
  root.add(new HemisphereLight("#f1f4f3", "#8d8a80", 1.15));
  const key = spot("#e6efff", 14.5 * look.day, [1.95, 2.15, -0.25], [0, BED.top, -0.35], true, 0.62);
  const fill = spot(look.warm, 8, [-1.5, 2.55, -0.9], [0, BED.top, -0.3], false, 0.7);
  const lamp = spot(look.warm, 7, [-0.5, 2.7, 1.1], [0, BED.top, -0.1], false, 0.7);

  /* what is reflected */
  const surroundings = new Scene();
  surroundings.background = new Color("#4b5254");
  const glow = (c: string, k: number, at: [number, number, number], w: number, h: number): void => {
    const p = new Mesh(keep(new PlaneGeometry(w, h)), keep(new MeshBasicMaterial({ color: new Color(c).multiplyScalar(k), side: DoubleSide })));
    p.position.set(...at);
    p.lookAt(0, 0, 0);
    surroundings.add(p);
  };
  glow("#e9f2ff", 9 * look.day, [2.6, 1.0, -0.2], 2.0, 1.5);
  glow(look.warm, 5, [-0.6, 2.5, -0.4], 1.4, 0.4);
  glow(look.warm, 4, [-0.4, 2.5, 1.2], 1.4, 0.4);
  glow(look.lower, 0.9, [-2.6, -0.4, 0], 4, 2);
  surroundings.add(new Mesh(keep(new SphereGeometry(6, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2)), keep(new MeshBasicMaterial({ color: "#59605e", side: BackSide }))));
  return {
    root,
    screen,
    hook,
    lights: { key, fill, lamp },
    surroundings,
    dispose() {
      for (const x of owned) x.dispose();
      root.removeFromParent();
    },
  };
}

/** A curtain hanging along a line on the floor plan, in pleats. */
function curtain(plan: [number, number][], height: number, pleats: number, seed: number): BufferGeometry {
  const path = new CatmullRomCurve3(plan.map(([x, z]) => new Vector3(x, 0, z)));
  const nx = pleats * 8, ny = 14;
  const p: number[] = [], ix: number[] = [];
  const side = new Vector3(), at = new Vector3();
  for (let i = 0; i <= nx; i++) {
    const t = i / nx;
    path.getPointAt(t, at);
    path.getTangentAt(t, side);
    const nxz = [side.z, -side.x] as const;
    for (let j = 0; j <= ny; j++) {
      const v = j / ny;
      const phase = t * pleats * 6.283 + 0.9 * fbm3(t * 7 + seed, v * 0.8, 3, 2);
      const d = (0.030 + 0.012 * fbm3(t * 12, seed, 1, 2)) * (0.55 + 0.45 * v) * Math.sin(phase) + 0.03 * fbm3(t * 3, v * 1.2, seed, 2);
      p.push(at.x + nxz[0] * d, height - v * (height - 0.12), at.z + nxz[1] * d);
    }
  }
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const a = i * (ny + 1) + j;
      ix.push(a, a + ny + 1, a + 1, a + 1, a + ny + 1, a + ny + 2);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(Float32Array.from(p), 3));
  g.setIndex(ix);
  g.computeVertexNormals();
  return g;
}

/** Sky and trees through a window, soft as they would be so far behind. */
function skyTexture(setting: Setting, seed: number): Texture {
  const W = 128, H = 96;
  const px = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = y / H, cloud = Math.max(0, fbm3(x * 0.035 + seed, v * 4, 1, 4)) * 0.6;
      let c: [number, number, number] = [150 + 70 * (1 - v) + 60 * cloud, 185 + 45 * (1 - v) + 40 * cloud, 225 + 20 * cloud];
      const tree = 0.36 + 0.12 * fbm3(x * 0.06, seed, 2, 3) + 0.05 * fbm3(x * 0.3, seed, 5, 2);
      if (v < tree) {
        const l = 0.6 + 0.5 * fbm3(x * 0.2, y * 0.2, seed, 3) + 0.35 * v;
        c = setting === "garden" ? [96 * l, 138 * l, 62 * l] : [88 * l, 112 * l, 84 * l];
      }
      c.forEach((k, i) => (px[(y * W + x) * 4 + i] = Math.max(0, Math.min(255, k))));
      px[(y * W + x) * 4 + 3] = 255;
    }
  const t = new DataTexture(px, W, H, RGBAFormat, UnsignedByteType);
  t.minFilter = t.magFilter = LinearFilter;
  t.colorSpace = "srgb";
  t.needsUpdate = true;
  return t;
}
