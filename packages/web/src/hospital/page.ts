/**
 * The hospital page (docs/HOSPITAL.md): walk one of the two hospitals, alone or as two people, and open the patient
 * in front of you — the bedside view, worked by hand, and for some of them an operation — then walk on. Built by
 * `scripts/hospital-page.ts` into a folder: this program, the hospitals, one file per patient, fetched when needed.
 *
 * Nothing here decides anything clinical: the world draws and moves, the bedside and the engine do the rest.
 */
import { t, type EquipmentCatalog, type FacilityDefinition, type LocalizedText, type VitalsSnapshot } from "@clinicalcraft/core";
import { padRing, padsAllowed, type PadWatch } from "../bedside/pad.js";
import { readHuman, type HumanData } from "../bedside/human-data.js";
import type { PackedCase } from "../bedside/page.js";
import { say as bedsideSay, TEXT as BEDSIDE } from "../bedside/text.js";
import type { InteractionTarget, WorldApi, WorldSave } from "../contracts.js";
import { detectLocale, getLocale, initLocale, setLocale } from "../i18n/index.js";
import { h, mount, prefersReducedMotion, type Child } from "../ui/dom.js";
import { createWorld } from "../world/index.js";
import { admit, bedside, fill, keep, patientAt, slotOf, type Entry, type Seats } from "./rounds.js";
import { KEYS, say, TEXT } from "./text.js";
import { openVisit, type Progress, type Visit } from "./visit.js";
import { walkPads, type Who } from "./walk-pads.js";

interface Hospitals {
  list: { id: string; name: LocalizedText; table: string }[];
}
interface Place {
  facility: FacilityDefinition;
  catalogs: EquipmentCatalog[];
}
interface Saved {
  locale?: "en" | "zh-CN";
  hospital?: string;
  seats?: Record<string, Seats>;
  at?: WorldSave | null;
  progress?: Record<string, Progress>;
  sound?: boolean;
  inside?: boolean;
}
declare global {
  interface Window {
    /** Hooks of the browser tests (e2e/hospital-page.spec.ts). */
    CC_HOSPITAL?: Record<string, unknown>;
  }
}

const KEEP = "clinicalcraft.hospital.1";
const started = performance.now();

async function read<T>(file: string): Promise<T> {
  const r = await fetch(new URL(file, document.baseURI));
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  return (await r.json()) as T;
}
async function unpack(b64: string): Promise<ArrayBuffer> {
  const s = atob(b64), bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export async function run(root: HTMLElement, saved: Saved): Promise<void> {
  initLocale(saved.locale ?? detectLocale());
  const canvas = h("canvas", { class: "ho-canvas", tabindex: "-1" }), hud = h("div", { class: "ho-hud" }), panel = h("div", { class: "ho-panel", hidden: true });
  const over = h("div", { class: "ho-over", hidden: true }), veil = h("div", { class: "ho-veil on" }), toast = h("p", { class: "ho-toast", role: "status", "aria-live": "polite", hidden: true });
  const stage = h("div", { class: "ho-stage" }, canvas, hud);
  mount(root, stage, panel, over, veil, toast);
  mount(veil, h("p", null, say(TEXT.loading)));

  const [{ list: hospitals }, entries] = await Promise.all([read<Hospitals>("data/hospitals.json"), read<Entry[]>("data/patients.json")]);
  const byId = new Map(entries.map((e) => [e.id, e])), operations = new Set(entries.filter((e) => e.operation).map((e) => e.id));
  const places = new Map<string, Promise<Place>>();
  const placeOf = (id: string): Promise<Place> => {
    if (!places.has(id)) places.set(id, read<Place>(`data/${id}.json`));
    return places.get(id)!;
  };
  const files = new Map<string, Promise<Record<string, string>>>();
  const caseOf = async (id: string): Promise<PackedCase> => {
    const { file } = byId.get(id)!;
    if (!files.has(file)) files.set(file, read<Record<string, string>>(file));
    return JSON.parse(new TextDecoder().decode(await unpack((await files.get(file)!)[id]!))) as PackedCase;
  };
  let human: Promise<HumanData> | null = null;
  const body = (): Promise<HumanData> => (human ??= read<{ human: string }>("data/human.json").then(async (x) => readHuman(await unpack(x.human))));

  const progress: Record<string, Progress> = { ...(saved.progress ?? {}) };
  const seatsIn: Record<string, Seats> = {};
  const live = new Map<string, VitalsSnapshot>();
  let hospital = hospitals.find((x) => x.id === saved.hospital) ?? hospitals[0]!;
  let place!: Place, world!: WorldApi, soundOn = saved.sound ?? true, inside = !!saved.inside, two = false, busy = false;
  let visit: Visit | null = null, ring: PadWatch | null = null, closing: (() => void) | null = null, walkingTo: AbortController | null = null, region = "", mapTimer = 0;
  const aims: [InteractionTarget | null, InteractionTarget | null] = [null, null];
  const touch = matchMedia("(pointer: coarse)").matches;
  const loc = (): "en" | "zh-CN" => getLocale();
  const tx = (x: LocalizedText | undefined): string => (x ? t(x, loc()) : "");
  const seats = (): Seats => seatsIn[hospital.id]!;
  const begun = (): Set<string> => new Set(Object.keys(progress).filter((k) => progress[k]!.actions.length > 1));

  /* ---------- what is kept ---------- */
  const snapshot = (): Saved => ({ locale: loc(), hospital: hospital.id, seats: seatsIn, at: world?.serialize() ?? null, progress, sound: soundOn, inside });
  const store = (): void => {
    try {
      localStorage.setItem(KEEP, JSON.stringify(snapshot()));
    } catch {
      /* a page that may not keep anything starts fresh next time */
    }
  };
  window.claude?.hot?.snapshot?.(snapshot);
  addEventListener("pagehide", store);

  /* ---------- sound ---------- */
  let audio: AudioContext | null = null, stepBuffer: AudioBuffer | null = null;
  const sound = (kind: string): void => {
    if (!soundOn || !inside) return;
    try {
      audio ??= new AudioContext();
      if (audio.state === "suspended") void audio.resume();
      if (!stepBuffer) {
        stepBuffer = audio.createBuffer(1, audio.sampleRate * 0.12, audio.sampleRate);
        const d = stepBuffer.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-i / d.length) * 7);
      }
      const src = audio.createBufferSource(), low = audio.createBiquadFilter(), gain = audio.createGain();
      src.buffer = stepBuffer;
      low.type = "lowpass";
      // a soft shoe on vinyl; a door's latch
      low.frequency.value = kind === "step" ? 380 + Math.random() * 160 : 900;
      gain.gain.value = kind === "step" ? 0.16 : 0.24;
      src.playbackRate.value = kind === "door" ? 0.45 : 0.9 + Math.random() * 0.2;
      src.connect(low).connect(gain).connect(audio.destination);
      src.start();
    } catch {
      /* no sound on this device */
    }
  };

  /* ---------- small things on screen ---------- */
  let toastTimer = 0;
  const tell = (text: string, ms = 4200): void => {
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toast.hidden = true), ms);
  };
  const button = (text: string, onclick: () => void, attrs: Record<string, unknown> = {}): HTMLButtonElement => h("button", { type: "button", onclick, ...attrs }, text);
  const placeEl = h("p", { class: "ho-place" }), prompts = [h("div", { class: "ho-prompt" }), h("div", { class: "ho-prompt" })] as const;
  const top = h("nav", { class: "ho-top" }), joystick = h("div", { class: "ho-stick", hidden: !touch }, h("i")), dots = [h("i", { class: "ho-dot" }), h("i", { class: "ho-dot" })] as const;
  mount(hud, placeEl, top, dots[0], dots[1], prompts[0], prompts[1], joystick);

  const hintOf = (g: InteractionTarget): string => (g.kind === "door" ? say(TEXT.open) : g.kind === "patient" ? say(TEXT.examine) : g.kind === "staff" ? say(TEXT.talk) : g.kind === "elevator" ? g.hint.replace(/^E\s*·\s*/, "") : say(TEXT.use));
  const paintPrompt = (who: Who): void => {
    const g = aims[who], el = prompts[who];
    el.hidden = !g;
    if (!g) return mount(el);
    const how = who === 1 || (pads.count() > 0 && !two) ? TEXT.padA : touch ? TEXT.tap : TEXT.press;
    mount(el, h("button", { type: "button", tabindex: "-1", onclick: () => world.press(who) }, h("small", null, say(how)), h("strong", null, g.name), h("span", null, hintOf(g))));
  };
  const paintHud = (): void => {
    mount(
      top,
      button(say(TEXT.patients), () => showPatients()),
      button(say(TEXT.map), () => showMap()),
      button(say(TEXT.menu), () => showMenu()),
    );
    hud.classList.toggle("two", two);
    dots[1].hidden = !two;
    placeEl.textContent = region;
    paintPrompt(0);
    paintPrompt(1);
  };

  /* ---------- windows over the walk ---------- */
  const shut = (): void => {
    ring?.stop();
    ring = null;
    clearInterval(mapTimer);
    panel.hidden = true;
    mount(panel);
    const after = closing;
    closing = null;
    after?.();
    if (!visit && inside && !busy) {
      world.pause(false);
      canvas.focus({ preventScroll: true });
    }
  };
  const show = (kind: string, title: string, content: Child, opts: { closable?: boolean; onClose?: () => void } = {}): void => {
    ring?.stop();
    clearInterval(mapTimer);
    world.pause(true);
    closing = opts.onClose ?? null;
    panel.hidden = false;
    const closable = opts.closable !== false;
    const box = h("section", { class: `ho-box ${kind}`, role: "dialog", "aria-modal": "true", "aria-label": title }, h("header", null, h("h2", null, title), closable ? button(say(TEXT.close), shut, { class: "quiet" }) : null), content);
    mount(panel, box);
    ring = padRing({ root: panel, back: () => closable && shut(), hand: () => {} });
    (box.querySelector<HTMLElement>("[data-first]") ?? box.querySelector<HTMLElement>(".main") ?? box.querySelector<HTMLElement>("button"))?.focus({ preventScroll: true });
  };
  panel.addEventListener("pointerdown", (e) => {
    if (e.target === panel && inside && panel.querySelector(".ho-box > header .quiet")) shut();
  });
  addEventListener("keydown", (e) => {
    if (visit || busy || !inside) return;
    const typing = ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName ?? "");
    if (!panel.hidden && (e.code === "Escape" || (!typing && e.code === "KeyP"))) {
      e.preventDefault();
      e.stopPropagation();
      shut();
    } else if (panel.hidden && e.code === "KeyP") {
      e.preventDefault();
      showPatients();
    }
  }, true);

  const status = (id: string): string => (progress[id]?.finished ? say(TEXT.finished) : begun().has(id) ? say(TEXT.begun) : "");
  const card = (e: Entry, act: Child): HTMLElement =>
    h("li", { dataset: { patient: e.id } }, h("div", null, h("strong", null, e.name[loc()]), h("span", null, `${e.about[loc()]} · ${say(TEXT.minutes, { n: e.minutes })}`), h("p", null, e.complaint[loc()]), e.operation || status(e.id) ? h("p", { class: "tags" }, e.operation ? h("em", null, `${say(TEXT.operation)}: ${e.operation[loc()]}`) : null, status(e.id) ? h("em", { class: "state" }, status(e.id)) : null) : null), h("div", { class: "acts" }, act));

  function showPatients(): void {
    const input = h("input", { type: "search", placeholder: say(TEXT.search), "aria-label": say(TEXT.search) }), lists = h("div", { class: "lists" });
    const paint = (): void => {
      const q = input.value.trim().toLowerCase(), hit = (e: Entry): boolean => !q || [e.name, e.about, e.complaint].some((x) => x.en.toLowerCase().includes(q) || x["zh-CN"].includes(q));
      const here = new Set(Object.values(seats()));
      const order = Object.values(seats()).map((id) => byId.get(id)!);
      const mine = order.filter(hit), rest = entries.filter((e) => !here.has(e.id) && hit(e));
      const acts = (e: Entry): Child => [button(say(TEXT.walk), () => void goTo(e.id, true), { class: "main" }), button(say(TEXT.jump), () => void goTo(e.id, false))];
      mount(
        lists,
        mine.length ? [h("h3", null, say(TEXT.here)), h("ul", null, mine.map((e) => card(e, acts(e))))] : null,
        rest.length ? [h("h3", null, say(TEXT.others)), h("p", { class: "note" }, say(TEXT.othersLead)), h("ul", null, rest.map((e) => card(e, acts(e))))] : null,
        !mine.length && !rest.length ? h("p", { class: "note" }, say(TEXT.nobody)) : null,
      );
    };
    input.addEventListener("input", paint);
    paint();
    show("patients", say(TEXT.patients), [input, lists]);
    if (!touch) input.focus();
  }

  function showMap(): void {
    const c = h("canvas", { class: "map", width: "1200", height: "840", role: "img", "aria-label": say(TEXT.map) });
    const levels = world.levels(loc());
    let level = world.position.level;
    const draw = (): void => world.drawMap(c, { big: true, waypoint: null, locale: loc(), ...(levels.length > 1 ? { level } : {}) });
    const tabs = h("div", { class: "row" });
    const paint = (): void => {
      mount(tabs, levels.length > 1 ? levels.map((l) => button(l.name, () => { level = l.id; paint(); }, { "aria-pressed": String(l.id === level) })) : null);
      draw();
    };
    show("map", say(TEXT.map), [tabs, c]);
    paint();
    mapTimer = window.setInterval(draw, 400);
  }

  const help = (): Child => h("dl", { class: "keys" }, KEYS.map((k) => [h("dt", null, tx(k.how)), h("dd", null, tx(k.what))]), h("dd", { class: "wide" }, bedsideSay(BEDSIDE.notReviewed)));

  function showMenu(): void {
    show("menu", say(TEXT.menu), [
      h("div", { class: "row" },
        button(say(TEXT.resume), shut, { class: "main" }),
        button(say(two ? TEXT.one : TEXT.two), () => { setTwo(!two); shut(); }),
        button(say(soundOn ? TEXT.soundOn : TEXT.soundOff), () => { soundOn = !soundOn; store(); showMenu(); }),
        button(say(TEXT.language), () => void swapLanguage()),
      ),
      h("h3", null, say(TEXT.hospital)),
      h("div", { class: "row" }, hospitals.map((x) => button(tx(x.name), () => void enterHospital(x), { "aria-pressed": String(x.id === hospital.id) }))),
      h("h3", null, say(TEXT.help)),
      help(),
    ]);
  }

  async function swapLanguage(): Promise<void> {
    setLocale(loc() === "en" ? "zh-CN" : "en");
    const at = world.serialize();
    shut();
    await build(at);
    if (inside) showMenu();
    else welcome();
    store();
  }

  function welcome(): void {
    show(
      "welcome",
      say(TEXT.title),
      [
        h("p", { class: "lead" }, say(TEXT.lead)),
        h("div", { class: "row" }, hospitals.map((x) => button(tx(x.name), () => void enterHospital(x), { "aria-pressed": String(x.id === hospital.id) }))),
        h("div", { class: "row" }, button(say(TEXT.enter), walkIn, { class: "main big", "data-first": "" }), button(say(TEXT.language), () => void swapLanguage())),
        help(),
      ],
      { closable: false },
    );
  }
  function walkIn(): void {
    inside = true;
    hud.hidden = false;
    shut();
    world.start();
    world.pause(false);
    paintHud();
    if (!touch) tell(say(TEXT.lookHint), 6500);
  }

  /* ---------- going places ---------- */
  const fade = async (on: boolean, words = ""): Promise<void> => {
    mount(veil, words ? h("p", null, words) : null);
    veil.classList.toggle("on", on);
    await wait(prefersReducedMotion() ? 30 : 320);
  };
  /** The spot beside a patient's bed, clear of every other thing. */
  const spotFor = (slotId: string): { x: number; z: number; yaw: number; pitch: number; level?: string } => {
    const f = place.facility, slot = f.patientSlots.find((s) => s.id === slotId)!;
    const bed = slot.bed ? f.placements.find((p) => p.id === slot.bed) : undefined;
    const type = bed ? place.catalogs.flatMap((c) => c.equipment).find((e) => e.id === bed.type) : undefined;
    const room = f.rooms.find((r) => r.id === slot.room), level = slot.level ?? room?.level;
    const spot = bedside(slot, type ? { w: type.footprint.w, d: type.footprint.d } : null, (x, z) => world.free(x, z, level));
    return { ...spot, ...(level ? { level } : {}) };
  };

  async function goTo(id: string, onFoot: boolean): Promise<void> {
    const e = byId.get(id)!, r = admit(e, seats(), place.facility.patientSlots, begun(), operations);
    if (r.seats !== seats()) {
      seatsIn[hospital.id] = r.seats;
      world.seat(patientAt(e, place.facility.patientSlots.find((s) => s.id === r.slot)!, loc()));
    }
    shut();
    store();
    const spot = spotFor(r.slot);
    const jump = async (): Promise<void> => {
      await fade(true);
      world.teleport(spot.x, spot.z, spot.yaw, spot.level, spot.pitch);
      await wait(60);
      await fade(false);
    };
    if (!onFoot) return jump();
    world.setWaypoint({ x: spot.x, z: spot.z, ...(spot.level ? { level: spot.level } : {}), label: e.name[loc()] });
    tell(say(TEXT.walking), 5000);
    const stop = (walkingTo = new AbortController());
    try {
      await world.walkTo(spot, stop.signal);
      const p = world.position;
      if (Math.hypot(p.x - spot.x, p.z - spot.z) < 1.2) world.teleport(p.x, p.z, spot.yaw, p.level, spot.pitch);
    } catch (err) {
      // the player took over, or there was no way
      if (!/interrupt|abort|teleport|reset|dispos/i.test(String(err))) {
        tell(say(TEXT.cannotWalk));
        await jump();
      }
    } finally {
      world.setWaypoint(null);
    }
  }

  /* ---------- a patient, an operation ---------- */
  async function openPatient(id: string): Promise<void> {
    if (busy || visit) return;
    busy = true;
    walkingTo?.abort();
    shut();
    world.pause(true);
    await fade(true, bedsideSay(BEDSIDE.loading));
    try {
      const [packed, h3] = await Promise.all([caseOf(id), body()]);
      await wait(20);
      world.rest(true);
      over.hidden = false;
      visit = openVisit({
        root: over,
        packed,
        human: h3,
        before: progress[id]?.finished ? [] : (progress[id]?.actions ?? []),
        leaveLabel: TEXT.backToWard,
        progress: (p, vitals) => {
          progress[id] = { actions: [...p.actions], finished: p.finished || (!!progress[id]?.finished && p.actions.length > 1) };
          live.set(id, vitals);
          store();
        },
        leave: () => void leavePatient(),
        sound: { on: () => soundOn, toggle: () => void (soundOn = !soundOn) },
        locale: () => void (relocale = true),
      });
    } catch (err) {
      console.error(err);
      over.hidden = true;
      world.rest(false);
      world.pause(false);
      tell(say(TEXT.failed), 8000);
    }
    busy = false;
    await fade(false);
  }
  let relocale = false;
  async function leavePatient(): Promise<void> {
    if (busy || !visit) return;
    busy = true;
    await fade(true);
    visit.dispose();
    visit = null;
    over.hidden = true;
    if (relocale) await build(world.serialize());
    relocale = false;
    world.rest(false);
    busy = false;
    paintHud();
    world.pause(false);
    canvas.focus({ preventScroll: true });
    await fade(false);
  }

  /** The patient goes to the table, the operation opens over the theatre, and they come back to their bed. */
  let leaving: (() => void) | null = null;
  async function openOperation(id: string): Promise<void> {
    if (busy || visit) return;
    busy = true;
    walkingTo?.abort();
    shut();
    world.pause(true);
    await fade(true, say(TEXT.goingIn));
    const home = world.position, slot = slotOf(seats(), id)!, f = place.facility, table = f.placements.find((p) => p.id === hospital.table)!;
    const level = table.level ?? f.rooms.find((r) => r.id === table.room)?.level ?? world.levels()[0]!.id;
    const there = f.patientSlots.find((s) => s.bed === table.id);
    if (there && seats()[there.id] && there.id !== slot) world.unseat(there.id);
    // whoever came with them waits on the ward
    const e = byId.get(id)!, bed = f.patientSlots.find((s) => s.id === slot)!, { companion: _waits, ...alone } = patientAt(e, bed, loc());
    world.seat(alone);
    world.placePatient(slot, { x: table.x, z: table.z, level, rot: table.rot ?? 0, posture: "lying", support: table.id });
    const spot = bedside({ x: table.x, z: table.z, rot: table.rot ?? 0, posture: "lying" }, { w: 1.4, d: 2 }, (x, z) => world.free(x, z, level));
    world.teleport(spot.x, spot.z, spot.yaw, level, spot.pitch);
    await wait(150);
    await fade(false);
    const frame = h("iframe", { class: "ho-operation", title: tx(e.operation), src: new URL(`operations/${id}.html#${loc()}`, document.baseURI).href, allow: "gamepad; autoplay" });
    await wait(prefersReducedMotion() ? 100 : 900);
    await fade(true, say(TEXT.goingIn));
    world.rest(true);
    over.hidden = false;
    leaving = () => void back();
    const leave = button(say(TEXT.backFromTheatre), () => void back(), { class: "ho-leave" });
    mount(over, frame, leave);
    await new Promise<void>((done) => {
      frame.addEventListener("load", () => done(), { once: true });
      setTimeout(done, 15000);
    });
    busy = false;
    await fade(false);
    frame.contentWindow?.focus();
    async function back(): Promise<void> {
      if (busy) return;
      busy = true;
      leaving = null;
      await fade(true);
      over.hidden = true;
      mount(over);
      world.placePatient(slot, null);
      world.seat(patientAt(e, bed, loc()));
      if (there && seats()[there.id] && there.id !== slot) world.seat(patientAt(byId.get(seats()[there.id]!)!, there, loc()));
      world.teleport(home.x, home.z, home.yaw, home.level, home.pitch);
      world.rest(false);
      busy = false;
      world.pause(false);
      canvas.focus({ preventScroll: true });
      await wait(60);
      await fade(false);
    }
  }

  /** The bed someone is in stands for whoever is in it. */
  const inBed = (g: InteractionTarget): InteractionTarget => {
    if (g.kind !== "equipment") return g;
    const slot = place.facility.patientSlots.find((s) => s.bed === g.placementId), who = byId.get(slot ? (seats()[slot.id] ?? "") : "");
    return slot && who ? { kind: "patient", slotId: slot.id, caseId: who.id, name: who.name[loc()], hint: g.hint } : g;
  };
  const use = (aimed: InteractionTarget): void => {
    const g = inBed(aimed);
    if (g.kind === "patient") {
      const e = byId.get(g.caseId);
      if (!e) return;
      const going = begun().has(e.id) && !progress[e.id]?.finished;
      if (!e.operation && !going) return void openPatient(e.id);
      return show("person", e.name[loc()], [
        h("p", null, `${e.about[loc()]}. ${e.complaint[loc()]}`),
        h("div", { class: "row" },
          button(say(going ? TEXT.resumeCase : TEXT.examine), () => void openPatient(e.id), { class: "main" }),
          e.operation ? button(`${say(TEXT.operate)}: ${e.operation[loc()]}`, () => void openOperation(e.id)) : null,
          going ? button(say(TEXT.restart), () => { delete progress[e.id]; void openPatient(e.id); }) : null,
        ),
      ]);
    }
    if (g.kind === "staff") {
      const s = place.facility.staff.find((x) => x.id === g.staffId);
      world.setStaffSpeaking(g.staffId, true);
      return show("person", g.name, [h("p", { class: "said" }, tx(s?.greeting)), h("div", { class: "row" }, button(say(TEXT.staffAsk), () => showPatients(), { class: "main" }), button(say(TEXT.map), () => showMap()))], { onClose: () => world.setStaffSpeaking(g.staffId, false) });
    }
    if (g.kind === "elevator") {
      if (!g.inside) return;
      return show("person", say(TEXT.floor), h("div", { class: "row" }, world.levels(loc()).filter((l) => g.stops.includes(l.id)).reverse().map((l) => button(l.id === g.level ? `${l.name} · ${say(TEXT.youAreHere)}` : l.name, () => { shut(); void world.rideElevator(g.connectorId, l.id).catch((err: unknown) => tell(String((err as Error).message ?? err))); }, l.id === g.level ? { disabled: true } : {}))));
    }
    if (g.kind === "equipment") {
      const type = place.catalogs.flatMap((c) => c.equipment).find((x) => x.id === g.type);
      return show("person", g.name, [type?.description ? h("p", null, tx(type.description)) : null, type?.usage ? [h("h3", null, say(TEXT.equipment)), h("p", null, tx(type.usage))] : null]);
    }
  };

  /* ---------- the world ---------- */
  function setTwo(on: boolean, quiet = false): void {
    two = on;
    world.second(on);
    aims[1] = null;
    paintHud();
    if (quiet) return;
    if (on) tell(say(pads.count() > 1 ? TEXT.player2 : pads.count() ? TEXT.player2Pad : TEXT.player2None), 6000);
  }

  async function build(at: WorldSave | null): Promise<void> {
    place = await placeOf(hospital.id);
    seatsIn[hospital.id] ??= keep(saved.seats?.[hospital.id], entries, place.facility.patientSlots) ?? fill(entries, place.facility.patientSlots);
    world?.dispose();
    aims[0] = aims[1] = null;
    const slots = place.facility.patientSlots;
    world = createWorld({
      canvas,
      facility: place.facility,
      catalogs: place.catalogs,
      patients: slots.flatMap((s) => (seats()[s.id] ? [patientAt(byId.get(seats()[s.id]!)!, s, loc())] : [])),
      settings: () => ({ sound: soundOn, bob: !prefersReducedMotion(), pointer: !touch, sensitivity: 1, quality: touch ? "medium" : "high", locale: loc() }),
      saved: at && at.facilityId === place.facility.id ? at : null,
      vitals: (slot) => live.get(seats()[slot] ?? "") ?? byId.get(seats()[slot] ?? "")?.vitals ?? null,
      models: { baseUrl: new URL("./", document.baseURI).href },
      look: "lifelike",
      autoDoors: true,
      callbacks: {
        onInteract: (g) => use(g),
        onTarget: (g, _b, who = 0) => {
          aims[who] = g && inBed(g);
          paintPrompt(who);
        },
        onMove: (m) => {
          region = m.levelName ? `${m.region} · ${m.levelName}` : m.region;
          if (placeEl.textContent !== region) placeEl.textContent = region;
        },
        onBlock: () => false,
        onToast: (title, text) => tell(text ? `${title}. ${text}` : title),
        onSound: sound,
        onShortcut: (a) => {
          if (a === "map") showMap();
          if (a === "pause") showMenu();
          if (a === "inventory" || a === "journal") showPatients();
        },
        onPauseRequest: () => {},
      },
    });
    if (two) world.second(true);
    if (inside) world.start();
  }

  async function enterHospital(x: (typeof hospitals)[number]): Promise<void> {
    if (x.id === hospital.id) return inside ? shut() : undefined;
    busy = true;
    await fade(true, say(TEXT.loading));
    hospital = x;
    await build(null);
    busy = false;
    if (inside) shut();
    else welcome();
    paintHud();
    store();
    await wait(60);
    await fade(false);
  }

  /* ---------- controllers and touch ---------- */
  const pads = walkPads({
    walking: () => inside && !busy && !visit && panel.hidden && over.hidden,
    two: () => two,
    steer: (who, s) => world.steer(who, s),
    press: (b, who) => {
      if (b === "use") world.press(who);
      else if (b === "patients") showPatients();
      else if (b === "map") showMap();
      else if (b === "menu") who === 1 && pads.count() > 1 ? setTwo(false, true) : showMenu();
    },
    away: () => (leaving ? leaving() : visit ? void leavePatient() : undefined),
    join: () => setTwo(true),
    changed: (n) => {
      if (two && n === 0) setTwo(false, true);
      if (inside && n) tell(say(n > 1 ? TEXT.padJoin : TEXT.padOn), 6000);
      paintHud();
    },
  });
  if (touch) {
    const knob = joystick.firstElementChild as HTMLElement;
    let id: number | null = null;
    const move = (e: PointerEvent): void => {
      if (e.pointerId !== id) return;
      const r = joystick.getBoundingClientRect(), half = r.width / 2;
      let x = (e.clientX - r.left - half) / half, y = (e.clientY - r.top - half) / half;
      const d = Math.hypot(x, y);
      if (d > 1) (x /= d), (y /= d);
      knob.style.transform = `translate(${x * half * 0.6}px, ${y * half * 0.6}px)`;
      world.steer(0, { forward: -y, side: x, lookX: 0, lookY: 0, sprint: d > 1.5 });
    };
    joystick.addEventListener("pointerdown", (e) => {
      id = e.pointerId;
      try {
        joystick.setPointerCapture(id);
      } catch {
        /* the finger has already gone */
      }
      move(e);
    });
    joystick.addEventListener("pointermove", move);
    for (const end of ["pointerup", "pointercancel"] as const)
      joystick.addEventListener(end, (e) => {
        if (e.pointerId !== id) return;
        id = null;
        knob.style.transform = "";
        world.steer(0, null);
      });
  }

  await build(saved.at ?? null);
  window.CC_HOSPITAL = {
    get world() { return world; },
    get seats() { return seats(); },
    get visit() { return visit; },
    get two() { return two; },
    get hospital() { return hospital.id; },
    entries, goTo, openPatient, openOperation, padsAllowed,
    readyAfter: Math.round(performance.now() - started),
  };
  hud.hidden = !inside;
  paintHud();
  if (inside) world.pause(false);
  else welcome();
  await wait(80);
  await fade(false);
}

function boot(): void {
  const root = document.getElementById("hospital");
  if (!root) return;
  let kept: Saved = {};
  try {
    kept = JSON.parse(localStorage.getItem(KEEP) ?? "{}") as Saved;
  } catch {
    /* nothing kept */
  }
  const go = (data: unknown): void => {
    const hot = (data ?? null) as Saved | null;
    run(root, hot ?? { ...kept, inside: false }).catch((err: unknown) => {
      console.error(err);
      mount(root, h("p", { class: "ho-fail" }, say(TEXT.failed)));
    });
  };
  const hot = window.claude?.hot;
  if (hot?.ready) hot.ready(go);
  else go(hot?.data);
}
boot();
