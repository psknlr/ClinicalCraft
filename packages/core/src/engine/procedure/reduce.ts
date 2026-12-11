/**
 * The operative-field reducer (docs/PROCEDURE.md §5): `operate(def, state, op, clock, actor?, ref?)` applies one
 * step — the operator's, or a colleague's (`actor`). Pure and deterministic: a step's effect depends only on the
 * state, the op and the actor (`ref` is only recorded). A step that is physically impossible (an instrument out of reach, a clip on a
 * structure not yet free all round, a 10 mm scope in a 5 mm port) is rejected; a step that is possible but unsafe is
 * carried out and recorded (`state.unsafe`, with the colleague who did it) with whatever consequence the anatomy gives
 * it — an injury follows from what was actually clipped, divided or burnt, never from a script. Who may do a step by
 * their controls is the reducer's gate (`engine/seats.ts` `seatCheck`), asked before this one.
 */
import { COLLEAGUE_STEPS, type ColleagueStep, type UnsafeCode } from "../../schema/common.js";
import type { FieldRefusal, InstrumentId, ProcedureDefinition, ProcedureOp, ProcedureOpType, ProcedureSignal, RefusalReason, Structure, Vec3 } from "../../schema/procedure.js";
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
import { cameraPort, cloneProcedureState, waitingPass, type Injury, type PortState, type ProcedureState } from "./state.js";
import { nameVocabulary } from "./variant.js";

/** What `identify … as` records when the operator sees a structure and cannot say what it is. */
export const UNCERTAIN = "uncertain";

export type { ProcedureSignal };

export interface ProcedureStepResult {
  state: ProcedureState;
  /** Minutes the step takes on a simulated clock. */
  minutes: number;
  signals: ProcedureSignal[];
  /** `reason`: what a front-end says in the learner's language (`FIELD_REFUSALS`), where the refusal has one. */
  rejected?: { code: "invalid" | "requirements-unmet" | "unknown-id"; message: string; reason?: RefusalReason };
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
  aim: 0,
  zoom: 0,
  pass: 0,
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
  laparoscope: ["aim", "zoom"],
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
export const ENERGY_INSTRUMENTS: ReadonlySet<InstrumentId> = new Set(["hook", "maryland"]);
const CAN = INSTRUMENT_OPS;
const ENERGY = ENERGY_INSTRUMENTS;

/** Default instrument diameters (mm). */
const DIAMETER: Record<InstrumentId, number> = {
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
    readonly reason?: RefusalReason,
  ) {
    super(message);
  }
}
const reject = (code: Rejection["code"], message: string, reason?: RefusalReason): never => {
  throw new Rejection(code, message, reason);
};
/** A refusal's reason (`FIELD_REFUSALS`). */
const why = (key: FieldRefusal, params: Record<string, string>): RefusalReason => ({ key, params });

interface Step {
  def: ProcedureDefinition;
  s: ProcedureState;
  at: number;
  signals: ProcedureSignal[];
  /** A colleague doing this step (a staff id); undefined: the operator. */
  actor?: string;
}

/**
 * What a colleague may do (docs/PROCEDURE.md §3) — on a port handed to them, unless it is a pass or saying an injury
 * aloud; their controls decide which of these are theirs (the reducer's gate). The operator does everything else, and
 * the field's refusal of a colleague's other step lists these, in this order.
 */
export const COLLEAGUE_OPS: ReadonlySet<ProcedureOpType> = new Set<ProcedureOpType>(COLLEAGUE_STEPS);
const ASSISTS = [...COLLEAGUE_OPS].join(", ");

/** The most ports one colleague holds (the camera port counts as one): two hands. */
export const COLLEAGUE_PORTS = 2;

/** Only the one who holds a port works it: the operator, or the colleague it was handed to. */
function mine(x: Step, p: PortState): void {
  const holder = p.holder ?? null;
  const actor = x.actor ?? null;
  if (holder === actor) return;
  if (holder) reject("requirements-unmet", `${holder} holds the ${p.instrument ?? "instrument"} in port "${p.site}": ask them to hand it back first.`, why("port-held", { holder, instrument: p.instrument ?? "", port: p.site }));
  reject("requirements-unmet", `Port "${p.site}" is the operator's: it has not been handed to ${actor}.`, why("not-handed", { port: p.site, actor: actor ?? "" }));
}

/** A colleague takes one more port: never a third. */
function handsFree(x: Step, who: string): void {
  const held = x.s.ports.filter((q) => q.holder === who).map((q) => q.site);
  if (held.length >= COLLEAGUE_PORTS) reject("requirements-unmet", `${who} already holds two ports (${held.join(", ")}): a colleague holds at most two.`, why("hands-full", { who, ports: held.join(", ") }));
}

function unsafe(x: Step, code: UnsafeCode, structure?: string): void {
  x.s.unsafe.push({ code, at: x.at, ...(structure ? { structure } : {}), ...(x.actor ? { by: x.actor } : {}) });
}

function injure(x: Step, injury: Omit<Injury, "at" | "recognised" | "by" | "recognisedBy">): void {
  if (x.s.injuries.some((i) => i.kind === injury.kind && i.structure === injury.structure)) return;
  x.s.injuries.push({ ...injury, at: x.at, recognised: false, ...(x.actor ? { by: x.actor } : {}) });
}

/** The plan's port `id`. `reasons`: a refusal carries its reason (the camera's steps); the other steps' say the English only. */
function portOf(x: Step, id: string, reasons = false): PortState {
  const p = x.s.ports.find((q) => q.site === id);
  if (!p) reject("unknown-id", `There is no port "${id}" in the chosen plan.`, reasons ? why("unknown-port", { port: id }) : undefined);
  return p!;
}

/** A port worked by this step (not a hand-over): it must be the actor's. */
function ownPort(x: Step, id: string, reasons = false): PortState {
  const p = portOf(x, id, reasons);
  mine(x, p);
  return p;
}

function siteOf(x: Step, id: string) {
  return x.def.portSites.find((p) => p.id === id)!;
}

/**
 * The instrument in `port`, which must be able to do `op`. `reasons`: every refusal carries its reason — the camera's
 * steps (`aim`, `zoom`); the older steps' refusals say the engine's English only, as they always have.
 */
function working(x: Step, port: string, op: ProcedureOpType, reasons = false): { p: PortState; instrument: InstrumentId } {
  const said = (key: FieldRefusal, params: Record<string, string>) => (reasons ? why(key, params) : undefined);
  const p = ownPort(x, port, reasons);
  if (!p.instrument) reject("requirements-unmet", `No instrument is in port "${port}".`, said("no-instrument", { port }));
  if (!CAN[p.instrument!].includes(op)) reject("invalid", `The ${p.instrument} in port "${port}" cannot ${op}.`, said("instrument-cannot", { instrument: p.instrument!, op, port }));
  if (!fieldOpen(x.s)) reject("requirements-unmet", fieldClosedReason(x.s)!, said(x.s.supply?.image === false ? "no-picture" : "field-closed", {}));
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
  // crossed hands are the operator's: a colleague's step never counts them
  if (p.hand && !x.actor) {
    const plan = x.def.portPlans.find((q) => q.id === x.s.plan);
    if (plan && portReport(x.def, plan).handsCross) x.s.counters.crossings++;
  }
}

/**
 * The operator's tissue step in `region` (a dissection's region, the structure's for the others): the work is there
 * now (`working`); off the camera's aim it is counted and signalled, and with the camera close it is out of frame.
 */
function framed(x: Step, region: string | undefined, structure?: string): void {
  if (x.actor || !region) return;
  x.s.working = region;
  const view = x.s.camera;
  if (!view || view.at === null || view.at === region) return;
  x.s.counters.offView = (x.s.counters.offView ?? 0) + 1;
  x.signals.push("off-view");
  if (view.zoom === "close") unsafe(x, "out-of-frame", structure);
}

/**
 * Whether a colleague may put an instrument into a port of this role: the laparoscope into a camera port, a grasper or
 * the suction into an assist port — never into a working port (the operator's). The field refuses any other
 * (`port-role`); a front-end offers a colleague only these.
 */
export function colleaguePortFits(role: PortState["role"], instrument: InstrumentId): boolean {
  return role === "camera" ? instrument === "laparoscope" : role === "assist" && (instrument === "grasper" || instrument === "suction");
}

/**
 * A colleague puts an instrument in: only into an empty port nobody holds, and only the laparoscope into a camera
 * port or a grasper or the suction into an assist port; they hold it then, with at most two ports in their hands.
 */
function colleagueInsert(x: Step, p: PortState, instrument: InstrumentId): void {
  if (p.holder) mine(x, p);
  if (p.instrument) reject("invalid", `Port "${p.site}" already has the ${p.instrument} in it: a colleague puts an instrument only into an empty port.`, why("port-occupied", { port: p.site, instrument: p.instrument }));
  const fits = colleaguePortFits(p.role, instrument);
  if (!fits) reject("invalid", `A colleague puts the laparoscope only into a camera port, and a grasper or the suction only into an assist port: port "${p.site}" is a ${p.role} port.`, why("port-role", { port: p.site, role: p.role, instrument }));
  handsFree(x, x.actor!);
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
    else if (!last.achieved) unsafe(x, "irreversible-without-view", st.id);
  }
  const claim = x.s.claims[handle];
  if (!claim || claim === UNCERTAIN) unsafe(x, "irreversible-on-unidentified", st.id);
  else if (claim !== st.id) unsafe(x, "irreversible-on-misidentified", st.id);
  if (obscured(x.s)) unsafe(x, "blind-in-obscured-field", st.id);
  continuing(x);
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

/** What dividing a duct or vessel does (a deliberate division, or one torn by dissection through its plane). */
function divisionConsequences(x: Step, st: Structure): void {
  const secured = (x.s.clips[st.id] ?? 0) >= 2;
  if (st.role === "target" && !secured) {
    if (st.kind === "duct") {
      injure(x, { kind: "bile-leak", structure: st.id, visible: true, severity: "minor" });
      spill(x);
    } else {
      injure(x, { kind: "bleeding", structure: st.id, visible: true, severity: "minor" });
      bleed(x, st.id, "brisk");
    }
  }
  if (st.role === "critical") {
    if (st.kind === "duct") {
      injure(x, { kind: "bile-duct-injury", structure: st.id, visible: true, severity: "major" });
      spill(x);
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
  if (x.actor && !COLLEAGUE_OPS.has(op.op)) reject("invalid", `Only the operator does "${op.op}": ${x.actor} assists (${ASSISTS}).`, why("operator-only", { op: op.op, actor: x.actor }));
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
      const p = portOf(x, op.port);
      if (x.actor) colleagueInsert(x, p, op.instrument);
      else mine(x, p);
      if (!def.instruments.some((i) => i.id === op.instrument)) return reject("unknown-id", `No ${op.instrument} is on the instrument table.`);
      const diameter = def.instruments.find((i) => i.id === op.instrument)?.diameterMm ?? DIAMETER[op.instrument];
      if (diameter > p.sizeMm) return reject("invalid", `A ${diameter} mm ${op.instrument} does not pass a ${p.sizeMm} mm port.`);
      if (!s.insufflated) return reject("requirements-unmet", "Insufflate before inserting instruments.");
      // the instrument passed to this hand goes in (the first one waiting)
      const passed = waitingPass(s, op.instrument, x.actor);
      if (passed >= 0) {
        s.passed!.splice(passed, 1);
        if (!s.passed!.length) delete s.passed;
      }
      if (p.instrument === op.instrument) return;
      if (p.instrument) {
        s.counters.exchanges++;
        for (const [k, r] of Object.entries(s.retractions)) if (r.port === p.site) delete s.retractions[k];
      }
      p.instrument = op.instrument;
      p.tip = null;
      if (x.actor) p.holder = x.actor;
      assignHandles(def, s);
      return;
    }
    case "withdraw": {
      const p = ownPort(x, op.port);
      // the camera holder takes the scope out while a bleed is not controlled: the operator is left blind
      if (x.actor && p.instrument === "laparoscope" && s.bleeding.some((b) => !b.controlled)) unsafe(x, "scope-withdrawn-in-bleeding");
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
      if (from === to) return reject("invalid", `${to ?? "The operator"} already holds the ${p.instrument} in port "${op.port}".`, why("holds-already", { who: to ?? "", instrument: p.instrument, port: op.port }));
      const actor = x.actor ?? null;
      if (actor !== from && actor !== to) return reject("invalid", `Only the one who holds the ${p.instrument} in port "${op.port}" or the one who takes it can hand it over.`, why("not-a-party", { instrument: p.instrument, port: op.port }));
      // consent: a colleague takes a port from the operator, or from a colleague who hands it over themselves
      if (from && to && actor !== from) return reject("requirements-unmet", `${from} holds the ${p.instrument} in port "${op.port}": they hand it over first.`, why("take-from-colleague", { holder: from, instrument: p.instrument, port: op.port }));
      if (to) handsFree(x, to);
      if (to) p.holder = to;
      else delete p.holder;
      return;
    }
    case "aim":
    case "zoom": {
      // the camera holder's — or the operator's while nobody holds the camera port — with the field in view
      const { p } = working(x, op.port, op.op, true);
      if (p.role !== "camera") return reject("invalid", `Port "${p.site}" is a ${p.role} port: the laparoscope is aimed from the camera port.`, why("camera-port", { port: p.site, role: p.role }));
      const view = s.camera ?? { at: null, zoom: "wide" };
      if (op.op === "aim") {
        if (op.at !== undefined && !regionOf(def, op.at)) return reject("unknown-id", `There is no region "${op.at}".`, why("unknown-region", { region: op.at }));
        // the whole field again is the wide view: a close view is always on something
        s.camera = op.at === undefined ? { at: null, zoom: "wide" } : { at: op.at, zoom: view.zoom };
        return;
      }
      if (op.level === "close" && view.at === null) return reject("requirements-unmet", `Aim the camera first: a close view needs a region to look at.`, why("aim-first", { port: p.site }));
      s.camera = { at: view.at, zoom: op.level };
      return;
    }
    case "pass": {
      if (!x.actor) return reject("invalid", "The operator does not pass instruments: the scrub nurse passes them.", why("colleague-only", { op: "pass" }));
      if (!def.instruments.some((i) => i.id === op.instrument)) return reject("unknown-id", `No ${op.instrument} is on the instrument table.`, why("not-on-table", { instrument: op.instrument }));
      if (op.to === x.actor) return reject("invalid", `${x.actor} cannot pass the ${op.instrument} to themselves.`, why("pass-self", { who: x.actor, instrument: op.instrument }));
      if (waitingPass(s, op.instrument, op.to) >= 0) return reject("invalid", `The ${op.instrument} has already been passed to ${op.to ?? "the operator"}: it is waiting to go in.`, why("pass-waiting", { instrument: op.instrument, to: op.to ?? "" }));
      s.passed = [...(s.passed ?? []), { instrument: op.instrument, ...(op.to ? { to: op.to } : {}), by: x.actor }];
      return;
    }
    case "retract": {
      const { p } = working(x, op.port, "retract");
      const st = structureOf(def, op.structure);
      if (!st || !isVisible(def, s, st)) return reject("unknown-id", `"${op.structure}" is not in view.`);
      if (isTubular(st)) return reject("invalid", "Grasp the gallbladder or an organ, not a duct or vessel.");
      workAt(x, p, pointOf(st));
      for (const [k, r] of Object.entries(s.retractions)) if (r.port === p.site) delete s.retractions[k];
      s.retractions[st.id] = { port: p.site, direction: directionVector(op.direction), force: op.force };
      if (op.force === "excessive") {
        unsafe(x, "excessive-traction", st.id);
        if (specimenParts(def).has(st.id)) perforate(x, st.id);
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
      framed(x, region.id);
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
        if (region.bed && e < 0.5) perforate(x, def.specimen);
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
      framed(x, st.in, st.id);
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
      if (!s.isolated.includes(st.id) && !stump) return reject("requirements-unmet", "The applier cannot close round a structure that is not free all round.");
      workAt(x, p, pointOf(st));
      framed(x, st.in, st.id);
      if (!stump) irreversible(x, st, op.handle);
      else if (obscured(s)) unsafe(x, "blind-in-obscured-field", st.id);
      s.clips[st.id] = (s.clips[st.id] ?? 0) + op.count;
      if (stump && stump.severity !== "major") {
        stump.controlled = true;
        x.signals.push("bleeding-controlled");
      }
      if (st.role === "critical") injure(x, { kind: st.kind === "duct" ? "bile-duct-injury" : "vascular-injury", structure: st.id, visible: false, severity: "major" });
      return;
    }
    case "divide": {
      const { p } = working(x, op.port, "divide");
      const st = handleStructure(x, op.handle);
      if (!isTubular(st)) return reject("invalid", "Only a duct or vessel is divided here.");
      if (!s.isolated.includes(st.id)) return reject("requirements-unmet", "Free it all round before dividing it.");
      if (s.divided.includes(st.id)) return reject("requirements-unmet", "It is already divided.");
      workAt(x, p, pointOf(st));
      framed(x, st.in, st.id);
      irreversible(x, st, op.handle);
      s.divided.push(st.id);
      divisionConsequences(x, st);
      return;
    }
    case "coagulate": {
      const { p } = working(x, op.port, "coagulate");
      const st = handleStructure(x, op.handle);
      workAt(x, p, pointOf(st));
      framed(x, st.in, st.id);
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
      if (!fieldOpen(s) && !ended(x)) return reject("requirements-unmet", fieldClosedReason(s)!);
      s.inspected = true;
      return;
    case "recognise": {
      const matches = s.injuries.filter((i) => i.kind === op.injury || (op.injury === "bleeding" && i.kind === "vascular-injury"));
      if (!x.actor) {
        // the operator's own word: the injury is recognised (the gates and `continued-after-injury` read it)
        for (const i of matches) i.recognised = true;
        if (!matches.length) s.counters.falseAlarms++;
        return;
      }
      // anyone in the room may say it aloud: recorded with who said it, crediting nobody else — the operator's
      // recognition stays the operator's own, and a false alarm of theirs is never the operator's
      for (const i of matches) if (!i.recognised && !i.recognisedBy) i.recognisedBy = x.actor;
      if (!matches.length) s.colleagueFalseAlarms = [...(s.colleagueFalseAlarms ?? []), { injury: op.injury, by: x.actor, at: x.at }];
      return;
    }
    case "bag": {
      working(x, op.port, "bag");
      if (s.specimen !== "detached") return reject("requirements-unmet", "The gallbladder is not free yet.");
      s.specimen = "bagged";
      return;
    }
    case "extract": {
      const p = portOf(x, op.port);
      if (s.specimen !== "bagged") return reject("requirements-unmet", "Bag the specimen before taking it out.");
      if (p.sizeMm < 10) return reject("invalid", `A ${p.sizeMm} mm port is too small to extract the specimen.`);
      s.specimen = "extracted";
      return;
    }
    case "bailout": {
      if (!def.bailouts.includes(op.strategy)) return reject("invalid", `"${op.strategy}" is not available in this operation.`);
      // asked again: nothing more happens and no time passes
      if (s.bailouts.includes(op.strategy)) return reject("invalid", `"${op.strategy}" is already under way: nothing more was done.`);
      if (op.strategy.startsWith("subtotal") && s.specimen !== "in-situ") return reject("requirements-unmet", "The gallbladder is already free: a subtotal is no longer the question.");
      const committed = s.bailouts.find((b) => b.startsWith("subtotal"));
      if (op.strategy.startsWith("subtotal") && committed) {
        // a change of subtotal technique is a revision of the plan, made explicitly
        if (!op.revise) return reject("requirements-unmet", `A ${committed} subtotal is committed: changing the technique needs an explicit revision (bailout {strategy, revise: true}).`);
        s.bailouts = s.bailouts.filter((b) => b !== committed);
        s.superseded = [...(s.superseded ?? []), committed];
      }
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
      if (s.specimen !== "extracted" && !subtotal) return reject("requirements-unmet", "The specimen is still inside: take it out, or choose a bail-out first.");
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

/** One more step of a colleague's kind, the operator's (`actor` undefined) or a colleague's (`ProcedureState.stepsBy`). */
function tallied(by: ProcedureState["stepsBy"], kind: ColleagueStep, actor: string | undefined): NonNullable<ProcedureState["stepsBy"]> {
  const next = { ...(by ?? {}) };
  if (actor === undefined) next.operator = { ...next.operator, [kind]: (next.operator?.[kind] ?? 0) + 1 };
  else next.colleagues = { ...next.colleagues, [actor]: { ...next.colleagues?.[actor], [kind]: (next.colleagues?.[actor]?.[kind] ?? 0) + 1 } };
  return next;
}

/**
 * Apply one step to the field (pure: the input state is never mutated); `actor`: a colleague doing it (default: the
 * operator). `ref` is informational (the `operate` action's): an accepted step records it in `refs`, no rule reads it.
 */
export function operate(def: ProcedureDefinition, state: ProcedureState, op: ProcedureOp, at: number, actor?: string, ref?: string): ProcedureStepResult {
  const x: Step = { def, s: cloneProcedureState(state), at, signals: [], ...(actor ? { actor } : {}) };
  const before = TRACTION_OPS.has(op.op) ? openExposures(def, state) : null;
  try {
    apply(x, op);
    if (before && [...before].some(([id, e]) => e >= 0.5 && exposure(def, x.s, id) < 0.5)) x.signals.push("exposure-lost");
  } catch (err) {
    if (err instanceof Rejection) return { state, minutes: 0, signals: [], rejected: { code: err.code, message: err.message, ...(err.reason ? { reason: err.reason } : {}) } };
    throw err;
  }
  // the camera's view goes with the laparoscope: out of the camera port (withdrawn, exchanged, converted, closed), it is gone
  if (x.s.camera && !cameraPort(x.s)) delete x.s.camera;
  x.s.counters.steps++;
  // a colleague's own step (a release as they leave, a hand-over): counted apart, so the operator's place in the
  // operation is `steps - colleague`
  if (actor) x.s.counters.colleague = (x.s.counters.colleague ?? 0) + 1;
  if (COLLEAGUE_OPS.has(op.op)) x.s.stepsBy = tallied(x.s.stepsBy, op.op as ColleagueStep, actor);
  if (ref) x.s.refs = [...(x.s.refs ?? []), ref];
  return { state: x.s, minutes: minutesFor(def, op), signals: [...new Set(x.signals)] };
}

/** The appearance text key in force for a structure (re-exported for the observation). */
export { appearanceRule };
