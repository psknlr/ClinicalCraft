/**
 * A start the engine refused, in the learner's own words (docs/TEAM.md §1): core's reason for it (`START_REFUSALS`, on
 * `action.rejected` and `ReduceResult.rejected`) worded in the session's language — people by the names the facility
 * gives them, places by their titles, line-ups by their names and the case's own team as such. Never an id: what a
 * learner typed (a line-up they asked for) is said as they typed it. The engine's English `message` stays where it is,
 * in the protocol's events and the transcript.
 */
import { canonicalPosition, POSITION_TITLES, START_REFUSALS, staffPosition, t, TEAM_PLACES, type CaseDefinition, type FacilityDefinition, type Place, type RefusalReason, type StartRefusal } from "@clinicalcraft/core";
import { isZh, rt } from "./session/i18n.js";
import { bedsideTeam, leadWords } from "./team-text.js";

/** What a start's refusal is worded from: the case, the facility (people's names; absent: their positions) and the language. */
export interface StartWordsContext {
  caseDef: CaseDefinition;
  facility?: FacilityDefinition | null;
  locale: string;
}

const KEYS: ReadonlySet<string> = new Set(START_REFUSALS);
const PLACES: ReadonlySet<string> = new Set(TEAM_PLACES);

/** Whether a refusal's reason is a start's (`START_REFUSALS`). */
export function isStartRefusal(reason: RefusalReason | undefined): reason is RefusalReason & { key: StartRefusal } {
  return !!reason && KEYS.has(reason.key);
}

/** English starts a sentence with a capital ("The case's own team has no …"); Chinese as it is. */
function sentence(locale: string, words: string): string {
  return isZh(locale) ? words : words.charAt(0).toUpperCase() + words.slice(1);
}

/** A choice of team in words: the case's own (`""`), or a line-up by its name. */
function teamWords(c: CaseDefinition, locale: string, lineup: string): string {
  if (!lineup) return rt(locale, "start.team.own");
  const named = (c.team?.lineups ?? []).find((l) => l.id === lineup);
  return rt(locale, "start.team.lineup", { name: named ? t(named.name, locale) : lineup });
}

/** A member of staff by the name the facility gives them, else by their position — never by their id. */
function whoWords(ctx: StartWordsContext, who: string, place: Place): string {
  const ref = who.replace(/^staff:/u, "");
  const named = ctx.facility?.staff.find((s) => s.id === ref);
  if (named) return t(named.name, ctx.locale);
  const position = staffPosition(ctx.caseDef, ctx.facility, ref);
  return rt(ctx.locale, "start.who.position", { position: t(POSITION_TITLES[position ? canonicalPosition(position) : place], ctx.locale) });
}

/**
 * A start's refusal in the learner's language (`reason`: core's, `START_REFUSALS`), or null for a reason that is not a
 * start's — an older transcript's `member-absent`, any field refusal — or one whose place is not a place in the team.
 */
export function startRefusalText(ctx: StartWordsContext, reason: RefusalReason | undefined): string | null {
  if (!isStartRefusal(reason)) return null;
  const { caseDef: c, locale: L } = ctx;
  const p = reason.params;
  const place = p.place;
  if (place !== undefined ? !PLACES.has(place) : reason.key.startsWith("place-")) return null;
  const title = place !== undefined ? t(POSITION_TITLES[place as Place], L) : "";
  const choice = (key: "place-no-member" | "place-no-part"): string => {
    const team = teamWords(c, L, p.lineup ?? "");
    return p.offered !== undefined
      ? rt(L, `start.reason.${key}`, { team, place: title, offered: teamWords(c, L, p.offered) })
      : rt(L, `start.reason.${key}.none`, { team, place: title });
  };
  switch (reason.key) {
    case "no-team":
      return rt(L, "startOffers.noTeam");
    case "place-no-stand-in":
      // a care team at the bedside: its clinician in charge by the team's name for them, never "you operate"
      return bedsideTeam(c) ? rt(L, "seat.offeredNoneLead", { name: leadWords(c, L) }) : rt(L, "seat.offeredNone");
    case "place-no-member":
    case "place-no-part":
      return sentence(L, choice(reason.key));
    case "place-away":
      return sentence(L, rt(L, "start.reason.place-away", { who: whoWords(ctx, p.who ?? "", place as Place), place: title }));
    case "unknown-variant":
    case "unknown-scenario":
    case "unknown-lineup":
      return rt(L, `start.reason.${reason.key}`, { asked: p.asked ?? "" });
    default:
      return sentence(L, rt(L, `start.reason.${reason.key}`, { place: title }));
  }
}
