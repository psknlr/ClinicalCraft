/**
 * The camera of the lifelike hospital (docs/HOSPITAL.md): the scene in high dynamic range with smooth edges, contact
 * shading where things meet — under a bed, along the skirting, behind a monitor —, a little glow round the ceiling
 * panels, a filmic finish. The bedside view has a finish of its own (bedside/post.ts), made for a patient an arm's
 * length away; this one is made for a room.
 */
import {
  ClampToEdgeWrapping,
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  NearestFilter,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  RedFormat,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  UnsignedIntType,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type IUniform,
  type PerspectiveCamera,
  type WebGLRenderer,
} from "three";

const VERT = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

const AO_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tDepth;
uniform mat4 uProj;
uniform mat4 uInv;
uniform vec2 uSize;
uniform vec2 uFull;
/* where the depth was really measured: read between two pixels, a long wall would come out in steps */
vec3 at(vec2 uv) {
  uv = (floor(uv * uFull + 0.25) + 0.5) / uFull;
  vec4 p = uInv * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
void main() {
  vec3 p = at(vUv);
  if (p.z < -45.0) { gl_FragColor = vec4(1.0); return; }
  vec2 px = 1.0 / uFull;
  vec3 dx = at(vUv + vec2(px.x, 0.0)) - p, dx2 = p - at(vUv - vec2(px.x, 0.0));
  vec3 dy = at(vUv + vec2(0.0, px.y)) - p, dy2 = p - at(vUv - vec2(0.0, px.y));
  vec3 n = normalize(cross(abs(dx.z) < abs(dx2.z) ? dx : dx2, abs(dy.z) < abs(dy2.z) ? dy : dy2));
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  float occ = 0.0;
  for (int s = 0; s < 2; s++) {
    float R = s == 0 ? 0.10 : 0.55;
    float r = min(0.28, R * uProj[1][1] * 0.5 / max(-p.z, 0.3));
    float sum = 0.0;
    for (int i = 0; i < 9; i++) {
      float a = float(i) * 2.399963 + jitter + float(s) * 1.3;
      float k = sqrt((float(i) + 0.5) / 9.0);
      vec3 q = at(vUv + vec2(cos(a) * uSize.y / uSize.x, sin(a)) * r * k) - p;
      float d = length(q);
      sum += max(0.0, dot(n, q) / max(d, 1e-4) - 0.12) * (1.0 - smoothstep(R * 0.7, R * 1.8, d));
    }
    occ += sum / 9.0 * (s == 0 ? 0.75 : 1.15);
  }
  gl_FragColor = vec4(clamp(1.0 - occ * 1.25, 0.0, 1.0), 0.0, 0.0, 1.0);
}`;

const BRIGHT_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uPx;
void main() {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) c += min(texture2D(tMap, vUv + vec2(i < 2 ? -1.0 : 1.0, mod(float(i), 2.0) < 1.0 ? -1.0 : 1.0) * uPx).rgb, vec3(6.0));
  c *= 0.25;
  gl_FragColor = vec4(c * smoothstep(1.3, 3.2, max(c.r, max(c.g, c.b))), 1.0);
}`;

const BLUR_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uDir;
void main() {
  vec3 c = texture2D(tMap, vUv).rgb * 0.227;
  c += (texture2D(tMap, vUv + uDir * 1.385).rgb + texture2D(tMap, vUv - uDir * 1.385).rgb) * 0.316;
  c += (texture2D(tMap, vUv + uDir * 3.231).rgb + texture2D(tMap, vUv - uDir * 3.231).rgb) * 0.0703;
  gl_FragColor = vec4(c, 1.0);
}`;

const FINAL_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tMap;
uniform sampler2D tAo;
uniform sampler2D tBloom;
uniform vec2 uAoPx;
uniform float uTime;
uniform float uExposure;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = texture2D(tMap, vUv).rgb;
  float ao = 0.0;
  for (int i = 0; i < 9; i++) ao += texture2D(tAo, vUv + (vec2(mod(float(i), 3.0), floor(float(i) / 3.0)) - 1.0) * uAoPx).r;
  ao /= 9.0;
  float l = max(c.r, max(c.g, c.b));
  ao = mix(ao, 1.0, smoothstep(1.0, 2.2, l));
  // light that gets into a corner has come off the walls: it is warmer than the shade
  c *= mix(vec3(ao * ao * 0.9 + 0.08, ao * ao * 0.93 + 0.05, ao * ao * 0.95 + 0.04), vec3(1.0), ao);
  c += texture2D(tBloom, vUv).rgb * 0.13;
  c *= uExposure;
  // a filmic curve that keeps a white wall white and a lamp from burning out to a flat patch
  vec3 per = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  float m = max(1e-4, max(c.r, max(c.g, c.b))), t = (m * (2.51 * m + 0.03)) / (m * (2.43 * m + 0.59) + 0.14);
  c = clamp(mix(c / m * t, per, 0.5 + 0.5 * smoothstep(0.8, 3.0, m)), 0.0, 1.0);
  c = pow(c, vec3(1.0 / 2.2));
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.18);
  vec2 q = vUv * 2.0 - 1.0;
  c *= 1.0 - 0.14 * smoothstep(0.6, 2.0, dot(q, q));
  c += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.008;
  gl_FragColor = vec4(c, 1.0);
}`;

export interface Finish {
  /** Draw `scene` through `camera` into the rectangle (drawn pixels, from the bottom left) of the canvas. */
  render(scene: Scene, camera: Camera, rect: readonly [number, number, number, number], exposure: number, time: number): void;
  dispose(): void;
}

export function createFinish(renderer: WebGLRenderer): Finish {
  let w = 0, h = 0;
  const target = (o: object): WebGLRenderTarget => new WebGLRenderTarget(1, 1, { minFilter: LinearFilter, magFilter: LinearFilter, wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping, depthBuffer: false, type: HalfFloatType, format: RGBAFormat, ...o });
  let main: WebGLRenderTarget | null = null;
  const ao = target({ format: RedFormat, type: UnsignedByteType }), b0 = target({}), b1 = target({});
  const u = <T>(value: T): IUniform<T> => ({ value });
  const mat = (fragmentShader: string, uniforms: Record<string, IUniform>): ShaderMaterial => new ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false });
  const mAo = mat(AO_FRAG, { tDepth: u(null), uProj: u(new Matrix4()), uInv: u(new Matrix4()), uSize: u(new Vector2()), uFull: u(new Vector2()) });
  const mBright = mat(BRIGHT_FRAG, { tMap: u(null), uPx: u(new Vector2()) });
  const mBlur = mat(BLUR_FRAG, { tMap: u(null), uDir: u(new Vector2()) });
  const mFinal = mat(FINAL_FRAG, { tMap: u(null), tAo: u(ao.texture), tBloom: u(b0.texture), uAoPx: u(new Vector2()), uTime: u(0), uExposure: u(1) });
  const quad = new Mesh(new PlaneGeometry(2, 2), mFinal);
  quad.frustumCulled = false;
  const stage = new Scene();
  stage.add(quad);
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (m: ShaderMaterial, to: WebGLRenderTarget | null): void => {
    quad.material = m;
    renderer.setRenderTarget(to);
    renderer.render(stage, flat);
  };
  const fit = (nw: number, nh: number): WebGLRenderTarget => {
    if (main && nw === w && nh === h) return main;
    w = nw;
    h = nh;
    main?.depthTexture?.dispose();
    main?.dispose();
    const depth = new DepthTexture(w, h, UnsignedIntType);
    depth.minFilter = depth.magFilter = NearestFilter;
    main = target({ depthBuffer: true, depthTexture: depth, samples: 4 });
    main.setSize(w, h);
    const part = (x: number, k: number): number => Math.max(1, Math.round(x / k));
    ao.setSize(part(w, 2), part(h, 2));
    b0.setSize(part(w, 6), part(h, 6));
    b1.setSize(part(w, 6), part(h, 6));
    return main;
  };
  return {
    render(scene, camera, [x, y, rw, rh], exposure, time) {
      const t = fit(Math.max(2, rw), Math.max(2, rh));
      renderer.setRenderTarget(t);
      renderer.clear();
      renderer.render(scene, camera);
      const a = mAo.uniforms;
      a.tDepth!.value = t.depthTexture;
      (a.uProj!.value as Matrix4).copy((camera as PerspectiveCamera).projectionMatrix);
      (a.uInv!.value as Matrix4).copy((camera as PerspectiveCamera).projectionMatrixInverse);
      (a.uSize!.value as Vector2).set(ao.width, ao.height);
      (a.uFull!.value as Vector2).set(w, h);
      pass(mAo, ao);
      mBright.uniforms.tMap!.value = t.texture;
      (mBright.uniforms.uPx!.value as Vector2).set(1.5 / w, 1.5 / h);
      pass(mBright, b0);
      for (const k of [1, 2.2]) {
        mBlur.uniforms.tMap!.value = b0.texture;
        (mBlur.uniforms.uDir!.value as Vector2).set(k / b0.width, 0);
        pass(mBlur, b1);
        mBlur.uniforms.tMap!.value = b1.texture;
        (mBlur.uniforms.uDir!.value as Vector2).set(0, k / b0.height);
        pass(mBlur, b0);
      }
      const f = mFinal.uniforms;
      f.tMap!.value = t.texture;
      (f.uAoPx!.value as Vector2).set(1 / ao.width, 1 / ao.height);
      f.uTime!.value = time;
      f.uExposure!.value = exposure;
      renderer.setRenderTarget(null);
      // `setViewport` counts in the renderer's own pixels: this one is given drawn pixels
      const k = 1 / renderer.getPixelRatio();
      renderer.setViewport(x * k, y * k, rw * k, rh * k);
      pass(mFinal, null);
    },
    dispose() {
      main?.depthTexture?.dispose();
      for (const t of [main, ao, b0, b1]) t?.dispose();
      for (const m of [mAo, mBright, mBlur, mFinal]) m.dispose();
      quad.geometry.dispose();
    },
  };
}
