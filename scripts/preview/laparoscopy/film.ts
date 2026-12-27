/**
 * The demonstration film: the stand-alone operation page worked by pointer events (film-script.ts), one fixed frame
 * after another. Drawn frame by frame, so it says nothing about live speed.
 *
 *   film.ts plan [t,t,…]          play it all, write $OUT/film.json (the timeline), keep stills at those seconds
 *   film.ts render from to file   play it all, encode frames [from,to) with ffmpeg
 */
// @ts-nocheck -- run by esbuild only, like page.ts
import { spawn } from "node:child_process";
import fs from "node:fs";
let seed = 1234567;
Math.random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const OUT = process.env.OUT || ".";
const FPS = 30;
let frame = 0;
performance.now = () => 1000 + (frame * 1000) / FPS;
const { view: D, pointer: ptr, click, text, root, W, H, w, pixels, still } = (await import("./page.js")) as any;
const [mode, a1, a2, a3] = process.argv.slice(2);
const stills = new Set(
  (mode === "plan" ? (a1 ?? "") : "")
    .split(",")
    .filter(Boolean)
    .map((t) => Math.round(+t * FPS)),
);
const from = mode === "render" ? +a1 : -1,
  to = mode === "render" ? +a2 : -1;
const enc =
  mode === "render"
    ? spawn(
        "ffmpeg",
        [
          "-loglevel",
          "error",
          "-y",
          "-f",
          "rawvideo",
          "-pix_fmt",
          "rgba",
          "-s",
          `${W}x${H}`,
          "-r",
          String(FPS),
          "-i",
          "-",
          "-vf",
          "vflip",
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "12",
          "-pix_fmt",
          "yuv420p",
          a3,
        ],
        { stdio: ["pipe", "inherit", "inherit"] },
      )
    : null;
const log: any[] = [];
const mark = (k: string, v: any = {}) => {
  log.push({ ...v, k, t: +(frame / FPS).toFixed(3) });
  if (mode === "plan") console.log((frame / FPS).toFixed(2), k, JSON.stringify(v));
};
const S = W / 1920;
let px = W * 0.62,
  py = H * 0.62,
  down = false;
const jit = (k: number) => (Math.sin(frame * 0.31 + k) + 0.6 * Math.sin(frame * 0.83 + k * 2.1)) * 0.55 * S;
const track: any[] = [];
let named = false,
  hot = false;
async function tick() {
  if (inside) ptr("pointermove", px + jit(0), py + jit(1.7));
  D().step(1 / FPS, 1000 + (frame * 1000) / FPS);
  {
    const h = D().toolset.get("C")?.heat ?? 0;
    if (h > 0.35 !== hot) {
      hot = h > 0.35;
      mark(hot ? "cautery-on" : "cautery-off");
    }
  }
  if (named) track.push([frame, D().tubeAt("T2", tu.T2), D().tubeAt("T3", tu.T3)]);
  if (stills.has(frame)) {
    still(`${OUT}/f${(frame / FPS).toFixed(1)}.png`);
  }
  if (frame >= from && frame < to) {
    D().draw();
    if (!enc!.stdin.write(Buffer.from(pixels()))) await new Promise((r) => enc!.stdin.once("drain", r));
  }
  frame++;
  if (mode === "render" && frame >= to) {
    enc!.stdin.end();
    await new Promise((r) => enc!.on("close", r));
    process.exit(0);
  }
}
const tu: any = { T2: 0.5, T3: 0.35 };
let inside = true;
const wait = async (s: number) => {
  for (let i = 0; i < s * FPS; i++) await tick();
};
const mj = (t: number) => t * t * t * (10 - 15 * t + 6 * t * t);
const move = async (x: number, y: number, s: number, bow = 0.06) => {
  const x0 = px,
    y0 = py,
    n = Math.max(1, Math.round(s * FPS));
  for (let i = 1; i <= n; i++) {
    const k = mj(i / n),
      b = Math.sin(Math.PI * k) * bow;
    px = x0 + (x - x0) * k - (y - y0) * b;
    py = y0 + (y - y0) * k + (x - x0) * b;
    await tick();
  }
};
const press = () => {
    ptr("pointerdown", px, py);
    down = true;
  },
  lift = () => {
    ptr("pointerup", px + 9, py);
    down = false;
  };
const stage = () => text(".guide h2");
const field = () => text(".hud-tip");
const away = () => {
  ptr("pointerleave", px, py);
  inside = false;
};
const back = (x: number, y: number) => {
  const h = root.querySelector("[data-hand][aria-pressed=true]")?.dataset.hand ?? "C",
    p = D().tipAt(h);
  px = p?.[0] ?? x;
  py = p?.[1] ?? y;
  if (mode === "plan") console.log("back", h, p, [x, y]);
  inside = true;
};
const tool = async (t: string, s = 0.9) => {
  away();
  await wait(0.35);
  click(`[data-tool="${t}"]`);
  mark("tool", { t });
  await wait(s);
};
const wheel = (n: number) => {
  const cv = root.querySelector("canvas");
  for (let i = 0; i < Math.abs(n); i++) cv.dispatchEvent(new w.WheelEvent("wheel", { deltaY: -Math.sign(n) * 100, cancelable: true }));
};
const zoom = async (n: number, each = 0.12) => {
  for (let i = 0; i < Math.abs(n); i++) {
    wheel(Math.sign(n));
    await wait(each);
  }
};
const find = (ok: (h: any) => boolean, box = [0.2, 0.15, 0.9, 0.85], pitch = 26) => {
  const o: any[] = [];
  for (let y = H * box[1]; y < H * box[3]; y += pitch * S)
    for (let x = W * box[0]; x < W * box[2]; x += pitch * S) {
      const h = D().hitAt(x, y);
      if (h && ok(h)) o.push([x, y]);
    }
  if (!o.length) return null;
  const m = o.reduce((s, p) => [s[0] + p[0] / o.length, s[1] + p[1] / o.length], [0, 0]);
  return o.sort((p, q) => Math.hypot(p[0] - m[0], p[1] - m[1]) - Math.hypot(q[0] - m[0], q[1] - m[1]))[0];
};
const onTube = (h: string, u: number) => D().tubeAt(h, u);

import("./film-script.js").then(async (m: any) => {
  await m.play({
    D,
    W,
    H,
    S,
    w,
    root,
    ptr,
    click,
    text,
    mark,
    wait,
    move,
    press,
    lift,
    stage,
    field,
    away,
    back,
    tool,
    zoom,
    find,
    onTube,
    tick,
    tu,
    name: (v: boolean) => {
      named = v;
    },
    get px() {
      return px;
    },
    get py() {
      return py;
    },
    get t() {
      return frame / FPS;
    },
  });
  mark("end");
  fs.writeFileSync(`${OUT}/film.json`, JSON.stringify({ fps: FPS, width: W, frames: frame, log, track, review: log.find((e: any) => e.k === "review")?.txt }));
  if (enc) {
    enc.stdin.end();
    await new Promise((r) => enc.on("close", r));
  }
  process.exit(0);
});
