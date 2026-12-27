/**
 * How the field moves: the pulls of the grasping instruments, the ventilator, the pulse, and the
 * gallbladder coming off its bed. One displacement field for everything drawn, so neighbouring tissue
 * never parts by accident; written once in GLSL (every tissue material) and once in TypeScript (labels,
 * instrument tips). A picture only: no rule of the operation reads it (docs/PROCEDURE.md §10).
 */
import { Vector3, Vector4, type IUniform } from "three";

export const MAX_GRABS = 3;

/** The uniforms every deforming material shares. */
export interface MotionUniforms {
  /** Grasp point (xyz) and reach of the pull (w), m. */
  uGrabC: IUniform<Vector4[]>;
  /** Displacement at the grasp (xyz), m. */
  uGrabV: IUniform<Vector4[]>;
  /** Ventilation −1…1 and heartbeat 0…1. */
  uBreath: IUniform<number>;
  uBeat: IUniform<number>;
  /** The specimen lifted off its bed (m) and how far along it (0 neck … 1 fundus) it is free. */
  uPeel: IUniform<Vector3>;
  uFreed: IUniform<number>;
}

export function motionUniforms(): MotionUniforms {
  return {
    uGrabC: { value: Array.from({ length: MAX_GRABS }, () => new Vector4(0, 0, 0, 0.02)) },
    uGrabV: { value: Array.from({ length: MAX_GRABS }, () => new Vector4()) },
    uBreath: { value: 0 },
    uBeat: { value: 0 },
    uPeel: { value: new Vector3() },
    uFreed: { value: 0 },
  };
}

/** Ventilator excursion (m): the diaphragm moves the upper abdomen caudally on inspiration. */
const BREATH: readonly [number, number, number] = [0, -0.0011, 0.0005];

export const DEFORM_GLSL = /* glsl */ `
uniform vec4 uGrabC[${MAX_GRABS}];
uniform vec4 uGrabV[${MAX_GRABS}];
uniform float uBreath;
uniform float uBeat;
uniform vec3 uPeel;
uniform float uFreed;
vec3 lapMove(vec3 p, float mob, float along) {
  vec3 d = vec3(${BREATH.map((x) => x.toFixed(5)).join(", ")}) * uBreath;
  for (int i = 0; i < ${MAX_GRABS}; i++) {
    float r = length(p - uGrabC[i].xyz) / uGrabC[i].w;
    d += uGrabV[i].xyz * (mob * exp(-r * r));
  }
  /* only the specimen (mobility 1) comes off, and what is held by it near that end; the liver carries its place along the bed for its colour alone */
  if (along >= 0.0) d += uPeel * (smoothstep(0.5, 1.0, mob) * smoothstep(0.0, 0.55, uFreed * 1.55 - along));
  return d;
}
`;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The TypeScript twin of `lapMove`: writes the displacement of `p` into `out`. */
export function displacement(u: MotionUniforms, p: Vector3, mob: number, along: number, out: Vector3): Vector3 {
  out.set(BREATH[0], BREATH[1], BREATH[2]).multiplyScalar(u.uBreath.value);
  for (let i = 0; i < MAX_GRABS; i++) {
    const c = u.uGrabC.value[i];
    const v = u.uGrabV.value[i];
    const r2 = ((p.x - c.x) ** 2 + (p.y - c.y) ** 2 + (p.z - c.z) ** 2) / (c.w * c.w);
    const w = mob * Math.exp(-r2);
    out.x += v.x * w;
    out.y += v.y * w;
    out.z += v.z * w;
  }
  if (along >= 0) out.addScaledVector(u.uPeel.value, smooth(0.5, 1, mob) * smooth(0, 0.55, u.uFreed.value * 1.55 - along));
  return out;
}
