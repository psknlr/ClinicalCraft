/**
 * A place's part in the operation (`placePart`, `placePartIn`; docs/TEAM.md §1): what along the reference path is asked
 * of the member whose place a learner would take — a place with nothing asked of it is not offered (`seatsOf`), and its
 * start is refused with the reason a front-end words (`place-no-part`). The theatre fixture plans three ports (a camera
 * port and two working ports, no assist port): with three surgeons the second assistant holds the camera and the first
 * assistant has nothing to do.
 */
import { describe, expect, it } from "vitest";
import type { CaseDefinition } from "../schema/case.js";
import { TEAM_PLACES } from "../schema/positions.js";
import type { ProcedureOp } from "../schema/procedure.js";
import { FIELD_REFUSALS } from "../schema/procedure.js";
import { START_REFUSALS, type ClinicalAction, type ReduceResult } from "../schema/session.js";
import { LAP_CHOLE_TEAM, lapCholeTeamCase, REFERENCE_OPS } from "./procedure/__fixtures__/lap-chole-team.js";
import { createSession, reduce, replay } from "./reducer.js";
import { partJudged } from "./place-part.js";
import { placePartIn, seatsOf } from "./seats.js";

const k = lapCholeTeamCase();
const start = (c: CaseDefinition, action: Partial<Extract<ClinicalAction, { type: "start" }>> = {}): ReduceResult => reduce(c, createSession(c), { type: "start", ...action });
const operate = (op: ProcedureOp, actor?: string) => ({ type: "operate", op, ...(actor ? { actor } : {}) });
/** The theatre case with these operative steps as its reference (after its start and the theatre). */
const withSteps = (steps: unknown[], extra: Record<string, unknown> = {}) => lapCholeTeamCase({ solution: [{ type: "start" }, { type: "set-phase", phase: "theatre" }, ...steps], ...extra });
const ACCESS = REFERENCE_OPS.slice(0, 5).map((op) => operate(op));
/** Four ports, the fourth an assist port the operator pulls through. */
const FOUR_PORTS = [
  operate({ op: "plan-ports", plan: "mirror-four-port" }),
  operate({ op: "insufflate", pressure: 12 }),
  operate({ op: "insert", port: "A", instrument: "laparoscope" }),
  operate({ op: "insert", port: "D", instrument: "grasper" }),
  operate({ op: "retract", port: "D", structure: "gallbladder-fundus", direction: ["cephalad"], force: "firm" }),
];
const COUNT = { item: "swab", when: { phase: "theatre" }, searchPlaces: ["table"] };

describe("a place's part in the operation", () => {
  it("the camera for its holder, the instruments passed in the scrub nurse's place — and nothing for a first assistant beside two surgeons on three ports", () => {
    expect(placePartIn(k, "first-assistant")).toBe("camera");
    expect(placePartIn(k, "scrub-nurse")).toBe("passes");
    expect(placePartIn(k, "second-assistant")).toBeNull();
    expect(placePartIn(k, "second-assistant", { lineup: "three-surgeons" })).toBe("camera");
    expect(placePartIn(k, "first-assistant", { lineup: "three-surgeons" })).toBeNull();
    // the second assistant called away: the first assistant holds the camera again
    expect(placePartIn(k, "first-assistant", { lineup: "three-surgeons", teamScenario: "second-away" })).toBe("camera");
    expect(seatsOf(k)).toEqual(["surgeon", "first-assistant", "scrub-nurse"]);
    expect(seatsOf(k, { lineup: "three-surgeons" })).toEqual(["surgeon", "second-assistant", "scrub-nurse"]);
    expect(seatsOf(k, { lineup: "three-surgeons", teamScenario: "second-away" })).toEqual(["surgeon", "first-assistant", "scrub-nurse"]);
  });

  it("the traction on an assist port, or a port with a grasper handed over, for the traction assistant", () => {
    const four = withSteps(FOUR_PORTS);
    expect(placePartIn(four, "first-assistant", { lineup: "three-surgeons" })).toBe("traction");
    expect(seatsOf(four, { lineup: "three-surgeons" })).toEqual(["surgeon", "first-assistant", "second-assistant", "scrub-nurse"]);
    // three ports: the grasper in B handed to a colleague
    const handed = withSteps([...ACCESS, operate({ op: "hand-over", port: "B", to: "doc-1" })]);
    expect(placePartIn(handed, "first-assistant", { lineup: "three-surgeons" })).toBe("traction");
    // the operator's own traction on a working port is not handed on
    expect(placePartIn(withSteps([...ACCESS, operate(REFERENCE_OPS[5]!)]), "first-assistant", { lineup: "three-surgeons" })).toBeNull();
  });

  it("a colleague's own step of the reference the stand-in asks of them", () => {
    const own = withSteps([...ACCESS, operate(REFERENCE_OPS[5]!, "doc-1")]);
    expect(placePartIn(own, "first-assistant", { lineup: "three-surgeons" })).toBe("own-step");
    // the stand-in's own steps are the operator's, never a colleague's
    expect(placePartIn(withSteps([...ACCESS, operate(REFERENCE_OPS[5]!, "doc-0")]), "first-assistant", { lineup: "three-surgeons" })).toBeNull();
  });

  it("the count, for a member who holds it while the team keeps one", () => {
    const counted = withSteps([operate({ op: "plan-ports", plan: "three-port-left" })], { team: { ...structuredClone(LAP_CHOLE_TEAM), count: COUNT } });
    expect(placePartIn(counted, "scrub-nurse")).toBe("count");
    expect(placePartIn(counted, "first-assistant")).toBeNull();
    expect(placePartIn(withSteps([operate({ op: "plan-ports", plan: "three-port-left" })]), "scrub-nurse")).toBeNull();
  });

  it("a case whose operation cannot be read keeps every place its team has a member for", () => {
    const served = lapCholeTeamCase({ solution: [] });
    expect(partJudged(served)).toBe(false);
    expect(partJudged(k)).toBe(true);
    // canJoinTeam: the case starts in the team's phase
    const joinable = lapCholeTeamCase({ solution: [], initialPhase: "theatre" });
    expect(seatsOf(joinable, { lineup: "three-surgeons" })).toEqual(["surgeon", "first-assistant", "second-assistant", "scrub-nurse"]);
  });

  it("the places offered are exactly the places a start accepts, whatever the line-up and the team scenario", () => {
    for (const c of [k, withSteps(FOUR_PORTS)]) {
      for (const lineup of [undefined, "three-surgeons"]) {
        for (const team of [undefined, "scrub-break", "second-away"]) {
          const offered = seatsOf(c, { lineup, teamScenario: team });
          for (const place of TEAM_PLACES) {
            const r = start(c, { seat: place, ...(lineup ? { lineup } : {}), ...(team ? { team } : {}) });
            expect(r.rejected === undefined, `${place} ${lineup} ${team}: ${r.rejected?.message}`).toBe(offered.includes(place));
          }
        }
      }
    }
  });
});

describe("a start's refusals carry their reason (START_REFUSALS)", () => {
  it("keys of their own: none the operative field's, nor the tool gate's", () => {
    const field = new Set<string>(FIELD_REFUSALS);
    for (const key of START_REFUSALS) expect(field.has(key) || key === "standing-by" || key === "no-part", key).toBe(false);
    expect(new Set(START_REFUSALS).size).toBe(START_REFUSALS.length);
  });

  it("a place with no part: the line-up asked, and the team that offers it", () => {
    expect(start(k, { seat: "first-assistant", lineup: "three-surgeons" }).rejected).toEqual({
      code: "invalid",
      message: `the first-assistant place has no part in this case's operation with line-up "three-surgeons": nothing along the reference path is asked of it`,
      reason: { key: "place-no-part", params: { place: "first-assistant", lineup: "three-surgeons", offered: "" } },
    });
    // nothing for anyone but the scrub nurse: no team offers the first assistant's place
    const noScope = withSteps([operate({ op: "plan-ports", plan: "three-port-left" }), operate({ op: "insufflate", pressure: 12 })]);
    expect(start(noScope, { seat: "first-assistant" }).rejected).toEqual({
      code: "invalid",
      message: `the first-assistant place has no part in this case's operation with its own team: nothing along the reference path is asked of it`,
      reason: { key: "place-no-part", params: { place: "first-assistant", lineup: "" } },
    });
    // the second assistant away: the first assistant's place stands with three surgeons
    expect(start(k, { seat: "first-assistant", lineup: "three-surgeons", team: "second-away" }).rejected).toBeUndefined();
  });

  it("judged for a new start only: a record that took the place before the rule replays in it (`recorded`, a resume)", () => {
    const actions: ClinicalAction[] = [{ type: "start", seat: "first-assistant", lineup: "three-surgeons" }, { type: "note", text: "camera ready" }];
    // a new encounter: refused, and nothing after it applies
    const fresh = replay(k, actions);
    expect(fresh.rejections.map((r) => [r.index, r.message])).toEqual([
      [0, `the first-assistant place has no part in this case's operation with line-up "three-surgeons": nothing along the reference path is asked of it`],
    ]);
    expect(fresh.state.started).toBe(false);
    // the same record resumed: replayed as it was taken — the place, the line-up and every action kept
    const resumed = replay(k, actions, { recorded: true });
    expect(resumed.rejections).toEqual([]);
    expect(resumed.state).toMatchObject({ started: true, seat: "first-assistant", lineup: "three-surgeons", joined: { actions: expect.any(Number) } });
    expect(reduce(k, createSession(k), actions[0]!, { recorded: true }).rejected).toBeUndefined();
    // every other rule still holds for a record: a place the team has no member for, a member away
    expect(replay(k, [{ type: "start", seat: "second-assistant" }], { recorded: true }).rejections[0]?.reason?.key).toBe("place-no-member");
    expect(replay(k, [{ type: "start", seat: "scrub-nurse", team: "scrub-break" }], { recorded: true }).rejections[0]?.reason?.key).toBe("place-away");
  });

  it("a place with no member, with and without a team that offers it", () => {
    expect(start(k, { seat: "second-assistant" }).rejected?.reason).toEqual({ key: "place-no-member", params: { place: "second-assistant", lineup: "", offered: "three-surgeons" } });
    const noLineups = lapCholeTeamCase({ team: { ...structuredClone(LAP_CHOLE_TEAM), lineups: [] } });
    expect(start(noLineups, { seat: "second-assistant" }).rejected?.reason).toEqual({ key: "place-no-member", params: { place: "second-assistant", lineup: "" } });
  });

  it("the start's own choices: started already, a variant, a scenario or a line-up the case does not have — as typed, even when it is no id", () => {
    const started = start(k).state;
    expect(reduce(k, started, { type: "start" }).rejected).toEqual({ code: "invalid", message: "session already started", reason: { key: "already-started", params: {} } });
    expect(start(k, { variant: "nope" }).rejected?.reason).toEqual({ key: "unknown-variant", params: { asked: "nope" } });
    expect(start(k, { team: "nope" }).rejected?.reason).toEqual({ key: "unknown-scenario", params: { asked: "nope" } });
    expect(start(k, { lineup: "nope" }).rejected?.reason).toEqual({ key: "unknown-lineup", params: { asked: "nope" } });
    // a name typed for an id: refused as malformed (the engine's message as ever), with the same reason
    const named = start(k, { lineup: "Three surgeons" });
    expect(named.rejected?.message).toMatch(/^invalid action "start": lineup: /u);
    expect(named.rejected?.reason).toEqual({ key: "unknown-lineup", params: { asked: "Three surgeons" } });
    expect(start(k, { team: "x".repeat(120) }).rejected?.reason).toEqual({ key: "unknown-scenario", params: { asked: "x".repeat(80) } });
    // a case with no team: a line-up, a team scenario or a place to choose — none
    const noTeam = lapCholeTeamCase({ team: undefined });
    for (const choice of [{ lineup: "three-surgeons" }, { team: "scrub-break" }, { seat: "scrub-nurse" as const }, { lineup: "Three surgeons" }]) {
      expect(start(noTeam, choice).rejected?.reason, JSON.stringify(choice)).toEqual({ key: "no-team", params: {} });
    }
    // nobody stands in for the surgeon
    const team = structuredClone(LAP_CHOLE_TEAM) as { members: { standIn?: string }[] };
    delete team.members[4]!.standIn;
    expect(start(lapCholeTeamCase({ team }), { seat: "scrub-nurse" }).rejected?.reason).toEqual({ key: "place-no-stand-in", params: { place: "scrub-nurse" } });
  });
});
