/** Who lies where: every bed of the two hospitals, every case. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readHospitals } from "../../scripts/hospital-data.js";
import { admit, bedside, bedsFor, fill, keep, patientAt, slotOf, type Entry } from "./rounds.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../content");
const has = (f: string): boolean => fs.existsSync(path.join(root, f));
const both = (x: string) => ({ en: x, "zh-CN": x });
const entries = fs.readdirSync(path.join(root, "cases")).filter((id) => has(`cases/${id}/case.json`)).sort().map((id) => {
  const c = JSON.parse(fs.readFileSync(path.join(root, `cases/${id}/case.json`), "utf8")) as { setting: Entry["setting"]; patient: { appearance: Entry["appearance"]; posture?: Entry["posture"] } };
  return { id, file: "", setting: c.setting, name: both(id), about: both("x"), complaint: both("y"), tag: both("z"), appearance: c.patient.appearance, posture: c.patient.posture, vitals: {} as Entry["vitals"], minutes: 20, ...(has(`operations/${id}.json`) ? { operation: both("op") } : {}) } satisfies Entry as Entry;
});
const { facilities } = readHospitals();
const operations = new Set(entries.filter((e) => e.operation).map((e) => e.id));

describe.each(facilities.map((f) => [f.id, f] as const))("the beds of %s", (_id, f) => {
  const slots = f.patientSlots, seats = fill(entries, slots);

  it("opens with each patient once, everyone with an operation among them", () => {
    const who = Object.values(seats);
    expect(new Set(who).size).toBe(who.length);
    for (const id of operations) expect(who).toContain(id);
    for (const s of slots) if (entries.some((e) => s.accepts.includes(e.setting))) expect(seats[s.id], s.id).toBeTruthy();
  });

  it("finds any of the cases a bed, its own kind when there is one", () => {
    for (const e of entries) {
      const r = admit(e, seats, slots, new Set(), operations), bed = slots.find((s) => s.id === r.slot)!;
      expect(r.seats[r.slot]).toBe(e.id);
      if (slots.some((s) => s.accepts.includes(e.setting))) expect(bed.accepts, e.id).toContain(e.setting);
      expect(bedsFor(e, slots).length).toBeGreaterThan(0);
    }
  });

  it("never puts a patient someone has started on out of bed while another bed will do", () => {
    const ward = slots.filter((s) => s.accepts.includes("inpatient")), begun = new Set(ward.slice(0, -1).map((s) => seats[s.id]!));
    const next = entries.find((e) => e.setting === "inpatient" && !slotOf(seats, e.id))!;
    const r = admit(next, seats, slots, begun, operations);
    for (const id of begun) expect(slotOf(r.seats, id)).not.toBeNull();
  });

  it("keeps a saved round, and drops what no longer exists", () => {
    expect(keep(seats, entries, slots)).toEqual(seats);
    expect(keep({ ...seats, nowhere: "x", [slots[0]!.id]: "gone" }, entries, slots)?.[slots[0]!.id]).toBeUndefined();
    expect(keep("rubbish", entries, slots)).toBeNull();
  });

  it("lays a patient down where there is a bed to lie in", () => {
    for (const s of slots) if (s.posture === "lying") expect(patientAt(entries[0]!, s, "en").posture).toBe("lying");
  });
});

it("stands beside a bed, looking at who is in it, and on the other side when the first is taken", () => {
  const slot = { x: 4, z: -2, rot: 0, posture: "lying" }, bed = { w: 1, d: 2 };
  const a = bedside(slot, bed, () => true), b = bedside(slot, bed, (x) => x < 4);
  expect(Math.hypot(a.x - 4, a.z + 2)).toBeGreaterThan(1);
  expect(Math.sign(a.x - 4)).toBe(-Math.sign(b.x - 4));
  for (const s of [a, b]) {
    // yaw 0 looks towards −z
    const ahead = { x: -Math.sin(s.yaw), z: -Math.cos(s.yaw) }, d = Math.hypot(4 - s.x, -2 - s.z);
    expect((ahead.x * (4 - s.x) + ahead.z * (-2 - s.z)) / d).toBeCloseTo(1, 5);
  }
});
