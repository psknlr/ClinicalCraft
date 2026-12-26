/**
 * The stand-alone operation page (src/showcase) in a real browser: built from the fixture case into one
 * file, opened from disk. The lifelike view draws, the instruments answer to the pointer, a pull reaches the
 * engine, the demonstration runs, and the controls fit a laptop and a phone.
 */
import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { shot } from "./helpers.js";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let file = "";

test.beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cc-operation-"));
  const json = path.join(dir, "case.json");
  file = path.join(dir, "operation.html");
  execFileSync("npx", ["tsx", "--conditions=source", path.join(web, "e2e/showcase-case.ts"), json], { cwd: web, stdio: "inherit" });
  execFileSync(process.execPath, [path.join(web, "scripts/build-surgery-showcase.mjs"), "--case", json, "--out", file], { cwd: web, stdio: "inherit" });
});

/** Open the page; what goes wrong in it is collected (the web font may be out of reach: not the page's fault). */
async function open(page: Page): Promise<string[]> {
  const wrong: string[] = [];
  page.on("pageerror", (e) => wrong.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource|fonts\.g/.test(m.text())) wrong.push(m.text());
  });
  await page.goto(pathToFileURL(file).href, { waitUntil: "domcontentloaded" });
  await expect(page.locator("#start")).toBeVisible();
  await expect(page.locator(".wait")).toHaveCount(0, { timeout: 180_000 });
  return wrong;
}

/** Every control of the page now shown lies inside the window. */
async function outside(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("#operation button")].flatMap((b) => {
      const r = b.getBoundingClientRect();
      if (!r.width || b.classList.contains("lap-label") || b.closest("[hidden]")) return [];
      return r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 ? [`${b.id || b.dataset.hud || b.textContent}: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`] : [];
    }),
  );
}

test("the operation can be worked by hand in the lifelike view", async ({ page }) => {
  const wrong = await open(page);
  await page.locator("#start").click();
  await expect(page.locator(".guide h2")).toBeVisible();
  await expect(page.locator('[data-hand="B"]')).toBeVisible();
  // a picture, not a black screen: a flat frame packs into a few kilobytes
  await page.waitForTimeout(3000);
  expect((await page.locator(".stage-canvas").screenshot()).length).toBeGreaterThan(150_000);
  await shot(page, "operation-page");
  expect(await outside(page)).toEqual([]);

  // take the grasper; find the gallbladder under the pointer and draw it to the patient's left
  await page.locator('[data-hand="B"]').click();
  await expect(page.locator('[data-hand="B"]')).toHaveAttribute("aria-pressed", "true");
  const box = (await page.locator(".stage-canvas").boundingBox())!;
  let grip: [number, number] | null = null;
  for (let y = 0.4; y < 0.72 && !grip; y += 0.06)
    for (let x = 0.46; x < 0.72 && !grip; x += 0.05) {
      await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
      await page.waitForTimeout(250);
      if (/infundibulum|gallbladder/i.test((await page.locator(".hud-tip").textContent()) ?? "") && (await page.locator(".hud-tip").isVisible())) grip = [box.x + box.width * x, box.y + box.height * y];
    }
  expect(grip).not.toBeNull();
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(grip![0] + i * 9, grip![1] + i * 4);
    await page.waitForTimeout(80);
  }
  await expect(page.locator(".hud-gauge")).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('[data-hud="release"]')).toBeVisible(); // the engine holds the retraction
  await shot(page, "operation-page-held");
  expect(wrong).toEqual([]);
});

test("the demonstration plays the case's own path, and the page fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  const wrong = await open(page);
  expect(await outside(page)).toEqual([]);
  await page.locator("#watch").click();
  await expect(page.locator("#stop")).toBeVisible();
  // six steps clear the triangle: ducts and vessels come into view, known by handle only
  await expect(page.locator(".lap-label").first()).toBeAttached({ timeout: 240_000 });
  await expect(page.locator(".lap-label").first()).toHaveText(/^T\d$/);
  await shot(page, "operation-page-phone");
  expect(await outside(page)).toEqual([]);
  expect(wrong).toEqual([]);
});
