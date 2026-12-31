/**
 * The stand-alone bedside page: a list of cases and the bedside of the one chosen, driven by the project's own
 * engine in the browser. Built into one file by `scripts/build-bedside-page.mjs`, which embeds the cases, their
 * scenes and the body.
 */
import { BodyModelSchema, createSession, ExamPatternsSchema, OperationModelSchema, parseCase, reduce, sceneWithPatterns, t, withBody, withOperation, withPatterns, type BedsideScene, type CaseDefinition, type ClinicalAction, type LocalizedText, type SessionState } from "@clinicalcraft/core";
import { getLocale, initLocale, setLocale } from "../i18n/index.js";
import { h, mount, prefersReducedMotion } from "../ui/dom.js";
import { createDesk, type Desk } from "./desk.js";
import { createOperate, type Operate } from "./operate.js";
import { readHuman, type HumanData } from "./human-data.js";
import { say, TEXT } from "./text.js";

export interface PackedCase {
  c: unknown;
  scene: BedsideScene;
  /** Its typical examinations, when it has them (schema/patterns.ts). */
  patterns?: unknown;
  /** Its typical body model, when it has one (schema/body.ts). */
  body?: unknown;
  /** The operation written for it, when it has one (schema/operation.ts). */
  operation?: unknown;
}
export interface Pack {
  title: LocalizedText;
  lead: LocalizedText;
  groups: { name: LocalizedText; cases: string[] }[];
  cases: Record<string, PackedCase>;
}
declare global {
  interface Window {
    CC_BEDSIDE?: { pack: string; human: string };
    claude?: { hot?: { data?: unknown; ready?: (fn: (data: unknown) => void) => void; snapshot?: (fn: () => unknown) => void } };
  }
}
interface Saved {
  locale?: "en" | "zh-CN";
  id?: string | null;
  actions?: ClinicalAction[];
}

async function unpack(b64: string): Promise<ArrayBuffer> {
  const s = atob(b64), bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

export function run(root: HTMLElement, pack: Pack, human: HumanData, saved: Saved = {}): void {
  initLocale(saved.locale ?? "en");
  let desk: Desk | null = null, id: string | null = null, actions: ClinicalAction[] = [];
  const tx = (x: LocalizedText): string => t(x, getLocale());
  window.claude?.hot?.snapshot?.(() => ({ locale: getLocale(), id, actions }) satisfies Saved);

  const list = (): void => {
    desk?.dispose();
    desk = null;
    id = null;
    actions = [];
    mount(
      root,
      h(
        "div",
        { class: "cases" },
        h("header", null, h("h1", null, tx(pack.title)), h("button", { type: "button", onclick: () => { setLocale(getLocale() === "en" ? "zh-CN" : "en"); list(); } }, say(TEXT.language))),
        h("p", { class: "lead" }, tx(pack.lead)),
        pack.groups.map((g) =>
          h(
            "section",
            null,
            h("h2", null, tx(g.name)),
            h(
              "div",
              { class: "grid" },
              g.cases.map((k) => {
                const c = pack.cases[k]!.c as CaseDefinition, p = c.patient;
                return h("button", { type: "button", onclick: () => open(k) }, h("strong", null, tx(c.title)), h("span", null, `${tx(p.displayName)}, ${say(p.ageUnit === "days" ? TEXT.days : p.ageUnit === "months" ? TEXT.months : TEXT.years, { n: p.age })}. ${tx(p.chiefComplaint)}`));
              }),
            ),
          ),
        ),
        h("p", { class: "small" }, `${say(TEXT.notReviewed)} ${say(TEXT.look)}`),
      ),
    );
  };
  const open = (k: string, before: ClinicalAction[] = []): void => {
    const found = pack.cases[k];
    if (!found) return list();
    const parsed = parseCase(found.c);
    if (!parsed.ok) throw new Error(`case ${k} does not parse`);
    const typical = found.patterns ? ExamPatternsSchema.parse(found.patterns) : null;
    const alive = withBody(withPatterns(parsed.value, typical), found.body ? BodyModelSchema.parse(found.body) : null);
    const c = withOperation(alive, found.operation ? OperationModelSchema.parse(found.operation) : null);
    mount(root, h("p", { class: "wait" }, say(TEXT.loading)));
    // the words show before the body is made
    setTimeout(() => {
      let s: SessionState = createSession(c);
      id = k;
      actions = [];
      const send = (a: ClinicalAction): { ok: true } | { ok: false; message: string } => {
        const r = reduce(c, s, a);
        if (r.rejected) return { ok: false, message: r.rejected.message };
        s = r.state;
        actions.push(a);
        return { ok: true };
      };
      send({ type: "start" });
      for (const a of before.slice(1)) send(a);
      const el = h("main", { class: "desk" });
      const theatre = h("main", { class: "theatre", hidden: true });
      mount(root, [el, theatre]);
      let operate: Operate | null = null;
      const toTheatre = (): void => {
        theatre.hidden = false;
        el.hidden = true;
        operate?.dispose();
        operate = createOperate(theatre, {
          c,
          state: () => s,
          act: send,
          reducedMotion: prefersReducedMotion,
          close: () => {
            operate?.dispose();
            operate = null;
            theatre.hidden = true;
            el.hidden = false;
            desk?.refresh();
          },
        });
      };
      desk?.dispose();
      desk = createDesk(el, {
        c,
        scene: sceneWithPatterns(found.scene, typical),
        human,
        state: () => s,
        act: send,
        reducedMotion: prefersReducedMotion,
        setLocale: (l) => {
          setLocale(l);
          open(k, actions);
        },
        leave: list,
        leaveLabel: TEXT.cases,
        restart: () => open(k),
        operate: toTheatre,
      });
    }, 30);
  };
  if (saved.id) open(saved.id, saved.actions);
  else list();
}

async function boot(): Promise<void> {
  const root = document.getElementById("bedside"), data = window.CC_BEDSIDE;
  if (!root || !data) return;
  const [pack, body] = await Promise.all([unpack(data.pack), unpack(data.human)]);
  const p = JSON.parse(new TextDecoder().decode(pack)) as Pack, human = readHuman(body);
  const go = (saved: unknown): void => run(root, p, human, (saved ?? {}) as Saved);
  const hot = window.claude?.hot;
  if (hot?.ready) hot.ready(go);
  else go(hot?.data);
}
if (typeof document !== "undefined") void boot();
