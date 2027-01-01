/**
 * The second player in a hospital (docs/HOSPITAL.md): their own eyes, feet and aim in the same building, drawn on
 * their half of the canvas, and a colleague in scrubs for the first player to see. The first player is the world's
 * avatar and stays what the rest of the world knows; the guest walks by the same physics, opens the same doors and
 * works the same things.
 */
import { PerspectiveCamera } from "three";
import type { WorldPoint } from "../contracts.js";
import { rigRotationOf } from "./embodiment.js";
import { Interaction } from "./interaction.js";
import { Highlight } from "./overlay.js";
import { buildPerson, disposeRig, setBreath, uniformOf, type PersonRig } from "./npc.js";
import { clampPitch, PHYSICS, stepPlayer, targetFov, type PlayerState } from "./physics.js";
import type { VoxelWorld } from "./voxel-world.js";

/** What a player's hands ask for now: −1…1 to walk and to look, as a stick gives it. */
export interface Steer {
  forward: number;
  side: number;
  lookX: number;
  lookY: number;
  sprint: boolean;
}

/** Layers: what only one of the two sees (their own body is not in their picture, nor the other's hand). */
export const LAYER = { first: 1, second: 2, hand: 3 } as const;
/** How fast a stick turns the view at full throw (rad/s). */
const TURN = 2.7;
const NOD = 1.7;

/** Turn a view by a stick: gently near the middle, quickly at full throw. */
export function stickLook(yaw: number, pitch: number, s: Steer, dt: number): { yaw: number; pitch: number } {
  const ease = (v: number): number => v * Math.abs(v);
  return { yaw: yaw - ease(s.lookX) * TURN * dt, pitch: clampPitch(pitch - ease(s.lookY) * NOD * dt) };
}

/** A body the other player sees: a colleague walking. */
export class Body {
  readonly rig: PersonRig;
  private phase = 0;

  constructor(private readonly world: VoxelWorld, seed: string, layer: number, look: Parameters<typeof buildPerson>[0]) {
    const uni = uniformOf("doctor");
    this.rig = buildPerson({ shirt: uni.shirt, pants: uni.pants, ...look }, { posture: "standing", wear: uni.wear, seed });
    this.rig.root.traverse((o) => o.layers.set(layer));
    world.stage.scene.add(this.rig.root);
  }

  place(p: PlayerState, yaw: number, pitch: number, moved: number, now: number): void {
    const { rig } = this;
    this.phase += moved * 5.7;
    rig.root.position.set(p.x, p.y, p.z);
    rig.root.rotation.y = rigRotationOf(yaw);
    rig.body.position.y = moved > 0.0005 ? Math.abs(Math.sin(this.phase)) * 0.03 : 0;
    rig.head.rotation.x = -pitch * 0.6;
    setBreath(rig, 0.012 * Math.sin(now * 0.0021));
  }

  dispose(): void {
    disposeRig(this.rig);
    this.rig.root.removeFromParent();
  }
}

export class Guest {
  readonly player: PlayerState;
  yaw: number;
  pitch = 0;
  readonly camera: PerspectiveCamera;
  readonly interaction: Interaction;
  readonly body: Body;
  /** The first player as the guest sees them. */
  private readonly host: Body;
  private readonly highlight: Highlight;
  private steer: Steer | null = null;
  private aimTimer = 0;
  private walkPhase = 0;
  private lastStep = 0;
  private hostAt = { x: 0, z: 0 };

  constructor(private readonly world: VoxelWorld) {
    const { player, stage } = world;
    // beside the first player, on the side that is free
    const right = { x: Math.cos(world.yaw), z: -Math.sin(world.yaw) };
    this.player = { x: player.x, y: player.y, z: player.z, vy: 0, grounded: true };
    for (const k of [0.8, -0.8, 0.5, -0.5]) {
      const at = { x: player.x + right.x * k, y: player.y, z: player.z + right.z * k };
      if (world.free(at)) {
        Object.assign(this.player, at);
        break;
      }
    }
    this.yaw = world.yaw;
    const camera = new PerspectiveCamera(PHYSICS.fov, 1, 0.05, stage.camera.far);
    camera.rotation.order = "YXZ";
    camera.layers.enable(LAYER.first);
    this.camera = camera;
    stage.scene.add(camera);
    stage.camera.layers.enable(LAYER.second);
    this.highlight = new Highlight(stage.scene);
    this.interaction = new Interaction(world, { camera, highlight: this.highlight, player: this.player, who: 1 });
    this.body = new Body(world, "player:2", LAYER.second, { skin: "#b98d6a", hair: "#1f1a17", hairStyle: "bob", presentation: "feminine" });
    this.host = new Body(world, "player:1", LAYER.first, { skin: "#e0bc9c", hair: "#3b3027", hairStyle: "short", presentation: "masculine" });
    this.hostAt = { x: player.x, z: player.z };
    this.look();
  }

  drive(s: Steer | null): void {
    this.steer = s;
  }

  at(): WorldPoint {
    return { x: this.player.x, z: this.player.z, level: this.world.levels.at(this.player.y) };
  }

  private look(): void {
    const { camera, player } = this;
    camera.position.set(player.x, player.y + PHYSICS.eye, player.z);
    camera.rotation.set(this.pitch, this.yaw, 0);
  }

  /** One frame: the guest walks and looks, and both bodies are where their players are. */
  update(dt: number, now: number): void {
    const { world, player, camera } = this;
    const s = this.steer;
    const px = player.x, pz = player.z;
    let sprint = false;
    if (s && world.playing() && !world.rides.current) {
      ({ yaw: this.yaw, pitch: this.pitch } = stickLook(this.yaw, this.pitch, s, dt));
      const push = Math.min(1, Math.hypot(s.forward, s.side));
      sprint = s.sprint && push > 0.5;
      stepPlayer(player, { forward: s.forward, side: s.side, yaw: this.yaw, sprint, jump: false, pace: push * world.gait(sprint) }, dt, world.ctx.colliders.query(player.x, player.z, 1.6), world.walkBounds);
    }
    const moved = Math.hypot(player.x - px, player.z - pz);
    this.walkPhase += moved * 2.7;
    if (moved > 0.001 && now - this.lastStep > PHYSICS.stepMs) {
      this.lastStep = now;
      world.callbacks.onSound("step");
    }
    this.look();
    if (world.settings().bob !== false) camera.position.y += Math.sin(this.walkPhase * 2) * 0.018;
    camera.fov += (world.fov(targetFov(sprint, moved > 0.001)) - camera.fov) * Math.min(1, dt * 5);
    camera.updateProjectionMatrix();
    this.body.place(player, this.yaw, this.pitch, moved, now);
    const h = world.player;
    this.host.place(h, world.yaw, world.pitch, Math.hypot(h.x - this.hostAt.x, h.z - this.hostAt.z), now);
    this.hostAt = { x: h.x, z: h.z };
    this.aimTimer += dt;
    if (this.aimTimer > 0.09 && world.playing()) {
      this.aimTimer = 0;
      this.interaction.update();
    }
  }

  dispose(): void {
    this.body.dispose();
    this.host.dispose();
    this.highlight.dispose();
    this.camera.removeFromParent();
    this.world.stage.camera.layers.disable(LAYER.second);
  }
}
