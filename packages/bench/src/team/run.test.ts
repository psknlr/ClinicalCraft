/**
 * The team benchmark by place (docs/TEAM.md §7): on the agent's theatre fixture (core's lap-chole team in
 * general-hospital's theatre, scenarios `scrub-break` and `second-away`), `--seat` starts each scenario that offers the
 * place in it (the start joins the team at its phase), plays the place with its own policy (observer mode) while the
 * stand-in surgeon operates, and scores the scenario's obligations plus the operation — closed in every run: the first
 * assistant's (two surgeons), the second assistant's (three surgeons) and the scrub nurse's places. A scenario whose
 * absences leave the place without its member is skipped, saying why; the scorer reads whose body is whose through core
 * `memberBody` (the surgeon is the stand-in's body in a place, never the learner's); the default run — no place — owes
 * no operation and its report is as before.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadContent, type LoadedContent } from "@clinicalcraft/agent/node";
import type { TeamCheckpoint, TeamMessage, TeamTask } from "@clinicalcraft/agent";
import { THEATRE, theatreCase, theatreFacility } from "../../../world/src/__fixtures__/theatre.js";
import { teamMarkdown } from "./report.js";
import { obligations, placeCases, runTeamBench, score } from "./run.js";

const builtin = await loadContent();

/** The built-in content and the theatre fixture: its case (with the team) and a hospital whose theatre has its staff. */
function fixtureContent(): LoadedContent {
  const c = theatreCase();
  const facility = theatreFacility();
  facility.id = "bench-theatre-hospital";
  facility.placements = facility.placements.filter((p) => !p.type.startsWith("test-"));
  // the case's own name for its procedure, in both languages (what a report shows)
  const caseDef = { ...c, facility: facility.id, procedure: { ...c.procedure!, name: { en: "Laparoscopic cholecystectomy", "zh-CN": "腹腔镜胆囊切除术" } } };
  return {
    ...builtin,
    cases: new Map([[caseDef.id, { def: caseDef, dir: "/fixture", file: join("/fixture", "case.json") }]]),
    facilities: new Map([...builtin.facilities, [facility.id, { def: facility, file: "/fixture/facility.json" }]]),
  };
}

const T = 300_000;

describe("bench team by place", () => {
  it("the first assistant's place: every scenario run in the place, the operation closed, the obligations met", { timeout: T }, async () => {
    const content = fixtureContent();
    expect(placeCases(content, "first-assistant").map((c) => c.id)).toEqual(["mini-lap-chole-sit"]);
    const report = await runTeamBench(content, { seat: "first-assistant" });
    expect(report).toMatchObject({ seat: "first-assistant", skipped: [] });
    expect(report.runs.map((r) => [r.scenario, r.pass, r.operation])).toEqual([
      ["scrub-break", true, { closed: true }],
      ["second-away", true, { closed: true }],
    ]);
    for (const r of report.runs) {
      expect(r.failures, r.scenario).toEqual([]);
      expect(r).toMatchObject({ seat: "first-assistant", activated: true, completed: true, invalid: false, exactlyOnce: true });
      // whose body is whose by place: the operation is the stand-in's, never the learner's
      expect(r.obligations).toEqual([expect.objectContaining({ id: "operation", kind: "operation", recipient: "staff:doc-0", item: "lap-chole", name: { en: "Laparoscopic cholecystectomy", "zh-CN": "腹腔镜胆囊切除术" }, status: "met", physical: true, verified: true })]);
    }
    const md = teamMarkdown(report, "en");
    expect(md).toMatch(/By place: the first assistant's, played by its own policy \(observer mode\) while the stand-in surgeon operates; each run also owes the operation brought to its close\./u);
    // the operation by the case's own name for it, never its procedure's id
    expect(md).toMatch(/\| mini-lap-chole-sit \| scrub-break \| Laparoscopic cholecystectomy: closed \| 1 \/ 0 \/ 0 \/ 0 \|/u);
    const zh = teamMarkdown(report, "zh-CN");
    expect(zh).toMatch(/按岗位：第一助手岗位由其自身策略代为完成/u);
    expect(zh).toMatch(/\| mini-lap-chole-sit \| scrub-break \| 腹腔镜胆囊切除术：已关闭 \| 1 \/ 0 \/ 0 \/ 0 \|/u);
    for (const text of [md, zh]) expect(text).not.toMatch(/\blap-chole\b(?!-sit)/u);
  });

  it("the second assistant's place with three surgeons, and the scrub nurse's: run where the place is offered, skipped where its member is away", { timeout: T }, async () => {
    const content = fixtureContent();
    // without the line-up there is no second assistant: no case offers the place
    expect(placeCases(content, "second-assistant")).toEqual([]);
    const second = await runTeamBench(content, { seat: "second-assistant", lineup: "three-surgeons" });
    expect(second).toMatchObject({ seat: "second-assistant", lineup: "three-surgeons" });
    // why, in the run's language as the session words a start's refusal: the member by name, the place by its title
    expect(second.skipped).toEqual([{ caseId: "mini-lap-chole-sit", scenario: "second-away", reason: "Dr Sato is not here in this encounter: the second assistant's place is not offered." }]);
    expect(second.runs.map((r) => [r.scenario, r.pass, r.operation?.closed, r.failures])).toEqual([["scrub-break", true, true, []]]);
    const scrub = await runTeamBench(content, { seat: "scrub-nurse" });
    expect(scrub.skipped?.map((x) => x.scenario)).toEqual(["scrub-break"]);
    expect(scrub.runs.map((r) => [r.scenario, r.pass, r.operation?.closed, r.failures])).toEqual([["second-away", true, true, []]]);
    expect(teamMarkdown(scrub, "en")).toMatch(/## Not run \(the place is not offered\)\n\n- mini-lap-chole-sit · scrub-break: Chen Yu is not here in this encounter: the scrub nurse's place is not offered\./u);
  });

  it("the first assistant's place with three surgeons on three ports: nothing asked of it but where the second assistant is away — run there, skipped elsewhere, saying why", { timeout: T }, async () => {
    const content = fixtureContent();
    expect(placeCases(content, "first-assistant", "three-surgeons").map((c) => c.id)).toEqual(["mini-lap-chole-sit"]);
    const report = await runTeamBench(content, { seat: "first-assistant", lineup: "three-surgeons", locale: "zh-CN" });
    expect(report.skipped).toEqual([{ caseId: "mini-lap-chole-sit", scenario: "scrub-break", reason: "团队配置“Three surgeons”下，本手术中没有需要第一助手做的事：选择病例原有团队才能担任该岗位。" }]);
    expect(report.runs.map((r) => [r.scenario, r.pass, r.operation?.closed, r.failures])).toEqual([["second-away", true, true, []]]);
  });

  it("without a place: the same runs as ever — no operation owed, the surgeon the learner's body", { timeout: T }, async () => {
    const report = await runTeamBench(fixtureContent());
    expect(report.seat).toBeUndefined();
    expect(report.skipped).toBeUndefined();
    expect(report.runs.map((r) => [r.scenario, r.pass, r.operation])).toEqual([
      ["scrub-break", true, undefined],
      ["second-away", true, undefined],
    ]);
    for (const r of report.runs) expect(r.obligations).toEqual([]);
  });

  it("the scorer resolves recipients by place through core memberBody: the surgeon is the stand-in's body in a place, the learner's without one", () => {
    const c = theatreCase({ team: { ...theatreCase().team!, room: THEATRE, count: { item: "test-swab", when: { always: true }, searchPlaces: ["or-instrument-table"] }, scenarios: [{ id: "needs", name: { en: "n", "zh-CN": "n" }, summary: { en: "n", "zh-CN": "n" }, provenance: "authored", needs: [{ id: "a", item: "test-swab", for: "surgeon" }, { id: "b", item: "test-swab", for: "doc-1" }] }] } });
    const cp: TeamCheckpoint = { format: "clinicalcraft-team@1", autonomy: "step", surgeon: "simulated", state: { version: 2, scenario: "needs", lifecycle: "active", round: 3, seq: 0, members: [], messages: [], receipts: [], tasks: [], claims: {}, completed: [], posted: ["a", "b"], extra: [] } };
    const recipients = (choice: Record<string, unknown>) => obligations(c, "needs", { count: "correct" }, cp, { choice }).map((o) => [o.id, o.recipient]);
    expect(recipients({})).toEqual([
      ["need:a", "actor:clinician"],
      ["need:b", "staff:doc-1"],
      ["count", "actor:clinician"],
    ]);
    // in the first assistant's place: the surgeon is the stand-in (doc-0), and the place's member is the learner
    expect(recipients({ seat: "first-assistant" })).toEqual([
      ["need:a", "staff:doc-0"],
      ["need:b", "actor:clinician"],
      ["count", "staff:doc-0"],
    ]);
  });

  it("an escalation gives its reason: a clause after a dash; by place, the stand-in's word that it cannot go on gives it in its own frame — the run reports the stop, never an escalation without a reason", () => {
    const c = theatreCase();
    const said = (id: string, from: string, to: string, en: string): TeamMessage => ({ id, thread: id, from, to, kind: "escalate", text: { en, "zh-CN": en }, about: {}, room: THEATRE, patient: null, at: 0, round: 1, evidence: [], delivered: true, read: false });
    const stop = said("m-1", "staff:doc-0", "actor:clinician", "I can't go on: I can't get to the patient at the operating table. Tell me when to try again.");
    const counted = said("m-2", "staff:doc-0", "actor:clinician", "I can't go on: nobody here can count the swabs — I won't close before the count is settled. Tell me when to try again.");
    const bare = said("m-3", "staff:nurse-1", "staff:doc-0", "No swab.");
    // the stand-in's operation under way, stopped
    const operate: TeamTask = { id: "task-1", kind: "operate", need: "operate", item: "", for: "staff:doc-0", owner: "staff:doc-0", initiator: "staff:doc-0", thread: "thread-1", status: "waiting", since: 1, tried: [], acts: 0, cursor: 0 };
    const cp = (messages: TeamMessage[]): TeamCheckpoint => ({ format: "clinicalcraft-team@1", autonomy: "step", surgeon: "simulated", state: { version: 2, scenario: "scrub-break", lifecycle: "active", round: 3, seq: 0, members: [], messages, receipts: [], tasks: [operate], claims: {}, completed: [], posted: [], extra: [] } });
    const byPlace = (messages: TeamMessage[]) => score(c, "scrub-break", {}, cp(messages), { choice: { seat: "first-assistant" }, operation: { closed: false, halted: messages[0]!.text.en } });
    for (const line of [stop, counted]) {
      const r = byPlace([line]);
      expect(r.reasoned).toBe(true);
      expect(r.failures).toEqual([`operation: the stand-in could not go on (${line.text.en})`]);
    }
    // anyone else's escalation without its reason is still one
    expect(byPlace([stop, bare])).toMatchObject({ reasoned: false, failures: expect.arrayContaining(["an escalation without a reason"]) });
    // without a place, nobody operates for the learner: the same line from a colleague gives no reason
    expect(score(c, "scrub-break", {}, cp([stop])).reasoned).toBe(false);
  });
});
