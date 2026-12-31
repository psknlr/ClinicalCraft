/**
 * The operator's hand in the picture: what a pointer does with the instrument in the active port. Grasp a
 * part and draw it (the pull is the retraction, its length the force); stroke tissue with a dissector and
 * it comes away; hold a duct or vessel to free it, clip it or cut it; hold suction in a pool. Pure state —
 * no DOM, no three.js scene: the view feeds it hits and time, and takes back what to show and what to ask
 * the session for. It never decides whether a step is allowed or wise: the engine does.
 */
import { Vector3 } from "three";
import type { LapGesture, LapHandState, LapPick } from "../contracts.js";
import type { Hit } from "./pick.js";

/** Pull lengths (m) at which the force changes, and the longest the tissue follows. */
export const FORCE_AT = { firm: 0.007, excessive: 0.03 } as const;
export const LONGEST = 0.036;
/** A duct or vessel taken hold of stays under the instrument for this many pixels: it breathes and beats. */
const STICKY_PX = 20;
/** A step of dissection: seconds of stroking that make one. */
const STROKE_S = 0.85;
/** Holding times (s) for what is done to a duct or vessel, and for suction. */
export const HOLD_S: Record<string, number> = { isolate: 0.9, clip: 0.35, divide: 0.4, coagulate: 0.8, suction: 0.8, irrigate: 0.8, organ: 0.6, image: 0.8 };

/**
 * What takes hold of tissue and what cuts with a stroke, in both kinds of operation: a laparoscopic grasper and
 * an open forceps hold, a retractor holds tissue aside; the hook, the Maryland and the scissors dissect, and so
 * do the scalpel and the diathermy pencil in an open wound.
 */
const GRASPS = new Set(["grasper", "forceps", "retractor"]);
const DISSECTS = new Set(["maryland", "hook", "scissors", "scalpel", "diathermy"]);

/** Does this instrument take hold of tissue (so that a drag pulls it)? */
export const grasps = (instrument: string | null | undefined): boolean => GRASPS.has(instrument ?? "");

export function pullForce(length: number): "gentle" | "firm" | "excessive" {
  return length < FORCE_AT.firm ? "gentle" : length < FORCE_AT.excessive ? "firm" : "excessive";
}

/** How far the tissue follows a drag of `d` (m): it gives less and less. */
export function give(d: number): number {
  return 0.021 * (1 - Math.exp(-d / 0.017));
}

export interface HandFrame {
  /** Jaws 0 closed … 1 open. */
  open: number;
  energised: boolean;
  /** Tissue being stroked now (at rest), or null. */
  stroking: Vector3 | null;
  /** The part held and how far it is drawn, while pulling. */
  pull: { organ: string; at: Vector3; pull: Vector3 } | null;
  suction: boolean;
}

export class Hand {
  private down: { hit: Hit | null; x: number; y: number; at: Vector3 } | null = null;
  private held = 0;
  private moved = 0;
  private fired = false;
  private drag = new Vector3();
  private hit: Hit | null = null;
  private x = 0;
  private y = 0;

  constructor(
    private readonly host: {
      instrument(): string | null;
      port(): string | null;
      energy(): boolean;
      regionAt(p: Vector3): string | null;
      act(g: LapGesture): boolean;
    },
  ) {}

  get working(): boolean {
    return !!this.down;
  }

  press(hit: Hit | null, at: Vector3, x: number, y: number): void {
    this.down = { hit, x, y, at: at.clone() };
    this.held = 0;
    this.moved = 0;
    this.fired = false;
    this.drag.set(0, 0, 0);
  }

  /** The pointer moved: what is under it now and where the hand is (patient frame, in the plane it works in). */
  move(hit: Hit | null, at: Vector3, x: number, y: number): void {
    this.moved += Math.hypot(x - this.x, y - this.y);
    this.x = x;
    this.y = y;
    this.hit = hit;
    if (this.down) this.drag.copy(at).sub(this.down.at);
  }

  release(): void {
    const d = this.down;
    this.down = null;
    const port = this.host.port();
    if (!d || !port || !GRASPS.has(this.host.instrument() ?? "")) return;
    const organ = d.hit?.target.kind === "organ" ? d.hit.target.id : null;
    const length = this.drag.length();
    if (organ && length > 0.002) {
      const v = this.drag.clone().normalize();
      this.host.act({ kind: "pull", port, organ, direction: [v.x, v.y, v.z], force: pullForce(length) });
    }
  }

  cancel(): void {
    this.down = null;
  }

  /** One frame: how the instrument looks and what it asks for. */
  tick(dt: number): HandFrame {
    const inst = this.host.instrument() ?? "";
    const port = this.host.port();
    const out: HandFrame = { open: this.hit ? 0.75 : 0.45, energised: false, stroking: null, pull: null, suction: false };
    const d = this.down;
    if (!d || !port) return out;
    out.open = 0;
    this.held += dt;
    const t = this.under()?.target ?? null;
    if (GRASPS.has(inst)) {
      if (d.hit?.target.kind === "organ") {
        const length = this.drag.length();
        out.pull = { organ: d.hit.target.id, at: d.hit.rest, pull: length > 1e-5 ? this.drag.clone().multiplyScalar(give(length) / length) : new Vector3() };
      }
      return out;
    }
    const energy = this.host.energy();
    if (inst === "suction") {
      out.suction = true;
      this.fire(HOLD_S.suction, () => this.host.act({ kind: "suction", port }), true);
      return out;
    }
    if (t?.kind === "tube") {
      const handle = t.handle;
      const what = inst === "clip-applier" ? "clip" : inst === "scissors" ? "divide" : energy ? "coagulate" : "isolate";
      out.energised = energy && DISSECTS.has(inst);
      out.open = what === "isolate" ? 0.35 + 0.35 * Math.sin(this.held * 14) : Math.max(0, 1 - this.held / HOLD_S[what]);
      this.fire(HOLD_S[what], () => this.host.act({ kind: "tube", port, handle, energy }), false);
      return out;
    }
    if (DISSECTS.has(inst) && this.hit) {
      const region = this.host.regionAt(this.hit.rest);
      out.energised = energy;
      if (region) {
        // strokes do the work; a hand held still does a third of it
        out.stroking = this.hit.rest;
        out.open = energy ? 0.1 : 0.4 + 0.4 * Math.sin(this.held * 11);
        this.held -= dt * (this.moved > 0.6 ? 0 : 0.66);
        this.moved = 0;
        if (this.held >= STROKE_S) {
          this.held = 0;
          if (!this.host.act({ kind: "stroke", port, region, energy })) this.down = null;
        }
        return out;
      }
      this.held = 0;
      return out;
    }
    if (t?.kind === "organ") {
      const organ = t.id;
      this.fire(HOLD_S.organ, () => this.host.act({ kind: "organ", port, organ }), false);
    }
    return out;
  }

  /** What the instrument is on: the tube it was put to, until the hand moves away. */
  private under(): Hit | null {
    const d = this.down;
    return d?.hit?.target.kind === "tube" && Math.hypot(this.x - d.x, this.y - d.y) < STICKY_PX ? d.hit : this.hit;
  }

  private fire(after: number, act: () => void, again: boolean): void {
    if (this.fired || this.held < after) return;
    if (again) this.held = -0.6;
    else this.fired = true;
    act();
  }

  /** What the display beside the hand shows. */
  state(): LapHandState | null {
    const port = this.host.port();
    if (!port) return null;
    const inst = this.host.instrument() ?? "";
    const hit = this.under();
    const t = hit?.target;
    let over: LapHandState["over"] = null;
    if (t?.kind === "tube") over = { kind: "tube", handle: t.handle } satisfies LapPick;
    else if (hit && !GRASPS.has(inst) && this.host.regionAt(hit.rest)) over = { kind: "region", id: this.host.regionAt(hit.rest)! };
    else if (t?.kind === "organ") over = { kind: "organ", id: t.id };
    const length = this.drag.length();
    const pulling = this.down?.hit?.target.kind === "organ" && GRASPS.has(inst);
    const whole = over?.kind === "region" ? STROKE_S : inst === "suction" ? HOLD_S.suction : over?.kind === "tube" ? (inst === "clip-applier" ? HOLD_S.clip : inst === "scissors" ? HOLD_S.divide : HOLD_S.isolate) : HOLD_S.organ;
    return {
      port,
      over,
      pull: pulling ? { force: pullForce(length), length: Math.min(1, length / LONGEST) } : null,
      progress: this.down && !pulling && !this.fired && (over || inst === "suction") ? Math.min(1, Math.max(0, this.held / whole)) : 0,
      x: this.x,
      y: this.y,
    };
  }
}
