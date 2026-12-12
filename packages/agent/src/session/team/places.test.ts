/**
 * A place in the care team, in a session (docs/TEAM.md §1, §4.5): offered in in-world mode, with the stand-in surgeon
 * operating meanwhile — on the agent's theatre fixture (core's lap-chole team in general-hospital's theatre), through the
 * learner's own path only: the start, the learner's steps in the field as their place, `team reply` (no kernel shortcut).
 * Each place sees the reference operation through to its close with the learner's part played by a scripted learner;
 * a resume in the middle of a `team run` — from the transcript or from a snapshot — repeats and skips no step of the
 * stand-in's; a call-out the learner stops stops the stand-in until they say go on; a place is refused at the start where
 * the stand-in could not work. The team keeps the learner's pace while their answer is owed; the stand-in restores the
 * exposure the safety pause needs; the scrub nurse's own policy looks for what is out of its sight before declining; the
 * count at closure is asked, scanned for or said to stop the stand-in — never closed on, never waited on in silence; and
 * the place's own part is credited to it (core `steps` by place, the count's `by`), never what the stand-in did for it.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createSession as freshState, evaluate, reduce, refOfBody, type ClinicalAction, type Condition, type ProcedureOp, type SessionState } from "@clinicalcraft/core";
import { PRIMARY_ACTOR } from "@clinicalcraft/world";
import { placesCase } from "../../../../core/src/engine/__fixtures__/team-places.js";
import { LAP_CHOLE_TEAM } from "../../../../core/src/engine/procedure/__fixtures__/lap-chole-team.js";
import { makeSession, msgsOf, type TestSession } from "../../__fixtures__/harness.js";
import type { AgentEvent } from "../../protocol.js";
import { clinicalActionFeedback } from "../action-ids.js";
import { MemoryTranscript, replayTranscript } from "../../transcript.js";
import { parseCatalog } from "@clinicalcraft/core";
import { FOUR_PORTS, fourPortCase, SWAB, theatreCatalog } from "../../../../world/src/__fixtures__/theatre.js";
import { catalogs } from "../../../../world/src/__fixtures__/world.js";
import { yawTowards } from "../../../../world/src/visibility.js";
import { operatorSteps, sendToScrubRoom, STAFF, THEATRE, theatreCase, theatreFacility, theatreSession, WHOLE_OPERATION } from "../__fixtures__/theatre.js";
import type { TeamMessage } from "./types.js";

const MINI = JSON.parse(readFileSync(new URL("../../../../core/src/engine/__fixtures__/mini-anaphylaxis.case.json", import.meta.url), "utf8")) as Record<string, unknown>;

type Start = Extract<ClinicalAction, { type: "start" }>;


/** What the learner did, and what the team said to them, while they played their place. */
interface Played {
  /** The learner's own steps in the field (their place's), as they asked them. */
  steps: ProcedureOp[];
  /** What was said to the learner, in order. */
  heard: TeamMessage[];
}

/**
 * The learner plays their place with the learner's own actions only: a request said to them is read back (`team reply`);
 * once the stand-in confirms, the step asked is done in the field as their place (`clinical_action operate`, no actor) and
 * reported; the stand-in's stop is answered "go on" (`onStop`). Otherwise the team takes one round (`team step`).
 */
async function play(t: TestSession, o: { until?: (t: TestSession) => boolean; onStop?: (m: TeamMessage) => Promise<void>; rounds?: number } = {}): Promise<Played> {
  const played: Played = { steps: [], heard: [] };
  const seen = new Set(t.session.team()?.state.messages.filter((m) => m.to === PRIMARY_ACTOR).map((m) => m.id) ?? []);
  const asked = new Map<string, TeamMessage>();
  const me = refOfBody(t.session.caseDef, t.session.state, PRIMARY_ACTOR) as string;
  const until = o.until ?? ((x: TestSession) => !!x.session.state.procedure?.closed);
  const operate = async (op: ProcedureOp) => {
    played.steps.push(op);
    const r = await t.session.run({ type: "clinical_action", action: { type: "operate", op } });
    expect(msgsOf(r, "error"), JSON.stringify(op)).toEqual([]);
  };
  const reply = async (m: TeamMessage, kind: "readback" | "confirm" | "report", text?: string) => {
    const r = await t.session.run({ type: "team", action: "reply", message: m.id, kind, ...(text ? { text } : {}) });
    expect(msgsOf(r, "error"), `${kind} to ${m.id}`).toEqual([]);
  };
  for (let i = 0; i < (o.rounds ?? 400) && !until(t); i++) {
    const fresh = t.session.team()!.state.messages.filter((m) => m.to === PRIMARY_ACTOR && !seen.has(m.id));
    for (const m of fresh) seen.add(m.id);
    played.heard.push(...fresh);
    let acted = false;
    for (const m of fresh) {
      if (m.kind === "request" && m.about.field) {
        asked.set(m.thread, m);
        await reply(m, "readback");
        acted = true;
      } else if (m.kind === "request" && m.about.callout) {
        if (o.onStop) await o.onStop(m);
        else await reply(m, "confirm", "Clips on the cystic duct only: go on.");
        acted = true;
      } else if (m.kind === "confirm" && asked.has(m.thread)) {
        const f = asked.get(m.thread)!.about.field!;
        const ports = t.session.state.procedure!.ports;
        const camera = ports.find((p) => p.role === "camera")!.site;
        // the camera: taken from whoever holds it, or the scope put into the empty camera port
        if (f.op === "camera") await operate(ports.find((p) => p.site === (f.port ?? camera))?.instrument ? { op: "hand-over", port: f.port ?? camera, to: me } : { op: "insert", port: f.port ?? camera, instrument: "laparoscope" });
        if (f.op === "aim") await operate({ op: "aim", port: camera, at: f.region! });
        if (f.op === "aim" && f.zoom) await operate({ op: "zoom", port: camera, level: f.zoom });
        if (f.op === "zoom") await operate({ op: "zoom", port: camera, level: f.zoom! });
        if (f.op === "pass") await operate({ op: "pass", instrument: f.instrument! });
        // a traction: the port taken (unless theirs already), then pulled as asked — which way, how hard
        if (f.op === "traction") {
          if (ports.find((p) => p.site === f.port)?.holder !== me) await operate({ op: "hand-over", port: f.port!, to: me });
          await operate({ op: "retract", port: f.port!, structure: f.structure!, direction: f.direction!, force: f.force ?? "firm" });
        }
        await reply(m, "report", "Done.");
        acted = true;
      }
    }
    if (!acted) await t.session.run({ type: "team", action: "step" });
  }
  return played;
}

/** A condition on the session's record, as the rubric reads it (core `evaluate`, with the place the learner holds). */
const holds = (t: TestSession, cond: Condition) => evaluate(t.session.caseDef, t.session.state, cond);

/** The team's rounds with the learner doing nothing at all (`team step`: rounds the learner takes themselves). */
async function idle(t: TestSession, o: { until?: (t: TestSession) => boolean; rounds?: number } = {}): Promise<void> {
  const until = o.until ?? ((x: TestSession) => !!x.session.state.procedure?.closed);
  for (let i = 0; i < (o.rounds ?? 600) && !until(t); i++) {
    const r = await t.session.run({ type: "team", action: "step" });
    expect(msgsOf(r, "error")).toEqual([]);
  }
}

/** The stand-in's steps as the field recorded them (its plan refs, in order). */
const standInRefs = (t: TestSession) => (t.session.state.procedure?.refs ?? []).filter((r) => r.startsWith("standin:"));

/**
 * The operation seen through: closed, the specimen out, the view of safety documented and real, nothing unsafe; every
 * plan step of the stand-in's recorded once, in order — but those it handed on (`handed`: a colleague did them).
 */
function seenThrough(t: TestSession, plan: number, handed: readonly number[] = []): void {
  const p = t.session.state.procedure!;
  expect(p).toMatchObject({ closed: true, specimen: "extracted", unsafe: [], injuries: [] });
  expect(p.pauses.map((x) => x.achieved)).toEqual([true]);
  // every plan step of the stand-in's recorded once, in order (the extraction's port taken back first)
  const refs = standInRefs(t);
  expect(new Set(refs).size).toBe(refs.length);
  expect(refs.filter((r) => /^standin:\d+$/u.test(r))).toEqual(Array.from({ length: plan }, (_, k) => k).filter((k) => !handed.includes(k)).map((k) => `standin:${k}`));
  expect(new Set(p.refs).size).toBe(p.refs!.length);
}

/** A theatre session started in a place by the learner's own start. */
async function inPlace(start: Start, o: Parameters<typeof theatreSession>[0] = {}): Promise<TestSession> {
  const t = await theatreSession({ ...o, settingsPatch: { approvalMode: "bypass", ...(o.settingsPatch ?? {}) } });
  const r = await t.session.run({ type: "clinical_action", action: start });
  expect(msgsOf(r, "error")).toEqual([]);
  expect(t.session.state.seat).toBe(start.seat);
  return t;
}

describe("a place in the care team: refused where the stand-in could not work", () => {
  it("a clinical session refuses it — not in-world, with a facility or none — in both languages; the operating surgeon starts as always", async () => {
    const caseDef = placesCase(MINI);
    // the engine itself would take the place and join the team at its phase
    expect(reduce(caseDef, freshState(caseDef), { type: "start", seat: "first-assistant" }).rejected).toBeUndefined();
    const refusals = [
      ["en", "Action not permitted: the first assistant's place in the team needs in-world mode: the team works at the table with their own hands."],
      ["zh-CN", "操作不被允许：团队中的第一助手岗位需要实景模式：团队成员要在手术台旁亲手操作。"],
    ] as const;
    for (const [locale, refusal] of refusals) {
      const sessions = [await makeSession({ caseDef, settingsPatch: { locale } }), await theatreSession({ clinical: true, settingsPatch: { locale } })];
      for (const t of sessions) {
        const refused = await t.session.run({ type: "clinical_action", action: { type: "start", seat: "first-assistant" } });
        expect(msgsOf(refused, "error"), locale).toEqual([expect.objectContaining({ code: "not_embodied", message: refusal })]);
        // the same words asked of the session in each language (a front-end showing the refusal again after a switch)
        for (const [other, words] of refusals) expect(t.session.placeStartRefusal("first-assistant", other), other).toBe(words);
        expect(t.session.placeStartRefusal("first-assistant")).toBe(refusal);
        expect(msgsOf(refused, "clinical_event")).toEqual([]);
        expect(t.session.state.started).toBe(false);
        const started = await t.session.run({ type: "clinical_action", action: { type: "start", seat: "surgeon" } });
        expect(msgsOf(started, "error")).toEqual([]);
        expect(t.session.state.started).toBe(true);
        expect(t.session.state.seat).toBeUndefined();
        await t.session.close();
      }
    }
  });

  it("settings that would stop the stand-in refuse the place at the start — plan mode, a deny rule on operate, a practice scope without it — saying why", async () => {
    const cases = [
      [{ approvalMode: "plan" }, /plan mode/iu],
      [{ permissions: { deny: ["operate(clip)"] } }, /operate\(clip\)/u],
      [{ permissions: { deny: ["operate"] } }, /deny rule/iu],
      [{ practiceScope: "workup" }, /practice scope|scope/iu],
    ] as const;
    for (const [settingsPatch, why] of cases) {
      const t = await theatreSession({ settingsPatch: settingsPatch as Record<string, unknown> });
      const refused = await t.session.run({ type: "clinical_action", action: { type: "start", seat: "scrub-nurse" } });
      const error = msgsOf(refused, "error");
      expect(error, JSON.stringify(settingsPatch)).toEqual([expect.objectContaining({ code: "permission_denied", message: expect.stringContaining("while you hold the scrub nurse's place the stand-in surgeon operates, and this session's settings would stop them") })]);
      expect(error[0]!.message).toMatch(why);
      expect(t.session.state.started).toBe(false);
      await t.session.close();
    }
    // in Chinese — and the same words asked of the session in each language, the ladder's reason included
    const zh = await theatreSession({ settingsPatch: { locale: "zh-CN", approvalMode: "plan" } });
    const refused = await zh.session.run({ type: "clinical_action", action: { type: "start", seat: "first-assistant" } });
    const said = msgsOf(refused, "error")[0]!.message;
    expect(said).toMatch(/^操作不被允许：你担任第一助手岗位时由主刀同事主刀，而本会话的设置会阻止其操作（/u);
    expect(zh.session.placeStartRefusal("first-assistant")).toBe(said);
    expect(zh.session.placeStartRefusal("first-assistant", "zh-CN")).toBe(said);
    const en = zh.session.placeStartRefusal("first-assistant", "en");
    expect(en).toMatch(/^Action not permitted: while you hold the first assistant's place the stand-in surgeon operates, and this session's settings would stop them \(.*plan.*\)/isu);
    expect(en).not.toMatch(/\p{Script=Han}/u);
    await zh.session.close();
    // a deny rule on another tool leaves the place offered
    const other = await theatreSession({ settingsPatch: { permissions: { deny: ["intervene"] } } });
    expect(msgsOf(await other.session.run({ type: "clinical_action", action: { type: "start", seat: "scrub-nurse" } }), "error")).toEqual([]);
    expect(other.session.state.seat).toBe("scrub-nurse");
    await other.session.close();
  });

  it("the engine's own refusal is said in the learner's words alone — the place's member away, by name; a line-up by its name — its English stays in the event", async () => {
    for (const [locale, away, none, part] of [
      [
        "en",
        "Not possible: Chen Yu is not here in this encounter: the scrub nurse's place is not offered.",
        "Not possible: The case's own team has no second assistant: choose the line-up “Three surgeons” to take that place.",
        "Not possible: With the line-up “Three surgeons”, nothing in this operation is asked of the first assistant: choose the case's own team to take that place.",
      ],
      [
        "zh-CN",
        "无法执行：本次接诊中陈雨不在场：不提供洗手护士岗位。",
        "无法执行：病例原有团队中没有第二助手：选择团队配置“Three surgeons”才能担任该岗位。",
        "无法执行：团队配置“Three surgeons”下，本手术中没有需要第一助手做的事：选择病例原有团队才能担任该岗位。",
      ],
    ] as const) {
      const t = await theatreSession({ settingsPatch: { locale, approvalMode: "bypass" } });
      const refused = await t.session.run({ type: "clinical_action", action: { type: "start", seat: "scrub-nurse", team: "scrub-break" } });
      expect(msgsOf(refused, "warning").map((m) => m.message), locale).toEqual([away]);
      // the event keeps the engine's English and the reason
      expect(msgsOf(refused, "clinical_event").find((m) => m.event.type === "action.rejected")?.event).toMatchObject({ message: `"nurse-2" is absent in team scenario "scrub-break": the scrub-nurse place is not offered`, reason: { key: "place-away", params: { place: "scrub-nurse", who: "nurse-2" } } });
      expect(t.session.state.started).toBe(false);
      expect(msgsOf(await t.session.run({ type: "clinical_action", action: { type: "start", seat: "second-assistant" } }), "warning").map((m) => m.message), locale).toEqual([none]);
      expect(msgsOf(await t.session.run({ type: "clinical_action", action: { type: "start", seat: "first-assistant", lineup: "three-surgeons" } }), "warning").map((m) => m.message), locale).toEqual([part]);
      await t.session.close();
    }
  });
});

describe("a saved encounter in a place with no part in the operation, taken before the rule: resumed in its place", () => {
  it("the first assistant with three surgeons on three ports, recorded: replayed as it was taken — started, the place and the line-up kept, every action kept, nothing to migrate", async () => {
    const record: ClinicalAction[] = [
      { type: "start", seat: "first-assistant", lineup: "three-surgeons" },
      { type: "note", text: "camera ready", by: "learner" },
    ];
    // a new encounter in that place is refused (nothing is asked of the first assistant)
    const fresh = await theatreSession();
    expect(fresh.session.dispatch({ ...record[0]!, by: "system" }).rejected?.reason?.key).toBe("place-no-part");
    await fresh.session.close();
    // the save of one taken before (an engine that offered it): resumed, it goes on in that place
    const resumed = await theatreSession({ resume: { sessionId: "fa-three-surgeons", actions: record, messages: {}, dialogue: [] } } as never);
    expect(resumed.session.state).toMatchObject({ started: true, seat: "first-assistant", lineup: "three-surgeons" });
    expect(resumed.session.replayReport()?.issues ?? []).toEqual([]);
    const snapshot = resumed.session.snapshot();
    expect(snapshot.actions).toEqual(record);
    expect(snapshot.originalActions).toBeUndefined();
    // its actions found again by their ids (the accepted record replayed as a record)
    const startId = `act-${resumed.session.state.joined!.seq}`;
    expect(resumed.session.world() && clinicalActionFeedback(resumed.session.caseDef, snapshot.actions, startId)).toMatchObject({ actionId: startId, type: "start" });
    await resumed.session.close();
  });
});

describe("a saved encounter in a place resumed: the settings it would go on with", () => {
  it("settings that would stop the stand-in are said before the encounter goes on (standInRefusal), in both languages; none without a place or once the operation is closed", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant" });
    expect(t.session.standInRefusal()).toBeNull();
    const plan = { ...t.session.settings, approvalMode: "plan" as const };
    expect(t.session.standInRefusal(plan)).toMatch(/^Action not permitted: while you hold the first assistant's place the stand-in surgeon operates, and this session's settings would stop them \(.*plan.*\)\. Change the approval mode, the practice scope or the deny rules to go on with this encounter\.$/isu);
    expect(t.session.standInRefusal({ ...t.session.settings, practiceScope: "workup" })).toMatch(/^Action not permitted: /u);
    const snapshot = t.session.snapshot();
    await t.session.close();
    // once the operation is closed, nothing is left for the stand-in to do: no refusal
    const done = await inPlace({ type: "start", seat: "first-assistant" });
    operatorSteps(done, WHOLE_OPERATION);
    expect(done.session.state.procedure?.closed).toBe(true);
    expect(done.session.standInRefusal(plan)).toBeNull();
    await done.session.close();
    // the same save resumed in plan mode, in Chinese: said by the session itself
    const resumed = await theatreSession({ settingsPatch: { locale: "zh-CN", approvalMode: "plan" }, resume: { sessionId: snapshot.sessionId, actions: snapshot.actions, messages: snapshot.messages, dialogue: snapshot.dialogue }, embodied: { snapshot: snapshot.world!, team: snapshot.team! } } as never);
    expect(resumed.session.state.seat).toBe("first-assistant");
    expect(resumed.session.standInRefusal()).toMatch(/^操作不被允许：你担任第一助手岗位时由主刀同事主刀，而本会话的设置会阻止其操作（.*）。请调整审批模式、操作范围或拒绝规则后再继续这次接诊。$/u);
    // asked in English of the same session: the ladder's reason in English too
    const inEnglish = resumed.session.standInRefusal(undefined, "en");
    expect(inEnglish).toMatch(/^Action not permitted: while you hold the first assistant's place the stand-in surgeon operates, and this session's settings would stop them \(.*plan.*\)\. Change the approval mode, the practice scope or the deny rules to go on with this encounter\.$/isu);
    expect(inEnglish).not.toMatch(/\p{Script=Han}/u);
    await resumed.session.close();
    // without a place, plan mode is the learner's to choose
    const free = await theatreSession({ settingsPatch: { approvalMode: "plan" } });
    expect(free.session.standInRefusal()).toBeNull();
    await free.session.close();
  });
});

describe("each place sees the reference operation through, the learner playing it with their own actions", () => {
  it("the first assistant (two surgeons): the camera holder — takes the camera, aims it, closer and wider when asked; the port taken back for the extraction", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant" });
    const played = await play(t);
    seenThrough(t, WHOLE_OPERATION.length);
    // the learner's own steps: the camera taken, aimed, closer, wider — all the camera's, as the first assistant (doc-1)
    expect(played.steps[0]).toEqual({ op: "hand-over", port: "A", to: "doc-1" });
    expect(new Set(played.steps.map((s) => s.op))).toEqual(new Set(["hand-over", "aim", "zoom"]));
    const theirs = t.session.snapshot().actions.flatMap((a) => (a.type === "operate" && a.actor === "doc-1" ? [a.op.op] : []));
    expect(theirs).toEqual(played.steps.map((s) => s.op));
    // what they were asked, and the stand-in's call-outs
    expect(played.heard.filter((m) => m.kind === "request").map((m) => m.text.en)).toEqual([
      "The first assistant (you), take the camera, please.",
      "The first assistant (you), camera on the hepatocystic triangle, close up, please.",
      "The first assistant (you), wider, please.",
      "The first assistant (you), camera on the gallbladder bed, please.",
    ]);
    expect(played.heard.filter((m) => m.about.callout).map((m) => m.text.en)).toEqual(["Clipping the cystic duct.", "Clipping the cystic artery.", "Dividing the cystic duct.", "Dividing the cystic artery."]);
    expect(played.heard.some((m) => m.text.en === "I'll take port A.")).toBe(true);
    // nothing worked off the picture
    expect(t.session.state.procedure!.counters.offView).toBeUndefined();
    await t.session.close();
  });

  it("the second assistant (three surgeons): the camera holder — the reference's traction on the assist port is the simulated first assistant's, asked before it", async () => {
    const t = await inPlace({ type: "start", seat: "second-assistant", lineup: "three-surgeons" }, { caseDef: fourPortCase() });
    const played = await play(t);
    // plan step 4 (the fundus pulled through D) is the traction assistant's: never the stand-in's own
    seenThrough(t, FOUR_PORTS.length, [4]);
    expect(played.steps[0]).toEqual({ op: "hand-over", port: "A", to: "doc-2" });
    expect(new Set(played.steps.map((s) => s.op))).toEqual(new Set(["hand-over", "aim", "zoom"]));
    // the traction on the assist port: asked of the first assistant, read back, confirmed, held — by his own steps
    const said = t.session.team()!.state.messages;
    const traction = said.find((m) => m.about.field?.op === "traction")!;
    expect(traction).toMatchObject({ from: STAFF.standIn, to: STAFF.first, kind: "request", text: { en: "Dr Abe, please hold the grasper in port D, pulling the fundus cephalad." } });
    expect(said.filter((m) => m.thread === traction.thread).map((m) => [m.from, m.kind, m.text.en])).toEqual([
      [STAFF.standIn, "request", "Dr Abe, please hold the grasper in port D, pulling the fundus cephalad."],
      [STAFF.first, "readback", "The grasper in port D, pulling the fundus cephalad — confirm?"],
      [STAFF.standIn, "confirm", "Yes — go ahead."],
      [STAFF.first, "report", "Holding."],
    ]);
    // he took the port with the stand-in's grasper in it and set the traction up himself — the reference's own pull
    const his = t.session.snapshot().actions.flatMap((a) => (a.type === "operate" && a.actor === "doc-1" ? [a] : []));
    expect(his.slice(0, 2)).toMatchObject([
      { op: { op: "hand-over", port: "D", to: "doc-1" }, ref: expect.stringMatching(/^team\.task-\d+\.\d+$/u) },
      { op: FOUR_PORTS[4], ref: expect.stringMatching(/^team\.task-\d+\.\d+$/u) },
    ]);
    await t.session.close();
  });

  it("the first assistant (three surgeons): the traction assistant — asked for the reference's traction on the assist port before the stand-in's step: takes the port and sets the pull up", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant", lineup: "three-surgeons" }, { caseDef: fourPortCase() });
    const played = await play(t);
    seenThrough(t, FOUR_PORTS.length, [4]);
    // their own steps: the port with the stand-in's grasper in it, then the reference's pull — structure, way, force
    expect(played.steps).toEqual([
      { op: "hand-over", port: "D", to: "doc-1" },
      { op: "retract", port: "D", structure: "gallbladder-fundus", direction: ["cephalad"], force: "firm" },
    ]);
    expect(played.heard.filter((m) => m.kind === "request").map((m) => m.text.en)).toEqual(["The first assistant (you), please hold the grasper in port D, pulling the fundus cephalad."]);
    // the pull is theirs in the record, and the camera the simulated second assistant's
    expect(t.session.snapshot().actions.flatMap((a) => (a.type === "operate" && a.actor ? [[a.actor, a.op.op]] : [])).filter(([who]) => who === "doc-1")).toEqual([
      ["doc-1", "hand-over"],
      ["doc-1", "retract"],
    ]);
    expect(t.session.team()!.state.messages.some((m) => m.from === STAFF.second && m.text.en === "I have the camera.")).toBe(true);
    await t.session.close();
  });

  it("the scrub nurse: every instrument the stand-in puts in is asked for and passed by the learner first — never put in without the pass", async () => {
    const t = await inPlace({ type: "start", seat: "scrub-nurse" });
    const played = await play(t);
    seenThrough(t, WHOLE_OPERATION.length);
    const inserted = WHOLE_OPERATION.flatMap((op) => (op.op === "insert" ? [op.instrument] : []));
    // the learner passed exactly those, in that order, each asked for first ("Maryland dissector, please.")
    expect(played.steps).toEqual(inserted.map((instrument) => ({ op: "pass", instrument })));
    expect(played.heard.filter((m) => m.kind === "request" && m.about.field?.op === "pass").map((m) => m.about.field!.instrument)).toEqual(inserted);
    expect(played.heard.find((m) => m.about.field?.instrument === "maryland")!.text.en).toBe("The scrub nurse (you), Maryland dissector, please.");
    // every pass taken by the stand-in's insert: nothing left waiting
    expect(t.session.state.procedure!.passed).toBeUndefined();
    // the camera is the simulated first assistant's
    expect(t.session.team()!.state.messages.some((m) => m.from === STAFF.first && m.text.en === "I have the camera.")).toBe(true);
    await t.session.close();
  });

  it("the reference's own steps of the place's member are asked of the learner and waited for — the stand-in never takes them", async () => {
    // the reference has the first assistant take the camera after the scope goes in and aim it at the triangle
    const solution = [
      { type: "start" },
      { type: "set-phase", phase: "theatre" },
      ...WHOLE_OPERATION.slice(0, 3).map((op) => ({ type: "operate", op })),
      { type: "operate", actor: "doc-1", op: { op: "hand-over", port: "A", to: "doc-1" } },
      { type: "operate", actor: "doc-1", op: { op: "aim", port: "A", at: "hepatocystic-triangle" } },
      ...WHOLE_OPERATION.slice(3).map((op) => ({ type: "operate", op })),
      { type: "finish" },
    ];
    const t = await inPlace({ type: "start", seat: "first-assistant" }, { caseDef: theatreCase({ solution }) });
    const played = await play(t);
    expect(t.session.state.procedure).toMatchObject({ closed: true, specimen: "extracted", unsafe: [], injuries: [] });
    // the learner took the camera and aimed it at the triangle, as asked — their place's steps of the reference
    expect(played.steps.slice(0, 2)).toEqual([
      { op: "hand-over", port: "A", to: "doc-1" },
      { op: "aim", port: "A", at: "hepatocystic-triangle" },
    ]);
    expect(played.heard.filter((m) => m.kind === "request").map((m) => m.text.en).slice(0, 2)).toEqual(["The first assistant (you), take the camera, please.", "The first assistant (you), camera on the hepatocystic triangle, please."]);
    // the stand-in's own plan steps recorded once each, in order — never the place member's two (plan steps 3 and 4)
    const own = standInRefs(t).filter((r) => /^standin:\d+$/u.test(r));
    const plan = WHOLE_OPERATION.length + 2;
    expect(own).toEqual(Array.from({ length: plan }, (_, k) => k).filter((k) => k !== 3 && k !== 4).map((k) => `standin:${k}`));
    await t.session.close();
  });

  it("the first assistant with the scrub nurse on a break: no pass is needed; the relief scrub nurse brings what the stand-in needs", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant", team: "scrub-break" });
    // the stand-in needs a swab: the team sees to it — the circulating nurse calls the relief scrub nurse in
    const need = await t.session.run({ type: "team", action: "need", item: "test-swab" });
    expect(msgsOf(need, "error")).toEqual([]);
    await play(t);
    seenThrough(t, WHOLE_OPERATION.length);
    expect(t.session.state.procedure!.passed).toBeUndefined();
    const handed = t.session.team()!.state.receipts.find((r) => r.operation === "hand_over" && r.outcome === "completed");
    expect(handed).toMatchObject({ actor: STAFF.relief, recipient: STAFF.standIn });
    await t.session.close();
  });
});

/**
 * An insufflator whose gas controls are the operation's own pneumoperitoneum (an `operate` effect), ready in the theatre;
 * `requires`: what its gas controls ask of where the body stands (the pack's are worked at the table: `patientWithin`
 * 1.4 m, a little closer than the operating range).
 */
function insufflatorWorld(requires: Record<string, unknown>[] = []): Pick<Parameters<typeof theatreSession>[0] & object, "facility" | "catalogs"> {
  const L = (en: string, zh: string) => ({ en, "zh-CN": zh });
  const r = parseCatalog({
    schema: "clinicalcraft/equipment-catalog@1",
    id: "places-insufflator",
    name: L("Insufflator", "气腹机"),
    equipment: [
      {
        id: "test-insufflator",
        name: L("Insufflator", "气腹机"),
        category: "surgery",
        description: L("An insufflator", "气腹机"),
        footprint: { w: 0.4, d: 0.4, h: 1 },
        solid: false,
        parts: [{ m: "white", p: [0, 0.5, 0], s: [0.4, 1, 0.4] }],
        interaction: { kind: "device" },
        behavior: {
          initial: "ready",
          states: { ready: { name: L("ready", "待机") }, insufflating: { name: L("insufflating", "充气中") } },
          operations: {
            start_insufflation: { name: L("Start insufflation", "开始充气"), from: ["ready"], to: "insufflating", requires, clinical: { tool: "operate", select: "item", item: "insufflate" } },
            stop_insufflation: { name: L("Stop and desufflate", "停止并放气"), from: ["insufflating"], to: "ready", requires, clinical: { tool: "operate", select: "item", item: "desufflate" } },
          },
        },
      },
    ],
  });
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  const facility = theatreFacility();
  facility.placements.push({ id: "t-insufflator", type: "test-insufflator", x: -23.1, z: -10.3, y: 0, rot: 0, room: THEATRE });
  return { facility, catalogs: [...catalogs(), theatreCatalog(), r.value] };
}

/** A gas-only insufflator in the theatre (the pneumoperitoneum's supply: `insufflator`), in service. */
function gasWorld(): Pick<Parameters<typeof theatreSession>[0] & object, "facility" | "catalogs"> {
  const L = (en: string, zh: string) => ({ en, "zh-CN": zh });
  const r = parseCatalog({
    schema: "clinicalcraft/equipment-catalog@1",
    id: "places-gas",
    name: L("Gas", "气体"),
    equipment: [{ id: "test-gas", name: L("Insufflator", "气腹机"), category: "surgery", description: L("A stand-alone insufflator", "独立气腹机"), capabilities: ["insufflator"], footprint: { w: 0.4, d: 0.4, h: 0.4 }, solid: false, parts: [{ m: "white", p: [0, 0.2, 0], s: [0.4, 0.4, 0.4] }], interaction: { kind: "device" } }],
  });
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  const facility = theatreFacility();
  facility.placements.push({ id: "p-gas", type: "test-gas", x: -23.1, z: -10.3, y: 0, rot: 0, room: THEATRE });
  return { facility, catalogs: [...catalogs(), theatreCatalog(), r.value] };
}

describe("the stand-in through a fault in the middle of the operation", () => {
  it("the gas lost: it waits and says so — never three refusals and the end —; the gas back, it insufflates again and carries on to the close", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant" }, gasWorld());
    await play(t, { until: (x) => standInRefs(x).includes("standin:7") });
    const w = t.session.world()!;
    w.setAvailability("eq:p-gas", false);
    // the staff's own round sees the insufflator gone: the abdomen let down
    await t.session.run({ type: "staff_step" });
    expect(t.session.state.procedure).toMatchObject({ insufflated: false });
    const waited = await play(t, { rounds: 12 });
    expect(waited.heard.map((m) => m.text.en)).toContain("No CO₂ — I'm waiting for the insufflator.");
    expect(waited.heard.some((m) => /can't go on/u.test(m.text.en))).toBe(false);
    expect(standInRefs(t).filter((r) => /^standin:\d+$/u.test(r)).at(-1)).toBe("standin:7");
    // back in service: the record follows on the staff's round, and the stand-in insufflates again before its next step
    w.setAvailability("eq:p-gas", true);
    await t.session.run({ type: "staff_step" });
    await play(t);
    seenThrough(t, WHOLE_OPERATION.length);
    expect(standInRefs(t)).toContain("standin:8:insufflate:1");
    await t.session.close();
  });

  it("the scope taken out by the camera holder: the stand-in asks them to put it back — never three refusals and the end — and carries on", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant" });
    await play(t, { until: (x) => standInRefs(x).includes("standin:8") });
    // the learner, holding the camera, takes the scope out (their own step, as the first assistant)
    const out = await t.session.run({ type: "clinical_action", action: { type: "operate", op: { op: "withdraw", port: "A" } } });
    expect(msgsOf(out, "error")).toEqual([]);
    const played = await play(t);
    seenThrough(t, WHOLE_OPERATION.length);
    // asked to put it back ("take the camera"), and they did: the scope into the empty camera port
    expect(played.steps).toContainEqual({ op: "insert", port: "A", instrument: "laparoscope" });
    expect(played.heard.some((m) => /can't go on/u.test(m.text.en))).toBe(false);
    await t.session.close();
  });
});

describe("the stand-in uses the devices as the demonstration does", () => {
  it("insufflation through the device that offers it — the stand-in's own body and the world's operation, recorded as its plan step; the device shows it", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant" }, insufflatorWorld());
    await t.session.run({ type: "team", action: "surgeon", surgeon: "simulated" });
    const ran = await t.session.run({ type: "team", action: "run", rounds: 12 });
    expect(msgsOf(ran, "error")).toEqual([]);
    const w = t.session.world()!;
    expect(w.stateOf("eq:t-insufflator")).toBe("insufflating");
    expect(t.session.state.procedure).toMatchObject({ insufflated: true, pressure: 12 });
    // its plan step 1, recorded once, by the device's operate effect under the team's caller
    expect(standInRefs(t).slice(0, 2)).toEqual(["standin:0", "standin:1"]);
    const insufflation = t.session.snapshot().actions.find((a) => a.type === "operate" && a.op.op === "insufflate");
    expect(insufflation).toMatchObject({ ref: "standin:1", by: "agent" });
    expect(insufflation).not.toHaveProperty("actor");
    const device = msgsOf(ran, "world_action_result").find((m) => m.result.status === "completed" && /^team\.task-\d+\.\d+$/u.test(m.result.actionId) && m.result.events.some((e) => e.type === "entity.state"));
    expect(device).toBeDefined();
    expect(msgsOf(ran, "tool_call_begin").filter((m) => m.tool === "operate" && (m.args as { op?: string }).op === "insufflate").map((m) => m.agent)).toEqual(["team"]);
    await t.session.close();
  });

  it("a device worked closer to the patient than the stand-in stands at the table: it walks once to where the world's check of it passes, insufflates at the first attempt, then goes back to its post — turned to the patient there as at the device", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant" }, insufflatorWorld([{ patientWithin: 1 }]));
    const w = t.session.world()!;
    const patient = () => w.find(STAFF.standIn, { kind: ["patient"] })[0]!;
    const fromPatient = () => patient().distance;
    const post = { ...w.actor(STAFF.standIn)!.pose };
    expect(fromPatient()).toBeGreaterThan(1);
    // at its post the stand-in faces the patient (the world's bearing from its heading: straight ahead)
    expect(Math.abs(patient().bearing)).toBeLessThan(1);
    await t.session.run({ type: "team", action: "surgeon", surgeon: "simulated" });
    const ran = await t.session.run({ type: "team", action: "run", rounds: 12 });
    expect(msgsOf(ran, "error")).toEqual([]);
    expect(w.stateOf("eq:t-insufflator")).toBe("insufflating");
    expect(standInRefs(t).slice(0, 2)).toEqual(["standin:0", "standin:1"]);
    // its own receipts: one walk to the insufflator's operation, then the gas — never a refusal and a second walk —,
    // then back to where it stood at the table before its next step
    const mine = t.session.team()!.state.receipts.filter((r) => r.actor === STAFF.standIn);
    const gas = mine.findIndex((r) => r.operation === "start_insufflation");
    expect(mine.filter((r) => r.operation === "start_insufflation").map((r) => r.outcome)).toEqual(["completed"]);
    expect(mine[gas - 1]).toMatchObject({ operation: "navigate", outcome: "completed" });
    expect(mine[gas + 1]).toMatchObject({ operation: "navigate", outcome: "completed" });
    expect(mine.filter((r) => r.outcome !== "completed")).toEqual([]);
    const result = (i: number) => msgsOf(ran, "world_action_result").find((m) => m.result.actionId === mine[i]!.id)!.result;
    const walk = (i: number) => result(i).navigation;
    // where a walk left the stand-in, turned as the world turned it
    const arrived = (i: number) => result(i).events.flatMap((e) => (e.type === "actor.moved" && e.actorId === STAFF.standIn ? [e.to] : [])).at(-1)!;
    // (the gas at the first attempt: the walk ended within the metre its check asks for)
    expect(walk(gas - 1)?.goal).toEqual({ kind: "interact", id: "eq:t-insufflator", operation: "start_insufflation" });
    // at the device's spot, turned to the patient (what placed the spot: the operation's `patientWithin`)
    const there = arrived(gas - 1);
    const at = w.entity(patient().id)!.position;
    expect(there.yaw).toBeCloseTo(yawTowards(there, at), 9);
    // back at the post as it stood there: the walk back carries its heading, and it faces the patient again
    expect(walk(gas + 1)?.goal).toEqual({ kind: "point", level: post.level, x: post.x, z: post.z, yaw: post.yaw });
    expect(arrived(gas + 1)).toMatchObject({ level: post.level, x: post.x, z: post.z, yaw: post.yaw });
    expect(w.actor(STAFF.standIn)!.pose).toMatchObject({ level: post.level, x: post.x, z: post.z, yaw: post.yaw });
    expect(Math.abs(patient().bearing)).toBeLessThan(1);
    expect(fromPatient()).toBeGreaterThan(1);
    // the operation went on from the post: its next step after the gas recorded
    expect(standInRefs(t)).toContain("standin:2");
    expect(t.session.team()!.state.tasks.find((x) => x.kind === "operate")?.post).toBeUndefined();
    await t.session.close();
  });
});

describe("the stand-in's steps exactly once across a resume in the middle of a team run", () => {
  /** A place in observer mode (the team plays the learner's part too), its team run cut once the stand-in has done step `cut`. */
  async function cutRun(cut: string): Promise<{ t: TestSession; transcript: MemoryTranscript; items: MemoryTranscript["items"]; snapshot: ReturnType<TestSession["session"]["snapshot"]> }> {
    const transcript = new MemoryTranscript();
    const t = await inPlace({ type: "start", seat: "first-assistant" }, { transcript });
    await t.session.run({ type: "team", action: "surgeon", surgeon: "simulated" });
    let items: MemoryTranscript["items"] | null = null;
    let snapshot: ReturnType<TestSession["session"]["snapshot"]> | null = null;
    const off = t.session.subscribe(() => {
      if (items || !t.session.state.procedure?.refs?.includes(cut)) return;
      items = structuredClone(transcript.items);
      snapshot = JSON.parse(JSON.stringify(t.session.snapshot()));
    });
    await t.session.run({ type: "team", action: "run", rounds: 200 });
    off();
    expect(items, "cut in the middle of the run").not.toBeNull();
    return { t, transcript, items: items!, snapshot: snapshot! };
  }

  it("resumed from the transcript and from a session snapshot: no step of the stand-in's repeated or skipped", async () => {
    const { t, items, snapshot } = await cutRun("standin:22");
    seenThrough(t, WHOLE_OPERATION.length);
    const whole = standInRefs(t);
    await t.session.close();
    // the transcript: the team's last record is older than the field's (a team item is written when a run ends)
    const replayed = replayTranscript(items);
    expect(replayed.team?.state.round ?? 0).toBeLessThan(snapshot.team!.state.round);
    for (const [from, resume] of [
      ["transcript", { resume: { sessionId: snapshot.sessionId, actions: replayed.actions, messages: replayed.messages, dialogue: replayed.dialogue }, embodied: { snapshot: replayed.world!, ...(replayed.team ? { team: replayed.team } : {}) } }],
      ["snapshot", { resume: { sessionId: snapshot.sessionId, actions: snapshot.actions, messages: snapshot.messages, dialogue: snapshot.dialogue }, embodied: { snapshot: snapshot.world!, team: snapshot.team! } }],
    ] as const) {
      const r = await theatreSession({ ...(resume as object), settingsPatch: { approvalMode: "bypass" } } as never);
      expect(standInRefs(r), from).toEqual(whole.slice(0, whole.indexOf("standin:22") + 1));
      // observing as before the cut (the transcript's team, older, may still have the learner playing: observe again)
      await r.session.run({ type: "team", action: "surgeon", surgeon: "simulated" });
      const ran: AgentEvent[] = await r.session.run({ type: "team", action: "run", rounds: 200 });
      expect(msgsOf(ran, "error"), from).toEqual([]);
      seenThrough(r, WHOLE_OPERATION.length);
      expect(standInRefs(r), from).toEqual(whole);
      // the team never took a lost task's acts for a new one's
      const receipts = r.session.team()!.state.receipts.map((x) => x.id);
      expect(new Set(receipts).size, from).toBe(receipts.length);
      await r.session.close();
    }
  });
});

describe("a resume in learner mode, the team's record older than the field's", () => {
  it("the scrub nurse's place, cut just after the stand-in put in what the learner passed: no second pass waited for, no step repeated", async () => {
    const transcript = new MemoryTranscript();
    const t = await inPlace({ type: "start", seat: "scrub-nurse" }, { transcript });
    let items: MemoryTranscript["items"] | null = null;
    const off = t.session.subscribe(() => {
      if (items || !t.session.state.procedure?.refs?.includes("standin:4")) return;
      items = structuredClone(transcript.items);
    });
    await play(t, { until: () => items !== null });
    off();
    await t.session.close();
    expect(items, "cut after the Maryland went in").not.toBeNull();
    const replayed = replayTranscript(items!);
    // the transcript's team still waits for the Maryland: its last record is from before the pass was taken
    const open = replayed.team!.state.tasks.find((x) => x.kind === "operate")?.request;
    expect(open).toMatchObject({ key: "pass:standin:4", confirmed: true });
    const r = await theatreSession({ resume: { sessionId: "places-resume", actions: replayed.actions, messages: replayed.messages, dialogue: replayed.dialogue }, embodied: { snapshot: replayed.world!, team: replayed.team! }, settingsPatch: { approvalMode: "bypass" } } as never);
    expect(standInRefs(r)).toContain("standin:4");
    const played = await play(r);
    seenThrough(r, WHOLE_OPERATION.length);
    // the Maryland was passed once — before the cut — and nothing is left waiting
    expect(played.steps.filter((x) => x.op === "pass" && x.instrument === "maryland")).toEqual([]);
    expect(r.session.state.procedure!.passed).toBeUndefined();
    await r.session.close();
  });
});

describe("the settings while a place is held", () => {
  it("a change that would stop the stand-in is refused, saying why, in both languages — the mode stays; one that would not is taken", async () => {
    for (const [locale, refusal] of [
      ["en", /^While you hold the first assistant's place the stand-in surgeon operates, and this change would stop them \(.*plan.*\): the approval mode and the practice scope stay as they were\.$/isu],
      ["zh-CN", /^你担任第一助手岗位时由主刀同事主刀，而这项更改会阻止其操作（.*）：审批模式和操作范围保持不变。$/u],
    ] as const) {
      const t = await inPlace({ type: "start", seat: "first-assistant" }, { settingsPatch: { locale } });
      const refused = await t.session.run({ type: "configure", patch: { approvalMode: "plan" } });
      expect(msgsOf(refused, "error"), locale).toEqual([expect.objectContaining({ code: "permission_denied", message: expect.stringMatching(refusal) })]);
      expect(msgsOf(refused, "config_changed")[0]!.patch).not.toHaveProperty("approvalMode");
      expect(t.session.settings.approvalMode).toBe("bypass");
      const scope = await t.session.run({ type: "configure", patch: { practiceScope: "workup" } });
      expect(msgsOf(scope, "error"), locale).toEqual([expect.objectContaining({ code: "permission_denied" })]);
      expect(t.session.settings.practiceScope).toBe("full");
      // strict mode asks — the call-out — but stops nothing: taken
      expect(msgsOf(await t.session.run({ type: "configure", patch: { approvalMode: "strict" } }), "error")).toEqual([]);
      expect(t.session.settings.approvalMode).toBe("strict");
      await t.session.close();
    }
    // without a place, plan mode is the learner's to choose
    const free = await theatreSession();
    expect(msgsOf(await free.session.run({ type: "configure", patch: { approvalMode: "plan" } }), "error")).toEqual([]);
    expect(free.session.settings.approvalMode).toBe("plan");
    await free.session.close();
  });
});

describe("the call-out the learner stops", () => {
  it("a denied clip stops the stand-in — it looks, asks what the learner sees, and waits — until the learner says go on; then it calls it out again and completes", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant" }, { settingsPatch: { approvalMode: "default" } });
    const answers: string[] = [];
    t.session.subscribe((e) => {
      if (e.msg.type !== "approval_request") return;
      const decision = e.msg.callout === "Clipping the cystic duct." && !answers.includes("denied") ? "denied" : "approved";
      answers.push(decision);
      expect(e.msg).toMatchObject({ agent: "team", actorId: STAFF.standIn, tool: "operate" });
      t.session.submit({ type: "approval_response", requestId: e.msg.requestId, decision });
    });
    let stops = 0;
    let waited = 0;
    await play(t, {
      onStop: async (m) => {
        stops++;
        expect(m).toMatchObject({ from: STAFF.standIn, kind: "request", text: { en: "Stopped — tell me what you see.", "zh-CN": "停下了——告诉我你看到了什么。" }, about: { callout: { op: "clip", handle: "T2" } } });
        // stopped: no clip, however long the team works, until the learner says so
        for (let i = 0; i < 6; i++) await t.session.run({ type: "team", action: "step" });
        waited = t.session.state.procedure!.clips["cystic-duct"] ?? 0;
        const r = await t.session.run({ type: "team", action: "reply", message: m.id, kind: "confirm", text: "The clips are on the cystic duct, clear of the common duct: go on." });
        expect(msgsOf(r, "error")).toEqual([]);
      },
    });
    expect(stops).toBe(1);
    expect(waited).toBe(0);
    seenThrough(t, WHOLE_OPERATION.length);
    expect(t.session.state.procedure!.clips).toEqual({ "cystic-duct": 3, "cystic-artery": 2 });
    // asked for each critical step, the clip twice (stopped, then let go on)
    expect(answers).toEqual(["denied", "approved", "approved", "approved", "approved"]);
    // it looked at the field after the stop, with its own body, through the team's caller
    expect(t.session.team()!.state.receipts.filter((r) => r.operation === "observe_field").map((r) => [r.actor, r.outcome])).toEqual([[STAFF.standIn, "completed"]]);
    // its receipt of the stopped clip says the learner stopped it (the team window's "could not: clip (you stopped it)")
    const refused = t.session.team()!.state.receipts.filter((r) => r.operation === "operate" && r.outcome !== "completed");
    expect(refused.map((r) => ({ step: r.step, code: r.code, byLearner: r.byLearner }))).toEqual([{ step: "clip", code: "DENIED", byLearner: true }]);
    expect(t.session.team()!.state.receipts.filter((r) => r.outcome === "completed").some((r) => "byLearner" in r || "reason" in r)).toBe(false);
    await t.session.close();
  });
});

describe("the team's own pace while the stand-in waits on the learner", () => {
  it("auto pace: an act of the learner takes no round while their answer is owed — a colleague busy meanwhile —, their read-back lands on the open request, and their own act that does what was asked lets the stand-in see it and go on", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant", team: "scrub-break" });
    const team = () => t.session.team()!;
    // a colleague kept busy: the relief scrub nurse called in to bring a swab to the anaesthetist
    const need = await t.session.run({ type: "team", action: "need", item: "test-swab", for: "anaes-1" });
    expect(msgsOf(need, "error")).toEqual([]);
    const asked = () => team().state.messages.filter((m) => m.from === STAFF.standIn && m.to === PRIMARY_ACTOR && m.kind === "request");
    for (let i = 0; i < 40 && asked().length === 0; i++) await t.session.run({ type: "team", action: "step" });
    expect(asked().map((m) => m.text.en)).toEqual(["The first assistant (you), take the camera, please."]);
    const delivering = () => team().state.tasks.some((x) => x.owner === STAFF.relief && x.kind === "deliver" && !["done", "declined", "escalated"].includes(x.status));
    expect(delivering()).toBe(true);
    const round = team().state.round;
    // acts of the learner while it is theirs to answer (`/team run` held by `runHeld`, then the team's run after the
    // act): no round — the request neither said again nor given up, the colleague's errand waiting with it
    for (let i = 0; i < 4; i++) {
      const r = await t.session.run({ type: "slash_command", name: "team", args: "run" });
      expect(msgsOf(r, "error")).toEqual([]);
    }
    expect(team().state.round).toBe(round);
    expect(asked()).toHaveLength(1);
    expect(team().state.messages.filter((m) => m.from === STAFF.standIn && m.kind === "decline")).toEqual([]);
    // their read-back lands on the open request, which the stand-in confirms in its next round
    const readBack = await t.session.run({ type: "team", action: "reply", message: asked()[0]!.id, kind: "readback" });
    expect(msgsOf(readBack, "error")).toEqual([]);
    await t.session.run({ type: "team", action: "step" });
    const confirmed = team().state.messages.filter((m) => m.thread === asked()[0]!.thread).map((m) => [m.from, m.kind]);
    expect(confirmed).toEqual([
      [STAFF.standIn, "request"],
      [PRIMARY_ACTOR, "readback"],
      [STAFF.standIn, "confirm"],
    ]);
    // the confirmation waits for their act: still held
    const held = team().state.round;
    await t.session.run({ type: "slash_command", name: "team", args: "status" });
    expect(team().state.round).toBe(held);
    // their own act that does what was asked runs the team's round: the stand-in sees the camera in their hands, the
    // request over — done, not given up — and goes on (no report needed)
    const took = await t.session.run({ type: "clinical_action", action: { type: "operate", op: { op: "hand-over", port: "A", to: "doc-1" } } });
    expect(msgsOf(took, "error")).toEqual([]);
    expect(team().state.round).toBeGreaterThan(held);
    const operate = team().state.tasks.find((x) => x.kind === "operate" && x.owner === STAFF.standIn)!;
    expect(operate.request?.key ?? "").not.toMatch(/^camera:/u);
    expect(operate.requested).toEqual(expect.arrayContaining([expect.stringMatching(/^camera:/u)]));
    expect(operate.undone ?? []).toEqual([]);
    // the colleague's errand goes on with the team, and the operation is seen through
    await play(t);
    seenThrough(t, WHOLE_OPERATION.length);
    expect(team().state.receipts.some((r) => r.operation === "hand_over" && r.outcome === "completed" && r.actor === STAFF.relief && r.recipient === STAFF.anaesthetist)).toBe(true);
    await t.session.close();
  });
});

/** The reference with port B handed on once its traction is set up: the traction assistant holds the infundibulum from then on. */
const B_HANDED: readonly ProcedureOp[] = [...WHOLE_OPERATION.slice(0, 6), { op: "hand-over", port: "B", to: "doc-1" }, ...WHOLE_OPERATION.slice(6)];
const bHandedCase = () => theatreCase({ solution: [{ type: "start" }, { type: "set-phase", phase: "theatre" }, ...B_HANDED.map((op) => ({ type: "operate", op })), { type: "finish" }] });

/**
 * The learner's own withdrawal from a port they hold, as their place: the field as the step left it (its own snapshot —
 * in auto pace the team's round follows their act in the same run).
 */
async function withdrawn(t: TestSession, port: string): Promise<NonNullable<SessionState["procedure"]>> {
  const out = await t.session.run({ type: "clinical_action", action: { type: "operate", op: { op: "withdraw", port } } });
  expect(msgsOf(out, "error")).toEqual([]);
  const step = out.findIndex((e) => e.msg.type === "clinical_event" && e.msg.event.type === "procedure.step" && e.msg.event.op === "withdraw");
  expect(step).toBeGreaterThan(-1);
  const snapshot = out.slice(step).map((e) => e.msg).find((m) => m.type === "state_snapshot");
  return (snapshot as Extract<AgentEvent["msg"], { type: "state_snapshot" }>).state.procedure!;
}

describe("the exposure the safety pause needs", () => {
  it("the first assistant holding port B's traction leaves the table just before the pause: the stand-in pulls it again first — the view documented is the view it has, no clip without it", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant", lineup: "three-surgeons" }, { caseDef: bHandedCase() });
    // plan step 20 is the pause (19: the cystic artery named): the learner plays their place up to it
    const pause = B_HANDED.findIndex((op) => op.op === "safety-pause");
    expect(pause).toBe(20);
    const played = await play(t, { until: (x) => (x.session.state.procedure?.refs ?? []).includes(`standin:${pause - 1}`) });
    expect(played.heard.filter((m) => m.kind === "request").map((m) => m.text.en)).toContainEqual(expect.stringMatching(/^The first assistant \(you\), please hold the grasper in port B, pulling the infundibulum /u));
    const p = () => t.session.state.procedure!;
    expect(p().ports.find((x) => x.site === "B")?.holder).toBe("doc-1");
    expect(p().pauses).toEqual([]);
    // they leave the table: the staff's round lets go of what they held — the traction gone
    sendToScrubRoom(t);
    await t.session.run({ type: "staff_step" });
    expect(p().ports.find((x) => x.site === "B")?.holder).toBeUndefined();
    expect(Object.keys(p().retractions)).toEqual([]);
    // the team goes on without them: the stand-in pulls the infundibulum again itself before the pause
    for (let i = 0; i < 400 && !p().closed; i++) await t.session.run({ type: "team", action: "step" });
    // the view documented is real, and nothing irreversible was done without it
    expect(p().pauses.map((x) => x.achieved)).toEqual([true]);
    expect(p()).toMatchObject({ closed: true, specimen: "extracted", unsafe: [], injuries: [] });
    const refs = standInRefs(t);
    expect(refs.indexOf(`standin:${pause}:retract:1`)).toBeGreaterThan(-1);
    expect(refs.indexOf(`standin:${pause}:retract:1`)).toBeLessThan(refs.indexOf(`standin:${pause}`));
    await t.session.close();
  });

  it("the first assistant takes the grasper out of port B just before the pause: the stand-in puts its own back and pulls again first — the pause achieved, never a dead end on the empty port", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant", lineup: "three-surgeons" }, { caseDef: bHandedCase() });
    const pause = B_HANDED.findIndex((op) => op.op === "safety-pause");
    await play(t, { until: (x) => (x.session.state.procedure?.refs ?? []).includes(`standin:${pause - 1}`) });
    const p = () => t.session.state.procedure!;
    expect(p().ports.find((x) => x.site === "B")).toMatchObject({ instrument: "grasper", holder: "doc-1" });
    // the learner, holding B, takes the grasper out: the port empty, the traction gone (the field as their step left it,
    // before the team's round that follows their act)
    const out = await withdrawn(t, "B");
    expect(out.ports.find((x) => x.site === "B")).toMatchObject({ instrument: null });
    expect(Object.keys(out.retractions)).toEqual([]);
    // the stand-in's grasper back into B, the infundibulum pulled again, then the pause — and on to the close
    await play(t);
    expect(p().pauses.map((x) => x.achieved)).toEqual([true]);
    expect(p()).toMatchObject({ closed: true, specimen: "extracted", unsafe: [], injuries: [] });
    const refs = standInRefs(t);
    const order = [`standin:${pause}:insert:1`, `standin:${pause}:retract:1`, `standin:${pause}`].map((r) => refs.indexOf(r));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(t.session.team()!.state.messages.filter((m) => m.kind === "escalate")).toEqual([]);
    await t.session.close();
  });

  it("…or between two dissections of the gallbladder bed, the port taken from the stand-in first: the grasper put back and the infundibulum pulled before the next — never the bed dissected with the tissue slack", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant", lineup: "three-surgeons" }, { caseDef: bHandedCase() });
    const bed = B_HANDED.findIndex((op) => op.op === "dissect" && op.region === "gallbladder-bed");
    expect(bed).toBeGreaterThan(B_HANDED.findIndex((op) => op.op === "safety-pause"));
    // the bed's first dissection done: B the stand-in's again (its traction anterior and cephalad, the plan step before)
    await play(t, { until: (x) => (x.session.state.procedure?.refs ?? []).includes(`standin:${bed}`) });
    const p = () => t.session.state.procedure!;
    expect(p().ports.find((x) => x.site === "B")?.holder).toBeUndefined();
    // the learner takes B from the stand-in (the traction kept: the bed dissected once more meanwhile), then takes the
    // grasper out: the port empty, the traction gone
    const took = await t.session.run({ type: "clinical_action", action: { type: "operate", op: { op: "hand-over", port: "B", to: "doc-1" } } });
    expect(msgsOf(took, "error")).toEqual([]);
    expect(Object.keys((await withdrawn(t, "B")).retractions)).toEqual([]);
    const next = Math.max(...standInRefs(t).filter((r) => /^standin:\d+$/u.test(r)).map((r) => Number(r.slice("standin:".length)))) + 1;
    expect(B_HANDED[next]).toMatchObject({ op: "dissect", region: "gallbladder-bed" });
    // the stand-in's grasper back into B and the infundibulum pulled before that dissection — and on to the close
    await play(t);
    expect(p()).toMatchObject({ closed: true, specimen: "extracted", unsafe: [], injuries: [] });
    const refs = standInRefs(t);
    const order = [`standin:${next}:insert:1`, `standin:${next}:retract:1`, `standin:${next}`].map((r) => refs.indexOf(r));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    await t.session.close();
  });
});

describe("the scrub nurse's place played by its own policy: an item out of its first view", () => {
  it("asked for a swab kept on a far side of the theatre, out of sight from the table: read back, looked for there — the world's rules lead the walk —, found and handed over; never declined at once", async () => {
    const team = { ...structuredClone(LAP_CHOLE_TEAM), room: THEATRE, scenarios: [...structuredClone(LAP_CHOLE_TEAM.scenarios), { id: "swab-needed", name: { en: "A swab for the anaesthetist", "zh-CN": "麻醉医生要纱布" }, summary: { en: "The anaesthetist needs a swab.", "zh-CN": "麻醉医生需要一块纱布。" }, provenance: "authored", needs: [{ id: "swab", item: "test-swab", for: "anaes-1", name: { en: "swab", "zh-CN": "纱布" } }], expect: { delivered: true } }] };
    // the swab kept far from the table, behind the learner's first view
    const facility = theatreFacility();
    Object.assign(facility.placements.find((p) => p.id === "t-swab")!, { x: -31, z: -5 });
    const t = await inPlace({ type: "start", seat: "scrub-nurse", team: "swab-needed" } as Start, { caseDef: theatreCase({ team }), facility } as never);
    const w = t.session.world()!;
    expect(w.canSee(PRIMARY_ACTOR, SWAB)).toBe(false);
    expect(w.whereabouts(PRIMARY_ACTOR, SWAB)).toMatchObject({ kind: "usual", room: THEATRE, inSight: false });
    await t.session.run({ type: "team", action: "surgeon", surgeon: "simulated" });
    await t.session.run({ type: "team", action: "run", rounds: 40 });
    const st = t.session.team()!.state;
    const said = st.messages.filter((m) => m.about.item === "test-swab").map((m) => [m.from, m.kind]);
    expect(said).toEqual(expect.arrayContaining([[PRIMARY_ACTOR, "readback"], [PRIMARY_ACTOR, "report"]]));
    expect(said).not.toContainEqual([PRIMARY_ACTOR, "decline"]);
    // looked for once where it is kept, then taken there and handed over
    expect(st.tasks.find((x) => x.kind === "deliver")).toMatchObject({ status: "done", looked: [SWAB] });
    expect(w.actor(STAFF.anaesthetist)!.holding).toEqual([SWAB]);
    await t.session.close();
  });
});

/** The theatre case whose team counts the theatre's swabs once the specimen is out (the instrument table searched), with `scenarios` besides its own. */
function countCase(scenarios: unknown[] = []) {
  const count = { item: "test-swab", name: { en: "swabs", "zh-CN": "纱布" }, when: { procedure: { specimen: "extracted" } }, searchPlaces: ["or-instrument-table"] };
  return theatreCase({ team: { ...structuredClone(LAP_CHOLE_TEAM), room: THEATRE, count, scenarios: [...structuredClone(LAP_CHOLE_TEAM.scenarios), ...scenarios] } });
}

/** A scenario of the count case (`extra`: who is away, what is moved). */
const countScenario = (id: string, extra: Record<string, unknown>) => ({ id, name: { en: id, "zh-CN": id }, summary: { en: id, "zh-CN": id }, provenance: "authored", ...extra });

/** The theatre's swab gone from the room before the count (hidden beside the scrub room's glove dispenser). */
const SWAB_GONE = countScenario("swab-gone", { items: [{ placement: "t-swab", beside: "scrub-gloves", concealed: true }] });

/** An RF wand in the theatre — handheld; its scan, held within reach of the patient, the count's (`surgical_count` `scan`). */
function wandWorld(): Pick<Parameters<typeof theatreSession>[0] & object, "facility" | "catalogs"> {
  const L = (en: string, zh: string) => ({ en, "zh-CN": zh });
  const r = parseCatalog({
    schema: "clinicalcraft/equipment-catalog@1",
    id: "places-rf-wand",
    name: L("RF wand", "RF 检测棒"),
    equipment: [
      {
        id: "test-rf-wand",
        name: L("RF wand", "RF 检测棒"),
        category: "surgery",
        description: L("A wand that detects a retained swab", "检测体内遗留纱布的检测棒"),
        footprint: { w: 0.36, d: 0.08, h: 0.06 },
        solid: false,
        parts: [{ m: "white", p: [0, 0.03, 0], s: [0.36, 0.06, 0.08] }],
        interaction: { kind: "device" },
        portable: "handheld",
        reach: 1.2,
        behavior: {
          initial: "ready",
          derived: "case-record",
          states: { ready: { name: L("ready", "待用") }, clear: { name: L("scan clear", "扫描阴性"), when: { count: { scan: "clear" } } }, detected: { name: L("retained item detected", "检出遗留"), when: { count: { scan: "detected" } } } },
          operations: {
            scan: { name: L("Scan the patient", "扫描患者"), from: ["ready", "clear", "detected"], to: "clear", requires: [{ state: "held" }, { patientWithin: 1.4 }], roles: ["nurse", "clinician", "attending"], clinical: { tool: "surgical_count", select: "item", item: "scan" } },
          },
        },
      },
    ],
  });
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  const facility = theatreFacility();
  facility.placements.push({ id: "t-rf-wand", type: "test-rf-wand", x: -19.6, z: -11.6, y: 0, rot: 0, room: THEATRE });
  return { facility, catalogs: [...catalogs(), theatreCatalog(), r.value] };
}

describe("the count at closure in a place: never closed on it, never waited on in silence", () => {
  /** What was said once the count fell due: who to whom, how, in English. */
  const sinceDue = (t: TestSession) => {
    const st = t.session.team()!.state;
    return st.messages.filter((m) => m.round >= st.count!.dueRound!).map((m) => [m.from, m.to, m.kind, m.text.en]);
  };
  const counts = (t: TestSession) => t.session.state.count!.entries.filter((e) => e.op === "count");

  it("nobody to count — the scrub nurse on a break, her relief for the instruments only: the stand-in asks the circulating nurse, who counts herself; correct, it closes", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant", team: "scrub-break" }, { caseDef: countCase() });
    await play(t);
    seenThrough(t, WHOLE_OPERATION.length);
    expect(sinceDue(t)).toEqual([
      [STAFF.standIn, STAFF.circulating, "request", "Lin Xiao, count the swabs, please — I'll close once the count is settled."],
      [STAFF.circulating, STAFF.standIn, "report", "Count of swabs correct: 1 of 1."],
    ]);
    // her count, item by item, in the case's record — then the closure, nothing unsafe
    expect(counts(t)).toEqual([expect.objectContaining({ staff: "nurse-1", stage: "closing", ids: [SWAB], missing: [] })]);
    expect(t.session.state.count!.unsafe).toEqual([]);
    await t.session.close();
  });

  it("nobody in the room can count them — the circulating nurse away too: it stops before the closure and says why, in both languages; the learner's word asks again — never a closure on the open count", async () => {
    const away = countScenario("nobody-counts", { absent: ["nurse-1", "nurse-2"] });
    const t = await inPlace({ type: "start", seat: "first-assistant", team: "nobody-counts" }, { caseDef: countCase([away]) });
    const team = () => t.session.team()!.state;
    const stops = () => team().messages.filter((m) => m.from === STAFF.standIn && m.to === PRIMARY_ACTOR && m.kind === "escalate");
    await play(t, { until: () => stops().length > 0 });
    expect(stops().map((m) => m.text)).toEqual([
      { en: "I can't go on: nobody here can count the swabs — I won't close before the count is settled. Tell me when to try again.", "zh-CN": "无法继续：这里没有人能清点纱布——清点核对无误前我不关闭。可以再试时告诉我。" },
    ]);
    // it waits for the learner's word, however long — the count never pretended, the closure never tried
    for (let i = 0; i < 30; i++) await t.session.run({ type: "team", action: "step" });
    expect(stops()).toHaveLength(1);
    const go = await t.session.run({ type: "team", action: "reply", message: stops()[0]!.id, kind: "confirm" });
    expect(msgsOf(go, "error")).toEqual([]);
    for (let i = 0; i < 3; i++) await t.session.run({ type: "team", action: "step" });
    expect(stops()).toHaveLength(2);
    expect(t.session.state.procedure).toMatchObject({ closed: false, specimen: "extracted", unsafe: [] });
    expect(t.session.state.count).toMatchObject({ unsafe: [] });
    expect(counts(t)).toEqual([]);
    await t.session.close();
  });

  it("a swab gone from the room: the count escalated — the stand-in asks for a scan, the circulating nurse scans the patient with the RF wand; clear, the count settles (a retained swab excluded) and it closes", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant", team: "swab-gone" }, { caseDef: countCase([SWAB_GONE]), ...wandWorld() });
    await play(t);
    seenThrough(t, WHOLE_OPERATION.length);
    const said = sinceDue(t);
    const scanAsked = said.findIndex((x) => x[0] === STAFF.standIn && x[2] === "request");
    expect(said.slice(scanAsked, scanAsked + 2)).toEqual([
      [STAFF.standIn, STAFF.circulating, "request", "Lin Xiao, scan the patient for retained swabs, please — the count is still open, and I'll close once none is found."],
      [STAFF.circulating, STAFF.standIn, "readback", "Scanning the patient for retained swabs."],
    ]);
    // escalated first (the hold, the search, the recount — the team's own), then scanned: excluded, the closure after it
    const s = t.session.state.count!;
    expect(s.entries.map((e) => e.op)).toEqual(["baseline", "count", "count", "escalate", "scan"]);
    expect(s.entries.findLast((e) => e.op === "scan")).toMatchObject({ staff: "nurse-1", detected: [] });
    // a count is the counter's word: none of the surgeon's
    expect(counts(t).map((e) => e.staff)).toEqual(["nurse-2", "nurse-2"]);
    expect(s.unsafe).toEqual([]);
    expect(t.session.team()!.state.receipts.filter((r) => r.actor === STAFF.circulating && r.target === "eq:t-rf-wand").map((r) => [r.operation, r.outcome])).toEqual([
      ["approach", "completed"],
      ["pick_up", "completed"],
      ["scan", "completed"],
      ["put_down", "completed"],
    ]);
    await t.session.close();
  });

  it("…restored with the team older than the count's record — the ask for the scan still unread, her scan recorded since: never scanned again; the count settles on the record and it closes", async () => {
    const world = wandWorld();
    const caseDef = countCase([SWAB_GONE]);
    const t = await inPlace({ type: "start", seat: "first-assistant", team: "swab-gone" }, { caseDef, ...world });
    const scanAsk = (x: TestSession) => x.session.team()!.state.messages.find((m) => m.from === STAFF.standIn && m.to === STAFF.circulating && m.about.scan);
    await play(t, { until: (x) => !!scanAsk(x) });
    // the team as it was when the ask was said — before she read it
    const lagging = structuredClone(t.session.team()!);
    expect(lagging.state.tasks.some((x) => x.kind === "scan")).toBe(false);
    const scans = (x: TestSession) => x.session.state.count!.entries.filter((e) => e.op === "scan").length;
    for (let i = 0; i < 60 && scans(t) === 0; i++) await t.session.run({ type: "team", action: "step" });
    expect(scans(t)).toBe(1);
    const saved = JSON.parse(JSON.stringify(t.session.snapshot())) as ReturnType<typeof t.session.snapshot>;
    await t.session.close();
    const r = await theatreSession({ caseDef, ...world, settingsPatch: { approvalMode: "bypass" }, resume: { sessionId: saved.sessionId, actions: saved.actions, messages: saved.messages, dialogue: saved.dialogue }, embodied: { snapshot: saved.world!, team: lagging } } as never);
    await play(r);
    seenThrough(r, WHOLE_OPERATION.length);
    expect(r.session.state.count!.entries.map((e) => e.op)).toEqual(["baseline", "count", "count", "escalate", "scan"]);
    // read back once more, the wand put down — never fetched or used again — and the record's word said
    for (let i = 0; i < 5; i++) await r.session.run({ type: "team", action: "step" });
    const st = r.session.team()!.state;
    expect(st.receipts.filter((x) => x.actor === STAFF.circulating && x.target === "eq:t-rf-wand").map((x) => x.operation)).toEqual(["put_down"]);
    expect(st.messages.filter((m) => m.from === STAFF.circulating && m.about.scan).map((m) => m.text.en)).toEqual(["Scanning the patient for retained swabs.", "Scan done: no swabs retained in the patient."]);
    await r.session.close();
  });

  it("…with nothing in the room to scan with: it stops and says an X-ray is needed before the patient leaves, in both languages — never a closure", async () => {
    const t = await inPlace({ type: "start", seat: "first-assistant", team: "swab-gone" }, { caseDef: countCase([SWAB_GONE]) });
    const stops = () => t.session.team()!.state.messages.filter((m) => m.from === STAFF.standIn && m.to === PRIMARY_ACTOR && m.kind === "escalate");
    await play(t, { until: () => stops().length > 0 });
    expect(stops().map((m) => m.text)).toEqual([
      {
        en: "I can't go on: the count of swabs is unresolved and nothing here can exclude a retained one — an X-ray before the patient leaves. Tell me when to try again.",
        "zh-CN": "无法继续：纱布清点仍未解决，这里无法排除体内遗留——患者离开前需拍 X 线片。可以再试时告诉我。",
      },
    ]);
    for (let i = 0; i < 30; i++) await t.session.run({ type: "team", action: "step" });
    expect(t.session.state.procedure).toMatchObject({ closed: false, unsafe: [] });
    expect(t.session.state.count).toMatchObject({ unsafe: [] });
    await t.session.close();
  });

  it("the scrub nurse's place: the count is the learner's to say — asked of them; said, it is theirs; not said after two asks, given up (said to them) and asked of the circulating nurse — theirs no longer, nor after the closure", async () => {
    const askedOf = (t: TestSession) => t.session.team()!.state.messages.filter((m) => m.from === STAFF.standIn && m.kind === "request" && m.about.item === "test-swab");
    const theirs = await inPlace({ type: "start", seat: "scrub-nurse" }, { caseDef: countCase() });
    await play(theirs, { until: (x) => askedOf(x).length > 0 });
    expect(askedOf(theirs).map((m) => [m.to, m.text.en])).toEqual([[PRIMARY_ACTOR, "The scrub nurse (you), count the swabs, please — I'll close once the count is settled."]]);
    const said = await theirs.session.run({ type: "team", action: "count" });
    expect(msgsOf(said, "error")).toEqual([]);
    await play(theirs);
    seenThrough(theirs, WHOLE_OPERATION.length);
    expect(counts(theirs)).toEqual([expect.objectContaining({ staff: "nurse-2", stage: "closing" })]);
    // the place's rubric credits it: the count settled, and the place took it
    const credited = (x: TestSession) => holds(x, { count: { status: ["correct", "reconciled"], by: "scrub-nurse" } });
    expect(credited(theirs)).toBe(true);
    await theirs.session.close();
    // not said: asked twice, then given up — said to them ("No — not now."), and no longer theirs to say: the
    // circulating nurse counts; the count is hers, never the place's
    const silent = await inPlace({ type: "start", seat: "scrub-nurse" }, { caseDef: countCase() });
    const declined = (x: TestSession) => x.session.team()!.state.messages.filter((m) => m.from === STAFF.standIn && m.to === PRIMARY_ACTOR && m.kind === "decline");
    await play(silent, { until: (x) => declined(x).length > 0 });
    expect(declined(silent).map((m) => [m.text.en, m.text["zh-CN"]])).toEqual([["No — not now.", "先不用。"]]);
    const givenUp = await silent.session.run({ type: "team", action: "count" });
    expect(msgsOf(givenUp, "warning").map((m) => m.message)).toEqual(["The count was asked of you twice and not said: it is asked of a colleague now, not yours to say."]);
    await play(silent);
    seenThrough(silent, WHOLE_OPERATION.length);
    expect(askedOf(silent).map((m) => m.to)).toEqual([PRIMARY_ACTOR, PRIMARY_ACTOR, STAFF.circulating]);
    expect(counts(silent)).toEqual([expect.objectContaining({ staff: "nurse-1", stage: "closing" })]);
    // settled, but not by the place: no credit for it — nor once the operation is closed: said late, refused
    expect([holds(silent, { count: { status: ["correct", "reconciled"] } }), credited(silent)]).toEqual([true, false]);
    const late = await silent.session.run({ type: "team", action: "count" });
    expect(msgsOf(late, "warning").map((m) => m.message)).toEqual(["The operation is closed: there is no count to say now."]);
    expect(counts(silent)).toHaveLength(1);
    expect(credited(silent)).toBe(false);
    await silent.session.close();
  });
});

describe("the place's own part, credited (core `steps`, the count's `by`): what the learner did, never what the stand-in did for them", () => {
  /** The camera holder's part: the camera worked by their place, and none of it by the operator. */
  const CAMERA_WORKED: Condition = { procedure: { steps: ["aim", "zoom"], by: "first-assistant", gte: 1 } };
  const CAMERA_NEVER_TAKEN_OVER: Condition = { procedure: { steps: ["aim", "zoom"], by: "operator", lte: 0 } };

  it("the camera holder: played, the camera is their place's and the stand-in never worked it; doing nothing, the stand-in gives the request up, works the camera itself and closes — credited with neither", async () => {
    const played = await inPlace({ type: "start", seat: "first-assistant" });
    await play(played);
    seenThrough(played, WHOLE_OPERATION.length);
    expect([holds(played, CAMERA_WORKED), holds(played, CAMERA_NEVER_TAKEN_OVER)]).toEqual([true, true]);
    await played.session.close();
    const silent = await inPlace({ type: "start", seat: "first-assistant" });
    await idle(silent);
    seenThrough(silent, WHOLE_OPERATION.length);
    // asked twice, then "No — not now.": the stand-in aimed the camera itself
    const asked = silent.session.team()!.state.messages.filter((m) => m.to === PRIMARY_ACTOR && m.about.field?.op === "camera");
    expect(asked.map((m) => m.kind)).toEqual(["request", "request", "decline"]);
    expect(asked.at(-1)!.text).toEqual({ en: "No — not now.", "zh-CN": "先不用。" });
    expect(silent.session.snapshot().actions.some((a) => a.type === "operate" && a.actor === "doc-1")).toBe(false);
    // the operation closed all the same: what the operation reaches, the stand-in reaches alone
    expect([holds(silent, CAMERA_WORKED), holds(silent, CAMERA_NEVER_TAKEN_OVER), holds(silent, { procedure: { closed: true } })]).toEqual([false, false, true]);
    await silent.session.close();
  });

  it("the scrub nurse: the passes are the learner's — every instrument the stand-in put in; doing nothing, nothing goes in and nothing is credited", async () => {
    const inserted = WHOLE_OPERATION.filter((op) => op.op === "insert").length;
    const played = await inPlace({ type: "start", seat: "scrub-nurse" });
    await play(played);
    seenThrough(played, WHOLE_OPERATION.length);
    expect(holds(played, { procedure: { steps: "pass", by: "scrub-nurse", gte: inserted, lte: inserted } })).toBe(true);
    await played.session.close();
    // a pass is never given up and never made by the stand-in: it waits for the first instrument, saying what for
    const silent = await inPlace({ type: "start", seat: "scrub-nurse" });
    await idle(silent, { rounds: 60 });
    expect(silent.session.state.procedure?.closed ?? false).toBe(false);
    expect([holds(silent, { procedure: { steps: "pass", by: "scrub-nurse", gte: 1 } }), holds(silent, { procedure: { steps: "pass", gte: 1 } })]).toEqual([false, false]);
    await silent.session.close();
  });
});
