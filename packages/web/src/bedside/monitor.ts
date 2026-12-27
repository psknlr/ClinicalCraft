/** The bedside monitor's screen: the trace and the numbers the session has, and nothing it has not. */
import { vitalsAt, type CaseDefinition, type SessionState } from "@clinicalcraft/core";

export interface Screen {
  canvas: HTMLCanvasElement;
  draw(time: number): void;
}

/** One beat of an ordinary trace, 0–1 of the way through it. */
const beat = (t: number): number => {
  const g = (c: number, w: number, a: number): number => a * Math.exp(-(((t - c) / w) ** 2));
  return g(0.18, 0.030, 0.13) - g(0.285, 0.010, 0.12) + g(0.31, 0.012, 1) - g(0.338, 0.012, 0.26) + g(0.56, 0.055, 0.26);
};
const pulse = (t: number): number => Math.max(0, Math.sin(Math.min(1, t * 1.7) * Math.PI)) * (1 - 0.35 * t) + 0.16 * Math.exp(-(((t - 0.62) / 0.09) ** 2));

/** Null: this case gives no monitor readings, so there is nothing to show. */
export function monitorScreen(c: CaseDefinition, state: () => SessionState): Screen | null {
  if (!c.physiology) return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 320;
  const g = canvas.getContext("2d");
  if (!g) return null;
  return {
    canvas,
    draw(time) {
      const v = vitalsAt(c, state()), x = v.vitals;
      g.fillStyle = "#04090c";
      g.fillRect(0, 0, 512, 320);
      const off = v.monitorAttached === false;
      const no = new Set<string>(v.unmeasurable ?? []);
      const hr = x.hr ?? 0;
      const row = (y: number, colour: string, amp: number, f: ((t: number) => number) | null, rate: number): void => {
        g.strokeStyle = colour;
        g.lineWidth = 2.4;
        g.beginPath();
        for (let i = 0; i < 350; i++) {
          const t = time - (350 - i) / 110, gap = 60 / Math.max(1, rate);
          const k = f && rate > 0 ? f((((t / gap) % 1) + 1) % 1) : 0;
          if (i) g.lineTo(i, y - amp * k);
          else g.moveTo(i, y - amp * k);
        }
        g.stroke();
      };
      const arrest = no.has("sbp");
      const rhythm = String(x.rhythm ?? "").toLowerCase();
      const chaos = (t: number): number => 0.45 * Math.sin(time * 27 + t * 19) + 0.3 * Math.sin(time * 41 + t * 33);
      if (!off) {
        if (v.ecgAttached !== false) row(80, "#59e08a", 52, /fib|vf/.test(rhythm) && arrest ? chaos : /asyst/.test(rhythm) ? null : /ventricular-tach/.test(rhythm) ? (t) => 0.8 * Math.sin(t * 2 * Math.PI) : beat, /asyst/.test(rhythm) ? 1 : hr || 60);
        if (!no.has("spo2") && x.spo2 !== undefined) row(178, "#56c8f0", 34, pulse, hr || 60);
        if (x.rr !== undefined) row(268, "#f2dc6d", 20, (t) => Math.sin(t * Math.PI) ** 2, x.rr);
      }
      const number = (label: string, value: string, y: number, colour: string): void => {
        g.fillStyle = colour;
        g.font = "600 17px system-ui, sans-serif";
        g.fillText(label, 368, y - 36);
        g.font = "700 44px system-ui, sans-serif";
        g.fillText(value, 366, y);
      };
      const n = (k: "hr" | "spo2" | "rr"): string => (no.has(k) ? "---" : x[k] === undefined ? "–" : String(Math.round(x[k] as number)));
      number("HR", n("hr"), 72, "#59e08a");
      number("SpO₂", n("spo2"), 146, "#56c8f0");
      number("BP", no.has("sbp") ? "---" : x.sbp === undefined ? "–" : `${Math.round(x.sbp)}/${Math.round(x.dbp ?? 0)}`, 220, "#f08a7a");
      number("RR", n("rr"), 294, "#f2dc6d");
      if (v.alarms.some((a) => a.level === "critical") && Math.floor(time * 2) % 2) {
        g.strokeStyle = "#ff5a4a";
        g.lineWidth = 8;
        g.strokeRect(4, 4, 504, 312);
      }
    },
  };
}
