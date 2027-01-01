/**
 * The operative field a learner works by hand (docs/HANDS_ON.md): the case's own operation, performed with the
 * pointer on tissue that is cut, clipped, drilled and sutured, in a window of its own. The field comes from the
 * content pack and is in the build only when the build was told where that pack is (src/build/hands-on-plugin.ts);
 * a build without one never offers the window.
 *
 * Every step the hands finish is submitted as `{ type: "intervene", interventionId }` through `app.act` — the
 * learner's usual action path — every examination made there as `{ type: "examine", findingId }` and every
 * question put to the patient there as `{ type: "ask", itemId }`, so approvals, the transcript and the in-world rules
 * apply as in the Treat tab.
 * Nothing changes in the session until the session says so.
 */
import type { ClinicalAction } from "@clinicalcraft/core";
import type { App } from "../../app/context.js";
import { getLocale, tr } from "../../i18n/index.js";
import { askAction, foundAction, handsOn, stepAction, type HandsOnField } from "../../operative/hands-on.js";
import { h, mount } from "../dom.js";
import type { PanelView } from "../panel.js";

export function operativePanel(app: App): () => PanelView {
  return () => {
    const game = app.game;
    if (!game) throw new Error("no game");
    const caseId = game.caseDef.id;
    const where = h("div", { class: "operative-field", id: "operative-field" });
    const note = h("p", { class: "small muted", id: "operative-note" }, tr("operative.loading"));
    const body = h("div", { class: "operative-body" }, where, note);
    /** What was already submitted, so that a field reporting one thing twice never gives it twice. */
    const sent = new Set<string>();
    const send = (key: string, action: ClinicalAction): void => {
      if (closed || sent.has(key)) return;
      sent.add(key);
      if (!app.act(action)) mount(note, tr("operative.notSent"));
    };
    let field: HandsOnField | null = null;
    let closed = false;

    void handsOn().then(async (mod) => {
      if (closed) return;
      if (!mod) return void mount(note, tr("operative.none"));
      try {
        field = await mod.mount(where, caseId, {
          lang: getLocale() === "zh-CN" ? "zh" : "en",
          onStep: (stepId) => send(`step:${stepId}`, stepAction(stepId)),
          onFound: (findingId) => send(`found:${findingId}`, foundAction(findingId)),
          onAsked: (historyId) => send(`asked:${historyId}`, askAction(historyId)),
          onEnd: () => {
            if (!closed) mount(note, tr("operative.done"));
          },
        });
        if (closed) field.dispose();
        else mount(note, tr("operative.hint"));
      } catch (e) {
        mount(note, `${tr("operative.failed")} ${(e as Error).message}`);
      }
    });

    return {
      id: "operative",
      kicker: tr("operative.kicker"),
      title: tr("operative.title"),
      variant: "surgery",
      body,
      foot: tr("operative.foot"),
      update() {
        field?.resize();
      },
      dispose() {
        closed = true;
        field?.dispose();
        field = null;
      },
    };
  };
}
