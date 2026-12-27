/**
 * The camera chain: the scene is drawn in high dynamic range, crevices darken where the scope's light does
 * not reach (screen-space occlusion), wet highlights bloom, and the picture is finished as a laparoscope
 * shows it — barrel distortion, a round image edge, sensor grain, a smeared or fogged lens.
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
vec3 at(vec2 uv) {
  float d = texture2D(tDepth, uv).r;
  vec4 p = uInv * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
void main() {
  vec3 p = at(vUv);
  vec2 px = 1.0 / uSize;
  vec3 dx = at(vUv + vec2(px.x, 0.0)) - p, dx2 = p - at(vUv - vec2(px.x, 0.0));
  vec3 dy = at(vUv + vec2(0.0, px.y)) - p, dy2 = p - at(vUv - vec2(0.0, px.y));
  vec3 n = normalize(cross(abs(dx.z) < abs(dx2.z) ? dx : dx2, abs(dy.z) < abs(dy2.z) ? dy : dy2));
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  float occ = 0.0;
  for (int s = 0; s < 2; s++) {
    float R = s == 0 ? 0.0042 : 0.0125;
    float r = R * uProj[1][1] * 0.5 / max(-p.z, 0.004);
    float sum = 0.0;
    for (int i = 0; i < 7; i++) {
      float a = float(i) * 2.399963 + jitter + float(s);
      float k = sqrt((float(i) + 0.5) / 7.0);
      vec3 q = at(vUv + vec2(cos(a) * uSize.y / uSize.x, sin(a)) * r * k) - p;
      float d = length(q);
      sum += max(0.0, dot(n, q) / max(d, 1e-5) - 0.08) * (1.0 - smoothstep(R * 0.8, R * 2.0, d));
    }
    occ += sum / 7.0 * (s == 0 ? 0.95 : 1.05);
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
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i < 2 ? -1.0 : 1.0, mod(float(i), 2.0) < 1.0 ? -1.0 : 1.0);
    c += min(texture2D(tMap, vUv + o * uPx).rgb, vec3(12.0));
  }
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(1.1, 3.4, l), 1.0);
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
uniform vec2 uSize;
uniform vec2 uAoPx;
uniform float uTime;
uniform float uExposure;
uniform float uBlood;   // blood on the lens
uniform float uFog;     // smoke in the cavity
uniform float uSmear;   // soiled lens
uniform float uRound;   // the round image edge (0 off, 1 on)
uniform float uAoOn;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
/* a filmic curve on brightness, colour kept until near white: reds stay red */
vec3 film(vec3 x) {
  x = max(vec3(0.0), x);
  vec3 per = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  float l = max(1e-4, max(x.r, max(x.g, x.b)));
  float t = (l * (2.51 * l + 0.03)) / (l * (2.43 * l + 0.59) + 0.14);
  return clamp(mix(x / l * t, per, 0.35 + 0.65 * smoothstep(1.2, 4.0, l)), 0.0, 1.0);
}
void main() {
  vec2 q = vUv * 2.0 - 1.0;
  float aspect = uSize.x / uSize.y;
  vec2 e = vec2(q.x * aspect, q.y);
  float r2 = dot(e, e) / (1.0 + aspect * aspect);
  vec2 uv = (q * (0.93 + 0.085 * r2)) * 0.5 + 0.5;
  vec2 ca = q * r2 * 0.0011;
  vec3 c;
  c.r = texture2D(tMap, uv + ca).r;
  c.g = texture2D(tMap, uv).g;
  c.b = texture2D(tMap, uv - ca).b;
  if (uSmear > 0.0) {
    float m = uSmear * smoothstep(0.35, 0.85, vnoise(e * 1.7 + 4.0) + 0.35 * r2);
    c = mix(c, texture2D(tBloom, uv).rgb * 0.5 + c * 0.55, m);
  }
  if (uAoOn > 0.5) {
    float ao = 0.0;
    // nine smooth taps, close to a tent: wide enough that the sampling pattern does not show
    for (int i = 0; i < 9; i++) {
      vec2 o = vec2(mod(float(i), 3.0) - 1.0, floor(float(i) / 3.0) - 1.0);
      ao += texture2D(tAo, uv + o * 1.6 * uAoPx).r * (2.0 - abs(o.x)) * (2.0 - abs(o.y));
    }
    ao /= 16.0;
    /* what light is left in a crevice is red: it came through tissue */
    c *= mix(vec3(ao * ao * 0.9 + 0.02, ao * ao * ao, ao * ao * ao), vec3(1.0), ao);
  }
  c += texture2D(tBloom, uv).rgb * 0.34;
  if (uFog > 0.0) {
    float s = vnoise(e * 1.6 + vec2(uTime * 0.13, uTime * -0.21)) * 0.6 + vnoise(e * 3.7 + vec2(-uTime * 0.2, uTime * -0.33)) * 0.4;
    c = mix(c, vec3(0.60, 0.56, 0.53), clamp(uFog * (0.25 + 0.9 * s), 0.0, 0.82));
  }
  if (uBlood > 0.0) {
    float s = vnoise(e * 2.3) * 0.65 + vnoise(e * 5.1 + 7.0) * 0.35;
    float m = uBlood * smoothstep(0.25, 0.75, s + 0.35 * r2);
    c = mix(c, c * vec3(0.55, 0.05, 0.04) + vec3(0.10, 0.003, 0.002), m);
  }
  c *= uExposure;
  c = film(c);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = max(vec3(0.0), mix(vec3(l), c, 1.08));
  c = pow(c, vec3(1.0 / 2.2));
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.6);
  c += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.016;
  float edge = length(e) / mix(10.0, 1.46, uRound);
  c *= 1.0 - smoothstep(0.965, 1.0, edge);
  c *= 1.0 - 0.38 * smoothstep(0.45, 1.0, edge);
  gl_FragColor = vec4(c, 1.0);
}`;

export interface Finish {
  exposure: number;
  blood: number;
  fog: number;
  smear: number;
  time: number;
}

export interface CameraChain {
  /** Draw the scene through the whole chain into `out` (null: the canvas). */
  render(scene: Scene, camera: PerspectiveCamera, finish: Finish, out?: WebGLRenderTarget | null): void;
  /** Drawing-buffer size in pixels. */
  resize(width: number, height: number): void;
  /** `low`: no occlusion, no multisampling (a small dock, a slow machine). */
  setQuality(q: "high" | "low"): void;
  dispose(): void;
}

export function cameraChain(renderer: WebGLRenderer, quality: "high" | "low"): CameraChain {
  let q = quality;
  let w = 2, h = 2;
  const target = (tw: number, th: number, o: object): WebGLRenderTarget => new WebGLRenderTarget(tw, th, { minFilter: LinearFilter, magFilter: LinearFilter, wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping, depthBuffer: false, type: HalfFloatType, format: RGBAFormat, ...o });
  const makeMain = (): WebGLRenderTarget => {
    const depth = new DepthTexture(w, h, UnsignedIntType);
    depth.minFilter = depth.magFilter = NearestFilter;
    return target(w, h, { depthBuffer: true, depthTexture: depth, samples: q === "high" ? 4 : 0 });
  };
  let main = makeMain();
  const ao = target(1, 1, { format: RedFormat, type: UnsignedByteType });
  const b0 = target(1, 1, {});
  const b1 = target(1, 1, {});
  const c0 = target(1, 1, {});
  const c1 = target(1, 1, {});
  const u = <T>(value: T): IUniform<T> => ({ value });
  const mat = (fragmentShader: string, uniforms: Record<string, IUniform>): ShaderMaterial => new ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending });
  const mAo = mat(AO_FRAG, { tDepth: u(null), uProj: u(new Matrix4()), uInv: u(new Matrix4()), uSize: u(new Vector2()) });
  const mBright = mat(BRIGHT_FRAG, { tMap: u(null), uPx: u(new Vector2()) });
  const mBlur = mat(BLUR_FRAG, { tMap: u(null), uDir: u(new Vector2()) });
  const mFinal = mat(FINAL_FRAG, { tMap: u(null), tAo: u(null), tBloom: u(null), uSize: u(new Vector2()), uAoPx: u(new Vector2()), uTime: u(0), uExposure: u(1), uBlood: u(0), uFog: u(0), uSmear: u(0), uRound: u(1), uAoOn: u(1) });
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
  const blur = (from: WebGLRenderTarget, tmp: WebGLRenderTarget, to: WebGLRenderTarget): void => {
    mBlur.uniforms.tMap.value = from.texture;
    (mBlur.uniforms.uDir.value as Vector2).set(1 / from.width, 0);
    pass(mBlur, tmp);
    mBlur.uniforms.tMap.value = tmp.texture;
    (mBlur.uniforms.uDir.value as Vector2).set(0, 1 / tmp.height);
    pass(mBlur, to);
  };
  return {
    render(scene, camera, finish, out = null) {
      renderer.setRenderTarget(main);
      renderer.render(scene, camera);
      if (q === "high") {
        mAo.uniforms.tDepth.value = main.depthTexture;
        (mAo.uniforms.uProj.value as Matrix4).copy(camera.projectionMatrix);
        (mAo.uniforms.uInv.value as Matrix4).copy(camera.projectionMatrixInverse);
        (mAo.uniforms.uSize.value as Vector2).set(ao.width, ao.height);
        pass(mAo, ao);
      }
      mBright.uniforms.tMap.value = main.texture;
      (mBright.uniforms.uPx.value as Vector2).set(1 / w, 1 / h);
      pass(mBright, b0);
      blur(b0, b1, b0);
      mBlur.uniforms.tMap.value = b0.texture;
      (mBlur.uniforms.uDir.value as Vector2).set(1 / b0.width, 0);
      pass(mBlur, c0);
      blur(c0, c1, c0);
      const f = mFinal.uniforms;
      f.tMap.value = main.texture;
      f.tAo.value = ao.texture;
      f.tBloom.value = c0.texture;
      (f.uSize.value as Vector2).set(w, h);
      (f.uAoPx.value as Vector2).set(1 / ao.width, 1 / ao.height);
      f.uTime.value = finish.time;
      f.uExposure.value = finish.exposure;
      f.uBlood.value = finish.blood;
      f.uFog.value = finish.fog;
      f.uSmear.value = finish.smear;
      f.uAoOn.value = q === "high" ? 1 : 0;
      pass(mFinal, out);
      renderer.setRenderTarget(null);
    },
    resize(width, height) {
      w = Math.max(2, Math.round(width));
      h = Math.max(2, Math.round(height));
      main.depthTexture?.dispose();
      main.dispose();
      main = makeMain();
      const half = (x: number, k: number) => Math.max(1, Math.round(x / k));
      ao.setSize(half(w, 2), half(h, 2));
      b0.setSize(half(w, 4), half(h, 4));
      b1.setSize(half(w, 4), half(h, 4));
      c0.setSize(half(w, 12), half(h, 12));
      c1.setSize(half(w, 12), half(h, 12));
    },
    setQuality(next) {
      if (next === q) return;
      q = next;
      this.resize(w, h);
    },
    dispose() {
      main.depthTexture?.dispose();
      for (const t of [main, ao, b0, b1, c0, c1]) t.dispose();
      for (const m of [mAo, mBright, mBlur, mFinal]) m.dispose();
      quad.geometry.dispose();
    },
  };
}
