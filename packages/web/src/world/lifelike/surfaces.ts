/**
 * The surfaces of the lifelike hospital (docs/HOSPITAL.md): the catalogs' materials, by the same ids, as what they
 * stand for — painted plaster, sheet vinyl, porcelain tile, wall protection, timber, steel, glass — instead of the
 * voxel world's 16-pixel squares. One program draws them all: grain, joints and unevenness are worked out in the
 * shader from where a point is in the world, so nothing is stretched, nothing repeats at a visible size, no image is
 * loaded, and a joint that would shimmer in the distance fades out instead.
 */
import { Color, MeshPhysicalMaterial, MeshStandardMaterial } from "three";
import type { MaterialDef } from "@clinicalcraft/core";

/** What a surface is made of: the branch of the shader that draws it. */
export const KIND = { plain: 0, plaster: 1, guard: 2, vinyl: 3, tile: 4, timber: 5, ceiling: 6, grass: 7, paving: 8, asphalt: 9, block: 10, roof: 11, cloth: 12, foliage: 13, steel: 14 } as const;
export type SurfaceKind = keyof typeof KIND;

interface Surface {
  kind: SurfaceKind;
  color?: string;
  rough?: number;
  metal?: number;
  opacity?: number;
}

/** The lifelike reading of a catalog material (anything not named keeps its colour, smooth). */
const SURFACES: Readonly<Record<string, Surface>> = {
  cream: { kind: "plaster", color: "#e9e6da", rough: 0.88 },
  white: { kind: "plaster", color: "#efeee9", rough: 0.88 },
  teal: { kind: "guard", color: "#8fb0ad", rough: 0.46 },
  mint: { kind: "guard", color: "#b9cdbf", rough: 0.5 },
  blue: { kind: "guard", color: "#8fb0c4", rough: 0.5 },
  purple: { kind: "guard", color: "#a9a0bd", rough: 0.5 },
  pink: { kind: "guard", color: "#c2a0a6", rough: 0.5 },
  wood: { kind: "timber", color: "#b48a5c", rough: 0.55 },
  darkwood: { kind: "timber", color: "#6d4d33", rough: 0.5 },
  floor: { kind: "vinyl", color: "#c3c8bf", rough: 0.3 },
  lino: { kind: "vinyl", color: "#aebcb8", rough: 0.3 },
  "tile-blue": { kind: "vinyl", color: "#9db9c4", rough: 0.26 },
  "tile-white": { kind: "tile", color: "#d9d9d3", rough: 0.24 },
  roof: { kind: "roof", color: "#7f8785", rough: 0.9 },
  grass: { kind: "grass", color: "#5f7549", rough: 0.98 },
  dirt: { kind: "asphalt", color: "#7b6047", rough: 1 },
  sand: { kind: "asphalt", color: "#cbb68a", rough: 1 },
  path: { kind: "paving", color: "#c2bcae", rough: 0.86 },
  asphalt: { kind: "asphalt", color: "#4b4e51", rough: 0.95 },
  stone: { kind: "block", color: "#b4b4ac", rough: 0.85 },
  "brick-red": { kind: "block", color: "#9c5a49", rough: 0.9 },
  leaf: { kind: "foliage", color: "#4d6f3d", rough: 0.9 },
  leaflight: { kind: "foliage", color: "#6b8a4b", rough: 0.9 },
  mattress: { kind: "cloth", color: "#dfe6e9", rough: 0.92 },
  curtain: { kind: "cloth", color: "#86aeb4", rough: 0.92 },
  scrubs: { kind: "cloth", rough: 0.92 },
  paper: { kind: "plain", color: "#f4f1e8", rough: 0.9 },
  steel: { kind: "steel", color: "#b9bfc3", rough: 0.34, metal: 0.85 },
  chrome: { kind: "steel", color: "#d5dadd", rough: 0.16, metal: 1 },
  plastic: { kind: "plain", color: "#eceeec", rough: 0.42 },
  rubber: { kind: "plain", color: "#33393b", rough: 0.75 },
  coal: { kind: "plain", color: "#343b3d", rough: 0.6 },
  black: { kind: "plain", color: "#1d2123", rough: 0.35 },
  glass: { kind: "plain", color: "#cfe3e2", rough: 0.04, opacity: 0.16 },
  "lead-glass": { kind: "plain", color: "#b7cfc6", rough: 0.05, opacity: 0.24 },
  water: { kind: "plain", color: "#35545a", rough: 0.05, opacity: 0.93 },
};

/** Materials only the lifelike hospital has: what a voxel world leaves out of a room. */
export const EXTRA: readonly Partial<MaterialDef>[] = [
  // (its own faint light: what a pale floor and pale walls throw back up at it)
  { id: "ll-ceiling", color: "#eceeec", roughness: 0.95, emissive: "#f3efe6", emissiveIntensity: 0.3 },
  { id: "ll-skirting", color: "#7f8f90", roughness: 0.5 },
  { id: "ll-rail", color: "#a9805a", roughness: 0.42 },
  { id: "ll-frame", color: "#8d979a", roughness: 0.45 },
  { id: "ll-door", color: "#c4a071", roughness: 0.42 },
  { id: "ll-panel", color: "#ffffff", emissive: "#fff6e6", emissiveIntensity: 3.4, roughness: 0.6, castShadow: false },
  { id: "ll-trim", color: "#d8dbda", roughness: 0.5 },
];
const EXTRA_KIND: Readonly<Record<string, SurfaceKind>> = { "ll-ceiling": "ceiling", "ll-rail": "timber", "ll-door": "timber" };

const VERTEX_HEAD = /* glsl */ `
varying vec3 vLifePos;
varying vec3 vLifeNormal;
#ifdef LIFE_MANY
attribute vec4 lifeMade;
varying vec4 vLifeMade;
#endif
#include <common>`;
const VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
{
#ifdef LIFE_MANY
  vLifeMade = lifeMade;
#endif
  vec4 lifeP = vec4( transformed, 1.0 );
  vec3 lifeN = objectNormal;
#ifdef USE_INSTANCING
  lifeP = instanceMatrix * lifeP;
  lifeN = mat3( instanceMatrix ) * lifeN;
#endif
#ifdef LIFE_LOCAL
  vec3 lifeS = vec3( length( modelMatrix[0].xyz ), length( modelMatrix[1].xyz ), length( modelMatrix[2].xyz ) );
  vLifePos = lifeP.xyz * lifeS;
  vLifeNormal = lifeN;
#else
  vLifePos = ( modelMatrix * lifeP ).xyz;
  vLifeNormal = mat3( modelMatrix ) * lifeN;
#endif
}`;

const FRAGMENT_HEAD = /* glsl */ `
varying vec3 vLifePos;
varying vec3 vLifeNormal;
#ifdef LIFE_MANY
varying vec4 vLifeMade;
#define uKind int( vLifeMade.z + 0.5 )
#else
uniform int uKind;
#endif
float lifeHash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float lifeNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( lifeHash( i ), lifeHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( lifeHash( i + vec2( 0.0, 1.0 ) ), lifeHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
float lifeFbm( vec2 p ) { return 0.5 * lifeNoise( p ) + 0.3 * lifeNoise( p * 2.03 + 7.1 ) + 0.2 * lifeNoise( p * 4.1 + 3.7 ); }
/* detail of size s (m) is there only while a pixel is smaller than it */
float lifeSeen( vec2 uv, float s ) { vec2 w = fwidth( uv ); return 1.0 - smoothstep( 0.35 * s, 1.1 * s, max( w.x, w.y ) ); }
/* how far into a joint of half-width j a point is, on a grid of cell size c */
float lifeJoint( vec2 uv, vec2 c, float j ) {
  vec2 d = abs( fract( uv / c - 0.5 ) - 0.5 ) * c;
  vec2 w = fwidth( uv ) * 0.75 + 1e-5;
  vec2 k = ( 1.0 - smoothstep( vec2( j ) - w, vec2( j ) + w, d ) ) * min( vec2( 1.0 ), vec2( j ) / w );
  return max( k.x, k.y );
}
vec3 lifeColour = vec3( 1.0 );
float lifeRough = 0.0;
float lifeHeight = 0.0;
void lifeSurface() {
  vec3 n = abs( normalize( vLifeNormal ) );
  vec2 uv = n.y > 0.6 ? vLifePos.xz : ( n.x > n.z ? vLifePos.zy : vLifePos.xy );
  bool level = n.y > 0.6;
  if ( uKind == 1 ) {
    float near = lifeSeen( uv, 0.006 );
    lifeColour *= 0.965 + 0.05 * lifeFbm( uv * 0.9 ) + 0.02 * near * lifeNoise( uv * 170.0 );
    lifeHeight = near * 0.00045 * lifeFbm( uv * 150.0 );
  } else if ( uKind == 2 ) {
    float joint = level ? 0.0 : lifeJoint( vec2( uv.x, 0.5 ), vec2( 2.4, 9.0 ), 0.0016 );
    lifeColour *= ( 0.97 + 0.05 * lifeFbm( uv * 0.7 + 3.0 ) ) * ( 1.0 - 0.4 * joint );
    lifeRough = 0.1 * lifeNoise( uv * 2.0 );
    lifeHeight = lifeSeen( uv, 0.004 ) * 0.00022 * lifeNoise( uv * 260.0 ) - 0.0012 * joint;
  } else if ( uKind == 3 ) {
    float near = lifeSeen( uv, 0.012 );
    float fleck = lifeNoise( uv * 95.0 ), dark = lifeNoise( uv * 61.0 + 19.0 );
    lifeColour *= 0.955 + 0.07 * lifeFbm( uv * 0.55 );
    lifeColour *= 1.0 + near * ( 0.16 * smoothstep( 0.74, 0.9, fleck ) - 0.2 * smoothstep( 0.76, 0.92, dark ) );
    float seam = level ? lifeJoint( vec2( uv.x, 0.5 ), vec2( 2.0, 9.0 ), 0.0022 ) : 0.0;
    lifeColour *= 1.0 - 0.16 * seam;
    lifeRough = 0.16 * lifeFbm( uv * 1.7 + 5.0 ) - 0.05;
  } else if ( uKind == 4 ) {
    vec2 c = level ? vec2( 0.6 ) : vec2( 0.6, 0.3 );
    float joint = lifeJoint( uv, c, 0.0022 );
    vec2 cell = floor( uv / c );
    lifeColour *= 0.955 + 0.06 * lifeHash( cell + 0.37 ) + 0.03 * lifeFbm( uv * 3.0 + cell * 7.0 );
    lifeColour = mix( lifeColour, vec3( 0.52, 0.52, 0.5 ), joint * 0.75 );
    lifeRough = joint * 0.6 + 0.05 * lifeHash( cell );
    lifeHeight = -0.0016 * joint;
  } else if ( uKind == 5 ) {
    vec2 g = n.y > 0.6 ? uv.yx : uv;
    float w = lifeFbm( vec2( g.x * 7.0, g.y * 0.8 ) ), line = lifeNoise( vec2( g.x * 120.0 + 6.0 * w, g.y * 2.4 ) );
    lifeColour *= 0.8 + 0.3 * w + 0.12 * ( line - 0.5 ) * lifeSeen( uv, 0.012 );
    lifeRough = 0.12 * line;
    lifeHeight = lifeSeen( uv, 0.006 ) * 0.00025 * line;
  } else if ( uKind == 6 ) {
    float bar = lifeJoint( uv, vec2( 0.6 ), 0.011 ), near = lifeSeen( uv, 0.01 );
    float pit = smoothstep( 0.72, 0.86, lifeNoise( uv * 140.0 ) );
    vec2 cell = floor( uv / 0.6 );
    lifeColour *= 0.965 + 0.03 * lifeHash( cell ) - ( 1.0 - bar ) * near * 0.2 * pit;
    lifeColour = mix( lifeColour, vec3( 1.0 ), bar );
    lifeHeight = 0.006 * bar - ( 1.0 - bar ) * near * 0.0012 * pit;
  } else if ( uKind == 7 ) {
    float big = lifeFbm( uv * 0.35 ), mid = lifeFbm( uv * 3.1 ), blade = lifeNoise( uv * vec2( 70.0, 42.0 ) );
    lifeColour *= 0.66 + 0.34 * big + 0.32 * mid + 0.34 * ( blade - 0.4 ) * lifeSeen( uv, 0.03 );
    lifeColour *= mix( vec3( 1.0 ), vec3( 1.22, 1.08, 0.72 ), smoothstep( 0.52, 0.75, lifeFbm( uv * 0.9 + 40.0 ) ) * 0.7 );
    lifeHeight = lifeSeen( uv, 0.03 ) * 0.012 * blade;
  } else if ( uKind == 8 ) {
    vec2 q = uv; q.x += mod( floor( q.y / 0.4 ), 2.0 ) * 0.3;
    float joint = lifeJoint( uv, vec2( 1e3, 0.4 ), 0.004 );
    vec2 dx = abs( fract( q / vec2( 0.6, 0.4 ) - vec2( 0.5 ) ) - 0.5 ) * vec2( 0.6, 0.4 );
    float w = max( fwidth( uv.x ), fwidth( uv.y ) ) * 0.75 + 1e-5;
    joint = max( joint, ( 1.0 - smoothstep( 0.004 - w, 0.004 + w, dx.x ) ) * min( 1.0, 0.004 / w ) );
    lifeColour *= ( 0.86 + 0.16 * lifeHash( floor( q / vec2( 0.6, 0.4 ) ) ) + 0.1 * lifeFbm( uv * 6.0 ) ) * ( 1.0 - 0.45 * joint );
    lifeHeight = lifeSeen( uv, 0.01 ) * 0.0012 * lifeNoise( uv * 90.0 ) - 0.004 * joint;
  } else if ( uKind == 9 ) {
    float near = lifeSeen( uv, 0.012 );
    lifeColour *= 0.84 + 0.22 * lifeFbm( uv * 0.8 ) + 0.34 * near * ( lifeNoise( uv * 110.0 ) - 0.45 );
    lifeHeight = near * 0.003 * lifeNoise( uv * 100.0 );
  } else if ( uKind == 10 ) {
    vec2 q = uv; q.x += mod( floor( q.y / 0.2 ), 2.0 ) * 0.2;
    vec2 d = abs( fract( q / vec2( 0.4, 0.2 ) - 0.5 ) - 0.5 ) * vec2( 0.4, 0.2 ), w = fwidth( uv ) * 0.75 + 1e-5;
    vec2 k = ( 1.0 - smoothstep( vec2( 0.005 ) - w, vec2( 0.005 ) + w, d ) ) * min( vec2( 1.0 ), 0.005 / w );
    float joint = max( k.x, k.y );
    lifeColour *= ( 0.82 + 0.2 * lifeHash( floor( q / vec2( 0.4, 0.2 ) ) + 0.2 ) + 0.12 * lifeFbm( uv * 9.0 ) );
    lifeColour = mix( lifeColour, vec3( 0.62, 0.61, 0.58 ), joint * 0.6 );
    lifeHeight = lifeSeen( uv, 0.01 ) * 0.0015 * lifeNoise( uv * 80.0 ) - 0.005 * joint;
  } else if ( uKind == 11 ) {
    lifeColour *= ( 0.9 + 0.18 * lifeFbm( uv * 0.6 ) ) * ( 1.0 - 0.2 * lifeJoint( uv, vec2( 1.2, 9.0 ), 0.006 ) );
  } else if ( uKind == 12 ) {
    float near = lifeSeen( uv, 0.004 );
    lifeColour *= 0.94 + 0.08 * lifeFbm( uv * 5.0 ) + 0.06 * near * ( lifeNoise( uv * vec2( 420.0, 120.0 ) ) - 0.5 );
    lifeHeight = near * 0.0003 * lifeNoise( uv * 420.0 );
  } else if ( uKind == 13 ) {
    float leaf = lifeNoise( uv * 16.0 ), fine = lifeNoise( uv * 47.0 + 11.0 );
    lifeColour *= 0.5 + 0.55 * leaf + 0.35 * fine;
    lifeHeight = 0.03 * leaf * lifeSeen( uv, 0.1 );
  } else if ( uKind == 14 ) {
    lifeRough = 0.12 * lifeSeen( uv, 0.004 ) * ( lifeNoise( vec2( uv.x * 8.0, uv.y * 420.0 ) ) - 0.4 ) + 0.05 * lifeFbm( uv * 4.0 );
  }
}`;

/**
 * Give a material the lifelike surface `kind` (`local`: it belongs to something that moves, so its grain moves with
 * it). `"many"`: each vertex says what it is made of — attribute `lifeMade`: roughness, metalness, kind, and how much
 * of its colour it gives off as light — so a whole piece of equipment is one draw.
 */
export function dress(m: MeshStandardMaterial, kind: SurfaceKind | "many", local = false): void {
  const many = kind === "many", uKind = { value: many ? 0 : KIND[kind] }, head = `${local ? "#define LIFE_LOCAL\n" : ""}${many ? "#define LIFE_MANY\n" : ""}`;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uKind = uKind;
    shader.vertexShader = head + shader.vertexShader.replace("#include <common>", VERTEX_HEAD).replace("#include <begin_vertex>", VERTEX_BODY);
    shader.fragmentShader = head + shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAGMENT_HEAD}`)
      .replace("#include <map_fragment>", "#include <map_fragment>\nlifeSurface();\ndiffuseColor.rgb *= lifeColour;")
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
${many ? "roughnessFactor = vLifeMade.x;" : ""}
roughnessFactor = clamp( roughnessFactor + lifeRough, 0.04, 1.0 );`)
      .replace("#include <metalnessmap_fragment>", many ? "#include <metalnessmap_fragment>\nmetalnessFactor = vLifeMade.y;" : "#include <metalnessmap_fragment>")
      .replace("#include <emissivemap_fragment>", many ? "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vLifeMade.w;" : "#include <emissivemap_fragment>")
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
if ( uKind != 0 ) {
  vec3 sx = dFdx( vViewPosition ), sy = dFdy( vViewPosition );
  float hx = dFdx( lifeHeight ), hy = dFdy( lifeHeight );
  vec3 r1 = cross( sy, normal ), r2 = cross( normal, sx );
  float det = dot( sx, r1 );
  vec3 bent = abs( det ) * normal - sign( det ) * ( hx * r1 + hy * r2 );
  if ( dot( bent, bent ) > 0.0 ) normal = normalize( bent );
}`,
      );
  };
  m.customProgramCacheKey = () => `cc-life${local ? "-local" : ""}${many ? "-many" : ""}`;
}

/** What a catalog material is made of, when many are drawn together (null: it needs a material of its own). */
export function madeOf(def: MaterialDef): { color: Color; rough: number; metal: number; kind: number; glow: number } | null {
  const m = lifelikeMaterial(def), s = SURFACES[def.id];
  const out = m.transparent ? null : { color: def.emissive ? m.emissive : m.color, rough: m.roughness, metal: m.metalness, kind: KIND[s?.kind ?? EXTRA_KIND[def.id] ?? "plain"], glow: def.emissive ? m.emissiveIntensity : 0 };
  m.dispose();
  return out;
}

/** The lifelike material for a catalog definition (no texture: `dress` draws it). */
export function lifelikeMaterial(def: MaterialDef): MeshStandardMaterial {
  const s = SURFACES[def.id];
  const kind = s?.kind ?? EXTRA_KIND[def.id] ?? "plain";
  const opacity = s?.opacity ?? def.opacity;
  const color = new Color(s?.color ?? def.color);
  const glassy = opacity < 1;
  const m = glassy
    ? new MeshPhysicalMaterial({ color, roughness: s?.rough ?? def.roughness, metalness: 0, transparent: true, opacity, depthWrite: opacity >= 0.5, specularIntensity: 1 })
    : new MeshStandardMaterial({
        color: def.emissive && def.id !== "ll-ceiling" ? new Color("#111414") : color,
        // the catalogs' default roughness is chalk: a painted or moulded thing is a little smoother
        roughness: s?.rough ?? (def.roughness === 0.93 ? 0.62 : def.roughness),
        metalness: s?.metal ?? def.metalness,
        emissive: new Color(def.emissive ?? "#000000"),
        emissiveIntensity: def.emissive ? (def.id.startsWith("ll-") ? def.emissiveIntensity : def.id === "lamp" ? 2.4 : Math.max(0.9, def.emissiveIntensity)) : 0,
      });
  if (kind !== "plain") dress(m, kind);
  return m;
}
