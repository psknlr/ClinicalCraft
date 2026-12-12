/**
 * A start the engine refused, in the learner's words (`startRefusalText`; docs/TEAM.md §1): core's reasons
 * (`START_REFUSALS`) worded in both languages — people by the facility's names (without a facility: by their position),
 * places by their titles, line-ups by their names, the case's own team as such — and never an id; a reason that is not
 * a start's (an older transcript's `member-absent`, a field refusal) is not worded here.
 */
import { describe, expect, it } from "vitest";
import { createSession, reduce, START_REFUSALS, type CaseDefinition, type ClinicalAction, type RefusalReason } from "@clinicalcraft/core";
import { STROKE } from "./__fixtures__/stroke-inform.js";
import { loadContent } from "./node/index.js";
import { theatreCase, theatreFacility } from "./session/__fixtures__/theatre.js";
import { isStartRefusal, startRefusalText } from "./start-words.js";

const c = theatreCase();
const facility = theatreFacility();

/** The reason core gives for refusing `start` on a fresh encounter of `k`. */
function reasonOf(k: CaseDefinition, start: Extract<ClinicalAction, { type: "start" }>): RefusalReason | undefined {
  const r = reduce(k, createSession(k), start);
  expect(r.rejected, JSON.stringify(start)).toBeDefined();
  return r.rejected!.reason;
}

/** Ids a learner must never read: staff, places, line-ups, team scenarios. */
const IDS = /nurse-2|doc-[0-9]|staff:|three-surgeons|scrub-break|second-away|first-assistant|second-assistant|scrub-nurse/u;

describe("a refused start in the learner's words", () => {
  it("an absent member by the facility's name for them; without a facility, by their position — in both languages", () => {
    const away = reasonOf(c, { type: "start", seat: "scrub-nurse", team: "scrub-break" });
    expect(away).toEqual({ key: "place-away", params: { place: "scrub-nurse", who: "nurse-2" } });
    expect(startRefusalText({ caseDef: c, facility, locale: "en" }, away)).toBe("Chen Yu is not here in this encounter: the scrub nurse's place is not offered.");
    expect(startRefusalText({ caseDef: c, facility, locale: "zh-CN" }, away)).toBe("本次接诊中陈雨不在场：不提供洗手护士岗位。");
    expect(startRefusalText({ caseDef: c, locale: "en" }, away)).toBe("The scrub nurse is not here in this encounter: the scrub nurse's place is not offered.");
    expect(startRefusalText({ caseDef: c, facility: null, locale: "zh-CN" }, away)).toBe("本次接诊中洗手护士不在场：不提供洗手护士岗位。");
  });

  it("a place the chosen team lacks, or one nothing in the operation is asked of: the team that offers it, by its words", () => {
    const none = reasonOf(c, { type: "start", seat: "second-assistant" });
    expect(none).toEqual({ key: "place-no-member", params: { place: "second-assistant", lineup: "", offered: "three-surgeons" } });
    expect(startRefusalText({ caseDef: c, facility, locale: "en" }, none)).toBe("The case's own team has no second assistant: choose the line-up “Three surgeons” to take that place.");
    expect(startRefusalText({ caseDef: c, facility, locale: "zh-CN" }, none)).toBe("病例原有团队中没有第二助手：选择团队配置“Three surgeons”才能担任该岗位。");
    const part = reasonOf(c, { type: "start", seat: "first-assistant", lineup: "three-surgeons" });
    expect(part).toEqual({ key: "place-no-part", params: { place: "first-assistant", lineup: "three-surgeons", offered: "" } });
    expect(startRefusalText({ caseDef: c, facility, locale: "en" }, part)).toBe("With the line-up “Three surgeons”, nothing in this operation is asked of the first assistant: choose the case's own team to take that place.");
    expect(startRefusalText({ caseDef: c, facility, locale: "zh-CN" }, part)).toBe("团队配置“Three surgeons”下，本手术中没有需要第一助手做的事：选择病例原有团队才能担任该岗位。");
    // no team offers it: said so, with no team to choose
    expect(startRefusalText({ caseDef: c, locale: "en" }, { key: "place-no-part", params: { place: "first-assistant", lineup: "three-surgeons" } })).toBe(
      "With the line-up “Three surgeons”, nothing in this operation is asked of the first assistant: choose another place.",
    );
    expect(startRefusalText({ caseDef: c, locale: "zh-CN" }, { key: "place-no-member", params: { place: "second-assistant", lineup: "" } })).toBe("病例原有团队中没有第二助手，本次接诊中本病例团队的任何团队配置都不提供该岗位。");
  });

  it("what the learner asked for, as they typed it; the rest by the place's title", () => {
    const lineup = reasonOf(c, { type: "start", seat: "first-assistant", lineup: "bogus" });
    expect(startRefusalText({ caseDef: c, locale: "en" }, lineup)).toBe("This case's team has no line-up “bogus”.");
    expect(startRefusalText({ caseDef: c, locale: "zh-CN" }, lineup)).toBe("本病例团队没有团队配置“bogus”。");
    expect(startRefusalText({ caseDef: c, locale: "en" }, reasonOf(c, { type: "start", team: "bogus" }))).toBe("This case's team has no team scenario “bogus”.");
    expect(startRefusalText({ caseDef: c, locale: "en" }, reasonOf(c, { type: "start", variant: "bogus" }))).toBe("This case has no anatomical variant “bogus”.");
    expect(startRefusalText({ caseDef: c, locale: "en" }, { key: "place-variant", params: { place: "first-assistant" } })).toBe("The first assistant's place is offered with the case's own anatomy only, not with an anatomical variant.");
    expect(startRefusalText({ caseDef: c, locale: "zh-CN" }, { key: "place-variant", params: { place: "first-assistant" } })).toBe("第一助手岗位只在本病例原有解剖下提供，解剖变异时不提供。");
    expect(startRefusalText({ caseDef: c, locale: "en" }, { key: "place-untouched", params: { place: "scrub-nurse" } })).toBe(
      "A place in the team is taken at the start of a new encounter: start a new encounter as the scrub nurse.",
    );
  });

  it("a case with no care team, and one with no stand-in surgeon: the case's own words for it", async () => {
    const solo = { ...c, team: undefined } as CaseDefinition;
    const noTeam = reasonOf(solo, { type: "start", seat: "first-assistant" });
    expect(noTeam).toEqual({ key: "no-team", params: {} });
    expect(startRefusalText({ caseDef: solo, locale: "en" }, noTeam)).toBe("This case has no care team: no place in the team, line-up or team scenario to choose (only the operating surgeon's place).");
    expect(startRefusalText({ caseDef: c, locale: "en" }, { key: "place-no-stand-in", params: { place: "first-assistant" } })).toBe("This case offers no place in the team: you operate.");
    // a care team at the bedside: its clinician in charge by the team's name for them
    const stroke = (await loadContent()).cases.get(STROKE)!.def;
    expect(stroke.team).toBeDefined();
    expect(startRefusalText({ caseDef: stroke, locale: "en" }, { key: "place-no-stand-in", params: { place: "scrub-nurse" } })).toMatch(/^This case offers no place in the team: you are (?!.*operate)/u);
  });

  it("every start refusal, word for word in both languages — the forms with a team to choose and with none", () => {
    const place = "first-assistant";
    const words: [RefusalReason, string, string][] = [
      [{ key: "already-started", params: {} }, "This encounter has already started: a place in the team, a line-up, a team scenario or an anatomical variant is chosen when a new encounter starts.", "本次接诊已经开始：团队岗位、团队配置、团队情境或解剖变异须在新接诊开始时选择。"],
      [{ key: "unknown-variant", params: { asked: "bogus" } }, "This case has no anatomical variant “bogus”.", "本病例没有解剖变异“bogus”。"],
      [{ key: "unknown-scenario", params: { asked: "bogus" } }, "This case's team has no team scenario “bogus”.", "本病例团队没有团队情境“bogus”。"],
      [{ key: "unknown-lineup", params: { asked: "bogus" } }, "This case's team has no line-up “bogus”.", "本病例团队没有团队配置“bogus”。"],
      [{ key: "no-team", params: {} }, "This case has no care team: no place in the team, line-up or team scenario to choose (only the operating surgeon's place).", "本病例没有手术团队：没有可选的团队岗位、团队配置或团队情境（只能担任主刀医生）。"],
      [{ key: "place-no-stand-in", params: { place } }, "This case offers no place in the team: you operate.", "本病例不提供团队中的岗位：由你主刀。"],
      [{ key: "place-untouched", params: { place } }, "A place in the team is taken at the start of a new encounter: start a new encounter as the first assistant.", "团队岗位须在新接诊开始时选择：请以第一助手身份开始新的接诊。"],
      [{ key: "place-no-reference", params: { place } }, "This case was loaded without the steps a place in the team joins along: only the operating surgeon's place is offered.", "本病例加载时不含团队岗位加入所需的步骤：只能担任主刀医生。"],
      [{ key: "place-variant", params: { place } }, "The first assistant's place is offered with the case's own anatomy only, not with an anatomical variant.", "第一助手岗位只在本病例原有解剖下提供，解剖变异时不提供。"],
      [{ key: "place-no-member", params: { place: "second-assistant", lineup: "", offered: "three-surgeons" } }, "The case's own team has no second assistant: choose the line-up “Three surgeons” to take that place.", "病例原有团队中没有第二助手：选择团队配置“Three surgeons”才能担任该岗位。"],
      [{ key: "place-no-member", params: { place: "second-assistant", lineup: "" } }, "The case's own team has no second assistant, and no line-up of this case's team offers that place in this encounter.", "病例原有团队中没有第二助手，本次接诊中本病例团队的任何团队配置都不提供该岗位。"],
      [{ key: "place-away", params: { place: "scrub-nurse", who: "nurse-2" } }, "Chen Yu is not here in this encounter: the scrub nurse's place is not offered.", "本次接诊中陈雨不在场：不提供洗手护士岗位。"],
      [{ key: "place-no-part", params: { place, lineup: "three-surgeons", offered: "" } }, "With the line-up “Three surgeons”, nothing in this operation is asked of the first assistant: choose the case's own team to take that place.", "团队配置“Three surgeons”下，本手术中没有需要第一助手做的事：选择病例原有团队才能担任该岗位。"],
      [{ key: "place-no-part", params: { place, lineup: "three-surgeons" } }, "With the line-up “Three surgeons”, nothing in this operation is asked of the first assistant: choose another place.", "团队配置“Three surgeons”下，本手术中没有需要第一助手做的事：请选择其他岗位。"],
      [{ key: "place-join", params: { place } }, "The team cannot be brought to where the first assistant joins in this case: only the operating surgeon's place can be taken.", "本病例无法把团队带到第一助手加入的时刻：只能担任主刀医生。"],
    ];
    // every key, the two forms of a choice included
    expect(new Set(words.map(([r]) => r.key))).toEqual(new Set(START_REFUSALS));
    for (const [reason, en, zh] of words) {
      const label = `${reason.key} ${JSON.stringify(reason.params)}`;
      expect(startRefusalText({ caseDef: c, facility, locale: "en" }, reason), label).toBe(en);
      expect(startRefusalText({ caseDef: c, facility, locale: "zh-CN" }, reason), label).toBe(zh);
    }
  });

  it("never an id, in either language, for every start refusal; a reason that is not a start's is not worded here", () => {
    const params = { place: "scrub-nurse", lineup: "three-surgeons", offered: "", who: "nurse-2", asked: "x" };
    for (const key of START_REFUSALS)
      for (const locale of ["en", "zh-CN"]) {
        const words = startRefusalText({ caseDef: c, facility, locale }, { key, params });
        expect(words, key).toBeTruthy();
        expect(words, `${key} ${locale}`).not.toMatch(IDS);
      }
    expect(isStartRefusal({ key: "member-absent", params: {} })).toBe(false);
    expect(startRefusalText({ caseDef: c, locale: "en" }, { key: "member-absent", params: { place: "scrub-nurse" } })).toBeNull();
    expect(startRefusalText({ caseDef: c, locale: "en" }, { key: "needs-control", params: { who: "doc-1", control: "camera" } })).toBeNull();
    expect(startRefusalText({ caseDef: c, locale: "en" }, undefined)).toBeNull();
    // a place that is not a place in the team: not worded (never echoed)
    expect(startRefusalText({ caseDef: c, locale: "en" }, { key: "place-away", params: { place: "nurse-2", who: "nurse-2" } })).toBeNull();
  });
});
