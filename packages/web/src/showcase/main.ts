/**
 * The stand-alone operation page: one case's operation, full screen, worked by hand in the lifelike
 * laparoscopic view (`src/laparoscopy`) with the same instrument tray as the surgery window
 * (`ui/panels/surgery-hud.ts`) and the project's own engine deciding every step. Built into one file by
 * `scripts/build-surgery-showcase.mjs`, which embeds the case and its anatomy.
 */
import { OPERATION_NOTE, t, type LocalizedText, type ProcedureOp, type ProcedureState } from "@clinicalcraft/core";
import type { LaparoscopeApi } from "../contracts.js";
import { ct, getLocale, initLocale, tr } from "../i18n/index.js";
import { createLaparoscope } from "../laparoscopy/index.js";
import { operativeSound } from "../laparoscopy/sound.js";
import { h, mount, prefersReducedMotion, type Child } from "../ui/dom.js";
import { identifyChoices, isCounting, label, labelList, safetyPauseOp } from "../ui/panels/surgery-controls.js";
import { padLine, padRing, type PadWatch } from "../bedside/pad.js";
import { surgeryHud, type SurgeryHud } from "../ui/panels/surgery-hud.js";
import { lapScene } from "../ui/panels/surgery-scene.js";
import { OPEN_STAGES, Operation, planeNow, review, stageOf, stageWhat, stageWords, STAGES, type ShowcaseCase, type Stage } from "./session.js";
import { STAGE_TEXT, TEXT } from "./text.js";

declare global {
  interface Window {
    CC_CASE?: ShowcaseCase;
    CC_MODEL?: string;
    claude?: { hot?: { data?: unknown; ready?: (fn: (data: unknown) => void) => void; snapshot?: (fn: () => unknown) => void } };
  }
}

interface Saved {
  ops?: ProcedureOp[];
  variant?: string | null;
  locale?: "en" | "zh-CN";
  begun?: boolean;
}

const say = (x: LocalizedText, p: Record<string, string | number> = {}): string => Object.entries(p).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), t(x, getLocale()));

function bytes(b64: string): ArrayBuffer {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

export function start(root: HTMLElement, c: ShowcaseCase, model: ArrayBuffer | null, saved: Saved = {}): void {
  initLocale(saved.locale ?? "en");
  let op = new Operation(c, saved.variant ?? null);
  for (const o of (saved.ops ?? []).slice(op.log.length)) op.send(o);
  let begun = !!saved.begun;
  let soundOn = false;
  let handle: string | null = null;
  let naming = "";
  let course = false;
  let count = 0;
  const ticks = new Set<string>();
  let demo: ReturnType<typeof setTimeout> | null = null;
  let lap: LaparoscopeApi | null = null;
  let hud: SurgeryHud | null = null;
  let pads: PadWatch | null = null;
  const sound = operativeSound(() => soundOn);
  window.claude?.hot?.snapshot?.(() => ({ ops: op.log, variant: op.variant, locale: getLocale(), begun }) satisfies Saved);

  function build(): void {
    lap?.dispose();
    sound.stop();
    const canvas = h("canvas", { class: "stage-canvas", "aria-label": tr("surgery.screen") });
    const labels = h("div", { class: "lap-labels" });
    const guide = h("section", { class: "guide", "aria-live": "polite" });
    const card = h("section", { class: "card" });
    const veil = h("section", { class: "veil" });
    const notice = h("p", { class: "wait" }, say(TEXT.loading));
    hud = surgeryHud({
      def: op.def,
      field: () => (begun ? op.field() : null),
      send: (o) => send(o),
      lap: () => lap,
      sound: { on: () => soundOn, toggle: () => (soundOn = !soundOn) },
    });
    const stage = h("div", { class: "lap-stage" }, canvas, labels, hud.el);
    const padHint = h("p", { class: "lap-pads", hidden: true });
    mount(root, stage, guide, card, veil, notice, padHint);

    /*
     * Game controllers (src/bedside/pad.ts): the ring moves through the page's own controls and presses one,
     * and the shoulders change instrument. Two controllers take a hand each: each player moves its own ring
     * through the same page. The pointer, the finger and the keyboard are untouched.
     */
    pads?.stop();
    pads = padRing({
      root,
      back: () => {
        const port = op.field().ports.find((x) => x.instrument && x.role !== "camera");
        if (port) send({ op: "withdraw", port: port.port });
      },
      hand: (by) => {
        const port = op.field().ports.find((x) => x.role !== "camera" && x.instrument);
        if (!port) return;
        const all = op.def.instruments.map((i) => i.id);
        const next = all[(all.indexOf(port.instrument!) + by + all.length) % all.length];
        if (!next || next === port.instrument) return;
        send({ op: "withdraw", port: port.port });
        send({ op: "insert", port: port.port, instrument: next });
      },
      changed: (now) => {
        const line = padLine(now, { blocked: say(TEXT.padsBlocked), one: say(TEXT.padsOne), two: say(TEXT.padsTwo), keys: say(TEXT.padKeys) });
        padHint.hidden = !line;
        padHint.textContent = line ?? "";
      },
    });

    const show = (state: ProcedureState): void => lap?.update(lapScene(op.def, state, op.field()));

    function send(o: ProcedureOp, own = true): boolean {
      if (own && demo) halt();
      const r = op.send(o);
      if (!r.ok) hud!.refused(r.message);
      show(op.state);
      if (o.op === "divide" || o.op === "clip") handle = null;
      render();
      return r.ok;
    }

    /** The case's own reference path, step by step, from wherever the operation stands. */
    function play(): void {
      const rest = c.reference.slice(op.log.length);
      const next = rest[0];
      if (!next || op.over) return halt();
      const at = next.op;
      if (at === "isolate" || at === "clip" || at === "divide") lap?.advance?.(0.3);
      if (at === "retract" || at === "bag") lap?.resetView();
      op.send(next);
      if (at === "clip") sound.play("clip");
      if (at === "divide") sound.play("cut");
      show(op.state);
      render();
      demo = setTimeout(play, at === "dissect" ? 1500 : at === "retract" ? 1700 : at === "withdraw" ? 350 : 1300);
    }
    function halt(): void {
      if (demo) clearTimeout(demo);
      demo = null;
      render();
    }
    function again(variant: string | null, begin: boolean): void {
      if (demo) clearTimeout(demo);
      demo = null;
      op = new Operation(c, variant);
      begun = begin;
      handle = null;
      course = false;
      ticks.clear();
      build();
    }

    function renderGuide(): void {
      const v = op.field();
      const stage = stageOf(op.def, v);
      const open = op.def.approach === "open";
      const order: readonly Stage[] = open ? OPEN_STAGES : STAGES;
      const plane = open ? planeNow(op.def, v) : undefined;
      // a wound that is left open on purpose is dressed, not closed, and the page says so where it matters
      const words = stageWords(op.def, stage);
      const base = STAGE_TEXT[words];
      // in an open operation the guide names the plane the hands are on
      const text = plane && (stage === "work" || stage === "hold") ? { title: plane.name, how: base.how } : base;
      const n = order.indexOf(stage);
      const noticed = op.signals.length ? labelList("signal", op.signals) : "";
      guide.hidden = !begun || op.over;
      mount(
        guide,
        h("div", { class: "steps", "aria-hidden": "true" }, order.map((_, i) => h("i", { class: n >= 0 && i < n ? "done" : i === n ? "now" : "" }))),
        h("h2", null, say(text.title)),
        h("p", null, say(text.how, { what: stageWhat(op.def, words, getLocale()) })),
        noticed ? h("p", { class: "noticed" }, tr("surgery.status.signals", { signals: noticed })) : null,
        h(
          "div",
          { class: "row" },
          stage === "close" ? h("button", { type: "button", id: "finish", class: "main", onclick: () => send({ op: "close" }) }, say(TEXT.finish)) : null,
          demo ? h("button", { type: "button", id: "stop", class: "main", onclick: halt }, say(TEXT.stop)) : null,
          h("button", { type: "button", id: "course", "aria-pressed": String(course), onclick: () => ((course = !course), render()) }, say(TEXT.help)),
          h("button", { type: "button", id: "again", onclick: () => again(op.variant, true) }, say(TEXT.again)),
        ),
      );
    }

    function renderCard(): void {
      const v = op.field();
      const tube = v.tubes.find((x) => x.handle === handle);
      const stage = stageOf(op.def, v);
      const body: Child[] = [];
      if (begun && !op.over && !demo && course) {
        const injuries = ["bile-duct-injury", "vascular-injury", "bleeding", "perforation", "bile-leak"] as const;
        body.push(
          h("h2", null, say(TEXT.help)),
          h("div", { class: "list" }, op.def.bailouts.map((b) => h("button", { type: "button", disabled: v.bailouts.includes(b), onclick: () => ((course = false), send({ op: "bailout", strategy: b })) }, label("bailout", b)))),
          h("h3", null, say(TEXT.recognise)),
          h("div", { class: "list" }, injuries.map((i) => h("button", { type: "button", onclick: () => ((course = false), send({ op: "recognise", injury: i })) }, label("injury", i)))),
        );
      } else if (begun && !op.over && !demo && tube) {
        const choices = identifyChoices(op.def, getLocale(), tr("surgery.identify.uncertain"));
        naming = tube.namedAs ?? (choices.some((x) => x.id === naming) ? naming : "");
        const pick = h("select", { id: "name", "aria-label": say(TEXT.nameIt, { handle: tube.handle }) }, h("option", { value: "" }, "—"), choices.map((x) => h("option", { value: x.id, selected: x.id === naming }, x.name)));
        pick.addEventListener("change", () => (naming = pick.value));
        body.push(
          h("h2", null, say(TEXT.nameIt, { handle: tube.handle })),
          h("p", null, say(TEXT.looks, { look: tube.appears ? ct(tube.appears) : tr("surgery.tube.appearsUnknown") })),
          h("div", { class: "row" }, pick, h("button", { type: "button", id: "record-name", class: "main", onclick: () => naming && send({ op: "identify", handle: tube.handle, as: naming }) && select(null) }, say(TEXT.record))),
        );
      } else if (begun && !demo && (stage === "pause" || (stage === "clip" && !v.pauses))) {
        const view = op.def.views[0];
        body.push(
          h("h2", null, say(TEXT.pauseTitle)),
          h("p", null, say(TEXT.pauseLead)),
          view.criteria.map((cr) => {
            if (isCounting(cr.test)) {
              const n = h("input", { type: "number", id: `c-${cr.id}`, min: "0", max: "9", value: String(count) });
              n.addEventListener("input", () => (count = Math.max(0, Math.min(9, Math.round(Number(n.value) || 0)))));
              return h("label", { class: "check" }, n, h("span", null, say(TEXT.count)));
            }
            const box = h("input", { type: "checkbox", id: `c-${cr.id}`, checked: ticks.has(cr.id) });
            box.addEventListener("change", () => (box.checked ? ticks.add(cr.id) : ticks.delete(cr.id)));
            return h("label", { class: "check" }, box, h("span", null, ct(cr.name)));
          }),
          h("button", { type: "button", id: "record-pause", class: "main", onclick: () => { const o = safetyPauseOp(op.def, view.id, ticks, Object.fromEntries(view.criteria.map((cr) => [cr.id, count]))); if (o) send(o); } }, say(TEXT.record)),
        );
      }
      card.hidden = !body.length;
      mount(card, body);
    }

    function renderVeil(): void {
      veil.hidden = begun && !op.over;
      if (veil.hidden) return;
      if (op.over) {
        const r = review(op, getLocale());
        veil.className = "veil review";
        mount(
          veil,
          h("h1", null, say(TEXT.reviewTitle)),
          h("p", { class: r.view?.achieved ? "good big" : "bad big" }, say(r.view ? (r.view.achieved ? TEXT.safeView : TEXT.noView) : TEXT.noPause)),
          r.view ? h("ul", null, r.view.criteria.map((x) => h("li", { class: x.held ? "good" : "bad" }, ct(x.name)))) : null,
          r.finished ? null : h("p", null, say(op.def.approach === "open" ? TEXT.unfinishedOpen : TEXT.unfinished)),
          !r.injuries.length && !r.unsafe.length ? h("p", { class: "good big" }, say(TEXT.clean)) : null,
          r.injuries.length ? [h("h2", null, say(TEXT.injuries)), h("ul", null, r.injuries.map((x) => h("li", { class: "bad" }, `${label("injury", x.kind)}${x.structure ? `: ${x.structure}` : ""} (${say(x.recognised ? TEXT.said : TEXT.unsaid)})`)))] : null,
          r.unsafe.length ? [h("h2", null, say(TEXT.unsafe)), h("ul", null, r.unsafe.map((x) => h("li", { class: "bad" }, `${label("unsafe", x.code)}${x.structure ? `: ${x.structure}` : ""}${x.times > 1 ? ` ×${x.times}` : ""}`)))] : null,
          r.anatomy ? h("p", null, say(TEXT.wasVariant, { name: ct(r.anatomy) })) : null,
          h("p", { class: "small" }, say(TEXT.numbers, { ...r.counters, minutes: Math.round(r.minutes) })),
          h("p", { class: "small" }, say(TEXT.only)),
          h("div", { class: "row" }, h("button", { type: "button", id: "replay", class: "main", onclick: () => again(op.variant, true) }, say(TEXT.again)), h("button", { type: "button", id: "new-anatomy", onclick: () => again(unknown(), true) }, say(TEXT.surprise))),
        );
        return;
      }
      veil.className = "veil";
      const other = getLocale() === "en" ? "zh-CN" : "en";
      mount(
        veil,
        h("button", { type: "button", id: "language", class: "lang", onclick: () => (initLocale(other), build()) }, other === "en" ? "English" : "中文"),
        h("h1", null, c.procedure.approach === "open" ? t(c.procedure.name, getLocale()) : say(TEXT.heading)),
        h("p", { class: "lead" }, c.procedure.approach === "open" ? t(c.title, getLocale()) : say(TEXT.lead)),
        h("p", null, say(TEXT.patient, { age: c.patient.age, complaint: t(c.patient.complaint, getLocale()) })),
        h(
          "div",
          { class: "row choice", role: "group", "aria-label": say(TEXT.anatomy) },
          h("button", { type: "button", id: "as-reported", "aria-pressed": String(op.variant === null), onclick: () => op.variant !== null && again(null, false) }, say(TEXT.reported)),
          h("button", { type: "button", id: "unknown", "aria-pressed": String(op.variant !== null), onclick: () => op.variant === null && again(unknown(), false) }, say(TEXT.surprise)),
        ),
        h(
          "div",
          { class: "row" },
          h("button", { type: "button", id: "start", class: "main", onclick: () => begin(false) }, say(TEXT.start)),
          h("button", { type: "button", id: "watch", onclick: () => begin(true) }, say(TEXT.watch)),
        ),
        h("p", { class: "small" }, say(c.procedure.approach === "open" ? TEXT.handsOpen : TEXT.hands)),
        h("p", { class: "small" }, t(c.disclaimer, getLocale())),
        c.operationPattern ? h("p", { class: "small synthetic" }, t(OPERATION_NOTE, getLocale())) : null,
        // a step added after that review is not covered by it, and the page says so rather than let it stand
        c.operationPattern?.reviewNote ? h("p", { class: "small synthetic" }, t(c.operationPattern.reviewNote, getLocale())) : null,
        c.operationPattern?.sources.length ? h("p", { class: "small" }, `${say(TEXT.builtFrom)} ${c.operationPattern.sources.map((x: { title: string }) => x.title).join(" · ")}`) : null,
        h("p", { class: "small" }, `${say(TEXT.source)} ${c.citation}`),
        model ? h("p", { class: "small" }, say(TEXT.credit)) : null,
      );
    }
    /** One of the case's variants, or its reported anatomy: the operator is not told which. */
    function unknown(): string {
      const v = c.procedure.variants ?? [];
      return v.length ? v[Math.floor(Math.random() * v.length)].id : "";
    }
    function begin(watching: boolean): void {
      if (watching && op.variant !== null) {
        op = new Operation(c, null);
        build();
      }
      begun = true;
      soundOn = true;
      render();
      if (watching) demo = setTimeout(play, 900);
      render();
    }
    function select(next: string | null): void {
      handle = next;
      naming = "";
      course = false;
      lap?.select(next);
      render();
    }
    function render(): void {
      renderGuide();
      renderCard();
      renderVeil();
      hud!.update();
    }

    root.onkeydown = (e) => {
      if (hud?.key(e)) e.preventDefault();
    };
    render();
    // the picture takes a moment to prepare: let the words paint first
    setTimeout(() => {
      try {
        lap = createLaparoscope({
          canvas,
          labels,
          modelUrl: null,
          ...(model ? { modelData: model.slice(0) } : {}),
          reducedMotion: prefersReducedMotion,
          onPick: (p) => {
            if (p.kind === "tube") select(p.handle === handle ? null : p.handle);
          },
          onModel: () => notice.remove(),
          labelTitle: (x) => tr("surgery.tube.select", { handle: x }),
          hands: hud!.hands,
          onSound: (cue) => sound.play(cue),
        });
        if (!model) notice.remove();
        show(op.state);
      } catch (err) {
        console.error(err);
        notice.textContent = say(TEXT.failed);
      }
    }, 30);
  }

  build();
}

if (typeof document !== "undefined" && window.CC_CASE) {
  const root = document.getElementById("operation")!;
  const c = window.CC_CASE;
  const model = window.CC_MODEL ? bytes(window.CC_MODEL) : null;
  delete window.CC_MODEL;
  // a page that holds this one says its language in the address (src/hospital)
  const locale = location.hash === "#zh-CN" ? "zh-CN" : "en";
  const go = (data: unknown): void => start(root, c, model, { locale, ...((data ?? {}) as Saved) });
  if (window.claude?.hot?.ready) window.claude.hot.ready(go);
  else go(window.claude?.hot?.data);
}

