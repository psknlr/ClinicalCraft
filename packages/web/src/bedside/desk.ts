/**
 * The bedside, worked by hand: the lifelike view with a tray of instruments under it, and beside it what is said,
 * ordered, given and decided. Every act goes to the host as an action of the case engine; what comes back — a
 * finding, a refusal, a harm — is what is shown. The same desk serves the app (its game is the host) and the
 * stand-alone page (docs/BEDSIDE.md).
 */
import {
  assess,
  availableDecisions,
  BODY_NOTE,
  currentObjective,
  historyVoice,
  isTypical,
  matchHistory,
  orderStatus,
  parseResultKey,
  PATTERN_NOTE,
  presentedOptions,
  progress,
  resultFor,
  t,
  vitalsAt,
  type BedsideScene,
  type CaseDefinition,
  type ClinicalAction,
  type ExamTool,
  type HistoryItem,
  type Intervention,
  type LocalizedText,
  type Result,
  type SessionState,
} from "@clinicalcraft/core";
import { getLocale } from "../i18n/index.js";
import { h, mount, type Child } from "../ui/dom.js";
import { EXAM_HANDS, examsNow, exposeFor, frameFor, handFor, isMinor, personOf, procedure, Reached, ratesNow, settingOf, shownNow, treatHand, treatmentsBy, type ExamChoice } from "./encounter.js";
import type { HumanData } from "./human-data.js";
import { icon } from "./icons.js";
import { monitorScreen } from "./monitor.js";
import { bodySounds } from "./sound.js";
import { padLine, padRing, type PadRead } from "./pad.js";
import { ACT, BY_HAND, KIND, OP, say, STEP, TEXT, TOOL } from "./text.js";
import { createBedside, type BedsideView, type HandTool, type PatientShown } from "./view.js";

export type Answer = { ok: true } | { ok: false; message: string };

export interface DeskHost {
  c: CaseDefinition;
  scene: BedsideScene;
  human: HumanData;
  state(): SessionState;
  /** Take an action. A running session answers later: the desk waits, and shows what came of it. */
  act(a: ClinicalAction): Answer | Promise<Answer>;
  reducedMotion(): boolean;
  /** The address of a figure of the case, when it can be shown here. */
  figure?(assetId: string): string | null;
  setLocale?(l: "en" | "zh-CN"): void;
  /** Leave the bedside. */
  /** Where the review is shown once the case is finished (default: here). */
  review?(): void;
  leave?(): void;
  leaveLabel?: LocalizedText;
  /** Go to the operation the case holds (absent: it is not offered here). */
  operate?(): void;
  restart?(): void;
  sound?: { on(): boolean; toggle(): void };
}

export interface Desk {
  /** The session changed outside. */
  refresh(): void;
  view(): BedsideView | null;
  dispose(): void;
}

type Sheet = "talk" | "tests" | "treat" | "decide" | "chart" | "review";
interface Giving {
  v: Intervention;
  way: NonNullable<ReturnType<typeof treatHand>>;
  left: Map<string, number>;
  /** A procedure done step by step: every step, and which one is being done now. */
  steps?: { all: NonNullable<ReturnType<typeof procedure>>; at: number; tries?: number };
}
interface Line {
  who?: string;
  text: string;
  kind: "said" | "found" | "note" | "harm";
  title?: string;
  /** What must be said with it: that it is a typical pattern and no fact of the record. */
  mark?: { text: string; sources: readonly { title: string; url?: string }[] };
}

export function createDesk(root: HTMLElement, host: DeskHost): Desk {
  const { c, scene } = host;
  const tx = (x: LocalizedText | undefined): string => (x ? t(x, getLocale()) : "");
  const minor = isMinor(c);
  let soundOn = true;
  const hears = (): boolean => host.sound?.on() ?? soundOn;
  const sound = bodySounds(hears);
  let tool: ExamTool | null = null;
  let giving: Giving | null = null;
  let hand: HandTool | null = null;
  let sheet: Sheet | null = null;
  let line: Line | null = null;
  let holding: { v: Intervention; at: number } | null = null;
  let query = "";
  const reached = new Reached();
  const picks = new Map<string, Set<string>>();
  const wrong = new Map<string, string>();
  const said: { q: string; a: string; who: string }[] = [];
  const put: PatientShown["worn"][number][] = [];
  let view: BedsideView | null = null;
  let demo = 0, landed = 0, finds = 0, speakTimer: ReturnType<typeof setTimeout> | null = null, dead = false;
  const bed = { c, scene };

  /* ---------------- the page ---------------- */
  const canvas = h("canvas", { class: "bd-canvas", tabindex: "0", "aria-label": `${tx(c.patient.displayName)}. ${say(TEXT.hint)}` });
  const ring = h("div", { class: "bd-ring", hidden: true });
  const who = h("header", { class: "bd-who" });
  const goal = h("section", { class: "bd-goal", "aria-live": "polite" });
  const vit = h("section", { class: "bd-vitals", "aria-label": "monitor" });
  const words = h("section", { class: "bd-words", "aria-live": "polite" });
  const tray = h("nav", { class: "bd-tray" });
  const padHint = h("p", { class: "bd-pads", hidden: true });
  const side = h("aside", { class: "bd-sheet", hidden: true });
  mount(root, h("div", { class: "bd-stage" }, canvas, ring), who, goal, vit, h("div", { class: "bd-foot" }, words, tray, padHint), side);

  const screen = monitorScreen(c, host.state);
  try {
    view = createBedside({
      canvas,
      human: host.human,
      person: personOf(c, scene),
      setting: settingOf(c, host.state().phase),
      shown: shownNow(bed, host.state(), put),
      quality: typeof matchMedia === "function" && matchMedia("(max-width: 720px)").matches ? "low" : "high",
      reducedMotion: host.reducedMotion,
      ...(screen ? { monitor: screen } : {}),
      onPlace: placed,
      onTouch: touched,
      onProgress(p) {
        ring.hidden = !p || !p.place || p.progress <= 0;
        if (p) ring.style.cssText = `left:${p.x}px;top:${p.y}px;--p:${p.progress}`;
        slipped(p);
      },
    });
  } catch {
    view = null;
    line = { kind: "note", text: say(TEXT.noGl) };
  }

  /* ---------------- what comes back ---------------- */
  const speak = (text: string, whoSays: string, mouth: boolean): void => {
    line = { kind: "said", who: whoSays, text };
    if (speakTimer) clearTimeout(speakTimer);
    view?.speak(mouth);
    speakTimer = setTimeout(() => view?.speak(false), Math.min(9000, 700 + text.length * (getLocale() === "en" ? 52 : 170)));
  };
  const act = async (a: ClinicalAction): Promise<boolean> => {
    const r = await host.act(a);
    if (!r.ok && r.message) line = { kind: "note", text: r.message };
    return r.ok && !dead;
  };
  const refresh = (): void => {
    if (dead) return;
    view?.place(settingOf(c, host.state().phase));
    view?.show(shownNow(bed, host.state(), put));
    paint();
  };

  /* ---------------- examining ---------------- */
  const choices = (): ExamChoice[] => (tool ? (examsNow(bed, host.state()).get(tool) ?? []) : []);
  const aim = (move = true): void => {
    if (giving) {
      const places = [...giving.left].filter(([, n]) => n > 0).map(([p]) => p);
      hand = giving.way.hand;
      view?.setTool(hand);
      view?.setPlaces(places, true);
      if (move && places[0]) go(places[0], places);
      return;
    }
    const left = tool ? reached.left(choices()) : [];
    hand = tool ? handFor(tool, left[0]) : null;
    view?.setTool(hand);
    view?.setPlaces(hand ? (tool === "vitals" ? left.slice(0, 1) : left) : [], true);
    if (move && left[0] && hand) go(left[0], tool === "vitals" ? [left[0]] : left);
  };
  let framed = "";
  const go = (place: string, all: readonly string[]): void => {
    const f = frameFor(place);
    view?.expose(exposeFor([place], minor));
    if (f === framed) return;
    framed = f;
    view?.frame(f, all.filter((p) => frameFor(p) === f).length === 1 ? place : undefined);
  };
  const take = (x: ExamTool): void => {
    giving = null;
    demo++;
    tool = tool === x ? null : x;
    sheet = null;
    line = tool ? { kind: "note", title: say(TOOL[tool].name), text: say(TOOL[tool].how) } : null;
    framed = "";
    aim();
    paint();
  };
  const found = async (x: ExamChoice): Promise<void> => {
    if (!(await act({ type: "examine", findingId: x.f.id }))) return;
    line = foundLine(x);
    sound.cue("chime");
  };
  const foundLine = (x: ExamChoice): Line => ({ kind: "found", title: tx(x.f.maneuver), text: tx(x.f.finding), ...(x.f.pattern ? { mark: { text: tx(PATTERN_NOTE), sources: x.f.pattern.sources } } : {}) });
  const rates = (own?: number): { heart: number; breaths: number } => {
    const r = ratesNow({ c, scene }, host.state());
    return own ? { ...r, heart: own } : r;
  };
  function touched(place: string | null, h1: HandTool): void {
    if (!place) return sound.listen(null, rates());
    if (giving) return;
    const here = choices().filter((x) => (x.e.places as string[]).includes(place));
    const heard = here.find((x) => x.e.sound)?.e;
    if (tool === "listen") sound.listen(heard?.sound ?? null, rates(heard?.rate));
    if (h1.gesture !== "hold") sound.cue(tool === "percuss" ? "dull" : "tap");
    const r = here.find((x) => x.e.response)?.e.response;
    if (r && h1.gesture === "drag") view?.respond(r, place);
  }
  async function placed(place: string, h1: HandTool): Promise<void> {
    landed++;
    if (giving) return void gave(place);
    if (!tool) return;
    const all = choices(), here = all.filter((x) => (x.e.places as string[]).includes(place));
    const r = here.find((x) => x.e.response)?.e.response;
    if (r && h1.gesture !== "drag") view?.respond(r, place);
    if (h1.held === "cuff" || h1.held === "oximeter") {
      put.push({ id: h1.held, place });
      sound.cue(h1.held === "cuff" ? "cuff" : "click");
      view?.show(shownNow(bed, host.state(), put));
    }
    const done = reached.mark(all, place);
    finds += done.length;
    for (const x of done) await found(x);
    if (dead) return;
    if (!done.length) {
      const n = reached.left(all).length;
      line = { kind: "note", title: say(TOOL[tool].name), text: say(TEXT.more, { n }) };
    }
    aim(true);
    paint();
  }
  const asks = (x: ExamChoice): void => {
    if (x.e.tool === "ask" && x.e.ask) {
      view?.expose(x.e.ask === "raise-legs" ? "legs" : "covered");
      framed = "";
      view?.frame(["smile", "tongue", "count", "follow-finger"].includes(x.e.ask) ? "face" : "whole");
      view?.perform(x.e.ask, x.e.response);
    } else if (x.e.tool === "speak") {
      framed = "";
      view?.frame("face");
      if (x.e.response !== "cannot" && x.e.response !== "none") {
        view?.speak(true);
        setTimeout(() => view?.speak(false), 1800);
      }
    }
    const wait = x.e.tool === "private" || host.reducedMotion() ? 0 : 1500;
    setTimeout(() => {
      if (!dead) void found(x).then(paint);
    }, wait);
  };

  /* ---------------- being shown ---------------- */
  const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  /** The hand does it by itself: for whoever wants to see it, or can't point. */
  const showMe = async (only?: ExamChoice): Promise<void> => {
    const me = ++demo;
    for (let turn = 0; turn < 40 && me === demo && !dead && view; turn++) {
      const left = giving ? [...giving.left].filter(([, n]) => n > 0).map(([p]) => p) : only ? only.e.places.filter((p) => !reached.has(only.f.id, p)) : choices().some((x) => !x.done) ? reached.left(choices()) : [];
      const place = left[0];
      if (!place || !hand || (only && host.state().examined.includes(only.f.id) && !only.done)) break;
      go(place, [place]);
      await pause(turn ? 250 : 500);
      // the hand waits for the view to get there, however long this machine takes
      for (let i = 0; i < 600 && me === demo && !dead && !view.settled(); i++) await pause(50);
      let at = view.where(place);
      if (!at && me === demo) {
        view.frame(frameFor(place), place);
        await pause(300);
        for (let i = 0; i < 600 && me === demo && !dead && !view.settled(); i++) await pause(50);
        at = view.where(place);
      }
      if (!at || me !== demo) break;
      const from = { x: canvas.clientWidth * 0.72, y: canvas.clientHeight * 0.8 };
      if (!turn) for (let i = 0; i <= 18 && me === demo; i++) {
        const k = i / 18, e = k * k * (3 - 2 * k);
        view.point("move", from.x + (at.x - from.x) * e, from.y + (at.y - from.y) * e);
        await pause(20);
      }
      const h1 = hand, known = finds, n = landed, times = h1.gesture === "tap-twice" ? 2 : 1;
      view.point("move", at.x, at.y);
      await pause(160);
      for (let i = 0; i < times && me === demo; i++) {
        view.point("down", at.x, at.y);
        if (h1.gesture === "drag") for (let j = 1; j <= 24; j++) {
          view.point("move", at.x + j * 4.5, at.y - j * 2);
          await pause(22);
        }
        // held until it counts: on a slow machine that takes longer than the clock says
        await pause(h1.gesture === "hold" ? h1.seconds * 1000 + 350 : 230);
        for (let late = 0; (h1.gesture === "hold" || h1.gesture === "drag") && landed === n && late < 600 && me === demo && !dead; late++) await pause(100);
        view.point("up", at.x, at.y);
        await pause(h1.id === "compress" ? 300 : 160);
      }
      // what was found stays to be read; the next is shown when it is asked for
      if (finds > known) break;
    }
  };

  /* ---------------- treating ---------------- */
  const start = (v: Intervention): void => {
    const way = treatHand(scene.treat[v.id] ?? { act: "team", places: [] });
    demo++;
    sheet = null;
    tool = null;
    if (!way) {
      holding = { v, at: 0 };
      giving = null;
      aim();
      paint();
      return;
    }
    const worn = shownNow(bed, host.state(), put).worn.filter((x) => x.id === "cannula").sort((a, b) => Number(/wrist/.test(a.place)) - Number(/wrist/.test(b.place)))[0];
    // into a vein: by the cannula that is there
    const t1 = scene.treat[v.id]!;
    const places = (t1.act === "inject" || t1.act === "infuse") && worn && way.places.every((p) => /forearm|elbow|hand|wrist/.test(p)) ? [worn.place] : way.places;
    const all = procedure({ ...t1, places: [...places] });
    giving = all
      ? { v, way: { ...way, ...all[0]! }, left: new Map(all[0]!.places.map((p) => [p, all[0]!.times])), steps: { all, at: 0 } }
      : { v, way: { ...way, places }, left: new Map(places.map((p) => [p, way.times])) };
    line = stepLine(v) ?? { kind: "note", title: tx(v.name), text: say(BY_HAND[t1.act] ?? TEXT.hint) };
    framed = "";
    aim();
    paint();
  };
  /** Which step of the procedure is being done, and what to do in it. */
  const stepLine = (v: Intervention, slipped = false): Line | null => {
    const st = giving?.steps;
    if (!st) return null;
    const now = st.all[st.at]!;
    const tries = st.tries ?? 1;
    const what = say(STEP[now.id] ?? TEXT.hint);
    const title = `${tx(v.name)} · ${say(STEP.step, { n: st.at + 1, total: st.all.length })}${tries > 1 ? ` · ${say(STEP.again, { n: tries })}` : ""}`;
    return slipped ? { kind: "harm", title, text: say(STEP.slipped, { what }) } : { kind: "note", title, text: what };
  };

  /**
   * A step that is let go of part way is a slip: the patient feels it, the step starts again, and the line says
   * so. Nothing of the case changes — what is recorded of this patient is untouched either way.
   */
  let held = 0;
  const slipped = (p: { place: string | null; progress: number } | null): void => {
    const st = giving?.steps;
    const was = held;
    held = p?.progress ?? 0;
    if (!st || !giving || was < 0.3 || held > 0.02) return;
    st.tries = (st.tries ?? 1) + 1;
    sound.cue("dull");
    if (p?.place || giving.way.places[0]) view?.respond("wince", p?.place ?? giving.way.places[0]!);
    line = stepLine(giving.v, true);
    paint();
  };

  function gave(place: string): void {
    const g = giving!;
    g.left.set(place, Math.max(0, (g.left.get(place) ?? 0) - 1));
    sound.cue(g.way.times > 1 ? "dull" : "click");
    const act1 = scene.treat[g.v.id]?.act;
    if (act1 === "swallow" || act1 === "inhale") view?.perform("tongue");
    if ([...g.left.values()].some((n) => n > 0)) {
      if (g.way.times === 1) aim();
      return paint();
    }
    if (g.steps && g.steps.at + 1 < g.steps.all.length) {
      const next = g.steps.all[++g.steps.at]!;
      g.steps.tries = 1;
      g.way = { ...g.way, ...next };
      g.left = new Map(next.places.map((p) => [p, next.times]));
      line = stepLine(g.v);
      framed = "";
      aim();
      return paint();
    }
    giving = null;
    void given(g.v);
  }
  const given = async (v: Intervention): Promise<void> => {
    const before = host.state().interventions.length;
    holding = null;
    if (await act({ type: "intervene", interventionId: v.id })) {
      const s = host.state(), last = s.interventions[s.interventions.length - 1];
      const bad = s.interventions.length > before && last && (last.appropriateness === "contraindicated");
      const mark = v.pattern ? { mark: { text: tx(PATTERN_NOTE), sources: v.pattern.sources } } : {};
      line = bad && v.harm ? { kind: "harm", title: tx(v.name), text: tx(v.harm) } : { kind: "found", title: tx(v.name), text: tx(v.response) || tx(v.dose), ...mark };
    }
    hand = null;
    view?.setTool(null);
    view?.setPlaces([], false);
    refresh();
  };

  /* ---------------- talking, ordering, deciding ---------------- */
  const ask = async (item: HistoryItem): Promise<void> => {
    if (!(await act({ type: "ask", itemId: item.id }))) return paint();
    const s = host.state(), voice = historyVoice(c, s, item.id);
    const companion = voice === "companion" && c.patient.persona.companion;
    const name = tx(companion ? c.patient.persona.companion!.name : c.patient.displayName);
    speak(tx(item.answer), name, !companion && voice !== "none");
    // on a phone the sheet would lie over the answer and the one who gives it
    if (root.clientWidth < 720) sheet = null;
    said.push({ q: tx(item.question), a: tx(item.answer), who: name });
    query = "";
    framed = "";
    if (!tool) view?.frame("face");
    refresh();
  };
  const askFree = (text: string): void => {
    const s = host.state();
    const hit = matchHistory(c, text, getLocale(), { phase: s.phase })[0];
    const item = hit && c.history.find((x) => x.id === hit.id);
    if (item) return void ask(item);
    line = { kind: "note", text: say(TEXT.noMatch) };
    paint();
  };

  /* ---------------- painting ---------------- */
  const toggleSound = (): void => {
    if (host.sound) host.sound.toggle();
    else soundOn = !soundOn;
    if (!hears()) sound.listen(null, rates());
    paint();
  };
  const button = (label: Child, onclick: () => void, attrs: Record<string, unknown> = {}): HTMLButtonElement => h("button", { type: "button", onclick, ...attrs }, label);
  const age = (): string => say(c.patient.ageUnit === "days" ? TEXT.days : c.patient.ageUnit === "months" ? TEXT.months : TEXT.years, { n: c.patient.age });

  function paint(): void {
    if (dead) return;
    const s = host.state(), kinds = examsNow(bed, s);
    /* who, when */
    const phases = c.phases.filter((p) => p.learnerSwitchable || p.id === s.phase || s.phasesReached?.includes(p.id));
    mount(
      who,
      h("div", null, h("strong", null, tx(c.patient.displayName)), h("span", null, ` ${age()}`), h("p", null, tx(c.patient.chiefComplaint))),
      phases.length > 1
        ? h(
            "label",
            null,
            h("span", null, say(TEXT.stage)),
            h("select", { onchange: (e: Event) => void act({ type: "set-phase", phase: (e.target as HTMLSelectElement).value }).then(() => { reachedReset(); refresh(); }) }, phases.map((p) => h("option", { value: p.id, selected: p.id === s.phase }, tx(p.label)))),
          )
        : null,
      h(
        "div",
        { class: "bd-row" },
        c.clock.mode === "simulated" ? h("span", { class: "bd-clock" }, say(TEXT.minutes, { n: Math.round(s.clock) })) : null,
        host.setLocale ? button(say(TEXT.language), () => host.setLocale!(getLocale() === "en" ? "zh-CN" : "en")) : null,
        button(say(hears() ? TEXT.soundOn : TEXT.soundOff), toggleSound),
        host.operate && c.procedure?.phases.includes(s.phase) ? button(say(TEXT.operate), () => host.operate!(), { class: "main" }) : null,
        host.leave ? button(tx(host.leaveLabel ?? TEXT.close), () => host.leave!()) : null,
      ),
    );
    /* what to do now */
    const o = currentObjective(c, s), p = progress(c, s);
    mount(
      goal,
      h("div", { class: "bd-steps", role: "img", "aria-label": `${p.done}/${p.total}` }, p.objectives.map((x) => h("i", { class: x.done ? "done" : x.current ? "now" : "" }))),
      o ? [h("h2", null, tx(o.title)), h("p", null, tx(o.guidance ?? o.hint))] : [h("h2", null, say(TEXT.allGoals)), button(say(TEXT.finish), () => void end(), { class: "main" })],
    );
    /* numbers */
    const v = vitalsAt(c, s);
    const show = c.physiology && !v.baselineOnly;
    vit.hidden = !show;
    if (show) {
      const no = new Set<string>(v.unmeasurable ?? []), x = v.vitals;
      const cell = (label: string, k: string, value: string | null): Child => (value === null ? null : h("div", { class: v.alarms.some((a) => a.vital === k && a.level === "critical") ? "alarm" : "" }, h("small", null, label), h("b", null, no.has(k) ? "---" : value)));
      const r = (n: number | undefined): string | null => (n === undefined ? null : String(Math.round(n)));
      mount(
        vit,
        cell("HR", "hr", r(x.hr)),
        cell("SpO₂", "spo2", x.spo2 === undefined ? null : `${r(x.spo2)}%`),
        cell("BP", "sbp", x.sbp === undefined ? null : `${r(x.sbp)}/${r(x.dbp) ?? "?"}`),
        cell("RR", "rr", r(x.rr)),
        cell("T", "temp", x.temp === undefined ? null : `${x.temp.toFixed(1)}°`),
        v.monitorAttached === false ? h("small", { class: "bd-off" }, say(TEXT.unrecordedVitals)) : null,
        c.bodyPattern ? h("small", { class: "bd-typical" }, h("b", null, say(TEXT.typicalBody)), " ", tx(BODY_NOTE)) : null,
      );
    }
    paintWords();
    /* the tray */
    mount(
      tray,
      h(
        "div",
        { class: "bd-tools", role: "group", "aria-label": say(TEXT.exam) },
        kinds.size ? [...kinds].map(([id, list]) => button([icon(id), h("span", null, say(TOOL[id].name)), list.some((x) => !x.done) ? h("i", { class: "dot" }) : null], () => take(id), { "aria-pressed": String(tool === id), title: say(TOOL[id].how) })) : h("p", { class: "bd-none" }, say(TEXT.noExam)),
      ),
      h(
        "div",
        { class: "bd-tools acts", role: "group" },
        (["talk", "treat", "tests", "decide", "chart"] as const).map((id) => button([icon(id), h("span", null, say(TEXT[id])), id === "decide" && availableDecisions(c, s).some((d) => d.unlocked && !d.decided) ? h("i", { class: "dot" }) : null], () => { demo++; sheet = sheet === id ? null : id; query = ""; paint(); }, { "aria-pressed": String(sheet === id) })),
      ),
    );
    paintSheet();
  }
  const reachedReset = (): void => {
    tool = null;
    giving = null;
    holding = null;
    hand = null;
    view?.setTool(null);
    view?.setPlaces([], false);
    line = null;
  };

  const marked = (m: NonNullable<Line["mark"]>): HTMLElement => h("p", { class: "bd-typical" }, h("b", null, say(TEXT.typical)), " ", m.text, m.sources.length ? [" ", m.sources.map((s, i) => [i ? " · " : "", s.url ? h("a", { href: s.url, target: "_blank", rel: "noreferrer" }, s.title) : h("span", null, s.title)])] : null);

  function paintWords(): void {
    const kids: Child[] = [];
    if (holding) {
      const v = holding.v, a = scene.treat[v.id]?.act ?? "team";
      kids.push(h("h3", null, tx(v.name)), v.dose ? h("p", null, tx(v.dose)) : null, h("div", { class: "bd-row" }, holdButton(say(TEXT.holdTo, { x: say(ACT[a] ?? ACT.team!) }), () => void given(v)), button(say(TEXT.putDown), () => { holding = null; paint(); })));
    } else {
      if (line) kids.push(line.title ? h("h3", null, line.title) : null, line.who ? h("h3", null, line.who) : null, h("p", { class: line.kind }, line.text), line.mark ? marked(line.mark) : null);
      if (giving) kids.push(h("div", { class: "bd-row" }, button(say(TEXT.showMe), () => void showMe()), button(say(TEXT.putDown), () => { demo++; giving = null; line = null; aim(); paint(); })));
      else if (tool) {
        const list = choices(), byWord = !EXAM_HANDS[tool];
        kids.push(
          h("div", { class: "bd-chips" }, list.map((x) => button([x.done ? "✓ " : "", tx(x.f.maneuver)], () => { if (byWord) asks(x); else { framed = ""; if (x.done) { line = foundLine(x); paintWords(); } else void showMe(x); } }, { class: x.done ? "done" : "" }))),
          h("div", { class: "bd-row" }, byWord ? null : button(say(TEXT.showMe), () => void showMe()), tool === "listen" && !hears() ? button(say(TEXT.turnSoundOn), toggleSound) : null, button(say(TEXT.putDown), () => take(tool!)), button(say(TEXT.whole), () => { framed = ""; view?.expose("covered"); view?.frame("whole"); })),
        );
      }
    }
    words.hidden = !kids.length;
    mount(words, kids);
  }
  /** Said or signed with one long press. */
  function holdButton(label: string, done: () => void): HTMLElement {
    let from = 0, raf = 0;
    const b = h("button", { type: "button", class: "main hold" }, h("span", null, label));
    const stop = (): void => {
      cancelAnimationFrame(raf);
      from = 0;
      b.style.setProperty("--p", "0");
    };
    const run = (now: number): void => {
      from ||= now;
      const k = Math.min(1, (now - from) / 750);
      b.style.setProperty("--p", String(k));
      if (k >= 1) {
        stop();
        done();
      } else raf = requestAnimationFrame(run);
    };
    b.addEventListener("pointerdown", () => (raf = requestAnimationFrame(run)));
    for (const e of ["pointerup", "pointerleave", "pointercancel"]) b.addEventListener(e, stop);
    b.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        done();
      }
    });
    return b;
  }

  const resultView = (r: Result | null): Child => {
    if (!r || r.available === false) return h("p", { class: "note" }, r ? tx(r.text) : say(TEXT.noRecord));
    return [
      r.date ? h("small", null, tx(r.date)) : null,
      h("p", null, tx(r.text)),
      r.values.length
        ? h("table", null, h("tbody", null, r.values.map((x) => h("tr", { class: x.flag && x.flag !== "N" ? "flag" : "" }, h("td", null, tx(x.analyte)), h("td", null, `${typeof x.value === "number" ? x.value : tx(x.value)} ${x.unit}`), h("td", null, x.refText ? tx(x.refText) : x.refLow !== undefined || x.refHigh !== undefined ? `${x.refLow ?? ""}–${x.refHigh ?? ""}` : "")))))
        : null,
      r.figures.map((id) => {
        const url = host.figure?.(id), a = c.assets.find((x) => x.id === id);
        return h("figure", null, url ? h("img", { src: url, alt: a ? tx(a.title) : "" }) : null, h("figcaption", null, a ? tx(a.title) : id, url ? "" : ` · ${say(TEXT.figure)}`));
      }),
      r.note ? h("p", { class: "note" }, tx(r.note)) : null,
    ];
  };

  /** Ordered; read at once where it needs no waiting. */
  async function order(id: string): Promise<void> {
    sound.cue("click");
    if (await act({ type: "order", investigationId: id })) {
      const now = orderStatus(c, host.state()).find((q) => q.order.investigationId === id && parseResultKey(q.order.key).phase === host.state().phase);
      if (now?.ready && !now.read) await act({ type: "read", investigationId: id });
    }
    refresh();
  }

  function paintSheet(): void {
    side.hidden = !sheet;
    root.classList.toggle("bd-open", !!sheet);
    // on a narrow screen the sheet stands on the tray, so that another can be opened from it
    side.style.bottom = sheet && root.clientWidth < 900 ? `${tray.offsetHeight + 12}px` : "";
    if (!sheet) return;
    const s = host.state(), at = side.scrollTop;
    const head = (x: LocalizedText): Child => h("header", null, h("h2", null, say(x)), button("×", () => { sheet = null; paint(); }, { class: "x", "aria-label": say(TEXT.close) }));
    const find = (placeholder: LocalizedText, go1?: (q: string) => void): Child =>
      h("form", { class: "bd-row find", onsubmit: (e: Event) => { e.preventDefault(); if (query.trim()) go1?.(query.trim()); } }, h("input", { type: "search", id: "bd-find", value: query, placeholder: say(placeholder), "aria-label": say(placeholder), autocomplete: "off", oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; if (!go1) { paintSheet(); const i = side.querySelector<HTMLInputElement>("#bd-find"); i?.focus(); i?.setSelectionRange(query.length, query.length); } } }), go1 ? h("button", { type: "submit" }, say(TEXT.ask)) : null);
    const fits = (...x: string[]): boolean => !query.trim() || x.some((y) => y.toLowerCase().includes(query.trim().toLowerCase()));
    if (sheet === "talk") {
      const list = c.history.filter((x) => !x.phases?.length || x.phases.includes(s.phase));
      mount(side, head(TEXT.talk), find(TEXT.askSearch, askFree), h("div", { class: "bd-list" }, list.map((x) => button([tx(x.question), s.asked.includes(x.id) ? h("small", null, say(TEXT.asked)) : null], () => void ask(x), { class: s.asked.includes(x.id) ? "done" : "" }))));
    } else if (sheet === "treat") {
      mount(
        side,
        head(TEXT.treat),
        find(TEXT.search),
        [...treatmentsBy(c)].map(([kind, list]) => {
          const some = list.filter((v) => fits(tx(v.name), tx(v.dose)));
          return some.length
            ? [h("h3", null, say(KIND[kind] ?? KIND.other!)), h("div", { class: "bd-list" }, some.map((v) => { const n = s.interventions.filter((r) => r.interventionId === v.id).length; return button([h("span", null, tx(v.name), v.dose ? h("small", null, tx(v.dose)) : null), v.pattern ? h("small", { class: "bd-typical" }, say(TEXT.typical)) : null, n ? h("small", { class: "tick" }, say(TEXT.given, { n })) : null], () => start(v)); }))]
            : null;
        }),
      );
    } else if (sheet === "tests") {
      const placedNow = orderStatus(c, s);
      mount(
        side,
        head(TEXT.tests),
        find(TEXT.search),
        c.investigations.filter((x) => fits(tx(x.name))).map((x) => {
          const mine = placedNow.filter((q) => q.order.investigationId === x.id), here = mine.find((q) => parseResultKey(q.order.key).phase === s.phase);
          return h(
            "article",
            null,
            h("div", { class: "bd-row between" }, h("strong", null, tx(x.name)), !here ? button(say(TEXT.order), () => void order(x.id)) : here.ready && !here.read ? button(say(TEXT.read), () => void act({ type: "read", investigationId: x.id }).then(refresh), { class: "main" }) : !here.ready ? h("small", null, say(TEXT.waiting)) : null),
            mine.filter((q) => q.read).map((q) => h("div", { class: "bd-result" }, resultView(resultFor(c, x.id, parseResultKey(q.order.key).phase)))),
          );
        }),
      );
    } else if (sheet === "decide") {
      mount(
        side,
        head(TEXT.decide),
        availableDecisions(c, s).map(({ decision: d, unlocked, decided }) => {
          const set = picks.get(d.id) ?? new Set<string>();
          return h(
            "article",
            { class: unlocked ? "" : "locked" },
            h("strong", null, tx(d.prompt)),
            decided
              ? [h("p", { class: "good" }, say(TEXT.right)), d.options.filter((x) => x.correct).map((x) => [h("p", null, tx(x.text)), h("p", { class: "note" }, tx(x.feedback))])]
              : !unlocked
                ? h("p", { class: "note" }, `${say(TEXT.locked)}: ${tx(d.need)}`)
                : [
                    h("div", { class: "bd-list" }, presentedOptions(c, d).map((x) => button(tx(x.text), () => { const q = d.kind === "single" ? new Set<string>() : new Set(set); if (d.kind === "multiple" && set.has(x.id)) q.delete(x.id); else q.add(x.id); picks.set(d.id, q); paintSheet(); }, { "aria-pressed": String(set.has(x.id)) }))),
                    wrong.has(d.id) ? h("p", { class: "bad" }, `${say(TEXT.tryAgain)} ${wrong.get(d.id)}`) : null,
                    button(say(TEXT.answer), async () => {
                      if (!set.size || !(await act({ type: "answer", decisionId: d.id, optionIds: [...set] }))) return paint();
                      if (Object.hasOwn(host.state().decisions, d.id)) wrong.delete(d.id), sound.cue("chime");
                      else wrong.set(d.id, d.options.filter((x) => set.has(x.id) && !x.correct).map((x) => tx(x.feedback)).join(" "));
                      refresh();
                    }, { class: "main", disabled: !set.size }),
                  ],
          );
        }),
        button(say(TEXT.finish), () => void end()),
      );
    } else if (sheet === "chart") {
      const exams = c.exam.filter((f) => s.examined.includes(f.id));
      mount(
        side,
        head(TEXT.chart),
        said.length ? [h("h3", null, say(TEXT.history)), said.map((x) => h("article", null, h("small", null, x.q), h("p", null, `${x.who}: ${x.a}`)))] : null,
        exams.length ? [h("h3", null, say(TEXT.findings)), exams.map((f) => h("article", null, h("small", null, tx(f.maneuver)), h("p", null, tx(f.finding)), f.pattern ? marked({ text: tx(PATTERN_NOTE), sources: f.pattern.sources }) : null))] : null,
        s.interventions.length ? [h("h3", null, say(TEXT.treatments)), s.interventions.map((r) => h("article", null, h("p", null, tx(c.interventions.find((v) => v.id === r.interventionId)?.name))))] : null,
        !said.length && !exams.length && !s.interventions.length ? h("p", null, say(TEXT.empty)) : null,
        h("p", { class: "note" }, say(c.exam.some(isTypical) ? TEXT.lookTypical : TEXT.look)),
        button(say(TEXT.finish), () => void end()),
      );
    } else reviewSheet();
    side.scrollTop = at;
  }

  async function end(): Promise<void> {
    if (!host.state().finished && !(await act({ type: "finish" }))) return paint();
    if (host.review) return host.review();
    reachedReset();
    sheet = "review";
    side.scrollTop = 0;
    view?.expose("covered");
    view?.frame("whole");
    refresh();
  }
  function reviewSheet(): void {
    const s = host.state(), r = assess(c, s), d = c.debrief;
    const names = (ids: readonly string[], from: readonly { id: string }[], name: (x: never) => string): Child => (ids.length ? h("ul", null, ids.map((id) => h("li", null, name(from.find((x) => x.id === id) as never)))) : null);
    const part = (title: LocalizedText, kids: Child): Child => (kids ? [h("h3", null, say(title)), kids] : null);
    mount(
      side,
      h("header", null, h("h2", null, tx(d.title)), button("×", () => { sheet = null; paint(); }, { class: "x", "aria-label": say(TEXT.close) })),
      h("p", { class: "big" }, `${say(TEXT.score)}: ${r.score.percent}%`),
      h("p", { class: r.safety.passed ? "good" : "bad" }, say(r.safety.passed ? TEXT.safetyOk : TEXT.safetyBad)),
      r.safety.criticalFailures.map((x) => h("p", { class: "bad" }, `${tx(c.interventions.find((v) => v.id === x.interventionId)?.name)}. ${tx(x.harm)}`)),
      part(TEXT.missedAsk, names(r.history.missingRequired, c.history, (x: HistoryItem) => tx(x.question))),
      part(TEXT.missedExam, names(r.exam.missingRequired, c.exam, (x: ExamChoice["f"]) => tx(x.maneuver))),
      part(TEXT.missedTests, names(r.investigations.essentialMissing, c.investigations, (x: { name: LocalizedText }) => tx(x.name))),
      part(TEXT.decisions, h("ul", null, r.decisions.map((x) => h("li", null, `${tx(c.decisions.find((q) => q.id === x.id)?.prompt)}: ${x.firstTryCorrect ? say(TEXT.first) : x.decided ? say(TEXT.later, { n: x.attempts }) : say(TEXT.never)}`)))),
      part(TEXT.conclusion, h("p", null, tx(d.conclusion))),
      d.teachingPoints.length ? part(TEXT.teaching, h("ul", null, d.teachingPoints.map((x) => h("li", null, tx(x))))) : null,
      part(TEXT.source, h("p", { class: "note" }, c.provenance.citation ?? tx(c.provenance.notes))),
      h("p", { class: "note" }, say(c.provenance.review?.status === "clinician-reviewed" ? TEXT.reviewed : TEXT.notReviewed)),
      h("div", { class: "bd-row" }, host.restart ? button(say(TEXT.again), () => host.restart!(), { class: "main" }) : null, host.leave ? button(tx(host.leaveLabel ?? TEXT.close), () => host.leave!()) : null),
    );
  }

  const key = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    if (sheet) sheet = null;
    else if (tool || giving || holding) reachedReset();
    else return;
    e.stopPropagation();
    paint();
  };
  root.addEventListener("keydown", key);

  /*
   * Game controllers (src/bedside/pad.ts). At the bedside both controllers work the same patient, because the
   * moves here take turns: a controller moves the ring through the controls on screen and presses one, so every
   * button is reachable without naming each. In theatre each controller holds a hand of its own (operate.ts).
   * The pointer, a finger and the keyboard keep working, and nothing here depends on a controller being plugged in.
   */
  const padBack = (): void => {
    if (sheet) sheet = null;
    else if (tool || giving || holding) reachedReset();
    else return;
    paint();
  };
  const padHand = (by: number): void => {
    const kinds = [...examsNow(bed, host.state()).keys()];
    if (!kinds.length) return;
    const now = tool ? kinds.indexOf(tool) : -1;
    const next = kinds[(now + by + kinds.length) % kinds.length];
    if (next) take(next);
  };
  const padsSay = (now: PadRead[]): void => {
    const line = padLine(now, { blocked: say(OP.padsBlocked), one: say(OP.padsOne), two: say(OP.padsTwo), keys: say(OP.padKeys) });
    padHint.hidden = !line;
    padHint.textContent = line ?? "";
  };
  const pads = padRing({ root, back: padBack, hand: padHand, changed: padsSay });

  root.classList.add("bedside-desk");
  if (!line) {
    const lead = c.patient.persona.companion && historyVoice(c, host.state()) === "companion" ? c.patient.persona.companion.name : c.patient.displayName;
    speak(tx(c.patient.persona.openingLine), tx(lead), historyVoice(c, host.state()) === "patient");
  }
  paint();
  return {
    refresh,
    view: () => view,
    dispose() {
      dead = true;
      demo++;
      pads.stop();
      if (speakTimer) clearTimeout(speakTimer);
      root.removeEventListener("keydown", key);
      root.classList.remove("bedside-desk", "bd-open");
      sound.stop();
      view?.dispose();
      mount(root);
    },
  };
}
