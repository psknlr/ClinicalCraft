/**
 * The three.js stage of a voxel world (V4 `Ld`): the WebGL renderer (pixel ratio and shadow map follow the
 * quality setting), the scene with its sky, fog and hemisphere light, the first-person camera and the sun —
 * its shadow box covers a V4-sized facility, or follows the player in steps over a large one; the scene is
 * static apart from doors, blocks and NPC rebuilds, so the shadow map is rendered on demand (`markShadows`).
 * `LightPool` moves a quality-sized pool of real point lights to the fixtures nearest the player; the other
 * fixtures stay emissive-only.
 */
import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  PCFSoftShadowMap,
  PerspectiveCamera,
  NoToneMapping,
  PointLight,
  SRGBColorSpace,
  Scene,
  SpotLight,
  Vector2,
  WebGLRenderer,
  type Material,
  type Mesh,
  type Texture,
} from "three";
import type { FacilityDefinition } from "@clinicalcraft/core";
import type { WorldSettings } from "../contracts.js";
import { LEAST_DENSITY, Pacer } from "../laparoscopy/pace.js";
import type { LightCandidate } from "./context.js";
import { createFinish, type Finish } from "./lifelike/finish.js";
import { buildSky, roomReflections } from "./lifelike/scenery.js";
import { PHYSICS } from "./physics.js";
import type { VoxelWorld } from "./voxel-world.js";

const SIZE = new Vector2();

/** Render quality: pixel-ratio cap, shadow map size (0 = off) and real PointLight budget (rest stay emissive-only). */
export const QUALITY = {
  high: { ratio: 1.6, shadow: 2048, lights: 12 },
  medium: { ratio: 1.25, shadow: 1024, lights: 8 },
  low: { ratio: 1, shadow: 0, lights: 4 },
} as const;

/** Renderer exposure (V4); dimmed while an elevator car moves. */
export const EXPOSURE = 1.15;

// Shadow box: the whole facility when it is V4-sized (half ≤ 40, V4 ±37), else a ±SHADOW_HALF box
// that follows the player in SHADOW_STEP jumps (sharper texels, fewer shadow-pass draw calls).
const SHADOW_HALF = 40;
const SHADOW_STEP = 8;

/** Lights of another level only fill the pool when nothing on the avatar's level is left (multi-level). */
const OTHER_LEVEL_LIGHT = 60;

/** One picture on the canvas: whose eyes, and which part of it (0–1, from the bottom left). */
export interface View {
  camera: PerspectiveCamera;
  rect: readonly [x: number, y: number, w: number, h: number];
  /** Called just before it is drawn (what faces whoever looks turns to them). */
  before?(): void;
}

/** How a lifelike hospital is lit indoors and out: the sky's share of the light, and the room's own. */
const DAY = { inside: { sky: 0.62, room: 0.78 }, outside: { sky: 1.9, room: 0.5 } } as const;
/** Ceiling panels that throw shadows (the nearest ones). */
const CASTERS = 3;

/** A computer with no graphics card draws in software: it gets the plain picture at once. */
function drawsInSoftware(renderer: WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext(), ext = gl.getExtension("WEBGL_debug_renderer_info");
    return /llvmpipe|softpipe|swiftshader|software|mesa offscreen|microsoft basic/i.test(ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "");
  } catch {
    return false;
  }
}

/** Renderer, scene, camera and sun of one world. */
export class Stage {
  readonly renderer: WebGLRenderer;
  /** The device pixel ratio (capped by the quality setting). */
  readonly dpr: number;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly sun: DirectionalLight;
  /** The facility's group (the default level's content; other levels are its child groups). */
  readonly root: Group;
  /** The picture's exposure when nothing dims it. */
  readonly exposure: number;
  /** The quality the renderer is set up for (`applyQuality` follows the settings). */
  quality: WorldSettings["quality"];
  private readonly followShadow: boolean;
  private readonly aimSun: (x: number, z: number) => void;
  private shadowCentre = "";
  /** What is drawn each frame (one picture, or one for each of two players). */
  views: View[];
  /** The lifelike hospital's own (absent in the voxel world). */
  private readonly life: { finish: Finish; hemi: HemisphereLight; reflections: Texture; pacer: Pacer; density: number; plain: boolean; software: boolean } | null = null;
  private lastDraw = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    facility: FacilityDefinition,
    quality: WorldSettings["quality"],
    readonly lifelike = false,
    /** Draw it in full whatever the computer (pictures to judge by eye). */
    private readonly full = false,
  ) {
    this.quality = quality;
    const q0 = QUALITY[quality] ?? QUALITY.high;

    /* ---------------- renderer / scene (V4 Ld) ---------------- */
    const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
    this.renderer = renderer;
    const dpr = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
    this.dpr = dpr;
    renderer.setPixelRatio(Math.min(dpr, q0.ratio));
    {
      const [w, h] = this.viewSize();
      renderer.setSize(w, h, false);
    }
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    this.exposure = lifelike ? 1.06 : EXPOSURE;
    renderer.toneMappingExposure = this.exposure;
    renderer.shadowMap.enabled = q0.shadow > 0;
    renderer.shadowMap.type = PCFSoftShadowMap;

    const env = facility.environment ?? ({} as NonNullable<typeof facility.environment>);
    const scene = new Scene();
    this.scene = scene;
    scene.background = new Color(env.sky ?? "#a8d5e0");
    const fogDef = env.fog ?? { color: "#b9d8d6", near: 38, far: 82 };
    scene.fog = new Fog(fogDef.color, fogDef.near, fogDef.far);
    const [vw, vh] = this.viewSize();
    const camera = new PerspectiveCamera(PHYSICS.fov, vw / vh, 0.05, Math.max(110, fogDef.far + 28));
    this.camera = camera;
    camera.rotation.order = "YXZ";
    scene.add(camera);
    const hemi = env.hemisphere ?? { sky: "#d5f4ff", ground: "#83936c", intensity: 2.6 };
    const sky = new HemisphereLight(lifelike ? "#eaf1f6" : hemi.sky, lifelike ? "#a7a597" : hemi.ground, lifelike ? DAY.outside.sky : hemi.intensity);
    scene.add(sky);
    this.views = [{ camera, rect: [0, 0, 1, 1] }];

    const b = facility.bounds;
    const cX = (b.minX + b.maxX) / 2;
    const cZ = (b.minZ + b.maxZ) / 2;
    const half = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2;
    const followShadow = half > SHADOW_HALF;
    this.followShadow = followShadow;
    const boxHalf = followShadow ? SHADOW_HALF : half + 1.5;
    const sunScale = Math.max(1, (followShadow ? SHADOW_HALF : half) / 35.5);
    const sun = new DirectionalLight("#fff4d4", env.sunIntensity ?? 3.4);
    this.sun = sun;
    const aimSun = (x: number, z: number) => {
      sun.position.set(x - 23 * sunScale, 36 * sunScale, z + 19 * sunScale);
      sun.target.position.set(x, 0, z);
      sun.target.updateMatrixWorld();
    };
    this.aimSun = aimSun;
    aimSun(cX, cZ);
    sun.castShadow = q0.shadow > 0;
    sun.shadow.mapSize.set(q0.shadow || 1024, q0.shadow || 1024);
    Object.assign(sun.shadow.camera, { left: -boxHalf, right: boxHalf, top: boxHalf, bottom: -boxHalf, near: 1, far: 90 * sunScale });
    sun.shadow.normalBias = 0.05;
    sun.shadow.bias = -3e-4;
    scene.add(sun);
    scene.add(sun.target);
    // The scene is static apart from doors, blocks and NPC rebuilds: render the shadow map on demand
    // (halves the per-frame draw calls; NPC breathing / head turns do not need new shadows).
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;

    if (lifelike) {
      const software = !full && drawsInSoftware(renderer);
      const plain = software || quality === "low";
      const density = software ? Math.max(LEAST_DENSITY, 0.5) : Math.min(dpr, q0.ratio);
      const reflections = roomReflections(renderer);
      scene.environment = reflections;
      scene.environmentIntensity = DAY.outside.room;
      scene.background = null;
      scene.add(buildSky(sun.position.clone().sub(sun.target.position)));
      scene.fog = new Fog("#b9cad6", fogDef.near * 1.2, fogDef.far * 1.5);
      camera.far = Math.max(camera.far, half * 2 + 60);
      sun.color.set("#fff1dc");
      sun.intensity = 3.1;
      renderer.setPixelRatio(density);
      this.life = { finish: createFinish(renderer), hemi: sky, reflections, pacer: new Pacer({ density, plain }), density, plain, software };
      if (software) sun.shadow.mapSize.set(1024, 1024);
      // daylight through a skylight is looked at from close by: its edge is drawn finely (drawn only when something moves)
      else if (quality === "high" && renderer.capabilities.maxTextureSize >= 8192) sun.shadow.mapSize.set(4096, 4096);
    }

    const root = new Group();
    this.root = root;
    root.name = "facility";
    scene.add(root);
  }

  /** The canvas size in CSS pixels (at least 1 × 1). */
  viewSize(): readonly [number, number] {
    const w = this.canvas.clientWidth || innerWidth;
    const h = this.canvas.clientHeight || innerHeight;
    return [Math.max(1, w), Math.max(1, h)] as const;
  }

  /** Render the shadow map again on the next frame (something that casts shadows moved). */
  readonly markShadows = (): void => {
    this.renderer.shadowMap.needsUpdate = true;
  };

  /** Re-centre a following shadow box on the player (in SHADOW_STEP jumps). */
  followSun(px: number, pz: number): void {
    if (!this.followShadow) return;
    const sx = Math.round(px / SHADOW_STEP) * SHADOW_STEP;
    const sz = Math.round(pz / SHADOW_STEP) * SHADOW_STEP;
    const key = `${sx},${sz}`;
    if (key === this.shadowCentre) return;
    this.shadowCentre = key;
    this.aimSun(sx, sz);
    this.markShadows();
  }

  /** Fit the renderer and the cameras to the canvas. */
  readonly resize = (): void => {
    const [w, h] = this.viewSize();
    this.renderer.setSize(w, h, false);
    for (const v of this.views) {
      v.camera.aspect = (w * v.rect[2]) / (h * v.rect[3]);
      v.camera.updateProjectionMatrix();
    }
  };

  /** How many ceiling panels throw shadows now. */
  get casters(): number {
    return this.life && !this.life.plain && this.quality !== "low" ? CASTERS : 0;
  }

  /** How many ceiling panels really shine: fewer once the picture has been made plain for a slow computer. */
  get lit(): number {
    const most = (QUALITY[this.quality] ?? QUALITY.high).lights;
    return this.life?.software ? Math.min(3, most) : this.life?.plain ? Math.min(6, most) : most;
  }

  /** How it is drawn on this computer now (QA; the page's own settings). */
  get pace(): { density: number; plain: boolean; software: boolean } | null {
    return this.life ? { density: this.life.density, plain: this.life.plain, software: this.life.software } : null;
  }

  /** Indoors the sky gives little light and the walls give theirs back; outdoors it is the other way round. */
  daylight(inside: boolean, dt: number): void {
    const life = this.life;
    if (!life) return;
    const want = inside ? DAY.inside : DAY.outside, k = Math.min(1, dt * 3);
    life.hemi.intensity += (want.sky - life.hemi.intensity) * k;
    this.scene.environmentIntensity += (want.room - this.scene.environmentIntensity) * k;
  }

  /** Draw every view. `onPlain`: the picture has just been made plainer, for a slow computer. */
  draw(now: number, onPlain?: () => void): void {
    const { renderer, scene, life } = this;
    if (!life) {
      renderer.render(scene, this.camera);
      return;
    }
    const size = renderer.getDrawingBufferSize(SIZE), k = 1 / renderer.getPixelRatio();
    const full = !life.plain;
    renderer.toneMapping = full ? NoToneMapping : ACESFilmicToneMapping;
    renderer.setScissorTest(this.views.length > 1);
    for (const v of this.views) {
      v.before?.();
      const rect = [Math.round(v.rect[0] * size.x), Math.round(v.rect[1] * size.y), Math.round(v.rect[2] * size.x), Math.round(v.rect[3] * size.y)] as const;
      renderer.setScissor(rect[0] * k, rect[1] * k, rect[2] * k, rect[3] * k);
      if (full) life.finish.render(scene, v.camera, rect, renderer.toneMappingExposure, now / 1000);
      else {
        renderer.setViewport(rect[0] * k, rect[1] * k, rect[2] * k, rect[3] * k);
        renderer.render(scene, v.camera);
      }
    }
    renderer.setScissorTest(false);
    const s = this.lastDraw ? (now - this.lastDraw) / 1000 : 0;
    this.lastDraw = now;
    const next = !this.full && s > 0 && s < 3 ? life.pacer.frame(s) : null;
    if (!next) return;
    life.density = next.density;
    renderer.setPixelRatio(next.density);
    this.resize();
    if (next.plain !== life.plain) {
      life.plain = next.plain;
      onPlain?.();
    }
  }

  /** Free what the lifelike picture holds. */
  disposeLife(): void {
    this.life?.finish.dispose();
    this.life?.reflections.dispose();
  }

  /** Follow a changed quality setting: pixel ratio, shadow map, light pool (`relight`). */
  applyQuality(s: WorldSettings, relight: () => void): void {
    const { renderer, sun, scene } = this;
    if (s.quality === this.quality) return;
    const prevShadows = renderer.shadowMap.enabled;
    this.quality = s.quality;
    const q = QUALITY[this.quality] ?? QUALITY.high;
    renderer.setPixelRatio(Math.min(this.dpr, q.ratio));
    this.resize();
    renderer.shadowMap.enabled = q.shadow > 0;
    sun.castShadow = q.shadow > 0;
    this.markShadows();
    relight();
    if (q.shadow > 0 && sun.shadow.mapSize.x !== q.shadow) {
      sun.shadow.mapSize.set(q.shadow, q.shadow);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    if (prevShadows !== renderer.shadowMap.enabled)
      scene.traverse((o) => {
        const m = (o as Mesh).material as Material | Material[] | undefined;
        if (Array.isArray(m)) m.forEach((x) => (x.needsUpdate = true));
        else if (m) m.needsUpdate = true;
      });
  }
}

/** A ceiling panel's light: wide and soft-edged, straight down. */
function panelLight(cast: boolean): SpotLight {
  const l = new SpotLight("#ffffff", 0, 15, 1.38, 0.75, 2);
  l.castShadow = cast;
  if (cast) {
    l.shadow.mapSize.set(1024, 1024);
    // the light reaches nearly sideways; its shadows are drawn over the part that matters, in finer detail
    l.shadow.focus = 0.8;
    l.shadow.bias = -0.0008;
    l.shadow.normalBias = 0.05;
    l.shadow.radius = 5;
    l.shadow.camera.near = 0.15;
    l.shadow.camera.far = 9;
  }
  return l;
}

function shine(pl: PointLight | SpotLight, l: LightCandidate): void {
  pl.userData.candidate = l;
  pl.color.set(l.color);
  pl.intensity = l.intensity;
  pl.distance = l.distance;
  pl.decay = l.decay;
  pl.position.set(l.x, l.y, l.z);
  if ((pl as SpotLight).isSpotLight) {
    const t = (pl as SpotLight).target;
    t.position.set(l.x, l.y - 1, l.z);
    t.updateMatrixWorld();
  }
}

/**
 * Point lights: a fixed pool (quality budget) of real PointLights is moved to the candidates nearest
 * the player (re-assigned as the player walks); the other fixtures stay emissive-only. A static
 * "nearest to spawn" choice left every room far from the entrance without its ceiling light.
 */
export class LightPool {
  private lightsAt: { x: number; z: number; level: string; gx: number; gz: number } | null = null;

  constructor(private readonly world: VoxelWorld) {}

  /** Move the pool to the fixtures nearest (px, pz) on the level at height py (`force`: even when it barely moved). */
  assign(px: number, pz: number, force = false, py = 0): void {
    const { ctx, levels, level, stage, guest } = this.world;
    const other = guest?.player;
    const here = levels.at(py);
    if (!force && this.lightsAt && this.lightsAt.level === here && Math.hypot(px - this.lightsAt.x, pz - this.lightsAt.z) < 1.5 && (!other || Math.hypot(other.x - this.lightsAt.gx, other.z - this.lightsAt.gz) < 1.5)) return;
    this.lightsAt = { x: px, z: pz, level: here, gx: other?.x ?? 0, gz: other?.z ?? 0 };
    const far = (l: LightCandidate, x: number, z: number, at: string): number => Math.hypot(l.x - x, l.z - z) + (levels.multi && (l.level ?? level) !== at ? OTHER_LEVEL_LIGHT : 0);
    const there = other ? levels.at(other.y) : here;
    const budget = Math.min(ctx.lights.length, stage.lit);
    // pool size only changes with the quality setting (a different light count recompiles shaders)
    const casters = Math.min(budget, stage.casters);
    if (stage.lifelike && ctx.realLights.length && ctx.realLights.filter((l) => l.castShadow).length !== casters) for (const l of ctx.realLights.splice(0)) l.removeFromParent(), l.dispose();
    while (ctx.realLights.length < budget) {
      const pl = stage.lifelike ? panelLight(ctx.realLights.length < casters) : new PointLight();
      stage.root.add(pl);
      ctx.realLights.push(pl);
    }
    while (ctx.realLights.length > budget) ctx.realLights.pop()!.removeFromParent();
    const nearest = ctx.lights
      .map((l) => ({ l, d: Math.min(far(l, px, pz, here), other ? far(l, other.x, other.z, there) : Infinity) }))
      .sort((p, q) => p.d - q.d)
      .slice(0, budget)
      .map((e) => e.l);
    if (stage.lifelike) {
      // the nearest panels throw the shadows; the others keep their place while they stay lit
      const shading = nearest.slice(0, casters), rest = nearest.slice(casters);
      let moved = false;
      for (const [pool, want] of [[ctx.realLights.slice(0, casters), shading], [ctx.realLights.slice(casters), rest]] as const) {
        const idle = pool.filter((l) => !want.includes(l.userData.candidate as LightCandidate));
        for (const l of want) {
          if (pool.some((p) => p.userData.candidate === l)) continue;
          const pl = idle.pop();
          if (!pl) break;
          shine(pl, l);
          moved ||= pl.castShadow;
        }
      }
      if (moved) stage.markShadows();
      return;
    }
    // keep lights that stay selected where they are (no flicker), move the freed ones to the new candidates
    const free: PointLight[] = [];
    const taken = new Set<LightCandidate>();
    for (const pl of ctx.realLights as PointLight[]) {
      const cur = pl.userData.candidate as LightCandidate | undefined;
      if (cur && nearest.includes(cur) && !taken.has(cur)) taken.add(cur);
      else free.push(pl);
    }
    for (const l of nearest) {
      if (taken.has(l)) continue;
      const pl = free.pop();
      if (!pl) break;
      pl.userData.candidate = l;
      pl.color.set(l.color);
      pl.intensity = l.intensity;
      pl.distance = l.distance;
      pl.decay = l.decay;
      pl.position.set(l.x, l.y, l.z);
    }
  }
}
