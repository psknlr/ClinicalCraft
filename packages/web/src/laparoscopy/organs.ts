/**
 * The organs and the cavity round the operative target. Organ surfaces come from the case's anatomy model
 * when it has one (nodes by structure id), else from the procedure's own points. Around them, authored and
 * the same for every case: the insufflated abdominal wall and the omental fat below. The stomach and bowel
 * are drawn as the pneumoperitoneum, an emptied stomach and head-up tilt leave them — fallen away from the
 * line of sight to the target —, never as a finding about the patient.
 */
import { BufferAttribute, BufferGeometry, CatmullRomCurve3, CircleGeometry, CylinderGeometry, Float32BufferAttribute, Matrix4, Mesh, Path, Quaternion, RingGeometry, Shape, ShapeGeometry, SphereGeometry, TubeGeometry, Vector3, type Object3D } from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { netBuffers, surfaceNets, type Grid } from "./nets.js";
import { fbm3, noise3 } from "./noise.js";

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const clampTo = (x: number, a: number): number => Math.min(a, Math.max(-a, x));

/** One welded, smooth surface (positions and normals only) from every mesh under `node`, in the model's frame. */
export function surfaceOf(node: Object3D): BufferGeometry | null {
  node.updateWorldMatrix(true, true);
  const parts: BufferGeometry[] = [];
  node.traverse((c) => {
    const m = c as Mesh;
    if (!m.isMesh) return;
    const src = m.geometry;
    const g = new BufferGeometry();
    const p = src.getAttribute("position");
    const pos = new Float32Array(p.count * 3);
    const v = new Vector3();
    for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).toArray(pos, i * 3);
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setIndex(src.index ? Array.from(src.index.array) : Array.from({ length: p.count }, (_, i) => i));
    parts.push(g);
  });
  if (!parts.length) return null;
  const one = parts.length === 1 ? parts[0] : mergeGeometries(parts)!;
  const welded = mergeVertices(one, 2e-5);
  welded.computeVertexNormals();
  return welded;
}

/** A smooth closed body along `points` (an organ the case has no surface for); `taper` narrows it towards the last. */
export function drawnOrgan(points: Vector3[], radius: number, flat = 1, taper = 0): BufferGeometry {
  if (points.length < 2) {
    const g = new SphereGeometry(radius, 72, 48);
    g.applyMatrix4(new Matrix4().makeScale(1, flat, flat).setPosition(points[0]));
    g.deleteAttribute("uv");
    return mergeVertices(g, 1e-6);
  }
  const first = points[0], last = points[points.length - 1];
  const t0 = points[1].clone().sub(first).normalize(), t1 = last.clone().sub(points[points.length - 2]).normalize();
  const curve = new CatmullRomCurve3([first.clone().addScaledVector(t0, -radius * 0.9), ...points, last.clone().addScaledVector(t1, radius * 0.9)], false, "centripetal");
  const g = new TubeGeometry(curve, 72, radius, 48, false);
  const pos = g.getAttribute("position");
  const c = new Vector3(), v = new Vector3();
  for (let i = 0; i <= 72; i++) {
    curve.getPointAt(i / 72, c);
    const k = Math.pow(Math.sin(Math.PI * Math.min(0.9999, Math.max(1e-4, i / 72))), 0.55) * (1 - taper * smooth(0.35, 0.95, i / 72));
    for (let j = 0; j <= 48; j++) {
      const n = i * 49 + j;
      v.fromBufferAttribute(pos, n).sub(c).multiplyScalar(k).add(c);
      pos.setXYZ(n, v.x, v.y, v.z);
    }
  }
  g.deleteAttribute("uv");
  g.deleteAttribute("normal");
  const w = mergeVertices(g, 1e-6);
  outward(w);
  w.computeVertexNormals();
  return w;
}

/** Turn a closed surface's triangles so that they face out. */
function outward(g: BufferGeometry): void {
  const p = g.getAttribute("position"), ix = g.index!.array;
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  let volume = 0;
  for (let i = 0; i < ix.length; i += 3) volume += a.fromBufferAttribute(p, ix[i]).dot(b.fromBufferAttribute(p, ix[i + 1]).cross(c.fromBufferAttribute(p, ix[i + 2])));
  if (volume < 0)
    for (let i = 0; i < ix.length; i += 3) {
      const k = ix[i + 1];
      ix[i + 1] = ix[i + 2];
      ix[i + 2] = k;
    }
}

/**
 * One closed, smooth body from a surface that may be cut into parts: a distance grid round it, joined with a
 * neck that tapers along `points` (the organ's own axis, body first), meshed again.
 */
export function healed(surface: BufferGeometry, points: Vector3[], neckRadius: number, cell = 0.0011): BufferGeometry {
  surface.computeBoundingBox();
  const lo = surface.boundingBox!.min.clone().subScalar(0.011), hi = surface.boundingBox!.max.clone().addScalar(0.011);
  const n = (a: number, b: number) => Math.ceil((b - a) / cell) + 1;
  const g: Grid = { nx: n(lo.x, hi.x), ny: n(lo.y, hi.y), nz: n(lo.z, hi.z), cell, origin: [lo.x, lo.y, lo.z] };
  const near = nearestTo(surface, 0.0075);
  const pos = surface.getAttribute("position"), nor = surface.getAttribute("normal");
  const d = new Float32Array(g.nx * g.ny * g.nz).fill(0.02);
  const p = new Vector3(), a = new Vector3(), b = new Vector3(), c = new Vector3();
  // what the outside air reaches without crossing the surface is outside; a seam between parts is too narrow for it
  const size = d.length;
  const gap = new Float32Array(size).fill(1);
  const plane = new Float32Array(size);
  let i = 0;
  for (let z = 0; z < g.nz; z++)
    for (let y = 0; y < g.ny; y++)
      for (let x = 0; x < g.nx; x++, i++) {
        p.set(lo.x + x * cell, lo.y + y * cell, lo.z + z * cell);
        const hit = near(p);
        if (hit.index < 0) continue;
        const k = hit.index;
        gap[i] = hit.d;
        plane[i] = (p.x - pos.getX(k)) * nor.getX(k) + (p.y - pos.getY(k)) * nor.getY(k) + (p.z - pos.getZ(k)) * nor.getZ(k);
      }
  const barrier = 0.0027;
  const outside = new Uint8Array(size);
  const stack = [0];
  outside[0] = 1;
  while (stack.length) {
    const k = stack.pop()!;
    const x = k % g.nx, y = Math.floor(k / g.nx) % g.ny, z = Math.floor(k / (g.nx * g.ny));
    for (const [q, ok] of [[k - 1, x > 0], [k + 1, x < g.nx - 1], [k - g.nx, y > 0], [k + g.nx, y < g.ny - 1], [k - g.nx * g.ny, z > 0], [k + g.nx * g.ny, z < g.nz - 1]] as [number, boolean][])
      if (ok && !outside[q] && gap[q] > barrier) {
        outside[q] = 1;
        stack.push(q);
      }
  }
  i = 0;
  for (let z = 0; z < g.nz; z++)
    for (let y = 0; y < g.ny; y++)
      for (let x = 0; x < g.nx; x++, i++) {
        p.set(lo.x + x * cell, lo.y + y * cell, lo.z + z * cell);
        let v = gap[i] <= barrier ? clampTo(plane[i], barrier) : outside[i] ? Math.min(0.02, gap[i]) : -Math.min(0.02, gap[i]);
        for (let q = 0; q < points.length - 1; q++) {
          a.copy(points[q]);
          b.copy(points[q + 1]);
          const ab = c.copy(b).sub(a), t = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / ab.lengthSq()));
          const u = (q + t) / (points.length - 1);
          const r = neckRadius * (2 - smooth(0.1, 1, u));
          const e = p.distanceTo(a.addScaledVector(ab, t)) - r;
          const h = Math.max(0.008 - Math.abs(v - e), 0) / 0.008;
          v = Math.min(v, e) - h * h * 0.002;
        }
        d[i] = v;
      }
  // two rounds of smoothing take the seams and the grid out of it
  const sy = g.nx, sz = g.nx * g.ny;
  for (let round = 0; round < 3; round++) {
    const src = d.slice();
    for (let z = 1; z < g.nz - 1; z++)
      for (let y = 1; y < g.ny - 1; y++)
        for (let x = 1; x < g.nx - 1; x++) {
          const k = x + y * sy + z * sz;
          d[k] = src[k] * 0.4 + 0.1 * (src[k - 1] + src[k + 1] + src[k - sy] + src[k + sy] + src[k - sz] + src[k + sz]);
        }
  }
  const mesh = surfaceNets(g, d, netBuffers(40000));
  const out = new BufferGeometry();
  out.setAttribute("position", new BufferAttribute(mesh.position.slice(0, mesh.vertices * 3), 3));
  out.setAttribute("normal", new BufferAttribute(mesh.normal.slice(0, mesh.vertices * 3), 3));
  out.setIndex(new BufferAttribute(mesh.index.slice(0, mesh.indices), 1));
  smoothSurface(out, 3);
  return out;
}

/** Relax a mesh (each vertex towards the mean of its neighbours). */
export function smoothSurface(g: BufferGeometry, rounds: number): void {
  const pos = g.getAttribute("position");
  const ix = g.index!.array;
  const sum = new Float32Array(pos.count * 3), n = new Float32Array(pos.count);
  for (let r = 0; r < rounds; r++) {
    sum.fill(0);
    n.fill(0);
    for (let t = 0; t < ix.length; t += 3)
      for (let e = 0; e < 3; e++) {
        const a = ix[t + e], b = ix[t + ((e + 1) % 3)];
        sum[a * 3] += pos.getX(b); sum[a * 3 + 1] += pos.getY(b); sum[a * 3 + 2] += pos.getZ(b);
        sum[b * 3] += pos.getX(a); sum[b * 3 + 1] += pos.getY(a); sum[b * 3 + 2] += pos.getZ(a);
        n[a]++;
        n[b]++;
      }
    for (let i = 0; i < pos.count; i++) if (n[i]) pos.setXYZ(i, pos.getX(i) * 0.4 + (0.6 * sum[i * 3]) / n[i], pos.getY(i) * 0.4 + (0.6 * sum[i * 3 + 1]) / n[i], pos.getZ(i) * 0.4 + (0.6 * sum[i * 3 + 2]) / n[i]);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
}

/** The cone kept clear from the scope to the target: what lies in it is moved the way it would fall. */
export interface Sight {
  from: Vector3;
  to: Vector3;
  /** Which way things fall (unit). */
  down: Vector3;
}

/** How far (m) a point has to fall to leave the line of sight clear by `clear` m at the target. */
function fallOf(p: Vector3, s: Sight, clear: number): number {
  const axis = s.to.clone().sub(s.from);
  const len = axis.length();
  axis.divideScalar(len);
  const rel = p.clone().sub(s.from);
  const t = rel.dot(axis);
  if (t < -0.02) return 0;
  // the direction of falling, square to the line of sight
  const d = s.down.clone().addScaledVector(axis, -s.down.dot(axis)).normalize();
  const side = new Vector3().crossVectors(axis, d);
  const x = rel.dot(side);
  const y = rel.dot(d);
  const R = clear * (0.55 + 0.45 * Math.min(1, t / len));
  const width = smooth(R * 4.2, R * 1.1, Math.abs(x));
  const past = 1 - smooth(len * 1.05, len * 1.5, t);
  // points above the lower edge of the cone come down to it, closer together the higher they were
  const edge = R;
  if (y > edge + 0.03) return 0;
  const over = edge - y;
  if (over < -0.03) return 0;
  const soft = 0.012;
  const need = over <= -soft ? 0 : over >= soft ? over * 0.86 : ((over + soft) ** 2 / (4 * soft)) * 0.93;
  return Math.max(0, need) * width * past;
}

/**
 * A great solid organ the case has no surface for, whose rough extent (a ball round each point) would swallow the
 * scope or the target: drawn as what the scope sees of it — its undersurface, lifted clear above and behind the target.
 */
export function undersurface(points: Vector3[], radius: number, s: Sight): BufferGeometry {
  const half = 0.14, cell = 0.0038;
  const n = Math.ceil((half * 2) / cell) + 1;
  const g: Grid = { nx: n, ny: n, nz: n, cell, origin: [s.to.x - half, s.to.y - half, s.to.z - half] };
  const axis = s.to.clone().sub(s.from);
  const len = axis.length();
  axis.divideScalar(len);
  const up = s.down.clone().addScaledVector(axis, -s.down.dot(axis)).normalize().negate();
  const face = up.multiplyScalar(0.8).addScaledVector(axis, 0.6);
  const d = new Float32Array(n ** 3);
  const p = new Vector3(), rel = new Vector3();
  let i = 0;
  for (let z = 0; z < n; z++)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++, i++) {
        p.set(g.origin[0] + x * cell, g.origin[1] + y * cell, g.origin[2] + z * cell);
        const edge = Math.min(x, y, z, n - 1 - x, n - 1 - y, n - 1 - z) === 0;
        rel.copy(p).sub(s.from);
        const t = Math.min(len, Math.max(-0.05, rel.dot(axis)));
        const sight = 0.03 - rel.addScaledVector(axis, -t).length();
        const under = 0.007 - p.clone().sub(s.to).dot(face) + 0.004 * noise3(p.x * 26, p.y * 26, p.z * 26);
        const ball = Math.min(...points.map((q) => p.distanceTo(q))) - radius;
        const k = 0.016, h = Math.max(k - Math.abs(sight - under), 0) / k;
        d[i] = edge ? 0.01 : Math.max(ball, Math.max(sight, under) + h * h * k * 0.25);
      }
  const mesh = surfaceNets(g, d, netBuffers(60000));
  const out = new BufferGeometry();
  out.setAttribute("position", new BufferAttribute(mesh.position.slice(0, mesh.vertices * 3), 3));
  out.setIndex(new BufferAttribute(mesh.index.slice(0, mesh.indices), 1));
  smoothSurface(out, 2);
  return out;
}

/** Let a hollow organ fall clear of the line of sight, and flatten as an empty one does. */
export function settle(g: BufferGeometry, s: Sight, clear: number, empty: number): void {
  const pos = g.getAttribute("position");
  g.computeBoundingBox();
  const back = g.boundingBox!.min.z;
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.z = back + (v.z - back) * (1 - empty);
    v.addScaledVector(s.down, fallOf(v, s, clear));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  pos.needsUpdate = true;
  smoothSurface(g, 14);
}

/** A soft relief on a surface (m), so no organ is a perfect ellipsoid. */
export function relief(g: BufferGeometry, scale: number, height: number, seed: number): void {
  const pos = g.getAttribute("position");
  const nor = g.getAttribute("normal");
  const v = new Vector3(), n = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    v.addScaledVector(n, fbm3(v.x * scale + seed, v.y * scale, v.z * scale, 3) * height);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
}

/** The abdominal wall from inside, lifted by the gas. */
export function abdominalWall(centre: Vector3): BufferGeometry {
  const g = mergeVertices(new SphereGeometry(1, 110, 80).deleteAttribute("uv") as BufferGeometry, 1e-5);
  const pos = g.getAttribute("position");
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = 1 + 0.035 * fbm3(v.x * 2.2, v.y * 2.2, v.z * 2.2 + 5, 3) + 0.006 * Math.sin(v.x * 34 + 2 * noise3(v.y * 3, v.z * 3, 1));
    pos.setXYZ(i, centre.x + v.x * 0.205 * k, centre.y + v.y * 0.235 * k, centre.z + v.z * 0.121 * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Omental fat and mesocolon below the operative field: a lobulated sheet lying on the retroperitoneum. */
export function omentum(target: Vector3, s: Sight): BufferGeometry {
  const NX = 190, NY = 150;
  const pos: number[] = [];
  const index: number[] = [];
  const v = new Vector3();
  for (let j = 0; j <= NY; j++)
    for (let i = 0; i <= NX; i++) {
      const x = target.x - 0.17 + (0.32 * i) / NX;
      const y = target.y - 0.17 + (0.185 * j) / NY;
      const big = fbm3(x * 26, y * 26, 3.3, 3);
      const lobes = 1 - Math.abs(noise3(x * 95 + big, y * 95, 1.7));
      const small = 1 - Math.abs(noise3(x * 230, y * 230 + big * 2, 6.1));
      const ridge = 0.010 * Math.exp(-(((y - target.y + 0.062 + 0.018 * Math.sin(x * 40)) / 0.016) ** 2));
      const dive = smooth(target.y - 0.034, target.y + 0.012, y);
      const z = target.z + 0.004 + (0.011 * big + 0.0042 * lobes * lobes + 0.001 * small * small) * (1 - 0.85 * dive) + ridge - 0.05 * dive;
      v.set(x, y, z);
      v.addScaledVector(s.down, fallOf(v, s, 0.024));
      pos.push(v.x, v.y, v.z);
    }
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX; i++) {
      const a = i + j * (NX + 1), b = a + 1, c = a + NX + 1, d = c + 1;
      index.push(a, b, d, a, d, c);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  smoothSurface(g, 5);
  return g;
}

/**
 * The peritoneum behind the target (the lesser omentum side): a soft sheet across the line of sight, beyond
 * everything the operation touches, so the field never opens on nothing.
 */
export function backdrop(target: Vector3, view: Vector3, up: Vector3): BufferGeometry {
  const right = new Vector3().crossVectors(view, up).normalize();
  const top = new Vector3().crossVectors(right, view);
  const N = 110;
  const pos: number[] = [], index: number[] = [];
  const v = new Vector3();
  for (let j = 0; j <= N; j++)
    for (let i = 0; i <= N; i++) {
      const x = -0.085 + (0.17 * i) / N, y = -0.07 + (0.12 * j) / N;
      const fold = fbm3(x * 34, y * 34, 8.1, 3);
      const deep = 0.021 + 0.30 * Math.max(0, y) * smooth(0, 0.05, y) - 0.10 * Math.max(0, -y) + 0.05 * Math.abs(x + 0.01) + 0.0048 * fold + 0.0022 * Math.abs(noise3(x * 150 + fold, y * 110, 2.2));
      v.copy(target).addScaledVector(right, x).addScaledVector(top, y).addScaledVector(view, deep);
      pos.push(v.x, v.y, v.z);
    }
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const a = i + j * (N + 1), b = a + 1, c = a + N + 1, d = c + 1;
      index.push(a, b, d, a, d, c);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  smoothSurface(g, 2);
  return g;
}

/** Nearest distances from `points` to the vertices of a surface (m, capped at `cap`), by a hash grid. */
export function nearestTo(surface: BufferGeometry, cap: number): (p: Vector3) => { d: number; index: number } {
  const pos = surface.getAttribute("position");
  const cells = new Map<number, number[]>();
  const key = (x: number, y: number, z: number): number => (Math.floor(x / cap) + 512) * 1048576 + (Math.floor(y / cap) + 512) * 1024 + (Math.floor(z / cap) + 512);
  for (let i = 0; i < pos.count; i++) {
    const k = key(pos.getX(i), pos.getY(i), pos.getZ(i));
    const list = cells.get(k);
    if (list) list.push(i);
    else cells.set(k, [i]);
  }
  return (p) => {
    let best = cap * cap, index = -1;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (let c = -1; c <= 1; c++)
          for (const i of cells.get(key(p.x + a * cap, p.y + b * cap, p.z + c * cap)) ?? []) {
            const d = (pos.getX(i) - p.x) ** 2 + (pos.getY(i) - p.y) ** 2 + (pos.getZ(i) - p.z) ** 2;
            if (d < best) {
              best = d;
              index = i;
            }
          }
    return { d: Math.sqrt(best), index };
  };
}

/** The `aField` attribute (mobility, position along the specimen, extra) for a surface. */
export function fieldAttribute(g: BufferGeometry, of: (p: Vector3, i: number) => readonly [number, number, number]): void {
  const pos = g.getAttribute("position");
  const out = new Float32Array(pos.count * 3);
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) out.set(of(v.fromBufferAttribute(pos, i), i), i * 3);
  g.setAttribute("aField", new BufferAttribute(out, 3));
}

/**
 * An open wound as the surgeon sees it: the skin and fat round the opening, the cut edge going down to the
 * floor of the wound, and the drapes beyond. `out` points out of the wound toward the surgeon; `radius` is how
 * wide the opening is and `depth` how far the floor lies below the skin (m).
 */
/**
 * The skin of a whole field, with an opening for each wound: one sheet, so that two wounds lie in one skin and
 * nothing shows between them. `holes` are given in the plane of the skin: u across the line of sight, v along it.
 */
/**
 * Turn every triangle of a flat sheet to face upwards. Cutting a shape with holes can leave a triangle wound
 * the other way round, and one of those lights as a pale flap of skin where the skin is smooth.
 */
function faceUp(g: BufferGeometry): void {
  const pos = g.getAttribute("position");
  const index = g.getIndex();
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const at = (i: number): number => (index ? index.getX(i) : i);
  const count = index ? index.count : pos.count;
  for (let t = 0; t + 2 < count; t += 3) {
    const i = at(t), j = at(t + 1), k = at(t + 2);
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, j).sub(a);
    c.fromBufferAttribute(pos, k).sub(a);
    if (b.cross(c).y >= 0) continue;
    if (index) {
      index.setX(t + 1, k);
      index.setX(t + 2, j);
    } else {
      a.fromBufferAttribute(pos, j);
      b.fromBufferAttribute(pos, k);
      pos.setXYZ(j, b.x, b.y, b.z);
      pos.setXYZ(k, a.x, a.y, a.z);
    }
  }
  if (index) index.needsUpdate = true;
  else pos.needsUpdate = true;
}

export function skinSheet(centre: Vector3, out: Vector3, outer: number, holes: readonly { u: number; v: number; ru: number; rv: number; turn: number }[], curve = 0): BufferGeometry {
  const shape = new Shape();
  shape.absellipse(0, 0, outer, outer, 0, Math.PI * 2, false, 0);
  for (const h of holes) {
    const path = new Path();
    path.absellipse(h.u, h.v, h.ru, h.rv, 0, Math.PI * 2, true, h.turn);
    shape.holes.push(path);
  }
  const g = new ShapeGeometry(shape, 64) as BufferGeometry;
  g.rotateX(-Math.PI / 2);
  faceUp(g);
  // a little relief, so the skin is not a flat card
  const pos = g.getAttribute("position");
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // the body is round: the skin falls away to either side of the limb or the belly, so the field reads as a part of a person
    // the sheet is cut into long thin triangles round its opening: a strong relief buckles them into flaps, so it is gentle
    pos.setY(i, 0.0007 * fbm3(v.x * 30, v.z * 30, 2, 2) - roll(curve, v.x));
  }
  g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), out.clone().normalize()));
  g.translate(centre.x, centre.y, centre.z);
  g.computeVertexNormals();
  return g;
}

/**
 * How far the skin has fallen away `x` to the side of a body of radius `curve`: round the body while it is
 * in sight, then straight on down the way the body was going, so the towels hang off the side of the limb.
 */
/** Squash a surface towards the plane it lies in, so a layer of tissue reads as a layer. */
export function flatten(g: BufferGeometry, normal: Vector3, by: number): void {
  const pos = g.getAttribute("position");
  const n = normal.clone().normalize();
  const c = new Vector3(), v = new Vector3();
  for (let i = 0; i < pos.count; i++) c.add(v.fromBufferAttribute(pos, i));
  c.divideScalar(Math.max(1, pos.count));
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const d = v.clone().sub(c).dot(n);
    v.addScaledVector(n, -d * (1 - by));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
}

export function roll(curve: number, x: number): number {
  if (!curve) return 0;
  const d = Math.abs(x), knee = curve * 0.86;
  if (d <= knee) return curve - Math.sqrt(curve * curve - d * d);
  const at = curve - Math.sqrt(curve * curve - knee * knee);
  return at + ((d - knee) * knee) / Math.sqrt(curve * curve - knee * knee);
}

/** The towels round a whole field: a ring from `inner` outwards, following the body, facing the surgeon. */
export function drapeRing(centre: Vector3, out: Vector3, inner: number, curve = 0): BufferGeometry {
  const g = new RingGeometry(inner, inner * 6, 56, 14).rotateX(-Math.PI / 2) as BufferGeometry;
  if (curve) {
    const pos = g.getAttribute("position");
    const v = new Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      // the towels hang off the body, but never so far that they fall out of the picture altogether
      pos.setY(i, -Math.min(roll(curve, v.x), curve * 2.2));
    }
  }
  g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), out.clone().normalize()));
  g.translate(centre.x, centre.y, centre.z);
  g.computeVertexNormals();
  return g;
}

export function openWound(centre: Vector3, out: Vector3, radius: number, up: number, down: number, stretch = 1, along?: Vector3): { skin: BufferGeometry; edge: BufferGeometry; floor: BufferGeometry; drape: BufferGeometry } {
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), out.clone().normalize());
  const n = out.clone().normalize();
  const lift = centre.clone().addScaledVector(n, up);
  // an incision is longer than it is wide: the wound is stretched along the cut, which lies at `spin` in its plane
  const zWorld = new Vector3(0, 0, 1).applyQuaternion(turn);
  const n0 = out.clone().normalize();
  const spin = along ? Math.atan2(zWorld.clone().cross(along).dot(n0), zWorld.dot(along)) : 0;
  const place = (g: BufferGeometry, at: Vector3): BufferGeometry => {
    if (stretch !== 1) g.scale(1, 1, stretch);
    if (spin) g.rotateY(spin);
    g.applyQuaternion(turn);
    g.translate(at.x, at.y, at.z);
    g.computeVertexNormals();
    return g;
  };
  // the skin and fat lying round the opening, rumpled a little as skin is
  const skin = new RingGeometry(radius, radius * 2.6, 72, 3).rotateX(-Math.PI / 2) as BufferGeometry;
  const pos = skin.getAttribute("position");
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const r = Math.hypot(v.x, v.z);
    pos.setY(i, 0.004 * Math.exp(-(((r - radius) / (radius * 1.6)) ** 2)) + 0.0012 * fbm3(v.x * 90, v.z * 90, 3, 3));
  }
  // the cut edge, from the skin down to the floor of the wound
  const deep = up + down;
  const edge = new CylinderGeometry(radius, radius * 0.92, deep, 64, 3, true).translate(0, -deep / 2, 0) as BufferGeometry;
  const ep = edge.getAttribute("position");
  for (let i = 0; i < ep.count; i++) {
    v.fromBufferAttribute(ep, i);
    const k = 1 + 0.07 * fbm3(v.x * 70, v.y * 70, v.z * 70, 3);
    ep.setXYZ(i, v.x * k, v.y, v.z * k);
  }
  // the floor: the tissue not yet cut, so that the wound is never a hole into nothing
  const floor = new CircleGeometry(radius * 0.94, 64, 0, Math.PI * 2).rotateX(-Math.PI / 2) as BufferGeometry;
  const fp = floor.getAttribute("position");
  for (let i = 0; i < fp.count; i++) {
    v.fromBufferAttribute(fp, i);
    fp.setY(i, -0.0025 * (1 - Math.hypot(v.x, v.z) / (radius * 0.94)) + 0.0012 * fbm3(v.x * 80, v.z * 80, 7, 3));
  }
  const drape = new RingGeometry(radius * 2.55, radius * 26, 48, 1).rotateX(-Math.PI / 2) as BufferGeometry;
  return {
    skin: place(skin, lift),
    edge: place(edge, lift),
    floor: place(floor, centre.clone().addScaledVector(n, -down)),
    drape: place(drape, lift.clone().addScaledVector(n, 0.004)),
  };
}
