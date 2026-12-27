/**
 * How a case is worked with the hands at the bedside (docs/BEDSIDE.md): where on the body each examination of the
 * case is done and with what, how each treatment is given, and which of the case's own findings can be seen or
 * heard there. A scene holds no clinical fact of its own: everything it shows names the finding it comes from, and
 * the finding's words stay the case's.
 */
import { z } from "zod";
import { IdSchema } from "./common.js";

export const BEDSIDE_SCHEMA_ID = "clinicalcraft/bedside@1";

const sided = <T extends string>(names: readonly T[]): `${T}-${"left" | "right"}`[] => names.flatMap((n) => [`${n}-left`, `${n}-right`] as `${T}-${"left" | "right"}`[]);

/** Places on the body, the patient's own left and right. */
export const BODY_PLACES = [
  "face", "forehead", "mouth", "nose", "chin", "scalp", "neck", "trachea", "thyroid",
  "aortic", "pulmonary", "tricuspid", "apex", "sternum",
  "epigastrium", "umbilical", "suprapubic", "back", "sacrum",
  ...sided(["eye", "ear", "cheek", "jaw", "neck-vein", "supraclavicular", "lung-upper", "lung-mid", "lung-base", "chest-side", "upper-belly", "flank", "lower-belly", "groin", "shoulder", "upper-arm", "elbow", "elbow-crease", "forearm", "wrist", "hand", "fingertip", "hip", "thigh", "knee", "shin", "calf", "ankle", "foot", "sole", "toe"] as const),
] as const;
export const BodyPlaceSchema = z.enum(BODY_PLACES as unknown as [string, ...string[]]);
export type BodyPlace = (typeof BODY_PLACES)[number];

/** What an examination is done with. `ask`: the patient is asked to do something. `private`: an intimate examination, never drawn. */
export const EXAM_TOOLS = ["look", "feel", "percuss", "listen", "torch", "scope", "hammer", "fork", "pin", "move", "ask", "vitals", "thermometer", "cuff", "oximeter", "tape", "speak", "private"] as const;
export type ExamTool = (typeof EXAM_TOOLS)[number];

/** What the patient is asked to do. */
export const ASKED = ["raise-arms", "raise-legs", "finger-nose", "smile", "follow-finger", "tongue", "squeeze", "sit-up", "breathe-in", "cough", "count", "walk"] as const;
export type Asked = (typeof ASKED)[number];

/** What is heard through the stethoscope, made by the program from the finding's words. */
export const BODY_SOUNDS = ["breath", "breath-quiet", "breath-none", "breath-bronchial", "crackles", "wheeze", "stridor", "rub", "heart", "heart-irregular", "murmur-systolic", "murmur-diastolic", "murmur-continuous", "gallop", "heart-muffled", "bowel", "bowel-quiet", "bowel-none", "bowel-tinkling", "bruit"] as const;
export type BodySound = (typeof BODY_SOUNDS)[number];

/** How the patient answers a touch. */
export const RESPONSES = ["wince", "guard", "none", "jerk", "jerk-brisk", "jerk-weak", "jerk-none", "stiff", "limp", "plantar-up", "plantar-down", "pupils-react", "pupils-fixed", "pupils-unequal", "weak-left", "weak-right", "weak-both", "paralysed-left", "paralysed-right", "paralysed-both", "droop-left", "droop-right", "unsteady", "cannot"] as const;
export type BodyResponse = (typeof RESPONSES)[number];

export const SKIN_SIGNS = ["bruise", "redness", "rash", "purpura", "wheals", "wound", "ulcer", "necrosis", "pigment", "mottling", "blisters", "scar", "pallor", "crust", "lump", "spiders", "yellow", "puncture", "striae", "blue", "veins", "scaling"] as const;
export type SkinSignKind = (typeof SKIN_SIGNS)[number];

/** Something about the whole patient. */
export const BODY_STATES = ["pale", "flushed", "blue", "yellow", "sweating", "distended", "swollen-legs", "swollen-face", "in-pain", "breathless", "drowsy", "unconscious", "eyes-closed", "droop-left", "droop-right", "ptosis-left", "ptosis-right", "pupils-large", "pupils-small", "pupil-left-large", "pupil-right-large", "neck-veins-full", "lying-still", "restless", "red-eyes", "gaze-left", "gaze-right", "convulsing", "tremor", "breathing-deep", "ventilated", "thin", "obese"] as const;
export type BodyState = (typeof BODY_STATES)[number];

/** How a treatment is given with the hands. `call`: said to a colleague; `sign`: written or agreed; `apply`: something put on, scraped off, loosened or looked at with the gloved hand at a place; `team`: done by the team while the learner directs; `private`: not drawn. */
export const TREATMENT_ACTS = ["cannula", "inject", "infuse", "swallow", "inhale", "mask", "cannula-nose", "airway", "ventilator", "monitor", "electrodes", "raise-bed", "lie-flat", "turn", "dress", "press", "compress-chest", "shock", "tube-nose", "catheter", "drain", "needle", "sample", "warm", "cool", "splint", "wash", "apply", "call", "sign", "tell", "team", "private"] as const;
export type TreatmentAct = (typeof TREATMENT_ACTS)[number];

const FromSchema = z.array(IdSchema).min(1).max(12);
const Point = z.tuple([z.number(), z.number(), z.number()]);

export const BedsideExamSchema = z
  .object({
    tool: z.enum(EXAM_TOOLS),
    /** Every one of them is examined for the finding (none: `ask`, `speak`, `private`). */
    places: z.array(BodyPlaceSchema).max(12).default([]),
    ask: z.enum(ASKED).optional(),
    sound: z.enum(BODY_SOUNDS).optional(),
    /** Beats a minute, when the heart heard is not the patient's own (a baby's before birth). */
    rate: z.number().min(40).max(240).optional(),
    response: z.enum(RESPONSES).optional(),
  })
  .strict();
export type BedsideExam = z.infer<typeof BedsideExamSchema>;

export const BedsideTreatmentSchema = z.object({ act: z.enum(TREATMENT_ACTS), places: z.array(BodyPlaceSchema).max(8).default([]) }).strict();
export type BedsideTreatment = z.infer<typeof BedsideTreatmentSchema>;

export const BedsideSignSchema = z
  .object({
    kind: z.enum(SKIN_SIGNS),
    /** Where: a place, or a point of the body mesh's own rest coordinates (decimetres). */
    place: BodyPlaceSchema.optional(),
    at: Point.optional(),
    /** Half-sizes (decimetres). */
    size: Point,
    strength: z.number().min(0.05).max(1).default(1),
    /** Raised (or, negative, sunken) by this much (mm). */
    raised: z.number().min(-10).max(45).optional(),
    along: Point.optional(),
    /** The examination findings of the case it pictures: shown only in phases that have one of them. */
    from: FromSchema,
    /** Phases between two of those findings, where it is still there though nobody writes it down again. */
    through: z.array(IdSchema).max(6).optional(),
  })
  .strict()
  .refine((s) => (s.place === undefined) !== (s.at === undefined), { message: "a sign has a place or a point, not both" });
export type BedsideSign = z.infer<typeof BedsideSignSchema>;

export const BedsideStateSchema = z.object({ what: z.enum(BODY_STATES), amount: z.number().min(0.05).max(1).default(0.7), from: FromSchema, /** As for a sign. */ through: z.array(IdSchema).max(6).optional() }).strict();

export const BedsideSceneSchema = z
  .object({
    schema: z.literal(BEDSIDE_SCHEMA_ID),
    case: IdSchema,
    /** The case version it was written for. */
    caseVersion: z.string().min(1),
    /** How far the bed's back is raised to begin with (degrees). */
    raise: z.number().min(0).max(80).default(25),
    /** A pregnancy that shows, as the case records it (its history or title counts), and the phases it shows in. */
    pregnant: z.object({ weeks: z.number().min(12).max(43), phases: z.array(IdSchema).min(1) }).strict().optional(),
    /** A limb the patient has lost, as the case records it (its history or treatments count). */
    without: z.enum(["lower-leg-left", "lower-leg-right"]).optional(),
    signs: z.array(BedsideSignSchema).max(12).default([]),
    states: z.array(BedsideStateSchema).max(12).default([]),
    /** By examination finding id: every one of the case's. */
    exam: z.record(IdSchema, BedsideExamSchema),
    /** By intervention id: every one of the case's. */
    treat: z.record(IdSchema, BedsideTreatmentSchema),
    /** What the case records and the picture leaves to words, and why (for authors). */
    inWords: z.array(z.object({ id: IdSchema, why: z.string().min(3).max(200) }).strict()).max(40).default([]),
  })
  .strict();
export type BedsideScene = z.infer<typeof BedsideSceneSchema>;
