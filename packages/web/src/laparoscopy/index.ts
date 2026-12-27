/**
 * The laparoscopic view of the surgery window: draws a `LapSceneSpec` (contracts.ts) as a laparoscope shows
 * it — living, wet tissue lit by the scope's own light, tissue that comes away where it is dissected, ducts
 * and vessels with their clips and stumps, the instruments at the end of their shafts, blood, bile, stones
 * and smoke — from the scope at the camera port looking at the operative target. Handle labels ("T1"…)
 * are buttons over the canvas; a click on a label or a tube picks it. With `hands` the instrument in the
 * active port follows the pointer and works the tissue (hands.ts); every step it asks for goes to the
 * session, which decides. Optionally the case's anatomy model (GLB) supplies the organ surfaces: nodes named
 * by structure id (or `mesh`); tubes are always drawn here and never named.
 *
 * What it draws beyond the field is a picture only (docs/PROCEDURE.md §10): deformation, bleeding and
 * smoke follow the field's state, and no rule reads them. Like the atlas, every window gets a fresh canvas
 * and `dispose()` releases its WebGL context at once (reopening never piles up contexts).
 *
 * Modules: tissue.ts (materials), deform.ts (how the field moves), organs.ts (surfaces), cover.ts + nets.ts
 * (tissue that is dissected away), vessels.ts, instruments.ts, particles.ts, pick.ts, post.ts (camera chain).
 */
import {
  BackSide,
  BufferGeometry,
  Clock,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  LinearSRGBColorSpace,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  NoToneMapping,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  PropertyBinding,
  Quaternion,
  Scene,
  SphereGeometry,
  SpotLight,
  Vector3,
  WebGLRenderer,
  type Material,
  type Object3D,
  type Texture,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { LapSceneSpec, LapVec3, LaparoscopeApi, LaparoscopeOptions } from "../contracts.js";
import { Cover, type CoverRegion } from "./cover.js";
import { displacement, MAX_GRABS, motionUniforms } from "./deform.js";
import { Hand } from "./hands.js";
import { aim, buildInstrument, shaftGeometry, type InstrumentModel } from "./instruments.js";
import { noise3, noiseVolume, vesselSheet } from "./noise.js";
import { abdominalWall, backdrop, drawnOrgan, fieldAttribute, healed, nearestTo, omentum, relief, settle, surfaceOf, undersurface, within, type Sight } from "./organs.js";
import { Pacer } from "./pace.js";
import { Particles } from "./particles.js";
import { Picker, type Hit } from "./pick.js";
import { cameraChain } from "./post.js";
import { fieldUniforms, setGlow, tissueMaterial, tissueShadow, type TissueKind } from "./tissue.js";
import { centreline, clipGeometry, clipPositions, onSpecimen, tubeField, tubeGeometry, type TubeSpec } from "./vessels.js";

export { clipPositions } from "./vessels.js";

/** How far into the abdomen the scope tip sits, as a fraction of the way from its port to the target. */
const SCOPE_DEPTH = 0.4;
const SCOPE_RANGE = [0.18, 0.62] as const;
/** Orbit limit about the scope's own view (radians). */
const ORBIT = 0.3;
const FOV = 58;
/** Reach of a pull through tissue still attached, and once the specimen is free (m). */
const PULL_REACH = 0.026;
const PULL_REACH_FREE = 0.06;
/** An end of a duct or vessel this near the specimen (m) enters it. */
const SPECIMEN_REACH = 0.008;
/** How far the free gallbladder lifts off its bed (m). */
const LIFT = 0.013;

type Vec3 = LapVec3;
const v3 = (p: Vec3): Vector3 => new Vector3(p[0], p[1], p[2]);
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

const TISSUE: Record<LapSceneSpec["organs"][number]["tint"], TissueKind> = { liver: "liver", gallbladder: "gallbladder", bowel: "bowel", stomach: "bowel", plate: "plate", ligament: "fat", tissue: "fat" };

interface Tool {
  id: string;
  radius: number;
  model: InstrumentModel;
  shaft: Mesh;
  root: Group;
  /** The port the shaft comes through, where it is drawn to come from (clear of the organs) and where that goes. */
  port: Vector3;
  from: Vector3;
  fromGoal: Vector3;
  checked: Vector3;
  /** Where the tip is and where it is going (patient frame). */
  tip: Vector3;
  goal: Vector3;
  open: number;
  heat: number;
  /** How long it has been in the field (s): it comes in gently. */
  age: number;
  /** Where its last step was, and for how long nothing has been asked of it since (s). */
  to: Vector3;
  idle: number;
  /** How far its shaft and its tip are held aside to pass a holding grasper (m), and on which side of it: 1 in front, -1 behind. */
  over: Vector3;
  lift: Vector3;
  side: number;
}

interface Grab {
  port: string;
  organ: string;
  at: Vector3;
  pull: Vector3;
  velocity: Vector3;
  goal: Vector3;
  /** Held clear of the organ behind: how far towards the scope (m). */
  lift: number;
}

/** The last view made, for off-screen checks: its clock and its drawing by hand. Not part of the view's contract. */
export const probe: { last: null | { step(dt: number, at: number): void; draw(): void; look: { depthGoal: number }; pointer: { x: number; y: number }; toolset: ReadonlyMap<string, unknown>; grabs: ReadonlyMap<string, unknown>; hitAt(x: number, y: number): Hit | null; tubeAt(handle: string, u: number): [number, number] | null; tipAt(port: string): [number, number] | null; regionOf(hit: Hit): string | null } } = { last: null };

export function createLaparoscope(opts: LaparoscopeOptions): LaparoscopeApi {
  const { canvas, labels } = opts;
  const quality = opts.quality ?? "high";
  const reduced = (): boolean => {
    try {
      return !!opts.reducedMotion();
    } catch {
      return false;
    }
  };
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = LinearSRGBColorSpace; // the camera chain finishes the picture itself
  renderer.toneMapping = NoToneMapping;
  renderer.shadowMap.enabled = quality === "high";
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.setClearColor(0x000000);
  const chain = cameraChain(renderer, quality);

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.003, 0.7);
  const field = fieldUniforms();
  const motion = motionUniforms();
  const noise = noiseVolume();
  const vessels = vesselSheet();
  field.uNoise.value = noise;
  field.uVessels.value = vessels;
  const lamp = new SpotLight(0xfff5e9, 1, 0, 1.0, 0.7, 2);
  lamp.castShadow = quality === "high";
  lamp.shadow.mapSize.set(1024, 1024);
  lamp.shadow.camera.near = 0.004;
  lamp.shadow.camera.far = 0.4;
  lamp.shadow.bias = -0.0012;
  lamp.shadow.normalBias = 0.002;
  lamp.shadow.radius = 3;
  scene.add(lamp, lamp.target, new HemisphereLight(0xffd6c6, 0x401008, 0.03));
  const environment = cavityLight(renderer);
  scene.environment = environment;
  const tissue = (kind: TissueKind, o: Parameters<typeof tissueMaterial>[3] = {}) => {
    const m = tissueMaterial(kind, field, motion, o);
    m.envMapIntensity = 0.06;
    return m;
  };

  const shadowOf = { still: tissueShadow(motion), moving: tissueShadow(motion, { attributes: true }) };

  const statics = new Group(); // the cavity and the organs
  const tubes = new Group();
  const tools = new Group();
  const loose = new Group(); // stones, the bagged specimen
  scene.add(statics, tubes, tools, loose);
  const particles = new Particles();
  scene.add(particles.points);
  const picker = new Picker(renderer, motion);

  let spec: LapSceneSpec | null = null;
  let key = "";
  let tubeKey = "";
  let builtFor = "";
  let selected: string | null = null;
  let hovered: string | null = null;
  let orbit = false;
  let disposed = false;
  let raf = 0;
  let model: Object3D | null = null;
  let cover: Cover | null = null;
  let coverMesh: Mesh | null = null;
  let mobility: (p: Vector3) => number = () => 0;
  let flare: (p: Vector3) => number = () => 0;
  let alongSpecimen: (p: Vector3) => number = () => -1;
  let ontoSpecimen: (p: Vector3) => Vector3 | null = () => null;
  const neckEnd = new Vector3();
  let overBed: (p: Vector3) => boolean = () => false;
  let overSpecimen: (p: Vector3) => number = () => 1;
  let insideSolid: (p: Vector3) => boolean = () => false;
  let inSpecimen: (p: Vector3) => boolean = () => false;
  let organMeshes = new Map<string, Mesh>();
  const tubeMeshes = new Map<string, { mesh: Mesh; clips: Mesh[]; curve: ReturnType<typeof centreline>; spec: TubeSpec; divided: boolean; clipCount: number; kind: string; radius: number }>();
  const labelEls = new Map<string, { el: HTMLButtonElement; at: number }>();
  const toolset = new Map<string, Tool>();
  const grabs = new Map<string, Grab>();
  let preview: { organ: string; port: string; until: number } | null = null;

  /* ---------------- camera ---------------- */

  const home = { port: new Vector3(), target: new Vector3(), up: new Vector3(0, 0, 1) };
  let cameraKey = "";
  const look = { yaw: 0, pitch: 0, yawGoal: 0, pitchGoal: 0, depth: SCOPE_DEPTH, depthGoal: SCOPE_DEPTH };
  const view = { dir: new Vector3(0, 1, 0), right: new Vector3(1, 0, 0), up: new Vector3(0, 0, 1) };

  function placeCamera(now: number, dt: number): void {
    const k = ease(7, dt);
    look.yaw += (look.yawGoal - look.yaw) * k;
    look.pitch += (look.pitchGoal - look.pitch) * k;
    look.depth += (look.depthGoal - look.depth) * k;
    const at = home.port.clone().lerp(home.target, look.depth);
    const dir = home.target.clone().sub(at);
    const right = new Vector3().crossVectors(dir, home.up).normalize();
    const up = new Vector3().crossVectors(right, dir).normalize();
    // the scope swings about the target a little when the operator looks round
    const off = at.clone().sub(home.target).applyAxisAngle(up, look.yaw).applyAxisAngle(right, look.pitch);
    at.copy(home.target).add(off);
    if (!reduced()) {
      const t = now * 1e-3; // held by hand: the faintest drift
      at.addScaledVector(right, 3.2e-4 * noise3(t * 0.23, 1, 0)).addScaledVector(up, 3.2e-4 * noise3(t * 0.19, 5, 0));
    }
    camera.up.copy(home.up);
    camera.position.copy(at);
    camera.lookAt(home.target.clone().addScaledVector(right, 0.0045).addScaledVector(up, 0.0035));
    camera.updateMatrixWorld();
    view.dir.set(0, 0, -1).applyQuaternion(camera.quaternion);
    view.right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    view.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    // the light comes out beside the lens: instruments throw a thin shadow on the tissue
    lamp.position.copy(at).addScaledVector(view.up, 0.0042).addScaledVector(view.right, -0.0016);
    lamp.target.position.copy(at).addScaledVector(view.dir, 0.08).addScaledVector(view.up, 0.0042);
    lamp.target.updateMatrixWorld();
    field.uLamp.value.copy(lamp.position);
    // the camera's own exposure: the same brightness at the target however near the scope is
    lamp.intensity = 0.82 * Math.pow(Math.max(0.03, at.distanceTo(home.target)), 2);
  }

  /* ---------------- the cavity and the organs (once a case) ---------------- */

  const track: { geometry: BufferGeometry[]; material: Material[] } = { geometry: [], material: [] };
  function solid(g: BufferGeometry, m: Material, parent: Object3D): Mesh {
    const mesh = new Mesh(g, m);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false; // it moves in the shader
    mesh.customDepthMaterial = g.getAttribute("aField") ? shadowOf.moving : shadowOf.still;
    parent.add(mesh);
    track.geometry.push(g);
    track.material.push(m);
    return mesh;
  }

  function clearStatics(): void {
    picker.remove(() => true);
    for (const g of track.geometry) g.dispose();
    for (const m of track.material) m.dispose();
    track.geometry.length = track.material.length = 0;
    statics.clear();
    cover?.dispose();
    cover = null;
    coverMesh = null;
    organMeshes = new Map();
    clearTubes();
  }

  function buildField(sp: LapSceneSpec): void {
    clearStatics();
    const sight: Sight = { from: home.port, to: home.target, down: field.uDown.value };
    const node = (id: string): Object3D | undefined => {
      let found: Object3D | undefined;
      const name = PropertyBinding.sanitizeNodeName(id);
      model?.traverse((c) => {
        if (!found && c.name === name) found = c;
      });
      return found;
    };
    const specimen = sp.specimen;
    const parts = new Set(specimen?.parts ?? []);
    const body = sp.organs.find((o) => o.id === specimen?.id) ?? sp.organs.find((o) => o.tint === "gallbladder");
    const hasModel = !!model;
    const surface = (o: LapSceneSpec["organs"][number]): BufferGeometry | null => {
      const n = node(o.mesh ?? o.id);
      if (!n && o === body && o.points.length > 1) {
        // a sac from its far end to its neck: the extent the case gives is a ball round it, not its thickness
        const axis = o.points.map((p) => v3(p).sub(v3(o.offset))).sort((a, b) => b.distanceTo(home.target) - a.distanceTo(home.target));
        const length = axis[0].distanceTo(axis[axis.length - 1]);
        return drawnOrgan(axis, Math.min(o.radius, Math.max(0.011, length * 0.3)), 1, 0.62);
      }
      if (!n && !hasModel && o.seeThrough) return undersurface(o.points.map(v3), o.radius, sight);
      return n ? surfaceOf(n) : hasModel && o !== body ? null : drawnOrgan(o.points.map((p) => v3(p).sub(v3(o.offset))), o.radius, o.tint === "gallbladder" ? 1 : 0.8);
    };

    // the specimen first: everything else leans on it
    let gb = body ? surface(body) : null;
    if (gb && body) {
      const axis = body.points.map((p) => v3(p).sub(v3(body.offset)));
      if (axis.length > 1 && node(body.mesh ?? body.id)) gb = healed(gb, axis, 0.0036);
      relief(gb, 60, 0.0007, 2);
    }
    const nearSpecimen = gb ? nearestTo(gb, 0.012) : null;
    const target = home.target;
    const neckward = new Vector3();
    let far = 1e-6;
    if (gb) {
      gb.computeBoundingBox();
      const pos = gb.getAttribute("position");
      const p = new Vector3();
      let close = Infinity;
      for (let i = 0; i < pos.count; i++) {
        const d = p.fromBufferAttribute(pos, i).distanceTo(target);
        far = Math.max(far, d);
        if (d < close) {
          close = d;
          neckEnd.copy(p);
        }
      }
      neckward.copy(target);
    }
    const along = (p: Vector3): number => clamp(p.distanceTo(neckward) / far, 0, 1);

    alongSpecimen = gb ? along : () => -1;
    ontoSpecimen = (p) => {
      const hit = nearSpecimen?.(p);
      return gb && hit && hit.index >= 0 ? new Vector3().fromBufferAttribute(gb.getAttribute("position"), hit.index) : null;
    };

    const livers: BufferGeometry[] = [];
    for (const o of sp.organs) {
      if (o === body || parts.has(o.id)) continue;
      const g = surface(o);
      if (!g) continue;
      if (o.tint === "liver") {
        relief(g, 40, 0.0011, 1);
        livers.push(g);
        fieldAttribute(g, (p) => {
          const near = nearSpecimen ? nearSpecimen(p).d : 1;
          return [0.1 * Math.max(0, 1 - near / 0.012), along(p), 1 - smooth(0.0035, 0.0085, near)];
        });
        organMeshes.set(o.id, solid(g, tissue("liver", { attributes: true }), statics));
      } else if (o.tint === "plate") continue; // the plate lies in the bed: drawn with it
      else {
        const hollow = o.tint === "stomach" || o.tint === "bowel";
        if (hollow) settle(g, sight, o.tint === "stomach" ? 0.033 : 0.027, o.tint === "stomach" ? 0.5 : 0.2);
        relief(g, 55, hollow ? 0.0016 : 0.001, 3);
        fieldAttribute(g, () => [0.04, -1, 0]);
        organMeshes.set(o.id, solid(g, tissue(TISSUE[o.tint], { attributes: true }), statics));
      }
    }
    if (gb && body) {
      const m = tissue("gallbladder", { attributes: true });
      fieldAttribute(gb, (p) => [1, along(p), 0]);
      const mesh = solid(gb, m, statics);
      organMeshes.set(body.id, mesh);
      for (const id of parts) organMeshes.set(id, mesh);
    }
    const wall = solid(abdominalWall(target.clone().add(new Vector3(-0.02, -0.045, -0.022))), tissue("wall"), statics);
    wall.castShadow = false;
    solid(omentum(target, sight), tissue("fat"), statics);
    const sheet = backdrop(target, target.clone().sub(home.port).normalize(), home.up);
    fieldAttribute(sheet, (p) => [0, -1, 0.85 + 0.3 * noise3(p.x * 40, p.y * 40, p.z * 40)]);
    solid(sheet, tissue("fat", { attributes: true, tint: [0.5, 0.3, 0.27] }), statics);

    const nearLiver = livers.map((g) => nearestTo(g, 0.012));
    mobility = (p) => {
      const s = nearSpecimen ? nearSpecimen(p).d : 0.012;
      const l = Math.min(0.012, ...nearLiver.map((n) => n(p).d));
      return clamp(0.12 + 0.88 * (1 - smooth(0, 0.011, s)) * (0.35 + 0.65 * smooth(0, 0.006, l)), 0, 1);
    };
    overBed = (p) => (nearSpecimen ? nearSpecimen(p).d < 0.0075 : false) && nearLiver.some((n) => n(p).d < 0.0075);
    overSpecimen = (p) => (nearSpecimen ? nearSpecimen(p).d : 1);
    flare = (p) => (nearSpecimen ? 0.9 * (1 - smooth(0.0004, 0.0042, nearSpecimen(p).d)) : 0);
    const inLiver = livers.map((g) => within(g, Math.max(1, Math.round(g.getAttribute("position").count / 3000)), 0.003));
    insideSolid = (p) => inLiver.some((f) => f(p));
    const inBody = gb ? within(gb, Math.max(1, Math.round(gb.getAttribute("position").count / 1500)), 0.004) : () => false;
    inSpecimen = (p) => inBody(new Vector3().copy(p).sub(displacement(motion, p, 1, along(p), new Vector3())));

    const regions = coverRegions(sp);
    if (regions.length) {
      const neck: Vector3[] = [];
      if (gb) {
        // the tissue hangs from the specimen's near end
        const pos = gb.getAttribute("position");
        const c = new Vector3(), p = new Vector3();
        let n = 0;
        for (let i = 0; i < pos.count; i++) if (p.fromBufferAttribute(pos, i).distanceTo(target) < regions[0].radius * 1.15) { c.add(p); n++; }
        if (n) neck.push(c.divideScalar(n));
      }
      cover = new Cover({ regions, neck, view: target.clone().sub(home.port).normalize(), mobility });
      cover.update(regions, bareTubes(sp));
      cover.tick(10);
      coverMesh = solid(cover.geometry, tissue("fat", { attributes: true }), statics);
      picker.add(coverMesh, { kind: "cover" }, { attributes: true });
    }
    for (const [id, mesh] of new Map([...organMeshes].filter(([id]) => !parts.has(id)))) picker.add(mesh, { kind: "organ", id }, { attributes: true });
    tubeKey = "";
    // the instruments already in find their way round the organs now there
    for (const t of toolset.values()) {
      t.fromGoal.copy(clearLine(t.port, target, t.id === "grasper"));
      t.from.copy(t.fromGoal);
      t.checked.set(9, 9, 9);
    }
  }

  const coverRegions = (sp: LapSceneSpec): CoverRegion[] => {
    const all = sp.regions ?? sp.tissue.map((t) => ({ id: t.id, centre: t.centre, radius: t.radius, cleared: 1 - t.opacity / 0.82, bed: false, open: true }));
    return all.filter((r) => !r.bed).map((r) => ({ id: r.id, centre: v3(r.centre), radius: r.radius, cleared: r.cleared, open: r.open }));
  };
  const restOf = (sp: LapSceneSpec, handle: string): Vector3[] => (sp.restTubes?.find((t) => t.handle === handle)?.points ?? sp.tubes.find((t) => t.handle === handle)?.points ?? []).map(v3);
  /** A vessel that ends beside the specimen having grazed it ends where it touches: it goes into the wall there. */
  const intoWall = (points: Vector3[]): Vector3[] => {
    if (points.length < 3 || overSpecimen(points[points.length - 1]) > SPECIMEN_REACH) return points;
    const curve = centreline(points);
    for (let u = 0.6; u < 0.96; u += 0.03) {
      const p = curve.getPointAt(u);
      if (overSpecimen(p) < 0.0016) return [...Array.from({ length: 6 }, (_, i) => curve.getPointAt((u * i) / 6)), p];
    }
    return points;
  };
  /** A duct or vessel the case stops short of the organ it comes from is drawn on into it, not left ending in mid air. */
  const intoOrgan = (sp: LapSceneSpec, handle: string, points: Vector3[], radius: number): Vector3[] => {
    const out = [...points];
    for (const last of [false, true]) {
      const n = points.length;
      if (n < 2) break;
      const end = points[last ? n - 1 : 0];
      if (sp.tubes.some((o) => o.handle !== handle && restOf(sp, o.handle).some((q) => q.distanceTo(end) < o.radius + 0.003))) continue;
      const heading = end.clone().sub(points[last ? n - 2 : 1]).normalize();
      let best: Vector3 | null = null, far = 0, score = 0;
      for (const lean of [0.4, 0.8, 1.4, 2.4]) {
        const way = heading.clone().addScaledVector(view.dir, lean).normalize();
        let d = 0;
        while (d < 0.022 && !insideSolid(tmpA.copy(end).addScaledVector(way, d))) d += 0.001;
        // the way that is soonest in and stays in
        let kept = 0;
        for (let k = 0.002; k < 0.013; k += 0.002) kept += insideSolid(tmpA.copy(end).addScaledVector(way, d + k)) ? 1 : 0;
        if (d < 0.022 && kept - d * 200 > score) {
          score = kept - d * 200;
          far = d;
          best = way;
        }
      }
      if (!best) continue;
      const on = [end.clone().addScaledVector(heading, far * 0.3).addScaledVector(best, far * 0.4 + radius), end.clone().addScaledVector(best, far + radius * 2.5), end.clone().addScaledVector(best, far + radius * 5)];
      if (last) out.push(...on);
      else out.unshift(...on.reverse());
    }
    return out;
  };
  /** A vessel that ends just short of the specimen is drawn into its wall. */
  const drawnTube = (sp: LapSceneSpec, t: LapSceneSpec["tubes"][number]): TubeSpec => {
    const points = intoWall(restOf(sp, t.handle));
    const n = points.length;
    // an end enters the specimen when it is near its wall and heads for it (a duct passing by does not)
    const enters = [0, n - 1].map((i): { d: number; wall: Vector3 | null } => {
      const d = overSpecimen(points[i]);
      const wall = d < SPECIMEN_REACH ? ontoSpecimen(points[i]) : null;
      const heading = n > 1 ? points[i].clone().sub(points[i ? i - 1 : 1]).normalize() : view.dir;
      return wall && (d < t.radius * 1.5 || heading.dot(wall.clone().sub(points[i]).normalize()) > 0.35) ? { d, wall } : { d: Infinity, wall: null };
    });
    const held = Number.isFinite(Math.min(enters[0].d, enters[1].d)) ? (enters[1].d <= enters[0].d ? 1 : 0) : null;
    const wall = held === null || enters[held].d < t.radius ? null : enters[held].wall;
    if (wall) held ? points.push(wall) : points.unshift(wall);
    return { points: held === null && !t.divided ? intoOrgan(sp, t.handle, points, t.radius) : points, radius: t.radius, clips: t.clips, divided: t.divided, held, gone: !!sp.specimen && sp.specimen.state !== "in-situ" && sp.specimen.state !== "detached" };
  };
  const bareTubes = (sp: LapSceneSpec) => sp.tubes.map((t) => ({ points: centreline(restOf(sp, t.handle)).getSpacedPoints(14), radius: t.radius, isolated: t.isolated }));

  /* ---------------- ducts and vessels ---------------- */

  const titanium = new MeshPhysicalMaterial({ color: 0xaeb4bb, metalness: 1, roughness: 0.3 });

  function clearTubes(): void {
    picker.remove((t) => t.kind === "tube");
    for (const t of tubeMeshes.values()) {
      t.mesh.geometry.dispose();
      (t.mesh.material as Material).dispose();
      for (const c of t.clips) c.geometry.dispose();
    }
    tubes.clear();
    tubeMeshes.clear();
  }

  function buildTubes(sp: LapSceneSpec): void {
    const k = JSON.stringify([sp.restTubes, sp.tubes.map((t) => [t.handle, t.radius, t.kind, t.clips, t.divided]), sp.specimen?.state === "in-situ" || sp.specimen?.state === "detached"]);
    if (k === tubeKey) return;
    const had = new Map([...tubeMeshes].map(([h, t]) => [h, t.clipCount] as const));
    tubeKey = k;
    clearTubes();
    for (const t of sp.tubes) {
      const shape = drawnTube(sp, t);
      const { geometry, curve } = tubeGeometry(shape, mobility, alongSpecimen, flare, view.dir, t.kind === "duct" ? 1 : 0.15, (p) => sp.tubes.some((o) => o !== t && restOf(sp, o.handle).some((q) => q.distanceTo(p) < o.radius + 0.003)));
      const mesh = new Mesh(geometry, tissue(t.kind, { attributes: true }));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.customDepthMaterial = shadowOf.moving;
      tubes.add(mesh);
      picker.add(mesh, { kind: "tube", handle: t.handle }, { attributes: true, grow: Math.max(0.0008, 0.0022 - t.radius * 0.4) });
      const clips = clipPositions(t.clips, curve.getLength(), t.divided).filter((u) => !(shape.gone && onSpecimen(shape, u))).map((u, i) => {
        const clip = new Mesh(clipGeometry(t.radius), titanium);
        clip.castShadow = clip.receiveShadow = true;
        clip.userData = { u, fresh: i >= (had.get(t.handle) ?? 0) ? 1 : 0 };
        tubes.add(clip);
        return clip;
      });
      tubeMeshes.set(t.handle, { mesh, clips, curve, spec: shape, divided: t.divided, clipCount: t.clips, kind: t.kind, radius: t.radius });
      let label = labelEls.get(t.handle);
      if (!label) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "lap-label";
        el.dataset.handle = t.handle;
        el.textContent = t.handle;
        el.addEventListener("click", () => opts.onPick({ kind: "tube", handle: t.handle }));
        labels.appendChild(el);
        label = { el, at: 0.5 };
        labelEls.set(t.handle, label);
      }
      label.at = t.divided ? (shape.held === 0 ? 0.7 : 0.3) : 0.5;
      label.el.setAttribute("aria-label", opts.labelTitle(t.handle));
    }
  }

  const tmpA = new Vector3(), tmpB = new Vector3(), tmpC = new Vector3();
  /** Where a point of the moving tissue lies now. */
  const now = (p: Vector3, out: Vector3, field: readonly [number, number] = [mobility(p), -1]): Vector3 => out.copy(p).add(displacement(motion, p, field[0], field[1], tmpC));
  /** A place along a tube, as it lies now. */
  const onTube = (t: { curve: ReturnType<typeof centreline>; spec: TubeSpec }, u: number, out: Vector3): Vector3 => {
    const p = t.curve.getPointAt(u, new Vector3());
    return now(p, out, tubeField(t.spec, u, mobility(p), alongSpecimen(p), t.curve.getLength()));
  };

  function placeClips(dt: number): void {
    for (const t of tubeMeshes.values())
      for (const clip of t.clips) {
        const u = clip.userData.u as number;
        const tan = t.curve.getTangentAt(u, tmpB);
        onTube(t, u, clip.position);
        aim(clip, tan, view.dir);
        // a clip just placed closes on the tube
        clip.userData.fresh = Math.max(0, (clip.userData.fresh as number) - dt * 5);
        clip.scale.setScalar(1).setY(1 + 1.6 * (clip.userData.fresh as number));
      }
  }

  /* ---------------- instruments ---------------- */

  const shaftMat = new MeshPhysicalMaterial({ color: 0x15171b, roughness: 0.44, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.34 });

  /**
   * Where a shaft seems to come from: its port, swung caudally or towards the scope until it passes no organ and no
   * grasper it would otherwise go through (a grasper may touch what it holds). `last`: where it came from until now, kept while it will do.
   */
  function clearLine(port: Vector3, tip: Vector3, holds: boolean, last?: Vector3): Vector3 {
    const best = port.clone();
    let cost = Infinity;
    for (let i = 0; i <= 15; i += 3)
      for (let j = 0; j <= 15; j += 3) {
        tmpC.set(port.x, port.y - 0.008 * i, port.z + 0.003 * i).addScaledVector(view.dir, -0.009 * j);
        let c = 0.4 * i + 0.4 * j + (last ? 60 * tmpC.distanceTo(last) : 0);
        for (let t = 0.1; t < 0.8 && c < cost; t += 0.05) {
          tmpA.copy(tip).lerp(tmpC, t);
          if (insideSolid(tmpA)) c += 12;
          if (!(holds && t < 0.3) && inSpecimen(tmpA)) c += 10;
        }
        if (c < cost) {
          cost = c;
          best.copy(tmpC);
        }
      }
    return best;
  }

  /** Where an idle instrument waits: back along its shaft from `to`, out of every organ. */
  function resting(to: Vector3, from: Vector3): Vector3 {
    let t = 0.36; // at the edge of the field, not over what is being looked at
    while (t < 0.8 && (insideSolid(tmpA.copy(to).lerp(from, t)) || inSpecimen(tmpA))) t += 0.06;
    return to.clone().lerp(from, t);
  }

  /** Instruments on their way out through their port: gone from the field, still seen for a moment. */
  const leaving: { t: Tool; left: number }[] = [];
  const OUT_S = 0.6;
  function discard(t: Tool): void {
    tools.remove(t.root);
    t.model.dispose();
    t.shaft.geometry.dispose();
  }
  function moveOut(dt: number): void {
    for (let i = leaving.length - 1; i >= 0; i--) {
      const x = leaving[i];
      x.left -= dt;
      if (x.left <= 0) {
        discard(x.t);
        leaving.splice(i, 1);
      } else {
        // drawn back gently at first, then away
        const gone = 1 - x.left / OUT_S;
        x.t.root.position.copy(x.t.tip).addScaledVector(tmpA.copy(x.t.from).sub(x.t.tip), 0.75 * gone * gone);
      }
    }
  }

  function syncTools(sp: LapSceneSpec): void {
    const seen = new Set(sp.shafts.map((s) => s.port));
    for (const [port, t] of toolset)
      if (!seen.has(port) || sp.shafts.find((s) => s.port === port)!.instrument !== t.id) {
        if (reduced()) discard(t);
        else leaving.push({ t, left: OUT_S });
        toolset.delete(port);
      }
    for (const s of sp.shafts) {
      let t = toolset.get(s.port);
      const to = v3(s.to);
      if (!t) {
        const root = new Group();
        const m = buildInstrument(s.instrument, s.radius);
        const shaft = new Mesh(shaftGeometry(s.radius), shaftMat);
        shaft.castShadow = true;
        root.add(m.group, shaft);
        tools.add(root);
        const from = clearLine(v3(s.from), to, s.instrument === "grasper");
        // it comes in along its own axis
        const rest = resting(to, from);
        t = { id: s.instrument, radius: s.radius, model: m, shaft, root, port: v3(s.from), from, fromGoal: from.clone(), checked: to.clone(), tip: to.clone().lerp(from, 0.62), goal: rest, open: 0.4, heat: 0, age: 0, to: new Vector3(), idle: 0, over: new Vector3(), lift: new Vector3(), side: 0 };
        toolset.set(s.port, t);
      }
      const worked = !(Math.abs(to.x - home.target.x) + Math.abs(to.y - home.target.y) + Math.abs(to.z - home.target.z) < 1e-9);
      if (t.to.distanceToSquared(to) < 1e-12) continue; // nothing new for this one
      t.to.copy(to);
      if (hand?.host.port() === s.port && pointer.inside) continue;
      t.idle = worked ? -1.6 : 0; // time to be seen at its work
      t.goal.copy(worked ? to.clone().addScaledVector(view.dir, -0.004) : resting(to, t.from));
    }
  }

  /**
   * Two instruments never share a place. A free one that crosses a grasper holding tissue goes in front of it, or
   * behind where it already is well behind, and keeps that side until they part: its tip and its shaft are moved
   * square to the two axes by what is missing.
   */
  function passBy(port: string, t: Tool, dt: number): void {
    const over = new Vector3(), lift = new Vector3();
    let near = false;
    if (!grabs.has(port))
      for (const [p, o] of toolset) {
        if (o === t || !grabs.has(p)) continue;
        const need = t.radius + o.radius + 0.0012;
        const along = o.from.clone().sub(o.tip), long = along.length();
        along.divideScalar(long || 1);
        const shaft = t.from.clone().sub(t.tip), reach = shaft.length();
        shaft.divideScalar(reach || 1);
        const r = t.tip.clone().sub(o.tip);
        // the tip against the other's shaft: `front` is square to that shaft, on the scope's side
        const front = view.dir.clone().negate().addScaledVector(along, view.dir.dot(along)).normalize();
        const v = r.dot(along), depth = r.dot(front), aside = r.dot(tmpC.copy(front).cross(along));
        const past = v < 0 ? v : 0;
        const tipNear = v < long && Math.hypot(aside, past) < need;
        // the two axes where they come closest
        const n = shaft.clone().cross(along), square = n.lengthSq();
        const cos = shaft.dot(along);
        const s = square > 1e-4 ? (cos * v - r.dot(shaft)) / square : -1, u = v + cos * s;
        const beyond = Math.max(0, -u);
        const crossing = s > 0 && s < reach && u < long && beyond < need;
        if (!tipNear && !crossing) continue;
        n.normalize();
        if (n.dot(front) < 0) n.negate();
        const gap = r.dot(n);
        near = true;
        // in front, unless it is clear behind as it is; a little give before it changes over
        const natural = crossing ? gap : depth;
        t.side = natural < -need * (t.side < 0 ? 0.4 : 1.1) ? -1 : 1;
        if (tipNear) {
          const want = Math.sqrt(need * need - aside * aside - past * past);
          if (depth * t.side < want) lift.addScaledVector(front, t.side * want - depth);
        }
        if (crossing) {
          const want = Math.sqrt(need * need - beyond * beyond);
          const have = gap + lift.dot(n) * (1 - s / reach);
          if (have * t.side < want) over.addScaledVector(n, clamp((t.side * want - have) / Math.max(0.06, s / reach), -0.03, 0.12));
        }
      }
    if (!near) t.side = 0;
    over.clampLength(0, 0.12);
    lift.clampLength(0, 0.014);
    // aside in good time, back again slowly
    const pace = ease(over.lengthSq() > t.over.lengthSq() ? 14 : 2, dt);
    t.over.add(over.sub(t.over).multiplyScalar(pace).clampLength(0, 0.3 * dt)); // never a swing
    t.lift.lerp(lift, ease(lift.lengthSq() > t.lift.lengthSq() ? 24 : 6, dt));
  }

  function placeTools(dt: number): void {
    for (const [port, t] of toolset) {
      const g = grabs.get(port);
      const before = t.idle;
      t.idle = g || !spec?.live || (hand?.host.port() === port && (pointer.inside || hand.core.working)) ? Math.min(0, t.idle) : t.idle + dt;
      // left alone, it draws back to the edge so that nothing is hidden behind it
      if (before < 0.4 && t.idle >= 0.4) t.goal.copy(resting(home.target, t.from));
      if (g) {
        now(g.at, t.goal, fieldOf(g));
        t.goal.addScaledVector(view.dir, 0.0015);
        t.open += (0 - t.open) * ease(14, dt);
      }
      if (t.checked.distanceTo(t.goal) > 0.006) {
        t.checked.copy(t.goal);
        t.fromGoal.copy(clearLine(t.port, t.goal, t.id === "grasper", t.fromGoal));
      }
      t.from.lerp(t.fromGoal, ease(6, dt));
      t.age += dt;
      t.tip.lerp(t.goal, ease(g ? 30 : t.idle >= 0.4 ? 0.5 + 3.5 * smooth(0.4, 1.4, t.idle) : 3 + 13 * smooth(0.1, 0.7, t.age), dt));
      passBy(port, t, dt);
      t.root.position.copy(t.tip).add(t.lift);
      const back = tmpA.copy(t.from).add(t.over).sub(t.root.position);
      aim(t.root, tmpB.copy(back).negate(), view.up);
      t.shaft.position.z = -t.model.neck - Math.max(0.01, back.length());
      t.shaft.scale.z = Math.max(0.01, back.length());
      t.model.setOpen(t.open);
      t.model.setHeat(t.heat);
    }
  }

  /* ---------------- pulls ---------------- */

  /** A hold let go for another by the same instrument: the tissue eases back instead of snapping. */
  function letGo(port: string): void {
    const g = grabs.get(port);
    if (!g) return;
    grabs.delete(port);
    if (!reduced() && g.pull.lengthSq() > 1e-8) grabs.set(`${port}~`, { ...g, goal: new Vector3() });
  }

  function syncGrabs(sp: LapSceneSpec): void {
    const wanted = new Map((sp.grabs ?? []).map((g) => [g.port, g] as const));
    if (preview && wanted.get(preview.port)?.organ === preview.organ) preview = null;
    for (const [port, g] of grabs) if (!wanted.has(port) && preview?.port !== port) g.goal.set(0, 0, 0);
    for (const g of wanted.values()) {
      if (preview?.port === g.port) continue;
      const have = grabs.get(g.port);
      const goal = v3(g.pull).multiplyScalar(1.15);
      if (have && have.organ === g.organ) have.goal.copy(have.goal.lengthSq() > 1e-9 && have.goal.angleTo(goal) < 0.35 ? have.goal : goal);
      else grabs.set(g.port, { port: g.port, organ: g.organ, at: onSurface(g.organ, v3(g.at)), pull: have?.pull ?? new Vector3(), velocity: new Vector3(), goal, lift: have?.lift ?? 0 });
    }
  }

  /** The point of an organ's surface nearest `p` on the scope's side. */
  function onSurface(organ: string, p: Vector3): Vector3 {
    const mesh = organMeshes.get(organ);
    if (!mesh) return p;
    const pos = mesh.geometry.getAttribute("position");
    const probe = p.clone().addScaledVector(view.dir, -0.03);
    let best = Infinity;
    const out = p.clone();
    for (let i = 0; i < pos.count; i++) {
      const d = (pos.getX(i) - probe.x) ** 2 + (pos.getY(i) - probe.y) ** 2 + (pos.getZ(i) - probe.z) ** 2 + 6 * ((pos.getX(i) - p.x) ** 2 + (pos.getY(i) - p.y) ** 2 + (pos.getZ(i) - p.z) ** 2);
      if (d < best) {
        best = d;
        out.set(pos.getX(i), pos.getY(i), pos.getZ(i));
      }
    }
    return out;
  }

  const fieldOf = (g: Grab): readonly [number, number] => (g.organ === spec?.specimen?.id || spec?.specimen?.parts.includes(g.organ) ? [1, alongSpecimen(g.at)] : [mobility(g.at), -1]);

  /** How far a held specimen must come towards the scope not to be drawn through the liver. */
  function clearance(g: Grab): number {
    const f = fieldOf(g);
    if (f[1] < 0) return 0;
    const shift = tmpA.copy(motion.uPeel.value).multiplyScalar(smooth(0, 0.55, motion.uFreed.value * 1.55 - f[1])).add(g.pull);
    // from in front of the liver backwards: deep inside it the surface is too far to tell
    const spine = [0, 0.33, 0.66, 1].map((t) => neckEnd.clone().lerp(g.at, t));
    let k = 12;
    while (k > 0 && !spine.some((p) => insideSolid(tmpB.copy(p).add(shift).addScaledVector(view.dir, -0.003 * (k - 1))))) k--;
    return 0.003 * k;
  }

  function moveTissue(dt: number): void {
    let i = 0;
    // the more of the specimen is free, the more of it follows the hand
    const loosened = Math.min(1, motion.uFreed.value * 0.9 + ([...tubeMeshes.values()].some((t) => t.divided) ? 0.35 : 0) + (spec?.specimen?.state === "detached" ? 1 : 0));
    const reach = PULL_REACH + (PULL_REACH_FREE - PULL_REACH) * loosened;
    for (const [port, g] of grabs) {
      // a damped spring: tissue follows, overshoots a little and settles
      const k = 210, c = 21;
      const steps = Math.max(1, Math.ceil(dt / 0.012));
      for (let s = 0; s < steps; s++) {
        const h = dt / steps;
        g.velocity.addScaledVector(tmpA.copy(g.goal).sub(g.pull), k * h).multiplyScalar(Math.max(0, 1 - c * h));
        g.pull.addScaledVector(g.velocity, h);
      }
      if (g.goal.lengthSq() < 1e-10 && g.pull.lengthSq() < 1e-9 && g.lift < 1e-4) {
        grabs.delete(port);
        continue;
      }
      if (i < MAX_GRABS) {
        motion.uGrabC.value[i].set(g.at.x, g.at.y, g.at.z, reach);
        g.lift += ((g.goal.lengthSq() > 1e-10 ? clearance(g) : 0) - g.lift) * ease(5, dt);
        motion.uGrabV.value[i].set(g.pull.x - view.dir.x * g.lift, g.pull.y - view.dir.y * g.lift, g.pull.z - view.dir.z * g.lift, 0);
        i++;
      }
    }
    for (; i < MAX_GRABS; i++) motion.uGrabV.value[i].set(0, 0, 0, 0);
  }

  /* ---------------- fluids, stones, the bag ---------------- */

  const fluid = { blood: 0, bile: 0, lens: 0 };
  let stones: Group | null = null;
  let bagged: Mesh | null = null;
  /** The specimen on its way into the bag (0–1), and the bag on its way out (0–1). */
  const stow = { from: new Vector3(), at: new Vector3(), into: 0, out: 0, bagFrom: new Vector3(), bagTurn: new Quaternion() };

  function syncLoose(sp: LapSceneSpec): void {
    if (sp.stones && !stones) {
      stones = new Group();
      const m = new MeshPhysicalMaterial({ color: 0x5a3d14, roughness: 0.55, clearcoat: 0.9, clearcoatRoughness: 0.25 });
      const at = field.uBile.value.w > 0 ? new Vector3(field.uBile.value.x, field.uBile.value.y, field.uBile.value.z) : v3(sp.pool);
      for (let i = 0; i < 6; i++) {
        const g = new IcosahedronGeometry(0.0021 + 0.0011 * ((i * 7) % 3) * 0.5, 4);
        relief(g, 420, 0.0006, i * 9);
        const s = new Mesh(g, m);
        s.castShadow = s.receiveShadow = true;
        s.position.copy(at).addScaledVector(view.right, Math.cos(i * 2.4) * 0.008).addScaledVector(view.up, -0.004 - 0.003 * (i % 3)).addScaledVector(view.dir, -0.006 + Math.sin(i * 2.4) * 0.002);
        stones.add(s);
      }
      loose.add(stones);
    } else if (!sp.stones && stones) {
      loose.remove(stones);
      stones = null;
    }
    const state = sp.specimen?.state ?? "in-situ";
    const body = sp.specimen ? organMeshes.get(sp.specimen.id) : undefined;
    if (body) body.visible = state === "in-situ" || state === "detached";
    if (state === "bagged" && !bagged && body) {
      const g = body.geometry.clone();
      g.computeBoundingBox();
      const c = g.boundingBox!.getCenter(new Vector3());
      now(c, stow.from, [1, alongSpecimen(c)]);
      stow.into = reduced() ? 1 : 0;
      stow.out = 0;
      g.translate(-c.x, -c.y, -c.z);
      fieldAttribute(g, () => [0, -1, 0]);
      bagged = new Mesh(g, tissue("gallbladder", { attributes: true }));
      loose.add(bagged);
      const bag = buildInstrument("retrieval-bag", 0.005);
      bag.group.name = "bag";
      const rod = bag.group.getObjectByName("rod");
      if (rod) rod.visible = false;
      loose.add(bag.group);
      const held = [...toolset.values()].find((t) => t.id === "retrieval-bag");
      stow.bagFrom.copy(held ? held.root.position : home.target);
      if (held) stow.bagTurn.copy(held.root.quaternion);
      else stow.into = 1;
    }
    if (state !== "bagged" && bagged && !(state === "extracted" && !reduced())) unbag();
    if (bagged) {
      stow.at.copy(home.target).addScaledVector(view.up, -0.002).addScaledVector(view.dir, -0.019).addScaledVector(view.right, 0.013);
      // the instrument that brought the bag in lets go of it: only its own bag is drawn
      for (const t of toolset.values()) if (t.id === "retrieval-bag") t.root.visible = false;
    }
  }

  function unbag(): void {
    for (const c of [...loose.children]) if (c !== stones) loose.remove(c);
    bagged = null;
  }

  /** The specimen sinks into the bag; taken out, the bag leaves towards the port beside the scope. */
  function carryBag(dt: number): void {
    const bag = loose.getObjectByName("bag");
    if (!bagged || !bag) return;
    stow.into = Math.min(1, stow.into + dt / 1.1);
    if (spec?.specimen?.state === "extracted") stow.out += dt / 0.9;
    if (stow.out >= 1) return unbag();
    const k = smooth(0, 1, stow.into), away = stow.out * stow.out;
    const off = tmpA.copy(view.up).multiplyScalar(0.075 * away).addScaledVector(view.dir, -0.02 * away);
    bagged.position.copy(stow.from).lerp(stow.at, k).addScaledVector(view.up, 0.012 * Math.sin(Math.PI * k)).add(off);
    bagged.scale.setScalar(1 - 0.54 * smooth(0.15, 1, stow.into));
    // the bag is let down from where its instrument held it, over the first half of that
    const down = smooth(0, 0.55, stow.into);
    aim(bag, tmpB.copy(view.dir), view.up);
    bag.quaternion.slerp(stow.bagTurn, 1 - down);
    bag.position.copy(stow.bagFrom).lerp(tmpB.copy(stow.at).addScaledVector(view.up, 0.0135), down).add(off);
    bag.scale.setScalar(1 - 0.32 * down);
  }

  function fluids(dt: number, beat: number): void {
    const sp = spec;
    if (!sp) return;
    const want = sp.blood === "haze" ? 1 : sp.blood === "pool" ? 0.55 : 0;
    fluid.blood += (want - fluid.blood) * ease(want > fluid.blood ? 0.7 : 1.6, dt);
    fluid.bile += ((sp.bile ? 0.8 : 0) - fluid.bile) * ease(0.9, dt);
    fluid.lens += ((sp.blood === "haze" ? 0.5 : 0) - fluid.lens) * ease(1.1, dt);
    const open = [...tubeMeshes.values()].filter((t) => t.divided && t.clipCount < 2);
    const source = (kind: (k: string) => boolean): Vector3 => {
      const t = open.find((x) => kind(x.kind));
      return t ? onTube(t, t.spec.held === 0 ? 0.53 : 0.47, new Vector3()) : v3(sp.pool).addScaledVector(view.dir, -0.004);
    };
    const red = source((k) => k !== "duct"), green = source((k) => k === "duct");
    field.uBlood.value.set(red.x, red.y, red.z, fluid.blood);
    field.uBile.value.set(green.x, green.y, green.z, fluid.bile);
    // a cut artery spurts with the pulse
    if (sp.blood !== "none" && !reduced()) {
      const t = open.find((x) => x.kind !== "duct");
      const jets = sp.blood === "haze" ? 12 : 4;
      if (t && beat > 0.25) for (let i = 0; i < jets; i++) particles.spurt(red, view.up.clone().multiplyScalar(0.7).addScaledVector(view.dir, -0.8), 0.1 * beat, 1);
    }
  }

  /* ---------------- the hand ---------------- */

  const pointer = { inside: false, x: 0, y: 0, moved: false };
  let handDepth = 0.06;
  let smoking = 0;
  let sounding: "cautery" | "suction" | null = null;
  const hand = opts.hands
    ? {
        host: opts.hands,
        core: new Hand({
          instrument: () => spec?.shafts.find((s) => s.port === opts.hands!.port())?.instrument ?? null,
          port: () => (spec?.live ? opts.hands!.port() : null),
          energy: () => opts.hands!.energy(),
          regionAt,
          act: (g) => {
            const taken = opts.hands!.act(g);
            if (g.kind === "pull") {
              const held = grabs.get(g.port);
              if (taken) preview = { organ: g.organ, port: g.port, until: performance.now() + 6000 };
              else if (held) held.goal.set(0, 0, 0);
              opts.onSound?.("grasp");
            }
            if (g.kind === "tube" && taken) {
              const inst = spec?.shafts.find((s) => s.port === g.port)?.instrument;
              if (inst === "clip-applier") opts.onSound?.("clip");
              if (inst === "scissors") opts.onSound?.("cut");
            }
            return taken;
          },
        }),
      }
    : null;

  /** What dissecting here works on. */
  function regionAt({ rest: p, target }: Hit): string | null {
    if (overBed(p)) {
      // between the specimen and the liver: what lies over the neck comes first, the bed when that is done
      const first = spec?.regions?.find((r) => !r.bed && r.leads && r.open && r.cleared < 1);
      if (first) return p.distanceTo(v3(first.centre)) < first.radius * 2.2 ? first.id : null;
      const bed = bedAt(p);
      if (bed) return bed;
    }
    const near = cover?.regionAt(p)?.id;
    // on an organ's own surface only what lies between it and the specimen is dissected, not the tissue beside it
    if (near && (target.kind !== "organ" || spec?.regions?.find((r) => r.id === near)?.leads)) return near;
    return bedAt(p);
  }

  /** The specimen's bed under the pointer: the plane between it and the liver, still to be dissected. */
  function bedAt(p: Vector3): string | null {
    const bed = spec?.regions?.find((r) => r.bed);
    if (!bed || bed.cleared >= 1 || spec?.specimen?.state !== "in-situ") return null;
    return overBed(p) || p.distanceTo(v3(bed.centre)) < bed.radius * 1.1 ? bed.id : null;
  }

  /** Canvas position (CSS px) → the undistorted picture (0–1), as the camera chain bends it. */
  function through(x: number, y: number): [number, number] {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    const qx = (x / w) * 2 - 1, qy = 1 - (y / h) * 2, a = w / h;
    const r2 = (qx * qx * a * a + qy * qy) / (1 + a * a);
    const k = 0.93 + 0.085 * r2;
    return [(qx * k + 1) / 2, (1 - qy * k) / 2];
  }

  function hitAt(x: number, y: number): Hit | null {
    const [u, v] = through(x, y);
    const hit = picker.at(camera, u, v);
    if (hit?.target.kind === "organ") hit.target = { kind: "organ", id: partOf(hit.target.id, hit.rest) };
    // a grasper closed on the fat over the specimen holds the specimen
    else if (hit?.target.kind === "cover" && holding() === "grasper" && spec?.specimen && overSpecimen(hit.rest) < 0.0115) hit.target = { kind: "organ", id: partOf(spec.specimen.id, hit.rest) };
    return hit;
  }

  const holding = (): string | null => spec?.shafts.find((s) => s.port === hand?.host.port())?.instrument ?? null;

  /** The specimen is one surface: the part of it that was touched (its neck, its body, its fundus). */
  function partOf(id: string, at: Vector3): string {
    if (id !== spec?.specimen?.id) return id;
    let best = id, q = Infinity;
    for (const o of spec.organs)
      if (spec.specimen.parts.includes(o.id))
        for (const p of o.points) {
          const d = v3(p).sub(v3(o.offset)).distanceTo(at);
          if (d < q) {
            q = d;
            best = o.id;
          }
        }
    return best;
  }

  /** The point `depth` m in front of the lens under the pointer. */
  function pointAt(x: number, y: number, depth: number, out: Vector3): Vector3 {
    const [u, v] = through(x, y);
    out.set(u * 2 - 1, 1 - v * 2, 0.5).unproject(camera).sub(camera.position);
    return out.multiplyScalar(depth / Math.max(1e-6, out.dot(view.dir))).add(camera.position);
  }

  function followHand(dt: number): void {
    if (!hand || !spec?.live) return;
    const port = hand.host.port();
    const t = port ? toolset.get(port) : undefined;
    if (!t || !port) {
      hand.host.onState?.(null);
      return;
    }
    if (pointer.inside) {
      const pulling = hand.core.working && t.id === "grasper";
      const hit = pulling ? null : hitAt(pointer.x, pointer.y);
      if (hit) handDepth += (hit.depth - handDepth) * (hand.core.working ? ease(12, dt) : 1);
      const at = pointAt(pointer.x, pointer.y, handDepth, new Vector3());
      hand.core.move(pulling ? lastHit : hit, at, pointer.x, pointer.y);
      if (!pulling) lastHit = hit;
      hovered = hit?.target.kind === "tube" ? hit.target.handle : null;
      if (!grabs.has(port) || pulling) t.goal.copy(at).addScaledVector(view.dir, hand.core.working ? -0.0008 : -0.0035);
    }
    const f = hand.core.tick(dt);
    if (!grabs.has(port)) t.open += (f.open - t.open) * ease(16, dt);
    t.heat += ((f.energised ? 1 : 0) - t.heat) * ease(8, dt);
    if (f.pull) {
      let g = grabs.get(port);
      if (!g || g.organ !== f.pull.organ || g.at.distanceToSquared(f.pull.at) > 1e-10) {
        letGo(port);
        g = { port, organ: f.pull.organ, at: f.pull.at.clone(), pull: new Vector3(), velocity: new Vector3(), goal: new Vector3(), lift: 0 };
        grabs.set(port, g);
        opts.onSound?.("grasp");
      }
      preview = { organ: f.pull.organ, port, until: performance.now() + 6000 };
      g.goal.copy(f.pull.pull);
    }
    if (f.stroking) {
      const took = cover?.stroke(f.stroking, 0.0042, dt * 2.6) ?? 0;
      if (f.energised && (took > 0 || bedAt(f.stroking))) {
        smoking += dt * 34;
        field.uChar.value = Math.min(0.75, field.uChar.value + dt * 0.12);
      }
    } else if (f.energised) smoking += dt * 12;
    while (smoking > 1) {
      smoking -= 1;
      if (!reduced()) particles.smoke(t.tip, field.uDown.value.clone().negate());
    }
    const s = f.energised ? "cautery" : f.suction ? "suction" : null;
    if (s !== sounding) {
      if (sounding) opts.onSound?.(`${sounding}-off`);
      if (s) opts.onSound?.(`${s}-on`);
      sounding = s;
    }
    hand.host.onState?.(pointer.inside ? hand.core.state() : null);
  }
  let lastHit: Hit | null = null;

  /* ---------------- pointer ---------------- */

  const place = (e: PointerEvent): void => {
    const r = canvas.getBoundingClientRect();
    pointer.x = e.clientX - r.left;
    pointer.y = e.clientY - r.top;
  };
  let turning: { x: number; y: number; yaw: number; pitch: number } | null = null;
  let downAt: [number, number] | null = null;
  const onDown = (e: PointerEvent): void => {
    place(e);
    pointer.inside = true;
    if (orbit || e.button === 1 || e.button === 2 || e.altKey) {
      turning = { x: e.clientX, y: e.clientY, yaw: look.yawGoal, pitch: look.pitchGoal };
      canvas.setPointerCapture?.(e.pointerId);
      e.preventDefault();
      if (!orbit) return;
    }
    downAt = [e.clientX, e.clientY];
    if (hand && !orbit && spec?.live) {
      canvas.setPointerCapture?.(e.pointerId);
      const hit = hitAt(pointer.x, pointer.y);
      lastHit = hit;
      if (hit) handDepth = hit.depth;
      const port = hand.host.port();
      // a grasper takes a new hold where it is pressed
      if (port && toolset.get(port)?.id === "grasper" && hit?.target.kind === "organ") letGo(port);
      hand.core.press(hit, pointAt(pointer.x, pointer.y, handDepth, new Vector3()), pointer.x, pointer.y);
    }
  };
  const onMove = (e: PointerEvent): void => {
    place(e);
    pointer.inside = true;
    if (turning) {
      look.yawGoal = clamp(turning.yaw - (e.clientX - turning.x) * 0.0035, -ORBIT, ORBIT);
      look.pitchGoal = clamp(turning.pitch - (e.clientY - turning.y) * 0.0035, -ORBIT, ORBIT);
    }
  };
  const onUp = (e: PointerEvent): void => {
    place(e);
    turning = null;
    const working = !!hand && hand.core.working;
    const quick = !!downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 5;
    downAt = null;
    if (working) hand!.core.release();
    if (e.pointerType === "touch") pointer.inside = false;
    if (!quick) return;
    const t = (working ? lastHit : hitAt(pointer.x, pointer.y))?.target;
    if (t?.kind === "tube") opts.onPick({ kind: "tube", handle: t.handle });
    else if (t?.kind === "organ" && !hand) opts.onPick({ kind: "organ", id: t.id });
  };
  const onLeave = (): void => {
    if (!hand?.core.working) pointer.inside = false;
  };
  const onWheel = (e: WheelEvent): void => {
    if (!spec?.live) return;
    e.preventDefault();
    api.advance!(-Math.sign(e.deltaY) * 0.12);
  };
  const noMenu = (e: Event): void => e.preventDefault();
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onLeave);
  canvas.addEventListener("pointerleave", onLeave);
  if (hand) {
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("contextmenu", noMenu);
  }

  /* ---------------- size and pace ---------------- */

  let density = Math.min(typeof devicePixelRatio === "number" ? devicePixelRatio : 1, quality === "high" ? 1.5 : 1);
  const resize = (): void => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(Math.round(w * density), Math.round(h * density), false);
    chain.resize(w * density, h * density);
    camera.aspect = w / h;
    camera.fov = w / h < 1 ? Math.min(78, FOV / Math.sqrt(w / h)) : FOV;
    camera.updateProjectionMatrix();
  };
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
  ro?.observe(canvas);
  resize();
  const pacer = new Pacer({ density, plain: quality === "low" });
  function keepPace(raw: number): void {
    const next = pacer.frame(raw);
    if (!next) return;
    density = next.density;
    if (next.plain) {
      chain.setQuality("low");
      lamp.castShadow = false;
    }
    resize();
  }

  /* ---------------- update ---------------- */

  /** A dissection someone else is doing (the demonstration, an older frame): the instrument is seen to work. */
  let labour: { port: string; at: Vector3; radius: number; left: number } | null = null;
  let clearedBefore = new Map<string, number>();
  function noteLabour(sp: LapSceneSpec): void {
    for (const r of sp.regions ?? []) {
      const at = v3(r.centre);
      const s = sp.shafts.find((x) => v3(x.to).distanceToSquared(at) < 1e-10);
      const mine = s && hand?.host.port() === s.port && pointer.inside;
      if (s && !mine && r.cleared > 0 && (sp.live && clearedBefore.has(r.id)) && (r.cleared > clearedBefore.get(r.id)! || r.cleared < 1)) labour = { port: s.port, at, radius: r.radius, left: 1.3 };
      clearedBefore.set(r.id, r.cleared);
    }
  }
  function work(dt: number): void {
    const t = labour && toolset.get(labour.port);
    if (!labour || !t) return;
    labour.left -= dt;
    if (labour.left <= 0) {
      labour = null;
      return;
    }
    const w = labour.left * 9;
    t.goal.copy(labour.at).addScaledVector(view.dir, -labour.radius * 0.45).addScaledVector(view.right, Math.sin(w) * labour.radius * 0.45).addScaledVector(view.up, Math.cos(w * 0.63) * labour.radius * 0.4);
    t.open += (0.4 + 0.4 * Math.sin(w * 2) - t.open) * ease(12, dt);
    cover?.stroke(tmpA.copy(t.tip).addScaledVector(view.dir, 0.003), 0.004, dt * 1.6);
    if (t.id === "hook" && !reduced()) {
      t.heat = 1;
      smoking += dt * 22;
      field.uChar.value = Math.min(0.75, field.uChar.value + dt * 0.1);
      while (smoking > 1) {
        smoking -= 1;
        particles.smoke(t.tip, field.uDown.value.clone().negate());
      }
    }
  }

  function rebuild(sp: LapSceneSpec): void {
    const live = sp.live && !!sp.camera;
    const handles = new Set(live ? sp.tubes.map((t) => t.handle) : []);
    for (const [h, l] of labelEls)
      if (!handles.has(h)) {
        l.el.remove();
        labelEls.delete(h);
      }
    scene.visible = live;
    if (!live || !sp.camera) return;
    const k = JSON.stringify(sp.camera);
    if (k !== cameraKey) {
      cameraKey = k;
      home.port.copy(v3(sp.camera.at));
      home.target.copy(v3(sp.camera.target));
      home.up.copy(v3(sp.camera.up));
      placeCamera(0, 1);
    }
    const base = JSON.stringify([k, !!model, sp.organs.filter((o) => o.tint !== "plate").map((o) => o.id)]);
    if (base !== builtFor && sp.organs.length) {
      builtFor = base;
      buildField(sp);
    }
    cover?.update(coverRegions(sp), bareTubes(sp));
    buildTubes(sp);
    syncTools(sp);
    noteLabour(sp);
    syncGrabs(sp);
    syncLoose(sp);
    highlight();
  }

  function highlight(): void {
    for (const [h, t] of tubeMeshes) setGlow(t.mesh.material as MeshPhysicalMaterial, h === selected ? 1 : h === hovered ? 0.5 : 0);
    for (const [h, l] of labelEls) l.el.classList.toggle("selected", h === selected);
  }

  /* ---------------- frame loop ---------------- */

  const clock = new Clock();
  const projected = new Vector3();
  /** A point as it lies now → where the canvas shows it (CSS px), or null outside the picture. */
  function onCanvas(p: Vector3): [number, number] | null {
    const w = canvas.clientWidth, h = canvas.clientHeight, a = w / h;
    projected.copy(p).project(camera);
    if (!(projected.z < 1 && Math.abs(projected.x) <= 1.05 && Math.abs(projected.y) <= 1.05)) return null;
    // undo the lens's bend (a few rounds are enough)
    let x = projected.x, y = projected.y;
    for (let i = 0; i < 3; i++) {
      const k = 0.93 + (0.085 * (x * x * a * a + y * y)) / (1 + a * a);
      x = projected.x / k;
      y = projected.y / k;
    }
    return [((x + 1) / 2) * w, ((1 - y) / 2) * h];
  }
  function tubeAt(handle: string, u: number): [number, number] | null {
    const tube = tubeMeshes.get(handle);
    return tube ? onCanvas(onTube(tube, u, new Vector3())) : null;
  }
  function placeLabels(): void {
    for (const [handle, l] of labelEls) {
      const at = tubeAt(handle, l.at);
      l.el.hidden = !at;
      if (at) l.el.style.transform = `translate(${Math.round(at[0])}px, ${Math.round(at[1])}px)`;
    }
  }

  const life = { t: 0 };
  function step(dt: number, at: number): void {
    const sp = spec!;
    const still = reduced();
    life.t += dt;
    // the ventilator (14 breaths a minute) and the pulse (72): the picture's own, not the patient's monitor
    const breath = (life.t * 14) / 60;
    const beat = Math.pow(Math.max(0, Math.sin(((life.t * 72) / 60) * Math.PI * 2)), 3);
    motion.uBreath.value = still ? 0 : Math.sin(breath * Math.PI * 2) * 0.9 + 0.1 * Math.sin(breath * Math.PI * 4);
    motion.uBeat.value = still ? 0 : beat;
    field.uTime.value = life.t;
    if (preview && at > preview.until && !hand?.core.working) api.settle!();
    placeCamera(still ? 0 : at, dt);
    // the specimen comes off its bed as the plate and then the bed are dissected
    const bed = sp.regions?.find((r) => r.bed);
    const plate = sp.regions?.filter((r) => !r.bed && r.id !== sp.regions![0].id && r.centre && v3(r.centre).distanceTo(home.target) < 0.03).map((r) => r.cleared) ?? [];
    const gone = sp.specimen && sp.specimen.state !== "in-situ";
    const freed = gone ? 1 : clamp(0.22 * (plate[0] ?? 0) + 0.78 * (bed?.cleared ?? 0), 0, 1);
    motion.uFreed.value += (freed - motion.uFreed.value) * ease(2.2, dt);
    field.uBedBare.value = motion.uFreed.value * 0.98;
    motion.uPeel.value.copy(view.dir).multiplyScalar(-LIFT * 0.75).addScaledVector(view.up, LIFT * 0.35).addScaledVector(field.uDown.value, gone ? 0.004 : 0);
      if (gone) motion.uPeel.value.addScaledVector(view.dir, -0.013);
    followHand(dt);
    work(dt);
    moveTissue(dt);
    placeTools(dt);
    moveOut(dt);
    placeClips(dt);
    carryBag(dt);
    fluids(dt, beat);
    particles.tick(dt, field.uDown.value, canvas.clientHeight * density);
    if (cover?.tick(dt) && coverMesh) coverMesh.visible = cover.geometry.drawRange.count > 0;
    if (hovered !== lastHover) {
      lastHover = hovered;
      highlight();
      canvas.style.cursor = hand ? "none" : "";
    }
  }
  let lastHover: string | null = null;

  function draw(): void {
    placeLabels();
    chain.render(scene, camera, { exposure: 1, blood: fluid.lens, fog: Math.min(0.26, particles.smoking * 0.3), smear: 0, time: life.t });
  }

  function frame(): void {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    const raw = clock.getDelta();
    if (document.hidden || !canvas.isConnected || !canvas.getClientRects().length) return;
    if (!spec?.live) return;
    const dt = Math.min(raw, 0.05);
    step(dt, performance.now());
    draw();
    keepPace(raw);
  }

  /* ---------------- the anatomy model (optional) ---------------- */

  if (opts.modelUrl || opts.modelData)
    void (opts.modelData ? new GLTFLoader().parseAsync(opts.modelData, "") : new GLTFLoader().loadAsync(opts.modelUrl!))
      .then((gltf) => {
        if (disposed) return;
        model = gltf.scene;
        model.updateMatrixWorld(true);
        const sp = spec;
        key = "";
        if (sp) api.update(sp);
      })
      .then(
        () => !disposed && opts.onModel?.(true),
        () => !disposed && opts.onModel?.(false),
      );

  const api: LaparoscopeApi = {
    update(next) {
      spec = next;
      const k = JSON.stringify(next);
      if (k === key) return;
      key = k;
      rebuild(next);
      if (!next.live) {
        renderer.setRenderTarget(null);
        renderer.clear();
      }
    },
    select(handle) {
      selected = handle;
      highlight();
    },
    setOrbit(on) {
      orbit = on;
      if (!on) api.resetView();
      return orbit;
    },
    resetView() {
      look.yawGoal = look.pitchGoal = 0;
      look.depthGoal = SCOPE_DEPTH;
    },
    advance(by) {
      look.depthGoal = clamp(look.depthGoal + by * 0.5, SCOPE_RANGE[0], SCOPE_RANGE[1]);
    },
    settle() {
      preview = null;
      if (spec) {
        for (const g of grabs.values()) if (!(spec.grabs ?? []).some((x) => x.port === g.port && x.organ === g.organ)) g.goal.set(0, 0, 0);
        syncGrabs(spec);
      }
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onLeave);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", noMenu);
      if (sounding) opts.onSound?.(`${sounding}-off`);
      ro?.disconnect();
      clearStatics();
      for (const t of [...toolset.values(), ...leaving.map((x) => x.t)]) discard(t);
      for (const l of labelEls.values()) l.el.remove();
      labelEls.clear();
      picker.dispose();
      particles.dispose();
      chain.dispose();
      noise.dispose();
      vessels.dispose();
      environment.dispose();
      titanium.dispose();
      shadowOf.still.dispose();
      shadowOf.moving.dispose();
      shaftMat.dispose();
      model?.traverse((c) => (c as Mesh).geometry?.dispose());
      renderer.dispose();
      // a fresh canvas per window: release its WebGL context now, not at GC time (Chrome keeps ~16)
      renderer.forceContextLoss();
    },
  };
  // off-screen checks (no display, no clock) step and draw the view themselves
  probe.last = { step, draw, look, pointer, toolset, grabs, hitAt, tubeAt, tipAt: (port) => (toolset.has(port) ? onCanvas(toolset.get(port)!.tip.clone()) : null), regionOf: regionAt };
  if (typeof requestAnimationFrame === "function") frame();
  return api;
}

/** What steel reflects inside the abdomen: red-brown tissue all round and the scope's own light. */
function cavityLight(renderer: WebGLRenderer): Texture {
  const s = new Scene();
  const shell = new Mesh(new SphereGeometry(1, 24, 16), new MeshPhysicalMaterial({ color: new Color(0.72, 0.58, 0.54), roughness: 1, side: BackSide }));
  const light = new Mesh(new SphereGeometry(0.34, 16, 12), new MeshBasicMaterial({ color: new Color(11, 10.6, 10) }));
  light.position.set(0.1, -0.7, 0.45);
  const fill = new DirectionalLight(0xffffff, 1.4);
  fill.position.set(0, 0.5, -1);
  s.add(shell, light, new HemisphereLight(0xfff0ea, 0x6a3a30, 2.4), fill);
  const pmrem = new PMREMGenerator(renderer);
  const out = pmrem.fromScene(s, 0.02).texture;
  pmrem.dispose();
  for (const m of [shell, light]) {
    m.geometry.dispose();
    (m.material as Material).dispose();
  }
  return out;
}
