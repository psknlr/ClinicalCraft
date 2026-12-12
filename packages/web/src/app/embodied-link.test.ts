/**
 * Pure parts of the embodied controller: reading a delegation's outcome from
 * a tool call or a `/delegate` command, and the delegation task names.
 */
import { describe, expect, it } from "vitest";
import { setLocale } from "../i18n/index.js";
import { BODY_TOOLS, delegationOf, staffLabel, trTask } from "./embodied-link.js";

describe("delegations", () => {
  const d = { staffId: "staff:ed-nurse", role: "nurse", task: "attach_monitor", status: "completed", steps: [] };

  it("reads the outcome from a delegate_task call and from a /delegate command", () => {
    expect(delegationOf({ delegation: d })).toEqual({ staffId: "staff:ed-nurse", task: "attach_monitor", status: "completed" });
    expect(delegationOf({ ok: true, data: { delegation: d } })).toEqual({ staffId: "staff:ed-nurse", task: "attach_monitor", status: "completed" });
    expect(delegationOf({ ok: false, data: { delegation: { ...d, staffId: null, status: "failed" } } })).toEqual({ staffId: null, task: "attach_monitor", status: "failed" });
    expect(delegationOf({ ok: true, data: null })).toBeNull();
    expect(delegationOf(undefined)).toBeNull();
    expect(delegationOf({ delegation: { task: 3 } })).toBeNull();
    // refused before it started: the session's reason, as it is (for the operating table's tasks: who holds the control)
    const refusal = "Chen Yu is the scrub nurse: Traction is not theirs. In this team the Traction control is held by Dr Abe (first assistant).";
    expect(delegationOf({ ok: false, data: { delegation: { ...d, staffId: "staff:nurse-2", task: "hold_traction", status: "failed", refusal: ` ${refusal} ` } } })).toEqual({ staffId: "staff:nurse-2", task: "hold_traction", status: "failed", refusal });
    expect(delegationOf({ delegation: { ...d, refusal: "  " } })).toEqual({ staffId: "staff:ed-nurse", task: "attach_monitor", status: "completed" });
  });

  it("names the tasks in both languages, unknown ones by id", () => {
    setLocale("zh-CN");
    expect(trTask("attach_monitor")).toBe("连接监护仪");
    setLocale("en");
    expect(trTask("attach_monitor")).toBe("Attach the monitor");
    expect(trTask("juggle")).toBe("juggle");
  });

  it("names staff by role and name in both languages", () => {
    setLocale("zh-CN");
    expect(staffLabel("nurse", "林晓")).toBe("护士林晓");
    setLocale("en");
    expect(staffLabel("nurse", "Lin Xiao")).toBe("Nurse Lin Xiao");
    expect(staffLabel("porter", "Porter Wu")).toBe("Porter Wu");
    expect(staffLabel("unknown-role", "Sam")).toBe("Sam");
  });

  it("a name the facility already qualifies in brackets stands alone: never a role word before it", () => {
    // "Attending Dr Ito (surgeon) is walking to OR 7 …" said the title twice: the name says who they are
    setLocale("en");
    expect(staffLabel("attending", "Dr Ito (surgeon)")).toBe("Dr Ito (surgeon)");
    expect(staffLabel("nurse", "Nurse Lim (scrub)")).toBe("Nurse Lim (scrub)");
    expect(staffLabel("attending", "Dr Ito")).toBe("Attending Dr Ito");
    setLocale("zh-CN");
    expect(staffLabel("attending", "伊藤医生（主刀）")).toBe("伊藤医生（主刀）");
    expect(staffLabel("nurse", "林护士（洗手）")).toBe("林护士（洗手）");
    expect(staffLabel("attending", "伊藤医生")).toBe("上级医师伊藤医生");
    setLocale("en");
  });

  it("pauses real time for the world tools that move a body", () => {
    for (const tool of ["navigate_to", "approach_object", "interact_object", "delegate_task", "execute_skill"]) expect(BODY_TOOLS.has(tool)).toBe(true);
    expect(BODY_TOOLS.has("observe_world")).toBe(false);
  });
});
