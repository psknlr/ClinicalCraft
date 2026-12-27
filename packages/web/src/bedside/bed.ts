/** The bed: a hospital bed whose back comes up, its mattress, pillow, rails and the sheet over whoever lies on it. */
import { BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, CylinderGeometry, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, TubeGeometry, CatmullRomCurve3, Vector3, type Material } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { fbm3 } from "../laparoscopy/noise.js";
import { clothMaterial } from "./cloth.js";
import { drape } from "./drape.js";
import type { BodyUniforms } from "./skin.js";
import { normalsOf } from "./subdivide.js";

export const BED = { top: 0.74, half: 0.44, foot: 1.02, head: -1.02, hinge: 0.06 } as const;

export interface Bed {
  root: Group;
  /** Raise the back (degrees). */
  raise(deg: number): void;
  /** Bring the raised back and the pillow up to whoever lies there: where their back, and the back of their head, are over the raised part (m) and how far up it the head is. */
  fit(back: number, head: number, along: number): void;
  /** Lay the sheet over the body: its world surface, and where its upper edge lies for each way it is laid. */
  cover(body: { positions: Float32Array; triangles: Uint32Array; arms: (vertex: number) => boolean; padding?: (vertex: number) => number }, edges: { up: number; down: number; thigh: number }): void;
  /** Covered up, drawn down to the hips, or folded back from the legs: how much of each (adds up to 1). */
  draw(up: number, down: number, legs: number): void;
  sheet: Mesh;
  dispose(): void;
}

export function createBed(u: BodyUniforms, scale = 1, seed = 1, outdoors = false): Bed {
  const root = new Group();
  const owned: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => (owned.push(x), x);
  const add = (g: BufferGeometry, m: Material, to: Group, at: [number, number, number], rot: [number, number, number] = [0, 0, 0]): Mesh => {
    const mesh = new Mesh(keep(g), m);
    mesh.position.set(...at);
    mesh.rotation.set(...rot);
    mesh.castShadow = mesh.receiveShadow = true;
    to.add(mesh);
    return mesh;
  };
  const frame = keep(new MeshPhysicalMaterial({ color: outdoors ? "#7a5233" : "#d9dcdc", roughness: outdoors ? 0.7 : 0.34, clearcoat: outdoors ? 0.1 : 0.6, clearcoatRoughness: 0.25 }));
  const steel = keep(new MeshStandardMaterial({ color: "#b9bfc4", roughness: 0.28, metalness: 0.9 }));
  const accent = keep(new MeshPhysicalMaterial({ color: "#3d6f8c", roughness: 0.42, clearcoat: 0.4 }));
  const linen = keep(clothMaterial(u, { colour: outdoors ? "#8c9a74" : "#c9cfd0", weave: 1, folds: 0.12 }));
  const cotton = keep(clothMaterial(u, { colour: outdoors ? "#d8cfae" : "#d3d8d7", weave: 1, folds: 0.3 }));
  const blanket = keep(clothMaterial(u, { colour: outdoors ? "#a65f4b" : "#c3ced1", ...(outdoors ? { print: "#d8c7a4" } : {}), weave: 0.8, folds: 0.34, sheen: 0.5 }));
  const T = BED.top, thick = 0.15;

  /* mattress: a flat part and a back that comes up */
  const flatLength = BED.foot - BED.hinge + 0.04;
  add(new RoundedBoxGeometry(BED.half * 2, thick, flatLength, 5, 0.045), linen, root, [0, T - thick / 2, BED.hinge + flatLength / 2 - 0.04]);
  const back = new Group();
  back.position.set(0, T - 0.02, BED.hinge);
  root.add(back);
  const backLength = BED.hinge - BED.head;
  add(new RoundedBoxGeometry(BED.half * 2, thick, backLength + 0.04, 5, 0.045), linen, back, [0, 0.02 - thick / 2, -backLength / 2 + 0.02]);
  add(new CylinderGeometry(0.074, 0.074, BED.half * 2 - 0.03, 28), linen, root, [0, T - 0.0755, BED.hinge], [0, 0, Math.PI / 2]);
  // the frame under it
  add(new BoxGeometry(0.80, 0.05, flatLength), frame, root, [0, T - thick - 0.03, BED.hinge + flatLength / 2]);
  add(new BoxGeometry(0.80, 0.04, backLength), frame, back, [0, -thick - 0.01, -backLength / 2]);
  add(new BoxGeometry(0.56, 0.12, 1.5), frame, root, [0, 0.38, 0]);
  for (const x of [-0.3, 0.3]) for (const z of [-0.8, 0.8]) {
    add(new CylinderGeometry(0.018, 0.018, 0.26, 12), steel, root, [x, 0.22, z]);
    add(new CylinderGeometry(0.06, 0.06, 0.035, 20), accent, root, [x, 0.06, z], [0, 0, Math.PI / 2]);
  }
  // head and foot boards
  const board = (z: number, height: number): void => {
    add(new RoundedBoxGeometry(0.94, height, 0.045, 5, 0.02), frame, root, [0, T - 0.12 + height / 2, z]);
    add(new RoundedBoxGeometry(0.70, height * 0.45, 0.052, 5, 0.02), accent, root, [0, T - 0.10 + height * 0.55, z]);
  };
  if (!outdoors) {
    board(BED.head - 0.09, 0.50);
    board(BED.foot + 0.09, 0.34);
  }
  // rails: the far one up, the near one let down so the learner reaches the patient
  const rail = (side: 1 | -1, up: boolean): void => {
    const g = new Group();
    g.position.set(side * (BED.half + 0.05), up ? T - 0.02 : T - 0.42, -0.42);
    root.add(g);
    const path = new CatmullRomCurve3([new Vector3(0, 0, -0.36), new Vector3(0, 0.25, -0.33), new Vector3(0, 0.31, -0.24), new Vector3(0, 0.31, 0.24), new Vector3(0, 0.25, 0.33), new Vector3(0, 0, 0.36)], false, "catmullrom", 0.35);
    add(new TubeGeometry(path, 60, 0.0165, 12), frame, g, [0, 0, 0]);
    for (const y of [0.08, 0.17]) add(new CapsuleGeometry(0.010, 0.66, 6, 12), frame, g, [0, y, 0], [Math.PI / 2, 0, 0]);
  };
  if (!outdoors) {
    rail(1, true);
    rail(-1, false);
  }

  /* the pillow, with the hollow the head makes */
  const pw = 0.31, pd = 0.20, ph = 0.075;
  const n = 34, m = 24;
  const pp: number[] = [], ix: number[] = [];
  for (const top of [1, -1])
    for (let j = 0; j <= m; j++)
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * 2 - 1, b = (j / m) * 2 - 1;
        const body = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(a), 3.2)), 0.42) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(b), 3.2)), 0.42);
        const pinch = 1 + 0.05 * Math.pow(Math.abs(a * b), 3);
        const dent = Math.exp(-((a * pw) ** 2 / 0.012 + ((b + 0.02) * pd) ** 2 / 0.014));
        const y = top > 0 ? ph * body * (1 - 0.42 * dent) + 0.008 * fbm3(a * 3 + seed, b * 3, 1, 3) * body : -ph * 0.35 * body;
        pp.push(a * pw * pinch, y, b * pd * pinch);
      }
  const row = n + 1, half = row * (m + 1);
  for (let j = 0; j < m; j++)
    for (let i = 0; i < n; i++) {
      const a = j * row + i;
      ix.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      ix.push(half + a, half + a + 1, half + a + row, half + a + 1, half + a + row + 1, half + a + row);
    }
  const pillowG = keep(new BufferGeometry());
  pillowG.setAttribute("position", new BufferAttribute(Float32Array.from(pp), 3));
  pillowG.setIndex(ix);
  pillowG.computeVertexNormals();
  const pillow = new Mesh(pillowG, cotton);
  pillow.castShadow = pillow.receiveShadow = true;
  back.add(pillow);
  pillow.position.set(0, 0.045, -0.62 * scale - 0.03);
  let sunk = 0;

  /* the sheet */
  const sheetG = keep(new BufferGeometry());
  const sheet = new Mesh(sheetG, blanket);
  sheet.castShadow = sheet.receiveShadow = true;
  sheet.frustumCulled = false;
  sheet.name = "sheet";
  root.add(sheet);
  let ways: [Float32Array, Float32Array, Float32Array] | null = null;
  let deg = 0;
  let mix: [number, number, number] = [1, 0, 0];
  const lay = (): void => {
    if (!ways) return;
    const p = sheetG.getAttribute("position").array as Float32Array;
    // on its way from one to another it is lifted a little
    const [a, b, c] = mix, lift = (1 - Math.max(a, b, c)) * 0.09;
    for (let i = 0; i < p.length; i++) p[i] = ways[0][i]! * a + ways[1][i]! * b + ways[2][i]! * c + (i % 3 === 1 ? lift : 0);
    sheetG.getAttribute("position").needsUpdate = true;
    sheetG.setAttribute("normal", new BufferAttribute(normalsOf(p, sheetG.index!.array as Uint32Array), 3));
  };
  return {
    root,
    sheet,
    raise(d) {
      deg = d;
      back.rotation.x = (d * Math.PI) / 180;
    },
    fit(under, head, along) {
      // the mattress gives a little; the pillow is as thick as the head lets it be
      sunk = Math.max(-0.03, Math.min(0.03, under - 0.012));
      const a = (deg * Math.PI) / 180;
      back.position.set(0, T - 0.02 + sunk * Math.cos(a), BED.hinge + sunk * Math.sin(a));
      const room = Math.max(0.028, head - sunk - 0.02 + 0.012);
      const k = Math.max(0.6, Math.min(1.7, room / (ph * 0.58 + ph * 0.18)));
      pillow.scale.set(1, k, 1);
      pillow.position.set(0, 0.02 + ph * 0.18 * k, along - 0.012);
    },
    cover(body, edges) {
      const slope = Math.tan((deg * Math.PI) / 180);
      // (the mattress swells a little where it bends)
      const top = (z: number): number => (z >= BED.hinge ? T : T + (BED.hinge - z) * slope + sunk) + 0.014 * Math.min(1, slope * 2) * Math.exp(-(((z - BED.hinge) / 0.09) ** 2));
      const make = (from: number, to?: number, bare = false): ReturnType<typeof drape> => drape({ bed: { half: BED.half, foot: BED.foot, top }, positions: body.positions, triangles: body.triangles, over: body.arms, padding: bare ? undefined : body.padding, from, to, fold: 0.11 * scale + 0.02, hang: 0.24, seed });
      const a = make(edges.up);
      ways = [a.positions, make(edges.down, undefined, true).positions, make(edges.down - 0.10, edges.thigh).positions];
      sheetG.setAttribute("position", new BufferAttribute(a.positions.slice(), 3));
      sheetG.setIndex(new BufferAttribute(a.index, 1));
      lay();
    },
    draw(up, down, legs) {
      mix = [up, down, legs];
      lay();
    },
    dispose() {
      for (const x of owned) x.dispose();
      root.removeFromParent();
    },
  };
}
