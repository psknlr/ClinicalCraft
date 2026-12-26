/**
 * What lies under the pointer, read from the picture itself: the pickable surfaces are drawn once more
 * into a single pixel, each writing its number and the tissue's position at rest — so a pick is right
 * however the tissue is pulled.
 */
import { DoubleSide, FloatType, NearestFilter, RGBAFormat, Scene, ShaderMaterial, Vector3, WebGLRenderTarget, type Camera, type Mesh, type PerspectiveCamera, type WebGLRenderer } from "three";
import { DEFORM_GLSL, type MotionUniforms } from "./deform.js";

export type Target = { kind: "tube"; handle: string } | { kind: "organ"; id: string } | { kind: "cover" } | { kind: "other" };

export interface Hit {
  target: Target;
  /** Position at rest (patient frame) and as it lies now. */
  rest: Vector3;
  depth: number;
}

const VERT = /* glsl */ `
#ifdef HAS_FIELD
attribute vec3 aField;
#endif
uniform vec2 uMob;
uniform float uGrow;
varying vec3 vRest;
varying float vDepth;
${DEFORM_GLSL}
void main() {
#ifdef HAS_FIELD
  vec2 f = aField.xy;
#else
  vec2 f = uMob;
#endif
  vRest = position;
  vec4 p = modelViewMatrix * vec4(position + normal * uGrow + lapMove(position, f.x, f.y), 1.0);
  vDepth = -p.z;
  gl_Position = projectionMatrix * p;
}`;
const FRAG = /* glsl */ `
precision highp float;
uniform float uId;
varying vec3 vRest;
varying float vDepth;
void main() { gl_FragColor = vec4(vRest, uId + clamp(vDepth, 0.0, 0.999)); }`;

export class Picker {
  private readonly rt = new WebGLRenderTarget(1, 1, { type: FloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter });
  private readonly scene = new Scene();
  private readonly entries: { mesh: Mesh; copy: Mesh; target: Target }[] = [];
  private readonly out = new Float32Array(4);

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly motion: MotionUniforms,
  ) {}

  /** Make `mesh` pickable; `grow` (m) widens a thin one. */
  add(mesh: Mesh, target: Target, o: { mob?: number; along?: number; attributes?: boolean; grow?: number }): void {
    const mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: DoubleSide,
      defines: o.attributes ? { HAS_FIELD: "" } : {},
      uniforms: { ...this.motion, uId: { value: this.entries.length + 1 }, uMob: { value: { x: o.mob ?? 0, y: o.along ?? -1 } }, uGrow: { value: o.grow ?? 0 } },
    });
    const copy = mesh.clone() as Mesh;
    copy.material = mat;
    copy.frustumCulled = false;
    this.scene.add(copy);
    this.entries.push({ mesh, copy, target });
  }

  remove(match: (t: Target) => boolean): void {
    for (let i = this.entries.length - 1; i >= 0; i--)
      if (match(this.entries[i].target)) {
        this.scene.remove(this.entries[i].copy);
        (this.entries[i].copy.material as ShaderMaterial).dispose();
        this.entries.splice(i, 1);
      }
    this.entries.forEach((e, i) => ((e.copy.material as ShaderMaterial).uniforms.uId.value = i + 1));
  }

  /** The surface at normalised image coordinates (0–1 from the top left of the undistorted picture). */
  at(camera: PerspectiveCamera, u: number, v: number): Hit | null {
    if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return null;
    const W = 1000, H = 1000;
    for (const e of this.entries) e.copy.visible = e.mesh.visible;
    camera.setViewOffset(W, H, Math.min(W - 1, Math.floor(u * W)), Math.min(H - 1, Math.floor(v * H)), 1, 1);
    const before = this.renderer.getRenderTarget();
    const shadows = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setRenderTarget(this.rt);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(this.scene, camera as Camera);
    this.renderer.readRenderTargetPixels(this.rt, 0, 0, 1, 1, this.out);
    this.renderer.setRenderTarget(before);
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.shadowMap.autoUpdate = shadows;
    camera.clearViewOffset();
    const id = Math.floor(this.out[3]);
    const e = this.entries[id - 1];
    return e ? { target: e.target, rest: new Vector3(this.out[0], this.out[1], this.out[2]), depth: this.out[3] - id } : null;
  }

  dispose(): void {
    this.remove(() => true);
    this.rt.dispose();
  }
}
