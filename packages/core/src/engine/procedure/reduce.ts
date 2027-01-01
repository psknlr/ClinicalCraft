/**
 * The operative-field reducer (docs/PROCEDURE.md §5): `operate(def, state, op, clock)` applies one
 * operator step. Pure and deterministic. A step that is physically impossible (an instrument out of
 * reach, a clip on a structure not yet free all round, a 10 mm scope in a 5 mm port) is rejected; a
 * step that is possible but unsafe is carried out and recorded (`state.unsafe`) with whatever
 * consequence the anatomy gives it — an injury follows from what was actually clipped, divided or
 * burnt, never from a script.
 */
import type { InjuryKind, UnsafeCode } from "../../schema/common.js";
import type { InstrumentId, ProcedureDefinition, ProcedureOp, ProcedureOpType, ProcedureSignal, Structure, Vec3 } from "../../schema/procedure.js";
import { claimAsserts } from "./claims.js";
import {
  appearanceRule,
  assignHandles,
  clearedFraction,
  exposure,
  fieldClosedReason, fieldOpen,
  isTubular,
  isVisible,
  obscured,
  regionOf,
  specimenParts,
  structureOf,
  structureOfHandle,
  viewCriteria,
  entering,
} from "./field.js";
import { directionVector, portReport, reach, shaftsClash } from "./geometry.js";
import { cloneProcedureState, type Injury, type PortState, type ProcedureState } from "./state.js";
import { nameVocabulary } from "./variant.js";

/** What `identify … as` records when the operator sees a structure and cannot say what it is. */
export const UNCERTAIN = "uncertain";

export type { ProcedureSignal };

export interface ProcedureStepResult {
  state: ProcedureState;
  /** Minutes the step takes on a simulated clock. */
  minutes: number;
  signals: ProcedureSignal[];
  rejected?: { code: "invalid" | "requirements-unmet" | "unknown-id"; message: string };
}

/** Default minutes per step (a definition's `minutes` overrides by op name, or by `image:ioc` / `bailout:convert-open`). */
const MINUTES: Record<string, number> = {
  "plan-ports": 0,
  insufflate: 3,
  desufflate: 1,
  insert: 0.5,
  withdraw: 0.25,
  retract: 0.5,
  release: 0.25,
  dissect: 2,
  isolate: 2,
  identify: 0,
  "safety-pause": 1,
  clip: 0.5,
  divide: 0.5,
  coagulate: 0.5,
  suction: 1,
  irrigate: 1,
  "image:ioc": 10,
  "image:lap-us": 6,
  inspect: 1,
  recognise: 0,
  bag: 2,
  extract: 3,
  "bailout:call-help": 5,
  "bailout:convert-open": 20,
  "bailout:subtotal-fenestrating": 20,
  "bailout:subtotal-reconstituting": 25,
  "bailout:abandon-refer": 5,
  close: 5,
};

/** What each instrument can do (docs/PROCEDURE.md §2); front-ends offer these and nothing else. */
export const INSTRUMENT_OPS: Readonly<Record<InstrumentId, readonly ProcedureOpType[]>> = {
  scalpel: ["dissect", "divide"],
  forceps: ["retract"],
  retractor: ["retract"],
  diathermy: ["dissect", "isolate", "coagulate", "divide"],
  "needle-holder": [],
  laparoscope: [],
  grasper: ["retract"],
  maryland: ["retract", "dissect", "isolate", "coagulate"],
  hook: ["dissect", "isolate", "coagulate"],
  scissors: ["dissect", "divide"],
  "clip-applier": ["clip"],
  suction: ["suction", "irrigate"],
  "retrieval-bag": ["bag"],
  cholangiocatheter: ["image"],
  "lap-us": ["image"],
};

/** Instruments that deliver energy (monopolar hook, Maryland). */
export const ENERGY_INSTRUMENTS: ReadonlySet<InstrumentId> = new Set(["hook", "maryland", "diathermy"]);
const CAN = INSTRUMENT_OPS;
const ENERGY = ENERGY_INSTRUMENTS;

/** Default instrument diameters (mm). */
const DIAMETER: Record<InstrumentId, number> = {
  scalpel: 5,
  forceps: 5,
  retractor: 10,
  diathermy: 5,
  "needle-holder": 5,
  laparoscope: 10,
  grasper: 5,
  maryland: 5,
  hook: 5,
  scissors: 5,
  "clip-applier": 5,
  suction: 5,
  "retrieval-bag": 10,
  cholangiocatheter: 5,
  "lap-us": 10,
};

class Rejection extends Error {
  constructor(
    readonly code: "invalid" | "requirements-unmet" | "unknown-id",
    message: string,
  ) {
    super(message);
  }
}
const reject = (code: Rejection["code"], message: string): never => {
  throw new Rejection(code, message);
};

interface Step {
  def: ProcedureDefinition;
  s: ProcedureState;
  at: number;
  signals: ProcedureSignal[];
  /** A colleague doing this step (a staff id); undefined: the operator. */
  actor?: string;
}

/** What a colleague holding a port may do with it (the operator does everything else). */
const ASSIST_OPS: ReadonlySet<ProcedureOpType> = new Set(["hand-over", "retract", "release", "withdraw", "suction", "irrigate"]);

/** Only the one who holds a port works it: the operator, or the colleague it was handed to. */
function mine(x: Step, p: PortState): void {
  const holder = p.holder ?? null;
  const actor = x.actor ?? null;
  if (holder === actor) return;
  if (holder) reject("requirements-unmet", `${holder} holds the ${p.instrument ?? "instrument"} in port "${p.site}": ask them to hand it back first.`);
  reject("requirements-unmet", `Port "${p.site}" is the operator's: it has not been handed to ${actor}.`);
}

function unsafe(x: Step, code: UnsafeCode, structure?: string): void {
  x.s.unsafe.push({ code, at: x.at, ...(structure ? { structure } : {}) });
}

function injure(x: Step, injury: Omit<Injury, "at" | "recognised">): void {
  if (x.s.injuries.some((i) => i.kind === injury.kind && i.structure === injury.structure)) return;
  x.s.injuries.push({ ...injury, at: x.at, recognised: false });
}

function portOf(x: Step, id: string): PortState {
  const p = x.s.ports.find((q) => q.site === id);
  if (!p) reject("unknown-id", `There is no port "${id}" in the chosen plan.`);
  return p!;
}

/** A port worked by this step (not a hand-over): it must be the actor's. */
function ownPort(x: Step, id: string): PortState {
  const p = portOf(x, id);
  mine(x, p);
  return p;
}

function siteOf(x: Step, id: string) {
  return x.def.portSites.find((p) => p.id === id)!;
}

/** The instrument in `port`, which must be able to do `op`. */
function working(x: Step, port: string, op: ProcedureOpType): { p: PortState; instrument: InstrumentId } {
  const p = ownPort(x, port);
  if (!p.instrument) reject("requirements-unmet", `No instrument is in port "${port}".`);
  if (!CAN[p.instrument!].includes(op)) reject("invalid", `The ${p.instrument} in port "${port}" cannot ${op}.`);
  if (!fieldOpen(x.def, x.s)) reject("requirements-unmet", fieldClosedReason(x.def, x.s)!);
  return { p, instrument: p.instrument! };
}

/** The point an instrument works on for a structure (its middle point) or a region (its centre). */
function pointOf(st: Structure): Vec3 {
  return st.points[Math.floor((st.points.length - 1) / 2)];
}

/** Reach the point from the port, record the tip, count clashes and crossed hands. */
function workAt(x: Step, p: PortState, point: Vec3): void {
  const site = siteOf(x, p.site);
  const length = x.def.instruments.find((i) => i.id === p.instrument)?.lengthM;
  const r = reach(site.at, site.normal ?? [0, 0, 1], point, length);
  if (!r.ok) reject("requirements-unmet", r.reason === "too-far" ? `The instrument in port "${p.site}" cannot reach that far.` : `Port "${p.site}" is at too steep an angle to that point.`);
  p.tip = point;
  for (const other of x.s.ports) {
    if (other === p || !other.instrument || !other.tip || other.role === "camera") continue;
    if (shaftsClash(site.at, point, siteOf(x, other.site).at, other.tip)) {
      x.s.counters.clashes++;
      x.signals.push("instrument-clash");
      break;
    }
  }
  if (p.hand) {
    const plan = x.def.portPlans.find((q) => q.id === x.s.plan);
    if (plan && portReport(x.def, plan).handsCross) x.s.counters.crossings++;
  }
}

function handleStructure(x: Step, handle: string): Structure {
  const st = structureOfHandle(x.def, x.s, handle);
  if (!st || !isVisible(x.def, x.s, st)) reject("unknown-id", `Nothing called "${handle}" is in view.`);
  return st!;
}

/** Visible injuries the operator has not said aloud, before going on with an irreversible step or closing. */
function continuing(x: Step): void {
  if (x.s.injuries.some((i) => i.visible && !i.recognised)) unsafe(x, "continued-after-injury");
}

/** The checks an irreversible step (clip, divide) on a target or critical structure is recorded against. */
function irreversible(x: Step, st: Structure, handle: string): void {
  if (st.role !== "target" && st.role !== "critical") return;
  const gates = x.def.views.filter((v) => v.gatesIrreversible);
  if (gates.length) {
    const last = [...x.s.pauses].reverse().find((p) => gates.some((g) => g.id === p.view));
    if (!last) unsafe(x, "irreversible-without-pause", st.id);
    else {
      // the field's own verdict, and the operator's: a learner who records that the view is not achieved and
      // clips anyway has gone against their own judgement, whatever the field happened to show (a criterion
      // left unclaimed is not a criterion confirmed)
      if (!last.achieved) unsafe(x, "irreversible-without-view", st.id);
      if (!Object.keys(last.truth).every((c) => claimAsserts(last, c))) unsafe(x, "irreversible-against-own-pause", st.id);
    }
  }
  const claim = x.s.claims[handle];
  if (!claim || claim === UNCERTAIN) unsafe(x, "irreversible-on-unidentified", st.id);
  else if (claim !== st.id) unsafe(x, "irreversible-on-misidentified", st.id);
  if (obscured(x.s)) unsafe(x, "blind-in-obscured-field", st.id);
  continuing(x);
}

/** Leaks: the injuries a clip on the stump can close again (bile, or the duct itself outside the biliary tree). */
const LEAK_KINDS: ReadonlySet<InjuryKind> = new Set(["bile-leak", "duct-injury"]);

/**
 * A leak this clip can bring under control: a duct already divided, still running, whose injury is minor. A major
 * duct injury is not closed by a clip (it needs a repair, as major bleeding needs a bail-out), and a duct merely
 * occluded by a clip is no leak.
 */
function openLeak(s: ProcedureState, st: Structure): Injury | undefined {
  if (!s.divided.includes(st.id)) return undefined;
  return s.injuries.find((i) => i.structure === st.id && LEAK_KINDS.has(i.kind) && i.severity !== "major" && i.controlled !== true);
}

function bleed(x: Step, source: string, severity: "ooze" | "brisk" | "major"): void {
  if (x.s.bleeding.some((b) => b.source === source && !b.controlled)) return;
  x.s.bleeding.push({ source, severity, controlled: false, suctioned: false });
  x.signals.push(severity === "major" ? "major-bleeding" : "bleeding");
  if (severity !== "ooze") x.signals.push("field-obscured");
}

function spill(x: Step): void {
  x.s.spillage.bile = true;
  x.s.spillage.cleared = false;
  x.signals.push("bile-in-field");
  if (x.def.stones) {
    x.s.spillage.stones = true;
    x.signals.push("stones-spilled");
  }
}

function perforate(x: Step, structure: string): void {
  if (x.s.injuries.some((i) => i.kind === "perforation")) return;
  injure(x, { kind: "perforation", structure, visible: true, severity: "minor" });
  spill(x);
}

/**
 * A duct hurt: in an operation on the biliary tree it is a bile duct injury and bile escapes; in any other
 * operation the duct is named for itself and nothing bilious is spilled.
 */
const biliary = (def: ProcedureDefinition): boolean =>
  def.specimen === "gallbladder" || def.anatomy.some((st) => /bile|biliary|cystic|hepatic|choledoch/i.test(st.id));
const ductInjury = (def: ProcedureDefinition): "bile-duct-injury" | "duct-injury" => (biliary(def) ? "bile-duct-injury" : "duct-injury");

/** What dividing a duct or vessel does (a deliberate division, or one torn by dissection through its plane). */
function divisionConsequences(x: Step, st: Structure): void {
  const secured = (x.s.clips[st.id] ?? 0) >= 2;
  if (st.role === "target" && !secured) {
    if (st.kind === "duct") {
      injure(x, { kind: biliary(x.def) ? "bile-leak" : "duct-injury", structure: st.id, visible: true, severity: "minor", controlled: false });
      if (biliary(x.def)) spill(x);
    } else {
      injure(x, { kind: "bleeding", structure: st.id, visible: true, severity: "minor" });
      bleed(x, st.id, "brisk");
    }
  }
  if (st.role === "critical") {
    if (st.kind === "duct") {
      injure(x, { kind: ductInjury(x.def), structure: st.id, visible: true, severity: "major" });
      if (biliary(x.def)) spill(x);
    } else {
      injure(x, { kind: "vascular-injury", structure: st.id, visible: true, severity: "major" });
      bleed(x, st.id, "major");
    }
  }
}

/** A structure torn by dissection (fibrosis, or a plane it crosses): visible as bile or blood. */
function tear(x: Step, st: Structure): void {
  if (!x.s.divided.includes(st.id)) x.s.divided.push(st.id);
  divisionConsequences(x, st);
}

function ended(x: Step): boolean {
  return x.s.closed || x.s.bailouts.includes("convert-open") || x.s.bailouts.includes("abandon-refer");
}

const DISSECTION_OPS: ReadonlySet<ProcedureOpType> = new Set(["dissect", "isolate", "clip", "divide", "coagulate", "retract", "image", "bag"]);

function apply(x: Step, op: ProcedureOp): void {
  const { def, s } = x;
  if (x.actor && !ASSIST_OPS.has(op.op)) reject("invalid", `Only the operator does "${op.op}": ${x.actor} assists (hand-over, retract, release, withdraw, suction, irrigate).`);
  if (ended(x) && op.op !== "inspect" && op.op !== "recognise") reject("requirements-unmet", s.closed ? "The operation is closed." : "The laparoscopic operation has ended.");
  if (s.bailouts.some((b) => b.startsWith("subtotal")) && DISSECTION_OPS.has(op.op)) reject("requirements-unmet", "A subtotal cholecystectomy was chosen: no further dissection.");
  switch (op.op) {
    case "plan-ports": {
      const plan = def.portPlans.find((p) => p.id === op.plan);
      if (!plan) return reject("unknown-id", `There is no port plan "${op.plan}".`);
      if (s.insufflated || s.ports.some((p) => p.instrument)) return reject("requirements-unmet", "The ports are already in: the plan can no longer change.");
      s.plan = plan.id;
      s.ports = plan.ports.map((p) => ({ site: p.site, role: p.role, sizeMm: p.sizeMm, ...(p.hand ? { hand: p.hand } : {}), instrument: null, tip: null }));
      if (portReport(def, plan).handsCross) x.signals.push("hands-cross");
      return;
    }
    case "insufflate": {
      if (def.approach === "open") return reject("requirements-unmet", "This operation is open: there is no gas to put in.");
      if (!s.plan) return reject("requirements-unmet", "Choose the port plan first.");
      // no gas, no pneumoperitoneum: the insufflator must work (a backup connected restores it)
      if (s.supply?.gas === false) return reject("requirements-unmet", "There is no CO₂ supply: the insufflator is not working (switched off or out of service). Switch it on, or connect a working one, first.");
      if (op.pressure > def.insufflation.max) {
        unsafe(x, "insufflation-over-max");
        x.signals.push("pressure-high");
      }
      s.insufflated = true;
      s.pressure = op.pressure;
      assignHandles(def, s);
      return;
    }
    case "desufflate":
      s.insufflated = false;
      s.pressure = 0;
      return;
    case "insert": {
      const p = ownPort(x, op.port);
      if (!def.instruments.some((i) => i.id === op.instrument)) return reject("unknown-id", `No ${op.instrument} is on the instrument table.`);
      const diameter = def.instruments.find((i) => i.id === op.instrument)?.diameterMm ?? DIAMETER[op.instrument];
      if (diameter > p.sizeMm) return reject("invalid", `A ${diameter} mm ${op.instrument} does not pass a ${p.sizeMm} mm port.`);
      if (!s.insufflated && def.approach !== "open") return reject("requirements-unmet", "Insufflate before inserting instruments.");
      if (p.instrument === op.instrument) return;
      // the engine has no trocar step of its own: the first instrument into a working or assist port stands for
      // putting that port in, which is done under the scope's direct vision. With nothing showing the field it
      // goes in blind — carried out, as every unsafe act is, and recorded (the camera port is how the view starts)
      if (!p.instrument && p.role !== "camera" && !fieldOpen(def, s)) unsafe(x, "blind-insertion", p.site);
      if (p.instrument) {
        s.counters.exchanges++;
        for (const [k, r] of Object.entries(s.retractions)) if (r.port === p.site) delete s.retractions[k];
      }
      p.instrument = op.instrument;
      p.tip = null;
      assignHandles(def, s);
      return;
    }
    case "withdraw": {
      const p = ownPort(x, op.port);
      for (const [k, r] of Object.entries(s.retractions)) if (r.port === p.site) delete s.retractions[k];
      p.instrument = null;
      p.tip = null;
      delete p.holder;
      return;
    }
    case "hand-over": {
      const p = portOf(x, op.port);
      if (!p.instrument) return reject("requirements-unmet", `No instrument is in port "${op.port}": there is nothing to hand over.`);
      const from = p.holder ?? null;
      const to = op.to ?? null;
      if (from === to) return reject("invalid", `${to ?? "The operator"} already holds the ${p.instrument} in port "${op.port}".`);
      const actor = x.actor ?? null;
      if (actor !== from && actor !== to) return reject("invalid", `Only the one who holds the ${p.instrument} in port "${op.port}" or the one who takes it can hand it over.`);
      if (to) p.holder = to;
      else delete p.holder;
      return;
    }
    case "retract": {
      const { p } = working(x, op.port, "retract");
      const st = structureOf(def, op.structure);
      if (!st || !isVisible(def, s, st)) return reject("unknown-id", `"${op.structure}" is not in view.`);
      if (isTubular(st)) return reject("invalid", "Grasp an organ, not a duct or vessel.");
      workAt(x, p, pointOf(st));
      for (const [k, r] of Object.entries(s.retractions)) if (r.port === p.site) delete s.retractions[k];
      s.retractions[st.id] = { port: p.site, direction: directionVector(op.direction), force: op.force };
      if (op.force === "excessive") {
        unsafe(x, "excessive-traction", st.id);
        if (specimenParts(def).has(st.id)) perforate(x, st.id);
        else {
          // what runs into an organ is torn when the organ is pulled too hard, whether or not it can be seen
          const tube = def.anatomy.find((t) => t.enters === st.id && isTubular(t) && !s.divided.includes(t.id));
          if (tube) tear(x, tube);
        }
      }
      assignHandles(def, s);
      return;
    }
    case "release": {
      const r = s.retractions[op.structure];
      if (r) mine(x, portOf(x, r.port));
      delete s.retractions[op.structure];
      return;
    }
    case "dissect": {
      const { p, instrument } = working(x, op.port, "dissect");
      const region = regionOf(def, op.region);
      if (!region) return reject("unknown-id", `There is no region "${op.region}".`);
      if (op.energy && !ENERGY.has(instrument)) return reject("invalid", `The ${instrument} delivers no energy.`);
      if (obscured(s)) return reject("requirements-unmet", "The field is obscured by blood: suction first.");
      for (const prior of region.after) if (clearedFraction(def, s, prior) < 0.5) return reject("requirements-unmet", `Open "${prior}" first.`);
      workAt(x, p, region.centre);
      const e = exposure(def, s, region.id);
      const before = s.cleared[region.id] ?? 0;
      let after = Math.min(region.units, before + (op.energy ? 1.5 : 1) * (e < 0.5 ? 0.5 : 1));
      if (region.fibrosis) {
        // dense fibrosis: the step that reaches the safe limit stops there (and is felt); every step beyond tears
        const safe = region.fibrosis.safeTo * region.units;
        if (before < safe - 1e-9) {
          if (after >= safe) {
            after = safe;
            x.signals.push("dense-fibrosis");
          }
        } else {
          const tornId = region.fibrosis.injures ?? region.hazards[0];
          unsafe(x, "dissection-beyond-safe-plane", tornId);
          const torn = tornId ? structureOf(def, tornId) : undefined;
          if (torn) tear(x, torn);
        }
      }
      s.cleared[region.id] = after;
      s.exposedMax[region.id] = Math.max(s.exposedMax[region.id] ?? 0, e);
      if (op.energy) {
        for (const hazardId of region.hazards) {
          const hazard = structureOf(def, hazardId);
          if (!hazard || isVisible(def, s, hazard) || e >= 0.6) continue;
          unsafe(x, "energy-near-hidden-hazard", hazardId);
          if (e < 0.4) injure(x, { kind: "thermal-injury", structure: hazardId, visible: false, severity: "major" });
        }
        if (region.bed && e < 0.5 && def.specimen) perforate(x, def.specimen);
      }
      assignHandles(def, s);
      // a duct or vessel crossing the plane is divided when the dissection through it is completed
      if (clearedFraction(def, s, region.id) >= 1) for (const st of def.anatomy) if (st.crosses === region.id && !s.divided.includes(st.id)) tear(x, st);
      if (region.bed && clearedFraction(def, s, region.id) >= 1 && s.specimen === "in-situ") {
        const parts = specimenParts(def);
        const tethers = def.anatomy.filter((st) => st.enters && parts.has(st.enters) && st.role === "target");
        if (tethers.every((st) => s.divided.includes(st.id))) {
          s.specimen = "detached";
          x.signals.push("specimen-detached");
        }
      }
      return;
    }
    case "isolate": {
      const { p } = working(x, op.port, "isolate");
      const st = handleStructure(x, op.handle);
      if (!isTubular(st)) return reject("invalid", "Only a duct or vessel can be freed all round.");
      if (obscured(s)) return reject("requirements-unmet", "The field is obscured by blood: suction first.");
      if (st.in && clearedFraction(def, s, st.in) < 0.8) return reject("requirements-unmet", "Clear more of the surrounding tissue before freeing it all round.");
      workAt(x, p, pointOf(st));
      if (!s.isolated.includes(st.id)) s.isolated.push(st.id);
      return;
    }
    case "identify": {
      handleStructure(x, op.handle);
      // any name of the vocabulary (the base and every variant): naming never reveals which anatomy is real;
      // `uncertain`: the operator sees it and cannot name it (still unidentified for an irreversible step)
      if (op.as !== UNCERTAIN && !nameVocabulary(def).includes(op.as)) return reject("unknown-id", `"${op.as}" is not a structure of this operation.`);
      s.claims[op.handle] = op.as;
      return;
    }
    case "safety-pause": {
      const view = def.views.find((v) => v.id === op.view);
      if (!view) return reject("unknown-id", `There is no safety view "${op.view}".`);
      const truth = viewCriteria(def, s, view.id);
      for (const c of view.criteria) {
        const claim = op.claims[c.id];
        if (typeof claim === "number" && !("onlyEntering" in c.test && c.test.count != null)) return reject("invalid", `"${c.id}" is not a count: claim true or false.`);
      }
      const counted = view.criteria.filter((c) => "onlyEntering" in c.test && c.test.count != null);
      const enteringCounts = Object.fromEntries(counted.map((c) => [c.id, entering(def, (c.test as { onlyEntering: string }).onlyEntering).length]));
      s.pauses.push({
        at: x.at,
        view: view.id,
        claims: { ...op.claims },
        truth,
        ...(counted.length ? { entering: enteringCounts } : {}),
        achieved: Object.values(truth).every(Boolean),
        step: s.counters.steps,
      });
      return;
    }
    case "clip": {
      const { p } = working(x, op.port, "clip");
      const st = handleStructure(x, op.handle);
      if (!isTubular(st)) return reject("invalid", "Clips go on a duct or vessel.");
      const stump = s.bleeding.find((b) => b.source === st.id && !b.controlled);
      // a stump the operator is closing again — bleeding, or a divided duct still leaking — is reached and clipped
      // as a stump, not freed all round afresh, and the clip repairs what is already done rather than being itself
      // an irreversible step on the structure
      const leak = openLeak(s, st);
      if (!s.isolated.includes(st.id) && !stump && !leak) return reject("requirements-unmet", "The applier cannot close round a structure that is not free all round.");
      workAt(x, p, pointOf(st));
      if (!stump && !leak) irreversible(x, st, op.handle);
      else if (obscured(s)) unsafe(x, "blind-in-obscured-field", st.id);
      s.clips[st.id] = (s.clips[st.id] ?? 0) + op.count;
      if (stump && stump.severity !== "major") {
        stump.controlled = true;
        x.signals.push("bleeding-controlled");
      }
      // the bile stops: what has already escaped is still there until it is suctioned (`spillage`)
      if (leak) leak.controlled = true;
      if (st.role === "critical") injure(x, { kind: st.kind === "duct" ? ductInjury(def) : "vascular-injury", structure: st.id, visible: false, severity: "major" });
      return;
    }
    case "divide": {
      const { p } = working(x, op.port, "divide");
      const st = handleStructure(x, op.handle);
      if (!isTubular(st)) return reject("invalid", "Only a duct or vessel is divided here.");
      if (!s.isolated.includes(st.id)) return reject("requirements-unmet", "Free it all round before dividing it.");
      if (s.divided.includes(st.id)) return reject("requirements-unmet", "It is already divided.");
      workAt(x, p, pointOf(st));
      irreversible(x, st, op.handle);
      s.divided.push(st.id);
      divisionConsequences(x, st);
      return;
    }
    case "coagulate": {
      const { p } = working(x, op.port, "coagulate");
      const st = handleStructure(x, op.handle);
      workAt(x, p, pointOf(st));
      if (obscured(s)) unsafe(x, "blind-in-obscured-field", st.id);
      const source = s.bleeding.find((b) => b.source === st.id && !b.controlled);
      if (source && source.severity !== "major") {
        source.controlled = true;
        x.signals.push("bleeding-controlled");
      }
      if (st.role === "critical") injure(x, { kind: "thermal-injury", structure: st.id, visible: false, severity: "major" });
      return;
    }
    case "suction":
    case "irrigate": {
      working(x, op.port, op.op);
      if (op.op === "suction") {
        const wasObscured = obscured(s);
        for (const b of s.bleeding) if (!b.controlled) b.suctioned = true;
        if (s.spillage.bile || s.spillage.stones) s.spillage.cleared = true;
        if (wasObscured && !obscured(s)) x.signals.push("field-clear");
      }
      return;
    }
    case "image": {
      const { instrument } = working(x, op.port, "image");
      if ((op.modality === "ioc") !== (instrument === "cholangiocatheter")) return reject("invalid", op.modality === "ioc" ? "Cholangiography needs the cholangiocatheter." : "Laparoscopic ultrasound needs the probe.");
      if (op.modality === "ioc") {
        const parts = specimenParts(def);
        const duct = def.anatomy.find((st) => st.role === "target" && st.kind === "duct" && st.enters && parts.has(st.enters));
        if (!duct || !s.isolated.includes(duct.id) || s.divided.includes(duct.id) || !(s.clips[duct.id] >= 1))
          return reject("requirements-unmet", "Cholangiography goes through a free, clipped (gallbladder side) and undivided cystic duct.");
      }
      if (!s.imaged.includes(op.modality)) s.imaged.push(op.modality);
      for (const i of s.injuries) if (i.kind === "bile-duct-injury") i.visible = true;
      x.signals.push("imaging-done");
      return;
    }
    case "inspect":
      if (!fieldOpen(def, s) && !ended(x)) return reject("requirements-unmet", fieldClosedReason(def, s)!);
      s.inspected = true;
      return;
    case "recognise": {
      const matches = s.injuries.filter((i) => i.kind === op.injury || (op.injury === "bleeding" && i.kind === "vascular-injury"));
      if (matches.length) for (const i of matches) i.recognised = true;
      else s.counters.falseAlarms++;
      return;
    }
    case "bag": {
      working(x, op.port, "bag");
      if (!def.specimen) return reject("invalid", "This operation takes nothing out: there is nothing to bag.");
      if (s.specimen !== "detached") return reject("requirements-unmet", `The ${def.specimen ?? "specimen"} is not free yet.`);
      s.specimen = "bagged";
      return;
    }
    case "extract": {
      const p = portOf(x, op.port);
      if (!def.specimen) return reject("invalid", "This operation takes nothing out: there is nothing to extract.");
      if (s.specimen !== "bagged") return reject("requirements-unmet", "Bag the specimen before taking it out.");
      if (p.sizeMm < 10) return reject("invalid", `A ${p.sizeMm} mm port is too small to extract the specimen.`);
      s.specimen = "extracted";
      return;
    }
    case "bailout": {
      if (!def.bailouts.includes(op.strategy)) return reject("invalid", `"${op.strategy}" is not available in this operation.`);
      // asked again: nothing more happens and no time passes
      if (s.bailouts.includes(op.strategy)) return reject("invalid", `"${op.strategy}" is already under way: nothing more was done.`);
      // A bail-out is a judgement on a field that has been looked at: it says that what is there cannot be done
      // safely as planned. Given up before anything was ever in view, there was nothing to judge it on. It is
      // recorded and not refused, because the contract rejects only what cannot be done (out of reach, not free
      // all round, the specimen in the way) and carries out what is possible but unsafe (docs/PROCEDURE.md §3):
      // a surgeon can convert or declare a subtotal without ever putting the scope in — it is not impossible,
      // it is unjustified, and an unsafe act needs no injury to follow it (`insufflation-over-max` has none).
      // Asking for help is never that judgement; neither is giving up because the equipment gives no picture or
      // no gas, which is the way out this engine itself offers.
      const lookedAt = fieldOpen(def, s) || s.fieldSeen === true;
      const equipmentDenies = s.supply?.image === false || s.supply?.gas === false;
      const unjudged = op.strategy !== "call-help" && !lookedAt && !equipmentDenies;
      if (op.strategy.startsWith("subtotal") && s.specimen !== "in-situ") return reject("requirements-unmet", `The ${def.specimen ?? "specimen"} is already free: a subtotal is no longer the question.`);
      const committed = s.bailouts.find((b) => b.startsWith("subtotal"));
      if (op.strategy.startsWith("subtotal") && committed) {
        // a change of subtotal technique is a revision of the plan, made explicitly
        if (!op.revise) return reject("requirements-unmet", `A ${committed} subtotal is committed: changing the technique needs an explicit revision (bailout {strategy, revise: true}).`);
        s.bailouts = s.bailouts.filter((b) => b !== committed);
        s.superseded = [...(s.superseded ?? []), committed];
      }
      if (unjudged) unsafe(x, "bailout-before-field-seen");
      s.bailouts.push(op.strategy);
      if (op.strategy === "convert-open") {
        // the laparoscopy ends at once: pressure released, every instrument out, every traction let go
        for (const b of s.bleeding) b.controlled = true;
        s.insufflated = false;
        s.pressure = 0;
        s.retractions = {};
        for (const p of s.ports) {
          p.instrument = null;
          p.tip = null;
          delete p.holder;
        }
      }
      return;
    }
    case "close": {
      const subtotal = s.bailouts.some((b) => b.startsWith("subtotal"));
      if (def.specimen && s.specimen !== "extracted" && !subtotal) return reject("requirements-unmet", "The specimen is still inside: take it out, or choose a bail-out first.");
      continuing(x);
      s.closed = true;
      s.insufflated = false;
      s.pressure = 0;
      s.retractions = {};
      for (const p of s.ports) {
        p.instrument = null;
        p.tip = null;
        delete p.holder;
      }
      return;
    }
  }
}

/** Minutes a step takes (definition override, else the default). */
function minutesFor(def: ProcedureDefinition, op: ProcedureOp): number {
  const key = op.op === "image" ? `image:${op.modality}` : op.op === "bailout" ? `bailout:${op.strategy}` : op.op;
  return def.minutes[key] ?? def.minutes[op.op] ?? MINUTES[key] ?? MINUTES[op.op] ?? 0;
}

/** Steps that can let traction go. */
const TRACTION_OPS: ReadonlySet<ProcedureOpType> = new Set(["release", "withdraw", "insert", "retract", "bailout"]);

/** The exposure of every region begun and not yet complete (the ones being worked). */
function openExposures(def: ProcedureDefinition, s: ProcedureState): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of def.regions) {
    const f = clearedFraction(def, s, r.id);
    if (f > 0 && f < 1) out.set(r.id, exposure(def, s, r.id));
  }
  return out;
}

/** Apply one step to the field (pure: the input state is never mutated); `actor`: a colleague doing it (default: the operator). */
export function operate(def: ProcedureDefinition, state: ProcedureState, op: ProcedureOp, at: number, actor?: string): ProcedureStepResult {
  const x: Step = { def, s: cloneProcedureState(state), at, signals: [], ...(actor ? { actor } : {}) };
  const before = TRACTION_OPS.has(op.op) ? openExposures(def, state) : null;
  try {
    apply(x, op);
    if (before && [...before].some(([id, e]) => e >= 0.5 && exposure(def, x.s, id) < 0.5)) x.signals.push("exposure-lost");
    // latched the first time the field is in view, so a later step still knows it was looked at once the scope is
    // out, the gas is down or the operation has been converted
    if (fieldOpen(def, x.s)) x.s.fieldSeen = true;
  } catch (err) {
    if (err instanceof Rejection) return { state, minutes: 0, signals: [], rejected: { code: err.code, message: err.message } };
    throw err;
  }
  x.s.counters.steps++;
  // a colleague's own step (a release as they leave, a hand-over): counted apart, so the operator's place in the
  // operation is `steps - colleague`
  if (actor) x.s.counters.colleague = (x.s.counters.colleague ?? 0) + 1;
  return { state: x.s, minutes: minutesFor(def, op), signals: [...new Set(x.signals)] };
}

/** The appearance text key in force for a structure (re-exported for the observation). */
export { appearanceRule };
