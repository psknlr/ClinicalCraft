/**
 * The stand-alone bedside page (src/bedside/page.ts) in a real browser: five cases built into one file, opened from
 * disk. The patient draws, an instrument answers to the pointer and its finding reaches the engine, a treatment is
 * given by hand, and the controls fit a laptop and a phone. And the same bedside inside the app, on its session.
 */
import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { enterCase, freshStart, SHOTS, talkToPatient } from "./helpers.js";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CASES = ["acute-appendicitis", "anaphylaxis-garden", "pediatric-asthma", "cmcr-598191", "cmcr-1551888"];
let file = "";

test.beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cc-bedside-")), groups = path.join(dir, "groups.json");
  file = path.join(dir, "bedside.html");
  fs.writeFileSync(groups, JSON.stringify({ title: { en: "Bedside", "zh-CN": "床旁" }, lead: { en: "Pick a patient.", "zh-CN": "选择病人。" }, groups: [{ name: { en: "All", "zh-CN": "全部" }, cases: CASES }] }));
  execFileSync(process.execPath, [path.join(web, "scripts/build-bedside-page.mjs"), "--groups", groups, "--out", file], { cwd: web, stdio: "inherit" });
});

async function open(page: Page): Promise<string[]> {
  const wrong: string[] = [];
  page.on("pageerror", (e) => wrong.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource|fonts\.g/.test(m.text())) wrong.push(m.text());
  });
  await page.goto(pathToFileURL(file).href, { waitUntil: "domcontentloaded" });
  await expect(page.locator(".cases .grid button")).toHaveCount(CASES.length, { timeout: 60_000 });
  return wrong;
}

async function pick(page: Page, n: number): Promise<void> {
  await page.locator(".cases .grid button").nth(n).click();
  await expect(page.locator(".bd-tools button").first()).toBeVisible({ timeout: 180_000 });
  await frames(page, 12);
}

/** Let the view draw: without a graphics card a frame can take most of a second. */
const frames = (page: Page, n = 2): Promise<void> =>
  page.evaluate((count) => new Promise<void>((done) => {
    const next = (left: number): void => void (left ? requestAnimationFrame(() => next(left - 1)) : done());
    next(count);
  }), n);

const picture = async (page: Page, name: string): Promise<number> => {
  fs.mkdirSync(SHOTS, { recursive: true });
  return (await page.screenshot({ path: path.join(SHOTS, `bedside-${name}.png`), timeout: 120_000 })).length;
};

/** Every control now shown lies inside the window (or in a part of the page that scrolls). */
const outside = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".desk button, .desk select")].flatMap((b) => {
      const r = b.getBoundingClientRect();
      if (!r.width || b.closest("[hidden], .bd-sheet, .bd-tools")) return [];
      return r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 ? [`${b.textContent}: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`] : [];
    }),
  );

test("a patient is examined and treated by hand @bedside-hand", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 720 });
  const wrong = await open(page);
  await picture(page, "list");
  await pick(page, 0);
  await frames(page, 20);
  const from = Date.now();
  await frames(page, 20);
  console.log(`bedside page: ${Math.round((Date.now() - from) / 20)} ms a frame, drawn at ${await page.evaluate(() => document.querySelector<HTMLCanvasElement>(".bd-canvas")!.width)} of 1180 pixels`);
  expect(await picture(page, "whole")).toBeGreaterThan(150_000);
  expect(await outside(page)).toEqual([]);

  // the hand: find a place that answers under the pointer, and press there
  await page.locator(".bd-tools button", { hasText: /^Feel/ }).click();
  await frames(page, 30);
  await expect(page.locator(".bd-words .bd-chips button").first()).toBeVisible();
  const box = (await page.locator(".bd-canvas").boundingBox())!;
  let at: [number, number] | null = null;
  for (let y = 0.25; y < 0.8 && !at; y += 0.07)
    for (let x = 0.25; x < 0.75 && !at; x += 0.05) {
      await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
      await frames(page);
      if (await page.locator(".bd-canvas").getAttribute("data-over")) at = [box.x + box.width * x, box.y + box.height * y];
    }
  expect(at).not.toBeNull();
  await page.mouse.down();
  await expect(page.locator(".bd-ring")).toBeVisible();
  await picture(page, "feel");
  await expect(page.locator(".bd-ring")).toBeHidden({ timeout: 60_000 });
  await page.mouse.up();

  // the rest is shown, up to the next finding
  await page.locator(".bd-words button", { hasText: /^Show me/ }).click();
  await expect(page.locator(".bd-words .found")).toBeVisible({ timeout: 240_000 });
  await picture(page, "found");
  expect(wrong).toEqual([]);
});

test("words, tests and treatments work, and the page fits a phone @bedside-phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  const wrong = await open(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await pick(page, 2);
  expect(await outside(page)).toEqual([]);
  await picture(page, "phone");
  await page.locator(".bd-tools.acts button", { hasText: /^Talk/ }).click();
  await expect(page.locator(".bd-sheet .bd-list button").first()).toBeVisible();
  await picture(page, "phone-talk");
  await page.locator(".bd-sheet .bd-list button").first().click();
  await expect(page.locator(".bd-words .said")).toBeVisible();
  await expect(page.locator(".bd-sheet")).toBeHidden(); // it would lie over the answer
  await picture(page, "phone-said");
  await page.locator(".bd-tools.acts button", { hasText: /^Treat/ }).click();
  await expect(page.locator(".bd-sheet .bd-list button").first()).toBeVisible();
  // from one sheet to another, without shutting the first
  await page.locator(".bd-tools.acts button", { hasText: /^Tests/ }).click();
  await expect(page.locator(".bd-sheet article").first()).toBeVisible();
  expect(wrong).toEqual([]);
});

test("a typical examination is done by hand and says that it is synthetic, with its source @bedside-settings", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 720 });
  const wrong = await open(page);
  await pick(page, 4);
  await page.locator(".bd-tools button", { hasText: /^Look/ }).click();
  await page.locator(".bd-words button", { hasText: /neck veins/ }).click();
  await expect(page.locator(".bd-words .found")).toContainText("angle of the jaw", { timeout: 240_000 });
  await expect(page.locator(".bd-words .bd-typical")).toContainText("not reviewed by a clinician");
  await expect(page.locator(".bd-words .bd-typical a")).toHaveAttribute("href", /^https:\/\/pmc\.ncbi\.nlm\.nih\.gov\//);
  await picture(page, "typical");
  await page.locator(".bd-tools.acts button", { hasText: /^Notes/ }).click();
  await expect(page.locator(".bd-sheet .bd-typical")).toHaveCount(1);

  // the monitor runs on the typical body model, and says so
  await expect(page.locator(".bd-vitals")).toContainText(/HR/);
  await expect(page.locator(".bd-vitals .bd-typical")).toContainText("synthetic");

  // a cannula is a procedure: clean the skin, enter the vein, secure it — in that order
  await page.locator(".bd-tools.acts button", { hasText: /^Treat/ }).click();
  await page.locator(".bd-sheet .bd-list button", { hasText: /cannula/i }).first().click();
  const steps = ["Clean the skin", "Enter at the ring", "Hold the dressing"];
  for (const [i, step] of steps.entries()) {
    await expect(page.locator(".bd-words"), step).toContainText(step, { timeout: 240_000 });
    await expect(page.locator(".bd-words"), step).toContainText(`Step ${i + 1} of 3`);
    // one press of Show me may carry on into the next step by itself: ask for it only while this one is up
    // the step can move on while the button is being pressed, and a frame of this view takes seconds on a runner
    if (await page.locator(".bd-words", { hasText: step }).count())
      await page.locator(".bd-words button", { hasText: /^Show me/ }).click({ timeout: 120_000 }).catch(async (e: unknown) => {
        if (await page.locator(".bd-words", { hasText: step }).count()) throw e;
      });
    const next = steps[i + 1];
    await expect(page.locator(".bd-words"), next ?? "given").toContainText(next ?? "Peripheral IV cannula", { timeout: 240_000 });
  }
  await expect(page.locator(".bd-words")).not.toContainText("Step 3 of 3", { timeout: 240_000 });
  await picture(page, "steps");
  expect(wrong).toEqual([]);
});

test("the other settings draw: a garden, a rash @bedside-settings", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 720 });
  const wrong = await open(page);
  for (const [n, name] of [[1, "garden"], [3, "rash"]] as const) {
    await pick(page, n);
    await frames(page, 10);
    expect(await picture(page, name)).toBeGreaterThan(150_000);
    await page.getByRole("button", { name: "Choose a case" }).click();
    await expect(page.locator(".cases")).toBeVisible();
  }
  expect(wrong).toEqual([]);
});

test.describe("in the app", () => {
  test.use({ locale: "en-US" });
  test("the bedside opens from the patient window and works on the running session @bedside-app", async ({ page }) => {
    const wrong: string[] = [];
    page.on("pageerror", (e) => wrong.push(String(e)));
    await freshStart(page);
    await enterCase(page, "stemi-inferior-rv");
    await talkToPatient(page, { atSide: true });
    await page.locator('#panel [data-tab="exam"]').click();
    await page.locator('#panel [data-open="bedside"]').click();
    const win = page.locator('#panel .window[data-panel="bedside"]');
    await expect(win.locator(".bd-tools button").first()).toBeVisible({ timeout: 180_000 });
    await frames(page, 10);
    await picture(page, "app");
    await win.locator(".bd-tools:not(.acts) button").first().click();
    await win.locator(".bd-words button", { hasText: /^Show me/ }).click();
    await expect(win.locator(".bd-words .found")).toBeVisible({ timeout: 240_000 });
    expect(await page.evaluate(() => (window as any).__QA__.game.session.session.state.examined.length)).toBeGreaterThan(0);
    await picture(page, "app-found");
    expect(wrong).toEqual([]);
  });
});
