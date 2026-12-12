/**
 * A place in the care team at the start of an encounter (docs/EMBODIED.md §2.1, docs/TEAM.md §1) — pure: what the
 * intro's picker offers for a case (core's `seatsOf` once the full case is loaded and its places can be judged — a case
 * served without its solution once its place path has come —; before, its index entry's `seats` and `lineups`, with a
 * team scenario chosen less the places whose member it makes absent), why a place asked for is not
 * offered (`placeUnavailable`, in the learner's words: `unavailableWords`), the choices a page address makes (`?team=`,
 * `?seat=`, `?lineup=`), the `start` the web sends, and a saved encounter's own place. The operating surgeon's place is
 * the learner as always — no place recorded (`start {seat: "surgeon"}` is normalised away) —, so it is the picker's
 * default and never sent. In in-world mode a place the case does not offer with the line-up and team scenario chosen is
 * never sent: the start is held back (`app.startCase`) and the picker says why; any other the session says whether it
 * can be taken, in its words. Out of in-world mode a place asked for (`?seat=`, `__QA__.start`: there is no picker) is
 * sent, offered or not, and the session refuses it (`not_embodied`).
 */
import type { TeamOp } from "@clinicalcraft/agent";
import { canJoinTeam, canonicalPosition, effectiveTeam, isSterilePosition, partJudged, placeMember, seatsOf, TEAM_PLACES, type CaseDefinition, type ClinicalAction, type Place, type SessionState } from "@clinicalcraft/core";
import { ct, joinList, tr } from "../i18n/index.js";
import type { CaseCard } from "./content.js";

/** The start's own choices besides the case and the facility (null: none). */
export interface StartChoice {
  /** A team scenario (`?team=`, a facilitator's). */
  team: string | null;
  /** A place in the team (never the operating surgeon's: that is no place). */
  seat: Place | null;
  /** A line-up of the case's team. */
  lineup: string | null;
}

/**
 * A start in a place that did not happen (`app.placeRefusal`, shown under the intro's picker): the case, the place, a
 * saved encounter's (`resume`: Continue), and why — worded when shown, in the UI language as it is then.
 */
export interface PlaceRefusal {
  caseId: string;
  seat: Place;
  resume?: boolean;
  /** Why, in the UI language now (the engine's reason, the session's own words in each language, a place path's failure). */
  words: () => string;
}

/** The `start` the web sends: its place, when it has one, is a place in the team (never the operating surgeon's). */
export type StartAction = Omit<Extract<ClinicalAction, { type: "start" }>, "seat"> & { seat?: Place };

/** The place a value names, or null: not a place in the team (the operating surgeon's included — that is no place). */
export function placeOf(value: unknown): Place | null {
  return (TEAM_PLACES as readonly unknown[]).includes(value) ? (value as Place) : null;
}

/** The choices a page address makes for the next new encounter (`?team=`, `?seat=`, `?lineup=`). */
export function startChoiceFromSearch(search: string): StartChoice {
  const q = new URLSearchParams(search);
  const text = (name: string) => q.get(name)?.trim() || null;
  return { team: text("team"), seat: placeOf(text("seat")), lineup: text("lineup") };
}

/**
 * `__QA__.start(case, facility, resume, team, seat, lineup)`'s choices: the place and the line-up are the call's own —
 * not given (the four-argument form a pack's demonstrations call), no place and the case's own team, whatever the
 * page's address or the picker chose —; the team scenario not given keeps the page's (`?team=`), `""` clears it.
 */
export function withStartArgs(choice: StartChoice, team?: string, seat?: string, lineup?: string): StartChoice {
  return {
    team: team === undefined ? choice.team : team || null,
    seat: placeOf(seat),
    lineup: lineup || null,
  };
}

/** A team scenario chosen (null: none), with the full case once it is loaded (null: not yet — the index entry carries no scenario). */
export interface ScenarioOf {
  def: CaseDefinition | null;
  scenario: string | null;
}

/**
 * Whether core's `seatsOf` reads a loaded case as a start in a place will: its team can be joined (`canJoinTeam`) and
 * each place's part in its operation can be judged — it carries the steps the part is judged from (`partJudged`: a case
 * served without its solution has them once its place path is put in, `app.placeCase`), or it has no operation to judge
 * one in.
 */
export function offersJudged(def: CaseDefinition): boolean {
  return !!def.team && canJoinTeam(def) && (partJudged(def) || def.procedure === undefined);
}

/**
 * The places a case offers with a line-up (null: its own team) and the team scenario chosen: core's `seatsOf` once the
 * full case is loaded and its places are judged as the start judges them (`offersJudged`) — the team as it is in that
 * encounter, each place's part in its operation judged so —; before, the card's (the index entry's, judged with
 * everyone present: docs/TEAM.md §9), less the places whose member the team scenario makes absent (core `placeMember`,
 * `effectiveTeam`).
 */
export function placesOffered(card: Pick<CaseCard, "seats" | "lineups">, lineup: string | null, scenario?: ScenarioOf): Place[] {
  const def = scenario?.def ?? null;
  const teamScenario = scenario?.scenario ?? null;
  const choice = { ...(lineup ? { lineup } : {}), ...(teamScenario ? { teamScenario } : {}) };
  if (def && offersJudged(def)) return seatsOf(def, choice).filter((x): x is Place => x !== "surgeon");
  const places = lineup ? (card.lineups.find((l) => l.id === lineup)?.seats ?? []) : card.seats;
  if (!def?.team || !teamScenario) return [...places];
  const present = new Set(effectiveTeam(def, choice).map((m) => m.staff));
  return places.filter((p) => {
    const m = placeMember(def, p, lineup ?? undefined);
    return !m || present.has(m.staff);
  });
}

/**
 * Why a place asked for is not offered (null: it is, or none was asked for) — with the line-up chosen (`choice.lineup`; one
 * the card does not have reads as the case's own team) and the team scenario (`scenario`), read as `placesOffered` reads
 * them (`def`: the full case, once loaded):
 * - `lineup` — it is offered with other teams in this team scenario (`offered`: null the case's own team, else a line-up
 *   id, in the card's order): another line-up chosen takes it;
 * - `scenario` — it is offered with the case's teams, but not in this encounter's team scenario (its member is absent,
 *   or has no part with the team as it is then);
 * - `case` — the case does not offer it with any of its teams.
 */
export type PlaceUnavailable = { why: "lineup"; offered: (string | null)[] } | { why: "scenario" } | { why: "case" };

/** Why a place asked for is not offered with the line-up and team scenario chosen (`PlaceUnavailable`), or null. */
export function placeUnavailable(card: Pick<CaseCard, "seats" | "lineups">, choice: Pick<StartChoice, "seat" | "lineup">, scenario?: string | null, def?: CaseDefinition | null): PlaceUnavailable | null {
  const seat = choice.seat;
  if (!seat) return null;
  const lineup = choice.lineup && card.lineups.some((l) => l.id === choice.lineup) ? choice.lineup : null;
  const teams = [null, ...card.lineups.map((l) => l.id)];
  const offeredWith = (team: string | null, teamScenario: string | null) => placesOffered(card, team, { def: def ?? null, scenario: teamScenario }).includes(seat);
  if (offeredWith(lineup, scenario ?? null)) return null;
  const offered = teams.filter((team) => team !== lineup && offeredWith(team, scenario ?? null));
  if (offered.length > 0) return { why: "lineup", offered };
  if (scenario && teams.some((team) => offeredWith(team, null))) return { why: "scenario" };
  return { why: "case" };
}

/**
 * Why a place is not offered in the learner's words (docs/GLOSSARY.md "team scenario", "the case's own team"): the teams
 * it is offered with — the case's own, its line-ups by their names —, not in this encounter's team scenario, or not by
 * this case.
 */
export function unavailableWords(why: PlaceUnavailable, card: Pick<CaseCard, "lineups">): string {
  if (why.why === "scenario") return tr("intro.place.notInScenario");
  if (why.why === "case") return tr("intro.place.notInCase");
  const name = (id: string | null) => {
    const l = id ? card.lineups.find((x) => x.id === id) : undefined;
    return l ? tr("intro.place.lineupNamed", { name: ct(l.name) }) : tr("intro.place.ownTeam");
  };
  return tr("intro.place.offeredWith", { teams: joinList(why.offered.map(name)) });
}

/** Whether a case's card offers any place in the team, with its own team or with a line-up. */
export function offersPlaces(card: Pick<CaseCard, "seats" | "lineups">): boolean {
  return card.seats.length > 0 || card.lineups.some((l) => l.seats.length > 0);
}

/** What the intro's picker shows for a case: the line-ups (and the one chosen), the places they offer (and the one chosen). */
export interface PlacePicker {
  /** The case's line-ups (empty: no line-up row). */
  lineups: CaseCard["lineups"];
  lineup: string | null;
  /** The places offered with the line-up and the team scenario chosen (the operating surgeon's, the default, comes first and is not listed). */
  places: Place[];
  seat: Place | null;
  /**
   * A place asked for (the picker, the page's address, `__QA__.start`) that is not offered with that line-up or team
   * scenario: shown as chosen, saying so and why (`placeUnavailable`) — never sent: a new encounter cannot be started in
   * it (`app.startCase` holds the start back; a save's Continue is not a new start) (null: none).
   */
  unavailable: Place | null;
}

/**
 * The intro's place picker for a case (null: no rows) — shown only in in-world mode for a case that offers places in
 * its team (docs/EMBODIED.md §2.1). A line-up the case does not have reads as its own team; a place asked for that the
 * case does not offer with the line-up or the team scenario chosen (`scenario`: the full case read once loaded) is shown
 * as chosen but not offered (`unavailable`), so the picker never says a start other than the one asked for.
 */
export function placePicker(card: Pick<CaseCard, "seats" | "lineups">, embodied: boolean, choice: Pick<StartChoice, "seat" | "lineup">, scenario?: ScenarioOf): PlacePicker | null {
  if (!embodied || !offersPlaces(card)) return null;
  const lineup = choice.lineup && card.lineups.some((l) => l.id === choice.lineup) ? choice.lineup : null;
  const places = placesOffered(card, lineup, scenario);
  const seat = choice.seat && places.includes(choice.seat) ? choice.seat : null;
  return { lineups: card.lineups, lineup, places, seat, unavailable: choice.seat && !seat ? choice.seat : null };
}

/**
 * The `start` of a new encounter: the team scenario and the line-up when the case has them (others are dropped, as
 * `?team=` always was); a place asked for whenever the case has a care team — given its library card, one that offers
 * places at all (a page's `?seat=` leaves a case with none as it is). Whether it is sent is `app.startCase`'s: in
 * in-world mode a place the case does not offer with the line-up and team scenario chosen (`placeUnavailable`) holds
 * the start back — nothing is sent, and the picker says why —; any other is sent, and the session says whether it can
 * be taken now (the settings), its words shown. Out of in-world mode it is sent, offered or not, and the session
 * refuses any place (`not_embodied`).
 */
export function startAction(c: Pick<CaseDefinition, "team">, choice: StartChoice, card?: Pick<CaseCard, "seats" | "lineups">): StartAction {
  const team = choice.team && c.team?.scenarios.some((x) => x.id === choice.team) ? choice.team : null;
  const lineup = choice.lineup && (c.team?.lineups ?? []).some((l) => l.id === choice.lineup) ? choice.lineup : null;
  const seat = choice.seat && c.team && (!card || offersPlaces(card)) ? choice.seat : null;
  return { type: "start", ...(team ? { team } : {}), ...(seat ? { seat } : {}), ...(lineup ? { lineup } : {}) };
}

/**
 * The `start` an encounter sends now — the one worked out when the start began (`start`) — or null: none, it has
 * started already (a resumed save among them) or finished. A place's start runs once, and so does the first-person
 * view's move to the team's table that follows it.
 */
export function pendingStart(s: Pick<SessionState, "started" | "finished">, start: StartAction): StartAction | null {
  return !s.started && !s.finished ? start : null;
}

/**
 * The pace the care team begins at for a new encounter's start (`startAppSession`'s `embodied.teamPace`; agent
 * `SessionOptions.embodied.teamPace`): `step` for a start in a place — the start takes no team round, so nothing the
 * stand-in surgeon does (its call-out before a critical step: an approval waiting on the learner) is asked before the
 * encounter is entered and the call-out card can answer it —; undefined otherwise: the session's own pace (a resumed
 * encounter's team keeps the pace it was saved at). The terminal opens a place's session the same way (cli `place.ts`).
 */
export function startPace(start: StartAction | null): "step" | undefined {
  return start?.seat ? "step" : undefined;
}

/**
 * The op that lets the care team go on at its own pace (`team resume`: autonomy `auto`, then its rounds), sent once the
 * encounter is entered and the call-out card can answer the stand-in — after a place was taken at this start
 * (`startPace`); null otherwise (no place, a start refused, a resumed encounter). `session.ts` `letTeamGoOn` sends it
 * and saves the encounter once it is in force.
 */
export function teamGoesOn(s: Pick<SessionState, "seat">, start: StartAction | null): TeamOp | null {
  return startPace(start) && s.seat ? { type: "team", action: "resume" } : null;
}

/** The place and line-up a saved encounter was started with (its recorded `start`; none: the operating surgeon's). */
export function savedPlace(actions: readonly unknown[] | null | undefined): { seat: Place | null; lineup: string | null } {
  const start = (actions ?? []).find((a): a is { type: "start"; seat?: unknown; lineup?: unknown } => !!a && typeof a === "object" && (a as { type?: unknown }).type === "start");
  return { seat: placeOf(start?.seat), lineup: typeof start?.lineup === "string" ? start.lineup : null };
}

/**
 * What the player's first-person hand is dressed in for the place they hold (`WorldApi.setPlayerWear`): scrubbed at the
 * sterile field in a place core counts sterile (`isSterilePosition`: first and second assistant, scrub nurse) — gloved,
 * a gown's sleeve, no stethoscope —; otherwise as always (operating, no place recorded: the white coat and the
 * stethoscope).
 */
export function heldWear(seat: Place | null | undefined): "bedside" | "sterile" {
  return seat && isSterilePosition(canonicalPosition(seat)) ? "sterile" : "bedside";
}
