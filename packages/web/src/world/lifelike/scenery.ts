/**
 * What is round the lifelike hospital (docs/HOSPITAL.md): a sky with soft clouds in place of slabs, wooded hills on
 * the horizon in place of boulders, trees with a crown in place of cubes, and what polished things reflect.
 */
import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Quaternion,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Texture,
  type WebGLRenderer,
} from "three";
import type { BuildContext } from "../context.js";
import { createLcg } from "../textures.js";

/** The sky: drawn behind everything, always as far away. */
export function buildSky(sun: Vector3): Mesh {
  const m = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms: { uSun: { value: sun.clone().normalize() } },
    vertexShader: "varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }",
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 uSun;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
      float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir);
        float up = max(d.y, 0.0);
        vec3 c = mix(vec3(0.72, 0.82, 0.90), vec3(0.18, 0.40, 0.72), pow(up, 0.55));
        float s = max(dot(d, uSun), 0.0);
        c += vec3(1.0, 0.86, 0.62) * (0.16 * pow(s, 8.0) + 0.9 * pow(s, 900.0));
        vec2 q = d.xz / (up + 0.13) * 0.75;
        float k = smoothstep(0.5, 0.82, fbm(q)) * smoothstep(0.02, 0.2, up);
        c = mix(c, vec3(0.97, 0.97, 0.96) * (0.82 + 0.28 * smoothstep(0.45, 0.8, fbm(q + 0.07 * uSun.xz))), k * 0.85);
        gl_FragColor = vec4(c * 1.05, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new Mesh(new SphereGeometry(1, 32, 20), m);
  sky.name = "sky";
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  return sky;
}

/** What steel, glass and a polished floor reflect indoors: a pale room, bright panels above, a window. */
export function roomReflections(renderer: WebGLRenderer): Texture {
  const scene = new Scene(), owned: { dispose(): void }[] = [];
  scene.background = new Color("#7d8280");
  const glow = (c: string, k: number, at: [number, number, number], w: number, h: number): void => {
    const g = new PlaneGeometry(w, h), m = new MeshBasicMaterial({ color: new Color(c).multiplyScalar(k), side: DoubleSide });
    const p = new Mesh(g, m);
    p.position.set(...at);
    p.lookAt(0, 0, 0);
    scene.add(p);
    owned.push(g, m);
  };
  for (const x of [-2.6, 0, 2.6]) for (const z of [-3, 0, 3]) glow("#fff4e2", 5.5, [x, 3.2, z], 1.3, 0.55);
  glow("#dfeaf6", 2.6, [5, 0.6, 0.5], 2.6, 1.6);
  glow("#e9e6da", 0.75, [-5, 0.3, 0], 7, 3);
  glow("#e9e6da", 0.75, [0, 0.3, -5], 7, 3);
  glow("#8fb0ad", 0.35, [0, -0.9, 5], 7, 1.2);
  glow("#99a19d", 0.35, [0, -3, 0], 12, 12);
  const pmrem = new PMREMGenerator(renderer), t = pmrem.fromScene(scene, 0.03).texture;
  pmrem.dispose();
  for (const o of owned) o.dispose();
  return t;
}

/** A ball of leaves: a sphere pushed in and out. */
function crown(seed: number): BufferGeometry {
  const g = new IcosahedronGeometry(1, 4), p = g.getAttribute("position") as BufferAttribute, v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const a = Math.sin(v.x * 5.1 + seed) * Math.cos(v.y * 4.3 - seed * 1.7) * Math.sin(v.z * 4.7 + seed * 0.6), b = Math.sin(v.x * 13 - seed) * Math.sin(v.y * 11 + seed) * Math.cos(v.z * 12);
    v.multiplyScalar(1 + 0.16 * a + 0.09 * b);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Trees where the facility has them: a tapering trunk and a crown of several masses. */
export function buildTrees(ctx: BuildContext): void {
  const trees = ctx.facility.terrain?.trees ?? [];
  if (!trees.length) return;
  const rnd = createLcg(9177), m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0);
  const trunk = new InstancedMesh(new CylinderGeometry(0.12, 0.24, 1, 12), ctx.lib.get("darkwood"), trees.length);
  const per = 6, kinds = [crown(1.3), crown(4.1)].map((g, k) => new InstancedMesh(g, ctx.lib.get(k ? "leaflight" : "leaf"), trees.length * per));
  const n = [0, 0];
  trees.forEach((t, i) => {
    const H = t.h + 1.2;
    trunk.setMatrixAt(i, m.compose(new Vector3(t.x, H / 2, t.z), q.identity(), new Vector3(1, H, 1)));
    for (let k = 0; k < per; k++) {
      const a = k * 2.4 + rnd() * 1.2, r = k ? 0.75 + rnd() * 0.65 : 0, s = (k ? 0.95 : 1.45) + rnd() * 0.5, kind = (k + i) % 3 ? 0 : 1;
      q.setFromAxisAngle(up, rnd() * 6.28);
      kinds[kind]!.setMatrixAt(n[kind]!++, m.compose(new Vector3(t.x + Math.cos(a) * r, H + 0.5 + (k ? (rnd() - 0.35) * 1.3 : 0.6), t.z + Math.sin(a) * r), q, new Vector3(s, s * 0.86, s)));
    }
  });
  kinds.forEach((k, i) => (k.count = n[i]!));
  for (const x of [trunk, ...kinds]) {
    x.castShadow = x.receiveShadow = true;
    x.computeBoundingSphere();
    ctx.root.add(x);
  }
}

/** Wooded hills all round, one soft ring behind another. */
export function buildHills(ctx: BuildContext): void {
  const f = ctx.facility, b = f.bounds, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const reach = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2;
  const at: number[] = [], ix: number[] = [], N = 180;
  for (let ring = 0; ring < 2; ring++) {
    const base = at.length / 3, r = reach + 14 + ring * 16;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2, s = ring * 2.1;
      const h = (ring ? 9 : 4.5) + 2.6 * Math.sin(a * 5 + s) + 1.7 * Math.sin(a * 11 + 1 + s) + 0.7 * Math.sin(a * 37 + s) + 0.45 * Math.sin(a * 83);
      const x = Math.sin(a), z = Math.cos(a);
      at.push(cx + x * r, -1, cz + z * r, cx + x * (r + h * 0.9), h * 0.62, cz + z * (r + h * 0.9), cx + x * (r + h * 2.2), h, cz + z * (r + h * 2.2));
      if (i < N) for (const k of [0, 1]) {
        const v = base + i * 3 + k;
        ix.push(v, v + 1, v + 3, v + 1, v + 4, v + 3);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(Float32Array.from(at), 3));
  g.setIndex(ix);
  g.computeVertexNormals();
  const hills = new Mesh(g, ctx.lib.tinted("leaf", "hills", (m) => (m.side = DoubleSide)));
  hills.name = "hills";
  ctx.root.add(hills);
}
