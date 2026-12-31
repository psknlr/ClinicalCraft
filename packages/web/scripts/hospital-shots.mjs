#!/usr/bin/env node
/**
 * Pictures of the walkable hospitals, to judge by eye (docs/HOSPITAL.md): the same eye points in both facilities,
 * drawn by a real browser. Needs a dev server (`npx vite --port 5199`) and Playwright's Chromium.
 *
 *   node scripts/hospital-shots.mjs --out /tmp/shots [--look voxel|lifelike] [--only ward,icu] [--size 1280x760]
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, "")] = process.argv[i + 1];
const out = args.out ?? "/tmp/shots", base = args.base ?? "http://127.0.0.1:5199", look = args.look ?? "voxel";
const [width, height] = (args.size ?? "1280x760").split("x").map(Number);
const only = (args.only ?? "").split(",").filter(Boolean);
fs.mkdirSync(out, { recursive: true });

/** facility → [name, x, z, floor, looking at x, z, height of what is looked at] */
const EYES = {
  "general-hospital": [
    ["lobby", 6.5, 9, 0, -3, 1, 1.4],
    ["street", 8, -1.4, 0, -12, -2.4, 1.3],
    ["ward", -34.5, -25.2, 0, -39, -38, 0.9],
    ["ward-bed", -39.2, -35.2, 0, -43, -38, 0.8],
    ["icu", -17.6, -25.2, 0, -21, -38, 0.9],
    ["theatre", -18, -5.2, 0, -25, -11, 1.0],
    ["resus", 35, -5.4, 0, 31, -17, 0.9],
    ["consult", -33.2, 1.6, 0, -38, 8, 0.9],
    ["laboratory", 3.4, -5.2, 0, 12, -17, 0.9],
    ["ct", 23.5, -32.8, 0, 23.5, -40, 0.9],
    ["outside", 6, 22, 0, -4, 8, 2.2],
  ],
  "teaching-hospital": [["spawn", 0, 20, 0, 0, 0, 2.6]],
};

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width, height } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const report = {};
for (const [facility, eyes] of Object.entries(EYES)) {
  if (args.facility && args.facility !== facility) continue;
  await page.goto(`${base}/world-harness.html?facility=${facility}&patients=all&quality=high&pointer=0&locale=en&look=${look}`, { timeout: 180_000 });
  await page.waitForFunction(() => window.__READY__ === true, null, { timeout: 240_000 });
  await page.evaluate(() => {
    for (const el of document.querySelectorAll("#hud,#bar,#mini,#toast,#issues,#target,#crosshair")) el.style.visibility = "hidden";
    window.__WORLD__.debug.freeze(true);
  });
  // rooms the list does not name yet: a look in from the edge
  const more = await page.evaluate(() => {
    const f = window.__HARNESS__.facility, level = (id) => (f.levels ?? []).find((l) => l.id === id)?.elevation ?? 0;
    return f.rooms.filter((r) => !["garden", "build-zone", "elevator", "stairwell"].includes(r.kind)).map((r) => [r.id, r.rect.x + r.rect.w * 0.3, r.rect.z + r.rect.d * 0.36, level(r.level), r.rect.x - r.rect.w * 0.3, r.rect.z - r.rect.d * 0.4, 0.9]);
  });
  const list = facility === "teaching-hospital" ? [...eyes, ...more] : eyes;
  for (const [name, x, z, y, tx, tz, ty] of list) {
    if (only.length && !only.includes(name)) continue;
    const yaw = Math.atan2(-(tx - x), -(tz - z)), pitch = Math.atan2(ty - 1.62, Math.hypot(tx - x, tz - z));
    const ms = await page.evaluate(async ([x, z, y, yaw, pitch]) => {
      window.__WORLD__.debug.teleport(x, z, y, yaw, pitch);
      const next = () => new Promise((r) => requestAnimationFrame(r));
      for (let i = 0; i < 4; i++) await next();
      const t = performance.now();
      for (let i = 0; i < 2; i++) await next();
      return Math.round((performance.now() - t) / 2);
    }, [x, z, y, yaw, pitch]);
    const file = `${facility.split("-")[0]}-${name}.png`;
    await page.screenshot({ path: path.join(out, file), timeout: 120_000 });
    report[file] = { ms, draws: await page.evaluate(() => window.__WORLD__.debug.drawCalls?.() ?? null) };
    console.log(file, JSON.stringify(report[file]));
  }
}
fs.writeFileSync(path.join(out, "report.json"), JSON.stringify({ look, report, errors }, null, 1));
console.log(errors.length ? `errors:\n${errors.slice(0, 20).join("\n")}` : "no errors");
await browser.close();
