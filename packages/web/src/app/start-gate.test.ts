/**
 * The one gate every new start passes (`ClinicalCraftApp.startCase`, docs/EMBODIED.md §2.1): a place the case does not
 * offer with the line-up and team scenario chosen is never sent — the intro says why (`placeRefusal`, a toast), and
 * nothing of the current encounter, the case's save or a new session is touched; a place it offers goes on to the start.
 * Run on the app's own method with a stand-in for the app (the web's unit tests have no DOM).
 */
import { describe, expect, it } from "vitest";
import { caseIndexEntry } from "@clinicalcraft/agent";
import type { CaseDefinition } from "@clinicalcraft/core";
import { setLocale } from "../i18n/index.js";
import { lapCholeTeamCase } from "../ui/panels/__fixtures__/lap-chole-sit.js";
import { ClinicalCraftApp } from "./app.js";
import type { StartChoice } from "./places.js";

/**
 * A stand-in for the app as far as the start's gate reads it: the case loaded, its card, the start's choices; everything
 * a start goes on to touch past the gate — the encounter ended, the save, the facility the session is built in — is
 * recorded, and the facility is never found (the start stops there).
 */
function standIn(def: CaseDefinition, choice: StartChoice) {
  const touched: string[] = [];
  const toasts: { title: string; body: string }[] = [];
  const renders: string[] = [];
  const card = caseIndexEntry(JSON.parse(JSON.stringify(def)), "test")!;
  const app = {
    starting: false,
    game: null,
    placeRefusal: null as { caseId: string; seat: string; text: string } | null,
    startChoice: choice,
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
        return null;
      },
      get data() {
        touched.push("save data");
        return { sessions: {}, worlds: {} };
      },
      write: () => touched.push("save write"),
    },
    endGame: async () => touched.push("endGame"),
    intro: { render: () => renders.push("intro"), startNote: () => undefined },
    toast: (title: string, body: string) => toasts.push({ title, body }),
  };
  const start = (resume = false) => (ClinicalCraftApp.prototype.startCase as (this: unknown, c: string, f: string, r: boolean) => Promise<void>).call(app, def.id, "theatre-hospital", resume);
  return { app, start, touched, toasts, renders };
}

describe("app.startCase: a place not offered is never sent", () => {
  it("the first assistant with three surgeons on three ports: held back, worded — nothing ended, saved or started", async () => {
    setLocale("en");
    const k = lapCholeTeamCase();
    const t = standIn(k, { team: null, seat: "first-assistant", lineup: "three-surgeons" });
    await t.start();
    expect(t.app.placeRefusal).toEqual({ caseId: k.id, seat: "first-assistant", text: "Offered with: the case's own team." });
    expect(t.toasts).toEqual([{ title: "Could not start as the first assistant", body: "Offered with: the case's own team." }]);
    expect(t.renders).toEqual(["intro"]);
    expect(t.touched).toEqual([]);
    expect(t.app.starting).toBe(false);

    // in Chinese, the team scenario's words: the scrub nurse on a break
    setLocale("zh-CN");
    const scrub = standIn(k, { team: "scrub-break", seat: "scrub-nurse", lineup: null });
    await scrub.start();
    expect(scrub.app.placeRefusal?.text).toBe("本次接诊的团队情境下不提供。");
    expect(scrub.toasts[0]?.title).toBe("未能以洗手护士岗位开始");
    expect(scrub.touched).toEqual([]);
    setLocale("en");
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
    expect(fresh.app.placeRefusal?.seat).toBe("first-assistant");
    expect(fresh.touched).toEqual(["save read"]);
  });
});

describe("app.startCase: the session's refusal of a place, in the learner's words", () => {
  /** The app's own `startInPlace` on a session that refuses the start with these events. */
  const refused = (msgs: unknown[]) => {
    const k = lapCholeTeamCase();
    const game = { caseDef: k, facility: null, session: { session: { state: {}, run: async () => msgs.map((msg) => ({ msg })) } } };
    const inPlace = (ClinicalCraftApp.prototype as unknown as { startInPlace: (g: unknown, s: unknown) => Promise<{ ok: boolean; words?: string }> }).startInPlace;
    return inPlace.call({}, game, { type: "start", seat: "first-assistant" });
  };

  it("the engine's refusal is worded from its reason in the UI language (no id, no English); any other as the session said it", async () => {
    const rejected = { type: "clinical_event", event: { type: "action.rejected", action: "start", code: "invalid", message: "the first-assistant place is offered with the case's own anatomy only", reason: { key: "place-variant", params: { place: "first-assistant" } } } };
    const warning = { type: "warning", message: "Not possible: The first assistant's place is offered with the case's own anatomy only, not with an anatomical variant." };
    setLocale("zh-CN");
    expect(await refused([rejected, warning])).toEqual({ ok: false, words: "第一助手岗位只在本病例原有解剖下提供，解剖变异时不提供。" });
    setLocale("en");
    expect(await refused([rejected, warning])).toEqual({ ok: false, words: "The first assistant's place is offered with the case's own anatomy only, not with an anatomical variant." });
    // refused before the engine (a setting that would stop the stand-in): the session's own words
    expect(await refused([{ type: "error", message: "Action not permitted: plan mode would stop the stand-in surgeon." }])).toEqual({ ok: false, words: "Action not permitted: plan mode would stop the stand-in surgeon." });
  });
});

