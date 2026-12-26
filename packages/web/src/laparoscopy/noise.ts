/**
 * Procedural patterns for the laparoscopic picture: a tileable 3D gradient-noise texture (value and
 * gradient, so a surface can be bumped without derivatives) and a tileable sheet of branching vessels.
 * Everything is computed from a fixed seed — no image asset, the same picture every time.
 */
import { ClampToEdgeWrapping, Data3DTexture, DataTexture, DataUtils, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping, RGBAFormat, UnsignedByteType, type Texture } from "three";

/** A small deterministic generator (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Texels per side and lattice cells per side of the noise volume. */
const N = 48;
const CELLS = 8;

const lattice = ((): Float32Array => {
  const rnd = seeded(0x1a9);
  const g = new Float32Array(CELLS ** 3 * 3);
  for (let i = 0; i < CELLS ** 3; i++) {
    const z = rnd() * 2 - 1;
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    g.set([r * Math.cos(a), r * Math.sin(a), z], i * 3);
  }
  return g;
})();

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const wrap = (i: number): number => ((i % CELLS) + CELLS) % CELLS;

/** Gradient noise, period `CELLS` in each axis, about −1…1 (the CPU twin of the shader's `lapNoise`). */
export function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = fade(xf), v = fade(yf), w = fade(zf);
  let out = 0;
  for (let c = 0; c < 8; c++) {
    const dx = c & 1, dy = (c >> 1) & 1, dz = c >> 2;
    const k = (wrap(xi + dx) + CELLS * (wrap(yi + dy) + CELLS * wrap(zi + dz))) * 3;
    const d = lattice[k] * (xf - dx) + lattice[k + 1] * (yf - dy) + lattice[k + 2] * (zf - dz);
    out += d * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  }
  return out * 1.6;
}

/** Fractal sum of `noise3` (about −1…1). */
export function fbm3(x: number, y: number, z: number, octaves = 3): number {
  let a = 0.5, s = 0, n = 0;
  for (let i = 0; i < octaves; i++) {
    s += a * noise3(x + i * 3.1, y + i * 1.7, z + i * 5.3);
    n += a;
    a *= 0.5;
    x *= 2.03;
    y *= 2.03;
    z *= 2.03;
  }
  return s / n;
}

/** The noise volume: gradient (per lattice cell) in rgb, value in a. */
export function noiseVolume(): Data3DTexture {
  const val = new Float32Array(N ** 3);
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) val[x + N * (y + N * z)] = noise3((x / N) * CELLS, (y / N) * CELLS, (z / N) * CELLS);
  const at = (x: number, y: number, z: number): number => val[((x + N) % N) + N * (((y + N) % N) + N * ((z + N) % N))];
  const k = N / CELLS / 2;
  const h = DataUtils.toHalfFloat;
  const data = new Uint16Array(N ** 3 * 4);
  for (let z = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const i = (x + N * (y + N * z)) * 4;
        data[i] = h((at(x + 1, y, z) - at(x - 1, y, z)) * k);
        data[i + 1] = h((at(x, y + 1, z) - at(x, y - 1, z)) * k);
        data[i + 2] = h((at(x, y, z + 1) - at(x, y, z - 1)) * k);
        data[i + 3] = h(at(x, y, z));
      }
  const t = new Data3DTexture(data, N, N, N);
  t.format = RGBAFormat;
  t.type = HalfFloatType;
  t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** Side of the vessel sheet (texels). */
const V = 1024;

/** A tileable sheet of branching vessels: 0 none … 1 the middle of a trunk; the finest twigs are fainter. */
export function vesselSheet(): Texture {
  const px = new Float32Array(V * V);
  const rnd = seeded(0x77e1);
  const dab = (x: number, y: number, r: number, a: number): void => {
    const R = Math.ceil(r + 1);
    const xi = Math.round(x), yi = Math.round(y);
    for (let j = -R; j <= R; j++)
      for (let i = -R; i <= R; i++) {
        const d = Math.hypot(xi + i - x, yi + j - y);
        const c = a * Math.min(1, Math.max(0, r + 0.6 - d));
        if (c <= 0) continue;
        const k = ((xi + i) & (V - 1)) + V * ((yi + j) & (V - 1));
        if (c > px[k]) px[k] = c;
      }
  };
  const grow = (x: number, y: number, a: number, r: number, depth: number): void => {
    const length = (70 + rnd() * 90) * (0.45 + r / 3.2);
    let turn = (rnd() - 0.5) * 0.03;
    for (let s = 0; s < length; s++) {
      turn += (rnd() - 0.5) * 0.018;
      turn *= 0.97;
      a += turn;
      x += Math.cos(a);
      y += Math.sin(a);
      const w = r * (1 - (0.28 * s) / length);
      dab(x, y, w, Math.min(1, 0.3 + w * 0.45));
      if (depth < 5 && r > 0.55 && rnd() < 0.014) grow(x, y, a + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.7), w * 0.55, depth + 1);
    }
    if (r < 0.42 || depth > 6) return;
    const split = 0.3 + rnd() * 0.45;
    grow(x, y, a + split, r * 0.74, depth + 1);
    grow(x, y, a - split * (0.6 + rnd() * 0.6), r * 0.66, depth + 1);
  };
  for (let i = 0; i < 9; i++) grow(rnd() * V, rnd() * V, rnd() * Math.PI * 2, 2.1 + rnd() * 1.3, 0);
  for (let i = 0; i < 46; i++) grow(rnd() * V, rnd() * V, rnd() * Math.PI * 2, 0.7 + rnd() * 0.35, 3);
  const data = new Uint8Array(V * V);
  for (let i = 0; i < data.length; i++) data[i] = Math.round(px[i] * 255);
  const t = new DataTexture(data, V, V, RedFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** One white texel: what a material samples before its pattern is ready. */
export function blank(): Texture {
  const t = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}
