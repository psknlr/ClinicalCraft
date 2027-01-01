/**
 * The four operations a learner can perform, each on its own stand-alone page, in a real browser.
 *
 * Every page is built the way it is published (scripts/operation-page.ts merges the operation layer into the
 * case in memory) and opened from disk. For each one the safe path is played through to the end and the
 * verdict read; on one of them a pull that is too hard is made by hand and the page's own gauge is read; and
 * game controllers are fed in, one and then two, to see that the page answers them.
 *
 * Tagged @operations: CI runs it in a job of its own, because playing four operations through takes minutes.
 */
import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.resolve(web, "../..");

/** The operations, in the order they were built. */
const OPERATIONS: readonly { id: string; what: string }[] = [
  { id: "cmcr-1653409", what: "the lump above the pubic bone" },
  { id: "cmcr-1322371", what: "the testis after the crash" },
  { id: "cmcr-1067457", what: "the second look after the caesarean" },
  { id: "cmcr-33736", what: "the four-compartment fasciotomy" },
];

const pages = new Map<string, string>();

test.beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cc-operations-"));
  for (const { id } of OPERATIONS) {
    const out = path.join(dir, `${id}.html`);
    execFileSync("npx", ["tsx", "--conditions=source", path.join(root, "scripts/operation-page.ts"), "--case", id, "--out", out], { cwd: root, stdio: "inherit" });
    pages.set(id, out);
  }
});

/** Open a page; what goes wrong in it is collected (a web font out of reach is not the page's fault). */
async function open(page: Page, id: string): Promise<string[]> {
  const wrong: string[] = [];
  page.on("pageerror", (e) => wrong.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource|fonts\.g/.test(m.text())) wrong.push(m.text());
  });
  await page.goto(pathToFileURL(pages.get(id)!).href, { waitUntil: "domcontentloaded" });
  await expect(page.locator("#start")).toBeVisible({ timeout: 120_000 });
  await expect(page.locator(".wait")).toHaveCount(0, { timeout: 240_000 });
  return wrong;
}

/** Let the view draw: without a graphics card a frame can take most of a second. */
const frames = (page: Page, n = 2): Promise<void> =>
  page.evaluate((count) => new Promise<void>((done) => {
    const next = (left: number): void => void (left ? requestAnimationFrame(() => next(left - 1)) : done());
    next(count);
  }), n);

for (const { id, what } of OPERATIONS) {
  test(`@operations ${what}: the operation plays through to the end, and the page judges it clean`, async ({ page }) => {
    test.setTimeout(15 * 60_000);
    await page.setViewportSize({ width: 1000, height: 700 });
    const wrong = await open(page, id);
    // the operation done well: the page plays the operation's own path, step by step, to the close
    await page.locator("#watch").click();
    await expect(page.locator("#stop")).toBeVisible({ timeout: 120_000 });
    // a picture, not a black screen
    await frames(page, 20);
    expect((await page.screenshot({ timeout: 180_000 })).length).toBeGreaterThan(100_000);
    await expect(page.locator(".veil.review")).toBeVisible({ timeout: 13 * 60_000 });
    // nothing hurt and nothing unsafe: the review has no line against it
    expect(await page.locator(".veil.review li.bad").allTextContents()).toEqual([]);
    await expect(page.locator(".veil.review p.good.big").first()).toBeVisible();
    expect(wrong).toEqual([]);
  });
}

test("@operations tissue can be taken hold of by hand, and the page shows how hard the pull is", async ({ page }) => {
  test.setTimeout(15 * 60_000);
  // the lump comes out whole or not at all: it is the one thing in these four that a hand can really drag
  const id = "cmcr-1653409";
  await page.setViewportSize({ width: 1000, height: 700 });
  const wrong = await open(page, id);
  await page.locator("#watch").click();
  // let the demonstration open the wound, then take over with the lump in view
  await expect(page.locator("#stop")).toBeVisible({ timeout: 120_000 });
  // (the page itself presses Stop: a word from out here arrives some steps later, when the lump may be out already)
  await page.evaluate(() => new Promise<void>((done, fail) => {
    const until = performance.now() + 4 * 60_000;
    const look = (): void => {
      const stop = document.querySelector<HTMLButtonElement>("#stop");
      if (stop && document.querySelectorAll(".guide .steps i.done").length > 1) return stop.click(), done();
      if (performance.now() > until) return fail(new Error("the demonstration never opened the wound"));
      setTimeout(look, 10);
    };
    look();
  }));
  await expect(page.locator("#stop")).toHaveCount(0);
  await frames(page, 6);

  // the hand that holds the forceps: a scalpel cuts, it does not hold. If it is already holding the lump, let go first
  await page.locator('[data-hand="surgeon-left"]').click();
  await frames(page, 4);
  if (await page.locator('[data-hud="release"]').isVisible()) {
    await page.locator('[data-hud="release"]').click();
    await frames(page, 4);
  }

  // find the lump under the pointer, or whatever else in the wound answers to it
  const box = (await page.locator(".stage-canvas").boundingBox())!;
  let grip: [number, number] | null = null;
  let held = "";
  // once the lump is found there is nothing more to look for: a sweep of the whole field takes many minutes here
  for (let y = 0.28; y < 0.8 && !/lump/i.test(held); y += 0.065)
    for (let x = 0.22; x < 0.82; x += 0.055) {
      await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
      await frames(page);
      const tip = page.locator(".hud-tip");
      if (!(await tip.isVisible())) continue;
      const says = (await tip.textContent()) ?? "";
      if (!grip || /lump/i.test(says)) {
        grip = [box.x + box.width * x, box.y + box.height * y];
        held = says;
      }
      if (/lump/i.test(says)) break;
    }
  console.log(`the pointer found: ${held || "nothing"}`);
  expect(grip, "something in the wound answers to the pointer").not.toBeNull();

  // drag it the width of the field: the page says, while it is being done, how hard the pull is
  await page.mouse.down();
  const far = box.x + box.width + 150; // past the edge of the field: the pointer keeps the hold while it is down
  let force = "";
  for (let i = 1; i <= 40 && force !== "excessive"; i++) {
    await page.mouse.move(grip![0] + ((far - grip![0]) * i) / 40, grip![1] + i * 3);
    await frames(page);
    force = (await page.locator(".hud-gauge").getAttribute("data-force")) ?? "";
  }
  console.log(`dragging ${held} showed the force as: ${force || "no pull at all"}`);
  // the page shows how hard the pull is, and a drag across the whole field is well past gentle
  expect(force, "the page shows how hard the pull is").not.toEqual("");
  expect(["firm", "excessive"], "a drag across the field pulls hard").toContain(force);
  await page.mouse.up();
  expect(wrong).toEqual([]);
});

/** A controller that is not there, then one, then two: what the page is given to read. */
const PADS = `
  window.__pads = [];
  const pad = (index) => ({
    index, id: "Test Pad " + index, connected: true, mapping: "standard", timestamp: 0,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
  });
  window.__plug = (n) => {
    window.__pads = Array.from({ length: n }, (_, i) => pad(i));
    for (const p of window.__pads) window.dispatchEvent(new Event("gamepadconnected"));
  };
  navigator.getGamepads = () => window.__pads;
`;

test("@operations one controller and two: the page says so, and the ring answers the stick", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  const id = "cmcr-1653409";
  await page.addInitScript(PADS);
  await page.setViewportSize({ width: 1000, height: 700 });
  const wrong = await open(page, id);
  await page.locator("#start").click();
  await expect(page.locator(".guide h2")).toBeVisible({ timeout: 120_000 });
  // with none plugged in the page says nothing about controllers
  await expect(page.locator(".lap-pads")).toBeHidden();

  await page.evaluate(() => (window as unknown as { __plug: (n: number) => void }).__plug(1));
  await expect(page.locator(".lap-pads")).toContainText(/One controller/i, { timeout: 30_000 });

  // the left stick, pushed down, moves the ring from one control to the next
  const before = await page.evaluate(() => document.activeElement?.outerHTML?.slice(0, 80) ?? "");
  const stick = (to: number): Promise<void> =>
    page.evaluate((v) => {
      const pads = (window as unknown as { __pads: { axes: number[] }[] }).__pads;
      pads[0]!.axes[1] = v;
    }, to);
  await stick(1);
  await frames(page, 40);
  await stick(0);
  await frames(page, 6);
  expect(await page.evaluate(() => document.activeElement?.outerHTML?.slice(0, 80) ?? "")).not.toEqual(before);

  // a second controller: one hand each
  await page.evaluate(() => (window as unknown as { __plug: (n: number) => void }).__plug(2));
  await expect(page.locator(".lap-pads")).toContainText(/Two controllers/i, { timeout: 30_000 });
  expect(wrong).toEqual([]);
});
