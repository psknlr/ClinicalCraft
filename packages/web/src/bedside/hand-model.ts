/**
 * The learner's own gloved hand: the right hand of the same body mesh, its fingers set for what it does. In its own
 * frame the pads of the fingers are at the origin, +Z is out of the patient's body, the fingers point along +Y.
 */
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import { shapeOf, shaped, type HumanData } from "./human-data.js";
import { jointsAt, rigOf, skin } from "./rig.js";
import { carry, normalsOf, refine } from "./subdivide.js";

export type Grip = "flat" | "press" | "pinch" | "percuss" | "hold";

/** Curl of each joint (degrees): thumb out, then index … little finger, three joints each. */
const GRIPS: Record<Grip, { thumb: [number, number, number]; fingers: [number, number, number][]; tilt: number }> = {
  flat: { thumb: [8, 6, 4], fingers: [[8, 8, 4], [8, 9, 4], [9, 10, 4], [10, 12, 5]], tilt: 16 },
  press: { thumb: [10, 10, 6], fingers: [[26, 16, 6], [28, 17, 6], [30, 18, 6], [32, 20, 8]], tilt: 40 },
  pinch: { thumb: [26, 22, 18], fingers: [[44, 44, 18], [52, 48, 22], [66, 58, 30], [74, 64, 34]], tilt: 46 },
  percuss: { thumb: [16, 14, 10], fingers: [[34, 34, 14], [40, 56, 26], [52, 58, 30], [60, 60, 32]], tilt: 52 },
  hold: { thumb: [30, 26, 20], fingers: [[60, 62, 26], [64, 66, 28], [68, 68, 30], [72, 70, 32]], tilt: 42 },
};

const sleeves = new Map<Grip, BufferGeometry>();
const geometries = new Map<Grip, BufferGeometry>();
let from: HumanData | null = null;

function handGeometry(data: HumanData, grip: Grip): BufferGeometry {
  if (from !== data) geometries.clear();
  from = data;
  const have = geometries.get(grip);
  if (have) return have;
  const spec = GRIPS[grip];
  const { positions, joints } = shaped(data, shapeOf({ age: 34, sex: "other", weight: 0, seed: "learner" }));
  const rig = rigOf(data, joints);
  const at = (name: string, end: "head" | "tail" = "head"): Vector3 => (end === "head" ? rig.heads : rig.tails)[rig.index.get(name)!]!.clone();
  // the frame of the hand at rest: along the fingers, across the knuckles, out of the back
  const along = at("finger3-2.R").sub(at("wrist.R")).normalize();
  const across = at("finger2-1.R").sub(at("finger5-1.R"));
  across.addScaledVector(along, -across.dot(along)).normalize();
  const back = new Vector3().crossVectors(across, along).normalize();
  // the back of the hand looks away from where the fingers curl to: their tips lie a little to the palm's side at rest
  if (at("finger3-3.R", "tail").sub(at("finger3-1.R")).dot(back) > 0) back.negate();
  const q: Quaternion[] = rig.parent.map(() => new Quaternion());
  const bend = (name: string, axis: Vector3, deg: number, prior: Quaternion): Quaternion => {
    const r = prior.clone().multiply(new Quaternion().setFromAxisAngle(axis, (deg * Math.PI) / 180));
    q[rig.index.get(name)!] = r;
    return r;
  };
  // curling turns the fingers from "along" towards the palm (−back)
  const curl = new Vector3().crossVectors(along, back.clone().negate()).normalize();
  spec.fingers.forEach((f, i) => {
    let r = new Quaternion();
    f.forEach((deg, j) => (r = bend(`finger${i + 2}-${j + 1}.R`, curl, deg * 0.86, r)));
  });
  const thumbDir = at("finger1-3.R").sub(at("finger1-1.R")).normalize();
  const thumbCurl = new Vector3().crossVectors(thumbDir, across.clone().negate().addScaledVector(back, -0.6)).normalize();
  let r = new Quaternion();
  spec.thumb.forEach((deg, j) => (r = bend(`finger1-${j + 1}.R`, thumbCurl, deg, r)));
  const places = jointsAt(rig, q);
  // the arm runs on behind the wrist
  const count = data.parts[0]!.vertices[1];
  const posedAt = skin(rig, positions, q, places, count);
  const keep: number[] = [], map = new Map<number, number>(), low: number[] = [];
  const elbow = at("lowerarm01.R"), wrist = at("wrist.R"), arm = wrist.clone().sub(elbow);
  const v = new Vector3();
  const mine = (i: number): boolean => data.base[i * 3]! < -3.0 && v.fromArray(positions, i * 3).sub(elbow).dot(arm) / arm.lengthSq() > 0.45;
  for (let k = data.parts[0]!.quads[0]; k < data.parts[0]!.quads[0] + data.parts[0]!.quads[1]; k++) {
    const f = [0, 1, 2, 3].map((a) => data.quads[k * 4 + a]!);
    if (!f.every(mine)) continue;
    for (const i of f) {
      if (!map.has(i)) {
        map.set(i, low.length / 3);
        low.push(posedAt[i * 3]!, posedAt[i * 3 + 1]!, posedAt[i * 3 + 2]!);
      }
      keep.push(map.get(i)!);
    }
  }
  const fine = refine(keep, low.length / 3);
  const p = carry(fine, low, 3);
  // where it touches: the pads of the index and middle fingers
  const tip = (name: string): Vector3 => {
    const i = rig.index.get(name)!;
    return rig.tails[i]!.clone().sub(rig.heads[i]!).applyQuaternion(q[i]!).add(places[i]!).addScaledVector(back.clone().applyQuaternion(q[i]!), -0.006);
  };
  const touch = grip === "pinch" || grip === "hold" ? tip("finger2-3.R").add(tip("finger1-3.R")).multiplyScalar(0.5) : grip === "percuss" ? tip("finger3-3.R") : tip("finger2-3.R").add(tip("finger3-3.R")).add(tip("finger4-3.R")).divideScalar(3);
  // to the tool's frame: along → +Y, out of the back → +Z, then the forearm comes up out of the way
  const basis = new Matrix4().makeBasis(new Vector3().crossVectors(along, back), along, back).transpose();
  const m = new Matrix4().makeRotationX((-spec.tilt * Math.PI) / 180).multiply(basis).multiply(new Matrix4().makeTranslation(-touch.x, -touch.y, -touch.z));
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(p, 3));
  g.setAttribute("normal", new BufferAttribute(normalsOf(p, fine.triangles), 3));
  g.setIndex(new BufferAttribute(fine.triangles, 1));
  g.applyMatrix4(m);
  const end = (n: string): Vector3 => places[rig.index.get(n)!]!.clone().applyMatrix4(m);
  const w1 = end("wrist.R");
  sleeves.set(grip, sleeve(w1, w1.clone().sub(end("lowerarm01.R")).normalize()));
  geometries.set(grip, g);
  return g;
}

/** The sleeve of the learner's gown, from its cuff over the glove back out of the picture. */
function sleeve(wrist: Vector3, toHand: Vector3): BufferGeometry {
  const back = toHand.clone().negate(), side = new Vector3(0, 0, 1).cross(back).normalize(), up = new Vector3().crossVectors(back, side);
  const p: number[] = [], e: number[] = [], ix: number[] = [], N = 36, M = 40;
  for (let j = 0; j <= M; j++) {
    const t = j / M, s = 0.040 + 0.60 * t;
    const c = wrist.clone().addScaledVector(back, s).addScaledVector(up, 0.10 * t * t).addScaledVector(side, 0.03 * t * t);
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * 2 * Math.PI;
      const knit = t < 0.085;
      const r = knit ? 0.0335 + 0.0006 * Math.sin(a * 36) : 0.036 + 0.020 * Math.min(1, (t - 0.085) * 1.8) + (0.0022 * Math.sin(a * 5 + t * 21) + 0.0026 * Math.sin(a * 2 - t * 34) + 0.0016 * Math.sin(a * 9 + t * 60)) * Math.min(1, (t - 0.085) * 8);
      const q = c.clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r * 0.9);
      p.push(q.x, q.y, q.z);
      e.push(t);
    }
  }
  for (let j = 0; j < M; j++)
    for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i;
      ix.push(a, a + 1, a + N + 1, a + 1, a + N + 2, a + N + 1);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(Float32Array.from(p), 3));
  g.setAttribute("end", new BufferAttribute(Float32Array.from(e), 1));
  g.setIndex(ix);
  g.computeVertexNormals();
  return g;
}
let sleeveMat: MeshStandardMaterial | null = null;
function sleeveMaterial(): MeshStandardMaterial {
  if (sleeveMat) return sleeveMat;
  sleeveMat = new MeshStandardMaterial({ color: "#8ea6b4", roughness: 0.94, side: DoubleSide });
  sleeveMat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float end;\nvarying float vEnd;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvEnd = end;");
    // it fades out where the picture has no more need of it
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vEnd;")
      .replace("#include <color_fragment>", "#include <color_fragment>\nif (vEnd > 0.80 + 0.20 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;\nif (vEnd < 0.085) diffuseColor.rgb = vec3(0.62, 0.63, 0.62);");
  };
  return sleeveMat;
}

let glove: MeshPhysicalMaterial | null = null;
/** Thin nitrile stretched over a hand. */
function gloveMaterial(): MeshPhysicalMaterial {
  if (glove) return glove;
  glove = new MeshPhysicalMaterial({ color: "#3f78a8", roughness: 0.46, clearcoat: 0.3, clearcoatRoughness: 0.42, sheen: 0.3, sheenRoughness: 0.5 });
  glove.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = position;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vAt;
        float gh(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        float gn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(gh(i), gh(i + vec3(1,0,0)), f.x), mix(gh(i + vec3(0,1,0)), gh(i + vec3(1,1,0)), f.x), f.y), mix(mix(gh(i + vec3(0,0,1)), gh(i + vec3(1,0,1)), f.x), mix(gh(i + vec3(0,1,1)), gh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace("#include <normal_fragment_maps>", `
        {
          vec3 q = vAt * vec3(340.0, 150.0, 340.0);
          float a = gn(q), e = 0.35;
          vec3 g = vec3(gn(q + vec3(e, 0, 0)) - a, gn(q + vec3(0, e, 0)) - a, gn(q + vec3(0, 0, e)) - a) * 0.22;
          vec3 gv = normalMatrix * g;
          normal = normalize(normal - (gv - normal * dot(gv, normal)));
        }`)
      .replace("#include <common>", "#include <common>\nuniform mat3 normalMatrix;");
  };
  return glove;
}

export function gloveHand(data: HumanData, grip: Grip): Mesh {
  const m = new Mesh(handGeometry(data, grip), gloveMaterial());
  m.castShadow = m.receiveShadow = true;
  m.name = `hand-${grip}`;
  const cuffed = new Mesh(sleeves.get(grip)!, sleeveMaterial());
  cuffed.castShadow = cuffed.receiveShadow = true;
  m.add(cuffed);
  return m;
}
