/**
 * Cloth: gowns, sheets, blankets, curtains. A woven surface with its folds worked out per pixel from where it lies
 * at rest, light coming through it a little, and a printed pattern where it has one.
 */
import { Color, DoubleSide, MeshPhysicalMaterial, Vector2, Vector3, type IUniform } from "three";
import { MOVE_GLSL, type BodyUniforms } from "./skin.js";

export interface ClothOptions {
  colour: string;
  /** Threads a centimetre seen as relief (0: none), and how strong the folds drawn in the shading are. */
  weave?: number;
  folds?: number;
  /** A small print: its colour, or none. */
  print?: string;
  /** It lies on the body and moves with it (needs the `canon` attribute). */
  worn?: boolean;
  sheen?: number;
}

/** `hem.x`: a worn garment is drawn up to this height (canonical dm); `hem.y`: nothing above this is drawn. */
export type ClothMaterial = MeshPhysicalMaterial & { hem: IUniform<Vector2> };

export function clothMaterial(body: BodyUniforms, o: ClothOptions): ClothMaterial {
  const m = new MeshPhysicalMaterial({ color: new Color(o.colour), roughness: 0.92, metalness: 0, sheen: o.sheen ?? 0.35, sheenRoughness: 0.6, sheenColor: new Color("#ffffff"), side: DoubleSide }) as ClothMaterial;
  m.hem = { value: new Vector2(-99, 99) };
  const mine = { uPrint: { value: new Color(o.print ?? o.colour) }, uCloth: { value: new Vector3(o.weave ?? 1, o.folds ?? 1, o.print ? 1 : 0) }, uHem: m.hem };
  const made = m as unknown as { defines?: Record<string, string> };
  made.defines = { ...made.defines, ...(o.worn ? { WORN: "" } : {}) };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, body, mine);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vCloth;\nvarying vec3 vClothN;\n#ifdef WORN\nattribute vec3 canon;\nvarying vec3 vCanon;\n${MOVE_GLSL}\n#endif`)
      .replace("#include <begin_vertex>", "vec3 transformed = position;\nvCloth = position; vClothN = normal;\n#ifdef WORN\nvCanon = canon;\ntransformed += bodyMove(canon, normal);\n#endif");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        precision highp sampler3D;
        uniform sampler3D uNoise;
        uniform vec3 uPrint; uniform vec3 uCloth; uniform vec2 uHem;
        varying vec3 vCloth; varying vec3 vClothN;
        #ifdef WORN
        varying vec3 vCanon;
        #endif
        vec4 clothNoise(vec3 p) { return texture(uNoise, p / 8.0); }`)
      .replace("#include <color_fragment>", `
        #ifdef WORN
        float sleeve = abs(vCanon.x);
        float neckLine = 5.36 + 0.2 * smoothstep(0.6, -0.2, vCanon.z) + 0.1 * sleeve;
        if (vCanon.y < uHem.x || vCanon.y > uHem.y || sleeve > 2.42 || (sleeve < 1.15 && vCanon.y > neckLine)) discard;
        float seam = min(min(vCanon.y - uHem.x, (2.42 - sleeve) * 1.2), sleeve < 1.15 ? neckLine - vCanon.y : 9.0);
        #endif
        vec3 mm = vCloth * 1000.0;
        /* long soft creases, few and running somewhere, over a surface that is otherwise smooth */
        vec4 fold1 = clothNoise(vec3(mm.x * 0.0085, mm.y * 0.0060, mm.z * 0.0085) + 2.0);
        vec3 run = mm * 0.0125 + fold1.xyz * 0.55;
        vec4 fold2 = clothNoise(vec3(run.x * 1.9, run.y * 0.7, run.z * 0.6));
        vec4 fold3 = clothNoise(vec3(run.x * 1.1, run.y * 1.6, run.z * 2.3) + 5.0);
        float crease2 = exp(-abs(fold2.a) * 9.0), crease3 = exp(-abs(fold3.a) * 11.0);
        diffuseColor.rgb *= 0.985 + 0.03 * fold1.a + 0.02 * clothNoise(mm * 0.6).a;
        #ifdef WORN
        diffuseColor.rgb *= 1.0 - 0.16 * smoothstep(0.012, 0.0, abs(seam - 0.14)) ;
        #endif
        if (uCloth.z > 0.5) {
          vec3 an = abs(vClothN);
          vec2 p = an.z > max(an.x, an.y) ? mm.xy : an.x > an.y ? mm.zy : mm.xz;
          p /= 15.0; p.x += 0.5 * mod(floor(p.y), 2.0);
          vec2 q = fract(p) - 0.5;
          float d = min(length(q), 0.75 * (abs(q.x + q.y) + abs(q.x - q.y)));
          diffuseColor.rgb = mix(diffuseColor.rgb, uPrint, 0.85 * (1.0 - smoothstep(0.13, 0.17, d)));
        }`)
      .replace("#include <normal_fragment_maps>", `
        {
          vec3 g = fold1.xyz * 0.16 + clamp(fold2.a * 7.0, -1.0, 1.0) * fold2.xyz * crease2 * 0.22 + clamp(fold3.a * 7.0, -1.0, 1.0) * fold3.xyz * crease3 * 0.16;
          g *= uCloth.y;
          float thread = uCloth.x * 3.6;
          g += vec3(sin(mm.x * thread) , sin(mm.y * thread), sin(mm.z * thread)) * 0.05 * uCloth.x / (1.0 + 60.0 * max(length(dFdx(mm)), length(dFdy(mm))) * max(length(dFdx(mm)), length(dFdy(mm))));
          vec3 gv = (viewMatrix * vec4(g, 0.0)).xyz;
          normal = normalize(normal - (gv - normal * dot(gv, normal)));
        }`);
  };
  m.customProgramCacheKey = () => `bedside-cloth-${o.worn ? 1 : 0}`;
  return m;
}
