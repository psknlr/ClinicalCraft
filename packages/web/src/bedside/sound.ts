/**
 * What is heard through the stethoscope, synthesised (no audio files): heart sounds and murmurs, breath sounds with
 * what is added to them, bowel sounds. Which one is heard comes from the case's finding; this only makes it.
 */
import type { BodySound } from "@clinicalcraft/core";

export interface BodySounds {
  /** Listen (null: the stethoscope is lifted). `heart`, `breaths`: a minute. */
  listen(kind: BodySound | null, rate: { heart: number; breaths: number }): void;
  /** A short sound of the bedside. */
  cue(kind: "tap" | "dull" | "click" | "chime" | "cuff"): void;
  stop(): void;
}

export function bodySounds(enabled: () => boolean): BodySounds {
  let ctx: AudioContext | null = null, noise: AudioBuffer | null = null;
  let timer: ReturnType<typeof setInterval> | null = null, bus: GainNode | null = null;
  const open = (): AudioContext | null => {
    if (!enabled()) return null;
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx ??= new AC();
      void ctx.resume();
      if (!noise) {
        noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      return ctx;
    } catch {
      return null;
    }
  };
  /** Filtered noise swelling and fading between two times. */
  const wash = (out: AudioNode, at: number, length: number, freq: number, q: number, peak: number, shape: "even" | "swell" | "fade" = "swell", type: BiquadFilterType = "bandpass"): void => {
    const c = ctx!, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = noise;
    src.loop = true;
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const top = shape === "fade" ? at + 0.02 : shape === "even" ? at + length * 0.15 : at + length * 0.5;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(peak, top);
    if (shape === "even") g.gain.setValueAtTime(peak, at + length * 0.85);
    g.gain.linearRampToValueAtTime(0.0001, at + length);
    src.connect(f).connect(g).connect(out);
    src.start(at, Math.random());
    src.stop(at + length + 0.03);
  };
  const tone = (out: AudioNode, at: number, length: number, from: number, to: number, peak: number, type: OscillatorType = "sine"): void => {
    const c = ctx!, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + length);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + Math.min(0.02, length * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + length + 0.02);
  };
  const beat = (out: AudioNode, at: number, gap: number, kind: BodySound): void => {
    const soft = kind === "heart-muffled" ? 0.28 : 1, sys = Math.min(0.32, gap * 0.38);
    tone(out, at, 0.12, 68, 38, 0.9 * soft);
    tone(out, at + sys, 0.09, 92, 52, 0.7 * soft);
    if (kind === "gallop") tone(out, at + sys + 0.15, 0.1, 48, 30, 0.6);
    if (kind === "murmur-systolic") wash(out, at + 0.06, sys - 0.05, 210, 1.1, 0.34);
    if (kind === "murmur-diastolic") wash(out, at + sys + 0.06, Math.max(0.12, gap - sys - 0.14), 150, 1.0, 0.26, "fade");
    if (kind === "murmur-continuous") wash(out, at, gap, 240, 0.9, 0.24, "even");
    if (kind === "rub") for (const [d, l] of [[0.03, 0.1], [sys + 0.05, 0.09], [gap * 0.8, 0.08]] as const) wash(out, at + d, l, 520, 1.6, 0.4);
    if (kind === "bruit") wash(out, at + 0.04, sys, 320, 1.4, 0.3);
  };
  const breath = (out: AudioNode, at: number, gap: number, kind: BodySound): void => {
    const inn = gap * 0.38, ex = gap * 0.42, quiet = kind === "breath-quiet" ? 0.3 : 1;
    if (kind === "breath-none") return;
    const tube = kind === "breath-bronchial";
    wash(out, at, inn, tube ? 760 : 320, tube ? 1.1 : 0.7, (tube ? 0.30 : 0.24) * quiet);
    wash(out, at + inn + 0.04, tube ? ex * 1.1 : ex * 0.7, tube ? 680 : 240, tube ? 1.1 : 0.7, (tube ? 0.32 : 0.11) * quiet, tube ? "even" : "fade");
    if (kind === "crackles") for (let i = 0; i < 22; i++) wash(out, at + inn * (0.45 + 0.6 * Math.random()), 0.012, 700 + 900 * Math.random(), 3, 0.9, "fade");
    if (kind === "wheeze") for (const f of [410, 530, 655]) tone(out, at + inn + 0.06 + 0.1 * Math.random(), ex * 0.95, f * (1 + 0.04 * Math.random()), f * 0.86, 0.09, "triangle");
    if (kind === "stridor") tone(out, at + 0.05, inn * 0.95, 560, 640, 0.18, "sawtooth");
    if (kind === "rub") for (const s of [at + inn * 0.4, at + inn + ex * 0.35]) for (let i = 0; i < 7; i++) wash(out, s + i * 0.045, 0.03, 380, 2, 0.5, "fade");
  };
  const bowel = (out: AudioNode, at: number, kind: BodySound): void => {
    if (kind === "bowel-none") return;
    const n = kind === "bowel-quiet" ? 1 : kind === "bowel-tinkling" ? 6 : 4;
    for (let i = 0; i < n; i++) {
      const t = at + Math.random() * 2.2;
      if (kind === "bowel-tinkling") tone(out, t, 0.06 + 0.05 * Math.random(), 900 + 900 * Math.random(), 1500 + 700 * Math.random(), 0.14);
      else tone(out, t, 0.12 + 0.2 * Math.random(), 170 + 160 * Math.random(), 90 + 120 * Math.random(), 0.42 * (kind === "bowel-quiet" ? 0.5 : 1), "triangle");
    }
  };
  let heard: string | null = null;
  const lift = (): void => {
    heard = null;
    if (timer) clearInterval(timer);
    timer = null;
    if (bus && ctx) {
      const b = bus;
      b.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.04);
      setTimeout(() => b.disconnect(), 300);
    }
    bus = null;
  };
  return {
    listen(kind, rate) {
      if (kind === heard) return;
      lift();
      if (!kind) return;
      const c = open();
      if (!c) return;
      heard = kind;
      // the tubing passes the low notes
      const g = c.createGain(), f = c.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = /wheeze|stridor|tinkling/.test(kind) ? 2200 : 1100;
      g.gain.setValueAtTime(0.0001, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.75, c.currentTime + 0.12);
      g.connect(f).connect(c.destination);
      bus = g;
      let next = c.currentTime + 0.12;
      const heartLike = /^(heart|murmur|gallop|bruit)/.test(kind), gut = /^bowel/.test(kind);
      const plan = (): void => {
        while (bus === g && next < c.currentTime + 1.2) {
          if (gut) {
            bowel(g, next, kind);
            next += 2.4;
          } else if (heartLike) {
            const gap = (60 / Math.max(30, rate.heart)) * (kind === "heart-irregular" ? 0.65 + 0.8 * Math.random() : 1);
            beat(g, next, gap, kind);
            next += gap;
          } else {
            const gap = 60 / Math.max(6, Math.min(44, rate.breaths));
            breath(g, next, gap, kind);
            next += gap;
          }
        }
      };
      plan();
      timer = setInterval(plan, 300);
    },
    cue(kind) {
      const c = open();
      if (!c) return;
      const t = c.currentTime + 0.01, g = c.createGain();
      g.gain.value = 0.5;
      g.connect(c.destination);
      if (kind === "tap") tone(g, t, 0.09, 150, 85, 0.6);
      else if (kind === "dull") tone(g, t, 0.06, 95, 60, 0.6);
      else if (kind === "click") wash(g, t, 0.02, 2400, 2, 0.5, "fade");
      else if (kind === "cuff") wash(g, t, 1.4, 900, 0.8, 0.14);
      else for (const [d, q] of [[0, 660], [0.09, 880]] as const) tone(g, t + d, 0.22, q, q, 0.10);
    },
    stop() {
      lift();
      void ctx?.close();
      ctx = null;
    },
  };
}
