/**
 * The shared case index (C1, docs/EMBODIED.md §11): one entry builder for the
 * web bundle, `clinicalcraft serve` and `clinicalcraft cases index`, read from
 * the raw case JSON without validating it. Its `capabilityNeeds` must decide
 * facility choice exactly as core's `caseCapabilityGaps` does on the full case,
 * and its `seats` and `lineups` offer exactly the places core's `seatsOf` does.
 */
import { readFileSync } from "node:fs";
import { caseCapabilityGaps, DEFAULT_CONTROLS, facilityCapabilities, parseCase, seatsOf, StaffPositionSchema, TEAM_PLACES, type CaseDefinition, type Condition, type EquipmentCatalog, type FacilityDefinition } from "@clinicalcraft/core";
import { describe, expect, it } from "vitest";
import { LAP_CHOLE_SOLUTION, LAP_CHOLE_TEAM, REFERENCE_OPS } from "../../core/src/engine/procedure/__fixtures__/lap-chole-team.js";
import { LAP_CHOLE_SIT } from "../../core/src/engine/procedure/__fixtures__/lap-chole-sit.js";
import { PLACES_TEAM } from "../../core/src/engine/__fixtures__/team-places.js";
import { canCompleteWith, caseIndexEntry, CASE_INDEX_ENTRY_KEYS, compareLibraryOrder, INDEX_CONTROLS, INDEX_PLACES, libraryOrder, normalizeIndexEntry, type CaseIndexEntry } from "./library.js";
import { loadContent } from "./node/content.js";

const content = await loadContent();
const raws = new Map([...content.cases].map(([id, e]) => [id, JSON.parse(readFileSync(e.file, "utf8")) as Record<string, unknown>]));
const defs = [...content.cases.values()].map((e) => e.def);
const allCatalogs = [...content.catalogs.values()].map((e) => e.def);
const catalogsFor = (f: FacilityDefinition): EquipmentCatalog[] => {
  const listed = f.catalogs.map((id) => content.catalogs.get(id)?.def).filter((c): c is EquipmentCatalog => !!c);
  return listed.length ? listed : allCatalogs;
};
const facilities = [...content.facilities.values()].map((e) => e.def);
const HASH = "0123456789abcdef";

describe("caseIndexEntry", () => {
  it("carries exactly the library-card, filter and facility-choice fields", () => {
    expect(defs.length).toBeGreaterThan(0);
    for (const [id, raw] of raws) {
      const entry = caseIndexEntry(raw, HASH)!;
      expect(Object.keys(entry).sort(), id).toEqual([...CASE_INDEX_ENTRY_KEYS].sort());
      const def = content.cases.get(id)!.def;
      expect(entry).toMatchObject({
        id,
        version: def.version,
        title: def.title,
        summary: def.summary,
        specialty: def.specialty,
        difficulty: def.difficulty,
        setting: def.setting,
        facility: def.facility ?? null,
        locales: def.locales,
        estimatedMinutes: def.estimatedMinutes ?? null,
        provenance: def.provenance.kind,
        tags: def.tags,
        physiology: def.physiology != null,
        objectives: def.objectives.length,
        disclaimer: def.disclaimer ?? null,
        contentHash: HASH,
      });
      // Index entries never carry case answers (only the card fields above have text).
      const debrief = JSON.stringify(def.debrief.conclusion);
      expect(JSON.stringify(entry), id).not.toContain(debrief.slice(1, 40));
    }
  });

  it("keeps only the V4 label's prefix: the rest names the diagnosis", () => {
    const smzl = raws.get("smzl-lung-adeno");
    if (!smzl) return;
    const entry = caseIndexEntry(smzl, HASH)!;
    expect(entry.labelPrefix).toEqual({ "zh-CN": "CASE 01", en: "CASE 01" });
    const { id: _id, ...rest } = entry; // the id itself names the diagnosis (as everywhere): front-ends that hide ids use handles
    expect(JSON.stringify(rest)).not.toMatch(/SMZL|腺癌|adenocarcinoma/i);
    expect(caseIndexEntry({ id: "x", extensions: { v4: { caseLabel: "CASE 07 · Secret diagnosis" } } }, HASH)!.labelPrefix).toBe("CASE 07");
    expect(caseIndexEntry({ id: "x" }, HASH)!.labelPrefix).toBeNull();
  });

  it("reads malformed raw JSON defensively (defaults like the web library), and needs an id", () => {
    expect(caseIndexEntry(null, HASH)).toBeNull();
    expect(caseIndexEntry({ title: "no id" }, HASH)).toBeNull();
    expect(caseIndexEntry({ id: "../evil" }, HASH)).toBeNull();
    const entry = caseIndexEntry({ id: "bare", difficulty: "hard", specialty: ["a", 3], title: { en: "T", "zh-CN": 5 }, objectives: "x", physiology: null }, HASH)!;
    expect(entry).toMatchObject({ id: "bare", title: { en: "T" }, summary: "", specialty: ["a"], difficulty: 1, setting: "outpatient", facility: null, locales: [], estimatedMinutes: null, provenance: "synthetic", tags: [], physiology: false, objectives: 0, labelPrefix: null, disclaimer: null, version: "", capabilityNeeds: [] });
  });

  it("carries the review status and date and the number of learning outcomes, never their text (docs/GLOSSARY.md §4)", () => {
    for (const [id, raw] of raws) {
      const entry = caseIndexEntry(raw, HASH)!;
      const def = content.cases.get(id)!.def;
      expect(entry.learningOutcomeCount, id).toBe(def.learningOutcomes.length);
      const review = def.provenance.review;
      expect(entry.review, id).toEqual(review ? { status: review.status, reviewedAt: review.reviewedAt ?? null } : null);
      // Outcomes usually name the diagnosis: none of their text reaches the index.
      for (const outcome of def.learningOutcomes) {
        for (const text of typeof outcome === "string" ? [outcome] : Object.values(outcome)) expect(JSON.stringify(entry), id).not.toContain(text.slice(0, 30));
      }
    }
    const raw = {
      id: "meta",
      learningOutcomes: [{ en: "Recognise X", "zh-CN": "识别 X" }, 7, { en: "Treat X" }],
      provenance: { kind: "synthetic", review: { status: "editorial", reviewedAt: "2026-10-28", reviewers: ["R"], guidelines: ["G 2023"], notes: { en: "N" } } },
    };
    expect(caseIndexEntry(raw, HASH)).toMatchObject({ learningOutcomeCount: 2, review: { status: "editorial", reviewedAt: "2026-10-28" } });
    expect(JSON.stringify(caseIndexEntry(raw, HASH))).not.toMatch(/Recognise|G 2023|"N"/);
    // An unknown status is no review; a malformed date is no date.
    expect(caseIndexEntry({ id: "x", provenance: { review: { status: "approved" } } }, HASH)!.review).toBeNull();
    expect(caseIndexEntry({ id: "x", provenance: { review: { status: "unreviewed", reviewedAt: "28/10/2026" } } }, HASH)!.review).toEqual({ status: "unreviewed", reviewedAt: null });
    expect(caseIndexEntry({ id: "x" }, HASH)).toMatchObject({ learningOutcomeCount: 0, review: null });
    // Untrusted entries (a server listing) are clamped the same way.
    expect(normalizeIndexEntry({ id: "x", learningOutcomeCount: 1e9, review: { status: "clinician-reviewed", reviewedAt: "2026-01-02", notes: "x" } })).toMatchObject({
      learningOutcomeCount: 100,
      review: { status: "clinician-reviewed", reviewedAt: "2026-01-02" },
    });
    expect(normalizeIndexEntry({ id: "x", learningOutcomeCount: "6", review: "editorial" })).toMatchObject({ learningOutcomeCount: 0, review: null });
  });

  it("sorts like the shared library order (index entries and full cases alike)", () => {
    const entries = [...raws.values()].map((raw) => caseIndexEntry(raw, HASH)!);
    expect(libraryOrder(entries).map((e) => e.id)).toEqual(libraryOrder(defs).map((c) => c.id));
    const mixed: (CaseIndexEntry | CaseDefinition)[] = [...entries.slice(0, 3), ...defs.slice(3)];
    expect([...mixed].sort(compareLibraryOrder).map((c) => c.id)).toEqual(libraryOrder(defs).map((c) => c.id));
  });
});

describe("capabilityNeeds (facility choice without the full case)", () => {
  it("agrees with caseCapabilityGaps for every built-in case in every built-in facility", () => {
    let checked = 0;
    for (const def of defs) {
      const entry = caseIndexEntry(raws.get(def.id)!, HASH)!;
      for (const f of facilities) {
        const cats = catalogsFor(f);
        const blocked = caseCapabilityGaps(def, f, cats).some((g) => g.blocking);
        expect(canCompleteWith(entry, facilityCapabilities(f, cats)), `${def.id} in ${f.id}`).toBe(!blocked);
        checked++;
      }
    }
    expect(checked).toBe(defs.length * facilities.length);
    // At least one built-in case is blocked somewhere (new-onset T2DM in the V4 clinic), so the check bites.
    const t2dm = raws.get("new-onset-t2dm");
    const clinic = content.facilities.get("clinic-v4")?.def;
    if (t2dm && clinic) expect(canCompleteWith(caseIndexEntry(t2dm, HASH)!, facilityCapabilities(clinic, catalogsFor(clinic)))).toBe(false);
  });

  it("a record review needs no capability, as in core's investigationNeeds (the chart can be read at the bedside)", () => {
    const raw = (performedAt?: string) => ({
      id: "chart-case",
      investigations: [{ id: "chart", requires: ["records"], ...(performedAt ? { performedAt } : {}) }],
      objectives: [{ id: "o", completeWhen: { read: "chart" } }],
    });
    const noRecords = new Set(["oxygen"]);
    expect(canCompleteWith(caseIndexEntry(raw("records"), HASH)!, noRecords)).toBe(true);
    expect(canCompleteWith(caseIndexEntry(raw(), HASH)!, noRecords)).toBe(false);
  });

  it("agrees with caseCapabilityGaps on random conditions, requirements and facilities (incl. empty any, not, unknown items)", () => {
    const base = defs.find((d) => d.exam.length > 2 && d.investigations.length > 2 && d.interventions.length > 2);
    if (!base) return;
    const caps = ["ecg-12lead", "ct", "xray", "ultrasound", "lab", "infusion", "oxygen", "defibrillation", "stethoscope"];
    let seed = 20261019;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)]!;
    const leaf = (): Condition => {
      const r = rnd();
      if (r < 0.2) return { examined: pick(base.exam).id };
      if (r < 0.35) return { ordered: pick(base.investigations).id };
      if (r < 0.5) return { read: pick(base.investigations).id };
      if (r < 0.6) return { resultReady: pick(base.investigations).id };
      if (r < 0.75) return { intervened: pick(base.interventions).id };
      if (r < 0.8) return { intervened: "no-such-item" };
      if (r < 0.9) return { asked: pick(base.history).id };
      return { always: true };
    };
    const cond = (depth: number): Condition => {
      const r = rnd();
      if (depth <= 0 || r < 0.35) return leaf();
      if (r < 0.45) return { not: cond(depth - 1) };
      const n = Math.floor(rnd() * 4); // 0 → an empty all/any
      const children = Array.from({ length: n }, () => cond(depth - 1));
      return r < 0.7 ? { all: children } : { any: children };
    };
    const requires = () => (rnd() < 0.4 ? [] : Array.from(new Set(Array.from({ length: 1 + Math.floor(rnd() * 2) }, () => pick(caps)))));
    // Parsing is slow (zod): conditions and requirements are set on a raw copy (for the index) and on a
    // parsed copy (for core) alike — a decision without `requires` defaults to `{always: true}` in core.
    for (let round = 0; round < 300; round++) {
      const raw = structuredClone(raws.get(base.id)!) as Record<string, any>;
      const def = structuredClone(base) as CaseDefinition;
      for (const [key, defKey] of [["exam", "exam"], ["investigations", "investigations"], ["interventions", "interventions"]] as const) {
        raw[key].forEach((item: Record<string, unknown>, i: number) => {
          const req = requires();
          item.requires = req;
          (def[defKey][i] as { requires: string[] }).requires = req;
        });
      }
      def.objectives.forEach((o, i) => {
        o.completeWhen = cond(3);
        raw.objectives[i].completeWhen = o.completeWhen;
      });
      def.decisions.forEach((d, i) => {
        if (rnd() < 0.3) {
          delete raw.decisions[i].requires;
          d.requires = { always: true };
        } else {
          d.requires = cond(3);
          raw.decisions[i].requires = d.requires;
        }
      });
      const entry = caseIndexEntry(raw, HASH)!;
      for (let k = 0; k < 4; k++) {
        const have = caps.filter(() => rnd() < 0.5);
        const facility: FacilityDefinition = { ...facilities[0]!, placements: [{ id: "kit", type: "random-kit", x: 0, y: 0, z: 0, rot: 0, capabilities: have } as never] };
        const blocked = caseCapabilityGaps(def, facility, []).some((g) => g.blocking);
        expect(canCompleteWith(entry, facilityCapabilities(facility, [])), `round ${round}/${k}`).toBe(!blocked);
      }
    }
    // The generated conditions are valid case data.
    expect(parseCase({ ...raws.get(base.id)!, objectives: [{ ...(raws.get(base.id)!.objectives as object[])[0], completeWhen: cond(3) }] }).ok).toBe(true);
  });
});

describe("the places in the care team (the place picker without the full case)", () => {
  const MINI = JSON.parse(readFileSync(new URL("../../core/src/engine/__fixtures__/mini-anaphylaxis.case.json", import.meta.url), "utf8")) as Record<string, unknown>;
  /** What core offers a parsed case besides the operating surgeon's place, with a line-up or none. */
  const offered = (c: CaseDefinition, lineup?: string) => seatsOf(c, lineup ? { lineup } : {}).filter((s) => s !== "surgeon");
  /** The entry and core agree on a raw case (it must parse): its base team's places and every line-up's. */
  const agree = (raw: Record<string, unknown>, label: string) => {
    const parsed = parseCase(structuredClone(raw));
    if (!parsed.ok) throw new Error(`${label}: ${JSON.stringify(parsed.issues.slice(0, 2))}`);
    const entry = caseIndexEntry(raw, HASH)!;
    expect(entry.seats, label).toEqual(offered(parsed.value));
    expect(entry.lineups.map((l) => l.id), label).toEqual((parsed.value.team?.lineups ?? []).map((l) => l.id));
    for (const l of entry.lineups) expect(l.seats, `${label} ${l.id}`).toEqual(offered(parsed.value, l.id));
    return entry;
  };

  it("lists the places in the team in core's order (TEAM_PLACES), and each position's controls as core does (DEFAULT_CONTROLS)", () => {
    expect([...INDEX_PLACES]).toEqual([...TEAM_PLACES]);
    for (const p of StaffPositionSchema.options) expect([...(INDEX_CONTROLS[p] ?? [])], p).toEqual([...DEFAULT_CONTROLS[p]]);
  });

  it("offers a place only where its member has a part in the operation, as core does (placePart)", () => {
    const lap = (steps: unknown[], team: Record<string, unknown> = structuredClone(LAP_CHOLE_TEAM)) =>
      ({ ...structuredClone(LAP_CHOLE_SIT), team, solution: [{ type: "start" }, { type: "set-phase", phase: "theatre" }, ...steps] }) as Record<string, unknown>;
    const operate = (op: unknown, actor?: string) => ({ type: "operate", op, ...(actor ? { actor } : {}) });
    const access = REFERENCE_OPS.slice(0, 5).map((op) => operate(op));
    // three ports: with three surgeons the first assistant has nothing to do
    expect(agree(lap(REFERENCE_OPS.map((op) => operate(op))), "three ports").lineups[0]!.seats).toEqual(["second-assistant", "scrub-nurse"]);
    // four ports: the traction on the assist port is the first assistant's
    const four = [operate({ op: "plan-ports", plan: "mirror-four-port" }), operate({ op: "insufflate", pressure: 12 }), operate({ op: "insert", port: "A", instrument: "laparoscope" }), operate({ op: "insert", port: "D", instrument: "grasper" }), operate({ op: "retract", port: "D", structure: "gallbladder-fundus", direction: ["cephalad"], force: "firm" })];
    expect(agree(lap(four), "four ports").lineups[0]!.seats).toEqual(["first-assistant", "second-assistant", "scrub-nurse"]);
    // a grasper handed over, a colleague's own step, the stand-in's own step (the operator's)
    expect(agree(lap([...access, operate({ op: "hand-over", port: "B", to: "doc-1" })]), "handed").lineups[0]!.seats).toEqual(["first-assistant", "second-assistant", "scrub-nurse"]);
    expect(agree(lap([...access, operate(REFERENCE_OPS[5], "doc-1")]), "own step").lineups[0]!.seats).toEqual(["first-assistant", "second-assistant", "scrub-nurse"]);
    expect(agree(lap([...access, operate(REFERENCE_OPS[5], "doc-0")]), "the stand-in's").lineups[0]!.seats).toEqual(["second-assistant", "scrub-nurse"]);
    // no scope, nothing passed: no place; the count keeps the scrub nurse's
    const plan = [operate({ op: "plan-ports", plan: "three-port-left" })];
    expect(agree(lap(plan), "nothing asked")).toMatchObject({ seats: [], lineups: [{ seats: [] }] });
    const counted = { ...structuredClone(LAP_CHOLE_TEAM), count: { item: "swab", when: { phase: "theatre" }, searchPlaces: ["table"] } };
    expect(agree(lap(plan, counted), "count")).toMatchObject({ seats: ["scrub-nurse"], lineups: [{ seats: ["scrub-nurse"] }] });
    // a member with controls of their own: the camera listed for the scrub nurse — the first one in the team holding it
    const own = { ...structuredClone(LAP_CHOLE_TEAM), members: LAP_CHOLE_TEAM.members.map((m) => (m.staff === "nurse-1" ? { ...m, controls: ["camera", "count"] } : m)) };
    expect(agree(lap(REFERENCE_OPS.map((op) => operate(op)), own), "own controls")).toMatchObject({ seats: ["scrub-nurse"] });
  });

  it("offers none for every built-in case (none offers a place: the one built-in team, acute-ischemic-stroke's, names no stand-in surgeon), as core does", () => {
    // the emergency team: a team without a stand-in surgeon offers no place
    expect(raws.get("acute-ischemic-stroke")?.team, "a built-in case with a team").toBeTruthy();
    for (const [id, raw] of raws) expect(agree(raw, id)).toMatchObject({ seats: [], lineups: [] });
  });

  it("offers the team fixtures' places, with each line-up's, as core does — and none where core offers none", () => {
    const team = (t: unknown, extra: Record<string, unknown> = {}) => ({ ...structuredClone(MINI), team: structuredClone(t), ...extra });
    expect(agree(team(PLACES_TEAM), "places")).toMatchObject({ seats: ["first-assistant", "scrub-nurse"], lineups: [{ id: "three-surgeons", name: { en: "Three surgeons" }, provenance: "authored", seats: ["first-assistant", "second-assistant", "scrub-nurse"] }] });
    const lapChole = { ...structuredClone(LAP_CHOLE_SIT), team: structuredClone(LAP_CHOLE_TEAM), solution: structuredClone(LAP_CHOLE_SOLUTION) } as Record<string, unknown>;
    expect(agree(lapChole, "lap-chole").seats).toEqual(["first-assistant", "scrub-nurse"]);
    const members = PLACES_TEAM.members;
    // no stand-in: the learner operates
    expect(agree(team({ ...PLACES_TEAM, members: members.map((m) => (m.staff === "surgeon" ? { staff: "surgeon", duties: ["surgeon"] } : m)) }), "no stand-in")).toMatchObject({ seats: [], lineups: [{ seats: [] }] });
    // served without its solution: the join cannot follow the reference path ...
    expect(agree(team(PLACES_TEAM, { solution: [] }), "no solution").seats).toEqual([]);
    // ... unless the case starts in the team's phase
    expect(agree(team({ ...PLACES_TEAM, phases: ["arrival"] }, { solution: [] }), "starts in the team's phase").seats).toEqual(["first-assistant", "scrub-nurse"]);
    // a position decides before the duties; the old assistant surgeon is the first assistant; duties by priority
    const positioned = members.map((m) => (m.staff === "doc-1" ? { ...m, position: "assistant-surgeon" } : m.staff === "nurse-1" ? { ...m, duties: ["count", "instruments"] } : m));
    expect(agree(team({ ...PLACES_TEAM, members: positioned }), "positions").seats).toEqual(["first-assistant", "scrub-nurse"]);
    const noScrub = members.filter((m) => m.staff !== "nurse-2").map((m) => (m.staff === "doc-1" ? { ...m, position: "second-assistant" } : m));
    expect(agree(team({ ...PLACES_TEAM, members: noScrub, lineups: [] }), "no scrub").seats).toEqual(["second-assistant"]);
  });

  it("agrees with core on generated teams: members, positions, stand-ins, phases, solutions and line-ups", () => {
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor(seed / 65536) % n; // the high bits: an LCG's low bits repeat with a short period
    };
    const DUTIES = ["circulate", "instruments", "count", "assist", "anaesthesia"] as const;
    const POSITIONS = [undefined, "first-assistant", "second-assistant", "assistant-surgeon", "scrub-nurse", "circulating-nurse", "anaesthetist"] as const;
    let checked = 0;
    let withPlaces = 0;
    let widened = 0;
    for (let round = 0; round < 120; round++) {
      const others = Array.from({ length: 2 + rnd(4) }, (_, i) => {
        const duties = [...new Set([DUTIES[rnd(DUTIES.length)]!, ...(rnd(3) === 0 ? [DUTIES[rnd(DUTIES.length)]!] : [])])];
        const position = POSITIONS[rnd(POSITIONS.length)];
        return { staff: `m-${round}-${i}`, duties, ...(position ? { position } : {}) };
      });
      const surgeon = { staff: "surgeon", duties: ["surgeon"], ...(rnd(4) ? { standIn: "doc-0" } : {}) };
      const lineups = rnd(2) ? [{ id: `lineup-${round}`, name: { en: "L", "zh-CN": "L" }, provenance: "authored", members: [{ staff: `x-${round}`, duties: ["assist"], ...(rnd(2) ? { position: "second-assistant" } : {}) }] }] : [];
      const raw = { ...structuredClone(MINI), team: { room: "consult", phases: [rnd(4) ? "observation" : "arrival"], members: [...others, surgeon], ...(lineups.length ? { lineups } : {}) }, ...(rnd(3) ? {} : { solution: [] }) };
      if (!parseCase(structuredClone(raw)).ok) continue;
      const entry = agree(raw, `round ${round}`);
      checked++;
      if (entry.seats.length) withPlaces++;
      if (entry.lineups.some((l) => l.seats.length > entry.seats.length)) widened++;
    }
    // the generated teams bite: most parse, many offer places, and some line-ups offer more than the base team
    expect(checked).toBeGreaterThan(60);
    expect(withPlaces).toBeGreaterThan(15);
    expect(widened).toBeGreaterThan(3);
  });
});

describe("normalizeIndexEntry (entries from a server are untrusted)", () => {
  it("accepts a builder entry unchanged after a JSON round trip", () => {
    for (const raw of raws.values()) {
      const entry = caseIndexEntry(raw, HASH)!;
      expect(normalizeIndexEntry(JSON.parse(JSON.stringify(entry)))).toEqual(entry);
    }
  });

  it("drops entries without a safe id and sanitises every field", () => {
    expect(normalizeIndexEntry(null)).toBeNull();
    expect(normalizeIndexEntry({ id: "../x" })).toBeNull();
    expect(normalizeIndexEntry({ id: "A".repeat(81) })).toBeNull();
    const deep: unknown[] = [];
    let node: unknown = ["ct"];
    for (let i = 0; i < 40; i++) node = { all: [node] };
    deep.push(node);
    const e = normalizeIndexEntry({
      id: "ok-case",
      title: { en: "<b>", "zh-CN": ["x"] },
      difficulty: 99,
      objectives: -3,
      tags: "a,b",
      contentHash: "zz zz",
      capabilityNeeds: [["ct", 5], { any: [["xray"], "bad"] }, { nope: 1 }, ...deep],
    })!;
    expect(e).toMatchObject({ id: "ok-case", title: { en: "<b>" }, difficulty: 5, objectives: 0, tags: [], contentHash: "" });
    expect(e.capabilityNeeds).toEqual([["ct"], { any: [["xray"]] }]);
  });

  it("offers no place an older server does not list, and keeps only the places in the team, each once, in order", () => {
    expect(normalizeIndexEntry({ id: "old-server" })).toMatchObject({ seats: [], lineups: [] });
    const e = normalizeIndexEntry({
      id: "team-case",
      seats: ["scrub-nurse", "surgeon", "first-assistant", "scrub-nurse", 3, "porter"],
      lineups: [
        { id: "three", name: { en: "Three surgeons", "zh-CN": ["x"] }, provenance: "authored", seats: ["second-assistant", "first-assistant"] },
        { id: "../evil", name: "x", seats: ["first-assistant"] },
        { id: "no-name", seats: "first-assistant" },
        ...Array.from({ length: 30 }, (_, i) => ({ id: `l-${i}`, name: "L", seats: [] })),
      ],
    })!;
    expect(e.seats).toEqual(["first-assistant", "scrub-nurse"]);
    expect(e.lineups.slice(0, 2)).toEqual([
      { id: "three", name: { en: "Three surgeons" }, provenance: "authored", seats: ["first-assistant", "second-assistant"] },
      { id: "no-name", name: "no-name", provenance: "", seats: [] },
    ]);
    expect(e.lineups.length).toBeLessThanOrEqual(16);
  });
});
