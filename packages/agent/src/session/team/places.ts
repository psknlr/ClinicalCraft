/**
 * What a session needs before it lets the learner take a place in the care team (docs/TEAM.md §1, docs/PROTOCOL.md
 * §3.1): while the learner holds a place the stand-in surgeon operates, through the team's caller (`TEAM_CALLER`) —
 * so a session whose permission settings would refuse that caller's steps (plan mode, a practice scope that leaves the
 * operation out, a deny rule matching `operate` or `observe_field`) refuses the place at the start, saying why, and a
 * change of the settings that would (`configure`) is refused while the place is held: the stand-in never meets a
 * refusal by a rule in the middle of the operation.
 */
import { memberBody, normaliseStep, POSITION_TITLES, standInOf, t, type Place, type ProcedureOp } from "@clinicalcraft/core";
import { checkPermission } from "../../permissions.js";
import type { ResolvedSettings } from "../../settings/schema.js";
import { rt } from "../i18n.js";
import type { SessionKernel } from "../kernel.js";
import { TEAM_CALLER } from "./callout.js";
import { planOf } from "./operator-plan.js";

/** Steps the stand-in may take besides the reference's own (`./operator.ts`): taking a port back, the camera, an injury said aloud, suction. */
const STAND_IN_EXTRAS: readonly ProcedureOp[] = [
  { op: "hand-over", port: "A" },
  { op: "aim", port: "A" },
  { op: "zoom", port: "A", level: "wide" },
  { op: "recognise", injury: "bleeding" },
  { op: "suction", port: "C" },
  { op: "irrigate", port: "C" },
];

/**
 * Why the session's permission settings — the session's own, or `settings` a change would bring — would refuse the
 * stand-in surgeon's steps (the ladder's own reason, in `locale`: by default the session's language), or null: the
 * reference's operative steps and the stand-in's own, and its look at the field, as the team's caller with the
 * stand-in's body would ask them.
 */
export function standInRefusal(k: SessionKernel, id: string, seat: Place, settings: ResolvedSettings = k.settings, locale: string = k.locale): string | null {
  // no stand-in named: the engine refuses the place itself, saying why
  if (!standInOf(k.caseDef)) return null;
  const s = settings;
  const ctx = { ...k.tools.context(TEAM_CALLER, id, undefined, { actorId: memberBody(k.caseDef, { seat }, "surgeon") }), locale };
  const steps = [...planOf(k.caseDef.solution, { normalise: (op, actor) => normaliseStep(k.caseDef, { seat }, op, actor) }).map((x) => x.op), ...STAND_IN_EXTRAS];
  const seen = new Set<string>();
  const calls: [string, Record<string, unknown>][] = [["observe_field", {}]];
  for (const op of steps) {
    if (seen.has(op.op)) continue;
    seen.add(op.op);
    calls.push(["operate", { ...op }]);
  }
  for (const [name, args] of calls) {
    const tool = k.registry.get(name);
    if (!tool) continue;
    const check = checkPermission(tool, args as never, ctx, s.approvalMode, s.practiceScope, s.permissions);
    if (check.decision === "deny") return check.reason;
  }
  return null;
}

/**
 * Why the session refuses a start in `seat` before the engine judges it (docs/TEAM.md §1), in `locale` (by default the
 * session's language): a place in the team works with bodies at the table — in-world mode only (`not_embodied`) —,
 * and the stand-in surgeon operates meanwhile, so settings that would stop its steps refuse the place now
 * (`permission_denied`, `standInRefusal`); null when neither does. The start's own refusal (`learner.ts`) is these
 * words, so a front-end that shows a refused start again in another language asks for them there
 * (`ClinicalSession.placeStartRefusal`).
 */
export function placeStartRefusal(k: SessionKernel, id: string, seat: Place, locale: string = k.locale): { code: "not_embodied" | "permission_denied"; message: string } | null {
  const place = t(POSITION_TITLES[seat], locale);
  if (!k.embodied) return { code: "not_embodied", message: rt(locale, "action.denied", { reason: rt(locale, "place.notEmbodied", { place }) }) };
  const refused = standInRefusal(k, id, seat, k.settings, locale);
  return refused ? { code: "permission_denied", message: rt(locale, "action.denied", { reason: rt(locale, "place.standInRefused", { place, reason: refused }) }) } : null;
}
