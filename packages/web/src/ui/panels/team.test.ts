/**
 * The care team's panel (docs/TEAM.md; `team-view.ts`): what it offers to answer and what it sends, on the web's own
 * session in a place in the care team — answers to what is said to the learner's own member in any place, none while
 * observing; Ask, Need and Count as the `team` ops the session takes (the count never typed); the stand-in surgeon's
 * call-out, an approval request it raised for its own body, as a card with "No objection" and "Stop" bound to that
 * request's approval response — any other request asked as always —, a Stop followed by the stand-in's "Stopped — tell
 * me what you see." and the learner's "Go on"; the members' own following of the work never shown as a request; the
 * team as it works, the learner's own row in an emergency team at the bedside the team's name for them ("The doctor").
 */
import { afterEach, describe, expect, it } from "vitest";
import type { TeamCheckpoint, TeamMessage } from "@clinicalcraft/agent";
import type { CaseDefinition, FacilityDefinition } from "@clinicalcraft/core";
import { PRIMARY_ACTOR } from "@clinicalcraft/world";
import { LAP_CHOLE_TEAM } from "../../../../core/src/engine/procedure/__fixtures__/lap-chole-team.js";
import { THEATRE, theatreCase } from "../../../../world/src/__fixtures__/theatre.js";
import type { AppSession } from "../../app/session.js";
import { setLocale, tr } from "../../i18n/index.js";
import { TEAM_EN, TEAM_ZH } from "../../i18n/team.js";
import { answerCallouts, placeSession, play, said } from "./__fixtures__/team-play.js";
import { answersFor, askable, askField, askOp, awaitedOf, calloutAnswer, calloutOf, countRow, learnerName, needItems, needOp, placeHeader, receiptText, taskShown, teamRows, type TeamAnswer } from "./team-view.js";

const open: AppSession[] = [];
afterEach(async () => {
  setLocale("zh-CN");
  for (const app of open.splice(0)) await app.close();
});
const session = async (...args: Parameters<typeof placeSession>) => {
  const app = await placeSession(...args);
  open.push(app);
  return app;
};

const ids = (answers: readonly TeamAnswer[]) => answers.map((a) => a.id);
const opsOf = (answers: readonly TeamAnswer[]) => answers.flatMap((a) => ("op" in a ? [a.op] : []));
/** What the stand-in waits on the learner for, as a line (a `team run` stops there). */
const awaitedLine = (cp: TeamCheckpoint): TeamMessage => {
  const w = awaitedOf(cp);
  if (w?.kind !== "line") throw new Error(`nothing awaited: ${JSON.stringify(w)}`);
  return w.message;
};

describe("answers to what is said to the learner's own member, in any place", () => {
  it("the stand-in's request about the field: read back or can't — sent as the session's reply; none once observing", async () => {
    setLocale("en");
    for (const [seat, lineup, op] of [
      ["first-assistant", undefined, "camera"],
      ["second-assistant", "three-surgeons", "camera"],
      ["scrub-nurse", undefined, "pass"],
    ] as const) {
      const app = await session({ seat, ...(lineup ? { lineup } : {}) });
      // a team run stops where only the learner is awaited: the stand-in's request to them
      await app.session.run({ type: "team", action: "run", rounds: 80 });
      const cp = app.session.team()!;
      const m = awaitedLine(cp);
      expect(m, seat).toMatchObject({ to: PRIMARY_ACTOR, kind: "request", about: { field: { op } } });
      const answers = answersFor(cp, m);
      expect(ids(answers), seat).toEqual(["readback", "cannot"]);
      expect(opsOf(answers), seat).toEqual([
        { type: "team", action: "reply", message: m.id, kind: "readback" },
        { type: "team", action: "reply", message: m.id, kind: "decline" },
      ]);
      // nothing to answer for what is said to someone else
      for (const x of cp.state.messages.filter((x) => x.to !== PRIMARY_ACTOR)) expect(answersFor(cp, x), x.id).toEqual([]);
      // the panel's header and the learner's name in a place
      expect(placeHeader(app.session.caseDef, app.session.state)).toMatchObject({ place: seat, title: tr(`place.${seat}`) });
      expect(learnerName(app.session.state)).toBe(`${tr(`place.${seat}`)} (you)`);
      // observing, the team plays the learner's place: nothing to answer
      await app.session.run({ type: "team", action: "surgeon", surgeon: "simulated" });
      const watched = app.session.team()!;
      expect(watched.state.messages.flatMap((x) => answersFor(watched, x)), seat).toEqual([]);
      expect(awaitedOf(watched), seat).toBeNull();
    }
  });

  it("a read-back is answered once: then the stand-in's confirmation offers the surgery window and the report; a read-back of the learner's own ask is confirmed or declined without words", async () => {
    setLocale("en");
    const app = await session({ seat: "first-assistant" });
    await app.session.run({ type: "team", action: "run", rounds: 80 });
    const request = awaitedLine(app.session.team()!);
    const readBack = answersFor(app.session.team()!, request).find((a) => a.id === "readback")!;
    expect(said(await app.session.run("op" in readBack ? readBack.op : (null as never)))).toEqual([]);
    // answered: nothing more to say to it
    expect(answersFor(app.session.team()!, request)).toEqual([]);
    // the stand-in confirms the read-back: the step is the learner's to do, then to report
    await app.session.run({ type: "team", action: "step" });
    const cp = app.session.team()!;
    const confirm = cp.state.messages.find((m) => m.thread === request.thread && m.kind === "confirm" && m.to === PRIMARY_ACTOR)!;
    expect(confirm).toBeDefined();
    expect(answersFor(cp, confirm).map((a) => [a.id, a.label])).toEqual([
      ["surgery", tr("team.doIt")],
      ["report", "I have the camera."],
    ]);
    // without a place, the learner's own ask is read back to them: Confirm / Not now, a confirmation or a decline without words
    const plain = await session();
    const s = plain.session;
    s.dispatch({ type: "set-phase", phase: "theatre" });
    const bed = s.world()!.patientPlace()!;
    s.submit({ type: "world_pose", actorId: PRIMARY_ACTOR, pose: { x: bed.x, y: 0, z: bed.z + 0.6, yaw: 0, pitch: 0, level: bed.level } });
    for (const op of [{ op: "plan-ports", plan: "three-port-left" }, { op: "insufflate", pressure: 12 }, { op: "insert", port: "A", instrument: "laparoscope" }, { op: "insert", port: "B", instrument: "grasper" }] as const) {
      expect(said(await s.run({ type: "clinical_action", action: { type: "operate", op } })), op.op).toEqual([]);
    }
    const ask = askOp("doc-1", "traction", { port: "B", structure: "gallbladder-infundibulum", direction: "caudal" })!;
    expect(said(await s.run(ask))).toEqual([]);
    await s.run({ type: "team", action: "step" });
    const read = s.team()!.state.messages.find((m) => m.kind === "readback" && m.to === PRIMARY_ACTOR)!;
    expect(read).toMatchObject({ from: "staff:doc-1" });
    const answers = answersFor(s.team()!, read);
    expect(ids(answers)).toEqual(["confirm", "decline"]);
    expect(opsOf(answers)).toEqual([
      { type: "team", action: "reply", message: read.id, kind: "confirm" },
      { type: "team", action: "reply", message: read.id, kind: "decline" },
    ]);
    expect(said(await s.run(opsOf(answers)[0]!))).toEqual([]);
    const yes = s.team()!.state.messages.at(-1)!;
    expect(yes).toMatchObject({ from: PRIMARY_ACTOR, kind: "confirm", text: { en: "Yes — go ahead.", "zh-CN": "对，开始吧。" } });
    // unseated, the learner is the surgeon, as always
    expect(placeHeader(s.caseDef, s.state)).toBeNull();
    expect(learnerName(s.state)).toBe(tr("team.surgeon"));
  });
});

describe("information told to the learner (docs/TEAM.md §4.7)", () => {
  it("is read back, as said — sent as the session's reply; once answered, or observing, nothing more is asked", () => {
    setLocale("en");
    const line = (x: Partial<TeamMessage>): TeamMessage => ({ id: "m1", thread: "inform:anticoagulant-history", from: "staff:ed-nurse", to: PRIMARY_ACTOR, kind: "report", text: { en: "No blood thinners.", "zh-CN": "没有用抗凝药。" }, about: {}, room: "ed-resus", patient: null, at: 0, round: 1, evidence: [], delivered: true, read: false, ...x });
    const told = line({ about: { info: "anticoagulants", fact: { en: "No blood thinners.", "zh-CN": "没有用抗凝药。" } } });
    const cp = { format: "clinicalcraft-team@1", state: { messages: [told], tasks: [] }, autonomy: "auto", surgeon: "learner" } as unknown as TeamCheckpoint;
    const answers = answersFor(cp, told);
    expect(answers.map((a) => [a.id, a.label])).toEqual([["readback", tr("team.readBack")]]);
    expect(opsOf(answers)).toEqual([{ type: "team", action: "reply", message: "m1", kind: "readback" }]);
    // a report that carries no information asks nothing of the learner
    expect(answersFor(cp, line({ id: "m0" }))).toEqual([]);
    // read back: nothing more to answer; observing, the team plays the learner's part
    const readBack = line({ id: "m2", from: PRIMARY_ACTOR, to: "staff:ed-nurse", kind: "readback", replyTo: "m1" });
    expect(answersFor({ ...cp, state: { ...cp.state, messages: [told, readBack] } }, told)).toEqual([]);
    expect(answersFor({ ...cp, surgeon: "simulated" }, told)).toEqual([]);
  });
});

describe("the stand-in's call-out", () => {
  it("is a card only for an approval request carrying the stand-in's line and raised for its body; 'No objection' and 'Stop' are that request's approval response", () => {
    const c = theatreCase();
    const placed = { seat: "first-assistant" as const };
    const card = calloutOf({ requestId: "r-1", callout: "Clipping the cystic duct.", actorId: "staff:doc-0" }, c, placed);
    expect(card).toEqual({
      requestId: "r-1",
      line: "Clipping the cystic duct.",
      actorId: "staff:doc-0",
      go: { type: "approval_response", requestId: "r-1", decision: "approved" },
      stop: { type: "approval_response", requestId: "r-1", decision: "denied" },
    });
    // any other request is asked as always: no actor (the learner's own), a colleague's body, no line, no place
    expect(calloutOf({ requestId: "r-2", callout: "Clipping the cystic duct." }, c, placed)).toBeNull();
    expect(calloutOf({ requestId: "r-3", callout: "Clipping the cystic duct.", actorId: "staff:doc-1" }, c, placed)).toBeNull();
    expect(calloutOf({ requestId: "r-4", actorId: "staff:doc-0" }, c, placed)).toBeNull();
    expect(calloutOf({ requestId: "r-5", callout: "Clipping the cystic duct.", actorId: "staff:doc-0" }, c, {})).toBeNull();
    // its words, in both languages (docs/GLOSSARY.md "call-out")
    expect([TEAM_EN["callout.go"], TEAM_EN["callout.stop"]]).toEqual(["No objection", "Stop"]);
    expect([TEAM_ZH["callout.go"], TEAM_ZH["callout.stop"]]).toEqual(["无异议", "停"]);
  });

  it("stopped: the stand-in looks and asks what the learner sees, and waits for 'Go on'; let go on, it calls the clip out again and clips", async () => {
    setLocale("en");
    // the first assistant with two surgeons: the camera holder — the stand-in's camera requests are theirs to answer
    const app = await session({ seat: "first-assistant" });
    const { cards, off } = answerCallouts(app, (_card, n) => (n === 0 ? "stop" : "go"));
    let halts = 0;
    let stopLine: TeamMessage | null = null;
    await play(app, () => (app.session.state.procedure?.clips["cystic-duct"] ?? 0) > 0, {
      rounds: 400,
      onHalt: async () => {
        halts++;
        const cp = app.session.team()!;
        stopLine = awaitedLine(cp);
        // nothing clipped while it waits, however long the team works
        for (let i = 0; i < 4; i++) await app.session.run({ type: "team", action: "step" });
        expect(app.session.state.procedure!.clips["cystic-duct"] ?? 0).toBe(0);
        expect(ids(answersFor(app.session.team()!, stopLine))).toEqual(["goOn"]);
      },
    });
    off();
    expect(cards.map((c) => [c.line, c.actorId])).toEqual([
      ["Clipping the cystic duct.", "staff:doc-0"],
      ["Clipping the cystic duct.", "staff:doc-0"],
    ]);
    expect(halts).toBe(1);
    expect(stopLine).toMatchObject({ from: "staff:doc-0", to: PRIMARY_ACTOR, kind: "request", text: { en: "Stopped — tell me what you see.", "zh-CN": "停下了——告诉我你看到了什么。" }, about: { callout: { op: "clip", handle: "T2" } } });
    // "Go on" was a confirmation without words
    const goOn = app.session.team()!.state.messages.find((m) => m.replyTo === stopLine!.id)!;
    expect(goOn).toMatchObject({ from: PRIMARY_ACTOR, kind: "confirm", text: { en: "Yes — go ahead." } });
    expect(app.session.state.procedure!.clips["cystic-duct"]).toBe(3);
    // the learner held the camera as they were asked (each request read back, confirmed, done in the field, reported)
    expect(app.session.state.procedure!.ports.find((p) => p.role === "camera")!.holder).toBe("doc-1");
    const asked = app.session.team()!.state.messages.filter((m) => m.to === PRIMARY_ACTOR && m.kind === "request" && m.about.field).map((m) => m.about.field!.op);
    expect(asked).toEqual(["camera", "aim", "zoom"]);
    expect(app.session.team()!.state.messages.filter((m) => m.from === PRIMARY_ACTOR && m.kind === "report").map((m) => m.text.en)).toEqual(["I have the camera.", "Camera on it.", "Wider."]);
  }, 120_000);
});

describe("Ask, Need and Count", () => {
  it("send the team's ask, need and count; the session's refusals and warnings shown as they are", async () => {
    setLocale("en");
    // ask: what each request about the field needs, as the session parses it
    expect(askField("traction", { port: "B", structure: "gallbladder-infundibulum", direction: "caudal" })).toEqual({ op: "traction", port: "B", structure: "gallbladder-infundibulum", direction: ["caudal"], force: "firm" });
    expect(askField("traction", { port: "B" })).toBeNull();
    expect(askField("release", {})).toEqual({ op: "release" });
    expect(askField("camera", { port: "A" })).toEqual({ op: "camera", port: "A" });
    expect(askField("aim", {})).toBeNull();
    expect(askField("aim", { region: "cystic-plate" })).toEqual({ op: "aim", region: "cystic-plate" });
    expect(askField("closer", {})).toEqual({ op: "zoom", zoom: "close" });
    expect(askField("wider", {})).toEqual({ op: "zoom", zoom: "wide" });
    expect(askOp("nurse-2", "pass", { instrument: "maryland" })).toEqual({ type: "team", action: "ask", to: "nurse-2", field: { op: "pass", instrument: "maryland" } });
    expect(askOp("", "pass", { instrument: "maryland" })).toBeNull();
    // the scrub nurse's place, a team that keeps a count: the count is the learner's, never typed — said once, then
    // the session's warning as it is
    const COUNT = { item: "test-swab", name: { en: "swabs", "zh-CN": "纱布" }, when: { phase: "theatre" }, searchPlaces: ["or-instrument-table"], closure: "record" };
    const counted = theatreCase({ team: { ...structuredClone(LAP_CHOLE_TEAM), room: THEATRE, count: COUNT } });
    const scrub = await session({ seat: "scrub-nurse" }, "en", counted);
    await scrub.session.run({ type: "team", action: "step" });
    const row = countRow(scrub.session.team()!)!;
    expect(row.op).toEqual({ type: "team", action: "count" });
    expect(said(await scrub.session.run(row.op))).toEqual([]);
    expect(scrub.session.team()!.state.messages.at(-1)).toMatchObject({ from: PRIMARY_ACTOR, kind: "report", text: { en: "Count of swabs: 1 of 1." } });
    expect(said(await scrub.session.run(row.op))).toEqual(["You have said the count: there is nothing more to count until a recount is asked for."]);
    // a team that keeps no count offers none; the first assistant holds no count
    const noCount = await session({ seat: "scrub-nurse" });
    await noCount.session.run({ type: "team", action: "step" });
    expect(countRow(noCount.session.team()!)).toBeNull();
    const first = await session({ seat: "first-assistant" }, "en", counted);
    await first.session.run({ type: "team", action: "step" });
    expect(countRow(first.session.team()!)).toBeNull();
    // need: for the surgeon, or for the learner's place
    const c = first.session.caseDef;
    expect(needOp(c, first.session.state, "test-swab", false)).toEqual({ type: "team", action: "need", item: "test-swab" });
    expect(needOp(c, first.session.state, "test-swab", true)).toEqual({ type: "team", action: "need", item: "test-swab", for: "doc-1" });
    expect(said(await first.session.run(needOp(c, first.session.state, "test-swab", true)))).toEqual([]);
    expect(first.session.team()!.state.extra.at(-1)).toMatchObject({ item: "test-swab", for: "doc-1" });
    // what the Need row offers: what the team can find and bring (the hospital's hand-held types) — the needs the case's
    // team scenarios name first, by the team's word; a need the hospital does not have is not offered
    const withNeeds = { team: { ...c.team!, scenarios: [{ ...c.team!.scenarios![0]!, needs: [{ id: "n1", item: "test-swab", for: "surgeon", name: { en: "a swab", "zh-CN": "纱布" } }, { id: "n2", item: "nowhere", for: "surgeon" }] }] } } as never;
    const types = [{ item: "gauze", name: "Gauze" }, { item: "test-swab", name: "Test swab" }, { item: "clamp", name: "Clamp" }];
    expect(needItems(withNeeds, types)).toEqual([{ item: "test-swab", name: "a swab" }, { item: "clamp", name: "Clamp" }, { item: "gauze", name: "Gauze" }]);
    // a team whose scenarios name no needs (the engine's lap-chole team): the Need row still offers what can be brought
    expect(needItems(c, types).map((x) => x.item)).toEqual(["clamp", "gauze", "test-swab"]);
    // ask someone who is not in the room: the session's refusal, as it says it
    const relief = first.session.world()!.actor("staff:nurse-9")!.pose;
    first.session.submit({ type: "world_pose", actorId: "staff:nurse-2", pose: { ...relief, x: relief.x + 0.8 } });
    const away = await first.session.run(askOp("nurse-2", "pass", { instrument: "maryland" })!);
    expect(said(away)).toEqual([expect.stringContaining("Chen Yu")]);
  });

  it("the Ask row is the operator's: in a place the stand-in asks and the learner answers — nobody to ask", async () => {
    const plain = await session();
    await plain.session.run({ type: "team", action: "step" });
    expect(askable(plain.session.team()!, plain.session.caseDef, plain.session.state).map((x) => x.to).sort()).toEqual(["anaes-1", "doc-1", "nurse-1", "nurse-2"]);
    for (const seat of ["first-assistant", "scrub-nurse"] as const) {
      const placed = await session({ seat });
      await placed.session.run({ type: "team", action: "step" });
      expect(askable(placed.session.team()!, placed.session.caseDef, placed.session.state), seat).toEqual([]);
    }
  });

  it("the members' own following of the work with the camera is never listed as a request", () => {
    const follow = { kind: "assist", need: "field:follow" } as never;
    const asked = { kind: "assist", need: "field:traction" } as never;
    expect([taskShown(follow), taskShown(asked), taskShown({ kind: "operate", need: "operate" } as never)]).toEqual([false, true, true]);
  });
});

describe("the team as it works, and what is still the learner's to answer", () => {
  it("lists every member with their position: the learner's own 'you' with the colleague standing by, a relief colleague, one away", async () => {
    setLocale("en");
    const app = await session({ seat: "first-assistant" });
    await app.session.run({ type: "team", action: "step" });
    const worldName = (id: string) => {
      const e = app.world()!.entity(id);
      return e ? (typeof e.name === "string" ? e.name : e.name.en) : null;
    };
    const rows = teamRows(app.session.team()!, app.session.caseDef, app.session.state, app.session.facility, worldName);
    expect(rows.find((r) => r.you)).toMatchObject({ name: "you", position: "First assistant", standingBy: "Dr Abe", relief: false, absent: false });
    expect(rows.find((r) => r.body === "staff:doc-0")).toMatchObject({ name: "Dr Ito", position: "Operating surgeon", you: false });
    expect(rows.find((r) => r.body === "staff:nurse-2")).toMatchObject({ name: "Chen Yu", position: "Scrub nurse" });
    // nobody is listed twice, and the colleague standing by is no member of their own
    expect(new Set(rows.map((r) => r.body)).size).toBe(rows.length);
    expect(rows.some((r) => r.body === "staff:doc-1")).toBe(false);
    // the scrub nurse on a break: away, and the relief colleague called in their stead
    const relieved = await session({ seat: "first-assistant", team: "scrub-break" } as never);
    await relieved.session.run({ type: "team", action: "step" });
    const onBreak = teamRows(relieved.session.team()!, relieved.session.caseDef, relieved.session.state, relieved.session.facility, worldName);
    expect(onBreak.find((r) => r.body === "staff:nurse-2")).toMatchObject({ absent: true });
    expect(onBreak.find((r) => r.body === "staff:nurse-9")).toMatchObject({ relief: true, position: "Scrub nurse" });
    // operating, the learner is the operating surgeon — "you" —, nobody stands by
    const plain = await session();
    await plain.session.run({ type: "team", action: "step" });
    const operating = teamRows(plain.session.team()!, plain.session.caseDef, plain.session.state, plain.session.facility, worldName);
    expect(operating.find((r) => r.you)).toMatchObject({ name: "you", position: "Operating surgeon" });
    expect(operating.find((r) => r.you)).not.toHaveProperty("standingBy");
  });

  it("an emergency team at the bedside (no instruments, no count — the built-in stroke case's): the learner's row is the team's name for them, never the operating surgeon", () => {
    // as acute-ischemic-stroke's team: the ED nurse coordinating at the bedside, the learner the doctor in charge
    const c = { ...theatreCase(), team: { room: "ed-resus", phases: ["ed"], members: [{ staff: "ed-nurse", duties: ["circulate"] }, { staff: "surgeon", duties: ["surgeon"], name: { en: "the doctor", "zh-CN": "医生" } }], scenarios: [] } } as unknown as CaseDefinition;
    const facility = { staff: [{ id: "ed-nurse", role: "nurse", position: "ward-nurse", room: "ed-station", name: { en: "Lin Xiao", "zh-CN": "林晓" } }] } as unknown as FacilityDefinition;
    const member = (id: string, staff: string, duties: string[]) => ({ id, staff, duties, inbox: [], memory: [], relief: false, absent: false });
    const cp = { format: "clinicalcraft-team@1", autonomy: "auto", surgeon: "learner", state: { members: [member("staff:ed-nurse", "ed-nurse", ["circulate"]), member(PRIMARY_ACTOR, "surgeon", ["surgeon"])], messages: [], tasks: [] } } as unknown as TeamCheckpoint;
    const rows = (zh: boolean) => teamRows(cp, c, {}, facility, (id) => (id === "staff:ed-nurse" ? (zh ? "林晓" : "Lin Xiao") : null)).map((r) => [r.position, r.name]);
    setLocale("en");
    expect(rows(false)).toEqual([
      ["Ward nurse", "Lin Xiao"],
      ["The doctor", "you"],
    ]);
    setLocale("zh-CN");
    expect(rows(true)).toEqual([
      ["病房护士", "林晓"],
      ["医生", "你"],
    ]);
    // without a name of its own the clinician in charge is the surgeon (术者), never the operating surgeon's position
    const unnamed = { ...c, team: { ...c.team!, members: c.team!.members.map((m) => ({ staff: m.staff, duties: m.duties })) } } as CaseDefinition;
    expect(teamRows(cp, unnamed, {}, facility, () => null).find((r) => r.you)?.position).toBe(tr("team.surgeon"));
  });

  it("an answer is offered only while the stand-in's request is open: passed from the bar, the old request asks nothing more", async () => {
    setLocale("en");
    const app = await session({ seat: "scrub-nurse" });
    await app.session.run({ type: "team", action: "run", rounds: 40 });
    const request = awaitedLine(app.session.team()!);
    expect(request.about.field).toMatchObject({ op: "pass", instrument: "laparoscope" });
    expect(ids(answersFor(app.session.team()!, request))).toEqual(["readback", "cannot"]);
    // passed without a read-back (the bar's Pass), and the stand-in puts it in: its request is over
    expect(said(await app.session.run({ type: "clinical_action", action: { type: "operate", op: { op: "pass", instrument: "laparoscope" } } }))).toEqual([]);
    for (let i = 0; i < 6 && app.session.state.procedure!.ports.find((p) => p.site === "A")?.instrument !== "laparoscope"; i++) await app.session.run({ type: "team", action: "step" });
    expect(app.session.state.procedure!.ports.find((p) => p.site === "A")?.instrument).toBe("laparoscope");
    expect(answersFor(app.session.team()!, request)).toEqual([]);
  });

  it("answered, the line the stand-in waits on says so until it goes on — nothing left to press", async () => {
    setLocale("en");
    const app = await session({ seat: "first-assistant" });
    await app.session.run({ type: "team", action: "run", rounds: 80 });
    const before = awaitedOf(app.session.team()!);
    expect(before).toMatchObject({ kind: "line", answered: false });
    const request = awaitedLine(app.session.team()!);
    const readBack = answersFor(app.session.team()!, request).find((a) => a.id === "readback")!;
    await app.session.run("op" in readBack ? readBack.op : (null as never));
    expect(awaitedOf(app.session.team()!)).toMatchObject({ kind: "line", answered: true, message: { id: request.id } });
    expect(answersFor(app.session.team()!, request)).toEqual([]);
    // the stand-in's next round: its confirmation, the learner's to do and report — not answered yet
    await app.session.run({ type: "team", action: "step" });
    expect(awaitedOf(app.session.team()!)).toMatchObject({ kind: "line", answered: false, message: { kind: "confirm" } });
  });

  it("what was done: a walk is a walk, a step through a device says so; the call-out card's answers are its own ops", async () => {
    setLocale("en");
    const tasks = [{ id: "task-1", kind: "operate" }] as never;
    const receipt = (extra: Record<string, unknown>) => ({ id: "team.task-1.1", actor: "staff:doc-0", initiator: "staff:doc-0", outcome: "completed", message: "", worldVersion: 1, at: 0, round: 1, task: "task-1", ...extra }) as never;
    expect(receiptText(receipt({ operation: "navigate" }), tasks)).toBe("Walk");
    expect(receiptText(receipt({ operation: "navigate", outcome: "failed" }), tasks)).toBe("could not: Walk");
    expect(receiptText(receipt({ operation: "start_insufflation", target: "eq:or-tower" }), tasks)).toMatch(/\(through the device\)$/u);
    expect(receiptText(receipt({ operation: "operate", step: "clip" }), tasks)).toBe("clip");
    // with the world: the device's operation and the device by the names it gives them — a refusal with why, in words
    const names = { entity: (id: string) => (id === "eq:or-tower" ? "Laparoscopy tower" : null), operation: (id: string, op: string) => (id === "eq:or-tower" && op === "start_insufflation" ? "Start insufflation" : null) };
    expect(receiptText(receipt({ operation: "start_insufflation", target: "eq:or-tower" }), tasks, names)).toBe("Start insufflation — Laparoscopy tower");
    expect(receiptText(receipt({ operation: "start_insufflation", target: "eq:or-tower", outcome: "failed", code: "NOT_IN_RANGE" }), tasks, names)).toBe("could not: Start insufflation — Laparoscopy tower (out of range)");
    // a code without words: no bare code; a thing the world does not name: its operation's words alone
    expect(receiptText(receipt({ operation: "start_insufflation", target: "eq:or-tower", outcome: "failed", code: "SOMETHING_ELSE" }), tasks, names)).toBe("could not: Start insufflation — Laparoscopy tower");
    expect(receiptText(receipt({ operation: "start_insufflation", target: "eq:gone" }), tasks, names)).toBe("start_insufflation (through the device)");
    setLocale("zh-CN");
    const zh = { entity: () => "腹腔镜主机", operation: () => "开始气腹" };
    expect(receiptText(receipt({ operation: "start_insufflation", target: "eq:or-tower" }), tasks, zh)).toBe("开始气腹——腹腔镜主机");
    expect(receiptText(receipt({ operation: "start_insufflation", target: "eq:or-tower", outcome: "failed", code: "NOT_IN_RANGE" }), tasks, zh)).toBe("未能：开始气腹——腹腔镜主机（距离不够）");
    setLocale("en");
    // a step of the field refused: why in the learner's words — their own Stop of its call-out, the field's reason as
    // they were told it (its full stop dropped) —, never the tool's code (DENIED, requirements-unmet) or English message
    const stopped = receipt({ operation: "operate", step: "clip", outcome: "failed", code: "DENIED", message: "The learner denied this action.", byLearner: true });
    const reason = { en: "The first assistant holds port B.", "zh-CN": "第一助手正握着B孔。" };
    const refused = receipt({ operation: "operate", step: "clip", outcome: "failed", code: "requirements-unmet", message: "operate refused: requirements unmet", reason });
    expect(receiptText(stopped, tasks)).toBe("could not: clip (you stopped it)");
    expect(receiptText(refused, tasks)).toBe("could not: clip (The first assistant holds port B)");
    expect(receiptText(receipt({ operation: "operate", step: "clip", outcome: "failed", code: "BLOCKED" }), tasks)).toBe("could not: clip");
    setLocale("zh-CN");
    expect(receiptText(stopped, tasks)).toBe("未能：上夹（你叫停了）");
    expect(receiptText(refused, tasks)).toBe("未能：上夹（第一助手正握着B孔）");
    setLocale("en");
    // "No objection" sends the card's go, "Stop" (and Esc) its stop
    const card = calloutOf({ requestId: "r-1", callout: "Clipping the cystic duct.", actorId: "staff:doc-0" }, theatreCase(), { seat: "first-assistant" })!;
    expect(calloutAnswer(card, "approved")).toBe(card.go);
    expect(calloutAnswer(card, "approved_for_session")).toBe(card.go);
    expect(calloutAnswer(card, "denied")).toBe(card.stop);
    expect(calloutAnswer(card, "abort")).toBe(card.stop);
  });
});
