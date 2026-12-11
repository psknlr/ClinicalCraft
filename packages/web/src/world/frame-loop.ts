/**
 * The frame loop of a voxel world (V4): every animation frame, the player's physics (keys, or the auto-walk's
 * input in physics sub-steps so an agent's walk keeps real time on slow frames, while a human's step stays
 * clamped), the camera (head bob, sprint FOV), the hand, aiming and the position report to the app, elevator
 * rides, walking staff and pushed carts and patients, doors, sun, lights and detail culling, the NPCs' head
 * tracking, speech and breathing, the manikins' breathing, name tags, particles, clouds, the beacon, animated
 * parts and live monitor screens. While paused the scene is redrawn at a low rate; the auto-walk runs even while paused.
 */
import { MathUtils, Vector3 } from "three";
import { monitorRenderer } from "../shared/monitor-render.js";
import { clampPitch, PHYSICS, stepPlayer, targetFov, type Aabb } from "./physics.js";
import { ContactShadows } from "./contact-shadows.js";
import { Footfalls, Locomotion } from "./motion.js";
import { placeAt } from "./region.js";
import { animateDoors } from "./structures.js";
import { normAngle, rigRotationOf, yawTowards } from "./embodiment.js";
import type { NpcRecord } from "./context.js";
import { animateLive } from "./live.js";
import { setBlink, setBreath, setMouth } from "./npc.js";
import { screenSource } from "./screen-source.js";
import type { VoxelWorld } from "./voxel-world.js";

/** Within this distance (m) someone speaking to the learner turns to face them. */
const FACE_RANGE = 6;
/** How long a blink takes (s). */
const BLINK = 0.16;

/** May this NPC turn where it stands (not walking a route, not travelling with or walking behind someone)? */
function facesSpeaker(world: VoxelWorld, n: NpcRecord): boolean {
  if (n.kind === "staff") return !world.walkers.busy(n.id);
  return !world.people.patientPushes.has(n.id) && !world.people.patientEscorts.has(n.id);
}

/**
 * While paused (intro, a window or the approval dialog covers the view behind a blurred
 * backdrop) the scene is redrawn at ~8 fps instead of every frame: idle NPCs, clouds and
 * monitor screens still move, but the GPU/CPU (and the compositor re-blurring the
 * backdrop) are not busy at 60 fps behind a static panel. Autopilot walks run at full rate.
 */
const PAUSED_FRAME_MS = 125;
/** Longest stretch of an agent's walk (s) simulated in one slow frame (in physics sub-steps). */
const AGENT_FRAME_MAX = 0.5;

/** Has the player moved since `last` was reported (any distance; null: never reported)? */
export function movedSince(last: { x: number; z: number; y: number } | null, now: { x: number; z: number; y: number }): boolean {
  return !last || last.x !== now.x || last.z !== now.z || last.y !== now.y;
}

/** The frame loop of one world (`start` requests the first frame; `stop` cancels the pending one). */
export class FrameLoop {
  private raf = 0;
  private lastFrame = performance.now();
  private aimTimer = 0;
  private footfalls = new Footfalls();
  private readonly locomotion = new Locomotion();
  private shadowTime = 0;
  private movingShadow = false;
  private qualityCheck = 0;
  private readonly tmpV = new Vector3();
  private readonly tmpCam = new Vector3();
  private lastMove = 0;
  /** Where the player was when last reported (`reportMove`); null: not yet. */
  private reported: { x: number; z: number; y: number } | null = null;

  private readonly contacts: ContactShadows;

  constructor(private readonly world: VoxelWorld) {
    this.contacts = new ContactShadows(world);
  }

  /** A teleport is not a footstep or a fall. */
  resetMotion(): void {
    this.footfalls = new Footfalls();
    this.locomotion.reset();
  }

  /** Request the first frame. */
  start(): void {
    this.raf = requestAnimationFrame(this.frame);
  }

  /** Cancel the pending frame (dispose). */
  stop(): void {
    cancelAnimationFrame(this.raf);
  }

  /**
   * Where the player is, by name: THE region lookup of the world (`placeAt`, the one `WorldRuntime.regionName` uses)
   * at the avatar's position on its level — the one lookup both the place beside the map and the in-world badge show.
   */
  private region() {
    const world = this.world;
    const { facility, player, locale, levels, level } = world;
    return placeAt(facility, player.x, player.z, locale, levels.multi ? world.currentLevel() : level);
  }

  /**
   * Report where the player is (`onMove`, ≤ ~10 Hz): the region — one lookup — and, in a multi-level facility, the
   * level (its name indoors). Remembers what it reported, so a body moved while nobody plays is reported too.
   */
  private reportMove(now: number, moving: boolean): void {
    const world = this.world;
    const { player, levels, locale, callbacks } = world;
    this.lastMove = now;
    const r = this.region();
    const lv = levels.multi ? world.currentLevel() : null;
    // the level's name is shown indoors (outdoors is the ground anyway)
    const levelInfo = lv ? (world.culling.buildingAt(player.x, player.z) >= 0 ? { level: lv, levelName: levels.name(lv, locale) } : { level: lv }) : {};
    this.reported = { x: player.x, z: player.z, y: player.y };
    callbacks.onMove({ x: player.x, z: player.z, yaw: world.yaw, region: r.name, roomId: r.roomId, moving, ...levelInfo });
  }

  /** Colliders near the player (the physics step tests these). */
  private nearbyColliders(): Aabb[] {
    const { ctx, player } = this.world;
    return ctx.colliders.query(player.x, player.z, 1.6);
  }

  /**
   * Redraw the live vitals / ECG screens near the player (≤ 10 Hz each; far ones only once). Whose vitals each one
   * shows is asked every time (`screenSource`: the world model's answer — a cart wheeled to or from a bed included).
   */
  private updateScreens(now: number): void {
    const { ctx, player, people, opts, locale } = this.world;
    for (const sc of ctx.screens) {
      if (sc.kind !== "vitals" && sc.kind !== "ecg") continue;
      if (now - sc.lastDraw < 100) continue;
      const d = Math.hypot(sc.x - player.x, sc.z - player.z);
      if (d > 14 && sc.lastDraw > 0) continue;
      sc.lastDraw = now;
      let snap = null;
      let slot: string | null = null;
      try {
        slot = opts.vitals ? screenSource(sc, opts.screenSlot, (s) => people.patients.has(s)) : null;
        snap = slot ? opts.vitals!(slot) : null;
      } catch {
        snap = null;
      }
      sc.showing = snap ? slot : null;
      sc.shown = snap;
      monitorRenderer.draw(sc.ctx, sc.canvas.width, sc.canvas.height, snap, now, locale);
      sc.texture.needsUpdate = true;
    }
  }

  private readonly frame = (now: number): void => {
    const world = this.world;
    const { stage, ctx, player, levels, locale, callbacks, walkBounds, walkers, overlay, people, clouds } = world;
    const { camera, renderer, scene } = stage;
    const { tmpV, tmpCam } = this;
    if (world.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    if (typeof document !== "undefined" && document.hidden) {
      this.lastFrame = now;
      return;
    }
    if (!world.playing() && !world.walk.current && !world.rides.current && !walkers.active && now - this.lastFrame < PAUSED_FRAME_MS) return;
    const realDt = Math.max(0, (now - this.lastFrame) / 1000);
    const dt = Math.min(PHYSICS.maxDt, realDt);
    this.lastFrame = now;
    const s = world.settings();
    stage.warmLighting(realDt);
    if (now - this.qualityCheck > 1000) {
      this.qualityCheck = now;
      stage.applyQuality(world.settings(), () => world.lights.assign(player.x, player.z, true, player.y));
    }
    // autopilot (walk_to) runs even while paused / before start(): a panel may be open
    // while the agent walks the learner somewhere; user input stays blocked (playing()).
    // An agent's walk keeps (nearly) real time on slow frames: physics sub-steps of ≤ maxDt
    // (a human's step stays clamped — a hitch must not throw the player forward).
    const walkTime = world.walk.current && !world.frozen ? Math.min(realDt, AGENT_FRAME_MAX) : dt;
    const subSteps = Math.max(1, Math.ceil(walkTime / PHYSICS.maxDt - 1e-9));
    const stepDt = walkTime / subSteps;
    const walking = world.walk.current ? world.walk.input(world.frozen ? 0 : stepDt) : null;
    world.rides.update(Math.min(realDt, 1)); // an animation, not physics: real time (slow frames do not stretch the ride)
    if (world.playing() || walking) {
      const keys = world.keys;
      const px = player.x, pz = player.z;
      const pushing = world.carts.avatarPushing();
      const escort = people.travellingWithAvatar();
      const sprint = !pushing && !escort && (walking ? walking.sprint : !!keys.ShiftLeft || !!keys.ShiftRight);
      const speedLimit = pushing ? 1.4 : escort ? 1.48 : walking ? undefined : sprint ? 3.65 : 1.55;
      const wasGrounded = player.grounded, vy = player.vy;
      const input = walking
        ? { forward: walking.forward, side: 0, yaw: world.yaw, sprint, speedLimit, jump: false }
        : { forward: (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), side: (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0), yaw: world.yaw, sprint, speedLimit, jump: !pushing && !escort && !!keys.Space };
      if (!world.frozen && !world.rides.current) {
        if (walking) this.locomotion.reset();
        const move = walking ? input : this.locomotion.advance(input, dt, player.grounded);
        stepPlayer(player, move, walking ? stepDt : dt, this.nearbyColliders(), walkBounds, "human");
        if (!walking) this.locomotion.contact(move, dt, player.x - px, player.z - pz);
        for (let i = 1; i < subSteps && walking && world.walk.current && !world.rides.current; i++) {
          const more = world.walk.input(stepDt);
          if (!more) break;
          stepPlayer(player, { forward: more.forward, side: 0, yaw: world.yaw, sprint: more.sprint, speedLimit, jump: false }, stepDt, this.nearbyColliders(), walkBounds, "human");
        }
      }
      if (!walking) {
        if (world.keys.ArrowLeft) world.yaw += dt * PHYSICS.turnSpeed;
        if (world.keys.ArrowRight) world.yaw -= dt * PHYSICS.turnSpeed;
        if (world.keys.ArrowUp) world.pitch = clampPitch(world.pitch + dt);
        if (world.keys.ArrowDown) world.pitch = clampPitch(world.pitch - dt);
      }
      const moved = Math.hypot(player.x - px, player.z - pz);
      const steps = this.footfalls;
      const travel = player.grounded && wasGrounded && !world.rides.current ? moved : 0;
      const impact = player.grounded && !wasGrounded ? Math.max(0, -vy) : 0;
      const bob = s.bob !== false;
      if (steps.update(travel, dt, sprint, impact)) callbacks.onSound("step");
      camera.position.set(player.x, player.y + PHYSICS.eye + (bob ? steps.eye : 0), player.z);
      camera.rotation.set(world.pitch, world.yaw, 0);
      camera.fov = MathUtils.lerp(camera.fov, targetFov(sprint, moved > 0.001), 1 - Math.exp(-5 * dt));
      camera.updateProjectionMatrix();
      world.swing = Math.max(0, world.swing - dt * 4);
      overlay.hand.rotation.x = -0.12 - world.swing * 0.7;
      overlay.hand.position.set(0.4 + (bob ? steps.sway : 0), -0.39 + (bob ? steps.hand : 0), -0.58);
      this.aimTimer += dt;
      if (this.aimTimer > 0.09) {
        this.aimTimer = 0;
        world.interaction.update();
        if (now - this.lastMove > 95) this.reportMove(now, moved > 0.001);
      }
    } else {
      if (player.grounded) this.locomotion.reset();
      camera.position.set(player.x, player.y + PHYSICS.eye, player.z);
      camera.rotation.set(world.pitch, world.yaw, 0);
      // nobody plays (a window is open): a body put somewhere else all the same — a reposition, the end of a walk
      // settling on its spot — is reported, so the place beside the map and the badge never keep the old room
      if (movedSince(this.reported, player) && now - this.lastMove > 95) this.reportMove(now, false);
    }
    // staff walking world-model routes (delegated tasks): an animation, real time
    const staffMoving = walkers.update(Math.min(realDt, 0.25));
    if (staffMoving) world.culling.cullWalkers();
    const cartMoving = world.carts.drag();
    overlay.hand.visible = !world.carts.avatarPushing();
    const escortMoving = people.drag(Math.min(realDt, 0.25));
    // Cache stationary shadows, including when the learner stops mid-escort.
    const moving = staffMoving || cartMoving || escortMoving;
    if (stage.quality !== "low" && (moving ? now - this.shadowTime >= 100 : this.movingShadow)) {
      stage.markShadows();
      this.shadowTime = now;
    }
    this.movingShadow = moving;
    if (animateDoors(ctx.doors, Math.max(dt, walkTime))) stage.markShadows();
    stage.followSun(player.x, player.z);
    world.lights.assign(player.x, player.z, false, player.y);
    world.culling.cull();
    // NPCs: head tracking (V4: within 5 units, ±.55 rad, lerp dt·3), speaking, distress
    camera.getWorldPosition(tmpCam);
    for (const n of ctx.npcs.values()) {
      const rig = n.rig;
      const dist = Math.hypot(player.x - n.x, player.z - n.z);
      // body language: someone standing who speaks to the learner nearby turns to face them (never mid-walk, never
      // a patient lying or sitting on a bed, nor one travelling or walking with someone)
      if (n.speaking && dist < FACE_RANGE && dist > 0.3 && rig.posture === "standing" && facesSpeaker(world, n)) {
        const want = rigRotationOf(yawTowards(n.x, n.z, player.x, player.z));
        const turn = normAngle(want - rig.root.rotation.y);
        rig.root.rotation.y += turn * Math.min(1, dt * 4);
        n.rot = rig.root.rotation.y;
      }
      let gaze = 0;
      if (dist < 5 && Math.abs(rig.root.position.y - player.y) < 2) {
        tmpV.copy(tmpCam);
        rig.body.worldToLocal(tmpV);
        const local = tmpV.sub(rig.head.position);
        const ang = Math.atan2(local.x, local.z);
        const lim = rig.posture === "lying" ? 0.8 : 0.55;
        // Avoid snapping left/right at ±pi as someone passes behind the head.
        const attention = MathUtils.smoothstep(local.z / Math.max(0.001, Math.hypot(local.x, local.z)), -0.8, -0.1);
        gaze = attention * MathUtils.clamp(ang, -lim, lim) * (1 - MathUtils.smoothstep(dist, 4, 5));
      }
      const bob = s.bob !== false;
      rig.head.rotation.y = MathUtils.damp(rig.head.rotation.y, gaze, 5, dt);
      let hy = rig.headBaseY + (bob && rig.posture === "standing" ? Math.sin(now * 0.0018 + rig.phase * 6) * 0.003 : 0);
      if (n.speaking) {
        // syllables: the jaw opens and closes about five times a second, some wider than others
        setMouth(rig, Math.abs(Math.sin(now * 0.0155)) * (0.62 + 0.38 * Math.sin(now * 0.0043 + rig.phase * 6)));
        rig.head.rotation.x = Math.sin(now * 0.0055) * 0.035;
        hy += Math.abs(Math.sin(now * 0.0055)) * 0.004;
      } else {
        setMouth(rig, 0);
        rig.head.rotation.x *= Math.exp(-6 * dt);
      }
      rig.head.position.y = hy;
      setBreath(rig, n.distressed ? 0.035 * Math.sin(now * 0.016) : 0.014 * Math.sin(now * 0.0022 + rig.phase * 6));
      // a blink every few seconds, each person in their own time
      const since = (now * 0.001 + rig.phase * 7) % (3.1 + rig.phase * 2.6);
      setBlink(rig, since < BLINK ? Math.sin((since / BLINK) * Math.PI) : 0);
    }
    // the manikins that breathe (a ventilator's rhythm; one lung down: all but still on the side that is up)
    animateLive(ctx.live.values(), now);
    for (const tag of people.tagSigns) {
      tag.getWorldPosition(tmpV);
      const parentYaw = tag.parent ? tag.parent.rotation.y : 0;
      tag.rotation.y = Math.atan2(tmpCam.x - tmpV.x, tmpCam.z - tmpV.z) - parentYaw;
    }
    // particles
    world.blocks.updateParticles(dt);
    clouds.position.x = Math.sin(now * 12e-6) * 3;
    overlay.animateBeacon(now, tmpCam);
    for (const a of ctx.animated) {
      const t = now / 1000 + a.phase;
      if (a.anim === "blink") a.material.emissiveIntensity = Math.floor(t * 1.6) % 2 ? 1.1 : 0.05;
      else if (a.anim === "pulse") a.material.emissiveIntensity = 0.35 + 0.35 * (1 + Math.sin(t * 4));
      else if (a.anim === "spin") a.mesh.rotation.y = a.base.ry + t * 2.4;
    }
    this.updateScreens(now);
    this.contacts.update();
    renderer.render(scene, camera);
  };
}
