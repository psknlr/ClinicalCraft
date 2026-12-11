import { DynamicDrawUsage, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial } from "three";
import type { VoxelWorld } from "./voxel-world.js";

/**
 * Short-range ambient contact under furniture and feet. One instanced draw
 * for the visible floor. Static sun shadows do not cover ceiling-lit corners.
 * The discs never enter picking, collision or the directional shadow pass.
 */
export class ContactShadows {
  private readonly mesh: InstancedMesh;
  private readonly matrix = new Matrix4();

  constructor(private readonly world: VoxelWorld) {
    const material = new ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false,
      vertexShader: `
        varying vec2 local;
        varying float density;
        void main() {
          local = uv * 2.0 - 1.0;
          density = instanceMatrix[1].y;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec2 local;
        varying float density;
        void main() {
          vec2 q = local * local;
          float edge = max(0.0, 1.0 - dot(q, q));
          gl_FragColor = vec4(0.022, 0.036, 0.046, density * edge * edge);
          #include <colorspace_fragment>
        }`,
    });
    const ground = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.mesh = new InstancedMesh(ground, material, world.ctx.placements.size * 5 + (world.ctx.npcs.size + world.facility.patientSlots.length * 2) * 3);
    this.mesh.name = "floor-contact";
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.renderOrder = -1;
    world.stage.root.add(this.mesh);
  }

  private stamp(x: number, y: number, z: number, rot: number, w: number, d: number, density: number): void {
    const c = Math.cos(rot), s = Math.sin(rot);
    // The unused Y scale carries opacity. The room finish is 2 cm above
    // its floor. The small offset keeps the decal above both floor meshes.
    this.matrix.set(w * c, 0, d * s, x, 0, density, 0, y + 0.022, -w * s, 0, d * c, z, 0, 0, 0, 1);
    this.mesh.setMatrixAt(this.mesh.count++, this.matrix);
  }

  /** Follow rolling equipment and individual soles; a lifted shoe leaves a weaker, wider shadow. */
  update(): void {
    const { ctx, stage, levels, player } = this.world;
    const level = this.world.currentLevel();
    const y = levels.elevation(level);
    this.mesh.count = 0;
    if (stage.quality === "low") return;
    const fade = (x: number, z: number) => Math.min(1, (12 - Math.hypot(player.x - x, player.z - z)) / 3);
    for (const p of ctx.placements.values()) {
      if (p.level !== level || p.y > 0.025 || !p.solid) continue;
      const alpha = fade(p.x, p.z);
      if (alpha <= 0) continue;
      const cart = ctx.portables.get(p.id);
      if (cart && (cart.hidden || !cart.group.visible)) continue;
      const { w, d } = p.type.footprint;
      if (Math.min(w, d) < 0.2) continue;
      const a = p.rot * Math.PI / 180;
      this.stamp(p.x, y, p.z, a, w + 0.62, d + 0.62, 0.34 * alpha);
      if (p.type.id === "hospital-bed" && stage.quality === "high") {
        for (const dx of [-0.38, 0.38]) for (const dz of [-0.9, 0.9]) {
          this.stamp(p.x + Math.cos(a) * dx + Math.sin(a) * dz, y, p.z - Math.sin(a) * dx + Math.cos(a) * dz, a, 0.22, 0.32, 0.41 * alpha);
        }
      }
    }
    for (const n of ctx.npcs.values()) {
      const { rig, x, z } = n;
      if (n.level !== level || !rig.root.visible || !rig.walk || Math.abs(rig.root.position.y - y) > 0.025) continue;
      const alpha = fade(x, z);
      if (alpha <= 0) continue;
      const a = rig.root.rotation.y, scale = rig.scale;
      this.stamp(x, y, z, a, 0.83 * scale, 0.73 * scale, 0.19 * alpha);
      for (const i of [0, 1] as const) {
        const foot = rig.walk.stride.legs[i], ankle = rig.skeleton.legs[i].end;
        const dx = ankle[0] * (i ? -scale : scale), dz = (ankle[2] + foot.forward + 0.059) * scale;
        const lift = Math.min(1, foot.clearance / 0.09);
        this.stamp(x + dx * Math.cos(a) + dz * Math.sin(a), y, z - dx * Math.sin(a) + dz * Math.cos(a),
          a + (i ? -0.14 : 0.14), (0.24 + lift * 0.13) * scale, 0.48 * scale, (0.47 - lift * 0.35) * alpha);
      }
    }
    if (this.mesh.count) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
