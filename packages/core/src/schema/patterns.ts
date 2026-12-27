/**
 * Typical examinations for a case whose report records too few of them (docs/BEDSIDE.md, "Typical examinations"):
 * what usually goes with the diagnosis at this stage, age and sex, written as invented patient data from published
 * clinical sources. A file of its own, never part of the published case: nothing in it is a fact of the reported
 * patient, no clinician has reviewed it, and wherever it is shown it says so.
 */
import { z } from "zod";
import { ExamFindingSchema } from "./case.js";
import { IdSchema, LocalizedTextSchema } from "./common.js";
import { BedsideExamSchema, BedsideSignSchema, BedsideStateSchema } from "./bedside.js";

export const EXAM_PATTERNS_SCHEMA_ID = "clinicalcraft/exam-patterns@1";

/** Every typical finding's id begins with this, so that it is never taken for one of the case's own. */
export const PATTERN_PREFIX = "typical-";

export const PatternSourceSchema = z
  .object({
    id: IdSchema,
    title: z.string().min(5).max(300),
    /** Where it can be read. A `teaching-model` source is the convention itself and has none. */
    url: z.string().url().startsWith("https://").optional(),
    /**
     * `clinical`: what the pattern is taken from. `reference-range`: usual values for an age. `synthetic-data`:
     * ranges of an openly licensed synthetic patient generator. `teaching-model`: a stated convention of this
     * simulation, which no source claims of a real patient.
     */
    kind: z.enum(["clinical", "reference-range", "synthetic-data", "teaching-model"]).default("clinical"),
    licence: z.string().optional(),
  })
  .strict()
  .refine((s) => s.kind === "teaching-model" || s.url !== undefined, { message: "a source that is not a teaching model says where it can be read" });
export type PatternSource = z.infer<typeof PatternSourceSchema>;

export const TypicalExamSchema = ExamFindingSchema.omit({ required: true, source: true, pattern: true, media: true })
  .extend({
    id: IdSchema.refine((x) => x.startsWith(PATTERN_PREFIX), { message: `a typical finding's id begins with "${PATTERN_PREFIX}"` }),
    /** The phases of the case it holds in: always said, since a pattern belongs to a stage. */
    phases: z.array(IdSchema).min(1),
    /** Which of the file's sources the pattern comes from (an ordinary normal finding may name none). */
    sources: z.array(IdSchema).max(6).default([]),
    /** What the case itself records that it follows from or must agree with (ids of its history, examinations, investigations and treatments). */
    fits: z.array(IdSchema).max(8).default([]),
    /** How it is done by hand. */
    hand: BedsideExamSchema,
  })
  .strict();
export type TypicalExam = z.infer<typeof TypicalExamSchema>;

export const ExamPatternsSchema = z
  .object({
    schema: z.literal(EXAM_PATTERNS_SCHEMA_ID),
    case: IdSchema,
    /** The case version it was checked against. */
    caseVersion: z.string().min(1),
    synthetic: z.literal(true),
    /** Stays false here: a clinician's review is recorded by whoever makes it, not by this file. */
    clinicianReviewed: z.literal(false),
    /** The pattern in a sentence or two: whose, at what stage, and what of it the record rules out. */
    pattern: LocalizedTextSchema,
    sources: z.array(PatternSourceSchema).min(1).max(12),
    exam: z.array(TypicalExamSchema).min(1).max(24),
    /** What of these findings shows on the patient, as in a bedside scene (`from` may also name the case's own findings). */
    signs: z.array(BedsideSignSchema).max(10).default([]),
    states: z.array(BedsideStateSchema).max(8).default([]),
    inWords: z.array(z.object({ id: IdSchema, why: z.string().min(3).max(200) }).strict()).max(20).default([]),
  })
  .strict();
export type ExamPatterns = z.infer<typeof ExamPatternsSchema>;
