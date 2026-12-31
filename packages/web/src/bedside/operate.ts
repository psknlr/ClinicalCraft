/**
 * The operation at the bedside page (docs/PROCEDURE.md): the field drawn as the operator sees it, and the moves
 * open to them now as one list — take an instrument, hold something up, work a plane, document the view, take the
 * specimen out, close. Every move goes to the case engine, which decides; a refused move shows its reason.
 *
 * The list is the same whatever drives it: a pointer, a finger, or a game controller (pad.ts) that moves the
 * highlight and presses. Each move belongs to one hand, so two players can share the operation, each on their own.
 */
import {
  observeField,
  procedureFor,
  procedureStateOf,
  t,
  type CaseDefinition,
  type ClinicalAction,
  type FieldView,
  type InstrumentId,
  type LocalizedText,
  type ProcedureDefinition,
  type ProcedureOp,
  type SessionState,
} from "@clinicalcraft/core";
import { createLaparoscope } from "../laparoscopy/index.js";
import { lapScene } from "../ui/panels/surgery-scene.js";
import { getLocale } from "../i18n/index.js";
import { h, mount } from "../ui/dom.js";
import { say, OP, TEXT } from "./text.js";
import { padsAllowed, watchPads, type PadRead, type PadWatch, type Player } from "./pad.js";
import type { LaparoscopeApi } from "../contracts.js";

export interface OperateHost {
  c: CaseDefinition;
  state(): SessionState;
  act(a: ClinicalAction): { ok: true } | { ok: false; message: string };
  reducedMotion(): boolean;
  /** Back to the bedside. */
  close(): void;
}

/** One move the operator can make now: which hand it belongs to, what it says, and what it sends. */
export interface Move {
  id: string;
  /** The station it is done with (null: it belongs to the operation, not to a hand). */
  station: string | null;
  text: string;
  op: ProcedureOp;
  /** A move that cannot be taken back. */
  heavy?: boolean;
}

export interface Operate {
  refresh(): void;
  /** The moves open now for a seat, in the order they are drawn. */
  moves(player?: Player): Move[];
  /** Move the highlight (a controller) and press it. */
  highlight(by: number, player?: Player): void;
  press(player?: Player): void;
  /** The hand this seat works (null: every hand). */
  focus(station: string | null, player?: Player): void;
  /** Work the next or the previous hand at this seat. */
  turn(by: number, player?: Player): void;
  /** How many seats are being played, from the controllers plugged in. */
  seats(): number;
  dispose(): void;
}

const DIRS = ["anterior", "cephalad", "caudal", "patient-left", "patient-right", "posterior"] as const;

/** The moves the field offers now. Pure: what it lists, the engine still decides. */
export function movesFor(def: ProcedureDefinition, v: FieldView, tx: (x: LocalizedText) => string): Move[] {
  const out: Move[] = [];
  const add = (id: string, station: string | null, text: string, op: ProcedureOp, heavy?: boolean) => out.push({ id, station, text, op, ...(heavy ? { heavy } : {}) });
  if (!v.plan) {
    for (const p of def.portPlans) add(`plan-${p.id}`, null, `${say(OP.plan)}: ${tx(p.name)}`, { op: "plan-ports", plan: p.id });
    return out;
  }
  const held = new Map(v.ports.map((p) => [p.port, p.instrument]));
  for (const p of v.ports) {
    const station = def.portSites.find((s) => s.id === p.port);
    const where = station ? tx(station.name) : p.port;
    if (p.instrument) add(`down-${p.port}`, p.port, say(OP.putDown, { what: say(OP.instrument[p.instrument] ?? OP.instrumentOther), where }), { op: "withdraw", port: p.port });
    else for (const i of def.instruments) add(`take-${p.port}-${i.id}`, p.port, say(OP.take, { what: say(OP.instrument[i.id] ?? OP.instrumentOther), where }), { op: "insert", port: p.port, instrument: i.id });
  }
  for (const p of v.ports) {
    const ins = held.get(p.port);
    if (!ins) continue;
    const can = OPS_OF[ins] ?? [];
    if (can.includes("retract")) {
      for (const o of v.organs)
        for (const d of DIRS.slice(0, 3)) add(`pull-${p.port}-${o.id}-${d}`, p.port, say(OP.pull, { what: tx(o.name), way: say(OP.dir[d]) }), { op: "retract", port: p.port, structure: o.id, direction: [d], force: "gentle" });
    }
    if (can.includes("dissect")) {
      for (const r of v.regions)
        if (r.dissection !== "cleared") add(`work-${p.port}-${r.id}`, p.port, say(OP.work, { what: tx(r.name) }), { op: "dissect", port: p.port, region: r.id, energy: ENERGY.has(ins) });
    }
    if (can.includes("clip")) for (const tb of v.tubes) if (!tb.divided) add(`clip-${p.port}-${tb.handle}`, p.port, say(OP.clip, { what: tb.handle }), { op: "clip", port: p.port, handle: tb.handle, count: 2 }, true);
    if (can.includes("divide")) for (const tb of v.tubes) if (!tb.divided) add(`cut-${p.port}-${tb.handle}`, p.port, say(OP.cut, { what: tb.handle }), { op: "divide", port: p.port, handle: tb.handle }, true);
    if (can.includes("isolate")) for (const tb of v.tubes) if (!tb.isolated) add(`free-${p.port}-${tb.handle}`, p.port, say(OP.free, { what: tb.handle }), { op: "isolate", port: p.port, handle: tb.handle });
    if (can.includes("suction")) add(`suck-${p.port}`, p.port, say(OP.suck), { op: "suction", port: p.port });
    if (can.includes("bag") && v.specimen !== "extracted") add(`bag-${p.port}`, p.port, say(OP.bag), { op: "bag", port: p.port });
  }
  for (const view of def.views)
    if (!v.closed) add(`pause-${view.id}`, null, say(OP.pause, { what: tx(view.name) }), { op: "safety-pause", view: view.id, claims: Object.fromEntries(view.criteria.map((cr) => [cr.id, true])) });
  if (v.specimen === "bagged") add("out", null, say(OP.out), { op: "extract", port: v.ports.find((p) => p.role !== "camera")?.port ?? def.portSites[0]!.id }, true);
  if (!v.closed) add("look", null, say(OP.look), { op: "inspect" });
  if (!v.closed && v.specimen === "extracted") add("close", null, say(OP.closeUp), { op: "close" }, true);
  return out;
}

/** What each instrument can do, as the engine has it (kept here so the list needs no engine internals). */
const OPS_OF: Partial<Record<InstrumentId, string[]>> = {
  scalpel: ["dissect", "divide"],
  forceps: ["retract"],
  retractor: ["retract"],
  diathermy: ["dissect", "isolate", "coagulate", "divide"],
  grasper: ["retract"],
  maryland: ["retract", "dissect", "isolate", "coagulate"],
  hook: ["dissect", "isolate", "coagulate"],
  scissors: ["dissect", "divide"],
  "clip-applier": ["clip"],
  suction: ["suction", "irrigate"],
  "retrieval-bag": ["bag"],
};
const ENERGY = new Set<InstrumentId>(["hook", "maryland", "diathermy"]);

export function createOperate(root: HTMLElement, host: OperateHost): Operate {
  const def = procedureFor(host.c, host.state());
  const tx = (x: LocalizedText): string => t(x, getLocale());
  const canvas = h("canvas", { class: "op-canvas", "aria-label": say(TEXT.operation) });
  const labels = h("div", { class: "op-labels" });
  const list = h("div", { class: "op-moves", role: "listbox" });
  const said = h("p", { class: "op-said", role: "status", "aria-live": "polite" });
  const legend = h("div", { class: "op-legend" });
  const head = h("div", { class: "op-head" });
  let lap: LaparoscopeApi | null = null, line = "", pads: PadRead[] = [], watch: PadWatch | null = null;
  /** One seat for each player: the hand it works and the move it is on. */
  const seat: { station: string | null; at: number; shown: Move[] }[] = [
    { station: null, at: 0, shown: [] },
    { station: null, at: 0, shown: [] },
  ];
  const stations = (): string[] => (def ? def.portSites.map((p) => p.id) : []);
  const players = (): number => (pads.length > 1 ? 2 : 1);
  mount(root, h("div", { class: "op" }, h("div", { class: "op-field" }, canvas, labels, head), h("div", { class: "op-side" }, said, list, legend)));
  try {
    lap = createLaparoscope({
      canvas: canvas as HTMLCanvasElement,
      labels,
      modelUrl: null,
      reducedMotion: host.reducedMotion,
      onPick: () => {},
      labelTitle: (handle) => handle,
      quality: "low",
    });
  } catch {
    lap = null;
  }

  const field = (): { v: FieldView; state: ReturnType<typeof procedureStateOf> } => {
    const state = procedureStateOf(host.state());
    return { v: observeField(def!, state, def!.approach === "open" ? "open" : "scope"), state };
  };

  const paint = (): void => {
    if (!def) return;
    const { v, state } = field();
    const all = movesFor(def, v, tx);
    const n = players();
    if (n === 2 && seat[0]!.station === null && seat[1]!.station === null) {
      // two controllers: the first takes the surgeon's working hand, the second the other hand
      const working = v.ports.filter((p) => p.role !== "camera").map((p) => p.port);
      seat[0]!.station = working[0] ?? null;
      seat[1]!.station = working[1] ?? working[0] ?? null;
    }
    for (const [i, st] of seat.entries()) {
      if (i >= n) {
        st.shown = [];
        continue;
      }
      st.shown = all.filter((m) => (st.station === null ? true : m.station === st.station || (m.station === null && i === 0)));
      if (st.at >= st.shown.length) st.at = Math.max(0, st.shown.length - 1);
    }
    said.textContent = line || `${tx(def.name)} · ${v.regions.map((r) => `${tx(r.name)}: ${say(OP.state[r.dissection])}`).join(" · ")}`;
    mount(
      head,
      h("div", { class: "op-row" },
        h("strong", null, tx(def.name)),
        h("button", { type: "button", onclick: host.close }, say(TEXT.close)),
      ),
    );
    const nameOf = (id: string | null): string => {
      const site = id ? def.portSites.find((p) => p.id === id) : null;
      return site ? tx(site.name) : say(OP.everyHand);
    };
    mount(
      list,
      Array.from({ length: n }, (_, i) => {
        const st = seat[i]!;
        return h(
          "div",
          { class: "op-seat", dataset: { seat: String(i + 1) } },
          n > 1 ? h("div", { class: "op-seat-head" }, h("strong", null, say(OP.player, { n: i + 1 })), h("button", { type: "button", onclick: () => turn(1, i as Player) }, nameOf(st.station))) : null,
          st.shown.length
            ? st.shown.map((m, k) =>
                h("button", { type: "button", class: ["op-move", m.heavy ? "heavy" : "", k === st.at ? "on" : ""], role: "option", "aria-selected": String(k === st.at), onclick: () => { st.at = k; press(i as Player); } }, m.text),
              )
            : h("p", { class: "op-none" }, say(OP.nothing)),
        );
      }),
    );
    mount(legend, padLegend(pads, n));
    if (lap) lap.update(lapScene(def, state, v));
  };

  const press = (player: Player = 0): void => {
    const st = seat[player] ?? seat[0]!;
    const m = st.shown[st.at];
    if (!m) return;
    const r = host.act({ type: "operate", op: m.op });
    line = r.ok ? "" : r.message;
    paint();
  };

  const turn = (by: number, player: Player = 0): void => {
    const st = seat[player] ?? seat[0]!;
    const all = [null, ...stations()];
    const now = all.indexOf(st.station);
    st.station = all[(now + by + all.length) % all.length] ?? null;
    st.at = 0;
    paint();
  };

  /** What the buttons do, and who holds what. */
  const padLegend = (now: PadRead[], n: number): ReturnType<typeof h> => {
    if (!padsAllowed()) return h("p", { class: "op-pads" }, say(OP.padsBlocked));
    if (!now.length) return h("p", { class: "op-pads" }, say(OP.padsNone));
    return h(
      "p",
      { class: "op-pads" },
      say(n > 1 ? OP.padsTwo : OP.padsOne),
      " · ",
      say(OP.padKeys),
    );
  };

  watch = watchPads({
    move: (by, player) => {
      const st = seat[player] ?? seat[0]!;
      if (!st.shown.length) return;
      st.at = (st.at + by + st.shown.length) % st.shown.length;
      paint();
    },
    press: (player) => press(player),
    back: () => host.close(),
    hand: (by, player) => turn(by, player),
    changed: (now) => {
      pads = now;
      paint();
    },
  });

  paint();
  return {
    refresh: paint,
    moves: (player = 0) => (seat[player] ?? seat[0]!).shown,
    highlight: (by, player = 0) => {
      const st = seat[player] ?? seat[0]!;
      if (!st.shown.length) return;
      st.at = (st.at + by + st.shown.length) % st.shown.length;
      paint();
    },
    press,
    focus: (station, player = 0) => {
      const st = seat[player] ?? seat[0]!;
      st.station = station;
      st.at = 0;
      paint();
    },
    turn,
    seats: players,
    dispose: () => {
      watch?.stop();
      watch = null;
      lap?.dispose();
      lap = null;
    },
  };
}
