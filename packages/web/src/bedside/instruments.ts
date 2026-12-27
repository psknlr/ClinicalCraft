/**
 * What the learner holds and what stays on the patient: each made in code, to size (m). A held instrument's origin is
 * where it touches; +Z is out of the body, +Y away from the learner's wrist. What is worn (a mask, a cuff, a probe,
 * a line) is made in the frame of where it goes: +Z out of the body.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Group,
  LatheGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RGBAFormat,
  RepeatWrapping,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  UnsignedByteType,
  Vector2,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const mats = new Map<string, Material>();
const once = <T extends Material>(key: string, make: () => T): T => {
  let m = mats.get(key);
  if (!m) mats.set(key, (m = make()));
  return m as T;
};
export const steel = (): MeshStandardMaterial => once("steel", () => new MeshStandardMaterial({ color: "#ccd1d5", roughness: 0.2, metalness: 0.95 }));
export const plastic = (c: string, rough = 0.38): MeshPhysicalMaterial => once(`p${c}${rough}`, () => new MeshPhysicalMaterial({ color: c, roughness: rough, clearcoat: 0.4, clearcoatRoughness: 0.25 }));
export const rubber = (c: string): MeshStandardMaterial => once(`r${c}`, () => new MeshStandardMaterial({ color: c, roughness: 0.68 }));
/** Clear soft plastic: seen by its shine and its edges. */
export const clear = (c = "#d8f0ee", opacity = 0.22): MeshPhysicalMaterial =>
  once(`c${c}${opacity}`, () => {
    const m = new MeshPhysicalMaterial({ color: c, roughness: 0.12, transparent: true, opacity, side: DoubleSide, clearcoat: 1, clearcoatRoughness: 0.08, depthWrite: false });
    m.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", "diffuseColor.a = clamp(diffuseColor.a + 0.55 * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.2), 0.0, 1.0);\n#include <opaque_fragment>");
    };
    return m;
  });
const tint = (c: string): MeshBasicMaterial => once(`t${c}`, () => new MeshBasicMaterial({ color: new Color(c) }));

const put = (g: BufferGeometry, m: Material, to: Object3D, at: readonly [number, number, number] = [0, 0, 0], rot: readonly [number, number, number] = [0, 0, 0]): Mesh => {
  const mesh = new Mesh(g, m);
  mesh.position.set(...at);
  mesh.rotation.set(...rot);
  mesh.castShadow = !(m as MeshPhysicalMaterial).transparent;
  mesh.receiveShadow = true;
  to.add(mesh);
  return mesh;
};
const tube = (points: readonly (readonly [number, number, number])[], r: number, seg = 40): TubeGeometry => new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, "catmullrom", 0.5), seg, r, 10);
/** A turned shape about +Z from [radius, height] pairs. */
const turned = (profile: readonly (readonly [number, number])[], seg = 40): BufferGeometry => {
  const g = new LatheGeometry(profile.map(([r, z]) => new Vector2(r, z)), seg);
  g.rotateX(Math.PI / 2);
  return g;
};

export type HeldId = "stethoscope" | "torch" | "scope" | "hammer" | "fork" | "pin" | "thermometer" | "oximeter" | "cuff" | "tape" | "syringe" | "cannula" | "tube" | "mask" | "prongs" | "electrode" | "cup" | "inhaler" | "nasal-tube" | "airway" | "paddle" | "dressing" | "bag";

/** A held instrument; moving parts are children by name (`plunger`, `beam`…). */
export function held(id: HeldId): Group {
  const g = new Group();
  g.name = `held-${id}`;
  switch (id) {
    case "stethoscope": {
      put(turned([[0.0001, 0.0006], [0.0195, 0.0006], [0.0208, 0.0014], [0.0215, 0.003], [0.0212, 0.0062], [0.0175, 0.0085], [0.0115, 0.0098], [0.0075, 0.0135], [0.0072, 0.019], [0.0105, 0.0215], [0.0128, 0.0245], [0.012, 0.027], [0.0001, 0.0272]]), steel(), g);
      put(turned([[0.0001, 0.0002], [0.0188, 0.0002], [0.0192, 0.0009]]), plastic("#dfe3e2", 0.3), g);
      put(new TorusGeometry(0.0207, 0.0013, 10, 44), rubber("#1d2226"), g, [0, 0, 0.0018]);
      put(new CylinderGeometry(0.0031, 0.0031, 0.022, 14), steel(), g, [0, -0.015, 0.0165]);
      put(tube([[0, -0.022, 0.0165], [0.004, -0.06, 0.020], [0.022, -0.115, 0.055], [0.03, -0.17, 0.13], [0.01, -0.24, 0.24], [-0.05, -0.34, 0.36]], 0.0046, 70), rubber("#1f3a52"), g);
      break;
    }
    case "torch":
    case "scope": {
      const y = -0.10, z = 0.10;
      const body = new Group();
      body.position.set(0, y * 0.9, z * 0.9);
      body.rotation.x = Math.atan2(0.10, 0.10) + Math.PI;
      g.add(body);
      if (id === "torch") {
        put(new CylinderGeometry(0.0062, 0.0062, 0.10, 24), plastic("#e9ecec"), body, [0, -0.015, 0]);
        put(new CylinderGeometry(0.0085, 0.0066, 0.018, 24), steel(), body, [0, 0.042, 0]);
        put(new CylinderGeometry(0.0072, 0.0072, 0.001, 24), once("bulb", () => new MeshBasicMaterial({ color: new Color(5, 4.8, 4.2) })), body, [0, 0.0515, 0]);
        put(new BoxGeometry(0.0022, 0.05, 0.004), steel(), body, [0, -0.03, -0.0075]);
      } else {
        put(new CylinderGeometry(0.0125, 0.0125, 0.11, 28), plastic("#20262a"), body, [0, -0.03, 0]);
        put(new RoundedBoxGeometry(0.03, 0.045, 0.026, 4, 0.008), plastic("#2a3136"), body, [0, 0.045, 0]);
        put(new CylinderGeometry(0.0045, 0.009, 0.02, 24), plastic("#15191b"), body, [0, 0.062, 0.016], [Math.PI / 2.4, 0, 0]);
      }
      break;
    }
    case "hammer": {
      const head = new Group();
      head.position.set(0, 0, 0.016);
      g.add(head);
      const tri = turned([[0.0001, -0.016], [0.0045, -0.0155], [0.009, -0.004], [0.0165, 0.009], [0.0175, 0.013], [0.0001, 0.0135]], 28);
      tri.scale(1, 0.5, 1);
      put(tri, rubber("#c65a2d"), head);
      put(new CylinderGeometry(0.0034, 0.0042, 0.17, 18), steel(), g, [0, -0.082, 0.052], [Math.PI / 2 + 1.16, 0, 0]);
      break;
    }
    case "fork": {
      for (const x of [-0.0085, 0.0085]) put(new BoxGeometry(0.0045, 0.0045, 0.10), steel(), g, [x, 0, 0.105]);
      put(new BoxGeometry(0.0215, 0.0045, 0.006), steel(), g, [0, 0, 0.055]);
      put(new CylinderGeometry(0.003, 0.003, 0.05, 16), steel(), g, [0, 0, 0.028], [Math.PI / 2, 0, 0]);
      put(new CylinderGeometry(0.0058, 0.0058, 0.004, 20), steel(), g, [0, 0, 0.002], [Math.PI / 2, 0, 0]);
      for (const x of [-0.0085, 0.0085]) put(new BoxGeometry(0.009, 0.010, 0.014), steel(), g, [x, 0, 0.15]);
      break;
    }
    case "pin":
      put(new CylinderGeometry(0.0004, 0.0004, 0.028, 8), steel(), g, [0, -0.004, 0.0135], [Math.PI / 2 + 0.3, 0, 0]);
      put(new CapsuleGeometry(0.0042, 0.07, 6, 16), plastic("#e2dfd4"), g, [0, -0.020, 0.068], [Math.PI / 2 + 0.3, 0, 0]);
      break;
    case "thermometer":
      put(new RoundedBoxGeometry(0.034, 0.030, 0.052, 5, 0.012), plastic("#f1f3f2"), g, [0, 0, 0.052]);
      put(new CylinderGeometry(0.0095, 0.012, 0.012, 24), plastic("#22282c"), g, [0, 0, 0.022], [Math.PI / 2, 0, 0]);
      put(new RoundedBoxGeometry(0.03, 0.095, 0.026, 5, 0.012), plastic("#f1f3f2"), g, [0, -0.052, 0.058], [-0.35, 0, 0]);
      put(new BoxGeometry(0.022, 0.0012, 0.018), tint("#1c5a4a"), g, [0, -0.0156, 0.06]);
      break;
    case "oximeter":
      g.add(worn("oximeter"));
      break;
    case "cuff":
      put(new RoundedBoxGeometry(0.13, 0.05, 0.03, 5, 0.013), once("cuffcloth", () => new MeshStandardMaterial({ color: "#2c4a63", roughness: 0.9 })), g, [0, 0, 0.02]);
      put(tube([[0.05, -0.02, 0.03], [0.06, -0.08, 0.05], [0.02, -0.16, 0.14], [-0.04, -0.26, 0.26]], 0.0034), rubber("#22282c"), g);
      break;
    case "tape":
      put(new CylinderGeometry(0.02, 0.02, 0.012, 30), plastic("#e8c54a"), g, [0, -0.01, 0.02]);
      put(new BoxGeometry(0.008, 0.14, 0.0004), plastic("#f4efdc", 0.6), g, [0, 0.06, 0.003]);
      break;
    case "syringe": {
      const s = new Group();
      s.rotation.x = 0.95;
      g.add(s);
      put(new CylinderGeometry(0.0004, 0.0004, 0.03, 8), steel(), s, [0, 0, 0.015], [Math.PI / 2, 0, 0]);
      put(turned([[0.0011, 0.028], [0.0032, 0.030], [0.0036, 0.040], [0.0022, 0.043]], 20), plastic("#3f9a6d"), s);
      put(turned([[0.0022, 0.040], [0.0022, 0.046], [0.0074, 0.050], [0.0074, 0.118], [0.0125, 0.1185], [0.0125, 0.1205], [0.0074, 0.121]], 30), clear("#eaf4f6", 0.18), s);
      const liquid = put(new CylinderGeometry(0.0066, 0.0066, 0.048, 24), clear("#bfe3ef", 0.5), s, [0, 0, 0.075], [Math.PI / 2, 0, 0]);
      liquid.name = "liquid";
      const plunger = new Group();
      plunger.name = "plunger";
      s.add(plunger);
      put(new CylinderGeometry(0.0069, 0.0069, 0.006, 24), rubber("#23282b"), plunger, [0, 0, 0.102], [Math.PI / 2, 0, 0]);
      for (const r of [0, Math.PI / 2]) put(new BoxGeometry(0.011, 0.0012, 0.058), plastic("#eef1f1"), plunger, [0, 0, 0.134], [0, 0, r]);
      put(new CylinderGeometry(0.0105, 0.0105, 0.002, 26), plastic("#eef1f1"), plunger, [0, 0, 0.164], [Math.PI / 2, 0, 0]);
      break;
    }
    case "cannula": {
      const s = new Group();
      s.rotation.x = 1.28;
      g.add(s);
      put(new CylinderGeometry(0.00055, 0.0005, 0.034, 10), clear("#f3f6f6", 0.6), s, [0, 0, 0.017], [Math.PI / 2, 0, 0]);
      put(new CylinderGeometry(0.00035, 0.00035, 0.038, 8), steel(), s, [0, 0, 0.0145], [Math.PI / 2, 0, 0]);
      put(turned([[0.0012, 0.033], [0.0034, 0.036], [0.0042, 0.046], [0.0042, 0.052]], 20), plastic("#4aa06a"), s);
      put(new RoundedBoxGeometry(0.032, 0.0014, 0.012, 3, 0.0006), plastic("#4aa06a"), s, [0, -0.003, 0.043]);
      const back = put(turned([[0.0036, 0.052], [0.0036, 0.086], [0.0050, 0.087], [0.0050, 0.093]], 20), clear("#e8f2f2", 0.3), s);
      back.name = "chamber";
      const flash = put(new CylinderGeometry(0.0031, 0.0031, 0.03, 18), once("flash", () => new MeshPhysicalMaterial({ color: "#5c0a0c", roughness: 0.2, clearcoat: 1 })), s, [0, 0, 0.069], [Math.PI / 2, 0, 0]);
      flash.name = "flash";
      flash.visible = false;
      break;
    }
    case "tube": {
      const s = new Group();
      s.rotation.x = 1.25;
      g.add(s);
      put(new CylinderGeometry(0.0004, 0.0004, 0.028, 8), steel(), s, [0, 0, 0.014], [Math.PI / 2, 0, 0]);
      put(turned([[0.0012, 0.026], [0.0105, 0.032], [0.0112, 0.060], [0.0112, 0.066]], 26), clear("#e8f2f2", 0.25), s);
      put(turned([[0.0001, 0.048], [0.0063, 0.050], [0.0063, 0.118], [0.0070, 0.119], [0.0070, 0.134], [0.0001, 0.1345]], 26), clear("#f4f7f7", 0.25), s);
      put(new CylinderGeometry(0.0078, 0.0078, 0.016, 26), plastic("#7a4c9c"), s, [0, 0, 0.127], [Math.PI / 2, 0, 0]);
      const blood = put(new CylinderGeometry(0.0057, 0.0057, 0.05, 22), once("blood", () => new MeshPhysicalMaterial({ color: "#5a080b", roughness: 0.22, clearcoat: 1 })), s, [0, 0, 0.078], [Math.PI / 2, 0, 0]);
      blood.name = "liquid";
      blood.scale.y = 0.02;
      break;
    }
    case "mask": g.add(worn("mask")); break;
    case "prongs": g.add(worn("prongs")); break;
    case "electrode": g.add(worn("electrode")); break;
    case "cup": {
      put(turned([[0.0001, 0.001], [0.0150, 0.001], [0.0185, 0.034], [0.0195, 0.0345], [0.0162, 0.002]], 30), clear("#f2f5f5", 0.35), g, [0, -0.012, 0.018], [0.5, 0, 0]);
      for (const [x, y, c] of [[-0.004, -0.004, "#f3efe4"], [0.005, 0.003, "#d8895a"]] as const) put(new CapsuleGeometry(0.0028, 0.006, 5, 12), plastic(c), g, [x, -0.016 + y, 0.024], [0.4, 0.3, 1.1]);
      break;
    }
    case "inhaler":
      put(new CapsuleGeometry(0.03, 0.09, 10, 28), clear("#dcecf2", 0.2), g, [0, 0, 0.09], [Math.PI / 2, 0, 0]);
      put(turned([[0.018, 0.004], [0.024, 0.010], [0.020, 0.030]], 26), plastic("#e8edee"), g);
      put(new RoundedBoxGeometry(0.03, 0.06, 0.03, 4, 0.008), plastic("#3f86c0"), g, [0, 0.014, 0.176]);
      put(new CylinderGeometry(0.010, 0.010, 0.03, 20), steel(), g, [0, 0.055, 0.176]);
      break;
    case "nasal-tube":
      put(tube([[0, 0, 0], [0, -0.004, 0.02], [0.01, -0.04, 0.05], [0.03, -0.12, 0.10], [0.01, -0.22, 0.20]], 0.0024), clear("#e6e9d8", 0.6), g);
      break;
    case "airway":
      put(tube([[0, 0, 0], [0, 0, 0.04], [0, -0.012, 0.09]], 0.005), clear("#e4eef0", 0.45), g);
      put(new CylinderGeometry(0.0085, 0.0075, 0.02, 24), plastic("#3f86c0"), g, [0, -0.014, 0.10], [Math.PI / 2 - 0.2, 0, 0]);
      break;
    case "paddle":
      put(new RoundedBoxGeometry(0.10, 0.075, 0.002, 4, 0.001), plastic("#f2f4f2", 0.7), g, [0, 0, 0.002]);
      put(tube([[0, -0.03, 0.004], [0.01, -0.10, 0.03], [0, -0.22, 0.16]], 0.0024), rubber("#d9dcdc"), g);
      break;
    case "dressing":
      put(new RoundedBoxGeometry(0.10, 0.075, 0.003, 4, 0.0014), once("gauze", () => new MeshStandardMaterial({ color: "#e9e6dd", roughness: 0.95 })), g, [0, 0, 0.002]);
      break;
    case "bag": {
      const b = fluidBag();
      b.position.set(0, 0, 0.12);
      g.add(b);
      break;
    }
  }
  return g;
}

export type WornId = "mask" | "prongs" | "electrode" | "oximeter" | "cannula" | "dressing" | "pad" | "nasal-tube" | "airway";

/** Something that stays on the patient. */
export function worn(id: WornId): Group {
  const g = new Group();
  g.name = `worn-${id}`;
  switch (id) {
    case "mask": {
      // over the nose and mouth: a soft clear shell on the face (+Z out, +Y to the forehead)
      const shell = new SphereGeometry(1, 40, 22, 0, Math.PI * 2, 0, Math.PI * 0.5);
      shell.rotateX(Math.PI / 2);
      const p = shell.getAttribute("position");
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const w = 0.034 * (1 - 0.30 * Math.max(0, y));
        p.setXYZ(i, x * w, y * 0.047 + 0.004, z * (0.036 + 0.010 * Math.max(0, y + 0.2)) - 0.030 * x * x * (1 - z) - 0.004);
      }
      shell.computeVertexNormals();
      put(shell, clear("#d5efe6", 0.16), g);
      const rim: [number, number, number][] = [];
      for (let k = 0; k <= 40; k++) {
        const a = (k / 40) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a);
        rim.push([x * 0.034 * (1 - 0.30 * Math.max(0, y)), y * 0.047 + 0.004, -0.030 * x * x - 0.004]);
      }
      put(tube(rim, 0.0019, 90), clear("#cfeee2", 0.6), g);
      put(new CylinderGeometry(0.008, 0.0095, 0.022, 24), plastic("#e2efe9"), g, [0, -0.012, 0.044], [Math.PI / 2 - 0.5, 0, 0]);
      put(tube([[0, -0.016, 0.053], [0.02, -0.05, 0.075], [0.07, -0.12, 0.05], [0.12, -0.24, -0.02], [0.14, -0.40, -0.10]], 0.0032, 50), clear("#bfe6d5", 0.5), g);
      for (const s of [-1, 1]) put(tube([[s * 0.033, 0.006, -0.030], [s * 0.060, 0.012, -0.075], [s * 0.076, 0.020, -0.125]], 0.0012, 20), clear("#d9efe8", 0.6), g);
      break;
    }
    case "prongs":
      for (const s of [-1, 1]) {
        put(tube([[s * 0.0055, 0.002, 0.004], [s * 0.0055, 0.008, 0.003], [s * 0.005, 0.013, -0.004]], 0.0017, 14), clear("#e6f0ea", 0.55), g);
        put(tube([[0, 0, 0.006], [s * 0.016, 0.001, 0.003], [s * 0.040, 0.010, -0.022], [s * 0.064, 0.024, -0.062], [s * 0.078, 0.040, -0.100], [s * 0.073, 0.018, -0.128], [s * 0.052, -0.05, -0.085], [s * 0.012, -0.115, -0.02]], 0.0019, 60), clear("#dceee6", 0.55), g);
      }
      put(tube([[0, -0.115, -0.012], [0.02, -0.17, 0.005], [0.08, -0.28, -0.02], [0.13, -0.42, -0.10]], 0.0023, 40), clear("#dceee6", 0.55), g);
      break;
    case "electrode":
      put(turned([[0.0001, 0.0016], [0.018, 0.0014], [0.0205, 0.0004]], 30), once("foam", () => new MeshStandardMaterial({ color: "#dfe3df", roughness: 0.85 })), g);
      put(turned([[0.0001, 0.0068], [0.003, 0.0064], [0.0034, 0.004], [0.0058, 0.002], [0.0062, 0.0012]], 22), steel(), g);
      break;
    case "oximeter": {
      // over a fingertip: the finger lies along +Y
      put(new RoundedBoxGeometry(0.023, 0.046, 0.013, 4, 0.005), plastic("#e9edef"), g, [0, -0.004, 0.004]);
      put(new RoundedBoxGeometry(0.023, 0.046, 0.012, 4, 0.005), plastic("#3f86c0"), g, [0, -0.004, -0.020]);
      put(new CylinderGeometry(0.0035, 0.0035, 0.024, 14), plastic("#c9d0d3"), g, [0, 0.016, -0.008], [0, 0, Math.PI / 2]);
      put(new SphereGeometry(0.0022, 12, 8), once("led", () => new MeshBasicMaterial({ color: new Color(4, 0.12, 0.06) })), g, [0, -0.018, 0.0105]);
      put(tube([[0, 0.018, 0.004], [0.004, 0.05, 0.012], [0.05, 0.10, 0.01], [0.11, 0.08, -0.02]], 0.0018, 36), rubber("#8d979c"), g);
      break;
    }
    case "cannula":
      put(turned([[0.0012, -0.002], [0.0034, 0.0002], [0.0042, 0.010], [0.0042, 0.018]], 20), plastic("#4aa06a"), g, [0, -0.012, 0.0045], [Math.PI / 2, 0, 0]);
      put(new RoundedBoxGeometry(0.030, 0.012, 0.0014, 3, 0.0006), plastic("#4aa06a"), g, [0, -0.018, 0.0022]);
      put(new RoundedBoxGeometry(0.052, 0.060, 0.0006, 4, 0.0003), clear("#f4f7f7", 0.26), g, [0, -0.014, 0.0052]);
      put(new BoxGeometry(0.052, 0.012, 0.0008), once("tape", () => new MeshStandardMaterial({ color: "#eef0ee", roughness: 0.9 })), g, [0, -0.036, 0.0052]);
      put(tube([[0, -0.030, 0.0065], [0.004, -0.055, 0.008], [0.024, -0.070, 0.008], [0.030, -0.045, 0.007], [0.018, -0.020, 0.007]], 0.0016, 40), clear("#eef4f4", 0.6), g);
      put(new CylinderGeometry(0.0034, 0.0034, 0.012, 16), plastic("#e9edef"), g, [0.016, -0.014, 0.008], [0, 0, 0.4]);
      break;
    case "dressing":
      put(new RoundedBoxGeometry(0.10, 0.075, 0.004, 4, 0.0018), once("gauze", () => new MeshStandardMaterial({ color: "#e9e6dd", roughness: 0.95 })), g, [0, 0, 0.004]);
      for (const s of [-1, 1]) put(new BoxGeometry(0.018, 0.115, 0.0007), once("tape", () => new MeshStandardMaterial({ color: "#eef0ee", roughness: 0.9 })), g, [s * 0.044, 0, 0.0066]);
      break;
    case "pad":
      put(new RoundedBoxGeometry(0.105, 0.080, 0.002, 4, 0.001), plastic("#f2f4f2", 0.7), g, [0, 0, 0.003]);
      put(new BoxGeometry(0.05, 0.03, 0.0004), plastic("#d7703a", 0.7), g, [0, 0, 0.0042]);
      put(tube([[0, -0.03, 0.005], [0.03, -0.12, 0.02], [0.12, -0.22, 0.01], [0.26, -0.26, -0.05]], 0.0024, 40), rubber("#d9dcdc"), g);
      break;
    case "nasal-tube":
      put(tube([[0.005, 0.006, -0.010], [0.005, 0.000, 0.004], [0.006, 0.010, 0.012], [0.004, 0.030, 0.008], [0.03, 0.05, -0.02], [0.075, 0.03, -0.09], [0.09, -0.08, -0.10]], 0.0024, 60), clear("#e6e9d8", 0.65), g);
      put(new BoxGeometry(0.014, 0.024, 0.0008), once("tape", () => new MeshStandardMaterial({ color: "#eef0ee", roughness: 0.9 })), g, [0.004, 0.022, 0.012], [-0.5, 0, 0]);
      break;
    case "airway":
      // the tube comes out at the corner of the mouth; the tape along the lips is made to the face that wears it
      put(tube([[0.012, -0.002, -0.03], [0.012, -0.002, 0.012], [0.014, -0.006, 0.055]], 0.0050, 24), clear("#e4eef0", 0.5), g);
      put(tube([[0.012, -0.002, 0.004], [0.0122, -0.0025, 0.012], [0.0126, -0.0034, 0.022]], 0.0057, 16), once("tape", () => new MeshStandardMaterial({ map: tapeWeave(), color: "#e9e2d2", roughness: 0.92, side: DoubleSide })), g);
      put(tube([[0.0165, 0.001, 0.02], [0.018, -0.002, 0.054]], 0.0008, 12), once("cufflet", () => new MeshStandardMaterial({ color: "#5d8fc4", roughness: 0.5 })), g);
      put(new CylinderGeometry(0.0085, 0.0075, 0.02, 24), plastic("#3f86c0"), g, [0.014, -0.008, 0.064], [Math.PI / 2 - 0.15, 0, 0]);
      put(tube([[0.014, -0.010, 0.075], [0.03, -0.03, 0.14], [0.14, -0.10, 0.17], [0.32, -0.10, 0.10], [0.5, -0.02, -0.04]], 0.0095, 60), clear("#d5e6ee", 0.4), g);
      break;
  }
  return g;
}

/** A bag of clear fluid with its drip chamber (hangs from the origin, down −Y). */
export function fluidBag(colour = "#eaf6f8"): Group {
  const g = new Group();
  const bag = new CapsuleGeometry(0.052, 0.10, 10, 32);
  bag.scale(1, 1, 0.42);
  put(bag, clear("#eef6f7", 0.2), g, [0, -0.13, 0]);
  const fluid = new CapsuleGeometry(0.049, 0.075, 10, 32);
  fluid.scale(1, 1, 0.38);
  const f = put(fluid, clear(colour, 0.38), g, [0, -0.145, 0]);
  f.name = "liquid";
  put(new BoxGeometry(0.05, 0.05, 0.0006), once("label", () => new MeshStandardMaterial({ color: "#f3f4f1", roughness: 0.8 })), g, [0, -0.12, 0.0232]);
  put(new BoxGeometry(0.036, 0.006, 0.0008), plastic("#2f6fb0"), g, [0, -0.105, 0.0236]);
  put(new TorusGeometry(0.007, 0.0016, 8, 24), plastic("#e8ecec"), g, [0, -0.012, 0]);
  put(new CylinderGeometry(0.0095, 0.0085, 0.05, 24), clear("#eef6f7", 0.3), g, [0, -0.262, 0]);
  put(new CylinderGeometry(0.0082, 0.0076, 0.018, 24), clear(colour, 0.5), g, [0, -0.277, 0]);
  return g;
}

/** A line hanging between points (world, m). */
export function line(points: readonly Vector3[], radius: number, material: Material): Mesh {
  const m = new Mesh(new TubeGeometry(new CatmullRomCurve3(points.map((p) => p.clone()), false, "catmullrom", 0.5), Math.max(24, points.length * 14), radius, 8), material);
  m.castShadow = true;
  return m;
}

/** A blood-pressure cuff wrapped round an arm: rings of the limb (points round it, m) let out a little. */
export function cuffGeometry(rings: readonly (readonly Vector3[])[]): BufferGeometry {
  const n = rings[0]!.length, p: number[] = [], ix: number[] = [];
  rings.forEach((r, j) => {
    const c = r.reduce((s, v) => s.add(v), new Vector3()).divideScalar(n);
    const end = j === 0 || j === rings.length - 1;
    r.forEach((v) => {
      const o = v.clone().sub(c);
      const l = o.length();
      o.multiplyScalar((l + (end ? 0.003 : 0.0095)) / l).add(c);
      p.push(o.x, o.y, o.z);
    });
  });
  for (let j = 0; j + 1 < rings.length; j++)
    for (let i = 0; i < n; i++) {
      const a = j * n + i, b = j * n + ((i + 1) % n);
      ix.push(a, a + n, b, b, a + n, b + n);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(Float32Array.from(p), 3));
  g.setIndex(ix);
  g.computeVertexNormals();
  return g;
}

let weave: DataTexture | null = null;
/** The weave of cloth tape: fine crossed threads, a little uneven. */
export function tapeWeave(): DataTexture {
  if (weave) return weave;
  const n = 64, px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const t = 226 + 14 * Math.sin((x / n) * Math.PI * 32) + 12 * Math.sin((y / n) * Math.PI * 32) - ((x * 7 + y * 13) % 11);
    px.set([t, t, t, 255], (y * n + x) * 4);
  }
  weave = new DataTexture(px, n, n, RGBAFormat, UnsignedByteType);
  weave.wrapS = weave.wrapT = RepeatWrapping;
  weave.generateMipmaps = true;
  weave.minFilter = LinearMipmapLinearFilter;
  weave.magFilter = LinearFilter;
  weave.anisotropy = 4;
  weave.needsUpdate = true;
  return weave;
}
