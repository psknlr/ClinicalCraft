/**
 * The tissue over the operative regions: fat and areolar tissue as a solid that is really taken away. It
 * is a distance grid; every stroke of a dissecting instrument wears it where the tip is, and what the field
 * says is dissected (`cleared`, the operator's own bins) wears it overall — so the picture never lags behind
 * the operation and never shows more than the field does: a duct or vessel is bared only once the field
 * has it in view.
 */
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Vector3 } from "three";
import { netBuffers, possibleCells, surfaceNets, type Grid, type NetMesh } from "./nets.js";
import { fbm3, noise3 } from "./noise.js";

export interface CoverRegion {
  id: string;
  centre: Vector3;
  radius: number;
  /** Dissected so far (0–1), as the field's bins show it. */
  cleared: number;
  /** What has to be opened first is open: it can be worked now. */
  open: boolean;
}

export interface BareTube {
  points: Vector3[];
  radius: number;
  isolated: boolean;
}

export interface CoverOptions {
  regions: CoverRegion[];
  /** Points the tissue is slung between (the specimen's neck). */
  neck: Vector3[];
  /** Unit vector from the scope into the field. */
  view: Vector3;
  /** Mobility of a point (0 fixed … 1 moves with the specimen). */
  mobility: (p: Vector3) => number;
  cell?: number;
  /**
   * The regions lie in wounds of their own (an open operation): each keeps its own tissue, with no sheet
   * slung between them and no root running back into the peritoneum.
   */
  separate?: boolean;
  /** In an open operation, the plane of the skin: no covering tissue is made above it. */
  lid?: { at: Vector3; normal: Vector3 };
}

const CELL = 0.00105;
/** Wear that removes tissue of any thickness (m). */
const DEPTH = 0.022;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

/** Distance from (x, y, z) to the segment a–b, and where along it (0–1). */
function segment(x: number, y: number, z: number, a: Vector3, b: Vector3): [number, number] {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const l = dx * dx + dy * dy + dz * dz;
  const t = l ? Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / l)) : 0;
  return [Math.hypot(x - a.x - dx * t, y - a.y - dy * t, z - a.z - dz * t), t];
}

export class Cover {
  readonly geometry = new BufferGeometry();
  private readonly grid: Grid;
  private readonly rest: Float32Array;
  /** The operator's own strokes (0–1). */
  private readonly worn: Float32Array;
  private readonly d: Float32Array;
  private readonly old: Float32Array;
  /** How far each cell is from the front of each region (0 front … 1 back; > 9 outside). */
  private readonly order: Float32Array[];
  private readonly mob: Float32Array;
  private readonly net: NetMesh;
  /** Cells that can hold the surface, and the grid points wear can reach (it only ever takes tissue away). */
  private readonly cells: Int32Array;
  private readonly band: Int32Array;
  private readonly field: Float32Array;
  private regions: CoverRegion[];
  private shown: number[];
  private tubes: BareTube[] = [];
  private bared: Float32Array;
  private dirty = true;
  private since = 1;

  constructor(private readonly o: CoverOptions) {
    const cell = o.cell ?? CELL;
    this.regions = o.regions;
    this.shown = o.regions.map((r) => r.cleared);
    const lo = new Vector3(Infinity, Infinity, Infinity), hi = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const r of o.regions) {
      lo.min(r.centre.clone().subScalar(r.radius * 1.75));
      hi.max(r.centre.clone().addScalar(r.radius * 1.75));
    }
    const n = (a: number, b: number) => Math.max(8, Math.min(110, Math.ceil((b - a) / cell) + 3));
    this.grid = { nx: n(lo.x, hi.x), ny: n(lo.y, hi.y), nz: n(lo.z, hi.z), cell, origin: [lo.x - cell, lo.y - cell, lo.z - cell] };
    const size = this.grid.nx * this.grid.ny * this.grid.nz;
    this.rest = new Float32Array(size);
    this.worn = new Float32Array(size);
    this.d = new Float32Array(size);
    this.old = new Float32Array(size);
    this.bared = new Float32Array(size);
    this.mob = new Float32Array(size);
    this.order = o.regions.map(() => new Float32Array(size).fill(10));
    this.fill();
    this.cells = possibleCells(this.grid, this.rest);
    this.band = Int32Array.from(this.rest.keys()).filter((i) => this.rest[i] <= 0.004);
    this.d.set(this.rest);
    this.net = netBuffers(60000);
    this.field = new Float32Array(this.net.position.length);
    const attr = (a: Float32Array) => new BufferAttribute(a, 3).setUsage(DynamicDrawUsage);
    this.geometry.setAttribute("position", attr(this.net.position));
    this.geometry.setAttribute("normal", attr(this.net.normal));
    this.geometry.setAttribute("aField", attr(this.field));
    this.geometry.setIndex(new BufferAttribute(this.net.index, 1).setUsage(DynamicDrawUsage));
  }

  private each(f: (i: number, x: number, y: number, z: number) => void): void {
    const { nx, ny, nz, cell, origin } = this.grid;
    let i = 0;
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) f(i++, origin[0] + x * cell, origin[1] + y * cell, origin[2] + z * cell);
  }

  /** The tissue before any dissection: slung between the neck and the regions, lobulated. */
  private fill(): void {
    const { regions, neck, view } = this.o;
    const bones: [Vector3, Vector3, number, number][] = [];
    for (let i = 0; i < regions.length; i++) {
      const r = regions[i];
      bones.push([r.centre, r.centre, r.radius * 0.7, r.radius * 0.7]);
      if (i && !this.o.separate) bones.push([regions[0].centre, r.centre, regions[0].radius * 0.68, r.radius * 0.66]);
    }
    if (!this.o.separate) {
      for (const p of neck) bones.push([regions[0].centre, p, regions[0].radius * 0.66, regions[0].radius * 0.4]);
      // behind, it runs into the peritoneum: a broad root across the line of sight
      const root = regions[0].centre.clone().addScaledVector(view, 0.016);
      bones.push([root.clone().add(new Vector3(-0.022, 0.004, 0.002)), root.clone().add(new Vector3(0.012, 0, 0)), 0.0105, 0.009]);
    }
    const p = new Vector3();
    const lid = this.o.lid ? { at: this.o.lid.at.clone(), n: this.o.lid.normal.clone().normalize() } : null;
    this.each((i, x, y, z) => {
      let d = 1;
      if (lid && (x - lid.at.x) * lid.n.x + (y - lid.at.y) * lid.n.y + (z - lid.at.z) * lid.n.z > 0) {
        this.rest[i] = 1; // above the skin there is nothing to dissect
        return;
      }
      for (const [a, b, ra, rb] of bones) {
        const [dist, t] = segment(x, y, z, a, b);
        d = smin(d, dist - (ra + (rb - ra) * t), 0.014);
      }
      if (d < 0.006 && d > -0.012) {
        const big = fbm3(x * 105, y * 105, z * 105, 2);
        const lobe = 1 - Math.abs(noise3(x * 210 + big * 0.7, y * 210, z * 210 + 3));
        d -= 0.0021 * big + 0.0006 * lobe * lobe - 0.0004;
      }
      this.rest[i] = d;
      p.set(x, y, z);
      this.mob[i] = d < 0.004 && d > -0.006 ? this.o.mobility(p) : 0;
      const jitter = 0.16 * noise3(x * 160, y * 160, z * 160 + 7);
      for (let k = 0; k < regions.length; k++) {
        const r = regions[k];
        const dx = x - r.centre.x, dy = y - r.centre.y, dz = z - r.centre.z;
        const q = Math.hypot(dx, dy, dz) / r.radius;
        if (q > 1.55) continue;
        const depth = (dx * view.x + dy * view.y + dz * view.z) / r.radius;
        this.order[k][i] = 0.5 + 0.42 * depth + jitter + 1.5 * smooth(1.0, 1.55, q);
      }
    });
  }

  /** What the field shows now: how far each region is dissected and which ducts and vessels are in view. */
  update(regions: CoverRegion[], tubes: BareTube[]): void {
    this.regions = regions;
    const key = JSON.stringify(tubes);
    if (key !== JSON.stringify(this.tubes)) {
      this.tubes = tubes;
      this.bare();
    }
    this.dirty = true;
  }

  /** Tissue off the front of the ducts and vessels in view (all round once they are free). */
  private bare(): void {
    this.bared.fill(0);
    if (!this.tubes.length) return;
    const v = this.o.view;
    const { nx: gx, ny: gy, cell: size, origin: from } = this.grid;
    this.band.forEach((i) => {
      const x = from[0] + (i % gx) * size, y = from[1] + (((i / gx) | 0) % gy) * size, z = from[2] + ((i / (gx * gy)) | 0) * size;
      let w = 0;
      for (const t of this.tubes)
        for (let k = 0; k < t.points.length - 1; k++) {
          const a = t.points[k], b = t.points[k + 1];
          const [dist, s] = segment(x, y, z, a, b);
          const reach = t.radius + (t.isolated ? 0.0042 : 0.0022);
          const front = -((x - a.x - (b.x - a.x) * s) * v.x + (y - a.y - (b.y - a.y) * s) * v.y + (z - a.z - (b.z - a.z) * s) * v.z);
          const side = Math.sqrt(Math.max(0, dist * dist - front * front));
          const open = front > 0 ? 1 - smooth(reach * 0.8, reach * 1.35, side) : t.isolated ? 1 - smooth(reach * 0.7, reach * 1.1, dist) : (1 - smooth(t.radius * 0.9, t.radius * 1.5, side)) * smooth(-t.radius * 0.7, 0, front);
          if (open > w) w = open;
        }
      this.bared[i] = w;
    });
  }

  /**
   * The region a stroke at `p` works: the nearest still to be cleared that can be worked now; tissue of a region
   * whose turn has not come belongs to the one before it while that one is in reach. Null: none here.
   */
  regionAt(p: Vector3): CoverRegion | null {
    let best: CoverRegion | null = null;
    let q = Infinity;
    for (const r of this.regions) {
      const d = p.distanceTo(r.centre) / r.radius;
      if (r.cleared >= 1 || d > (r.open ? 1.75 : 1.2)) continue;
      const rank = d + (r.open ? 0 : 2);
      if (rank < q) {
        q = rank;
        best = r;
      }
    }
    return best;
  }

  /**
   * Wear the tissue at `p` (at rest) with a stroke; returns how much tissue it took (0 nothing left).
   * Only as deep as the next stage of the dissection: strokes alone never bare what the field still hides.
   */
  stroke(p: Vector3, radius: number, amount: number): number {
    const { nx, ny, nz, cell, origin } = this.grid;
    const r = Math.ceil(radius / cell);
    const cx = Math.round((p.x - origin[0]) / cell), cy = Math.round((p.y - origin[1]) / cell), cz = Math.round((p.z - origin[2]) / cell);
    let took = 0;
    for (let z = Math.max(0, cz - r); z <= Math.min(nz - 1, cz + r); z++)
      for (let y = Math.max(0, cy - r); y <= Math.min(ny - 1, cy + r); y++)
        for (let x = Math.max(0, cx - r); x <= Math.min(nx - 1, cx + r); x++) {
          const i = x + nx * (y + ny * z);
          if (this.rest[i] > 0.003) continue;
          const d = Math.hypot(x - cx, y - cy, z - cz) * cell;
          if (d >= radius) continue;
          let limit = 0;
          for (let k = 0; k < this.regions.length; k++) limit = Math.max(limit, smooth(0, 0.35, this.regions[k].cleared * 1.25 + 0.62 - this.order[k][i]));
          if (this.worn[i] >= limit) continue;
          const w = amount * (1 - (d / radius) ** 2);
          const before = this.worn[i];
          this.worn[i] = Math.min(limit, before + w);
          took += this.worn[i] - before;
        }
    if (took) this.dirty = true;
    return took;
  }

  /** Ease towards the field's state and mesh again when something changed. Returns true when it did. */
  tick(dt: number): boolean {
    let moving = false;
    this.regions.forEach((r, k) => {
      const gap = r.cleared - this.shown[k];
      if (Math.abs(gap) < 0.002) this.shown[k] = r.cleared;
      else {
        this.shown[k] += gap * Math.min(1, dt * 3.2);
        moving = true;
      }
    });
    this.since += dt;
    // strokes come faster than the eye needs a new surface: at most some 25 a second
    if ((!this.dirty && !moving) || this.since < 0.038) return false;
    this.since = 0;
    this.dirty = false;
    const { d, rest, worn, bared, order } = this;
    const levels = this.shown.map((c) => (c <= 0 ? -1 : c * 1.5));
    for (const i of this.band) {
      let w = worn[i] * 0.55;
      for (let k = 0; k < levels.length; k++) if (order[k][i] < 9 && levels[k] > 0) w = Math.max(w, smooth(0, 0.4, levels[k] - order[k][i]));
      if (bared[i] > w) w = bared[i];
      d[i] = rest[i] + w * DEPTH;
    }
    this.soften();
    this.soften();
    surfaceNets(this.grid, d, this.net, this.cells);
    this.attributes();
    return true;
  }

  /** Worn tissue has no paper edges: one smoothing round where it was worn. */
  private soften(): void {
    const { nx, ny, nz } = this.grid;
    const { d, rest, old } = this;
    old.set(d);
    const sy = nx, sz = nx * ny, end = nx * ny * nz - sz - sy - 1;
    for (const k of this.band) {
      if (old[k] === rest[k] || old[k] > 0.004 || old[k] < -0.004 || k <= sz + sy || k >= end) continue;
      d[k] = old[k] * 0.28 + 0.12 * (old[k - 1] + old[k + 1] + old[k - sy] + old[k + sy] + old[k - sz] + old[k + sz]) + 0.00008;
    }
  }

  /** Mobility and thinness of each vertex, from the nearest grid cell. */
  private attributes(): void {
    const { nx, ny, cell, origin } = this.grid;
    const { position, vertices, indices } = this.net;
    for (let v = 0; v < vertices; v++) {
      const x = Math.round((position[v * 3] - origin[0]) / cell), y = Math.round((position[v * 3 + 1] - origin[1]) / cell), z = Math.round((position[v * 3 + 2] - origin[2]) / cell);
      const i = x + nx * (y + ny * z);
      this.field[v * 3] = this.mob[i];
      this.field[v * 3 + 1] = -1;
      this.field[v * 3 + 2] = Math.min(1, Math.max(0, (this.d[i] - this.rest[i]) / 0.006));
    }
    for (const name of ["position", "normal", "aField"]) {
      const a = this.geometry.getAttribute(name) as BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, vertices * 3);
      a.needsUpdate = true;
    }
    const ix = this.geometry.index!;
    ix.clearUpdateRanges();
    ix.addUpdateRange(0, indices);
    ix.needsUpdate = true;
    this.geometry.setDrawRange(0, indices);
  }

  dispose(): void {
    this.geometry.dispose();
  }
}
