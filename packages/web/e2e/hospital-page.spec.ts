/**
 * The hospital page (src/hospital/page.ts, docs/HOSPITAL.md) in a real browser: the folder that is published, served
 * as files. Someone walks to a patient, examines them and walks on; a controller opens an operation and works it; two
 * people walk on a divided picture; a phone; the two-storey hospital and its lift. The controllers are simulated:
 * what a browser would report for one is put in its place.
 */
import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SHOTS } from "./helpers.js";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".glb": "model/gltf-binary" };
let server: http.Server, base = "";
// the page opens in the language of the browser
test.use({ locale: "en-US" });

test.beforeAll(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cc-hospital-"));
  execFileSync("npx", ["tsx", "--conditions=source", path.join(web, "scripts/hospital-page.ts"), "--out", dir], { cwd: path.resolve(web, "../.."), stdio: "inherit" });
  server = http.createServer((q, r) => {
    const file = path.join(dir, decodeURIComponent(new URL(q.url ?? "/", "http://x").pathname).replace(/\/$/, "/index.html"));
    if (!file.startsWith(dir) || !fs.existsSync(file)) return void r.writeHead(404).end();
    r.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
    fs.createReadStream(file).pipe(r);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
test.afterAll(() => void server?.close());

interface Hooks {
  world: { position: { x: number; z: number; yaw: number; level: string }; guest: { x: number; z: number } | null; rideElevator(id: string, level: string): Promise<void>; debug: { stage?: unknown } };
  seats: Record<string, string>;
  visit: { c: { id: string }; state(): { revealedExam?: unknown } } | null;
  two: boolean;
  hospital: string;
  readyAfter: number;
  goTo(id: string, onFoot: boolean): Promise<void>;
}
type Win = Window & { CC_HOSPITAL?: Hooks; PADS?: { index: number; id: string; connected: boolean; mapping: string; axes: number[]; buttons: { pressed: boolean; value: number }[] }[] };

const at = (page: Page) => page.evaluate(() => (window as unknown as Win).CC_HOSPITAL!.world.position);
const picture = async (page: Page, name: string): Promise<number> => {
  fs.mkdirSync(SHOTS, { recursive: true });
  return (await page.screenshot({ path: path.join(SHOTS, `hospital-${name}.png`), timeout: 120_000 })).length;
};

/** The window on screen lies inside the picture, its main button can be seen without scrolling, and no control sits on another. */
const misplaced = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const out: string[] = [], box = document.querySelector<HTMLElement>(".ho-box"), rect = (e: Element) => e.getBoundingClientRect();
    if (box) {
      const r = rect(box);
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push(`window ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
      const m = box.querySelector(".big") ?? box.querySelector(".main");
      if (m && (rect(m).bottom > Math.min(innerHeight, r.bottom) || rect(m).top < r.top)) out.push(`main button ${Math.round(rect(m).top)}–${Math.round(rect(m).bottom)}`);
      if (box.scrollWidth > box.clientWidth + 1) out.push("too wide");
    }
    const all = [...document.querySelectorAll<HTMLElement>(box ? ".ho-box button, .ho-box input" : ".ho-hud button, .ho-stick")].map((e) => ({ e, r: rect(e) })).filter((x) => x.r.width && x.r.height);
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
      if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) out.push(`${a.e.textContent} on ${b.e.textContent}`);
    }));
    return out;
  });

async function open(page: Page, pads = 0): Promise<string[]> {
  const wrong: string[] = [];
  page.on("pageerror", (e) => wrong.push(String(e)));
  page.on("console", (m) => m.type() === "error" && !/favicon/.test(m.location().url) && wrong.push(m.text()));
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "getGamepads", { configurable: true, value: () => (window.top as unknown as Win).PADS ?? [] });
  });
  await page.goto(`${base}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!(window as unknown as Win).CC_HOSPITAL && !!document.querySelector(".ho-box.welcome"), null, { timeout: 180_000 });
  await page.evaluate((n) => {
    (window as unknown as Win).PADS = Array.from({ length: n }, (_, index) => ({ index, id: `Simulated ${index + 1}`, connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }));
  }, pads);
  return wrong;
}
const walkIn = async (page: Page): Promise<void> => {
  await page.locator(".ho-box .big").click();
  await expect(page.locator(".ho-panel")).toBeHidden();
};
const axes = (page: Page, pad: number, a: number[]): Promise<void> => page.evaluate(([p, v]) => void ((window as unknown as Win).PADS![p as number]!.axes = v as number[]), [pad, a] as const);
async function press(page: Page, pad: number, button: number): Promise<void> {
  const set = (down: boolean): Promise<void> => page.evaluate(([p, b, d]) => void ((window as unknown as Win).PADS![p as number]!.buttons[b as number] = { pressed: d as boolean, value: d ? 1 : 0 }), [pad, button, down] as const);
  const frame = (): Promise<void> => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  await set(true);
  await frame();
  await set(false);
  await frame();
}
/** Move the ring to a control by its words and press it. */
async function choose(page: Page, scope: string, words: RegExp, pad = 0): Promise<void> {
  for (let i = 0; i < 24; i++) {
    const now = await page.evaluate((s) => (document.activeElement?.closest(s) ? (document.activeElement.textContent ?? "") : ""), scope);
    if (words.test(now)) return press(page, pad, 0);
    await press(page, pad, 13);
  }
  throw new Error(`the ring never reached ${words}`);
}
const bed = (page: Page, test_: "operation" | "plain"): Promise<string> =>
  page.evaluate((want) => {
    const c = (window as unknown as Win & { CC_HOSPITAL: Hooks & { entries: { id: string; operation?: unknown }[] } }).CC_HOSPITAL, in_ = new Set(Object.values(c.seats));
    return c.entries.find((e) => in_.has(e.id) && !!e.operation === (want === "operation"))!.id;
  }, test_);
const goTo = (page: Page, id: string, onFoot = false): Promise<void> => page.evaluate(([i, f]) => (window as unknown as Win).CC_HOSPITAL!.goTo(i as string, f as boolean), [id, onFoot] as const);

test("someone walks to a patient, examines them and walks on @hospital-walk", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 720 });
  const wrong = await open(page);
  console.log(`hospital page: ready ${await page.evaluate(() => (window as unknown as Win).CC_HOSPITAL!.readyAfter)} ms after its program started`);
  await picture(page, "welcome");
  expect(await misplaced(page)).toEqual([]);
  await walkIn(page);
  const a = await at(page);
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(4000);
  await page.keyboard.up("KeyW");
  const b = await at(page);
  expect(a.z - b.z, "walked north, into the building").toBeGreaterThan(0.5);
  const ms = await page.evaluate(() => new Promise<number>((done) => {
    let n = 0;
    const from = performance.now(), next = (): void => void (++n < 20 ? requestAnimationFrame(next) : done((performance.now() - from) / 20));
    requestAnimationFrame(next);
  }));
  console.log(`hospital page: ${Math.round(ms)} ms a frame without a graphics card`);
  await picture(page, "walking");

  await page.keyboard.press("KeyP");
  await expect(page.locator(".ho-box.patients li")).toHaveCount(87);
  expect(await misplaced(page)).toEqual([]);
  await page.locator(".ho-box.patients input").fill("lump");
  expect(await page.locator(".ho-box.patients li").count()).toBeLessThan(87);
  await page.keyboard.press("Escape");
  await expect(page.locator(".ho-panel")).toBeHidden();

  const id = await bed(page, "plain");
  await goTo(page, id);
  await expect(page.locator(".ho-prompt button").first()).toBeVisible({ timeout: 60_000 });
  await picture(page, "at-the-bed");
  await page.keyboard.press("KeyE");
  await expect(page.locator(".bd-tools button").first()).toBeVisible({ timeout: 180_000 });
  expect(await page.evaluate(() => (window as unknown as Win).CC_HOSPITAL!.visit!.c.id)).toBe(id);
  await page.waitForTimeout(3000);
  await picture(page, "bedside");
  await page.locator(".bedside-desk button", { hasText: "Back to the ward" }).first().click();
  await expect(page.locator(".ho-over")).toBeHidden({ timeout: 60_000 });
  const c = await at(page);
  await page.keyboard.down("KeyS");
  await page.waitForTimeout(3000);
  await page.keyboard.up("KeyS");
  const d = await at(page);
  expect(Math.hypot(d.x - c.x, d.z - c.z), "walks on afterwards").toBeGreaterThan(0.1);
  expect(wrong).toEqual([]);
});

test("a controller walks, finds a patient and works an operation @hospital-operate", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 720 });
  const wrong = await open(page, 1);
  await press(page, 0, 0);
  await expect(page.locator(".ho-panel")).toBeHidden();
  const a = await at(page);
  await axes(page, 0, [0, -1, 0.6, 0]);
  await page.waitForTimeout(4000);
  await axes(page, 0, [0, 0, 0, 0]);
  const b = await at(page);
  expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.5);
  expect(Math.abs(b.yaw - a.yaw)).toBeGreaterThan(0.1);
  await goTo(page, await bed(page, "operation"));
  await expect(page.locator(".ho-prompt button").first()).toBeVisible({ timeout: 60_000 });
  await press(page, 0, 0);
  await expect(page.locator(".ho-box.person")).toBeVisible();
  await choose(page, ".ho-box", /^Operate/);
  const frame = page.frameLocator(".ho-operation");
  await expect(frame.locator("#start")).toBeVisible({ timeout: 180_000 });
  await expect(page.locator(".ho-veil")).not.toHaveClass(/on/, { timeout: 60_000 });
  await page.waitForTimeout(3000);
  await picture(page, "operation");
  // the same controller drives the operation: its ring lands on a control of the page inside, and presses it
  const inside = page.frames().find((f) => /operations\//.test(f.url()))!;
  for (let i = 0; i < 12 && (await inside.evaluate(() => document.activeElement?.id)) !== "start"; i++) await press(page, 0, 13);
  await press(page, 0, 0);
  await expect(frame.locator(".veil")).toBeHidden({ timeout: 60_000 });
  await expect(frame.locator(".hud-tray button").first()).toBeVisible({ timeout: 60_000 });
  await picture(page, "operating");
  // the menu button goes back to the ward
  await press(page, 0, 9);
  await expect(page.locator(".ho-over")).toBeHidden({ timeout: 60_000 });
  const c = await at(page);
  expect(Math.hypot(c.x - b.x, c.z - b.z), "back at the bed, not where they walked before").toBeGreaterThan(1);
  expect(wrong).toEqual([]);
});

for (const [id, what] of [
  ["cmcr-1653409", "the lump above the pubic bone"],
  ["cmcr-1322371", "the testis after the crash"],
  ["cmcr-1067457", "the second look after the caesarean"],
  ["cmcr-33736", "the four-compartment fasciotomy"],
] as const)
  test(`${what}: played from the ward to the end, and judged finished and clean @hospital-plays`, async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 });
    const wrong = await open(page);
    await walkIn(page);
    await goTo(page, id);
    await expect(page.locator(".ho-prompt button").first()).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press("KeyE");
    await page.locator(".ho-box.person button", { hasText: /^Operate/ }).first().click();
    const frame = page.frameLocator(".ho-operation");
    await expect(frame.locator("#start")).toBeVisible({ timeout: 180_000 });
    await frame.locator("#watch").click();
    await expect(frame.locator(".veil.review")).toBeVisible({ timeout: 6 * 60_000 });
    console.log(`${id}: ${((await frame.locator(".veil.review").textContent()) ?? "").replace(/\s+/g, " ").slice(0, 400)}`);
    await picture(page, `played-${id}`);
    expect(await frame.locator(".veil.review .bad").allTextContents()).toEqual([]);
    await expect(frame.locator(".veil.review")).not.toContainText(/before it was complete|not completed/);
    await expect(frame.locator(".veil.review p.good.big")).toHaveCount(2);
    await page.locator(".ho-leave").click();
    await expect(page.locator(".ho-over")).toBeHidden({ timeout: 60_000 });
    expect(wrong).toEqual([]);
  });

test("two people walk on a divided picture @hospital-two", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 720 });
  const wrong = await open(page, 2);
  await walkIn(page);
  await press(page, 1, 0);
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).CC_HOSPITAL!.two)).toBe(true);
  const both = () => page.evaluate(() => { const w = (window as unknown as Win).CC_HOSPITAL!.world; return { a: { ...w.position }, b: { ...w.guest! } }; });
  const from = await both();
  await axes(page, 0, [0, -1, 0, 0]);
  await axes(page, 1, [0, 1, 0, 0]);
  await page.waitForTimeout(4000);
  await axes(page, 0, [0, 0, 0, 0]);
  await axes(page, 1, [0, 0, 0, 0]);
  const to = await both();
  expect(from.a.z - to.a.z, "the first walks in").toBeGreaterThan(0.4);
  expect(to.b.z - from.b.z, "the second walks away").toBeGreaterThan(0.4);
  await picture(page, "two-players");
  await press(page, 1, 9);
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).CC_HOSPITAL!.two)).toBe(false);
  expect(wrong).toEqual([]);
});

test("the two-storey hospital and its lift @hospital-lift", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 720 });
  const wrong = await open(page);
  await page.locator(".ho-box.welcome button[aria-pressed=false]").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).CC_HOSPITAL!.hospital), { timeout: 120_000 }).toBe("teaching-hospital");
  await expect(page.locator(".ho-veil")).not.toHaveClass(/on/, { timeout: 60_000 });
  await walkIn(page);
  // to a patient upstairs, on foot: by the stairs or the lift
  const up = await page.evaluate(() => (window as unknown as Win).CC_HOSPITAL!.seats["ward-a.bed-1"]!);
  void goTo(page, up, true).catch(() => {});
  await expect.poll(async () => (await at(page)).level, { timeout: 240_000 }).toBe("L1");
  await picture(page, "upstairs");
  expect(wrong).toEqual([]);
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } });
  test("everything fits, and a thumb walks @hospital-phone", async ({ page }) => {
    const wrong = await open(page);
    await picture(page, "phone-welcome");
    expect(await misplaced(page)).toEqual([]);
    await page.locator(".ho-box .big").scrollIntoViewIfNeeded();
    await walkIn(page);
    await expect(page.locator(".ho-stick")).toBeVisible();
    const a = await at(page), r = (await page.locator(".ho-stick").boundingBox())!;
    await page.locator(".ho-stick").dispatchEvent("pointerdown", { pointerId: 1, pointerType: "touch", clientX: r.x + r.width / 2, clientY: r.y + 4, bubbles: true });
    await page.waitForTimeout(4000);
    await page.locator(".ho-stick").dispatchEvent("pointerup", { pointerId: 1, pointerType: "touch", bubbles: true });
    const b = await at(page);
    expect(a.z - b.z).toBeGreaterThan(0.4);
    await goTo(page, await bed(page, "plain"));
    await expect(page.locator(".ho-prompt button").first()).toBeVisible({ timeout: 60_000 });
    await picture(page, "phone-bed");
    expect(await misplaced(page)).toEqual([]);
    const out = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".ho-hud button, .ho-stick")].filter((e) => { const q = e.getBoundingClientRect(); return q.width && (q.left < -1 || q.right > innerWidth + 1 || q.top < -1 || q.bottom > innerHeight + 1); }).map((e) => e.textContent));
    expect(out).toEqual([]);
    await page.locator(".ho-prompt button").first().tap();
    await expect(page.locator(".bd-tools button").first()).toBeVisible({ timeout: 180_000 });
    expect(wrong).toEqual([]);
  });
});
