/**
 * A sheet falling over whoever lies on the bed: the height of what is under it, then cloth that spans the hollows,
 * hangs over the sides of the mattress and gathers in folds. Worked out once a pose; pure (no WebGL).
 * World frame of the bed: head end −Z, foot end +Z, +Y up, the patient's left +X.
 */
import { fbm3 } from "../laparoscopy/noise.js";

export interface Bedding {
  /** Half the mattress's width, and its foot end (z). */
  half: number;
  foot: number;
  /** Top of the mattress along the bed. */
  top(z: number): number;
}

export interface DrapeSpec {
  bed: Bedding;
  /** World positions and triangles of the body. */
  positions: Float32Array;
  triangles: Uint32Array;
  /** Arms that lie on the sheet: it passes under them. */
  over?: (vertex: number) => boolean;
  /** What is worn there under the sheet (m). */
  padding?: (vertex: number) => number;
  /** Where the sheet's upper edge lies (z) and how far it is folded back (m). */
  from: number;
  /** Where its lower edge lies (default: over the foot of the mattress). */
  to?: number;
  fold: number;
  /** How far it hangs down the sides (m). */
  hang: number;
  seed: number;
  /** Cells across and along. */
  nx?: number;
  nz?: number;
}

export interface Draped {
  positions: Float32Array;
  index: Uint32Array;
}

export function drape(o: DrapeSpec): Draped {
  const nx = o.nx ?? 92, nz = o.nz ?? 112;
  const { bed } = o;
  const x0 = -bed.half - 0.05, x1 = bed.half + 0.05, z1 = bed.foot + 0.03;
  const gx = 72, gz = 150, zTop = o.from - 0.02;
  const under = new Float32Array(gx * gz);
  const cx = (x1 - x0) / (gx - 1), cz = (z1 - zTop) / (gz - 1);
  for (let j = 0; j < gz; j++) for (let i = 0; i < gx; i++) under[j * gx + i] = bed.top(zTop + j * cz);
  const lid = new Float32Array(gx * gz).fill(9);
  // the body's height: every triangle seen from above
  const p = o.positions;
  for (let t = 0; t < o.triangles.length; t += 3) {
    const [a, b, c] = [o.triangles[t]! * 3, o.triangles[t + 1]! * 3, o.triangles[t + 2]! * 3];
    const lox = Math.min(p[a]!, p[b]!, p[c]!), hix = Math.max(p[a]!, p[b]!, p[c]!), loz = Math.min(p[a + 2]!, p[b + 2]!, p[c + 2]!), hiz = Math.max(p[a + 2]!, p[b + 2]!, p[c + 2]!);
    if (hiz < zTop || loz > z1) continue;
    const above = o.over?.(o.triangles[t]!) ?? false;
    const y = above ? Math.min(p[a + 1]!, p[b + 1]!, p[c + 1]!) - 0.003 : Math.max(p[a + 1]!, p[b + 1]!, p[c + 1]!) + (o.padding?.(o.triangles[t]!) ?? 0);
    for (let j = Math.max(0, Math.floor((loz - zTop) / cz)); j <= Math.min(gz - 1, Math.ceil((hiz - zTop) / cz)); j++)
      for (let i = Math.max(0, Math.floor((lox - x0) / cx)); i <= Math.min(gx - 1, Math.ceil((hix - x0) / cx)); i++) {
        const k = j * gx + i;
        if (above) lid[k] = Math.min(lid[k]!, y);
        else if (under[k]! < y) under[k] = y;
      }
  }
  // (an arm on the sheet never presses it through the body or the mattress beneath)
  for (let k = 0; k < lid.length; k++) lid[k] = Math.max(lid[k]!, under[k]! + 0.004);
  // cloth: taut between what holds it up, never below it
  let h = under.slice();
  for (let round = 0; round < 90; round++) {
    const next = h.slice();
    for (let j = 0; j < gz; j++)
      for (let i = 1; i < gx - 1; i++) {
        const k = j * gx + i;
        const up = h[Math.max(0, j - 1) * gx + i]!, down = h[Math.min(gz - 1, j + 1) * gx + i]!;
        next[k] = Math.max(Math.min(under[k]! + 0.004, lid[k]!), Math.min(lid[k]!, (h[k - 1]! + h[k + 1]! + up + down) / 4 - 0.00045));
      }
    h = next;
  }
  const at = (x: number, z: number): number => {
    const fi = Math.max(0, Math.min(gx - 1.001, (x - x0) / cx)), fj = Math.max(0, Math.min(gz - 1.001, (z - zTop) / cz));
    const i = Math.floor(fi), j = Math.floor(fj), a = fi - i, b = fj - j;
    return (h[j * gx + i]! * (1 - a) + h[j * gx + i + 1]! * a) * (1 - b) + (h[(j + 1) * gx + i]! * (1 - a) + h[(j + 1) * gx + i + 1]! * a) * b;
  };
  const rows = nz + 8;
  const positions = new Float32Array(nx * rows * 3);
  const wide = bed.half + o.hang;
  for (let r = 0; r < rows; r++) {
    // the first rows are the edge turned back over the sheet
    const back = r < 8;
    const v = back ? 0 : (r - 8) / (nz - 1);
    const z = back ? o.from + o.fold * (1 - r / 7) : o.from + ((o.to ?? z1) - o.from) * v;
    for (let i = 0; i < nx; i++) {
      const s = -wide + (2 * wide * i) / (nx - 1);
      const edge = bed.half + 0.018;
      const over = Math.max(0, Math.abs(s) - bed.half);
      const x = Math.abs(s) <= bed.half ? s : Math.sign(s) * (edge + 0.012 * Math.sin(Math.min(1, over / 0.05) * 1.57));
      const wave = fbm3(s * 9 + o.seed, z * 5.5, 1.3, 3), broad = fbm3(s * 3.4 + 3, z * 2.6 + o.seed, 4.1, 2);
      let y = at(Math.max(-bed.half, Math.min(bed.half, s)), z);
      const held = Math.max(0, Math.min(1, (y - bed.top(z)) / 0.05));
      y += (0.0075 * wave + 0.007 * broad) * (1 - 0.55 * held) + 0.004;
      // drawn folds running from the body to the edge
      y += 0.006 * Math.sin(z * 34 + broad * 9 + s * 5) * Math.min(1, Math.abs(s) / 0.3) * (1 - 0.6 * held);
      let px = x;
      // no fold ever dips below what it lies on
      y = Math.max(y, at(Math.max(-bed.half, Math.min(bed.half, s)), z) + 0.002, bed.top(z) + 0.006);
      if (over > 0) {
        y -= Math.max(0, over - 0.012);
        px += Math.sign(s) * (0.020 * Math.sin(z * 24 + 5 * broad) + 0.014 * wave) * Math.min(1, over / 0.12);
      }
      if (back) y += 0.007 + 0.004 * Math.sin((r / 7) * 3.14159) + (r > 5 ? -0.0025 * (r - 5) : 0);
      // its turned edge lies on what is under it
      if (r === 7 || r === 8) y -= 0.013 * held;
      const k = (r * nx + i) * 3;
      positions[k] = px;
      positions[k + 1] = y;
      positions[k + 2] = z + 0.010 * fbm3(s * 4, o.seed, 2.2, 2) - (back && r > 5 ? 0.004 : 0);
    }
  }
  const index: number[] = [];
  for (let r = 0; r + 1 < rows; r++)
    for (let i = 0; i + 1 < nx; i++) {
      const a = r * nx + i;
      index.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
    }
  return { positions, index: Uint32Array.from(index) };
}
