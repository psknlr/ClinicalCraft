/**
 * A copy of the core procedure fixture (packages/core/src/engine/procedure/__fixtures__/lap-chole-sit.ts)
 * for the surgery window's tests — kept here so the web tests do not reach into core's test files.
 *
 * A small laparoscopic-cholecystectomy-in-situs-inversus case for the procedure tests: the gallbladder
 * on the patient's left, three ports as in a published report (camera below the umbilicus, an
 * assistant/left-hand port below the xiphoid, the main port at the left midclavicular line), a mirrored
 * four-port plan and a "habitual" plan with the ports where they would go for usual anatomy. Simple
 * geometry (m, +x patient left, +y cranial, +z anterior) — test data, not anatomy.
 */
import { parseCase, type CaseDefinition, type ProcedureOp } from "@clinicalcraft/core";

const L = (en: string) => ({ en, "zh-CN": en });

export const LAP_CHOLE_SIT = {
  schema: "clinicalcraft/case@1",
  id: "mini-lap-chole-sit",
  version: "1.0.0",
  title: L("Mini laparoscopic cholecystectomy (situs inversus)"),
  summary: L("Procedure engine test case."),
  specialty: ["general-surgery"],
  difficulty: 3,
  setting: "operating-room",
  locales: ["en", "zh-CN"],
  provenance: { kind: "synthetic" },
  patient: {
    displayName: L("Test patient"),
    age: 84,
    sex: "male",
    chiefComplaint: L("Gallstones"),
    persona: { personality: L("Calm"), speechStyle: L("Brief"), affect: "calm", openingLine: L("Hello."), fallbackUnknown: L("Not recorded.") },
  },
  phases: [
    { id: "ward", label: L("Ward") },
    { id: "theatre", label: L("Theatre") },
  ],
  clock: { mode: "simulated", startTime: "08:00", actionCosts: { ask: 1, examine: 1, order: 1, read: 1, intervene: 1, answer: 0 } },
  objectives: [
    { id: "operate", title: L("Operate"), hint: L("Operate."), completeWhen: { procedure: { closed: true } } },
  ],
  debrief: { title: L("Debrief"), conclusion: L("Done.") },
  safetyGates: [
    { id: "bdi", label: L("Major bile duct injury"), when: { procedure: { injury: "bile-duct-injury" } }, verdict: "safety-critical", capPercent: 30 },
    { id: "unsafe-irreversible", label: L("Irreversible step without a documented critical view"), when: { any: [{ procedure: { unsafe: "irreversible-without-pause" } }, { procedure: { unsafe: "irreversible-without-view" } }] }, verdict: "safety-critical" },
    { id: "spill", label: L("Bile or stones spilled"), when: { procedure: { spillage: "bile" } }, verdict: "complication" },
  ],
  rubric: [
    { id: "r-cvs", text: L("Critical view documented and real"), domain: "safety", weight: 30, met: { procedure: { documented: "cvs", valid: true } } },
    { id: "r-out", text: L("Specimen out"), domain: "management", weight: 10, met: { procedure: { specimen: "extracted" } } },
  ],
  procedure: {
    id: "lap-chole",
    name: L("Laparoscopic cholecystectomy"),
    phases: ["theatre"],
    specimen: "gallbladder",
    stones: true,
    target: [0.045, 0.1, -0.1],
    anatomy: [
      { id: "liver", name: L("Liver"), kind: "organ", role: "organ", points: [[0.06, 0.12, -0.08]], radius: 0.12, provenance: "reference" },
      { id: "gallbladder", name: L("Gallbladder"), kind: "organ", role: "specimen", points: [[0.08, 0.06, -0.05], [0.07, 0.08, -0.07], [0.055, 0.095, -0.09]], radius: 0.02, provenance: "reference" },
      { id: "gallbladder-fundus", name: L("Fundus"), kind: "organ", role: "specimen", parent: "gallbladder", points: [[0.08, 0.06, -0.05]], radius: 0.015, provenance: "reference" },
      { id: "gallbladder-infundibulum", name: L("Infundibulum"), kind: "organ", role: "specimen", parent: "gallbladder", points: [[0.055, 0.095, -0.09]], radius: 0.012, provenance: "reference" },
      { id: "duodenum", name: L("Duodenum"), kind: "organ", role: "organ", points: [[0.04, 0.03, -0.1]], radius: 0.03, provenance: "reference" },
      { id: "cystic-plate", name: L("Cystic plate"), kind: "plate", role: "landmark", in: "cystic-plate", points: [[0.06, 0.1, -0.095]], radius: 0.015, provenance: "authored" },
      {
        id: "common-bile-duct",
        name: L("Common bile duct"),
        kind: "duct",
        role: "critical",
        joins: ["common-hepatic-duct", "cystic-duct"],
        in: "hepatocystic-triangle",
        revealAt: 0.2,
        points: [[0.035, 0.09, -0.11], [0.03, 0.03, -0.12]],
        radius: 0.003,
        appearsAs: {
          default: L("a wider duct running down in the hepatoduodenal ligament"),
          when: [{ exposure: "hepatocystic-triangle", below: 0.5, text: L("a duct that seems to run into the gallbladder neck"), appearsToEnter: "gallbladder" }],
        },
        provenance: "reference",
      },
      {
        id: "cystic-duct",
        name: L("Cystic duct"),
        kind: "duct",
        role: "target",
        joins: ["common-hepatic-duct", "common-bile-duct"],
        enters: "gallbladder-infundibulum",
        in: "hepatocystic-triangle",
        revealAt: 0.5,
        points: [[0.055, 0.095, -0.09], [0.035, 0.09, -0.11]],
        radius: 0.0015,
        appearsAs: { default: L("a thin duct running from the gallbladder neck") },
        provenance: "reference",
      },
      {
        id: "cystic-artery",
        name: L("Cystic artery"),
        kind: "artery",
        role: "target",
        joins: ["right-hepatic-artery"],
        enters: "gallbladder",
        in: "hepatocystic-triangle",
        revealAt: 0.6,
        points: [[0.03, 0.115, -0.115], [0.06, 0.1, -0.085]],
        radius: 0.001,
        appearsAs: { default: L("a thin pulsating vessel running up to the gallbladder") },
        provenance: "reference",
      },
      {
        id: "common-hepatic-duct",
        name: L("Common hepatic duct"),
        kind: "duct",
        role: "critical",
        in: "hepatocystic-triangle",
        revealAt: 0.9,
        points: [[0.03, 0.13, -0.11], [0.035, 0.09, -0.11]],
        radius: 0.0025,
        appearsAs: { default: L("a duct coming down from the liver hilum") },
        provenance: "reference",
      },
      {
        id: "right-hepatic-artery",
        name: L("Right hepatic artery"),
        kind: "artery",
        role: "critical",
        in: "hepatocystic-triangle",
        revealAt: 1,
        points: [[0.0, 0.11, -0.12], [0.05, 0.13, -0.12]],
        radius: 0.0015,
        appearsAs: { default: L("an artery running deep towards the liver") },
        provenance: "reference",
      },
    ],
    regions: [
      {
        id: "hepatocystic-triangle",
        name: L("Hepatocystic triangle"),
        units: 6,
        centre: [0.045, 0.1, -0.1],
        radius: 0.025,
        exposure: [{ structure: "gallbladder-infundibulum", direction: ["patient-left", "caudal"] }],
        hazards: ["common-bile-duct", "common-hepatic-duct", "right-hepatic-artery"],
      },
      {
        id: "cystic-plate",
        name: L("Lower third of the gallbladder bed"),
        units: 3,
        centre: [0.06, 0.1, -0.095],
        radius: 0.015,
        after: ["hepatocystic-triangle"],
        exposure: [{ structure: "gallbladder-infundibulum", direction: ["patient-left", "anterior"], full: 0.6 }],
      },
      {
        id: "gallbladder-bed",
        name: L("Gallbladder bed"),
        units: 5,
        centre: [0.075, 0.08, -0.07],
        radius: 0.03,
        after: ["cystic-plate"],
        exposure: [{ structure: "gallbladder-infundibulum", direction: ["anterior", "cephalad"], full: 0.6 }],
        bed: true,
      },
    ],
    portSites: [
      { id: "A", name: L("Below the umbilicus"), at: [0, -0.01, 0] },
      { id: "B", name: L("Below the xiphoid, slightly left"), at: [0.02, 0.17, -0.005], normal: [0, 0.2, 1] },
      { id: "C", name: L("Left midclavicular line, subcostal"), at: [0.09, 0.12, -0.02], normal: [0.3, 0.1, 1] },
      { id: "D", name: L("Left anterior axillary line"), at: [0.14, 0.07, -0.05], normal: [0.7, 0, 0.7] },
      { id: "H", name: L("Right anterior axillary line"), at: [-0.14, 0.07, -0.05], normal: [-0.7, 0, 0.7] },
      { id: "G", name: L("Right midclavicular line, subcostal"), at: [-0.09, 0.12, -0.02], normal: [-0.3, 0.1, 1] },
    ],
    portPlans: [
      {
        id: "three-port-left",
        name: L("Three ports, surgeon on the patient's left"),
        surgeonSide: "left",
        provenance: "published-case",
        ports: [
          { site: "A", role: "camera", sizeMm: 10 },
          { site: "B", role: "working", sizeMm: 5, hand: "left" },
          { site: "C", role: "working", sizeMm: 5, hand: "right" },
        ],
      },
      {
        id: "mirror-four-port",
        name: L("Mirrored four ports, surgeon on the patient's right"),
        surgeonSide: "right",
        provenance: "authored",
        ports: [
          { site: "A", role: "camera", sizeMm: 10 },
          { site: "B", role: "working", sizeMm: 5, hand: "left" },
          { site: "C", role: "working", sizeMm: 5, hand: "right" },
          { site: "D", role: "assist", sizeMm: 5 },
        ],
      },
      {
        id: "habitual",
        name: L("Ports placed as for usual anatomy"),
        surgeonSide: "left",
        provenance: "authored",
        ports: [
          { site: "A", role: "camera", sizeMm: 10 },
          { site: "G", role: "working", sizeMm: 5, hand: "left" },
          { site: "H", role: "working", sizeMm: 5, hand: "right" },
        ],
      },
    ],
    instruments: [
      { id: "laparoscope" },
      { id: "grasper" },
      { id: "maryland" },
      { id: "hook" },
      { id: "scissors" },
      { id: "clip-applier" },
      { id: "suction" },
      { id: "retrieval-bag", diameterMm: 5 },
      { id: "cholangiocatheter" },
    ],
    views: [
      {
        id: "cvs",
        name: L("Critical view of safety"),
        criteria: [
          { id: "triangle", name: L("Hepatocystic triangle cleared"), test: { cleared: "hepatocystic-triangle", atLeast: 1 } },
          { id: "plate", name: L("Lower third of the gallbladder off the cystic plate"), test: { cleared: "cystic-plate", atLeast: 1 } },
          { id: "two", name: L("Two and only two structures entering the gallbladder"), test: { onlyEntering: "gallbladder" } },
        ],
      },
    ],
  },
} as const;

/** The parsed fixture case. */
export function lapCholeCase(): CaseDefinition {
  const parsed = parseCase(structuredClone(LAP_CHOLE_SIT));
  if (!parsed.ok) throw new Error(`fixture invalid: ${JSON.stringify(parsed.issues.slice(0, 3))}`);
  return parsed.value;
}

const DISSECT = (region: string, n: number, energy = false): ProcedureOp[] => Array.from({ length: n }, () => ({ op: "dissect", port: "C", region, energy }) as ProcedureOp);

/**
 * Core's safe operation in the base anatomy (core `lap-chole-team.ts` `REFERENCE_OPS`; `T2` the cystic duct, `T3` the
 * cystic artery, as the field gives the handles out), the access first: plan, pneumoperitoneum, the scope in A, a
 * grasper in B, the Maryland in C.
 */
export const REFERENCE_OPS: readonly ProcedureOp[] = [
  { op: "plan-ports", plan: "three-port-left" },
  { op: "insufflate", pressure: 12 },
  { op: "insert", port: "A", instrument: "laparoscope" },
  { op: "insert", port: "B", instrument: "grasper" },
  { op: "insert", port: "C", instrument: "maryland" },
  { op: "retract", port: "B", structure: "gallbladder-infundibulum", direction: ["patient-left", "caudal"], force: "firm" },
  ...DISSECT("hepatocystic-triangle", 6),
  ...DISSECT("cystic-plate", 3),
  { op: "isolate", port: "C", handle: "T2" },
  { op: "isolate", port: "C", handle: "T3" },
  { op: "identify", handle: "T2", as: "cystic-duct" },
  { op: "identify", handle: "T3", as: "cystic-artery" },
  { op: "safety-pause", view: "cvs", claims: { triangle: true, plate: true, two: true } },
  { op: "withdraw", port: "C" },
  { op: "insert", port: "C", instrument: "clip-applier" },
  { op: "clip", port: "C", handle: "T2", count: 3 },
  { op: "clip", port: "C", handle: "T3", count: 2 },
  { op: "withdraw", port: "C" },
  { op: "insert", port: "C", instrument: "scissors" },
  { op: "divide", port: "C", handle: "T2" },
  { op: "divide", port: "C", handle: "T3" },
  { op: "withdraw", port: "C" },
  { op: "insert", port: "C", instrument: "hook" },
  { op: "retract", port: "B", structure: "gallbladder-infundibulum", direction: ["anterior", "cephalad"], force: "firm" },
  ...DISSECT("gallbladder-bed", 4, true),
  { op: "inspect" },
  { op: "withdraw", port: "C" },
  { op: "insert", port: "C", instrument: "retrieval-bag" },
  { op: "bag", port: "C" },
  { op: "extract", port: "A" },
  { op: "close" },
];

/**
 * The fixture with a theatre team (as core's `lap-chole-team.ts`, docs/TEAM.md §1): the circulating nurse `nurse-1`, the
 * scrub nurse `nurse-2`, the first assistant `doc-1` (who holds the camera while no second assistant is present), the
 * anaesthetist `anaes-1`, and the surgeon, whose stand-in `doc-0` operates while the learner holds a place; the line-up
 * `three-surgeons` adds the second assistant `doc-2`; team scenarios `scrub-break` (the scrub nurse away, `nurse-9`
 * relieving) and `second-away`. The reference path goes into the theatre, where the team works — the place a learner
 * takes joins there — and is core's safe operation (`REFERENCE_OPS`), the operator's alone: what it asks of each place
 * is what makes the place offered (docs/TEAM.md §1: the first assistant the camera, the second assistant with three
 * surgeons the camera, the scrub nurse the passes; with three surgeons on three ports nothing is asked of the first
 * assistant). `extra` replaces top-level fields.
 */
export function lapCholeTeamCase(extra: Record<string, unknown> = {}): CaseDefinition {
  const L2 = (en: string) => ({ en, "zh-CN": en });
  const team = {
    room: "theatre-1",
    phases: ["theatre"],
    members: [
      { staff: "nurse-1", duties: ["circulate"] },
      { staff: "nurse-2", duties: ["count", "instruments"] },
      { staff: "doc-1", duties: ["assist"] },
      { staff: "anaes-1", duties: ["anaesthesia"] },
      { staff: "surgeon", duties: ["surgeon"], standIn: "doc-0" },
    ],
    lineups: [{ id: "three-surgeons", name: L2("Three surgeons"), provenance: "authored", members: [{ staff: "doc-2", duties: ["assist"], position: "second-assistant" }] }],
    scenarios: [
      { id: "scrub-break", name: L2("Scrub nurse on a break"), summary: L2("The scrub nurse is on a break; a colleague relieves her."), provenance: "authored", absent: ["nurse-2"], relief: [{ staff: "nurse-9", duties: ["instruments"] }] },
      { id: "second-away", name: L2("Second assistant away"), summary: L2("The second assistant has been called away."), provenance: "authored", absent: ["doc-2"] },
    ],
  };
  const solution = [{ type: "start" }, { type: "set-phase", phase: "theatre" }, ...REFERENCE_OPS.map((op) => ({ type: "operate", op })), { type: "finish" }];
  const parsed = parseCase({ ...structuredClone(LAP_CHOLE_SIT), team, solution, ...extra });
  if (!parsed.ok) throw new Error(`fixture invalid: ${JSON.stringify(parsed.issues.slice(0, 3))}`);
  return parsed.value;
}

/** Core's safe operation on four ports (the world fixture's `FOUR_PORTS`): the stand-in's own grasper in the assist port D pulls the fundus cephalad first. */
export const FOUR_PORT_OPS: readonly ProcedureOp[] = [
  { op: "plan-ports", plan: "mirror-four-port" },
  { op: "insufflate", pressure: 12 },
  { op: "insert", port: "A", instrument: "laparoscope" },
  { op: "insert", port: "D", instrument: "grasper" },
  { op: "retract", port: "D", structure: "gallbladder-fundus", direction: ["cephalad"], force: "firm" },
  ...REFERENCE_OPS.slice(3),
];

/**
 * The team fixture whose reference plans four ports (`FOUR_PORT_OPS`): with three surgeons the second assistant holds the
 * camera and the first assistant the traction on the assist port D — both places have a part in the operation, and
 * both are offered (on three ports the first assistant's is not: docs/TEAM.md §1). `extra` replaces top-level fields.
 */
export function fourPortTeamCase(extra: Record<string, unknown> = {}): CaseDefinition {
  const solution = [{ type: "start" }, { type: "set-phase", phase: "theatre" }, ...FOUR_PORT_OPS.map((op) => ({ type: "operate", op })), { type: "finish" }];
  return lapCholeTeamCase({ solution, ...extra });
}
