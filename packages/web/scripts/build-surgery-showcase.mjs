#!/usr/bin/env node
/**
 * Build the stand-alone operation page (src/showcase) into one HTML file.
 *
 *   node packages/web/scripts/build-surgery-showcase.mjs --case <content dir>/cases/<id>/case.json \
 *     [--model <content dir>/assets/cases/<id>/anatomy.glb] --out /tmp/operation.html
 *
 * The case's procedure, its reference path and the few facts the page shows are embedded, with the organ
 * surfaces of the anatomy model (positions only — its ducts and vessels are drawn from the procedure and
 * never named in the page's picture). The case's own licence notes apply to what is embedded.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, "")] = process.argv[i + 1];
if (!args.case || !args.out) {
  console.error("usage: build-surgery-showcase.mjs --case case.json [--model anatomy.glb] --out file.html");
  process.exit(2);
}

/** The organ meshes of a GLB as a new GLB: float positions and indices, nothing else. */
function organsOnly(file, keep) {
  const b = fs.readFileSync(file);
  const n = b.readUInt32LE(12);
  const g = JSON.parse(b.subarray(20, 20 + n).toString("utf8"));
  const bin = b.subarray(20 + n + 8);
  const READ = { 5126: [4, "readFloatLE"], 5125: [4, "readUInt32LE"], 5123: [2, "readUInt16LE"], 5121: [1, "readUInt8"] };
  const read = (a, size) => {
    const acc = g.accessors[a], v = g.bufferViews[acc.bufferView];
    const [w, fn] = READ[acc.componentType];
    const stride = v.byteStride ?? w * size;
    const at = (v.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const out = new Array(acc.count * size);
    for (let i = 0; i < acc.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = bin[fn](at + i * stride + k * w);
    return out;
  };
  const parts = [], out = { asset: { version: "2.0", generator: "build-surgery-showcase" }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [] };
  let size = 0;
  const put = (buf, target) => {
    out.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: buf.length, target });
    const pad = (4 - (buf.length % 4)) % 4;
    parts.push(buf, Buffer.alloc(pad));
    size += buf.length + pad;
    return out.bufferViews.length - 1;
  };
  const visit = (i, group) => {
    const node = g.nodes[i];
    const mine = group ?? (keep.has(node.name) ? node.name : null); // parts go with the organ they belong to
    if (node.mesh !== undefined && mine) {
      if (node.matrix || node.translation || node.rotation || node.scale) throw new Error(`${node.name}: node transforms are not supported here`);
      for (const p of g.meshes[node.mesh].primitives) {
        const pos = read(p.attributes.POSITION, 3), ix = read(p.indices, 1);
        // weld, so the page carries each point once
        const seen = new Map(), xyz = [], map = [];
        for (let k = 0; k < pos.length; k += 3) {
          const key = `${pos[k].toFixed(6)},${pos[k + 1].toFixed(6)},${pos[k + 2].toFixed(6)}`;
          if (!seen.has(key)) {
            seen.set(key, xyz.length / 3);
            xyz.push(pos[k], pos[k + 1], pos[k + 2]);
          }
          map.push(seen.get(key));
        }
        const count = xyz.length / 3, short = count < 65536;
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        xyz.forEach((v, k) => ((lo[k % 3] = Math.min(lo[k % 3], v)), (hi[k % 3] = Math.max(hi[k % 3], v))));
        const f = new Float32Array(xyz), q = (short ? Uint16Array : Uint32Array).from(ix, (k) => map[k]);
        out.accessors.push({ bufferView: put(Buffer.from(f.buffer), 34962), componentType: 5126, count, type: "VEC3", min: [...new Float32Array(lo)], max: [...new Float32Array(hi)] });
        out.accessors.push({ bufferView: put(Buffer.from(q.buffer), 34963), componentType: short ? 5123 : 5125, count: q.length, type: "SCALAR" });
        const group = out.nodes.find((x) => x.name === mine) ?? (out.nodes.push({ name: mine, children: [] }), out.scenes[0].nodes.push(out.nodes.length - 1), out.nodes[out.nodes.length - 1]);
        out.meshes.push({ primitives: [{ attributes: { POSITION: out.accessors.length - 2 }, indices: out.accessors.length - 1 }] });
        out.nodes.push({ mesh: out.meshes.length - 1 });
        group.children.push(out.nodes.length - 1);
      }
    }
    for (const k of node.children ?? []) visit(k, mine);
  };
  for (const i of g.scenes[g.scene ?? 0].nodes) visit(i, null);
  out.buffers.push({ byteLength: size });
  let json = Buffer.from(JSON.stringify(out));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(20), mid = Buffer.alloc(8);
  head.write("glTF", 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + json.length + size, 8);
  head.writeUInt32LE(json.length, 12);
  head.write("JSON", 16);
  mid.writeUInt32LE(size, 0);
  mid.write("BIN\0", 4);
  return Buffer.concat([head, json, mid, ...parts]);
}

const c = JSON.parse(fs.readFileSync(args.case, "utf8"));
const { ProcedureDefinitionSchema } = await (async () => {
  const r = await build({ stdin: { contents: 'export { ProcedureDefinitionSchema } from "@clinicalcraft/core";', resolveDir: web }, bundle: true, write: false, format: "esm", platform: "node", conditions: ["source"], logLevel: "error" });
  return import(`data:text/javascript;base64,${Buffer.from(r.outputFiles[0].text).toString("base64")}`);
})();
const procedure = ProcedureDefinitionSchema.parse(c.procedure);
const page = {
  id: c.id,
  title: c.title,
  patient: { age: c.patient.age, name: c.patient.displayName, complaint: c.patient.chiefComplaint },
  citation: c.provenance.citation,
  disclaimer: c.disclaimer,
  procedure,
  reference: c.solution.filter((a) => a.type === "operate").map((a) => a.op),
  // an operation laid over the case says so on the page, with what it was built from
  ...(c.operationPattern ? { operationPattern: c.operationPattern } : {}),
};
const organs = new Set(procedure.anatomy.filter((s) => !["duct", "artery", "vein", "plate"].includes(s.kind)).map((s) => s.mesh ?? s.id));
for (const id of ["pancreas", "spleen"]) organs.delete(id);
const model = args.model ? organsOnly(args.model, organs).toString("base64") : "";
const js = await build({ entryPoints: [path.join(web, "src/showcase/main.ts")], bundle: true, write: false, format: "iife", target: "es2022", minify: true, conditions: ["source"], logLevel: "error", legalComments: "none" });
const css = ["src/styles/surgery.css", "src/showcase/showcase.css"].map((f) => fs.readFileSync(path.join(web, f), "utf8"));
// of the window's sheet the page needs only the hands' part
const hud = css[0].slice(css[0].indexOf("/* ---------------- the operator's hands"), css[0].indexOf(".lap-canvas {\n  touch-action"));
const safe = (s) => s.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${args.title ?? "Case 126 operation"}</title>
<meta name="claude:search" content="A playable laparoscopic gallbladder operation from ClinicalCraft, drawn in lifelike 3D. The player works the instruments with a mouse or finger: grasping, dissecting, clipping, cutting and bagging, then reads a review of what really happened. Also called a surgery simulator or laparoscopic cholecystectomy game.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&display=swap">
<style>
.lap-labels{position:absolute;inset:0;pointer-events:none;z-index:1}
${hud}${css[1]}</style>
</head>
<body>
<main id="operation" tabindex="-1"></main>
<!-- Organ surfaces: BodyParts3D, (c) The Database Center for Life Science, CC BY 4.0, mirrored and remeshed. three.js: MIT. -->
<script>window.CC_CASE=${safe(JSON.stringify(page))};window.CC_MODEL="${model}";</script>
<script>${safe(js.outputFiles[0].text)}</script>
</body>
</html>
`;
fs.writeFileSync(args.out, html);
console.log(`${args.out}: ${(html.length / 1e6).toFixed(2)} MB (model ${(model.length / 1e6).toFixed(2)}, code ${(js.outputFiles[0].text.length / 1e6).toFixed(2)})`);
