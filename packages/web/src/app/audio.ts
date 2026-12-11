/**
 * Synthesized effects and monitor tones. Silent unless the learner enables sound.
 */
import type { SoundKind } from "../contracts.js";

let ctx: AudioContext | null = null;
let lastStep = -Infinity;
let sole: AudioBuffer | undefined;
let left = false;

/** A damped heel strike followed by the softer sole contact on vinyl. */
function footstep(ac: AudioContext, now: number): void {
  if (now - lastStep < 0.17) return;
  lastStep = now;
  if (!sole) {
    sole = ac.createBuffer(1, Math.ceil(ac.sampleRate * 0.19), ac.sampleRate);
    const data = sole.getChannelData(0);
    let seed = 43, noise = 0;
    const blend = 1 - Math.exp(-2 * Math.PI * 1150 / ac.sampleRate);
    for (let i = 0; i < data.length; i++) {
      const t = i / ac.sampleRate, toe = Math.max(0, t - 0.063);
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      noise += (seed / 2147483648 - 1 - noise) * blend;
      const thump = Math.sin(2 * Math.PI * (116 * t - 180 * t * t));
      const heel = (1 - Math.exp(-650 * t)) * Math.exp(-47 * t);
      const pad = (1 - Math.exp(-230 * toe)) * Math.exp(-41 * toe);
      data[i] = 0.034 * ((thump + 0.8 * noise) * heel + (0.36 * thump + noise) * pad);
    }
  }
  const source = ac.createBufferSource();
  source.buffer = sole;
  source.playbackRate.value = left ? 0.98 : 1.02;
  left = !left;
  source.connect(ac.destination);
  source.start(now);
}

const FREQ: Record<Exclude<SoundKind, "step">, number> = { tap: 400, mine: 130, place: 200, success: 680, door: 170, alarm: 880, beep: 1000 };

export function playSound(kind: SoundKind, enabled: boolean): void {
  if (!enabled) return;
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    void ctx.resume();
    const now = ctx.currentTime;
    if (kind === "step") return footstep(ctx, now);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = kind === "mine" || kind === "place" ? "triangle" : kind === "alarm" ? "square" : "sine";
    osc.frequency.value = FREQ[kind] ?? 400;
    const peak = kind === "alarm" ? 0.05 : 0.065;
    const length = kind === "alarm" ? 0.32 : 0.1;
    gain.gain.setValueAtTime(peak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + length);
    osc.start();
    osc.stop(now + length + 0.02);
  } catch {
    /* audio unavailable */
  }
}
