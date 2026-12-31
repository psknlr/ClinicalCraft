/**
 * Living tissue: a wet, lit surface for each kind of tissue the laparoscope shows. A physical material
 * (three.js) with its colour, relief, vessels, wetness, light carried under the surface, blood and bile
 * worked out per pixel from the tissue's own position at rest — so the pattern stretches with it. The
 * light is the scope's own, beside the lens.
 */
import { Color, DoubleSide, MeshDepthMaterial, MeshPhysicalMaterial, RGBADepthPacking, Vector3, Vector4, type Data3DTexture, type IUniform, type Side, type Texture } from "three";
import { DEFORM_GLSL, type MotionUniforms } from "./deform.js";

export type TissueKind = "liver" | "gallbladder" | "bowel" | "fat" | "wall" | "plate" | "duct" | "artery" | "vein";

const KIND_ID: Record<TissueKind, number> = { liver: 0, gallbladder: 1, bowel: 2, fat: 3, wall: 4, plate: 5, duct: 6, artery: 7, vein: 8 };

/** Fluid lying in the field: where it comes from, how much, and what it is. */
export interface FieldUniforms {
  uNoise: IUniform<Data3DTexture | null>;
  uVessels: IUniform<Texture | null>;
  /** Blood: its source (xyz) and amount (w, 0–1). */
  uBlood: IUniform<Vector4>;
  /** Bile: its source (xyz) and amount (w). */
  uBile: IUniform<Vector4>;
  /** The way fluid runs (gravity, patient frame) and the scope's light (patient frame). */
  uDown: IUniform<Vector3>;
  uLamp: IUniform<Vector3>;
  /** The liver bed laid bare (0–1 from the neck to the fundus) and how much of it was coagulated. */
  uBedBare: IUniform<number>;
  uChar: IUniform<number>;
  uTime: IUniform<number>;
}

export function fieldUniforms(): FieldUniforms {
  return {
    uNoise: { value: null },
    uVessels: { value: null },
    uBlood: { value: new Vector4(0, 0, 0, 0) },
    uBile: { value: new Vector4(0, 0, 0, 0) },
    uDown: { value: new Vector3(0, -0.35, -0.94).normalize() },
    uLamp: { value: new Vector3() },
    uBedBare: { value: 0 },
    uChar: { value: 0 },
    uTime: { value: 0 },
  };
}

const VERTEX_HEAD = /* glsl */ `
#ifdef HAS_FIELD
attribute vec3 aField; // mobility, along the specimen (or bed), extra
#endif
uniform vec2 uMob;     // mobility and "along" without the attribute
varying vec3 vRest;
varying vec3 vRestN;
varying vec3 vField;
varying vec3 vPatient;
${DEFORM_GLSL}
`;

/** Move the vertex and turn its normal with the field (finite differences along the surface). */
const VERTEX_NORMAL = /* glsl */ `
vec3 objectNormal = vec3(normal);
#ifdef HAS_FIELD
vField = aField;
#else
vField = vec3(uMob, 0.0);
#endif
vRest = position;
vRestN = normal;
vec3 lapD = lapMove(position, vField.x, vField.y);
{
  vec3 t1 = normalize(abs(objectNormal.y) < 0.9 ? cross(objectNormal, vec3(0.0, 1.0, 0.0)) : cross(objectNormal, vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(objectNormal, t1);
  const float e = 0.0012;
  vec3 a = t1 * e + lapMove(position + t1 * e, vField.x, vField.y) - lapD;
  vec3 b = t2 * e + lapMove(position + t2 * e, vField.x, vField.y) - lapD;
  objectNormal = normalize(cross(a, b));
}
`;

const FRAGMENT_HEAD = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
uniform sampler2D uVessels;
uniform vec4 uBlood;
uniform vec4 uBile;
uniform vec3 uDown;
uniform vec3 uLamp;
uniform float uBedBare;
uniform float uChar;
uniform float uTime;
uniform float uGlow;
uniform vec3 uSeed;
uniform vec3 uTint;
varying vec3 vRest;
varying vec3 vRestN;
varying vec3 vField;
varying vec3 vPatient;
vec4 lapNoise(vec3 p) { return texture(uNoise, p / 8.0); }
/* a vessel sheet laid on the surface from three sides */
float lapVessel(vec3 p, vec3 n, float scale) {
  vec3 w = pow(abs(n), vec3(4.0));
  w /= w.x + w.y + w.z;
  vec3 q = p * scale;
  return texture2D(uVessels, q.yz).r * w.x + texture2D(uVessels, q.zx + 0.37).r * w.y + texture2D(uVessels, q.xy + 0.71).r * w.z;
}
vec3 lapGrad;      // relief (patient frame)
vec3 lapFilm;      // finer relief of the wet film
float lapRough;
float lapWet;
float lapThin;     // how far light carries under the surface
vec3 lapUnder;     // the colour it comes back in
vec3 lapColour() {
  vec3 mm = vRest * 1000.0 + uSeed;
  vec3 n0 = normalize(vRestN);
  vec4 lo = lapNoise(mm * 0.055);
  vec4 mid = lapNoise(mm * 0.21 + lo.xyz * 0.35);
  vec4 hi = lapNoise(mm * 0.83 + mid.xyz * 0.2);
  vec4 fine = lapNoise(mm * 2.9);
  vec3 c;
  lapThin = 0.35;
  lapUnder = vec3(0.75, 0.16, 0.08);
#if KIND == 0 /* liver */
  float lobule = smoothstep(-0.6, 0.7, 0.55 * fine.a + 0.45 * hi.a);
  c = mix(vec3(0.165, 0.030, 0.020), vec3(0.225, 0.050, 0.031), lobule);
  c = mix(c, vec3(0.235, 0.074, 0.044), 0.55 * smoothstep(-0.1, 0.8, lo.a + 0.35 * mid.a));
  c = mix(c, vec3(0.115, 0.020, 0.018), 0.5 * smoothstep(0.0, 0.7, lapNoise(mm * 0.09 + 5.0).a));
  lapGrad = lo.xyz * 0.05 + mid.xyz * 0.04 + hi.xyz * 0.022 + fine.xyz * 0.016;
  lapFilm = lo.xyz * 0.05 + mid.xyz * 0.10 + hi.xyz * 0.14 + fine.xyz * 0.075;
  lapRough = 0.46;
  lapWet = 0.55;
  lapThin = 0.18;
  lapUnder = vec3(0.55, 0.07, 0.03);
  /* the bed the gallbladder came off: raw, darker, oozing; brown where it was coagulated */
  float bed = vField.z * smoothstep(0.0, 0.2, uBedBare * 1.2 - vField.y + 0.10 * mid.a);
  vec3 raw = mix(vec3(0.17, 0.012, 0.010), vec3(0.34, 0.060, 0.040), smoothstep(-0.5, 0.7, 0.6 * mid.a + 0.5 * hi.a + 0.35 * fine.a));
  float charred = uChar * smoothstep(0.02, 0.5, mid.a + 0.6 * hi.a);
  raw = mix(raw, mix(vec3(0.30, 0.17, 0.08), vec3(0.035, 0.022, 0.016), smoothstep(0.1, 0.7, hi.a + 0.5 * fine.a)), charred);
  c = mix(c, raw, bed);
  lapGrad = mix(lapGrad, mid.xyz * 0.08 + hi.xyz * 0.075 + fine.xyz * 0.085, bed);
  lapWet = mix(lapWet, 0.75 - 0.5 * charred, bed);
#elif KIND == 1 /* gallbladder: a thin serosa over a thickened wall */
  float v = lapVessel(vRest, n0, 26.0);
  float v2 = lapVessel(vRest.yzx, n0.yzx, 61.0);
  c = mix(vec3(0.42, 0.33, 0.215), vec3(0.285, 0.285, 0.20), smoothstep(-0.4, 0.5, lo.a));
  c = mix(c, vec3(0.50, 0.25, 0.17), 0.62 * smoothstep(-0.25, 0.6, mid.a * 0.6 + lapNoise(mm * 0.075 + 2.0).a));
  c = mix(c, vec3(0.55, 0.36, 0.17), 0.35 * smoothstep(0.1, 0.6, lapNoise(mm * 0.12 + 9.0).a));
  c = mix(c, vec3(0.36, 0.022, 0.022), 0.85 * smoothstep(0.15, 0.95, v) + 0.40 * v2);
  c *= 0.95 + 0.12 * hi.a;
  lapGrad = lo.xyz * 0.05 + mid.xyz * 0.05 + hi.xyz * 0.035 + fine.xyz * 0.02;
  lapFilm = mid.xyz * 0.055 + hi.xyz * 0.05;
  lapRough = 0.42;
  lapWet = 1.0;
  lapThin = 0.55;
  lapUnder = vec3(0.66, 0.24, 0.09);
#elif KIND == 2 /* stomach and bowel serosa */
  float v = lapVessel(vRest, n0, 17.0);
  float v2 = lapVessel(vRest.zxy, n0.zxy, 52.0);
  c = mix(vec3(0.52, 0.205, 0.145), vec3(0.61, 0.30, 0.205), smoothstep(-0.4, 0.5, lo.a + 0.3 * mid.a));
  c = mix(c, vec3(0.50, 0.050, 0.045), 0.72 * smoothstep(0.12, 0.95, v) + 0.30 * v2);
  c *= 0.95 + 0.10 * hi.a;
  lapGrad = lo.xyz * 0.07 + mid.xyz * 0.07 + hi.xyz * 0.03 + fine.xyz * 0.015;
  lapFilm = mid.xyz * 0.05 + hi.xyz * 0.04;
  lapRough = 0.44;
  lapWet = 0.95;
  lapThin = 0.5;
  lapUnder = vec3(0.78, 0.20, 0.12);
#elif KIND == 3 /* fat and areolar tissue */
  float v = lapVessel(vRest, n0, 33.0);
  vec4 lob = lapNoise(mm * 0.33 + mid.xyz * 0.22);
  vec4 lob2 = lapNoise(mm * 0.71 + lob.xyz * 0.12 + 1.7);
  float groove = smoothstep(0.0, 0.32, abs(lob.a)) * (0.55 + 0.45 * smoothstep(0.0, 0.3, abs(lob2.a)));
  c = mix(vec3(0.46, 0.145, 0.045), vec3(0.66, 0.36, 0.115), groove);
  c = mix(c, vec3(0.70, 0.45, 0.20), 0.45 * smoothstep(0.0, 0.7, lo.a + 0.3 * hi.a));
  c = mix(c, vec3(0.56, 0.19, 0.115), 0.62 * smoothstep(-0.05, 0.6, lapNoise(mm * 0.11 + 4.0).a));
  c = mix(c, vec3(0.42, 0.022, 0.018), 0.8 * smoothstep(0.2, 0.95, v));
  /* where it is worn thin it turns to pale, stranded areolar tissue */
  float thin = clamp(vField.z, 0.0, 1.0);
  c = mix(c, vec3(0.50, 0.165, 0.115), 0.82 * thin);
  float strand = lapNoise(vec3(mm.x * 0.45, mm.y * 1.1, mm.z * 0.6)).a;
  c = mix(c, vec3(0.70, 0.42, 0.30), thin * smoothstep(0.05, 0.6, strand) * 0.5);
  vec3 lumps = sign(lob.a) * lob.xyz * 0.20 * smoothstep(0.0, 0.10, abs(lob.a)) + sign(lob2.a) * lob2.xyz * 0.085 * smoothstep(0.0, 0.12, abs(lob2.a));
  lapGrad = lumps * (1.0 - 0.6 * thin) + hi.xyz * 0.035 + fine.xyz * (0.012 + 0.03 * thin);
  lapFilm = lumps * 0.8 + hi.xyz * 0.12 + fine.xyz * 0.06;
  lapRough = 0.40;
  lapWet = 0.9 - 0.62 * thin;
  lapThin = 0.7;
  lapUnder = vec3(0.85, 0.27, 0.05);
#elif KIND == 4 /* parietal peritoneum over muscle */
  float v = lapVessel(vRest, n0, 7.0);
  float v2 = lapVessel(vRest.yzx, n0.yzx, 19.0);
  float fibre = lapNoise(vec3(mm.x * 0.02, mm.y * 0.30, mm.z * 0.06)).a;
  c = mix(vec3(0.50, 0.17, 0.12), vec3(0.62, 0.28, 0.20), smoothstep(-0.4, 0.5, fibre + 0.4 * lo.a));
  c = mix(c, vec3(0.74, 0.50, 0.30), 0.35 * smoothstep(0.1, 0.6, lapNoise(mm * 0.03 + 2.0).a));
  c = mix(c, vec3(0.34, 0.035, 0.04), 0.6 * smoothstep(0.15, 0.95, v) + 0.25 * v2);
  lapGrad = lo.xyz * 0.08 + mid.xyz * 0.05 + hi.xyz * 0.02;
  lapFilm = mid.xyz * 0.05 + hi.xyz * 0.03;
  lapRough = 0.5;
  lapWet = 0.8;
  lapThin = 0.4;
#elif KIND == 5 /* cystic plate: white fibrous sheet */
  float strand = lapNoise(vec3(mm.x * 0.5, mm.y * 1.6, mm.z * 0.4)).a;
  c = mix(vec3(0.62, 0.42, 0.34), vec3(0.84, 0.74, 0.64), smoothstep(-0.3, 0.4, strand));
  lapGrad = hi.xyz * 0.10 + fine.xyz * 0.05;
  lapFilm = hi.xyz * 0.05;
  lapRough = 0.45;
  lapWet = 0.8;
#elif KIND == 6 /* a duct: pale, faintly green, bile behind a thin wall */
  float v = lapVessel(vRest, n0, 70.0);
  c = mix(vec3(0.50, 0.36, 0.18), vec3(0.62, 0.47, 0.29), smoothstep(-0.3, 0.5, mid.a + 0.5 * hi.a));
  c = mix(c, vec3(0.34, 0.36, 0.13), 0.38 * smoothstep(-0.2, 0.6, lo.a));
  c = mix(c, vec3(0.55, 0.07, 0.05), 0.65 * smoothstep(0.15, 0.95, v));
  lapGrad = hi.xyz * 0.07 + fine.xyz * 0.04;
  lapFilm = hi.xyz * 0.06;
  lapRough = 0.40;
  lapWet = 1.0;
  lapThin = 0.7;
  lapUnder = vec3(0.62, 0.42, 0.12);
#elif KIND == 7 /* an artery: pink-white coat, red beneath */
  c = mix(vec3(0.50, 0.085, 0.060), vec3(0.60, 0.235, 0.17), smoothstep(-0.2, 0.6, mid.a + 0.5 * hi.a));
  lapGrad = hi.xyz * 0.05 + fine.xyz * 0.04;
  lapFilm = hi.xyz * 0.05;
  lapRough = 0.36;
  lapWet = 1.0;
  lapThin = 0.6;
  lapUnder = vec3(0.85, 0.10, 0.05);
#else /* a vein: blue-grey, thin-walled */
  c = mix(vec3(0.20, 0.12, 0.20), vec3(0.36, 0.24, 0.32), smoothstep(-0.3, 0.6, mid.a + 0.4 * hi.a));
  lapGrad = hi.xyz * 0.05;
  lapFilm = hi.xyz * 0.05;
  lapRough = 0.36;
  lapWet = 1.0;
#endif
#if KIND == 0 || KIND == 3
  /* the film is broken: here a sheen, there nearly dry */
  lapWet *= 0.22 + 0.78 * smoothstep(-0.15, 0.55, mid.a * 0.6 + lapNoise(mm * 0.13 + 7.0).a);
#endif
  /* fluid lies below where it comes from, in the hollows, and runs down in streaks */
  vec4 f = lapNoise(mm * 0.10 + 3.0);
  for (int i = 0; i < 2; i++) {
    vec4 src = i == 0 ? uBlood : uBile;
    if (src.w <= 0.001) continue;
    vec3 d = vPatient - src.xyz;
    float fall = dot(d, uDown);
    float side = length(d - uDown * fall);
    float spread = src.w * (0.0075 + 0.85 * max(fall, 0.0)) * (1.0 + 0.9 * f.a + 0.5 * mid.a);
    float m = (1.0 - smoothstep(spread * 0.75, spread, side)) * smoothstep(-0.0035, 0.001, fall) * (1.0 - smoothstep(0.045, 0.065, fall));
    float deep = smoothstep(0.0, 0.7, 1.0 - side / max(spread, 1e-4));
    vec3 fluid = i == 0 ? mix(vec3(0.235, 0.010, 0.008), vec3(0.085, 0.002, 0.002), deep) : mix(vec3(0.33, 0.21, 0.02), vec3(0.14, 0.12, 0.01), deep);
    float cover = m * (i == 0 ? 0.96 : 0.72);
    c = mix(c, fluid, cover);
    lapGrad *= 1.0 - 0.85 * m;
    lapFilm = mix(lapFilm, mid.xyz * 0.07 + hi.xyz * 0.09, m);
    lapRough = mix(lapRough, 0.34, m);
    lapWet = mix(lapWet, 0.42, m);
    lapThin *= 1.0 - 0.8 * m;
  }
  return c;
}
`;

/** A tissue material bound to the field's and the motion's uniforms. */
export function tissueMaterial(kind: TissueKind, field: FieldUniforms, motion: MotionUniforms, o: { mob?: number; along?: number; attributes?: boolean; tint?: readonly [number, number, number]; side?: Side; opacity?: number; dull?: boolean } = {}): MeshPhysicalMaterial {
  // dead tissue has no shine on it: it is dry and it does not glisten
  const mat = new MeshPhysicalMaterial({ color: new Color(1, 1, 1), roughness: o.dull ? 0.92 : 0.5, metalness: 0, clearcoat: o.dull ? 0.04 : 1, clearcoatRoughness: o.dull ? 0.8 : 0.13, ior: 1.38, side: o.side ?? DoubleSide, transparent: (o.opacity ?? 1) < 1, opacity: o.opacity ?? 1 });
  mat.envMapIntensity = 0.25;
  const own = { uMob: { value: { x: o.mob ?? 0, y: o.along ?? -1 } }, uGlow: { value: 0 }, uTint: { value: new Vector3(...(o.tint ?? [1, 1, 1])) }, uSeed: { value: new Vector3(KIND_ID[kind] * 7.3, KIND_ID[kind] * 3.1, 0) } };
  mat.userData.own = own;
  const withDefines = mat as MeshPhysicalMaterial & { defines: Record<string, unknown> };
  withDefines.defines = { ...withDefines.defines, KIND: KIND_ID[kind], ...(o.attributes ? { HAS_FIELD: "" } : {}) };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, field, motion, own);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX_HEAD}`)
      .replace("#include <beginnormal_vertex>", VERTEX_NORMAL)
      .replace("#include <begin_vertex>", "vec3 transformed = position + lapD;\n#if KIND == 7\ntransformed += objectNormal * uBeat * 0.00022;\n#endif\nvPatient = transformed;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAGMENT_HEAD}`)
      .replace("#include <color_fragment>", "diffuseColor.rgb = lapColour() * uTint;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = lapRough;")
      .replace("#include <normal_fragment_maps>", `
        vec3 lapN = normal;
        {
          vec3 g = (viewMatrix * vec4(lapGrad, 0.0)).xyz * faceDirection;
          normal = normalize(lapN - (g - lapN * dot(g, lapN)));
        }`)
      .replace("#include <clearcoat_normal_fragment_begin>", `
        vec3 clearcoatNormal;
        {
          vec3 g = (viewMatrix * vec4(lapFilm, 0.0)).xyz * faceDirection;
          clearcoatNormal = normalize(lapN - (g - lapN * dot(g, lapN)));
        }`)
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\nmaterial.clearcoat = lapWet;")
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        {
          /* light carried under the surface: softens the terminator and comes back in the tissue's own colour */
          vec3 L = (viewMatrix * vec4(uLamp - vPatient, 0.0)).xyz;
          float dl = length(L);
          float ndl = dot(L / dl, normal);
          float carried = max(0.0, (ndl + 0.55) / 1.55) - max(ndl, 0.0) * 0.8;
          #if NUM_SPOT_LIGHTS > 0
          reflectedLight.directDiffuse += lapUnder * diffuseColor.rgb * spotLights[0].color * (carried * lapThin * RECIPROCAL_PI * 1.5 * pow(max(dl, 0.01), -spotLights[0].decay));
          #endif
        }
        totalEmissiveRadiance += uGlow * vec3(0.10, 0.42, 0.34) * (0.35 + 0.65 * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0));`);
  };
  mat.customProgramCacheKey = () => `lap-${kind}-${o.attributes ? 1 : 0}`;
  return mat;
}

/** The shadow a moving tissue throws: its depth, displaced the same way. */
export function tissueShadow(motion: MotionUniforms, o: { mob?: number; along?: number; attributes?: boolean } = {}): MeshDepthMaterial {
  const mat = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, motion, { uMob: { value: { x: o.mob ?? 0, y: o.along ?? -1 } } });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${o.attributes ? "attribute vec3 aField;" : ""}\nuniform vec2 uMob;\n${DEFORM_GLSL}`)
      .replace("#include <begin_vertex>", `vec3 transformed = position + lapMove(position, ${o.attributes ? "aField.x, aField.y" : "uMob.x, uMob.y"});`);
  };
  mat.customProgramCacheKey = () => `lap-shadow-${o.attributes ? 1 : 0}`;
  return mat;
}

/** Set a tissue material's highlight (0–1). */
export function setGlow(mat: MeshPhysicalMaterial, glow: number): void {
  const own = mat.userData.own as { uGlow: IUniform<number> } | undefined;
  if (own) own.uGlow.value = glow;
}
