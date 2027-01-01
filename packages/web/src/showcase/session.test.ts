/**
 * The stand-alone operation page's session: the case's own engine decides every step; the coach reads only
 * what the operator can see; the review tells what really happened.
 */
import { OperationModelSchema, parseCase, resolveProcedure, t, withOperation, type FieldView, type ProcedureDefinition, type ProcedureOp } from "@clinicalcraft/core";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lapCholeCase } from "../ui/panels/__fixtures__/lap-chole-sit.js";
import { opening, Operation, OPEN_STAGES, review, specimenName, stageOf, stageWhat, stageWords, type ShowcaseCase, planeNow } from "./session.js";
import { STAGE_TEXT } from "./text.js";

const c = lapCholeCase();
const steps = (n: number, region: string, energy = false): ProcedureOp[] => Array.from({ length: n }, () => ({ op: "dissect", port: "C", region, energy }));
const swap = (instrument: "clip-applier" | "scissors" | "hook" | "retrieval-bag"): ProcedureOp[] => [{ op: "withdraw", port: "C" }, { op: "insert", port: "C", instrument }];
const OPEN: ProcedureOp[] = [
  { op: "plan-ports", plan: "three-port-left" },
  { op: "insufflate", pressure: 12 },
  { op: "insert", port: "A", instrument: "laparoscope" },
  { op: "insert", port: "B", instrument: "grasper" },
  { op: "insert", port: "C", instrument: "maryland" },
];
const LATERAL: ProcedureOp = { op: "retract", port: "B", structure: "gallbladder-infundibulum", direction: ["patient-left", "caudal"], force: "firm" };
const showcase: ShowcaseCase = {
  id: c.id,
  title: c.title,
  patient: { age: 60, name: { "zh-CN": "", en: "" }, complaint: { "zh-CN": "", en: "" } },
  citation: "",
  disclaimer: { "zh-CN": "", en: "" },
  procedure: c.procedure!,
  reference: [...OPEN, LATERAL],
};
const handle = (o: Operation, structure: string): string => o.state.handles.find((h) => h.structure === structure)!.handle;
const all = (o: Operation, ops: ProcedureOp[]): void => {
  for (const op of ops) {
    const r = o.send(op);
    if (!r.ok) throw new Error(`${op.op}: ${r.message}`);
  }
};
const stage = (o: Operation) => stageOf(o.def, o.field());

describe("the operation page's session", () => {
  it("opens the field with the reference path's first steps, and leaves the operation to the learner", () => {
    expect(opening(showcase.reference)).toEqual(OPEN);
    const o = new Operation(showcase);
    expect(o.field().inView).toBe(true);
    expect(stage(o)).toBe("expose");
  });

  it("follows a safe operation stage by stage from what is in view, and its review finds nothing wrong", () => {
    const o = new Operation(showcase);
    const seen = [stage(o)];
    const go = (ops: ProcedureOp[]): void => {
      all(o, ops);
      if (seen[seen.length - 1] !== stage(o)) seen.push(stage(o));
    };
    go([LATERAL]);
    go(steps(6, "hepatocystic-triangle"));
    go(steps(3, "cystic-plate"));
    const duct = handle(o, "cystic-duct"), artery = handle(o, "cystic-artery");
    go([{ op: "isolate", port: "C", handle: duct }, { op: "isolate", port: "C", handle: artery }]);
    go([{ op: "identify", handle: duct, as: "cystic-duct" }, { op: "identify", handle: artery, as: "cystic-artery" }]);
    const view = o.def.views[0];
    go([{ op: "safety-pause", view: view.id, claims: Object.fromEntries(view.criteria.map((x) => [x.id, "onlyEntering" in x.test && x.test.count != null ? 2 : true])) }]);
    go([...swap("clip-applier"), { op: "clip", port: "C", handle: duct, count: 3 }, { op: "clip", port: "C", handle: artery, count: 3 }]);
    go([...swap("scissors"), { op: "divide", port: "C", handle: duct }, { op: "divide", port: "C", handle: artery }]);
    expect(seen).toEqual(["expose", "triangle", "plate", "free", "name", "pause", "clip", "divide", "bed"]);
    const r = review(o, "en");
    expect(r.view?.achieved).toBe(true);
    expect(r.injuries).toEqual([]);
    expect(r.unsafe).toEqual([]);
    expect(r.finished).toBe(false);
  });

  it("goes to the bleeding when an unclipped artery is cut, and the review names it", () => {
    const o = new Operation(showcase);
    all(o, [LATERAL, ...steps(6, "hepatocystic-triangle"), ...steps(3, "cystic-plate")]);
    const artery = handle(o, "cystic-artery");
    all(o, [{ op: "isolate", port: "C", handle: artery }, ...swap("scissors"), { op: "divide", port: "C", handle: artery }]);
    expect(stage(o)).toBe("bleeding");
    const r = review(o, "en");
    expect(r.unsafe.length + r.injuries.length).toBeGreaterThan(0);
    expect([...r.unsafe, ...r.injuries].some((x) => x.structure === t(o.def.anatomy.find((a) => a.id === "cystic-artery")!.name, "en"))).toBe(true);
  });

  it("keeps the field as it was when the engine refuses a step", () => {
    const o = new Operation(showcase);
    const before = JSON.stringify(o.state);
    const r = o.send({ op: "extract", port: "A" });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(o.state)).toBe(before);
  });
});

describe("an open operation's stages", () => {
  const open = (regions: { id: string; dissection: string; exposure: string }[], over: Partial<Record<string, unknown>> = {}) =>
    ({
      closed: false,
      bailouts: [],
      findings: [],
      specimen: undefined,
      pauses: null,
      tubes: [],
      regions: regions.map((r) => ({ ...r, name: { en: r.id, "zh-CN": r.id } })),
      ...over,
    }) as unknown as FieldView;
  const def = { approach: "open", views: [{ id: "v", name: { en: "v", "zh-CN": "v" }, criteria: [] }] } as unknown as ProcedureDefinition;

  it("asks for the tissue to be held up before a plane with no traction on it", () => {
    expect(stageOf(def, open([{ id: "skin", dissection: "untouched", exposure: "none" }]))).toBe("hold");
  });

  it("works the first plane that is not finished, and names it", () => {
    const v = open([
      { id: "skin", dissection: "cleared", exposure: "good" },
      { id: "deep", dissection: "begun", exposure: "good" },
    ]);
    expect(stageOf(def, v)).toBe("work");
    expect(planeNow(def, v)?.id).toBe("deep");
  });

  it("asks for the safety pause once every plane is open, then closes", () => {
    const done = [{ id: "skin", dissection: "cleared", exposure: "good" }];
    expect(stageOf(def, open(done))).toBe("pause");
    expect(stageOf(def, open(done, { pauses: { view: "v" } }))).toBe("close");
  });

  it("never asks an open operation to free, name or clip ducts", () => {
    const v = open([{ id: "skin", dissection: "begun", exposure: "good" }]);
    expect(["free", "name", "clip", "divide", "triangle", "plate", "bed"]).not.toContain(stageOf(def, v));
  });

  it("never speaks of a gallbladder or a port in an open operation, and names what comes out", () => {
    for (const st of OPEN_STAGES) {
      const words = STAGE_TEXT[stageWords(def, st)];
      expect(`${t(words.title, "en")} ${t(words.how, "en")}`).not.toMatch(/gallbladder|\bport\b/i);
      expect(`${t(words.title, "zh-CN")} ${t(words.how, "zh-CN")}`).not.toMatch(/胆囊|孔取出/);
    }
    const lump = { ...def, specimen: "lump", anatomy: [{ id: "lump", name: { en: "The lump", "zh-CN": "皮下肿物" } }] } as unknown as ProcedureDefinition;
    expect(specimenName(lump, "en")).toBe("the lump");
  });
});

describe("the safety pause names what it comes before", () => {
  const content = new URL("../../../content/", import.meta.url);
  const json = (p: string): any => JSON.parse(readFileSync(new URL(p, content), "utf8"));
  const ids = ["cmcr-1653409", "cmcr-1322371", "cmcr-1067457", "cmcr-33736"];
  const defOf = (id: string): ProcedureDefinition => {
    const parsed = parseCase(json(`cases/${id}/case.json`));
    if (!parsed.ok) throw new Error(`${id} does not parse`);
    const model = OperationModelSchema.parse(json(`operations/${id}.json`));
    const merged = withOperation(parsed.value, model);
    return resolveProcedure(merged.procedure!, null);
  };
  /** An operation clips only if it is given something to clip with. */
  const clips = (def: ProcedureDefinition) => def.instruments.some((i) => i.id === "clip-applier");

  it.each(ids)("%s says what its pause comes before, and speaks of clipping only if it clips", (id) => {
    const def = defOf(id);
    const words = stageWords(def, "pause");
    const line = STAGE_TEXT[words];
    const en = t(line.how, "en").replaceAll("{what}", stageWhat(def, words, "en"));
    const zh = t(line.how, "zh-CN").replaceAll("{what}", stageWhat(def, words, "zh-CN"));
    for (const [said, locale] of [[en, "en"], [zh, "zh-CN"]] as const) {
      const what = stageWhat(def, words, locale);
      expect(said).not.toMatch(/\{what\}/);
      if (t(line.how, locale).includes("{what}")) {
        expect(what.length).toBeGreaterThan(1);
        expect(said).toContain(what);
      }
    }
    if (!clips(def)) {
      expect(en).not.toMatch(/clip/i);
      expect(zh).not.toMatch(/夹/);
      expect(t(def.words!.pause!, "en").length).toBeGreaterThan(3);
    }
  });

  it("keeps the clipping words where something is clipped", () => {
    const def = { approach: "laparoscopic", instruments: [{ id: "clip-applier" }] } as unknown as ProcedureDefinition;
    expect(t(STAGE_TEXT[stageWords(def, "pause")].how, "en")).toMatch(/clip/i);
  });
});

describe("the review of an open operation", () => {
  const content = new URL("../../../content/", import.meta.url);
  const json = (p: string): any => JSON.parse(readFileSync(new URL(p, content), "utf8"));
  const play = (id: string, keep: (op: ProcedureOp) => boolean) => {
    const parsed = parseCase(json(`cases/${id}/case.json`));
    if (!parsed.ok) throw new Error(`${id} does not parse`);
    const model = OperationModelSchema.parse(json(`operations/${id}.json`));
    const o = new Operation({ ...showcase, id, procedure: withOperation(parsed.value, model).procedure!, reference: model.path });
    for (const op of model.path.slice(opening(model.path).length)) if (keep(op)) o.send(op);
    return review(o, "en");
  };

  it.each(["cmcr-1653409", "cmcr-1322371", "cmcr-1067457", "cmcr-33736"])("%s done well is finished, with the view reached and nothing against it", (id) => {
    expect(play(id, () => true)).toMatchObject({ finished: true, view: { achieved: true }, unsafe: [], injuries: [] });
  });

  it.each(["cmcr-1322371", "cmcr-33736"])("%s closed with its planes not opened is not finished", (id) => {
    expect(play(id, (op) => op.op !== "dissect").finished).toBe(false);
  });
});
