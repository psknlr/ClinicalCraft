#!/usr/bin/env node
/**
 * Pack the people of the bedside view (`packages/web/src/bedside`) into one file.
 *
 *   node scripts/people/build-human.mjs --data <makehuman checkout>/makehuman/data [--out packages/web/src/bedside/human.bin]
 *
 * The body, its shapes by age, sex and weight, the face's movements and the rig come from MakeHuman's graphical
 * assets (base mesh, targets, rig and weights), which their authors release under CC0 1.0
 * (github.com/makehumancommunity/makehuman, LICENSE.md section C and LICENSE.ASSETS.md). None of MakeHuman's
 * program code is used. Nothing drawn by the view shows an undressed person; the mesh's genital helper is left out.
 *
 * Layout: "CCH1", u32 header length, header (JSON), then little-endian sections, 4-byte aligned; gzip over all.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, "")] = process.argv[i + 1];
if (!args.data) {
  console.error("usage: build-human.mjs --data <makehuman checkout>/makehuman/data [--out file]");
  process.exit(2);
}
const out = path.resolve(root, args.out ?? "packages/web/src/bedside/human.bin");

/* ---------------- the mesh ---------------- */
const PARTS = { body: "body", "helper-tongue": "tongue", "helper-upper-teeth": "teeth", "helper-lower-teeth": "teeth", "helper-l-eye": "eyeL", "helper-r-eye": "eyeR" };
const V = [];
const faces = []; // [part, a, b, c, d]
let group = "";
for (const line of fs.readFileSync(path.join(args.data, "3dobjs/base.obj"), "utf8").split("\n")) {
  if (line.startsWith("v ")) V.push(line.split(/\s+/).slice(1, 4).map(Number));
  else if (line.startsWith("g ")) group = line.slice(2).trim();
  else if (line.startsWith("f ") && PARTS[group]) {
    const v = line.trim().split(/\s+/).slice(1).map((p) => Number(p.split("/")[0]) - 1);
    faces.push([PARTS[group], v[0], v[1], v[2], v[3] ?? v[2]]);
  }
}
const used = new Map();
const order = ["body", "tongue", "teeth", "eyeL", "eyeR"];
const parts = [];
const quads = [];
for (const part of order) {
  const first = used.size, q0 = quads.length / 4;
  for (const f of faces) {
    if (f[0] !== part) continue;
    for (const v of f.slice(1)) {
      if (!used.has(v)) used.set(v, used.size);
      quads.push(used.get(v));
    }
  }
  parts.push({ name: part, vertices: [first, used.size - first], quads: [q0, quads.length / 4 - q0] });
}

/* ---------------- the rig ---------------- */
const skel = JSON.parse(fs.readFileSync(path.join(args.data, "rigs/default.mhskel"), "utf8"));
const weights = JSON.parse(fs.readFileSync(path.join(args.data, "rigs/default_weights.mhw"), "utf8")).weights;
// the face moves by shapes, not by bones: its bones hand their weight to the nearest one that is kept
const KEEP = /^(root|spine0\d|neck0\d|head|jaw|eye\.[LR]|clavicle|shoulder01|upperarm0\d|lowerarm0\d|wrist|metacarpal|finger|pelvis|upperleg0\d|lowerleg0\d|foot|toe1-1)/;
const kept = [];
const place = (name) => {
  if (kept.some((b) => b.name === name)) return;
  const b = skel.bones[name];
  let parent = b.parent;
  while (parent && !KEEP.test(parent)) parent = skel.bones[parent].parent;
  if (parent) place(parent);
  kept.push({ name, parent: parent ?? null });
};
for (const name of Object.keys(skel.bones)) if (KEEP.test(name)) place(name);
const index = new Map(kept.map((b, i) => [b.name, i]));
const homeOf = (name) => {
  let n = name;
  while (n && !index.has(n)) n = skel.bones[n].parent;
  return index.get(n) ?? 0;
};
// joints are the middle of clusters of the mesh's vertices, which the shapes move too: kept beside the mesh
const jointIds = [];
const joint = (key) => {
  const at = jointIds.length;
  jointIds.push(skel.joints[key]);
  return at;
};
for (const b of kept) {
  b.head = joint(skel.bones[b.name].head);
  b.tail = joint(skel.bones[b.name].tail);
}
const per = new Map();
for (const [bone, list] of Object.entries(weights)) {
  const at = homeOf(bone);
  for (const [v, w] of list) {
    const k = used.get(v);
    if (k === undefined) continue;
    const m = per.get(k) ?? per.set(k, new Map()).get(k);
    m.set(at, (m.get(at) ?? 0) + w);
  }
}
const n = used.size;
const boneIx = new Uint8Array(n * 4), boneW = new Uint8Array(n * 4);
for (let i = 0; i < n; i++) {
  const top = [...(per.get(i) ?? new Map([[index.get("head"), 1]]))].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, x) => s + x[1], 0) || 1;
  let left = 255;
  top.forEach(([b, w], k) => {
    const q = k === top.length - 1 ? left : Math.min(left, Math.round((w / sum) * 255));
    boneIx[i * 4 + k] = b;
    boneW[i * 4 + k] = q;
    left -= q;
  });
}

/* ---------------- the shapes ---------------- */
const T = [];
const target = (name, file) => {
  const full = path.join(args.data, "targets", file);
  if (!fs.existsSync(full)) throw new Error(`no target ${file}`);
  const d = new Map();
  for (const line of fs.readFileSync(full, "utf8").split("\n")) {
    if (!line || line[0] === "#") continue;
    const [i, x, y, z] = line.trim().split(/\s+/).map(Number);
    d.set(i, [x, y, z]);
  }
  T.push({ name, d });
};
const AGES = ["baby", "child", "young", "old"];
for (const sex of ["female", "male"])
  for (const age of AGES) {
    target(`face:${sex}-${age}`, `macrodetails/asian-${sex}-${age}.target`);
    target(`face2:${sex}-${age}`, `macrodetails/caucasian-${sex}-${age}.target`);
    for (const w of ["min", "average", "max"]) target(`body:${sex}-${age}-${w}`, `macrodetails/universal-${sex}-${age}-averagemuscle-${w}weight.target`);
    target(`thin:${sex}-${age}`, `macrodetails/universal-${sex}-${age}-minmuscle-minweight.target`);
  }
const FACE = {
  "head-oval": "head/head-oval", "head-round": "head/head-round", "head-square": "head/head-square", "head-long": "head/head-rectangular", "head-heart": "head/head-invertedtriangular", "head-fat+": "head/head-fat-incr", "head-fat-": "head/head-fat-decr",
  "nose-wide": "nose/nose-scale-horiz-incr", "nose-narrow": "nose/nose-scale-horiz-decr", "nose-long": "nose/nose-scale-vert-incr", "nose-short": "nose/nose-scale-vert-decr", "nose-hump": "nose/nose-hump-incr", "nose-up": "nose/nose-point-up",
  "mouth-wide": "mouth/mouth-scale-horiz-incr", "mouth-small": "mouth/mouth-scale-horiz-decr", "lip-full": "mouth/mouth-lowerlip-volume-incr", "lip-thin": "mouth/mouth-lowerlip-volume-decr", "laugh-lines": "mouth/mouth-laugh-lines-in",
  "chin-wide": "chin/chin-width-incr", "chin-narrow": "chin/chin-width-decr", "chin-long": "chin/chin-height-incr", "jaw-wide": "chin/chin-bones-incr", "brow-low": "eyebrows/eyebrows-trans-down", "brow-heavy": "eyebrows/eyebrows-trans-forward",
  "upperlip-full": "mouth/mouth-upperlip-volume-incr", "upperlip-thin": "mouth/mouth-upperlip-volume-decr", "mouth-low": "mouth/mouth-scale-vert-decr", "mouth-tall": "mouth/mouth-scale-vert-incr", "mouth-up": "mouth/mouth-trans-up", "mouth-down": "mouth/mouth-trans-down", "corners-up": "mouth/mouth-angles-up", "corners-down": "mouth/mouth-angles-down", "bow": "mouth/mouth-cupidsbow-incr",
  "nose-base-up": "nose/nose-base-up", "nose-base-down": "nose/nose-base-down", "nose-tip-wide": "nose/nose-point-width-incr", "nose-tip-narrow": "nose/nose-point-width-decr", "nose-flare": "nose/nose-flaring-incr", "nose-deep": "nose/nose-scale-depth-incr", "nose-flat": "nose/nose-scale-depth-decr", "nose-bridge": "nose/nose-width1-incr", "nose-bridge-narrow": "nose/nose-width1-decr", "nose-low": "nose/nose-trans-down", "nose-high": "nose/nose-trans-up",
  "chin-short": "chin/chin-height-decr", "chin-out": "chin/chin-prominent-incr", "chin-in": "chin/chin-prominent-decr", "jaw-narrow": "chin/chin-bones-decr", "jaw-low": "chin/chin-jaw-drop-incr",
  "forehead-low": "forehead/forehead-scale-vert-decr", "forehead-high": "forehead/forehead-scale-vert-incr", "temple-in": "forehead/forehead-temple-decr", "temple-out": "forehead/forehead-temple-incr", "brow-back": "eyebrows/eyebrows-trans-backward", "brow-up": "eyebrows/eyebrows-trans-up", pregnant: "stomach/stomach-pregnant-incr", "belly+": "stomach/stomach-tone-decr", "neck-double": "neck/neck-double-incr",
};
for (const [k, f] of Object.entries(FACE)) target(`trait:${k}`, `${f}.target`);
for (const k of ["cheek-volume-incr", "cheek-volume-decr", "cheek-bones-incr", "cheek-inner-decr", "cheek-inner-incr"]) for (const s of "lr") target(`trait:${s}-${k}`, `cheek/${s}-${k}.target`);
for (const k of ["eye-bag-incr", "eye-scale-incr", "eye-scale-decr", "eye-eyefold-down", "eye-height2-decr", "eye-height2-incr", "eye-corner2-up", "eye-corner2-down", "eye-trans-in", "eye-trans-out", "eye-epicanthus-in", "eye-epicanthus-out", "eye-eyefold-up", "eye-eyefold-convex", "eye-eyefold-concave", "eye-push1-in", "eye-push1-out"]) for (const s of "lr") target(`trait:${s}-${k}`, `eyes/${s}-${k}.target`);
for (const f of fs.readdirSync(path.join(args.data, "targets/expression/units/asian")).sort()) if (f.endsWith(".target")) target(`move:${f.slice(0, -7)}`, `expression/units/asian/${f}`);

/* ---------------- write ---------------- */
const chunks = [];
let size = 0;
const put = (typed) => {
  const b = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
  const pad = (4 - (b.length % 4)) % 4;
  const at = size;
  chunks.push(b, Buffer.alloc(pad));
  size += b.length + pad;
  return at;
};
const ids = [...used.keys()];
const base = new Float32Array(n * 3);
ids.forEach((v, i) => base.set(V[v], i * 3));
const mean = (cluster, at) => cluster.reduce((s, v) => at(v).map((x, k) => s[k] + x / cluster.length), [0, 0, 0]);
const joints = Float32Array.from(jointIds.flatMap((c) => mean(c, (v) => V[v])));
const header = { source: "MakeHuman base mesh, targets and rig (CC0 1.0), makehumancommunity.org", unit: 0.1, vertices: n, parts, bones: kept, base: put(base), quads: put(Uint16Array.from(quads)), joints: put(joints), boneIndex: put(boneIx), boneWeight: put(boneW), targets: [] };
for (const { name, d } of T) {
  const moved = ids.map((v, i) => [i, d.get(v)]).filter(([, x]) => x && Math.max(...x.map(Math.abs)) > 4e-4);
  const j = jointIds.map((c) => mean(c, (v) => d.get(v) ?? [0, 0, 0]));
  if (!moved.length && j.flat().every((x) => Math.abs(x) < 1e-4)) continue;
  const top = Math.max(1e-6, ...moved.map(([, x]) => Math.max(...x.map(Math.abs))), ...j.flat().map(Math.abs));
  const dense = moved.length > n * 0.6;
  const q = (x) => Math.round((x / top) * 32767);
  const delta = new Int16Array((dense ? n : moved.length) * 3);
  moved.forEach(([i, x], k) => x.forEach((c, a) => (delta[(dense ? i : k) * 3 + a] = q(c))));
  header.targets.push({ name, scale: top / 32767, count: dense ? n : moved.length, ...(dense ? {} : { index: put(Uint16Array.from(moved, ([i]) => i)) }), delta: put(delta), joints: put(Int16Array.from(j.flat(), q)) });
}
const h = Buffer.from(JSON.stringify(header));
const head = Buffer.alloc(8);
head.write("CCH1", 0);
const padded = Buffer.concat([h, Buffer.alloc((4 - (h.length % 4)) % 4, 0x20)]);
head.writeUInt32LE(padded.length, 4);
const raw = Buffer.concat([head, padded, ...chunks]);
const gz = zlib.gzipSync(raw, { level: 9 });
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, gz);
console.log(`${path.relative(root, out)}: ${n} vertices, ${quads.length / 4} quads, ${kept.length} bones, ${header.targets.length} shapes, ${(raw.length / 1e6).toFixed(2)} MB raw, ${(gz.length / 1e6).toFixed(2)} MB packed`);
