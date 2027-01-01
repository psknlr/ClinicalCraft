/**
 * What a structure is made of, to look at: which tissue it is drawn as, and any colour over that tissue's
 * own. Kept in one place because the rule that matters is a plain one and was once got wrong in a corner:
 * dead tissue is dark and dull wherever it is drawn, the thing being taken out included. A record that
 * calls the fascia black must not show a learner healthy cream.
 */
import type { LapSceneSpec } from "../contracts.js";
import type { TissueKind } from "./tissue.js";

type Tint = LapSceneSpec["organs"][number]["tint"];

/** Which of the engine's tissues each kind of structure is drawn as. */
export const TISSUE: Record<Tint, TissueKind> = {
  liver: "liver",
  gallbladder: "gallbladder",
  bowel: "bowel",
  stomach: "bowel",
  plate: "plate",
  ligament: "fat",
  tissue: "fat",
  muscle: "wall",
  fascia: "plate",
  gland: "gallbladder",
};

/** A colour over the tissue's own, where the case names what the tissue is. */
export const LOOK_TINT: Partial<Record<Tint, readonly [number, number, number]>> = {
  muscle: [1.05, 0.52, 0.46],
  fascia: [1.02, 0.98, 0.92],
  gland: [1.0, 0.92, 0.86],
};

/** Dead tissue: almost black, and with no shine on it. */
export const DEAD_TINT = [0.1, 0.11, 0.1] as const;

/**
 * How a structure is painted over the tissue it is drawn as. `dullTint` makes a named colour matte as well,
 * which suits a lump of muscle but not a flat sheet. Dead is dark and dull whatever is asked for.
 */
export function paintFor(o: { tint: Tint; dead?: boolean }, dullTint = false): { tint?: readonly [number, number, number]; dull?: boolean } {
  if (o.dead) return { tint: DEAD_TINT, dull: true };
  const named = LOOK_TINT[o.tint];
  if (!named) return {};
  return dullTint ? { tint: named, dull: true } : { tint: named };
}

/**
 * How the thing being taken out is painted. It used to be drawn as a gallbladder whatever it was, which
 * is why the dead fascia of a debridement came out healthy cream: a specimen is tissue like any other.
 */
export function specimenTissue(o: { tint: Tint; dead?: boolean }): { kind: TissueKind; tint?: readonly [number, number, number]; dull?: boolean } {
  return { kind: o.dead ? TISSUE[o.tint] : "gallbladder", ...paintFor(o, true) };
}

/** Is this how dead tissue looks: dark and without shine? */
export const looksDead = (paint: { tint?: readonly [number, number, number]; dull?: boolean }): boolean =>
  paint.dull === true && !!paint.tint && paint.tint.every((c) => c <= 0.2);
