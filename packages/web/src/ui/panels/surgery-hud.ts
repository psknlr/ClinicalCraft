/**
 * The operator's hands on the laparoscopic screen: which hand works, the instrument tray, energy, the scope,
 * and beside the pointer what the instrument would do there — with the force of a pull as it is drawn. It
 * offers and submits; the engine decides (docs/PROCEDURE.md). Everything here has a counterpart among the
 * window's controls, which stay the way in by keyboard and screen reader.
 */
import type { FieldView, InstrumentId, ProcedureDefinition, ProcedureOp } from "@clinicalcraft/core";
import type { LapGesture, LapHands, LapHandState, LaparoscopeApi } from "../../contracts.js";
import { grasps } from "../../laparoscopy/hands.js";
import { ct, tr } from "../../i18n/index.js";
import { h, mount } from "../dom.js";
import { activePort, ENERGY_INSTRUMENTS, gestureOp, label } from "./surgery-controls.js";

export interface SurgeryHudHost {
  def: ProcedureDefinition;
  field(): FieldView | null;
  /** Submit a step (the learner's action path); false when it was not taken up. */
  send(op: ProcedureOp): boolean;
  lap(): LaparoscopeApi | null;
  /** The port in hand changed (the window's own controls follow). */
  onPort?(port: string): void;
  sound: { on(): boolean; toggle(): void };
  /** Show or hide the full controls (absent: no such button). */
  controls?: { shown(): boolean; toggle(): void };
}

/** Outlines of the working ends, drawn for this tray. */
const ICONS: Record<InstrumentId, string> = {
  scalpel: '<path d="M3 16h13"/><path d="M16 16l13-5v10z"/>',
  forceps: '<path d="M5 6l11 10 11-10"/><path d="M5 26l11-10 11 10"/>',
  retractor: '<path d="M16 3v16"/><path d="M8 19c0 5 3 8 8 8s8-3 8-8"/><path d="M8 19h16"/>',
  diathermy: '<path d="M3 16h17"/><path d="M20 16l6-4-2 4 5 4-9 0z"/>',
  "needle-holder": '<path d="M4 8l12 8-12 8"/><path d="M16 16h7"/><path d="M23 16c3-3 6-3 6 0s-3 3-6 0z"/>',
  laparoscope: '<circle cx="16" cy="16" r="9"/><circle cx="16" cy="16" r="3.5"/>',
  grasper: '<path d="M3 16h11"/><path d="M14 16c5-5 9-5 14-4.500M14 16c5 5 9 5 14 4.5"/><path d="M19 12.500v1.500M23 11.900v1.600M19 19.500V18M23 20.100v-1.6"/>',
  maryland: '<path d="M3 16h11"/><path d="M14 16c5-6 10-8 15-6-5 0-8 3-10 6"/><path d="M14 16c5 4 10 3 15-6"/>',
  hook: '<path d="M3 13h20c4 0 5 2 5 6v4"/>',
  scissors: '<path d="M3 16h12"/><path d="M15 16l14-6-9 6 9 6z"/>',
  "clip-applier": '<path d="M3 16h12"/><path d="M15 16l5-4h8M15 16l5 4h8"/><path d="M25 14.500h4M25 17.500h4M29 14.500v3"/>',
  suction: '<path d="M3 13.500h24v5H3z"/><circle cx="22" cy="16" r=".8"/><circle cx="18" cy="16" r=".8"/>',
  "retrieval-bag": '<path d="M3 9h9"/><ellipse cx="20" cy="9" rx="8" ry="2.5"/><path d="M12 9c0 9 3 16 8 16s8-7 8-16"/>',
  cholangiocatheter: '<path d="M3 16h12c5 0 6-4 13-4"/><circle cx="28.5" cy="12" r="1"/>',
  "lap-us": '<path d="M3 16h8"/><rect x="11" y="12.5" width="17" height="7" rx="3.5"/><path d="M14 22.500h11M16 25h7"/>',
};
const icon = (id: InstrumentId): HTMLElement => h("span", { class: "hud-icon", "aria-hidden": "true", html: `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[id]}</svg>` });

export interface SurgeryHud {
  el: HTMLElement;
  hands: LapHands;
  /** Redraw from the field. */
  update(): void;
  /** Take a port in hand. */
  hold(port: string | null): void;
  /** The last step was refused: say why beside the hand, and let the preview go. */
  refused(message: string): void;
  key(e: KeyboardEvent): boolean;
}

export function surgeryHud(host: SurgeryHudHost): SurgeryHud {
  let port: string | null = null;
  let energy = false;
  let last = "";
  let refusalUntil = 0;
  const tray = h("div", { class: "hud-tray", role: "toolbar", "aria-label": tr("surgery.hud.tray") });
  const scope = h("div", { class: "hud-scope" });
  const tip = h("div", { class: "hud-tip", hidden: true });
  const ring = h("div", { class: "hud-ring", hidden: true });
  const gauge = h("div", { class: "hud-gauge", hidden: true }, h("i"), h("b"));
  const el = h("div", { class: "surgery-hud" }, tray, scope, ring, gauge, tip);

  const instrument = (): InstrumentId | null => host.field()?.ports.find((p) => p.port === port)?.instrument ?? null;
  const order = host.def.instruments.map((i) => i.id).filter((i) => i !== "laparoscope");

  const take = (id: InstrumentId): void => {
    if (!port || instrument() === id) return;
    energy = id === "hook";
    host.send({ op: "insert", port, instrument: id });
    update();
  };

  function update(): void {
    const v = host.field();
    if (v) port = activePort(v, port);
    const shown = !!v?.inView && !v.closed;
    el.hidden = !shown;
    if (!v || !shown) return;
    const now = instrument();
    const held = v.retractions.find((r) => r.port === port);
    const key = JSON.stringify([port, now, energy, v.ports.map((p) => p.instrument), held?.structure, v.specimen, host.sound.on(), host.controls?.shown()]);
    if (key === last) return;
    last = key;
    const focus = document.activeElement instanceof HTMLElement && el.contains(document.activeElement) ? document.activeElement.dataset.hud : undefined;
    mount(
      tray,
      h(
        "div",
        { class: "hud-hands" },
        v.ports
          .filter((p) => p.role !== "camera")
          .map((p) =>
            h(
              "button",
              { type: "button", class: ["hud-hand", p.port === port && "on"], "aria-pressed": String(p.port === port), dataset: { hud: `hand-${p.port}`, hand: p.port }, onclick: () => hold(p.port) },
              h("small", null, tr(p.hand === "left" ? "surgery.hud.hand.left" : p.hand === "right" ? "surgery.hud.hand.right" : "surgery.hud.hand.assist")),
              h("span", null, p.instrument ? label("instrument", p.instrument) : tr("surgery.port.empty")),
            ),
          ),
      ),
      h(
        "div",
        { class: "hud-tools" },
        order.map((id, i) =>
          h("button", { type: "button", class: ["hud-tool", id === now && "on"], "aria-pressed": String(id === now), title: `${label("instrument", id)}${i < 9 ? ` (${i + 1})` : ""}`, "aria-label": label("instrument", id), dataset: { hud: `tool-${id}`, tool: id }, onclick: () => take(id) }, icon(id), i < 9 ? h("kbd", null, String(i + 1)) : null),
        ),
      ),
      h(
        "div",
        { class: "hud-extra" },
        now && ENERGY_INSTRUMENTS.has(now)
          ? h("button", { type: "button", class: ["hud-energy", energy && "on"], "aria-pressed": String(energy), title: tr("surgery.hud.energyTitle"), dataset: { hud: "energy" }, onclick: () => ((energy = !energy), update()) }, tr("surgery.hud.energy"))
          : null,
        held ? h("button", { type: "button", dataset: { hud: "release" }, onclick: () => host.send({ op: "release", structure: held.structure }) }, tr("surgery.hud.release")) : null,
        v.specimen === "bagged" ? extract(v) : null,
      ),
    );
    mount(
      scope,
      h("button", { type: "button", title: tr("surgery.hud.closer"), "aria-label": tr("surgery.hud.closer"), dataset: { hud: "closer" }, onclick: () => host.lap()?.advance?.(0.2) }, "+"),
      h("button", { type: "button", title: tr("surgery.hud.back"), "aria-label": tr("surgery.hud.back"), dataset: { hud: "back" }, onclick: () => host.lap()?.advance?.(-0.2) }, "−"),
      h("button", { type: "button", class: host.sound.on() ? "on" : "", "aria-pressed": String(host.sound.on()), title: tr("surgery.hud.sound"), "aria-label": tr("surgery.hud.sound"), dataset: { hud: "sound" }, onclick: () => (host.sound.toggle(), update()) }, "♪"),
      host.controls ? h("button", { type: "button", class: "wide", "aria-pressed": String(host.controls.shown()), dataset: { hud: "controls" }, onclick: () => (host.controls!.toggle(), update()) }, tr("surgery.hud.controls")) : null,
    );
    if (focus) el.querySelector<HTMLElement>(`[data-hud="${focus}"]`)?.focus({ preventScroll: true });
  }

  /** The bag comes out through the widest port. */
  function extract(v: FieldView): HTMLElement {
    const wide = [...v.ports].sort((a, b) => b.sizeMm - a.sizeMm)[0];
    return h("button", { type: "button", class: "on", dataset: { hud: "extract" }, onclick: () => host.send({ op: "extract", port: wide.port }) }, tr("surgery.port.extract"));
  }

  function hold(p: string | null): void {
    port = p;
    energy = instrument() === "hook";
    if (p) host.onPort?.(p);
    update();
  }

  /** What the instrument would do where it is, in words. */
  function hint(s: LapHandState): string {
    const now = instrument();
    const over = s.over;
    if (now === "suction") return tr("surgery.hud.tip.suction");
    if (!over || !now) return "";
    const v = host.field();
    if (over.kind === "tube") {
      const op = gestureOp({ kind: "tube", port: s.port, handle: over.handle, energy }, now)?.op;
      const named = v?.tubes.find((x) => x.handle === over.handle);
      if (op === "isolate" && named?.isolated) return over.handle;
      return op === "isolate" || op === "coagulate" || op === "clip" || op === "divide" || op === "image" ? tr(`surgery.hud.tip.${op}`, { what: over.handle }) : over.handle;
    }
    if (over.kind === "region") {
      const r = v?.regions.find((x) => x.id === over.id);
      return r && gestureOp({ kind: "stroke", port: s.port, region: over.id, energy }, now) ? tr("surgery.hud.tip.stroke", { what: ct(r.name) }) : "";
    }
    const organ = v?.organs.find((o) => o.id === over.id);
    if (now === "retrieval-bag") return v?.specimen === "detached" ? tr("surgery.hud.tip.bag") : "";
    return organ ? (grasps(now) ? tr("surgery.hud.tip.grasp", { what: ct(organ.name) }) : ct(organ.name)) : "";
  }

  const at = (e: HTMLElement, s: LapHandState, dx: number, dy: number): void => {
    e.style.transform = `translate(${Math.round(s.x + dx)}px, ${Math.round(s.y + dy)}px)`;
  };

  const hands: LapHands = {
    port: () => (el.hidden ? null : port),
    energy: () => energy,
    act(g: LapGesture) {
      const op = gestureOp(g, instrument());
      return op ? host.send(op) : false;
    },
    onState(s) {
      const told = performance.now() < refusalUntil;
      if (!s) {
        ring.hidden = gauge.hidden = true;
        if (!told) tip.hidden = true;
        return;
      }
      ring.hidden = !(s.progress > 0.02 && !s.pull);
      if (!ring.hidden) {
        at(ring, s, 0, 0);
        ring.style.setProperty("--p", `${Math.round(s.progress * 360)}deg`);
      }
      gauge.hidden = !s.pull;
      if (s.pull) {
        at(gauge, s, 26, -44);
        gauge.dataset.force = s.pull.force;
        gauge.style.setProperty("--p", `${Math.round(s.pull.length * 100)}%`);
        (gauge.lastElementChild as HTMLElement).textContent = label("force", s.pull.force);
      }
      // near the right edge the words stand on the pointer's other side
      const flip = s.x > el.clientWidth - 300 && s.x > 300;
      at(tip, s, flip ? -22 - tip.offsetWidth : 22, 20);
      if (told) return;
      const text = s.pull ? "" : hint(s);
      tip.hidden = !text;
      tip.classList.remove("bad");
      if (text && tip.textContent !== text) tip.textContent = text;
    },
  };

  return {
    el,
    hands,
    update,
    hold,
    refused(message) {
      host.lap()?.settle?.();
      // the engine names regions and organs by id: say their names
      const v = host.field();
      const names = new Map([...(v?.regions ?? []), ...(v?.organs ?? [])].map((x) => [x.id, ct(x.name)] as const));
      tip.textContent = message.replace(/"([a-z0-9-]+)"/g, (all, id: string) => names.get(id) ?? all);
      tip.classList.add("bad");
      tip.hidden = false;
      refusalUntil = performance.now() + Math.min(7000, 2200 + message.length * 35);
    },
    key(e) {
      if (el.hidden || e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName))) return false;
      const n = Number(e.key);
      if (n >= 1 && n <= Math.min(9, order.length)) take(order[n - 1]);
      else if (e.key.toLowerCase() === "e") {
        energy = !energy;
        update();
      } else if (e.key.toLowerCase() === "q") {
        const list = (host.field()?.ports ?? []).filter((p) => p.role !== "camera").map((p) => p.port);
        if (list.length) hold(list[(list.indexOf(port ?? "") + 1) % list.length]);
      } else return false;
      return true;
    },
  };
}
