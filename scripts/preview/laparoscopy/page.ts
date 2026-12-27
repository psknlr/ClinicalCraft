/**
 * The stand-alone operation page (packages/web/src/showcase) in jsdom, drawing into the off-screen context and
 * worked by real pointer events: `PAGE` is the file `build-surgery-showcase.mjs` wrote; `OPS` starts it after that
 * many steps of the case's reference path.
 */
// @ts-nocheck -- run by esbuild only; gl, jsdom and pngjs are not dependencies of this repository
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { start } from "../../../packages/web/src/showcase/main.js";
import { probe } from "../../../packages/web/src/laparoscopy/index.js";
import { makeContext, pixels as read, still as write } from "./glctx.mjs";

export const W = Number(process.env.W || 1200), H = Number(process.env.H || 750);
export const w = new JSDOM('<!doctype html><body><main id="operation"></main></body>', { pretendToBeVisual: true, url: "http://localhost/" }).window;
for (const k of ["document", "HTMLElement", "Node", "Event", "KeyboardEvent", "MouseEvent", "Element", "HTMLCanvasElement"]) Object.defineProperty(globalThis, k, { value: w[k], configurable: true, writable: true });
Object.defineProperty(globalThis, "window", { value: w, configurable: true, writable: true });
Object.assign(globalThis, { self: globalThis, devicePixelRatio: 1, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
w.matchMedia = () => ({ matches: false, addEventListener() {} });
const gl = makeContext(W, H);
const canvas = w.HTMLCanvasElement.prototype;
canvas.getContext = () => gl;
Object.defineProperty(canvas, "clientWidth", { get: () => W });
Object.defineProperty(canvas, "clientHeight", { get: () => H });
canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: H });

const html = fs.readFileSync(process.env.PAGE, "utf8");
const [, json, model] = html.match(/window\.CC_CASE=(.*?);window\.CC_MODEL="([^"]*)"/s);
export const c = JSON.parse(json.replace(/<\\\/script/g, "</script"));
const glb = Buffer.from(model, "base64");
export const root = w.document.getElementById("operation");
start(root, c, glb.length ? glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length) : null, process.env.OPS ? { ops: c.reference.slice(0, Number(process.env.OPS)), begun: true } : {});
await new Promise((r) => setTimeout(r, 400));

/** The view's own clock and drawing, by hand (laparoscopy/index.ts `probe`). */
export const view = () => probe.last;
let clock = 1000;
export const run = (seconds, dt = 1 / 15) => {
  for (let t = 0; t < seconds; t += dt) view().step(dt, (clock += dt * 1000));
};
export const pointer = (type, x, y, more = {}) => {
  const e = new w.MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, ...more });
  Object.assign(e, { pointerId: 1, pointerType: "mouse" });
  root.querySelector("canvas").dispatchEvent(e);
};
export const click = (selector) => {
  const e = root.querySelector(selector);
  if (!e) throw new Error(`no ${selector}`);
  e.click();
};
export const text = (selector) => root.querySelector(selector)?.textContent;
export const pixels = () => read(gl, W, H);
export const still = (file) => {
  view().draw();
  write(gl, W, H, file);
};
