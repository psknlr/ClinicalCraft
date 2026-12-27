/** What the hands do in the film: clicks and pointer moves only, nothing the page could not be asked by a person. */
// @ts-nocheck -- run by esbuild only, like page.ts
export async function play(f: any) {
  const { W, H, S, click, mark, wait, move, press, lift, stage, away, back, tool, zoom, find, onTube, root, w, D } = f;
  const at = (id: string) => (h: any) => D().regionOf(h) === id;
  const sweep = async (c: number[], rx: number, ry: number, until: () => boolean, max: number) => {
    await move(c[0] - rx, c[1] - ry * 0.6, 0.9);
    press();
    const t0 = f.t;
    let k = 0;
    const row = [-0.7, 0.1, 0.8, 0.45, -0.3, -0.8, 0.55];
    while (!until() && f.t - t0 < max) {
      const s = k % 2 ? -1 : 1;
      await move(c[0] + s * rx * (0.8 + 0.2 * Math.sin(k * 2.3)), c[1] + ry * row[k % 7], 0.5, 0.05 * s);
      k++;
    }
    lift();
    mark("swept", { sec: +(f.t - t0).toFixed(1), s: stage(), tip: f.field() });
  };
  const name = (h: string, as: string) => {
    const b = [...root.querySelectorAll(".lap-label")].find((e: any) => e.textContent === h) as any;
    b.click();
    const s = root.querySelector("#name");
    s.value = as;
    s.dispatchEvent(new w.Event("change", { bubbles: true }));
    click("#record-name");
  };
  const spot = (h: string, u0: number) => {
    let best: any = null,
      q = 1e9;
    for (let u = 0.08; u < 0.95; u += 0.02) {
      const p = onTube(h, u);
      if (!p) continue;
      let ok = 0;
      for (const [a, b] of [
        [0, 0],
        [7, 0],
        [-7, 0],
        [0, 7],
        [0, -7],
      ])
        ok += D().hitAt(p[0] + a * S, p[1] + b * S)?.target.handle === h ? 1 : 0;
      const c = Math.abs(u - u0) + (5 - ok) * 0.25 + (ok < 2 ? 9 : 0);
      if (c < q) {
        q = c;
        best = u;
      }
    }
    mark("spot " + h, { u: best, q: +q.toFixed(2) });
    return best;
  };
  // hold on a tube: come down to it, hold, let go, lift off
  const hold = async (h: string, u: number, s: number, o: { from?: [number, number]; in?: number } = {}) => {
    const d = o.from ?? [-16, -52];
    u = spot(h, u);
    let p = onTube(h, u);
    await move(p[0] + d[0] * S, p[1] + d[1] * S, o.in ?? 0.7);
    p = onTube(h, u);
    await move(p[0], p[1], 0.35);
    press();
    const c0 = f.t,
      snd = root.querySelector(".hud-tool.on")?.dataset.tool;
    await wait(s);
    lift();
    mark("cue", { s: snd === "clip-applier" ? "clip" : snd === "scissors" ? "cut" : "none", at: c0 + (snd === "clip-applier" ? 0.35 : 0.4) });
    mark("hold " + h, { s: stage(), tip: f.field() });
  };
  const off = async (dx = 40, dy = 70, s = 0.45) => move(f.px + dx * S, f.py + dy * S, s);

  click("#start");
  mark("begin");
  await wait(4);
  mark("expose");
  click('[data-hand="B"]');
  const n = find((h: any) => h.target.id === "gallbladder-infundibulum");
  await move(n[0] - 6 * S, n[1] - 60 * S, 1.1);
  await move(n[0] + 8 * S, n[1] + 8 * S, 0.6);
  press();
  mark("cue", { s: "grasp", at: f.t });
  await wait(0.25);
  await move(f.px + 165 * S, f.py + 48 * S, 1.9, 0.03);
  await wait(0.4);
  lift();
  mark("held", { s: stage() });
  await wait(0.8);
  click('[data-hand="C"]');
  mark("triangle", { s: stage() });
  back(W * 0.8, H * 0.62);
  await sweep([W * 0.46, H * 0.52], W * 0.075, H * 0.11, () => stage() !== "Clear the triangle", 16);
  await off(120, 40, 0.6);
  mark("plate", { s: stage() });
  const pl = find(at("cystic-plate"));
  mark("plate at", { p: pl && [pl[0] / W, pl[1] / H] });
  await sweep(pl, W * 0.035, H * 0.045, () => stage() !== "Lift the neck off the liver", 9);
  await off(90, 60, 0.6);
  await wait(0.5);
  mark("free", { s: stage() });
  await zoom(1, 0.15);
  await hold("T2", 0.5, 1.35);
  await off(10, 60);
  await hold("T3", 0.4, 1.35);
  await off(40, 80);
  // name them, record the pause
  away();
  mark("name", { s: stage() });
  await wait(0.6);
  f.name(true);
  name("T2", "cystic-duct");
  mark("named T2");
  await wait(1.5);
  name("T3", "cystic-artery");
  mark("named T3");
  await wait(1.6);
  mark("pause", { s: stage() });
  await wait(0.8);
  let i = 0;
  for (const b of root.querySelectorAll(".card input[type=checkbox]") as any) {
    b.checked = true;
    b.dispatchEvent(new w.Event("change", { bubbles: true }));
    mark("check", { i: i++ });
    await wait(1);
  }
  const q = root.querySelector(".card input[type=number]");
  q.value = "2";
  q.dispatchEvent(new w.Event("input", { bubbles: true }));
  mark("check", { i });
  await wait(1);
  click("#record-pause");
  mark("paused", { s: stage() });
  await wait(1.6);
  f.name(false);
  mark("clip", { s: stage() });
  await tool("clip-applier");
  back(W * 0.8, H * 0.66);
  for (const [h, k] of [
    ["T2", 3],
    ["T3", 2],
  ] as any)
    for (let c = 0; c < k; c++) {
      await hold(h, [0.5, 0.62, 0.38][c] ?? 0.5, 0.6, { in: c ? 0.35 : 0.9 });
      await off(-10, -50, 0.3);
    }
  await off(80, 60);
  mark("divide", { s: stage() });
  await tool("scissors");
  back(W * 0.8, H * 0.66);
  await hold("T2", 0.5, 0.65, { in: 1 });
  await wait(0.5);
  await off(30, 60);
  await hold("T3", 0.45, 0.65);
  await wait(0.5);
  await off(90, 60);
  await wait(0.3);
  mark("bed", { s: stage() });
  await zoom(-1, 0.12);
  await tool("hook", 0.5);
  click('[data-hand="B"]');
  const g = find((h: any) => /^gallbladder/.test(h.target.id ?? ""), [0.45, 0.2, 0.75, 0.8]);
  mark("regrasp", { g: [g[0] / W, g[1] / H] });
  back(g[0] - 20 * S, g[1] - 140 * S);
  await move(g[0], g[1], 0.8);
  press();
  mark("cue", { s: "grasp", at: f.t });
  await wait(0.25);
  await move(f.px + 30 * S, f.py - 190 * S, 1.7, 0.03);
  await wait(0.4);
  lift();
  mark("up", { s: stage() });
  await wait(0.5);
  click('[data-hand="C"]');
  const b = find((h: any) => at("gallbladder-bed")(h) && h.target.id === "liver", [0.54, 0.42, 0.78, 0.64]);
  mark("bed at", { b: b && [b[0] / W, b[1] / H] });
  back(W * 0.85, H * 0.7);
  await sweep(b, W * 0.085, H * 0.05, () => stage() !== "Take it off the liver", 16);
  await off(80, 80);
  mark("look", { s: stage() });
  away();
  await wait(2.4);
  mark("bag", { s: stage() });
  await tool("retrieval-bag", 0.8);
  const s = find((h: any) => /^gallbladder/.test(h.target.id ?? ""));
  back(W * 0.85, H * 0.7);
  await move(s[0], s[1], 1.1);
  press();
  await wait(0.9);
  lift();
  mark("bagged", { s: stage() });
  await wait(1.4);
  mark("out");
  click('[data-hud="extract"]');
  mark("extracted", { s: stage() });
  away();
  await wait(1.3);
  mark("inspect");
  await zoom(3, 0.3);
  await wait(2.2);
  mark("close");
  await wait(0.6);
  click("#finish");
  mark("review", { txt: root.querySelector(".veil")?.textContent });
  await wait(0.2);
}
