/**
 * Surface nets: the zero surface of a scalar grid (negative inside) as an indexed mesh, fast enough to
 * run again while the tissue is being dissected. Pure arrays in, pure arrays out.
 */
export interface Grid {
  nx: number;
  ny: number;
  nz: number;
  /** Cell size (m) and the grid's corner. */
  cell: number;
  origin: readonly [number, number, number];
}

export interface NetMesh {
  position: Float32Array;
  normal: Float32Array;
  index: Uint32Array;
  vertices: number;
  indices: number;
}

/** Room for a mesh of up to `vertices` vertices. */
export function netBuffers(vertices: number): NetMesh {
  return { position: new Float32Array(vertices * 3), normal: new Float32Array(vertices * 3), index: new Uint32Array(vertices * 18), vertices: 0, indices: 0 };
}

const slots = new WeakMap<Grid, Int32Array>();

/** The cells (by their lowest corner) that can hold a surface while no value falls below `least`. */
export function possibleCells(g: Grid, least: Float32Array): Int32Array {
  const { nx, ny, nz } = g;
  const sy = nx, sz = nx * ny;
  const out: number[] = [];
  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0, o = y * sy + z * sz; x < nx - 1; x++, o++)
        if (least[o] < 0 || least[o + 1] < 0 || least[o + sy] < 0 || least[o + sy + 1] < 0 || least[o + sz] < 0 || least[o + sz + 1] < 0 || least[o + sz + sy] < 0 || least[o + sz + sy + 1] < 0) out.push(o);
  return Int32Array.from(out);
}

/** The edges of a cell: corner a, corner b, offset of a, axis. */
const EDGES: readonly (readonly [number, number, number, number, number, 0 | 1 | 2])[] = [
  [0, 1, 0, 0, 0, 0], [2, 3, 0, 1, 0, 0], [4, 5, 0, 0, 1, 0], [6, 7, 0, 1, 1, 0],
  [0, 2, 0, 0, 0, 1], [1, 3, 1, 0, 0, 1], [4, 6, 0, 0, 1, 1], [5, 7, 1, 0, 1, 1],
  [0, 4, 0, 0, 0, 2], [1, 5, 1, 0, 0, 2], [2, 6, 0, 1, 0, 2], [3, 7, 1, 1, 0, 2],
];

/**
 * Mesh `d` (nx·ny·nz values, x fastest) into `out`; returns `out` with its counts set. `cells` limits the work
 * to the cells that can hold a surface (`possibleCells`).
 */
export function surfaceNets(g: Grid, d: Float32Array, out: NetMesh, cells: Int32Array = possibleCells(g, d)): NetMesh {
  const { nx, ny, nz, cell, origin } = g;
  let ids = slots.get(g);
  if (!ids) slots.set(g, (ids = new Int32Array(nx * ny * nz)));
  ids.fill(-1);
  const sy = nx, sz = nx * ny;
  const cap = out.position.length / 3;
  let nv = 0;
  const c = new Float64Array(8);
  for (let q = 0; q < cells.length; q++) {
        const o = cells[q];
        const v0 = (c[0] = d[o]), v1 = (c[1] = d[o + 1]), v2 = (c[2] = d[o + sy]), v3 = (c[3] = d[o + sy + 1]);
        const v4 = (c[4] = d[o + sz]), v5 = (c[5] = d[o + sz + 1]), v6 = (c[6] = d[o + sz + sy]), v7 = (c[7] = d[o + sz + sy + 1]);
        const inside = v0 < 0;
        if ((v1 < 0) === inside && (v2 < 0) === inside && (v3 < 0) === inside && (v4 < 0) === inside && (v5 < 0) === inside && (v6 < 0) === inside && (v7 < 0) === inside) continue;
        if (nv >= cap) break;
        const x = o % nx, y = ((o / nx) | 0) % ny, z = (o / sz) | 0;
        let px = 0, py = 0, pz = 0, n = 0;
        for (const [i, j, ax, ay, az, axis] of EDGES) {
          const a = c[i], b = c[j];
          if (a < 0 === b < 0) continue;
          const t = a / (a - b);
          px += ax + (axis === 0 ? t : 0);
          py += ay + (axis === 1 ? t : 0);
          pz += az + (axis === 2 ? t : 0);
          n++;
        }
        px /= n;
        py /= n;
        pz /= n;
        const i = nv * 3;
        out.position[i] = origin[0] + (x + px) * cell;
        out.position[i + 1] = origin[1] + (y + py) * cell;
        out.position[i + 2] = origin[2] + (z + pz) * cell;
        // the gradient of the trilinear cell at the vertex
        const ix = 1 - px, iy = 1 - py, iz = 1 - pz;
        const gx = (v1 - v0) * iy * iz + (v3 - v2) * py * iz + (v5 - v4) * iy * pz + (v7 - v6) * py * pz;
        const gy = (v2 - v0) * ix * iz + (v3 - v1) * px * iz + (v6 - v4) * ix * pz + (v7 - v5) * px * pz;
        const gz = (v4 - v0) * ix * iy + (v5 - v1) * px * iy + (v6 - v2) * ix * py + (v7 - v3) * px * py;
        const l = Math.hypot(gx, gy, gz) || 1;
        out.normal[i] = gx / l;
        out.normal[i + 1] = gy / l;
        out.normal[i + 2] = gz / l;
        ids[o] = nv++;
      }
  let ni = 0;
  const room = out.index.length;
  const quad = (a: number, b: number, c: number, e: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || e < 0 || ni + 6 > room) return;
    if (flip) {
      out.index[ni++] = a; out.index[ni++] = c; out.index[ni++] = b;
      out.index[ni++] = a; out.index[ni++] = e; out.index[ni++] = c;
    } else {
      out.index[ni++] = a; out.index[ni++] = b; out.index[ni++] = c;
      out.index[ni++] = a; out.index[ni++] = c; out.index[ni++] = e;
    }
  };
  for (let q = 0; q < cells.length; q++) {
        const o = cells[q];
        if (ids[o] < 0) continue;
        const x = o % nx, y = ((o / nx) | 0) % ny, z = (o / sz) | 0;
        if (x < 1 || y < 1 || z < 1) continue;
        const s = d[o] < 0;
        if (s !== d[o + 1] < 0) quad(ids[o - sy - sz], ids[o - sz], ids[o], ids[o - sy], !s);
        if (s !== d[o + sy] < 0) quad(ids[o - 1 - sz], ids[o - 1], ids[o], ids[o - sz], !s);
        if (s !== d[o + sz] < 0) quad(ids[o - 1 - sy], ids[o - sy], ids[o], ids[o - 1], !s);
      }
  out.vertices = nv;
  out.indices = ni;
  return out;
}
