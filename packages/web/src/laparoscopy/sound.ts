/**
 * The sounds of the operation, synthesised (no audio files): the insufflator's faint hiss, the energy tone,
 * suction, a clip closing, scissors, a grasper's ratchet. Silent until `enabled()` says so.
 */
import type { LaparoscopeOptions } from "../contracts.js";

type Cue = Parameters<NonNullable<LaparoscopeOptions["onSound"]>>[0];

export interface OperativeSound {
  play(cue: Cue): void;
  stop(): void;
}

export function operativeSound(enabled: () => boolean): OperativeSound {
  let ctx: AudioContext | null = null;
  let noise: AudioBuffer | null = null;
  const loops = new Map<string, { gain: GainNode; stop: () => void }>();
  const start = (): AudioContext | null => {
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx ??= new AC();
      void ctx.resume();
      if (!noise) {
        noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      return ctx;
    } catch {
      return null;
    }
  };
  const burst = (at: number, length: number, freq: number, peak: number, q = 2): void => {
    const c = ctx!;
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = noise;
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q;
    g.gain.setValueAtTime(peak, at);
    g.gain.exponentialRampToValueAtTime(0.0008, at + length);
    src.connect(f).connect(g).connect(c.destination);
    src.start(at, Math.random() * 0.5);
    src.stop(at + length + 0.02);
  };
  const loop = (name: string, build: (c: AudioContext, out: GainNode) => () => void, level: number): void => {
    if (loops.has(name)) return;
    const c = ctx!;
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, c.currentTime);
    gain.gain.exponentialRampToValueAtTime(level, c.currentTime + 0.06);
    gain.connect(c.destination);
    loops.set(name, { gain, stop: build(c, gain) });
  };
  const end = (name: string): void => {
    const l = loops.get(name);
    if (!l || !ctx) return;
    loops.delete(name);
    l.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05);
    setTimeout(l.stop, 300);
  };
  const hiss = (c: AudioContext, out: GainNode, freq: number, q: number): (() => void) => {
    const s = c.createBufferSource(), f = c.createBiquadFilter();
    s.buffer = noise;
    s.loop = true;
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q;
    s.connect(f).connect(out);
    s.start();
    return () => s.stop();
  };
  return {
    play(cue) {
      if (cue.endsWith("-off")) return end(cue.slice(0, -4));
      if (!enabled() || !start()) return;
      const t = ctx!.currentTime;
      if (cue === "clip") {
        burst(t, 0.03, 3200, 0.22, 6);
        burst(t + 0.09, 0.05, 1900, 0.28, 8);
      } else if (cue === "cut") {
        burst(t, 0.07, 5200, 0.12, 3);
        burst(t + 0.06, 0.03, 2600, 0.2, 8);
      } else if (cue === "grasp") for (let i = 0; i < 3; i++) burst(t + i * 0.035, 0.018, 2400 + i * 200, 0.09, 9);
      else if (cue === "suction-on") loop("suction", (c, out) => hiss(c, out, 900, 0.7), 0.09);
      else if (cue === "cautery-on")
        loop(
          "cautery",
          (c, out) => {
            const o = c.createOscillator(), g = c.createGain();
            o.type = "sine";
            o.frequency.value = 480;
            g.gain.value = 0.4;
            o.connect(g).connect(out);
            o.start();
            const s = hiss(c, out, 4200, 0.8);
            return () => {
              o.stop();
              s();
            };
          },
          0.06,
        );
    },
    stop() {
      for (const name of [...loops.keys()]) end(name);
      const c = ctx;
      ctx = null;
      if (c) setTimeout(() => void c.close().catch(() => {}), 400);
    },
  };
}
