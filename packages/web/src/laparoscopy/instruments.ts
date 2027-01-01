/**
 * The instruments as they look at the end of a 5 or 10 mm shaft: insulated shaft, steel neck, and the
 * working end of each — jaws that open and close, a hook, a loaded clip applier, scissors, suction, a
 * retrieval bag. Built in code (no asset). The working end points along +z with its tip at the origin.
 */
import { BoxGeometry, BufferGeometry, CapsuleGeometry, CatmullRomCurve3, CylinderGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group, LatheGeometry, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Quaternion, Shape, TorusGeometry, TubeGeometry, Vector2, Vector3, type Material } from "three";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export interface InstrumentModel {
  group: Group;
  /** 0 closed … 1 wide open. */
  setOpen(open: number): void;
  /** The distance from the tip back to the end of the working end (where the shaft begins), m. */
  neck: number;
  /** The tip glows with energy (0–1). */
  setHeat(heat: number): void;
  dispose(): void;
}

const Z = new Vector3(0, 0, 1);

/** Swing a jaw: a mesh whose hinge is at z = −`length`. */
interface Jaw {
  mesh: Group;
  side: 1 | -1;
}

/** A tapering jaw from its hinge to its tip, curved by `curve` (m at the tip), with teeth on the biting face. */
function jawGeometry(length: number, width: number, thick: number, o: { curve?: number; teeth?: boolean; blunt?: number; window?: boolean } = {}): BufferGeometry {
  const N = 26;
  const pos: number[] = [], index: number[] = [];
  const S = 12;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const w = width * (1 - (1 - (o.blunt ?? 0.55)) * t) * (t > 0.93 ? Math.sqrt(1 - ((t - 0.93) / 0.075) ** 2) || 0.12 : 1);
    const h = thick * (1 - 0.5 * t) * (t > 0.93 ? Math.sqrt(Math.max(0.02, 1 - ((t - 0.93) / 0.075) ** 2)) : 1);
    const bend = (o.curve ?? 0) * t * t;
    const bite = o.teeth && t > 0.12 && t < 0.94 ? (i % 2 ? 0.00022 : -0.00008) : 0;
    for (let j = 0; j <= S; j++) {
      // a D section: flat on the biting face (y = 0), round behind
      const a = (j / S) * Math.PI;
      const flat = j === 0 || j === S;
      pos.push(Math.cos(a) * w * 0.5 + bend, flat ? bite : Math.sin(a) * h, t * length);
    }
  }
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < S; j++) {
      const p = i * (S + 1) + j, q = p + S + 1;
      index.push(p, q, p + 1, q, q + 1, p + 1);
    }
    // the biting face
    const p = i * (S + 1), e = p + S, q = p + S + 1, f = q + S;
    index.push(p, e, q, q, e, f);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  return toCreasedNormals(g, 0.6);
}

/** Build an instrument's working end and neck. `radius` is the shaft's. */
export function buildInstrument(id: string, radius: number): InstrumentModel {
  const steel = new MeshPhysicalMaterial({ color: 0xd4d8dc, metalness: 1, roughness: 0.25, clearcoat: 0.25, clearcoatRoughness: 0.2, side: DoubleSide });
  const dark = new MeshPhysicalMaterial({ color: 0x14161a, metalness: 0, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.32 });
  const hot = new MeshStandardMaterial({ color: 0x8e8a84, metalness: 1, roughness: 0.35, emissive: 0xff5a18, emissiveIntensity: 0 });
  const mats: Material[] = [steel, dark, hot];
  const group = new Group();
  const geometries: BufferGeometry[] = [];
  const add = (g: BufferGeometry, m: Material, parent: Group = group): Mesh => {
    geometries.push(g);
    const mesh = new Mesh(g, m);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const jaws: Jaw[] = [];
  let neck = 0.02;
  let swing = 0.42;
  /** The clevis the jaws hinge in, the steel neck behind it and the pin through it. */
  const clevis = (hinge: number): void => {
    const body = new CylinderGeometry(radius * 0.92, radius * 0.92, 0.0065, 28).rotateX(Math.PI / 2).translate(0, 0, -hinge - 0.0045);
    add(body, steel);
    for (const s of [-1, 1]) add(new BoxGeometry(radius * 0.42, radius * 1.5, 0.0062).translate(s * radius * 0.62, 0, -hinge + 0.0005), steel);
    add(new CylinderGeometry(0.0006, 0.0006, radius * 1.9, 14).rotateZ(Math.PI / 2).translate(0, 0, -hinge), steel);
    neck = hinge + 0.0078;
  };
  const pair = (length: number, make: () => BufferGeometry, angle: number): void => {
    swing = angle;
    for (const side of [1, -1] as const) {
      const g = make();
      const pivot = new Group();
      pivot.position.z = -length;
      if (side < 0) g.rotateZ(Math.PI);
      add(g, steel, pivot);
      group.add(pivot);
      jaws.push({ mesh: pivot, side });
    }
    clevis(length);
  };
  switch (id) {
    case "maryland":
      pair(0.018, () => jawGeometry(0.018, radius * 1.0, radius * 0.62, { teeth: true, blunt: 0.3, curve: 0 }).applyMatrix4(bendUp(0.018, 0.0052)), 0.5);
      break;
    case "scissors":
      pair(0.0155, () => jawGeometry(0.0155, radius * 0.72, radius * 0.5, { blunt: 0.22 }).applyMatrix4(bendUp(0.0155, 0.003)), 0.52);
      break;
    case "clip-applier": {
      pair(0.013, () => jawGeometry(0.013, radius * 0.95, radius * 0.42, { blunt: 0.9 }).applyMatrix4(bendUp(0.013, 0.0024)), 0.3);
      break;
    }
    case "hook": {
      const path = new CatmullRomCurve3([new Vector3(0, 0, -0.017), new Vector3(0, 0, -0.006), new Vector3(0, -0.0002, -0.0012), new Vector3(0, 0.0012, 0.0002), new Vector3(0, 0.0036, -0.0002), new Vector3(0, 0.0048, -0.0006)]);
      add(new TubeGeometry(path, 40, 0.00062, 12, false), hot);
      add(new CapsuleGeometry(0.00062, 0.0002, 6, 12).translate(0, 0.0048, -0.0006), hot);
      add(new CylinderGeometry(radius * 0.5, radius * 0.86, 0.005, 24).rotateX(Math.PI / 2).translate(0, 0, -0.0165), dark);
      add(new CylinderGeometry(radius * 0.3, radius * 0.5, 0.002, 20).rotateX(Math.PI / 2).translate(0, 0, -0.0132), new MeshPhysicalMaterial({ color: 0xe9e4d8, roughness: 0.45, clearcoat: 0.6 }));
      neck = 0.019;
      break;
    }
    case "suction": {
      const g = new LatheGeometry([new Vector2(radius * 0.62, -0.034), new Vector2(radius * 0.94, -0.034), new Vector2(radius * 0.94, -0.0012), new Vector2(radius * 0.86, 0), new Vector2(radius * 0.68, 0), new Vector2(radius * 0.62, -0.001), new Vector2(radius * 0.62, -0.034)], 32).rotateX(Math.PI / 2);
      add(g, steel);
      const hole = new CylinderGeometry(0.00055, 0.00055, 0.0002, 12);
      for (let i = 0; i < 10; i++) {
        const a = (i % 5) * ((Math.PI * 2) / 5) + (i > 4 ? 0.6 : 0);
        const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(Math.cos(a), Math.sin(a), 0));
        add(hole.clone().applyQuaternion(q).translate(Math.cos(a) * radius * 0.945, Math.sin(a) * radius * 0.945, i > 4 ? -0.008 : -0.0045), dark);
      }
      neck = 0.034;
      break;
    }
    case "cholangiocatheter": {
      const path = new CatmullRomCurve3([new Vector3(0, 0, -0.022), new Vector3(0, 0, -0.01), new Vector3(0, 0.0008, 0)]);
      add(new TubeGeometry(path, 24, 0.0007, 12, false), new MeshPhysicalMaterial({ color: 0xe8d27a, roughness: 0.3, clearcoat: 1 }));
      add(new CylinderGeometry(radius * 0.4, radius * 0.9, 0.004, 24).rotateX(Math.PI / 2).translate(0, 0, -0.022), steel);
      neck = 0.023;
      break;
    }
    case "lap-us":
      add(new CapsuleGeometry(radius * 0.95, 0.03, 10, 28).rotateX(Math.PI / 2).translate(0, 0, -0.019), new MeshPhysicalMaterial({ color: 0xd9dcdc, roughness: 0.35, clearcoat: 0.8 }));
      add(new BoxGeometry(radius * 1.1, 0.0004, 0.026).translate(0, -radius * 0.93, -0.018), dark);
      neck = 0.034;
      break;
    case "retrieval-bag": {
      const film = new MeshPhysicalMaterial({ color: 0x5f6b74, roughness: 0.3, transparent: true, opacity: 0.2, side: DoubleSide, clearcoat: 1, clearcoatRoughness: 0.1, depthWrite: false });
      add(new TorusGeometry(0.017, 0.0005, 10, 64).scale(1, 1, 1).rotateX(Math.PI / 2).translate(0, 0, -0.004), steel);
      const profile = [new Vector2(0.017, 0), new Vector2(0.0174, -0.012), new Vector2(0.0158, -0.028), new Vector2(0.010, -0.041), new Vector2(0.0008, -0.046)];
      const bag = new LatheGeometry(profile, 60).translate(0, 0, 0);
      const p = bag.getAttribute("position");
      for (let i = 0; i < p.count; i++) {
        const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.05 * Math.sin(a * 7 + p.getY(i) * 260) * Math.min(1, -p.getY(i) * 60);
        p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k);
      }
      bag.computeVertexNormals();
      add(bag.translate(0, 0, -0.004), film).castShadow = false;
      add(new CylinderGeometry(radius * 0.4, radius * 0.4, 0.012, 20).rotateX(Math.PI / 2).translate(0, 0, -0.027), steel).name = "rod";
      neck = 0.033;
      break;
    }
    case "scalpel": {
      // a number 15 blade on its handle: the belly of the blade curves, the back is straight
      const blade = new Shape();
      blade.moveTo(0, 0);
      blade.lineTo(0.0165, 0.0006);
      blade.quadraticCurveTo(0.013, -0.0042, 0, -0.0038);
      const g = new ExtrudeGeometry(blade, { depth: 0.00042, bevelEnabled: true, bevelSize: 0.00018, bevelThickness: 0.00016, bevelSegments: 2 });
      g.rotateY(Math.PI / 2).rotateZ(Math.PI / 2).translate(0, 0, -0.0165);
      add(g.rotateX(Math.PI / 2), steel);
      add(new BoxGeometry(radius * 1.5, radius * 0.7, 0.016).translate(0, 0, -0.0245), steel);
      neck = 0.0325;
      break;
    }
    case "forceps":
      // toothed tissue forceps: two straight tines that meet at a point
      pair(0.026, () => jawGeometry(0.026, radius * 0.5, radius * 0.22, { teeth: true, blunt: 0.05, curve: 0 }), 0.22);
      break;
    case "needle-holder":
      // short, heavy jaws that hold a needle without turning it
      pair(0.013, () => jawGeometry(0.013, radius * 0.9, radius * 0.75, { blunt: 0.85, curve: 0 }), 0.3);
      break;
    case "retractor": {
      // a Langenbeck: a flat blade bent square to its handle, holding the wound open
      add(new BoxGeometry(radius * 3.4, 0.0012, 0.022).translate(0, 0, -0.011), steel);
      add(new BoxGeometry(radius * 3.4, 0.0012, 0.0022).translate(0, -0.0012, -0.0215), steel);
      add(new BoxGeometry(radius * 2.4, radius * 0.9, 0.02).translate(0, 0, -0.032), steel);
      neck = 0.042;
      break;
    }
    case "diathermy": {
      // a pencil with a flat blade tip: it glows as it is used
      add(new BoxGeometry(radius * 0.5, 0.0016, 0.012).translate(0, 0, -0.006), hot);
      add(new CylinderGeometry(radius * 0.55, radius * 0.75, 0.01, 24).rotateX(Math.PI / 2).translate(0, 0, -0.017), steel);
      add(new CylinderGeometry(radius * 0.8, radius * 0.8, 0.022, 24).rotateX(Math.PI / 2).translate(0, 0, -0.033), new MeshPhysicalMaterial({ color: 0x2f70c0, roughness: 0.4, clearcoat: 0.7 }));
      neck = 0.044;
      break;
    }
    default:
      // the atraumatic grasper: long, fenestrated, cross-hatched jaws
      pair(0.021, () => fenestrated(0.021, radius * 1.15, radius * 0.5), 0.4);
  }
  const model: InstrumentModel = {
    group,
    neck,
    setOpen(open) {
      for (const j of jaws) j.mesh.rotation.x = -j.side * open * swing;
    },
    setHeat(heat) {
      hot.emissiveIntensity = heat * 1.6;
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of mats) m.dispose();
      group.traverse((c) => ((c as Mesh).material as Material | undefined)?.dispose?.());
    },
  };
  model.setOpen(0.6);
  return model;
}

/** A shear that stands in for a gentle curve of the jaws out of the hinge plane. */
function bendUp(length: number, rise: number): Matrix4 {
  return new Matrix4().set(1, 0, rise / length, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
}

/** A grasper jaw with a window along its middle and hatching on the biting face. */
function fenestrated(length: number, width: number, thick: number): BufferGeometry {
  const s = new Shape();
  const w = width / 2;
  s.moveTo(-w * 0.8, 0);
  s.lineTo(-w, length * 0.2);
  s.lineTo(-w * 0.86, length * 0.86);
  s.quadraticCurveTo(-w * 0.7, length, 0, length);
  s.quadraticCurveTo(w * 0.7, length, w * 0.86, length * 0.86);
  s.lineTo(w, length * 0.2);
  s.lineTo(w * 0.8, 0);
  s.closePath();
  const hole = new Shape();
  hole.moveTo(-w * 0.36, length * 0.3);
  hole.lineTo(-w * 0.32, length * 0.76);
  hole.quadraticCurveTo(0, length * 0.86, w * 0.32, length * 0.76);
  hole.lineTo(w * 0.36, length * 0.3);
  hole.quadraticCurveTo(0, length * 0.22, -w * 0.36, length * 0.3);
  s.holes.push(hole);
  const plate = new ExtrudeGeometry(s, { depth: thick * 0.6, bevelEnabled: true, bevelThickness: thick * 0.2, bevelSize: thick * 0.18, bevelSegments: 3, curveSegments: 10 });
  // shape (x, y along) → jaw (x, −, z along), the biting face at y ≈ 0
  plate.rotateX(Math.PI / 2).translate(0, thick * 0.85, 0);
  const parts: BufferGeometry[] = [plate.index ? plate.toNonIndexed() : plate];
  for (let i = 0; i < 13; i++) {
    const z = length * (0.26 + 0.052 * i);
    for (const side of [-1, 1]) parts.push(new BoxGeometry(w * 0.5, 0.00028, 0.00042).translate(side * w * 0.66, 0.00002, z).toNonIndexed());
  }
  for (const g of parts) for (const n of Object.keys(g.attributes)) if (n !== "position" && n !== "normal") g.deleteAttribute(n);
  return mergeGeometries(parts)!;
}

/** The insulated shaft: unit length along +z from the origin, to be scaled in z. */
export function shaftGeometry(radius: number): BufferGeometry {
  // narrower at the far end: a shaft pointing at the surgeon then recedes, instead of showing its mouth
  return new CylinderGeometry(radius, radius * 0.55, 1, 32, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
}

/** Point an object's +z along `direction`, rolled so its +y leans towards `up`. */
export function aim(o: { quaternion: Quaternion }, direction: Vector3, up: Vector3): void {
  const z = direction.clone().normalize();
  const x = new Vector3().crossVectors(up, z);
  if (x.lengthSq() < 1e-8) {
    o.quaternion.setFromUnitVectors(Z, z);
    return;
  }
  x.normalize();
  o.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z));
}
