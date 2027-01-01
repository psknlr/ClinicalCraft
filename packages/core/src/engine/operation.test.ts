/**
 * Operations written for a case (docs/PROCEDURE.md): the operation is the one the record names, everything
 * around it is a teaching model, the record itself is untouched, the operation can be carried through to the
 * end, and the wrong moves have consequences.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OperationModelSchema, type OperationModel } from "../schema/operation.js";
import type { CaseDefinition } from "../schema/case.js";
import type { ProcedureOp } from "../schema/procedure.js";
import { createSession, reduce } from "./reducer.js";
import { parseCase } from "./parse.js";
import { operationIssues, pathIssues, withOperation, woundStitched } from "./operation.js";
import { procedureStateOf } from "./procedure/state.js";
import { createProcedureState, observeField, operate, resolveProcedure } from "./procedure/index.js";
import { checkCaseIntegrity } from "./integrity.js";

const content = new URL("../../../content/", import.meta.url);
const json = (p: string): unknown => JSON.parse(readFileSync(new URL(p, content), "utf8"));
const files = readdirSync(new URL("operations/", content)).map((f) => f.replace(/\.json$/, ""));
const caseOf = (id: string): CaseDefinition => {
  const r = parseCase(json(`cases/${id}/case.json`));
  if (!r.ok) throw new Error(id);
  return r.value;
};

describe.each(files)("the operation written for %s", (id) => {
  const c = caseOf(id), m: OperationModel = OperationModelSchema.parse(json(`operations/${id}.json`)), before = JSON.stringify(c);
  const all = withOperation(c, m);

  it("fits the case, and performs a treatment the case itself calls for", () => {
    expect(operationIssues(c, m)).toEqual([]);
    expect(m.synthetic && !m.clinicianReviewed).toBe(true);
    expect(c.interventions.some((v) => v.id === m.intervention && !v.contraindicatedWhen)).toBe(true);
    expect(m.sources.length).toBeGreaterThan(0);
    expect(m.sources.some((s) => s.kind === "clinical")).toBe(true);
    // a source that is not the simulation's own convention has to be one a reader can look up
    for (const src of m.sources) if (src.kind !== "teaching-model") expect(src.url, src.id).toMatch(/^https:\/\//);
    for (const x of [m.pattern, m.procedure.name]) expect(Object.keys(x as object).sort()).toEqual(["en", "zh-CN"]);
  });

  it("leaves the case as it was, and says on the case that it is laid over", () => {
    expect(JSON.stringify(c)).toBe(before);
    expect(c.procedure).toBeUndefined();
    expect(all.procedure?.id).toBe(m.procedure.id);
    expect(all.operationPattern?.intervention).toBe(m.intervention);
    expect(all.operationPattern?.sources.length).toBe(m.sources.length);
    expect({ ...all, procedure: undefined, operationPattern: undefined }).toEqual({ ...c, procedure: undefined, operationPattern: undefined });
    // the engine refuses an operation written into a published case
    expect(checkCaseIntegrity(all).some((i) => i.severity === "error" && i.path.includes("operationPattern"))).toBe(true);
  });

  it("every structure, region and station of it holds together", () => {
    const def = all.procedure!;
    const ids = new Set(def.anatomy.map((s) => s.id));
    // an operation that removes nothing (an orchidopexy, a repair) names no specimen; one that does must name a real structure
    if (def.specimen !== undefined) expect(ids.has(def.specimen)).toBe(true);
    expect(def.anatomy.some((s) => s.role === "specimen" || s.role === "target")).toBe(true);
    for (const r of def.regions) for (const haz of r.hazards) expect(ids.has(haz), `${r.id} names ${haz}`).toBe(true);
    for (const s of def.anatomy) if (s.in) expect(def.regions.some((r) => r.id === s.in), `${s.id} is in ${s.in}`).toBe(true);
    if (def.approach === "open") {
      expect(def.instruments.some((i) => i.id === "laparoscope")).toBe(false);
      expect(def.portPlans.every((p) => p.ports.every((x) => x.role !== "camera"))).toBe(true);
    }
  });
});

/** The case played to the phase the operation belongs to. */
function atOperation(c: CaseDefinition): ReturnType<typeof createSession> {
  let s = createSession(c);
  const phase = c.procedure!.phases[0]!;
  for (const step of c.solution) {
    s = reduce(c, s, step).state;
    if (s.phase === phase) return s;
  }
  throw new Error(`the case never reaches ${phase}`);
}

describe("the lump above the pubic bone, taken out by hand", () => {
  const c = withOperation(caseOf("cmcr-1653409"), OperationModelSchema.parse(json("operations/cmcr-1653409.json")));
  const open: ProcedureOp[] = [
    { op: "plan-ports", plan: "two-handed" },
    { op: "insert", port: "assistant", instrument: "retractor" },
    { op: "insert", port: "surgeon-left", instrument: "forceps" },
    { op: "insert", port: "surgeon-right", instrument: "diathermy" },
    { op: "retract", port: "assistant", structure: "fat-plane", direction: ["anterior"], force: "firm" },
    ...Array.from({ length: 3 }, () => ({ op: "dissect", port: "surgeon-right", region: "skin-and-fat", energy: false }) as ProcedureOp),
  ];
  const play = (ops: ProcedureOp[]) => {
    let s = atOperation(c);
    const rejected: string[] = [];
    for (const op of ops) {
      const r = reduce(c, s, { type: "operate", op });
      if (r.rejected) rejected.push(`${op.op}: ${r.rejected.message}`);
      s = r.state;
    }
    return { field: procedureStateOf(s), rejected };
  };

  it("needs no gas and no scope: the wound is the way in", () => {
    const { rejected } = play([...open]);
    expect(rejected).toEqual([]);
    expect(play([{ op: "insufflate", pressure: 12 }]).rejected[0]).toMatch(/open/);
  });

  it("comes out whole when it is freed all round and held gently", () => {
    const { field, rejected } = play([
      ...open,
      { op: "retract", port: "surgeon-left", structure: "lump", direction: ["anterior"], force: "gentle" },
      ...Array.from({ length: 5 }, () => ({ op: "dissect", port: "surgeon-right", region: "around-lump", energy: true }) as ProcedureOp),
      { op: "retract", port: "surgeon-left", structure: "lump", direction: ["anterior", "cephalad"], force: "gentle" },
      ...Array.from({ length: 3 }, () => ({ op: "dissect", port: "surgeon-right", region: "lump-base", energy: true }) as ProcedureOp),
      { op: "safety-pause", view: "lump-free", claims: { "all-round": true, "off-the-floor": true, "held-up": true } },
      { op: "withdraw", port: "surgeon-right" },
      { op: "insert", port: "surgeon-right", instrument: "retrieval-bag" },
      { op: "bag", port: "surgeon-right" },
      { op: "extract", port: "surgeon-right" },
      { op: "inspect" },
      { op: "close" },
    ]);
    expect(rejected).toEqual([]);
    expect(field.specimen).toBe("extracted");
    expect(field.closed).toBe(true);
    expect(field.injuries).toEqual([]);
    expect(field.unsafe).toEqual([]);
    expect(field.spillage.bile, "the lump was not cut into").toBe(false);
    expect(field.pauses[0]).toMatchObject({ view: "lump-free", achieved: true });
  });

  it("is cut into when it is pulled too hard, and the wound shows it", () => {
    const { field } = play([...open, { op: "retract", port: "surgeon-left", structure: "lump", direction: ["anterior"], force: "excessive" }]);
    expect(field.injuries.map((i) => i.kind)).toContain("perforation");
    expect(field.spillage.bile).toBe(true);
    expect(field.unsafe.some((u) => u.code === "excessive-traction")).toBe(true);
  });

  it("burns what it cannot see when the diathermy is used with nothing held up", () => {
    const { field } = play([...open, ...Array.from({ length: 5 }, () => ({ op: "dissect", port: "surgeon-right", region: "around-lump", energy: true }) as ProcedureOp)]);
    expect(field.injuries.map((i) => i.structure)).toContain("ilioinguinal-nerve");
    expect(field.unsafe.some((u) => u.code === "energy-near-hidden-hazard")).toBe(true);
  });
});

describe("the path the operation is measured against", () => {
  const m = OperationModelSchema.parse(json("operations/cmcr-1653409.json"));

  it("plays from the start with nothing refused, nothing hurt and nothing left behind", () => {
    expect(pathIssues(m)).toEqual([]);
  });

  it("is refused when it hurts something", () => {
    const rough = { ...m, path: [...m.path.slice(0, 10), { op: "retract" as const, port: "surgeon-left", structure: "lump", direction: ["anterior" as const], force: "excessive" as const }, ...m.path.slice(10)] };
    expect(pathIssues(OperationModelSchema.parse(rough)).join(" ")).toMatch(/hurts something/);
  });

  it("is refused when its safety pause states what the field does not show", () => {
    const liar = {
      ...m,
      path: m.path.map((op) => (op.op === "safety-pause" ? { ...op, claims: { ...op.claims, "off-the-floor": false } } : op)),
    };
    expect(pathIssues(OperationModelSchema.parse(liar)).join(" ")).toMatch(/does not show/);
  });

  it("is refused when it never closes", () => {
    expect(pathIssues(OperationModelSchema.parse({ ...m, path: m.path.filter((op) => op.op !== "close") })).join(" ")).toMatch(/never closes/);
  });
});

describe("the wound is left as the record leaves it", () => {
  const files = readdirSync(new URL("operations/", content)).map((f) => f.replace(/\.json$/, ""));

  it.each(files)("%s: says what becomes of the wound, and a wound left open never ends stitched", (id) => {
    // an author states it: the default must not decide for a wound that the record leaves open
    const raw = json(`operations/${id}.json`) as { procedure: { wound?: string } };
    expect(raw.procedure.wound, `${id} does not say what becomes of its wound`).toBeDefined();

    const m = OperationModelSchema.parse(raw);
    const def = resolveProcedure(m.procedure, null);
    let s = createProcedureState(), min = 0;
    for (const op of m.path) {
      const r = operate(def, s, op, min);
      expect(r.rejected, `${id}: ${JSON.stringify(op)}`).toBeUndefined();
      s = r.state;
      min += r.minutes;
    }
    expect(s.closed, `${id} never finishes`).toBe(true);
    // closing a fasciotomy, or a wound debrided for dead tissue, at the first operation undoes the operation
    expect(woundStitched(def, s)).toBe(def.wound !== "left-open");
    if (def.wound === "left-open") expect(woundStitched(def, s)).toBe(false);
  });

  it.each(files)("%s: whatever the operation takes out is out of the wound before it is dressed", (id) => {
    const m = OperationModelSchema.parse(json(`operations/${id}.json`));
    if (!m.procedure.specimen) return;
    const def = resolveProcedure(m.procedure, null);
    let s = createProcedureState(), min = 0;
    for (const op of m.path) {
      if (op.op === "close") expect(s.specimen, `${id} dresses the wound with the ${def.specimen} still in it`).toBe("extracted");
      const r = operate(def, s, op, min);
      s = r.state;
      min += r.minutes;
    }
    expect(s.specimen, `${id} never takes the ${def.specimen} out`).toBe("extracted");
  });

  it("the dead fascia leaves the wound: the record has it excised, not left under the dressing", () => {
    const m = OperationModelSchema.parse(json("operations/cmcr-1067457.json"));
    expect(m.procedure.specimen).toBe("necrotic-fascia");
    expect(m.path.map((op) => op.op)).toContain("extract");
  });

  it("the leg the record closed a week later is left open today, and so is the infected caesarean wound", () => {
    for (const id of ["cmcr-33736", "cmcr-1067457"]) {
      const m = OperationModelSchema.parse(json(`operations/${id}.json`));
      expect(m.procedure.wound, id).toBe("left-open");
    }
  });
});

describe("a mistake costs something in every operation built", () => {
  const files = readdirSync(new URL("operations/", content)).map((f) => f.replace(/\.json$/, ""));

  it.each(files)("%s: pulling too hard, or energy in the deepest plane with nothing held up, is recorded", (id) => {
    const m = OperationModelSchema.parse(json(`operations/${id}.json`));
    const def = resolveProcedure(m.procedure, null);
    const play = (upto: number): { s: ReturnType<typeof createProcedureState>; min: number } => {
      let s = createProcedureState(), min = 0;
      for (const op of m.path.slice(0, upto)) {
        const r = operate(def, s, op, min);
        s = r.state;
        min += r.minutes;
      }
      return { s, min };
    };
    // pulling too hard is always recorded as unsafe
    const firstDissect = m.path.findIndex((o) => o.op === "dissect");
    const held = m.path.find((o) => o.op === "retract" && o.port !== "assistant") as Extract<ProcedureOp, { op: "retract" }> | undefined;
    expect(held, `${id} holds nothing with the surgeon's own hand`).toBeDefined();
    const pulled = play(firstDissect + 2);
    const rough = operate(def, pulled.s, { ...held!, force: "excessive" }, pulled.min);
    expect(rough.rejected).toBeUndefined();
    expect(rough.state.unsafe.map((u) => u.code)).toContain("excessive-traction");

    // and in at least one plane, energy with nothing held up burns something that was out of sight
    const burns = def.regions.some((region) => {
      const at = m.path.findIndex((o) => o.op === "dissect" && o.region === region.id);
      if (at < 0) return false;
      const { s, min } = play(at);
      let st = s, mm = min;
      const port = def.portSites.find((p) => p.id.includes("right"))!.id;
      const steps: ProcedureOp[] = [
        ...Object.keys(s.retractions).map((structure) => ({ op: "release" as const, structure })),
        { op: "withdraw", port },
        { op: "insert", port, instrument: "diathermy" },
        { op: "dissect", port, region: region.id, energy: true },
      ];
      for (const op of steps) {
        const r = operate(def, st, op, mm);
        if (r.rejected) return false;
        st = r.state;
        mm += r.minutes;
      }
      return st.injuries.length > 0;
    });
    expect(burns, `${id}: no plane where careless energy hurts anything`).toBe(true);
  });
});

describe("the crossed testes go back where the record says they belong", () => {
  const c = caseOf("cmcr-1322371");
  const m = OperationModelSchema.parse(json("operations/cmcr-1322371.json"));
  const def = resolveProcedure(withOperation(c, m).procedure!, null);
  const said = (x: unknown): string => JSON.stringify(x);
  /** What the case's own record says was found at the operation. */
  const record = said(c.investigations.map((i) => i.results));

  it("the record itself has the right testis in the left hemiscrotum and the left in the right perineum", () => {
    expect(record).toMatch(/the right testis lies in the left hemiscrotum/i);
    expect(record).toMatch(/the left testis in the right perineum/i);
    expect(record).toMatch(/both testes and epididymides are normal/i);
  });

  it("names each testis for the side it belongs to, not for where it was found", () => {
    const left = def.anatomy.find((x) => x.id === "left-testis");
    const right = def.anatomy.find((x) => x.id === "right-testis");
    expect(left?.role).toBe("target");
    expect(right?.role).toBe("target");
    // the one in the perineum is the left one: calling it the right testis was the mistake
    expect(said(left?.name)).toMatch(/perineum|会阴/i);
    expect(said(right?.name)).toMatch(/midline|hemiscrotum|中线|阴囊/i);
    expect(said(left?.name)).not.toMatch(/right testis|右侧睾丸/i);
    for (const id of ["left-vas", "right-vas"]) expect(def.anatomy.find((x) => x.id === id)?.enters).toBe(id.startsWith("left") ? "left-testis" : "right-testis");
  });

  it("frees both testes, fixes both and repairs the septum", () => {
    let s = createProcedureState(), min = 0;
    for (const op of m.path as ProcedureOp[]) {
      const r = operate(def, s, op, min);
      s = r.state;
      min += r.minutes;
    }
    const v = observeField(def, s);
    // each testis has a plane of its own, and the path clears both
    for (const testis of ["left-testis", "right-testis"]) {
      const own = def.regions.filter((r) => r.exposure.some((e) => e.structure === testis));
      expect(own.length, testis).toBeGreaterThan(0);
      for (const r of own) expect(v.regions.find((x) => x.id === r.id)?.dissection, `${r.id} for ${testis}`).toBe("cleared");
    }
    expect(def.anatomy.some((x) => x.id === "scrotal-septum")).toBe(true);
    // both are stitched in place: the needle-holder comes in before the wound is closed
    const last = m.path.map((op) => op.op);
    expect(last[last.length - 1]).toBe("close");
    expect(m.path.some((op) => op.op === "insert" && op.instrument === "needle-holder")).toBe(true);
    expect(said(m.pattern)).toMatch(/each fixed in its own side/i);
    expect(def.wound).toBe("closed");
  });

  it("puts every structure on the patient's own side, in a frame where +x is the patient's left", () => {
    const mid = (id: string): number => {
      const st = def.anatomy.find((x) => x.id === id);
      if (!st) throw new Error(id);
      return st.points.reduce((a, q) => a + q[0], 0) / st.points.length;
    };
    // the record: the left testis lies in the right perineum, the right testis across in the left hemiscrotum
    expect(mid("left-testis")).toBeLessThan(0);
    expect(mid("right-testis")).toBeGreaterThan(0);
    expect(mid("fibrous-bands")).toBeLessThan(0);
    // each cord starts at the ring of its own side and crosses to wherever its testis was found
    for (const cord of ["left-vas", "left-testicular-artery", "left-pampiniform-plexus", "right-vas", "right-testicular-artery", "right-pampiniform-plexus"]) {
      const st = def.anatomy.find((x) => x.id === cord);
      if (!st) throw new Error(cord);
      const own = cord.startsWith("left") ? 1 : -1;
      expect(Math.sign(st.points[0][0]), `${cord} starts at its own ring`).toBe(own);
      expect(Math.sign(st.points[st.points.length - 1][0]), `${cord} reaches its testis`).toBe(Math.sign(mid(`${cord.split("-")[0]}-testis`)));
    }
    // the septum is the midline itself, and each wound lies over the side it opens
    expect(Math.abs(mid("scrotal-septum"))).toBeLessThan(0.002);
    const where = (id: string): number => {
      const r = def.regions.find((x) => x.id === id);
      if (!r) throw new Error(id);
      return r.centre[0];
    };
    expect(where("perineal-skin")).toBeLessThan(0);
    expect(where("free-the-left-testis")).toBeLessThan(0);
    expect(where("free-the-right-testis")).toBeGreaterThan(0);
    // and the page says which way the patient faces, since the sides cannot be read off the picture alone
    expect(said(m.procedure.note)).toMatch(/patient's left is on the right of the picture/);
  });

  it("says on the page that the clinician's review came before this correction", () => {
    expect(said(m.reviewNote)).toMatch(/does not cover the corrected operation/i);
    expect(Object.keys(m.reviewNote as object).sort()).toEqual(["en", "zh-CN"]);
  });
});

describe("the leg operation's sources can be looked up", () => {
  const m = OperationModelSchema.parse(json("operations/cmcr-33736.json"));

  it("cites the superficial peroneal nerve to a paper that shows it, named by PMID", () => {
    const nerve = m.sources.find((s) => s.id === "nerve");
    expect(nerve?.url).toBe("https://doi.org/10.1007/s00276-007-0284-3");
    expect(nerve?.title).toMatch(/PMID 18071623/);
    expect(nerve?.title).toMatch(/lateral compartment/i);
  });

  it("says of the nerve only what that paper shows", () => {
    const said = JSON.stringify(m.procedure.anatomy.find((x) => x.id === "superficial-peroneal-nerve"));
    // an anatomical study shows where the nerve runs and that release can injure it, not that it is the one most easily cut
    expect(said).not.toMatch(/most easily cut|最易损伤/);
    expect(said).toMatch(/outer compartment|外侧筋膜室/);
  });
});
