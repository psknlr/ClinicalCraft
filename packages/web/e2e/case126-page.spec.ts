/**
 * Case 126's own operation page in a real browser. The page is built from the case file itself
 * (SurgeryCraft content/cases/cmcr-1654623), not from a fixture, so what plays here is the operation a
 * learner meets: its ports, its anatomy model, its reference path.
 *
 * Three runs. The first is the case's own path from start to finish, played by the page's demonstration:
 * the review should say the safety view was achieved and nothing went wrong. The other two leave one clip
 * on the cystic artery instead of two and divide it, which bleeds. With the field suctioned clear the page
 * still refuses to offer the last step, because the artery has not been secured; and a run that closed over
 * it all the same must have the bleeding named in its review.
 *
 * The case's own verdict on that second run — the `closed-while-bleeding` gate, safety-critical with a
 * 40 % cap — is asserted in SurgeryCraft's tools/case126.test.ts over the same sequence. This page shows
 * no score, so what is checked here is what the page itself tells the learner.
 *
 * Skipped where SURGERYCRAFT_CONTENT is unset: Case 126 lives in another repository.
 */
import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pack = process.env.SURGERYCRAFT_CONTENT ?? "";
const CASE = "cmcr-1654623";
let file = "";
/** The case's reference path, read from the built page: the steps the demonstration plays. */
let reference: Record<string, unknown>[] = [];

test.describe.configure({ mode: "serial", timeout: 900_000 });
test.beforeEach(() => {
  test.skip(!pack, "SURGERYCRAFT_CONTENT is not set: Case 126 lives in another repository");
});

test.beforeAll(() => {
  if (!pack) return;
  const json = path.join(pack, "cases", CASE, "case.json");
  const glb = path.join(pack, "assets", "cases", CASE, "anatomy.glb");
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "cc-case126-")), "operation.html");
  execFileSync(
    process.execPath,
    [path.join(web, "scripts/build-surgery-showcase.mjs"), "--case", json, ...(fs.existsSync(glb) ? ["--model", glb] : []), "--out", file],
    { cwd: web, stdio: "inherit" },
  );
  const html = fs.readFileSync(file, "utf8");
  const m = /window\.CC_CASE=(.*?);window\.CC_MODEL=/s.exec(html);
  if (!m) throw new Error("the built page holds no case");
  reference = JSON.parse(m[1]!.replace(/<\\\/script/g, "</script")).reference;
});

/** Open the page, with an operation already under way when `ops` is given. What goes wrong in it is collected. */
async function open(page: Page, ops?: unknown[]): Promise<string[]> {
  const wrong: string[] = [];
  page.on("pageerror", (e) => wrong.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource|fonts\.g/.test(m.text())) wrong.push(m.text());
  });
  if (ops) await page.addInitScript((saved) => Object.assign(window, { claude: { hot: { data: saved } } }), { ops, begun: true });
  await page.goto(pathToFileURL(file).href, { waitUntil: "domcontentloaded" });
  await expect(page.locator(".wait")).toHaveCount(0, { timeout: 300_000 });
  return wrong;
}

test("@operations Case 126 plays from start to finish, and ends clean", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 640 });
  const wrong = await open(page);
  await expect(page.locator("#start")).toBeVisible();
  await page.locator("#watch").click();
  // 40-odd steps at a second or more each, drawn without a graphics card
  await expect(page.locator(".veil.review")).toBeVisible({ timeout: 600_000 });
  await expect(page.locator(".veil.review h1")).toBeVisible();
  // the critical view was achieved, every criterion held, and nothing was hurt or done unsafely
  await expect(page.locator(".veil.review p.big").first()).toHaveClass(/good/);
  await expect(page.locator(".veil.review li.bad")).toHaveCount(0);
  await expect(page.locator(".veil.review h2")).toHaveCount(0);
  await expect(page.locator(".veil.review")).toHaveText(/No injury and no unsafe step/i);
  expect(wrong).toEqual([]);
});

/** One clip on the artery where the case puts two, then divide it, clear the blood away and carry on. */
function bleedingRun(): Record<string, unknown>[] {
  const suction: Record<string, unknown>[] = [
    { op: "withdraw", port: "C" },
    { op: "insert", port: "C", instrument: "suction" },
    { op: "suction", port: "C" },
    { op: "recognise", injury: "bleeding" },
  ];
  return reference
    .filter((o) => o.op !== "close")
    .flatMap((o) =>
      o.op === "clip" && o.handle === "T3" ? [{ ...o, count: 1 }] : o.op === "divide" && o.handle === "T3" ? [o, ...suction] : [o],
    );
}

test("@operations the page will not close over an artery that is still bleeding", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 640 });
  const wrong = await open(page, bleedingRun());
  // the field is clear of blood, but the artery is not secured: the page keeps the learner on it
  await expect(page.locator(".guide h2")).toHaveText(/It is bleeding/i);
  await expect(page.locator("#finish")).toHaveCount(0);
  expect(wrong).toEqual([]);
});

test("@operations a run that closed over the bleeding artery is failed for it in the review", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 640 });
  const wrong = await open(page, [...bleedingRun(), { op: "close" }]);
  await expect(page.locator(".veil.review")).toBeVisible({ timeout: 300_000 });
  await expect(page.locator(".veil.review h2").first()).toHaveText(/Injuries/i);
  await expect(page.locator(".veil.review li.bad").filter({ hasText: /bleeding/i }).first()).toBeVisible();
  await expect(page.locator(".veil.review")).not.toHaveText(/No injury and no unsafe step/i);
  expect(wrong).toEqual([]);
});
