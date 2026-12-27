/**
 * The camera of the bedside view: the scene in high dynamic range, contact shading in creases and under things,
 * what is far from the point of focus out of focus, a little bloom, a filmic finish. On a slow machine the picture
 * is drawn plainly, straight to the finish.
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
    float R = s == 0 ? 0.014 : 0.075;
    float r = min(0.12, R * uProj[1][1] * 0.5 / max(-p.z, 0.05));
    float sum = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 2.399963 + jitter + float(s);
      float k = sqrt((float(i) + 0.5) / 8.0);
      vec3 q = at(vUv + vec2(cos(a) * uSize.y / uSize.x, sin(a)) * r * k) - p;
      float d = length(q);
      sum += max(0.0, dot(n, q) / max(d, 1e-5) - 0.10) * (1.0 - smoothstep(R * 0.8, R * 2.0, d));
    }
    occ += sum / 8.0 * (s == 0 ? 0.7 : 0.95);
  }
  gl_FragColor = vec4(clamp(1.0 - occ * 1.1, 0.0, 1.0), 0.0, 0.0, 1.0);
}`;

const BRIGHT_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uPx;
uniform float uCut;
void main() {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i < 2 ? -1.0 : 1.0, mod(float(i), 2.0) < 1.0 ? -1.0 : 1.0);
    c += min(texture2D(tMap, vUv + o * uPx).rgb, vec3(9.0));
  }
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(uCut, uCut * 3.0 + 0.01, l), 1.0);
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
uniform sampler2D tDepth;
uniform mat4 uInv;
uniform vec2 uSize;
uniform vec2 uAoPx;
uniform float uTime;
uniform float uExposure;
uniform float uFocus;
uniform float uAperture;
uniform float uFull;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float far(vec2 uv) {
  float d = texture2D(tDepth, uv).r;
  vec4 p = uInv * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0);
  return -p.z / p.w;
}
float circle(float z) { return clamp(uAperture * abs(z - uFocus) / max(z, 0.05), 0.0, 1.0); }
vec3 shaded(vec2 uv) {
  vec3 c = texture2D(tMap, uv).rgb;
  if (uFull > 0.5) {
    float ao = 0.0;
    for (int i = 0; i < 4; i++) ao += texture2D(tAo, uv + vec2(float(i) - 1.5, mod(float(i), 2.0) * 2.0 - 1.0) * uAoPx).r;
    ao *= 0.25;
    c *= mix(vec3(ao * 0.86 + 0.10, ao * ao * 0.92 + 0.04, ao * ao * 0.92 + 0.04), vec3(1.0), ao);
  }
  return c;
}
vec3 film(vec3 x) {
  x = max(vec3(0.0), x);
  vec3 per = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  float l = max(1e-4, max(x.r, max(x.g, x.b)));
  float t = (l * (2.51 * l + 0.03)) / (l * (2.43 * l + 0.59) + 0.14);
  return clamp(mix(x / l * t, per, 0.55 + 0.45 * smoothstep(0.8, 3.0, l)), 0.0, 1.0);
}
void main() {
  vec2 uv = vUv;
  vec3 c = shaded(uv);
  if (uFull > 0.5 && uAperture > 0.0) {
    float z = far(uv);
    float r = circle(z);
    vec3 sum = c; float n = 1.0;
    float turn = hash(gl_FragCoord.xy) * 6.2831853;
    float most = 0.018;
    for (int i = 0; i < 26; i++) {
      float a = float(i) * 2.399963 + turn;
      float k = sqrt((float(i) + 0.5) / 26.0) * most;
      vec2 o = vec2(cos(a) * uSize.y / uSize.x, sin(a)) * k;
      float zs = far(uv + o);
      float rs = circle(zs);
      /* a sharp thing in front does not bleed over what is behind it */
      float w = smoothstep(k - 0.003, k + 0.003, (zs < z - 0.05 ? rs : min(r, max(rs, 0.0) + 0.35 * r)) * most);
      sum += min(texture2D(tMap, uv + o).rgb, vec3(8.0)) * w;
      n += w;
    }
    c = mix(c, sum / n, smoothstep(0.04, 0.16, max(r, 0.0) + (n > 4.0 ? 0.06 : 0.0)));
  }
  c += texture2D(tBloom, uv).rgb * 0.16;
  c *= uExposure;
  c = film(c);
  c = pow(c, vec3(1.0 / 2.2));
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
  vec2 q = vUv * 2.0 - 1.0;
  c *= 1.0 - 0.20 * smoothstep(0.5, 1.7, dot(q, q));
  c += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.010;
  gl_FragColor = vec4(c, 1.0);
}`;

export interface Shot {
  exposure: number;
  time: number;
  /** Distance in focus (m) and how shallow (0: everything sharp). */
  focus: number;
  aperture: number;
}

export interface BedsideCamera {
  render(scene: Scene, camera: PerspectiveCamera, shot: Shot, out?: WebGLRenderTarget | null): void;
  resize(width: number, height: number): void;
  setQuality(q: "high" | "low"): void;
  dispose(): void;
}

export function bedsideCamera(renderer: WebGLRenderer, quality: "high" | "low"): BedsideCamera {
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
  const small = [target(1, 1, {}), target(1, 1, {}), target(1, 1, {}), target(1, 1, {})] as const;
  const [b0, b1, c0, c1] = small;
  const u = <T>(value: T): IUniform<T> => ({ value });
  const mat = (fragmentShader: string, uniforms: Record<string, IUniform>): ShaderMaterial => new ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending });
  const mAo = mat(AO_FRAG, { tDepth: u(null), uProj: u(new Matrix4()), uInv: u(new Matrix4()), uSize: u(new Vector2()) });
  const mBright = mat(BRIGHT_FRAG, { tMap: u(null), uPx: u(new Vector2()), uCut: u(1.5) });
  const mBlur = mat(BLUR_FRAG, { tMap: u(null), uDir: u(new Vector2()) });
  const mFinal = mat(FINAL_FRAG, { tMap: u(null), tAo: u(null), tBloom: u(null), tDepth: u(null), uInv: u(new Matrix4()), uSize: u(new Vector2()), uAoPx: u(new Vector2()), uTime: u(0), uExposure: u(1), uFocus: u(1), uAperture: u(0), uFull: u(1) });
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
    mBlur.uniforms.tMap!.value = from.texture;
    (mBlur.uniforms.uDir!.value as Vector2).set(1 / from.width, 0);
    pass(mBlur, tmp);
    mBlur.uniforms.tMap!.value = tmp.texture;
    (mBlur.uniforms.uDir!.value as Vector2).set(0, 1 / tmp.height);
    pass(mBlur, to);
  };
  return {
    render(scene, camera, shot, out = null) {
      renderer.setRenderTarget(main);
      renderer.render(scene, camera);
      if (q === "high") {
        mAo.uniforms.tDepth!.value = main.depthTexture;
        (mAo.uniforms.uProj!.value as Matrix4).copy(camera.projectionMatrix);
        (mAo.uniforms.uInv!.value as Matrix4).copy(camera.projectionMatrixInverse);
        (mAo.uniforms.uSize!.value as Vector2).set(ao.width, ao.height);
        pass(mAo, ao);
      }
      mBright.uniforms.tMap!.value = main.texture;
      (mBright.uniforms.uPx!.value as Vector2).set(1 / w, 1 / h);
      pass(mBright, b0);
      blur(b0, b1, b0);
      mBlur.uniforms.tMap!.value = b0.texture;
      (mBlur.uniforms.uDir!.value as Vector2).set(1 / b0.width, 0);
      pass(mBlur, c0);
      blur(c0, c1, c0);
      const f = mFinal.uniforms;
      f.tMap!.value = main.texture;
      f.tAo!.value = ao.texture;
      f.tBloom!.value = c0.texture;
      f.tDepth!.value = main.depthTexture;
      (f.uInv!.value as Matrix4).copy(camera.projectionMatrixInverse);
      (f.uSize!.value as Vector2).set(w, h);
      (f.uAoPx!.value as Vector2).set(1 / ao.width, 1 / ao.height);
      f.uTime!.value = shot.time;
      f.uExposure!.value = shot.exposure;
      f.uFocus!.value = shot.focus;
      f.uAperture!.value = shot.aperture;
      f.uFull!.value = q === "high" ? 1 : 0;
      pass(mFinal, out);
      renderer.setRenderTarget(null);
    },
    resize(width, height) {
      w = Math.max(2, Math.round(width));
      h = Math.max(2, Math.round(height));
      main.depthTexture?.dispose();
      main.dispose();
      main = makeMain();
      const part = (x: number, k: number): number => Math.max(1, Math.round(x / k));
      ao.setSize(part(w, 2), part(h, 2));
      b0.setSize(part(w, 4), part(h, 4));
      b1.setSize(part(w, 4), part(h, 4));
      c0.setSize(part(w, 12), part(h, 12));
      c1.setSize(part(w, 12), part(h, 12));
    },
    setQuality(next) {
      if (next === q) return;
      q = next;
      this.resize(w, h);
    },
    dispose() {
      main.depthTexture?.dispose();
      for (const t of [main, ao, ...small]) t.dispose();
      for (const m of [mAo, mBright, mBlur, mFinal]) m.dispose();
      quad.geometry.dispose();
    },
  };
}
