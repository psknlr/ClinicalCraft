/**
 * Smoke from the energy instruments, and drops of blood and bile: one small pool of soft sprites.
 */
import { AddEquation, BufferAttribute, BufferGeometry, CustomBlending, DynamicDrawUsage, OneMinusSrcAlphaFactor, Points, ShaderMaterial, SrcAlphaFactor, Vector3 } from "three";
import { seeded } from "./noise.js";

const MAX = 420;

interface Particle {
  p: Vector3;
  v: Vector3;
  age: number;
  life: number;
  size: number;
  kind: 0 | 1 | 2;
}

export class Particles {
  readonly points: Points;
  private readonly live: Particle[] = [];
  private readonly rnd = seeded(5);
  private readonly pos = new Float32Array(MAX * 3);
  private readonly data = new Float32Array(MAX * 3);

  constructor() {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    g.setAttribute("aData", new BufferAttribute(this.data, 3).setUsage(DynamicDrawUsage));
    const m = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: SrcAlphaFactor,
      blendDst: OneMinusSrcAlphaFactor,
      uniforms: { uScale: { value: 400 } },
      vertexShader: /* glsl */ `
        attribute vec3 aData; uniform float uScale; varying vec3 vData;
        void main() { vData = aData; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_PointSize = clamp(aData.x * uScale / max(-p.z, 0.004), 1.0, 380.0); }`,
      fragmentShader: /* glsl */ `
        precision highp float; varying vec3 vData;
        void main() {
          vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard;
          if (vData.z < 0.5) { float a = (1.0 - r); gl_FragColor = vec4(vec3(0.72, 0.69, 0.66), a * a * 0.16 * vData.y); }
          else { vec3 n = vec3(q, sqrt(1.0 - r)); vec3 c = vData.z < 1.5 ? vec3(0.24, 0.005, 0.004) : vec3(0.36, 0.28, 0.03); gl_FragColor = vec4(c * (0.4 + 0.9 * n.z) + pow(n.z, 60.0) * 0.5, vData.y); }
        }`,
    });
    this.points = new Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  private emit(p: Vector3, v: Vector3, life: number, size: number, kind: 0 | 1 | 2): void {
    if (this.live.length >= MAX) this.live.shift();
    this.live.push({ p: p.clone(), v, age: 0, life, size, kind });
  }

  smoke(at: Vector3, up: Vector3): void {
    const r = this.rnd;
    this.emit(at, up.clone().multiplyScalar(0.014 + 0.014 * r()).add(new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.012)), 1.6 + 1.4 * r(), 0.0032, 0);
  }

  /** A spurt from a cut vessel (`kind` 1 blood, 2 bile). */
  spurt(at: Vector3, along: Vector3, force: number, kind: 1 | 2): void {
    const r = this.rnd;
    this.emit(at, along.clone().multiplyScalar(force * (0.7 + 0.5 * r())).add(new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(force * 0.35)), 0.35 + 0.2 * r(), 0.00022 + 0.00045 * r() * r(), kind);
  }

  tick(dt: number, down: Vector3, viewHeight: number): void {
    (this.points.material as ShaderMaterial).uniforms.uScale.value = viewHeight * 1.7;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const q = this.live[i];
      q.age += dt;
      if (q.age >= q.life) {
        this.live.splice(i, 1);
        continue;
      }
      if (q.kind) q.v.addScaledVector(down, dt * 0.55);
      else {
        q.v.multiplyScalar(1 - dt * 0.8);
        q.size += dt * 0.0085;
      }
      q.p.addScaledVector(q.v, dt);
    }
    const n = this.live.length;
    for (let i = 0; i < n; i++) {
      const q = this.live[i];
      q.p.toArray(this.pos, i * 3);
      const t = q.age / q.life;
      this.data[i * 3] = q.size;
      this.data[i * 3 + 1] = q.kind ? 1 : Math.min(1, t * 6) * (1 - t);
      this.data[i * 3 + 2] = q.kind;
    }
    const g = this.points.geometry;
    g.setDrawRange(0, n);
    g.getAttribute("position").needsUpdate = true;
    g.getAttribute("aData").needsUpdate = true;
  }

  get smoking(): number {
    return this.live.filter((q) => !q.kind).length / 60;
  }

  dispose(): void {
    this.points.geometry.dispose();
    (this.points.material as ShaderMaterial).dispose();
  }
}
