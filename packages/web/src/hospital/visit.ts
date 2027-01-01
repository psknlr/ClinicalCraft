/**
 * At a patient's side (docs/HOSPITAL.md): the same bedside view and theatre as the stand-alone page
 * (bedside/page.ts), opened over the hospital for one patient and closed back into it. What was done stays with the
 * patient: coming back to their bed carries on.
 */
import { BodyModelSchema, createSession, ExamPatternsSchema, OperationModelSchema, parseCase, reduce, sceneWithPatterns, vitalsAt, withBody, withOperation, withPatterns, type BedsideScene, type CaseDefinition, type ClinicalAction, type LocalizedText, type SessionState, type VitalsSnapshot } from "@clinicalcraft/core";
import { createDesk, type Desk } from "../bedside/desk.js";
import type { HumanData } from "../bedside/human-data.js";
import { createOperate, type Operate } from "../bedside/operate.js";
import type { PackedCase } from "../bedside/page.js";
import { setLocale } from "../i18n/index.js";
import { h, mount, prefersReducedMotion } from "../ui/dom.js";

export interface Progress {
  actions: ClinicalAction[];
  finished: boolean;
}

export interface VisitHost {
  root: HTMLElement;
  packed: PackedCase;
  human: HumanData;
  before: ClinicalAction[];
  leaveLabel: LocalizedText;
  /** Something was done (kept with the patient). */
  progress(p: Progress, vitals: VitalsSnapshot): void;
  leave(): void;
  sound: { on(): boolean; toggle(): void };
  locale(l: "en" | "zh-CN"): void;
}

export interface Visit {
  c: CaseDefinition;
  state(): SessionState;
  desk(): Desk | null;
  dispose(): void;
}

export function openVisit(host: VisitHost): Visit {
  const { packed, root } = host;
  const parsed = parseCase(packed.c);
  if (!parsed.ok) throw new Error("the case does not parse");
  const typical = packed.patterns ? ExamPatternsSchema.parse(packed.patterns) : null;
  const alive = withBody(withPatterns(parsed.value, typical), packed.body ? BodyModelSchema.parse(packed.body) : null);
  const c = withOperation(alive, packed.operation ? OperationModelSchema.parse(packed.operation) : null);
  const scene: BedsideScene = sceneWithPatterns(packed.scene, typical);
  let s: SessionState = createSession(c), actions: ClinicalAction[] = [], desk: Desk | null = null, operate: Operate | null = null;
  const send = (a: ClinicalAction): { ok: true } | { ok: false; message: string } => {
    const r = reduce(c, s, a);
    if (r.rejected) return { ok: false, message: r.rejected.message };
    s = r.state;
    actions.push(a);
    return { ok: true };
  };
  const act = (a: ClinicalAction): ReturnType<typeof send> => {
    const r = send(a);
    if (r.ok) host.progress({ actions, finished: a.type === "finish" }, vitalsAt(c, s));
    return r;
  };
  send({ type: "start" });
  for (const a of host.before.slice(1)) send(a);

  const el = h("main", { class: "desk" }), theatre = h("main", { class: "theatre", hidden: true });
  const shut = (): void => {
    operate?.dispose();
    operate = null;
    theatre.hidden = true;
    mount(theatre);
  };
  const open = (): void => {
    desk?.dispose();
    desk = createDesk(el, {
      c,
      scene,
      human: host.human,
      state: () => s,
      act,
      reducedMotion: prefersReducedMotion,
      setLocale: (l) => {
        setLocale(l);
        host.locale(l);
        open();
      },
      sound: host.sound,
      leave: host.leave,
      leaveLabel: host.leaveLabel,
      restart: () => {
        s = createSession(c);
        actions = [];
        act({ type: "start" });
        open();
      },
      operate: () => {
        theatre.hidden = false;
        el.hidden = true;
        operate = createOperate(theatre, {
          c,
          state: () => s,
          act,
          reducedMotion: prefersReducedMotion,
          close: () => {
            shut();
            el.hidden = false;
            desk?.refresh();
          },
        });
      },
    });
  };
  mount(root, [el, theatre]);
  open();
  return {
    c,
    state: () => s,
    desk: () => desk,
    dispose() {
      shut();
      desk?.dispose();
      desk = null;
      mount(root);
    },
  };
}
