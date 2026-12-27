/**
 * A smoother body: one round of Catmull–Clark subdivision worked out once as a table of weights, so positions,
 * the face's movements and skin weights all go through the same table. Pure.
 */

export interface Refinement {
  count: number;
  /** Triangles of the refined surface. */
  triangles: Uint32Array;
  /** Refined value = Σ weight × original, as rows of a sparse matrix. */
  rows: Uint32Array;
  from: Uint32Array;
  weight: Float32Array;
}

/** Subdivide quads (a triangle repeats its last corner) once; `quads` index vertices 0 … `count`−1. */
export function refine(quads: ArrayLike<number>, count: number): Refinement {
  const faces: number[][] = [];
  for (let i = 0; i < quads.length; i += 4) {
    const f = [quads[i]!, quads[i + 1]!, quads[i + 2]!, quads[i + 3]!];
    faces.push(f[3] === f[2] ? f.slice(0, 3) : f);
  }
  const edges = new Map<number, { a: number; b: number; faces: number[]; id: number }>();
  const key = (a: number, b: number): number => (a < b ? a * count + b : b * count + a);
  const around: { faces: number[]; edges: number[] }[] = Array.from({ length: count }, () => ({ faces: [], edges: [] }));
  const list: { a: number; b: number; faces: number[]; id: number }[] = [];
  faces.forEach((f, fi) =>
    f.forEach((a, i) => {
      const b = f[(i + 1) % f.length]!;
      around[a]!.faces.push(fi);
      let e = edges.get(key(a, b));
      if (!e) {
        e = { a, b, faces: [], id: list.length };
        edges.set(key(a, b), e);
        list.push(e);
        around[a]!.edges.push(e.id);
        around[b]!.edges.push(e.id);
      }
      e.faces.push(fi);
    }),
  );
  const rows: Map<number, number>[] = [];
  const add = (m: Map<number, number>, v: number, w: number): void => void m.set(v, (m.get(v) ?? 0) + w);
  const face = (m: Map<number, number>, fi: number, w: number): void => faces[fi]!.forEach((v) => add(m, v, w / faces[fi]!.length));
  for (let v = 0; v < count; v++) {
    const m = new Map<number, number>();
    const n = around[v]!.edges.length;
    const rim = around[v]!.edges.map((e) => list[e]!).filter((e) => e.faces.length < 2);
    if (!n) add(m, v, 1);
    else if (rim.length) {
      add(m, v, 0.75);
      for (const e of rim) add(m, e.a === v ? e.b : e.a, 0.25 / rim.length);
    } else {
      const k = around[v]!.faces.length;
      add(m, v, (k - 3) / k);
      for (const f of around[v]!.faces) face(m, f, 1 / (k * k));
      for (const e of around[v]!.edges) {
        add(m, list[e]!.a, 1 / (k * n));
        add(m, list[e]!.b, 1 / (k * n));
      }
    }
    rows.push(m);
  }
  for (const e of list) {
    const m = new Map<number, number>();
    if (e.faces.length < 2) {
      add(m, e.a, 0.5);
      add(m, e.b, 0.5);
    } else {
      add(m, e.a, 0.25);
      add(m, e.b, 0.25);
      for (const f of e.faces) face(m, f, 0.5 / e.faces.length);
    }
    rows.push(m);
  }
  faces.forEach((_, fi) => {
    const m = new Map<number, number>();
    face(m, fi, 1);
    rows.push(m);
  });
  const triangles: number[] = [];
  faces.forEach((f, fi) => {
    const c = count + list.length + fi;
    f.forEach((v, i) => {
      const e1 = count + edges.get(key(v, f[(i + 1) % f.length]!))!.id;
      const e0 = count + edges.get(key(f[(i + f.length - 1) % f.length]!, v))!.id;
      triangles.push(v, e1, c, v, c, e0);
    });
  });
  const total = rows.reduce((s, m) => s + m.size, 0);
  const out: Refinement = { count: rows.length, triangles: Uint32Array.from(triangles), rows: new Uint32Array(rows.length + 1), from: new Uint32Array(total), weight: new Float32Array(total) };
  let k = 0;
  rows.forEach((m, i) => {
    for (const [v, w] of m) {
      out.from[k] = v;
      out.weight[k++] = w;
    }
    out.rows[i + 1] = k;
  });
  return out;
}

/** Carry values (`size` numbers a vertex) to the refined surface. */
export function carry(r: Refinement, values: ArrayLike<number>, size: number): Float32Array {
  const out = new Float32Array(r.count * size);
  for (let i = 0; i < r.count; i++)
    for (let k = r.rows[i]!; k < r.rows[i + 1]!; k++) {
      const v = r.from[k]! * size, w = r.weight[k]!;
      for (let a = 0; a < size; a++) out[i * size + a]! += values[v + a]! * w;
    }
  return out;
}

/** Carry bone weights (four bones a vertex), keeping each refined vertex's four strongest. */
export function carryBones(r: Refinement, index: ArrayLike<number>, weight: ArrayLike<number>): { index: Uint8Array; weight: Float32Array } {
  const outI = new Uint8Array(r.count * 4), outW = new Float32Array(r.count * 4);
  const sum = new Map<number, number>();
  for (let i = 0; i < r.count; i++) {
    sum.clear();
    for (let k = r.rows[i]!; k < r.rows[i + 1]!; k++)
      for (let a = 0; a < 4; a++) {
        const w = weight[r.from[k]! * 4 + a]! * r.weight[k]!;
        if (w) sum.set(index[r.from[k]! * 4 + a]!, (sum.get(index[r.from[k]! * 4 + a]!) ?? 0) + w);
      }
    const top = [...sum].sort((x, y) => y[1] - x[1]).slice(0, 4);
    const all = top.reduce((s, x) => s + x[1], 0) || 1;
    top.forEach(([b, w], a) => {
      outI[i * 4 + a] = b;
      outW[i * 4 + a] = w / all;
    });
  }
  return { index: outI, weight: outW };
}

/** Smooth vertex normals of a triangle surface. */
export function normalsOf(p: Float32Array, tri: Uint32Array): Float32Array {
  const n = new Float32Array(p.length);
  for (let i = 0; i < tri.length; i += 3) {
    const a = tri[i]! * 3, b = tri[i + 1]! * 3, c = tri[i + 2]! * 3;
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!;
    const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const v of [a, b, c]) {
      n[v]! += x;
      n[v + 1]! += y;
      n[v + 2]! += z;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1;
    n[i]! /= l;
    n[i + 1]! /= l;
    n[i + 2]! /= l;
  }
  return n;
}
