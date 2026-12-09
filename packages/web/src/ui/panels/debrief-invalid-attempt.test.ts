/**
 * Web feedback and debrief render blocked out-of-order checklist attempts (`safety.invalidAttempts`)
 * separately from actually applied contraindicated interventions (`safety.contraindicated`).
 */
import { assess, currentWaypoint, parseCase, progress, replay, vitalsAt, type AssessmentReport, type ClinicalAction, type SessionState } from "@clinicalcraft/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SessionStore, type Configured } from "../../app/store.js";
import type { App } from "../../app/context.js";
import { setLocale } from "../../i18n/index.js";
import { lapCholeCase } from "./__fixtures__/lap-chole-sit.js";
import { debriefPanel } from "./debrief.js";

class FakeNode {
  childNodes: FakeNode[] = [];
  parentElement: FakeNode | null = null;
  appendChild(node: FakeNode): FakeNode {
    this.childNodes.push(node);
    node.parentElement = this;
    return node;
  }
  removeChild(node: FakeNode): FakeNode {
    this.childNodes = this.childNodes.filter((n) => n !== node);
    return node;
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get textContent(): string {
    return this.childNodes.map((n) => n.textContent).join("");
  }
}

class FakeText extends FakeNode {
  constructor(readonly data: string) {
    super();
  }
  override get textContent(): string {
    return this.data;
  }
}

class FakeElement extends FakeNode {
  className = "";
  innerHTML = "";
  disabled = false;
  readonly dataset: Record<string, string> = {};
  readonly style = { cssText: "" };
  readonly attributes = new Map<string, string>();
  constructor(readonly tagName: string) {
    super();
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  addEventListener(): void {}
  findAll(pred: (el: FakeElement) => boolean): FakeElement[] {
    const out: FakeElement[] = [];
    if (pred(this)) out.push(this);
    for (const n of this.childNodes) if (n instanceof FakeElement) out.push(...n.findAll(pred));
    return out;
  }
}

const globals = globalThis as unknown as Record<string, unknown>;
const saved = { document: globals.document, Node: globals.Node };
beforeAll(() => {
  Object.assign(globalThis, {
    Node: FakeNode,
    document: { createElement: (tag: string) => new FakeElement(tag), createTextNode: (text: string) => new FakeText(text), documentElement: { lang: "" } },
  });
});
afterAll(() => {
  Object.assign(globalThis, saved);
  setLocale("zh-CN");
});

const L = (en: string, zh = en) => ({ en, "zh-CN": zh });

function checklistOpCase() {
  const raw = structuredClone(lapCholeCase()) as unknown as Record<string, any>;
  raw.phases = [
    { id: "theatre", label: L("Theatre", "手术间") },
    { id: "operation", label: L("Operation", "手术中"), enterWhen: { intervened: "time-out", valid: true } },
  ];
  raw.procedure.phases = ["operation"];
  raw.interventions = [
    { id: "sign-in", name: L("WHO Sign In", "WHO 麻醉前核查"), kind: "monitoring", checklist: true, maxDoses: 1, indicatedWhen: { phase: "theatre" } },
    { id: "induction", critical: true, name: L("Induction", "麻醉诱导"), kind: "airway", risk: "high", maxDoses: 1, contraindicatedWhen: { not: { intervened: "sign-in", valid: true } } },
    { id: "time-out", response: L("Checklist complete", "核查完成"), harm: L("Wrong order", "顺序错误"), name: L("WHO Time Out", "WHO 切皮前核查"), kind: "consult", checklist: true, maxDoses: 1, contraindicatedWhen: { not: { intervened: "induction", valid: true } } },
  ];
  const parsed = parseCase(raw);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues.slice(0, 3)));
  return parsed.value;
}

describe("debrief distinguishes blocked invalid checklist attempts from applied contraindicated interventions", () => {
  const c = checklistOpCase();

  it.each([
    ["en", "WHO Time Out", "not performed", "Checklist complete", "Critical safety failure"],
    ["zh-CN", "WHO 切皮前核查", "未执行", "核查完成", "严重安全失误"],
  ])("live feedback, retry and restored counts agree with the audit (%s)", (locale, name, blocked, done, warning) => {
    const configured: Configured = {
      type: "session_configured", sessionId: "test", caseId: c.id, caseVersion: c.version, facilityId: null,
      locale, provider: "offline", model: "", approvalMode: "default", practiceScope: "full",
      agents: [], interlocutor: "patient", offline: true, embodiment: "clinical",
    };
    const store = new SessionStore(c);
    store.event({ id: "", seq: 1, msg: configured });
    const actions: ClinicalAction[] = [{ type: "start" }, { type: "intervene", interventionId: "time-out" }];
    let seq = 1;
    const early = replay(c, actions);
    for (const event of early.events) store.event({ id: "early", seq: ++seq, msg: { type: "clinical_event", event } });
    const card = store.chat.at(-1)!;
    expect(card).toMatchObject({ speaker: name, tone: "error" });
    expect(card.text).toContain(blocked);
    expect(card.text).toContain(locale === "en" ? "Wrong order" : "顺序错误");
    expect(card.text).not.toContain(done);
    expect(card.text).not.toContain(warning);
    expect(store.failureOf("early")).toContain(blocked);
    expect(store.interventions.has("time-out")).toBe(false);
    expect(store.log.some((e) => e.kind === "event" && e.event.msg.type === "clinical_event" &&
      e.event.msg.event.type === "intervention.applied" && e.event.msg.event.invalid)).toBe(true);

    // Branch from the same early attempt. Only the path with actual harm should raise a safety warning.
    const unsafe = new SessionStore(c);
    unsafe.event({ id: "", seq: 1, msg: configured });
    const mixed = replay(c, [...actions, { type: "intervene", interventionId: "induction" }]);
    mixed.events.forEach((event, i) => unsafe.event({ id: "mixed", seq: i + 2, msg: { type: "clinical_event", event } }));
    expect(unsafe.chat.at(-1)).toMatchObject({ tone: "harm", text: expect.stringContaining(warning) });
    // A noncritical contraindicated act also needs a warning, even without case-specific harm text.
    unsafe.event({ id: "ordinary", seq: mixed.events.length + 2, msg: { type: "clinical_event",
      event: { type: "intervention.applied", interventionId: "induction", appropriateness: "contraindicated" },
    } });
    expect(unsafe.chat.at(-1)).toMatchObject({ tone: "harm", text: expect.stringContaining(locale === "en" ? "contraindication" : "禁忌") });
    expect(unsafe.chat.at(-1)!.text).not.toContain(warning);

    const retry = replay(c, [...actions, ...["sign-in", "induction", "time-out"].map((interventionId) => ({ type: "intervene" as const, interventionId }))]);
    expect(retry.rejections).toEqual([]);
    for (const event of retry.events.slice(early.events.length)) store.event({ id: "retry", seq: ++seq, msg: { type: "clinical_event", event } });
    expect(store.chat.at(-1)).toMatchObject({ speaker: name, tone: "treat", text: done });
    expect(store.interventions.get("time-out")?.count).toBe(1);
    expect(store.failureOf("retry")).toBeUndefined();

    const restored = new SessionStore(c);
    const state = structuredClone(retry.state);
    restored.event({ id: "", seq: 1, msg: { type: "state_snapshot", state, progress: progress(c, state), vitals: vitalsAt(c, state), waypoint: currentWaypoint(c, state) } });
    expect(restored.interventions.get("time-out")?.count).toBe(1);
    expect(restored.chat).toEqual([]);
    expect(assess(c, state).safety.invalidAttempts).toHaveLength(1);
    expect(assess(c, mixed.state).safety.contraindicated).toHaveLength(1);
  });

  function renderDebrief(state: SessionState, report: AssessmentReport): FakeElement {
    const store = { assessment: { report, narrative: null, judged: [] }, assessing: false, snapshot: null, offline: true, version: 1 };
    const app = { game: { caseDef: c, session: { store, session: { state } } }, submit: () => undefined } as unknown as App;
    return debriefPanel(app)().body as unknown as FakeElement;
  }

  it("early Time Out only: shown as out-of-order (not applied), never as Contraindicated (en + zh-CN)", () => {
    const state = replay(c, [{ type: "start" }, { type: "intervene", interventionId: "time-out" }]).state;
    const report = assess(c, state);

    setLocale("en");
    const en = renderDebrief(state, report);
    const itemsEn = en.findAll((el) => el.dataset.invalidAttempt === "time-out");
    expect(itemsEn).toHaveLength(1);
    expect(itemsEn[0]!.textContent).toContain("Out-of-order attempt (not applied): WHO Time Out");
    expect(en.textContent).not.toContain("Contraindicated: WHO Time Out");

    setLocale("zh-CN");
    const zh = renderDebrief(state, report);
    const itemsZh = zh.findAll((el) => el.dataset.invalidAttempt === "time-out");
    expect(itemsZh).toHaveLength(1);
    expect(itemsZh[0]!.textContent).toContain("顺序不符（未执行）：WHO 切皮前核查");
    expect(zh.textContent).not.toContain("禁忌处置：WHO 切皮前核查");
  });

  it("mixed path renders applied contraindicated induction and blocked invalid time-out separately", () => {
    const actions: ClinicalAction[] = [
      { type: "start" },
      { type: "intervene", interventionId: "time-out" },
      { type: "intervene", interventionId: "induction" },
    ];
    const state = replay(c, actions).state;
    const report = assess(c, state);

    setLocale("en");
    const en = renderDebrief(state, report);
    expect(en.textContent).toContain("Contraindicated: Induction");
    expect(en.textContent).toContain("Out-of-order attempt (not applied): WHO Time Out");
    expect(en.textContent).not.toContain("Contraindicated: WHO Time Out");
  });
});
