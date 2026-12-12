/**
 * The one gate every new in-world start passes (`ClinicalCraftApp.startCase`, docs/EMBODIED.md §2.1): a place the case
 * does not offer with the line-up and team scenario chosen is never sent — a toast says so and the place rows are
 * brought into view (the picker's own `#place-unavailable` says why as the choice stands: nothing is kept under it),
 * and nothing of the current encounter, the case's save or a new session is touched; a place it offers goes on to the
 * start, and so does any place out of in-world mode (the session says why: `not_embodied`). A start in a place that did
 * not happen is kept worded when shown (`placeRefusal.words`), in the UI language then. Run on the app's own method
 * with a stand-in for the app (the web's unit tests have no DOM).
 */
import { describe, expect, it } from "vitest";
import { caseIndexEntry } from "@clinicalcraft/agent";
import type { CaseDefinition } from "@clinicalcraft/core";
import { setLocale } from "../i18n/index.js";
import { lapCholeTeamCase } from "../ui/panels/__fixtures__/lap-chole-sit.js";
import { ClinicalCraftApp } from "./app.js";
import { placePaths } from "./content.js";
import type { PlaceRefusal, StartChoice } from "./places.js";

/**
 * A stand-in for the app as far as the start's gate reads it: the case loaded, its card, the start's choices; everything
 * a start goes on to touch past the gate — the encounter ended, the save, the facility the session is built in — is
 * recorded, and the facility is never found (the start stops there).
 */
function standIn(def: CaseDefinition, choice: StartChoice, embodiment: "embodied" | "clinical" = "embodied", save: unknown = null) {
  const touched: string[] = [];
  const toasts: { title: string; body: string }[] = [];
  const renders: string[] = [];
  const card = caseIndexEntry(JSON.parse(JSON.stringify(def)), "test")!;
  const app = {
    starting: false,
    game: null,
    placeRefusal: null as PlaceRefusal | null,
    startChoice: choice,
    preferredEmbodiment: () => embodiment,
    // a bundled case carries its solution: nothing is fetched
    placePaths: placePaths(async () => Promise.reject(new Error("nothing to fetch"))),
    content: {
      cards: [{ ...card, source: "bundled" as const }],
      loadCase: async () => ({ ok: true, def }),
      facilities: {
        get: (id: string) => {
          touched.push(`facility ${id}`);
          return undefined;
        },
      },
    },
    saves: {
      caseSave: () => {
        touched.push("save read");
        return save;
      },
      get data() {
        touched.push("save data");
        return { sessions: {}, worlds: {} };
      },
      write: () => touched.push("save write"),
    },
    endGame: async () => touched.push("endGame"),
    intro: { render: () => renders.push("intro"), startNote: () => undefined, revealPlaceRows: () => renders.push("rows in view") },
    toast: (title: string, body: string) => toasts.push({ title, body }),
  };
  const start = (resume = false) => (ClinicalCraftApp.prototype.startCase as (this: unknown, c: string, f: string, r: boolean) => Promise<void>).call(app, def.id, "theatre-hospital", resume);
  return { app, start, touched, toasts, renders };
}

describe("app.startCase: in in-world mode a place not offered is never sent", () => {
  it("the first assistant with three surgeons on three ports: held back, said as it happens — nothing kept under the rows, nothing ended, saved or started", async () => {
    setLocale("en");
    const k = lapCholeTeamCase();
    const t = standIn(k, { team: null, seat: "first-assistant", lineup: "three-surgeons" });
    await t.start();
    // the picker's own line says why as the choice stands: nothing stale kept under it
    expect(t.app.placeRefusal).toBeNull();
    expect(t.toasts).toEqual([{ title: "Could not start as the first assistant", body: "Offered with: the case's own team." }]);
    expect(t.renders).toEqual(["intro", "rows in view"]);
    expect(t.touched).toEqual([]);
    expect(t.app.starting).toBe(false);

    // in Chinese, the team scenario's words: the scrub nurse on a break
    setLocale("zh-CN");
    const scrub = standIn(k, { team: "scrub-break", seat: "scrub-nurse", lineup: null });
    await scrub.start();
    expect(scrub.app.placeRefusal).toBeNull();
    expect(scrub.toasts).toEqual([{ title: "未能以洗手护士岗位开始", body: "本次接诊的团队情境下不提供。" }]);
    expect(scrub.touched).toEqual([]);
    setLocale("en");
  });

  it("out of in-world mode nothing is judged here: the start goes on, and the session says a place needs in-world mode", async () => {
    const k = lapCholeTeamCase();
    const clinical = standIn(k, { team: null, seat: "first-assistant", lineup: "three-surgeons" }, "clinical");
    await clinical.start();
    expect(clinical.toasts).toEqual([]);
    expect([...new Set(clinical.touched)]).toEqual(["facility theatre-hospital"]);
  });

  it("a place offered goes on to the start; a resumed save is not a new start: its own place is not judged here", async () => {
    const k = lapCholeTeamCase();
    const offered = standIn(k, { team: null, seat: "second-assistant", lineup: "three-surgeons" });
    await offered.start();
    expect(offered.app.placeRefusal).toBeNull();
    expect([...new Set(offered.touched)]).toEqual(["facility theatre-hospital"]);
    // the operating surgeon's start (no place): nothing to judge
    const none = standIn(k, { team: null, seat: null, lineup: "three-surgeons" });
    await none.start();
    expect([...new Set(none.touched)]).toEqual(["facility theatre-hospital"]);
    // Continue (resume) with no save for the case is a new start: judged
    const fresh = standIn(k, { team: null, seat: "first-assistant", lineup: "three-surgeons" });
    await fresh.start(true);
    expect(fresh.toasts.map((x) => x.title)).toEqual(["Could not start as the first assistant"]);
    expect(fresh.touched).toEqual(["save read"]);
    // a save taken in that place before it stopped being offered (nothing asked of the first assistant with three
    // surgeons): Continue goes on to restore it in its own place, whatever the picker shows — the session replays its
    // start as a record (core `ReduceOptions.recorded`)
    const saved = { facilityId: "theatre-hospital", snapshot: { actions: [{ type: "start", seat: "first-assistant", lineup: "three-surgeons" }] } };
    const resumed = standIn(k, { team: null, seat: null, lineup: null }, "embodied", saved);
    await resumed.start(true);
    expect(resumed.toasts).toEqual([]);
    expect(resumed.app.placeRefusal).toBeNull();
    expect([...new Set(resumed.touched)]).toEqual(["save read", "facility theatre-hospital"]);
  });
});

describe("app.startCase: the session's refusal of a place, in the learner's words", () => {
  /**
   * The app's own `startInPlace` on a session that refuses the start with these events, and — asked again in each
   * language — refuses it before the engine with `own` (none: the engine's, or another refusal).
   */
  const refused = async (msgs: unknown[], own: Partial<Record<"en" | "zh-CN", string>> = {}) => {
    const k = lapCholeTeamCase();
    const session = { state: {}, run: async () => msgs.map((msg) => ({ msg })), placeStartRefusal: (_seat: string, locale: "en" | "zh-CN") => own[locale] ?? null };
    const game = { caseDef: k, facility: null, session: { session } };
    const inPlace = (ClinicalCraftApp.prototype as unknown as { startInPlace: (g: unknown, s: unknown, seat: string) => Promise<{ ok: true } | { ok: false; words: () => string }> }).startInPlace;
    const outcome = await inPlace.call({}, game, { type: "start", seat: "first-assistant" }, "first-assistant");
    if (outcome.ok) throw new Error("the start was taken");
    return outcome.words;
  };

  it("the engine's refusal is worded from its reason in the UI language as it is when shown (no id, no English); the session's own in each language; any other as the session said it", async () => {
    const rejected = { type: "clinical_event", event: { type: "action.rejected", action: "start", code: "invalid", message: "the first-assistant place is offered with the case's own anatomy only", reason: { key: "place-variant", params: { place: "first-assistant" } } } };
    const warning = { type: "warning", message: "Not possible: The first assistant's place is offered with the case's own anatomy only, not with an anatomical variant." };
    setLocale("zh-CN");
    const words = await refused([rejected, warning]);
    expect(words()).toBe("第一助手岗位只在本病例原有解剖下提供，解剖变异时不提供。");
    // the language switched after the refusal: worded again from its reason
    setLocale("en");
    expect(words()).toBe("The first assistant's place is offered with the case's own anatomy only, not with an anatomical variant.");
    // refused before the engine (a setting that would stop the stand-in): the session's own words, in each language
    const stopped = { type: "error", message: "Action not permitted: plan mode would stop the stand-in surgeon." };
    const own = { en: "Action not permitted: plan mode would stop the stand-in surgeon.", "zh-CN": "不允许执行：计划模式会阻止主刀同事。" };
    const said = await refused([stopped], own);
    expect(said()).toBe(own.en);
    setLocale("zh-CN");
    expect(said()).toBe(own["zh-CN"]);
    // anything else as the session said it
    setLocale("en");
    expect((await refused([{ type: "error", message: "Blocked by a hook." }]))()).toBe("Blocked by a hook.");
  });
});

