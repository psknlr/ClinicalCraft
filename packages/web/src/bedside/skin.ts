/**
 * Living skin: a physical material whose colour, relief, sweat and shine are worked out per pixel from where on
 * the body the pixel is — an address that is the same for everybody (`canon`: the mesh's own rest coordinates,
 * decimetres), so a bruise "on the right flank" is one place whatever the patient's build. What a case's findings
 * say can be seen is laid on with `Sign`s: the picture of a finding the case records, never one of its own. The
 * same address moves the surface: breathing, a swelling, a hand pressing.
 */
import { Color, MeshPhysicalMaterial, ShaderChunk, Vector3, Vector4, type Data3DTexture, type IUniform, type Texture } from "three";

/** What a sign looks like. `lump` raises the surface without a colour of its own. */
export const SIGN_KINDS = ["bruise", "redness", "rash", "purpura", "wheals", "wound", "ulcer", "necrosis", "pigment", "mottling", "blisters", "scar", "pallor", "crust", "lump", "spiders", "yellow", "puncture", "striae", "blue", "veins", "scaling"] as const;
export type SignKind = (typeof SIGN_KINDS)[number];

/** One visible sign on the skin. */
export interface SkinSign {
  kind: SignKind;
  /** Middle and half-sizes (canonical decimetres). */
  at: readonly [number, number, number];
  size: readonly [number, number, number];
  /** 0–1. */
  strength: number;
  /** How far the surface is raised (m; negative: sunken). */
  raised?: number;
  /** The way a wound or a scar runs. */
  along?: readonly [number, number, number];
}

export const MAX_SIGNS = 14;
export const MAX_PRESS = 2;

/** Uniforms shared by the skin, the gown over it and anything stuck to it. */
export interface BodyUniforms {
  uNoise: IUniform<Data3DTexture | null>;
  uVessels: IUniform<Texture | null>;
  uTime: IUniform<number>;
  /** Chest and belly out by breathing (0–1), the depth of a breath (m), and the hollows drawn in by a hard breath (0–1). */
  uBreath: IUniform<number>;
  uDepth: IUniform<number>;
  uDraw: IUniform<number>;
  /** The belly distended (m). */
  uBelly: IUniform<number>;
  /** A pulse seen at the neck (0–1 now). */
  uBeat: IUniform<number>;
  /** Hands pressing: where (canonical) and how deep (m). */
  uPress: IUniform<Vector4[]>;
  uSignAt: IUniform<Vector4[]>;
  uSignSize: IUniform<Vector4[]>;
  uSignAlong: IUniform<Vector4[]>;
}

export function bodyUniforms(): BodyUniforms {
  const list = (n: number): Vector4[] => Array.from({ length: n }, () => new Vector4(0, 0, 0, 0));
  return {
    uNoise: { value: null },
    uVessels: { value: null },
    uTime: { value: 0 },
    uBreath: { value: 0 },
    uDepth: { value: 0.006 },
    uDraw: { value: 0 },
    uBelly: { value: 0 },
    uBeat: { value: 0 },
    uPress: { value: list(MAX_PRESS) },
    uSignAt: { value: Array.from({ length: MAX_SIGNS }, () => new Vector4(0, 0, 0, -1)) },
    uSignSize: { value: list(MAX_SIGNS) },
    uSignAlong: { value: list(MAX_SIGNS) },
  };
}

/** Put the signs on the body. */
export function setSigns(u: BodyUniforms, signs: readonly SkinSign[]): void {
  for (let i = 0; i < MAX_SIGNS; i++) {
    const s = signs[i];
    if (!s) {
      u.uSignAt.value[i]!.set(0, 0, 0, -1);
      u.uSignSize.value[i]!.set(1, 1, 1, 0);
      continue;
    }
    u.uSignAt.value[i]!.set(s.at[0], s.at[1], s.at[2], SIGN_KINDS.indexOf(s.kind));
    u.uSignSize.value[i]!.set(s.size[0], s.size[1], s.size[2], s.strength);
    const a = new Vector3(...(s.along ?? [0, 1, 0])).normalize();
    u.uSignAlong.value[i]!.set(a.x, a.y, a.z, s.raised ?? 0);
  }
}

/** How the surface moves (GLSL): `canon` is the address, `n` the normal at rest; metres. */
export const MOVE_GLSL = /* glsl */ `
uniform float uBreath;
uniform float uDepth;
uniform float uDraw;
uniform float uBelly;
uniform float uBeat;
uniform vec4 uPress[${MAX_PRESS}];
uniform vec4 uSignAt[${MAX_SIGNS}];
uniform vec4 uSignSize[${MAX_SIGNS}];
uniform vec4 uSignAlong[${MAX_SIGNS}];
vec3 bodyMove(vec3 c, vec3 n) {
  float front = smoothstep(-0.2, 0.9, c.z);
  float trunk = 1.0 - smoothstep(1.35, 2.1, abs(c.x));
  float chest = trunk * smoothstep(2.6, 3.6, c.y) * (1.0 - smoothstep(4.9, 5.7, c.y));
  float belly = trunk * smoothstep(0.6, 1.5, c.y) * (1.0 - smoothstep(2.6, 3.5, c.y)) * front;
  vec3 d = vec3(0.0, 0.0, uDepth * uBreath * (chest * front + belly * 0.75));
  d += vec3(sign(c.x) * uDepth * 0.35 * uBreath * chest * smoothstep(0.5, 1.2, abs(c.x)), uDepth * 0.25 * uBreath * chest, 0.0);
  /* a hard breath draws the hollow above the breastbone, the ribs' spaces and the pit of the stomach in */
  float notch = exp(-dot(c - vec3(0.0, 5.62, 0.75), c - vec3(0.0, 5.62, 0.75)) * 22.0);
  float ribs = chest * front * smoothstep(0.25, 0.7, abs(c.x)) * (0.5 + 0.5 * sin(c.y * 19.0 - abs(c.x) * 5.0));
  float pit = exp(-dot((c - vec3(0.0, 3.05, 1.45)) * vec3(1.6, 1.6, 0.6), (c - vec3(0.0, 3.05, 1.45)) * vec3(1.6, 1.6, 0.6)) * 3.0);
  d -= n * uDraw * uBreath * (notch * 0.010 + ribs * 0.0042 + pit * 0.009);
  /* a distended belly stands up as one dome */
  float dome = (1.0 - smoothstep(0.0, 1.0, length((c.xy - vec2(0.0, 1.75)) / vec2(1.55, 1.6)))) * smoothstep(0.1, 0.9, c.z);
  d += vec3(0.0, 0.0, uBelly * dome * (2.0 - dome));
  /* the neck's pulse */
  float carotid = exp(-dot((c - vec3(sign(c.x) * 0.36, 6.05, 0.75)) * vec3(3.4, 1.4, 1.6), (c - vec3(sign(c.x) * 0.36, 6.05, 0.75)) * vec3(3.4, 1.4, 1.6)) * 3.0);
  d += n * uBeat * carotid * 0.0011;
  for (int i = 0; i < ${MAX_SIGNS}; i++) {
    if (uSignAt[i].w < 0.0 || uSignAlong[i].w == 0.0) continue;
    float r = length((c - uSignAt[i].xyz) / uSignSize[i].xyz);
    d += n * uSignAlong[i].w * (1.0 - smoothstep(0.0, 1.0, r)) ;
  }
  for (int i = 0; i < ${MAX_PRESS}; i++) {
    float r = length(c - uPress[i].xyz);
    d -= n * uPress[i].w * (exp(-r * r * 11.0) - 0.16 * exp(-(r - 0.55) * (r - 0.55) * 9.0));
  }
  return d;
}
`;

const VERTEX_HEAD = /* glsl */ `
attribute vec3 canon;
attribute vec4 zone; /* lips, nails, scalp, palms and soles */
varying vec3 vCanon;
varying vec4 vZone;
varying vec3 vRestN;
${MOVE_GLSL}
`;

const FRAGMENT_HEAD = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
uniform sampler2D uVessels;
uniform vec4 uSignAt[${MAX_SIGNS}];
uniform vec4 uSignSize[${MAX_SIGNS}];
uniform vec4 uSignAlong[${MAX_SIGNS}];
uniform float uTime;
uniform vec3 uTone;
uniform vec3 uHair;
uniform vec4 uBlood;  /* pallor, flush, blue, yellow */
uniform vec4 uAge;    /* 0 child … 1 old, beard shadow, sweat, scalp hair */
varying vec3 vCanon;
varying vec4 vZone;
varying vec3 vRestN;
vec3 skinBump;
float skinRough;
float skinSweat;
vec4 noiseAt(vec3 mm) { return texture(uNoise, mm / 8.0); }
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 hash33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
/* nearest of a scatter of spots (x: distance in cells, y: a number of its own) */
vec2 spots(vec3 p, float fill) {
  vec3 i = floor(p), f = fract(p);
  vec2 best = vec2(9.0, 0.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 h = hash33(i + g);
    if (h.x > fill) continue;
    float d = length(g + h - f);
    if (d < best.x) best = vec2(d, h.y);
  }
  return best;
}
/* the same, with the way to its middle (w: a number of its own) */
vec4 spotWay(vec3 p, float fill) {
  vec3 i = floor(p), f = fract(p);
  vec4 best = vec4(9.0, 0.0, 0.0, 0.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 h = hash33(i + g);
    if (h.x > fill) continue;
    vec3 to = g + h - f;
    if (dot(to, to) < dot(best.xyz, best.xyz)) best = vec4(to, h.y);
  }
  return best;
}
/* the red of the lips, inside its own line: a bow above, a curve below, running out at the corners */
float lipAt(vec3 c) {
  float x = abs(c.x) / 0.285;
  if (c.z < 1.30 || x > 1.06 || abs(c.y - 6.61) > 0.2) return 0.0;
  float t = sqrt(max(0.0, 1.0 - x * x));
  float up = 6.612 + 0.112 * pow(max(0.0, 1.0 - x), 0.62) * (1.0 - 0.20 * exp(-pow(c.x / 0.040, 2.0)));
  float low = 6.608 - 0.112 * t * (0.72 + 0.28 * t);
  float w = 0.013 + 0.006 * x;
  return smoothstep(-w, w * 0.6, up - c.y) * smoothstep(-w * 1.3, w, c.y - low) * smoothstep(1.06, 0.93, x);
}
/* the brow under its hairs */
uniform vec3 uBrow; /* how full, how grey */
float browAt(vec3 c) {
  float t = (abs(c.x) - 0.12) / 0.44;
  if (t < -0.1 || t > 1.1 || c.z < 0.85) return 0.0;
  float mid = 7.468 + 0.070 * sin(min(1.0, max(0.0, t) * 1.2) * 1.75) - 0.055 * t * t;
  float half1 = 0.058 * (0.45 + 0.55 * uBrow.x) * (1.0 - 0.62 * t);
  return smoothstep(half1, half1 * 0.2, abs(c.y - mid)) * smoothstep(-0.06, 0.16, t) * smoothstep(1.08, 0.75, t);
}
vec3 skinColour() {
  vec3 mm = vCanon * 100.0;
  vec3 c = vCanon;
  float lips = lipAt(c), lid = max(0.0, -vZone.y);
  vec4 broad = noiseAt(mm * 0.022);
  vec4 mid = noiseAt(mm * 0.085 + 3.0);
  vec4 small = noiseAt(mm * 0.34 + mid.xyz * 0.3);
  vec4 fine = noiseAt(mm * 1.15);
  vec4 pore = noiseAt(mm * 2.7);
  float ax = abs(c.x);
  /* where the blood lies near the surface */
  float cheek = exp(-dot((vec3(ax, c.y, c.z) - vec3(0.42, 6.95, 1.22)) * vec3(2.6, 3.0, 1.6), (vec3(ax, c.y, c.z) - vec3(0.42, 6.95, 1.22)) * vec3(2.6, 3.0, 1.6)));
  float nose = exp(-dot((c - vec3(0.0, 6.95, 1.66)) * vec3(4.2, 4.0, 3.0), (c - vec3(0.0, 6.95, 1.66)) * vec3(4.2, 4.0, 3.0)));
  float ear = smoothstep(0.72, 0.82, ax) * smoothstep(6.7, 6.85, c.y) * (1.0 - smoothstep(7.6, 7.8, c.y));
  float eyeRim = exp(-pow(length((vec2(ax, c.y) - vec2(0.32, 7.26)) * vec2(1.0, 1.35)) - 0.17, 2.0) * 260.0) * smoothstep(0.95, 1.1, c.z);
  float chinRed = exp(-dot((c - vec3(0.0, 6.27, 1.45)) * 3.2, (c - vec3(0.0, 6.27, 1.45)) * 3.2)) * 0.5;
  float hand = smoothstep(2.5, 2.1, c.y) * smoothstep(3.7, 4.0, ax);
  float blood = 0.24 + 0.16 * broad.a + 0.15 * mid.a + 0.07 * small.a;
  blood += 0.42 * cheek + 0.42 * nose + 0.5 * ear + 0.42 * eyeRim + chinRed * 0.5 + 0.26 * hand + 0.34 * vZone.w;
  float knuckle = hand * smoothstep(0.1, 0.5, mid.a + 0.3);
  blood += 0.16 * knuckle;
  blood += uBlood.y * (0.35 + 0.85 * cheek + 0.4 * nose);
  blood *= 1.0 - 0.8 * uBlood.x;
  vec3 col = uTone * (0.97 + 0.10 * broad.a + 0.06 * mid.a + 0.035 * fine.a);
  /* pigment is uneven, more so with the years */
  float mel = smoothstep(0.15, 0.75, mid.a * 0.7 + small.a * 0.55) * (0.10 + 0.22 * uAge.x);
  vec2 ageSpot = uAge.x > 0.55 ? spots(mm * 0.085, 0.16) : vec2(9.0, 0.0);
  mel += (uAge.x - 0.5) * 1.1 * (1.0 - smoothstep(0.10, 0.24 + 0.12 * ageSpot.y, ageSpot.x)) * step(0.55, uAge.x);
  vec2 mole = spots(mm * 0.034, 0.055);
  mel += 0.75 * (1.0 - smoothstep(0.018, 0.030, mole.x));
  col *= mix(vec3(1.0), vec3(0.58, 0.43, 0.34), clamp(mel, 0.0, 1.0));
  col *= mix(vec3(1.06, 1.055, 1.04), vec3(1.00, 0.70, 0.66), clamp(blood, 0.0, 1.0));
  /* old skin is thinner and paler, its colour less even and less warm */
  col = mix(col, vec3(dot(col, vec3(0.35, 0.50, 0.15))) * vec3(1.10, 1.0, 0.90), 0.34 * uAge.x * uAge.x);
  /* the hollow of the eye is darker and bluer */
  float socket = exp(-pow(length((vec2(ax, c.y) - vec2(0.33, 7.17)) * vec2(0.8, 1.5)), 2.0) * 26.0) * smoothstep(0.9, 1.15, c.z);
  col *= mix(vec3(1.0), vec3(0.80, 0.72, 0.74), socket * (0.35 + 0.35 * uAge.x));
  /* veins of the forearm and the back of the hand */
  float arm = smoothstep(2.4, 2.7, ax) * smoothstep(5.0, 4.4, c.y);
  float vein = texture2D(uVessels, vec2(dot(c, vec3(0.45, -0.45, 0.35)) * 0.23, dot(c, vec3(0.1, 0.45, 0.8)) * 0.30)).r;
  col *= mix(vec3(1.0), vec3(0.80, 0.93, 0.95), arm * smoothstep(0.25, 0.9, vein) * 0.55);
  /* lips, nails, the shadow of a beard, the scalp under the hair */
  vec3 lip = uTone * mix(vec3(0.94, 0.58, 0.57), vec3(0.86, 0.72, 0.70), uBlood.x * 0.85);
  lip *= mix(1.0, 0.86, smoothstep(6.60, 6.64, c.y));
  lip *= 0.92 + 0.22 * noiseAt(vec3(mm.x * 1.5, mm.y * 0.3, mm.z * 0.3)).a;
  col = mix(col, lip, lips);
  vec3 nail = uTone * mix(vec3(1.08, 0.80, 0.76), vec3(1.02, 0.96, 0.92), uBlood.x);
  col = mix(col, nail, max(0.0, vZone.y));
  float beard = smoothstep(7.0, 6.75, c.y + 0.35 * max(0.0, ax - 0.3) * -1.0) * smoothstep(5.9, 6.25, c.y) * smoothstep(0.35, 0.75, c.z) * (1.0 - lips);
  float lipHair = exp(-pow((c.y - 6.80) * 9.0, 2.0)) * smoothstep(0.42, 0.3, ax) * smoothstep(1.2, 1.35, c.z);
  float stub = smoothstep(0.05, 0.5, pore.a + 0.25);
  col *= mix(vec3(1.0), vec3(0.66, 0.67, 0.70), uAge.y * clamp(beard * 0.8 + lipHair, 0.0, 1.0) * (0.35 + 0.65 * stub));
  col = mix(col, uHair * 0.7 + uTone * 0.12, vZone.z * uAge.w);
  /* the brow's shade, and the dark wet edge of the lids */
  col = mix(col, mix(uHair, uTone * 0.55, 0.45 + 0.4 * uAge.x * uAge.x), browAt(c) * (0.26 + 0.24 * uBrow.x) * (1.0 - 0.6 * uBrow.y));
  col *= mix(vec3(1.0), vec3(0.30, 0.17, 0.15), smoothstep(0.30, 0.95, lid) * (c.y > 7.262 ? 1.0 : 0.42));
  /* where little light gets in: nostrils, the line between the lips, the wings of the nose */
  float nostril = exp(-dot((vec3(ax, c.y, c.z) - vec3(0.095, 6.862, 1.50)) * vec3(16.0, 20.0, 7.0), (vec3(ax, c.y, c.z) - vec3(0.095, 6.862, 1.50)) * vec3(16.0, 20.0, 7.0)));
  col *= 1.0 - 0.80 * nostril;
  float line = exp(-pow((c.y - 6.611) / 0.011, 2.0)) * smoothstep(0.31, 0.26, ax) * smoothstep(1.25, 1.36, c.z);
  col *= mix(vec3(1.0), vec3(0.42, 0.24, 0.24), line * 0.75);
  float wing = exp(-pow(length((vec2(ax, c.y) - vec2(0.205, 6.92)) * vec2(1.6, 0.9)) / 0.055, 2.0)) * smoothstep(1.25, 1.35, c.z);
  col *= mix(vec3(1.0), vec3(0.78, 0.62, 0.58), wing);
  /* blue lips and fingertips, blue all over; yellow */
  float tips = clamp(lips + max(0.0, vZone.y) + 0.75 * smoothstep(1.95, 1.65, c.y) * smoothstep(3.8, 4.0, ax) + 0.4 * ear + 0.35 * nose, 0.0, 1.0);
  col *= mix(vec3(1.0), vec3(0.66, 0.70, 0.90), clamp(uBlood.z * (0.22 + 0.95 * tips), 0.0, 1.0));
  col *= mix(vec3(1.0), vec3(1.02, 0.90, 0.46), uBlood.w * 0.85);
  skinRough = mix(0.50, 0.44, nose + cheek * 0.4) + 0.05 * fine.a;
  skinRough = mix(skinRough, 0.36, lips);
  skinRough = mix(skinRough, 0.25, max(0.0, vZone.y));
  float oily = exp(-dot((c - vec3(0.0, 7.5, 1.35)) * vec3(1.3, 1.6, 1.0), (c - vec3(0.0, 7.5, 1.35)) * vec3(1.3, 1.6, 1.0))) + nose;
  skinRough -= 0.06 * oily;
  /* pores, fine furrows, creases */
  float face = smoothstep(6.0, 6.3, c.y);
  skinBump = pore.xyz * mix(0.030, 0.060, face) + fine.xyz * mix(0.022, 0.035, face) + small.xyz * (0.010 + 0.030 * uAge.x) + mid.xyz * 0.012;
  vec4 crease = noiseAt(vec3(mm.x * 0.12, mm.y * 0.55, mm.z * 0.2));
  skinBump += crease.xyz * vec3(0.2, 1.0, 0.3) * uAge.x * uAge.x * 0.075;
  skinBump *= 1.0 - 0.9 * max(0.0, vZone.y);
  skinBump += noiseAt(vec3(mm.x * 1.5, mm.y * 0.3, mm.z * 0.3)).xyz * vec3(0.16, 0.02, 0.02) * lips;
  skinSweat = uAge.z * (0.35 + 0.65 * clamp(oily + face * 0.4, 0.0, 1.0));
  /* what the findings say can be seen */
  for (int i = 0; i < ${MAX_SIGNS}; i++) {
    int kind = int(uSignAt[i].w + 0.5);
    if (uSignAt[i].w < -0.5) continue;
    vec3 o = c - uSignAt[i].xyz;
    vec3 q = o / uSignSize[i].xyz;
    float r = length(q) + 0.30 * mid.a + 0.14 * small.a;
    float k = uSignSize[i].w;
    if (length(q) > 1.7) continue;
    float in1 = 1.0 - smoothstep(0.72, 1.02, r);
    if (kind == 0) { /* bruise: wine-dark in the middle, green and yellow at the rim */
      float core = (1.0 - smoothstep(0.15, 0.85, r + 0.25 * broad.a)) ;
      vec3 b = mix(mix(vec3(0.90, 0.82, 0.60), vec3(0.72, 0.42, 0.50), smoothstep(-0.35, 0.25, mid.a + 0.3 * broad.a)), vec3(0.50, 0.26, 0.42), core);
      b = mix(b, vec3(0.28, 0.15, 0.27), core * smoothstep(-0.1, 0.5, mid.a + 0.4 * small.a));
      col *= mix(vec3(1.0), b, in1 * k);
    } else if (kind == 1) { /* redness */
      float soft = 1.0 - smoothstep(0.35, 1.05, r);
      col *= mix(vec3(1.0), vec3(1.06, 0.50, 0.44), soft * k * (0.8 + 0.3 * mid.a));
    } else if (kind == 2) { /* flat and raised red spots */
      vec2 s = spots(mm * 0.16, 0.62);
      float m = (1.0 - smoothstep(0.22, 0.42 + 0.12 * s.y, s.x + 0.12 * small.a)) * (1.0 - smoothstep(0.8, 1.15, r));
      col *= mix(vec3(1.0), vec3(1.0, 0.46, 0.42), m * k);
      skinBump += (small.xyz + fine.xyz) * 0.10 * m * k;
    } else if (kind == 3) { /* purpura: pinpoint and larger, deep red to purple */
      vec2 s = spots(mm * 0.42, 0.5), s2 = spots(mm * 0.12 + 7.0, 0.28);
      float m = max(1.0 - smoothstep(0.12, 0.24, s.x), (1.0 - smoothstep(0.2, 0.38, s2.x + 0.1 * small.a)) * 0.9) * (1.0 - smoothstep(0.8, 1.15, r));
      col *= mix(vec3(1.0), vec3(0.52, 0.18, 0.24), m * k);
    } else if (kind == 4) { /* wheals: raised, pale in the middle, red round */
      vec2 s = spots(mm * 0.055, 0.6);
      float d = s.x + 0.16 * mid.a + 0.05 * small.a;
      float m = 1.0 - smoothstep(0.8, 1.15, r);
      float up = 1.0 - smoothstep(0.30, 0.40, d);
      col *= mix(vec3(1.0), vec3(1.05, 0.52, 0.48), m * k * (1.0 - smoothstep(0.36, 0.62, d)));
      col = mix(col, uTone * vec3(1.08, 0.86, 0.80), m * k * up * 0.62);
      skinBump += normalize(mid.xyz + 1e-4) * m * k * 0.35 * smoothstep(0.28, 0.36, d) * (1.0 - smoothstep(0.38, 0.46, d));
    } else if (kind == 5 || kind == 11) { /* a closed wound with its stitches; an old scar */
      vec3 ax3 = uSignAlong[i].xyz;
      float s = dot(o, ax3);
      vec3 side = o - ax3 * s;
      side -= vRestN * dot(side, vRestN);
      float w = length(side) + 0.006 * small.a;
      float len = dot(abs(ax3), uSignSize[i].xyz);
      float on = 1.0 - smoothstep(0.96, 1.0, abs(s) / len);
      if (kind == 5) {
        col *= mix(vec3(1.0), vec3(1.06, 0.58, 0.52), on * k * (1.0 - smoothstep(0.02, 0.10, w)));
        col = mix(col, vec3(0.17, 0.018, 0.015), on * k * (1.0 - smoothstep(0.006, 0.014, w)));
        float t = abs(fract(s / 0.085) - 0.5) * 0.085;
        float stitch = on * (1.0 - smoothstep(0.0035, 0.0065, t)) * (1.0 - smoothstep(0.045, 0.052, w));
        col = mix(col, vec3(0.012, 0.014, 0.022), stitch * step(0.3, k));
        skinBump += normalize(side + 1e-5) * on * k * 0.45 * (1.0 - smoothstep(0.0, 0.03, w));
      } else {
        col = mix(col, uTone * vec3(1.10, 0.88, 0.84), on * k * (1.0 - smoothstep(0.016, 0.034, w)) * 0.8);
        skinRough = mix(skinRough, 0.34, on * k * (1.0 - smoothstep(0.016, 0.034, w)));
      }
    } else if (kind == 6) { /* an ulcer: a red, wet floor with yellow slough inside a raised edge */
      float rim = smoothstep(0.62, 0.80, r) * (1.0 - smoothstep(0.86, 1.15, r));
      float floor1 = 1.0 - smoothstep(0.62, 0.74, r);
      col *= mix(vec3(1.0), vec3(1.0, 0.45, 0.42), rim * k);
      vec3 bed = mix(vec3(0.36, 0.045, 0.035), vec3(0.52, 0.38, 0.16), smoothstep(0.0, 0.5, mid.a + 0.5 * small.a));
      col = mix(col, bed, floor1 * k);
      skinBump += (small.xyz + fine.xyz) * 0.35 * floor1 * k;
      skinRough = mix(skinRough, 0.22, floor1 * k);
    } else if (kind == 7) { /* dead tissue: black, dull, a red line round it */
      float dead = 1.0 - smoothstep(0.66, 0.80, r);
      col *= mix(vec3(1.0), vec3(0.95, 0.40, 0.42), (1.0 - smoothstep(0.8, 1.2, r)) * k);
      col = mix(col, vec3(0.022, 0.016, 0.016) + 0.02 * max(0.0, small.a), dead * k);
      skinBump += (small.xyz + fine.xyz) * 0.22 * dead * k;
    } else if (kind == 8) { /* brown pigment */
      col *= mix(vec3(1.0), vec3(0.50, 0.37, 0.29), in1 * k * (0.75 + 0.35 * mid.a));
    } else if (kind == 9) { /* mottling: a purple net */
      float net = 1.0 - smoothstep(0.0, 0.42, abs(noiseAt(mm * 0.042 + 9.0).a + 0.35 * noiseAt(mm * 0.11).a));
      net *= 0.75 + 0.5 * noiseAt(mm * 0.02 + 4.0).a;
      col *= mix(vec3(1.0), vec3(0.66, 0.50, 0.66), (1.0 - smoothstep(0.7, 1.2, r)) * k * (0.22 + 0.72 * net));
    } else if (kind == 10) { /* blisters: thin domes full of fluid, each with its own light */
      vec4 s = spotWay(mm * 0.058, 0.62);
      float m = 1.0 - smoothstep(0.75, 1.05, r), wide = 0.26 + 0.14 * s.w, d = length(s.xyz) + 0.03 * small.a;
      float b = (1.0 - smoothstep(wide - 0.035, wide, d)) * m * k;
      col *= mix(vec3(1.0), vec3(1.0, 0.60, 0.55), m * k * (1.0 - smoothstep(wide, wide + 0.22, d)) * 0.8);
      col = mix(col, mix(uTone * vec3(1.10, 0.86, 0.62), col * vec3(1.25, 1.0, 0.95), 0.45), b * 0.8);
      skinBump -= (s.xyz / wide) * b * smoothstep(0.35, 0.95, d / wide) * 1.1;
      skinRough = mix(skinRough, 0.12, b);
    } else if (kind == 12) { col *= mix(vec3(1.0), vec3(1.12, 1.16, 1.14), in1 * k); }
    else if (kind == 13) { /* crusts */
      float m = smoothstep(0.05, 0.35, mid.a + 0.5 * small.a) * in1 * k;
      col = mix(col, mix(vec3(0.30, 0.13, 0.05), vec3(0.50, 0.30, 0.11), smoothstep(-0.2, 0.5, fine.a)), m * 0.85);
      skinBump += (small.xyz * 0.5 + fine.xyz * 0.6) * m;
    } else if (kind == 15) { /* spider naevi */
      vec2 s = spots(mm * 0.045, 0.4);
      vec3 cell = fract(mm * 0.045) - 0.5;
      float legs = smoothstep(0.55, 1.0, abs(sin(atan(cell.y, cell.x) * 4.0 + 6.0 * s.y + 3.0 * mid.a))) * (1.0 - smoothstep(0.05, 0.22, s.x));
      float dot1 = 1.0 - smoothstep(0.018, 0.035, s.x);
      col *= mix(vec3(1.0), vec3(1.0, 0.36, 0.32), clamp(legs * 0.6 + dot1, 0.0, 1.0) * (1.0 - smoothstep(0.8, 1.1, r)) * k);
    } else if (kind == 16) { col *= mix(vec3(1.0), vec3(1.02, 0.90, 0.46), in1 * k); }
    else if (kind == 17) { /* a puncture: one dark point in a faint red ring */
      float d = length(o - vRestN * dot(o, vRestN));
      col *= mix(vec3(1.0), vec3(1.04, 0.60, 0.55), k * (1.0 - smoothstep(0.03, 0.12, d)));
      col = mix(col, vec3(0.16, 0.012, 0.01), k * (1.0 - smoothstep(0.008, 0.014, d)));
    } else if (kind == 18) { /* stretch marks */
      vec3 ax3 = uSignAlong[i].xyz;
      float s = dot(cross(ax3, vRestN), o) * 11.0 + 1.3 * mid.a;
      float m = (1.0 - smoothstep(0.07, 0.2, abs(fract(s) - 0.5))) * smoothstep(-0.1, 0.25, noiseAt(mm * 0.06 + 2.0).a) * in1 * k;
      col *= mix(vec3(1.0), vec3(0.86, 0.50, 0.56), m);
    } else if (kind == 19) { col *= mix(vec3(1.0), vec3(0.60, 0.66, 0.92), in1 * k); }
    else if (kind == 20) { /* full, winding veins under the skin */
      vec3 ax3 = uSignAlong[i].xyz;
      float s = dot(o, ax3), w = dot(cross(ax3, vRestN), o);
      float wind = 0.09 * noiseAt(vec3(s * 9.0, float(i), 1.0)).a + 0.05 * noiseAt(vec3(s * 26.0, float(i), 4.0)).a;
      float d1 = abs(w + wind), d2 = abs(w - 0.30 + wind * 1.7 - 0.25 * s), d3 = abs(w + 0.32 - wind * 1.4 + 0.2 * s);
      float d = min(d1, min(d2, d3));
      float on = (1.0 - smoothstep(0.7, 1.05, r)) * k;
      float v = (1.0 - smoothstep(0.018, 0.045, d)) * on;
      col *= mix(vec3(1.0), vec3(0.62, 0.70, 0.86), v * 0.8);
      float side1 = d == d1 ? sign(w + wind) : d == d2 ? sign(w - 0.30 + wind * 1.7 - 0.25 * s) : sign(w + 0.32 - wind * 1.4 + 0.2 * s);
      skinBump -= cross(ax3, vRestN) * side1 * on * 0.55 * smoothstep(0.0, 0.02, d) * (1.0 - smoothstep(0.025, 0.055, d));
    } else if (kind == 21) { /* dry flakes lifting off */
      float m = smoothstep(-0.05, 0.3, mid.a + 0.6 * small.a) * in1 * k;
      float edge = m * (1.0 - smoothstep(0.02, 0.16, abs(small.a)));
      col = mix(col, uTone * vec3(1.35, 1.32, 1.28), clamp(m * 0.28 + edge * 0.7, 0.0, 0.85));
      skinBump += (small.xyz * 0.5 + fine.xyz * 0.5) * m;
      skinRough = mix(skinRough, 0.85, m);
    }
  }
  return max(col, vec3(0.002));
}
`;

export interface SkinLook {
  /** Colour at rest (sRGB hex). */
  tone: string;
  hair: string;
  /** Years. */
  age: number;
  /** A beard's shadow, 0–1. */
  beard?: number;
  /** Hair on the scalp, 0–1 (0: bald). */
  scalp?: number;
  /** 0–1 each, only where a finding says so. */
  pallor?: number;
  flush?: number;
  cyanosis?: number;
  jaundice?: number;
  sweat?: number;
}

export type SkinMaterial = MeshPhysicalMaterial & { look(l: SkinLook): void; brow(full: number, grey: number): void };

export function skinMaterial(body: BodyUniforms, look: SkinLook): SkinMaterial {
  const m = new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0, clearcoat: 0.62, clearcoatRoughness: 0.3, ior: 1.4, specularIntensity: 0.8 }) as SkinMaterial;
  const mine = { uTone: { value: new Vector3() }, uHair: { value: new Vector3() }, uBlood: { value: new Vector4() }, uAge: { value: new Vector4() }, uBrow: { value: new Vector3(1, 0, 0) } };
  m.brow = (full, grey) => void mine.uBrow.value.set(full, grey, 0);
  m.look = (l) => {
    const t = new Color(l.tone), h = new Color(l.hair);
    mine.uTone.value.set(t.r * 0.84, t.g * 0.90, t.b * 1.06);
    mine.uHair.value.set(h.r, h.g, h.b);
    mine.uBlood.value.set(l.pallor ?? 0, l.flush ?? 0, l.cyanosis ?? 0, l.jaundice ?? 0);
    mine.uAge.value.set(Math.max(0, Math.min(1, (l.age - 12) / 68)), l.beard ?? 0, l.sweat ?? 0, l.scalp ?? 1);
  };
  m.look(look);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, body, mine);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX_HEAD}`)
      .replace("#include <beginnormal_vertex>", `vec3 objectNormal = vec3(normal);
        vCanon = canon; vZone = zone; vRestN = normal;
        vec3 moveBy = bodyMove(canon, normal);
        {
          vec3 t1 = normalize(abs(normal.y) < 0.9 ? cross(normal, vec3(0.0, 1.0, 0.0)) : cross(normal, vec3(1.0, 0.0, 0.0)));
          vec3 t2 = cross(normal, t1);
          vec3 a = t1 * 0.004 + bodyMove(canon + t1 * 0.04, normal) - moveBy;
          vec3 b = t2 * 0.004 + bodyMove(canon + t2 * 0.04, normal) - moveBy;
          objectNormal = normalize(cross(a, b));
        }`)
      .replace("#include <begin_vertex>", "vec3 transformed = position + moveBy;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAGMENT_HEAD}`)
      .replace("#include <color_fragment>", "diffuseColor.rgb = skinColour();")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(skinRough, 0.12, 0.9);")
      .replace("#include <normal_fragment_maps>", `
        vec3 smoothN = normal;
        {
          vec3 g = (viewMatrix * vec4(skinBump, 0.0)).xyz;
          normal = normalize(smoothN - (g - smoothN * dot(g, smoothN)));
        }`)
      .replace("#include <clearcoat_normal_fragment_begin>", `
        vec3 clearcoatNormal;
        {
          /* wet skin: a smooth film, and here and there a bead of it. Seen from afar only the film is left */
          vec3 drops = vCanon * 100.0 * 0.40;
          float near = 1.0 - smoothstep(0.10, 0.34, max(length(dFdx(drops)), length(dFdy(drops))));
          vec4 bead = skinSweat > 0.02 && near > 0.0 ? spotWay(drops, 0.30) : vec4(9.0);
          float size = 0.16 + 0.20 * bead.w, in1 = 1.0 - smoothstep(size * 0.8, size, length(bead.xyz));
          vec3 beads = -(bead.xyz / size) * in1 * near * smoothstep(0.1, 0.5, skinSweat) * 0.9;
          vec3 g = (viewMatrix * vec4(skinBump * mix(0.7, 0.55, skinSweat) + beads, 0.0)).xyz;
          clearcoatNormal = normalize(smoothN - (g - smoothN * dot(g, smoothN)));
          /* a bead never shows the eye its far side: at that angle a wet surface would swallow all the light */
          vec3 eyeWay = normalize(vViewPosition);
          float seen = dot(clearcoatNormal, eyeWay), least = min(0.35, max(0.12, dot(smoothN, eyeWay)));
          if (seen < least) clearcoatNormal = normalize(clearcoatNormal + eyeWay * (least - seen));
        }`)
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\nmaterial.clearcoat = 0.10 + 0.62 * skinSweat;\nmaterial.clearcoatRoughness = mix(0.30, 0.25, skinSweat);")
      .replace("#include <lights_physical_pars_fragment>", LIT);
  };
  m.customProgramCacheKey = () => "bedside-skin-1";
  return m;
}

/**
 * Light goes into skin and comes out beside where it went in, red furthest: each colour's shading turns the corner
 * at its own distance. The shine keeps the fine relief; the scattered part sees it blurred.
 */
const LIT = ShaderChunk.lights_physical_pars_fragment.replace(
  /float dotNL = saturate\( dot\( geometryNormal, directLight\.direction \) \);\s*vec3 irradiance = dotNL \* directLight\.color;/,
  `float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	vec3 wrapBy = vec3( 0.42, 0.16, 0.09 );
	vec3 around = clamp( ( vec3( dot( geometryNormal, directLight.direction ) ) + wrapBy ) / ( 1.0 + wrapBy ), 0.0, 1.0 );
	vec3 scattered = around * around * ( 1.0 + 0.0 * wrapBy ) * directLight.color;
	scattered = mix( scattered, max( scattered, irradiance ), 0.5 );`,
).replace("reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );", "reflectedLight.directDiffuse += scattered * BRDF_Lambert( material.diffuseColor );");
if (!LIT.includes("scattered * BRDF_Lambert")) console.warn("bedside skin: three's lighting changed; skin is lit without scattering");
