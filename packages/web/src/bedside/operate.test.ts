/** The operation at the bedside page: the moves offered are the ones the field allows, each tied to a hand. */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createSession, observeField, OperationModelSchema, parseCase, procedureStateOf, reduce, t, withOperation, type CaseDefinition, type LocalizedText, type ProcedureOp, type SessionState } from "@clinicalcraft/core";
import { movesFor } from "./operate.js";

const content = new URL("../../../content/", import.meta.url);
const json = (p: string): unknown => JSON.parse(readFileSync(new URL(p, content), "utf8"));
const tx = (x: LocalizedText): string => t(x, "en");

function load(id: string): CaseDefinition {
  const parsed = parseCase(json(`cases/${id}/case.json`));
  if (!parsed.ok) throw new Error(id);
  const file = `operations/${id}.json`;
  return existsSync(new URL(file, content)) ? withOperation(parsed.value, OperationModelSchema.parse(json(file))) : parsed.value;
}

describe("the moves a learner is offered in theatre", () => {
  const c = load("cmcr-1653409");
  const def = c.procedure!;
  const atOperation = (): SessionState => {
    let s = createSession(c);
    for (const step of c.solution) {
      s = reduce(c, s, step).state;
      if (s.phase === def.phases[0]) return s;
    }
    throw new Error("the case never reaches the operation");
  };
  const after = (ops: ProcedureOp[]): SessionState => {
    let s = atOperation();
    for (const op of ops) s = reduce(c, s, { type: "operate", op }).state;
    return s;
  };
  const moves = (s: SessionState) => movesFor(def, observeField(def, procedureStateOf(s), "open"), tx);

  it("starts by asking how the hands will stand", () => {
    const m = moves(atOperation());
    expect(m.length).toBe(def.portPlans.length);
    for (const x of m) expect(x.op.op).toBe("plan-ports");
  });

  it("then offers each hand its instruments, and nothing it cannot hold", () => {
    const m = moves(after([{ op: "plan-ports", plan: "two-handed" }]));
    const take = m.filter((x) => x.op.op === "insert");
    expect(take.length).toBe(def.instruments.length * 3);
    expect(new Set(take.map((x) => x.station))).toEqual(new Set(["surgeon-right", "surgeon-left", "assistant"]));
    expect(take.every((x) => x.text.includes("hand") || x.text.includes("assistant") || x.text.includes("Assistant") || x.text.includes("The assistant"))).toBe(true);
  });

  it("offers planes to work and tissue to hold once the instruments are in, and marks what cannot be undone", () => {
    const s = after([
      { op: "plan-ports", plan: "two-handed" },
      { op: "insert", port: "assistant", instrument: "retractor" },
      { op: "insert", port: "surgeon-left", instrument: "forceps" },
      { op: "insert", port: "surgeon-right", instrument: "diathermy" },
    ]);
    const m = moves(s);
    expect(m.some((x) => x.op.op === "dissect" && x.station === "surgeon-right")).toBe(true);
    expect(m.some((x) => x.op.op === "retract" && x.station === "surgeon-left")).toBe(true);
    // the assistant holds, and does not cut
    expect(m.some((x) => x.op.op === "dissect" && x.station === "assistant")).toBe(false);
    expect(m.some((x) => x.op.op === "safety-pause")).toBe(true);
    for (const x of m) expect(x.heavy === true || !["divide", "clip", "extract", "close"].includes(x.op.op)).toBe(true);
  });

  it("offers the bag and the way out only once the lump is free", () => {
    const start: ProcedureOp[] = [
      { op: "plan-ports", plan: "two-handed" },
      { op: "insert", port: "assistant", instrument: "retractor" },
      { op: "insert", port: "surgeon-left", instrument: "forceps" },
      { op: "insert", port: "surgeon-right", instrument: "diathermy" },
      { op: "retract", port: "assistant", structure: "fat-plane", direction: ["anterior"], force: "firm" },
      ...Array.from({ length: 3 }, () => ({ op: "dissect", port: "surgeon-right", region: "skin-and-fat", energy: false }) as ProcedureOp),
      { op: "retract", port: "surgeon-left", structure: "lump", direction: ["anterior"], force: "gentle" },
      ...Array.from({ length: 5 }, () => ({ op: "dissect", port: "surgeon-right", region: "around-lump", energy: true }) as ProcedureOp),
      { op: "retract", port: "surgeon-left", structure: "lump", direction: ["anterior", "cephalad"], force: "gentle" },
      ...Array.from({ length: 3 }, () => ({ op: "dissect", port: "surgeon-right", region: "lump-base", energy: true }) as ProcedureOp),
      { op: "withdraw", port: "surgeon-right" },
      { op: "insert", port: "surgeon-right", instrument: "retrieval-bag" },
    ];
    expect(moves(after(start)).some((x) => x.op.op === "bag")).toBe(true);
    const bagged = after([...start, { op: "bag", port: "surgeon-right" }]);
    const m = moves(bagged);
    expect(m.some((x) => x.op.op === "extract")).toBe(true);
    expect(m.find((x) => x.op.op === "extract")?.heavy).toBe(true);
  });
});
