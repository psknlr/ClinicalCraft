/** A WebGL2 context without a browser (headless-gl under Xvfb), and PNG stills of it. */
import createGL from "gl";
import { PNG } from "pngjs";
import fs from "node:fs";

export function makeContext(w, h) {
  const gl = createGL(w, h, { createWebGL2Context: true, antialias: false, preserveDrawingBuffer: true });
  const get = gl.getParameter.bind(gl);
  gl.getParameter = (p) => (p === gl.VERSION ? "WebGL 2.0" : (get(p) ?? null));
  gl.getContextAttributes ??= () => ({ alpha: false });
  return gl;
}

/** The picture as RGBA rows, bottom row first. */
export function pixels(gl, w, h) {
  const b = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b);
  return b;
}

export function still(gl, w, h, file) {
  const b = pixels(gl, w, h);
  const p = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) Buffer.from(b.buffer, (h - 1 - y) * w * 4, w * 4).copy(p.data, y * w * 4);
  for (let i = 3; i < p.data.length; i += 4) p.data[i] = 255;
  fs.writeFileSync(file, PNG.sync.write(p));
}
