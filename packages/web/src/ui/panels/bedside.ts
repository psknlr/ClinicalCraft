/**
 * The bedside window (docs/BEDSIDE.md): the patient close up, examined and treated with the learner's own hand. The
 * picture and its controls are `src/bedside/desk.ts` (loaded when first opened); every action goes through the
 * running session (`actAndSettle`), and what the case and the facility allow is theirs to say.
 */
import type { ClinicalAction } from "@clinicalcraft/core";
import { assetExists, caseAssetUrl } from "../../app/assets.js";
import { actAndSettle, loadBody, loadScene, type Settled } from "../../app/bedside.js";
import type { App } from "../../app/context.js";
import { missingCaps } from "../../app/stations.js";
import { ct, tr } from "../../i18n/index.js";
import type { Desk } from "../../bedside/desk.js";
import { h, mount, prefersReducedMotion } from "../dom.js";
import type { PanelView } from "../panel.js";
import { capList } from "./common.js";

export function bedsidePanel(app: App): () => PanelView {
  return () => {
    const game = app.game;
    if (!game) throw new Error("no game");
    const c = game.caseDef, session = game.session.session;
    const root = h("div", { class: "bedside-root", id: "bedside" }, h("p", { class: "bedside-wait", role: "status" }, tr("bedside.loading")));
    let desk: Desk | null = null, gone = false, seen = session.state;

    /** What this place lacks for it (clinical mode; in the world, the world says so itself). */
    const lacking = (a: ClinicalAction): string | null => {
      if (game.embodied || (a.type !== "examine" && a.type !== "intervene")) return null;
      const what = a.type === "examine" ? c.exam.find((x) => x.id === a.findingId) : c.interventions.find((x) => x.id === a.interventionId);
      const missing = missingCaps(what?.requires ?? [], game.stations.bedsideCaps(game.slotId));
      return missing.length ? tr("exam.needs", { caps: capList(missing) }) : null;
    };
    // figures are drawn from local files that may not be installed
    const shown = new Set<string>();
    const figures = Promise.all(c.assets.filter((a) => a.kind === "image").map(async (a) => void ((await assetExists(caseAssetUrl(c, a.id).url)) && shown.add(a.id))));
    const act = async (a: ClinicalAction): Promise<Settled> => {
      const missing = lacking(a);
      return missing ? { ok: false, message: missing } : actAndSettle(app, a);
    };

    void Promise.all([import("../../bedside/desk.js"), loadScene(c.id), loadBody(), figures])
      .then(([{ createDesk }, scene, human]) => {
        if (gone) return;
        if (!scene) return void mount(root, h("p", { class: "bedside-wait" }, tr("bedside.none")));
        mount(root);
        desk = createDesk(root, {
          c,
          scene,
          human,
          state: () => session.state,
          act,
          reducedMotion: prefersReducedMotion,
          review: () => app.open("debrief"),
          figure: (id) => (shown.has(id) ? caseAssetUrl(c, id).url : null),
          sound: {
            on: () => app.prefs.ui.sound,
            toggle: () => {
              app.prefs.ui.sound = !app.prefs.ui.sound;
              app.applySettings();
            },
          },
        });
      })
      .catch((err: unknown) => {
        console.error(err);
        if (!gone) mount(root, h("p", { class: "bedside-wait", role: "alert" }, tr("bedside.failed")));
      });

    return {
      id: "bedside",
      kicker: tr("bedside.kicker"),
      title: ct(c.patient.displayName),
      body: root,
      variant: "bedside",
      update: () => {
        if (session.state === seen) return;
        seen = session.state;
        desk?.refresh();
      },
      dispose: () => {
        gone = true;
        desk?.dispose();
      },
    };
  };
}
