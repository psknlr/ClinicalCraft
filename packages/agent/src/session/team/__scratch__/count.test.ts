import { appendFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCatalog, refOfBody, countStatus, type ProcedureOp } from "@clinicalcraft/core";
import { PRIMARY_ACTOR } from "@clinicalcraft/world";
import { LAP_CHOLE_TEAM } from "../../../../../core/src/engine/procedure/__fixtures__/lap-chole-team.js";
import { msgsOf, type TestSession } from "../../../__fixtures__/harness.js";
import { theatreCatalog } from "../../../../../world/src/__fixtures__/theatre.js";
import { catalogs } from "../../../../../world/src/__fixtures__/world.js";
import { STAFF, THEATRE, theatreCase, theatreFacility, theatreSession } from "../../__fixtures__/theatre.js";
import type { TeamMessage } from "../types.js";

const LOG = "/tmp/claude-0/s/261117355660/scratchpad/wp9/count-explore.log";
const log = (s: string) => appendFileSync(LOG, s + "\n");
const L = (en: string, zh: string) => ({ en, "zh-CN": zh });

function countCase(scenarios: unknown[] = []) {
  return theatreCase({ team: { ...structuredClone(LAP_CHOLE_TEAM), room: THEATRE, count: { item: "test-swab", name: L("swabs", "纱布"), when: { procedure: { specimen: "extracted" } }, searchPlaces: ["or-instrument-table"] }, scenarios: [...structuredClone(LAP_CHOLE_TEAM.scenarios), ...scenarios] } });
}

function wandWorld(wand: boolean) {
  const facility = theatreFacility();
  const extra = [];
  if (wand) {
    const r = parseCatalog({
      schema: "clinicalcraft/equipment-catalog@1",
      id: "places-rf-wand",
      name: L("RF wand", "RF 检测棒"),
      equipment: [{
        id: "test-rf-wand", name: L("RF wand", "RF 检测棒"), category: "surgery", description: L("A retained-swab detection wand", "纱布检测棒"),
        footprint: { w: 0.36, d: 0.08, h: 0.06 }, solid: false, parts: [{ m: "white", p: [0, 0.03, 0], s: [0.36, 0.06, 0.08] }], interaction: { kind: "device" }, portable: "handheld", reach: 1.2,
        behavior: {
          initial: "ready", derived: "case-record",
          states: { ready: { name: L("ready", "待用") }, clear: { name: L("scan clear", "扫描阴性"), when: { count: { scan: "clear" } } }, detected: { name: L("retained item detected", "检出遗留"), when: { count: { scan: "detected" } } } },
          operations: { scan: { name: L("Scan the patient", "扫描患者"), from: ["ready", "clear", "detected"], to: "clear", requires: [{ state: "held" }, { patientWithin: 1.4 }], roles: ["nurse", "clinician", "attending"], clinical: { tool: "surgical_count", select: "item", item: "scan" } } },
        },
      }],
    });
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    extra.push(r.value);
    facility.placements.push({ id: "t-rf-wand", type: "test-rf-wand", x: -19.6, z: -11.6, y: 0, rot: 0, room: THEATRE });
  }
  return { facility, catalogs: [...catalogs(), theatreCatalog(), ...extra] };
}

async function play(t: TestSession, rounds = 500, counts = false) {
  const seen = new Set<string>();
  const asked = new Map<string, TeamMessage>();
  const me = refOfBody(t.session.caseDef, t.session.state, PRIMARY_ACTOR) as string;
  const operate = async (op: ProcedureOp) => { const r = await t.session.run({ type: "clinical_action", action: { type: "operate", op } }); expect(msgsOf(r, "error"), JSON.stringify(op)).toEqual([]); };
  const reply = async (m: TeamMessage, kind: "readback" | "confirm" | "report", text?: string) => { const r = await t.session.run({ type: "team", action: "reply", message: m.id, kind, ...(text ? { text } : {}) }); expect(msgsOf(r, "error")).toEqual([]); };
  for (let i = 0; i < rounds && !t.session.state.procedure?.closed; i++) {
    const fresh = t.session.team()!.state.messages.filter((m) => m.to === PRIMARY_ACTOR && !seen.has(m.id));
    for (const m of fresh) seen.add(m.id);
    let acted = false;
    for (const m of fresh) {
      if (m.kind === "request" && m.about.field) { asked.set(m.thread, m); await reply(m, "readback"); acted = true; }
      else if (m.kind === "request" && m.about.callout) { await reply(m, "confirm", "go on"); acted = true; }
      else if (counts && m.kind === "request" && m.about.item && !m.about.field) { const r = await t.session.run({ type: "team", action: "count" }); log(`team count: ${JSON.stringify(msgsOf(r, "error"))}`); acted = true; }
      else if (m.kind === "confirm" && asked.has(m.thread)) {
        const f = asked.get(m.thread)!.about.field!;
        const ports = t.session.state.procedure!.ports;
        const camera = ports.find((p) => p.role === "camera")!.site;
        if (f.op === "camera") await operate(ports.find((p) => p.site === (f.port ?? camera))?.instrument ? { op: "hand-over", port: f.port ?? camera, to: me } : { op: "insert", port: f.port ?? camera, instrument: "laparoscope" });
        if (f.op === "aim") await operate({ op: "aim", port: camera, at: f.region! });
        if (f.op === "aim" && f.zoom) await operate({ op: "zoom", port: camera, level: f.zoom });
        if (f.op === "zoom") await operate({ op: "zoom", port: camera, level: f.zoom! });
        if (f.op === "pass") await operate({ op: "pass", instrument: f.instrument! });
        if (f.op === "traction") { if (ports.find((p) => p.site === f.port)?.holder !== me) await operate({ op: "hand-over", port: f.port!, to: me }); await operate({ op: "retract", port: f.port!, structure: f.structure!, direction: f.direction!, force: f.force ?? "firm" }); }
        await reply(m, "report", "Done.");
        acted = true;
      }
    }
    if (!acted) await t.session.run({ type: "team", action: "step" });
  }
}

function dump(name: string, t: TestSession) {
  const st = t.session.team()!.state;
  log(`\n=== ${name}: round ${st.round} closed=${t.session.state.procedure?.closed} status=${countStatus(t.session.state.count)} unsafe=${JSON.stringify(t.session.state.count?.unsafe)}`);
  for (const m of st.messages.filter((m) => m.round >= (st.count?.dueRound ?? 0) - 1)) log(`r${m.round} ${m.from} -> ${m.to} [${m.kind}] ${m.text.en} | ${m.text["zh-CN"]} ${JSON.stringify(m.about)}`);
  log(`count entries: ${JSON.stringify(t.session.state.count?.entries.map((e) => ({ op: e.op, ...(e as any) })))}`);
  log(`ledger: ${JSON.stringify(st.count)}`);
  for (const task of st.tasks.filter((x) => x.kind !== "assist")) log(`task ${task.id} ${task.kind} ${task.owner} ${task.status} ${task.reason ?? ""} ${task.step ?? ""} ${JSON.stringify(task.countAsk ?? null)}`);
  for (const r of st.receipts.filter((r) => r.round >= (st.count?.dueRound ?? 0) - 1)) log(`receipt r${r.round} ${r.actor} ${r.operation} ${r.target ?? ""} ${r.outcome} ${r.code ?? ""} ${r.message}`);
}

describe("explore count at closure", () => {
  it("a: scrub-break, first assistant: nobody counts", async () => {
    writeFileSync(LOG, "");
    const t = await theatreSession({ caseDef: countCase(), settingsPatch: { approvalMode: "bypass" } });
    const r = await t.session.run({ type: "clinical_action", action: { type: "start", seat: "first-assistant", team: "scrub-break" } });
    expect(msgsOf(r, "error")).toEqual([]);
    await play(t);
    dump("a", t);
    await t.session.close();
  }, 300_000);
  it("a2: nobody to count at all", async () => {
    const t = await theatreSession({ caseDef: countCase([{ id: "nobody", name: L("Nobody", "无人"), summary: L("x", "x"), provenance: "authored", absent: ["nurse-1", "nurse-2"] }]), settingsPatch: { approvalMode: "bypass" } });
    const r = await t.session.run({ type: "clinical_action", action: { type: "start", seat: "first-assistant", team: "nobody" } });
    expect(msgsOf(r, "error")).toEqual([]);
    await play(t, 300);
    dump("a2", t);
    await t.session.close();
  }, 300_000);
  for (const counts of [false, true]) {
    it(`c: scrub nurse place, learner counts ${counts}`, async () => {
      const t = await theatreSession({ caseDef: countCase(), settingsPatch: { approvalMode: "bypass" } });
      const r = await t.session.run({ type: "clinical_action", action: { type: "start", seat: "scrub-nurse" } });
      expect(msgsOf(r, "error")).toEqual([]);
      await play(t, 400, counts);
      dump(`c counts=${counts}`, t);
      await t.session.close();
    }, 300_000);
  }
  for (const wand of [true, false]) {
    it(`b: swab gone, wand ${wand}`, async () => {
      const t = await theatreSession({ caseDef: countCase([{ id: "swab-gone", name: L("Swab gone", "纱布不见"), summary: L("x", "x"), provenance: "authored", items: [{ placement: "t-swab", beside: "scrub-gloves", concealed: true }] }]), ...wandWorld(wand), settingsPatch: { approvalMode: "bypass" } });
      const r = await t.session.run({ type: "clinical_action", action: { type: "start", seat: "first-assistant", team: "swab-gone" } });
      expect(msgsOf(r, "error")).toEqual([]);
      await play(t, 400);
      dump(`b wand=${wand}`, t);
      await t.session.close();
    }, 300_000);
  }
});
