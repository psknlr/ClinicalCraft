/**
 * A typical body model for a case whose report records no physiology (docs/BEDSIDE.md, "A body that answers"):
 * what the vital signs do over time and how they answer the treatments the case records, written from published
 * physiology as invented patient data. A file of its own, never part of the published case: nothing in it is a
 * measurement of the reported patient, no clinician has reviewed it, and wherever its numbers are shown it says so.
 *
 * The record wins. The baseline holds the values the report itself states, and `fits` names where each came from;
 * what the report does not state is taken from the age's reference ranges, which the sources name.
 */
import { z } from "zod";
import { AlarmLimitsSchema, MonitorSchema, ScenarioEventSchema, TrendSchema, VitalEffectSchema } from "./case.js";
import { IdSchema, LocalizedTextSchema, VitalsSchema } from "./common.js";
import { PatternSourceSchema } from "./patterns.js";

export const BODY_MODEL_SCHEMA_ID = "clinicalcraft/body-model@1";

/** Every id the model adds begins with this, so that it is never taken for one of the case's own. */
export const BODY_PREFIX = "typical-";

/** What one of the case's own treatments does to the vital signs. */
export const TypicalResponseSchema = z
  .object({
    /** The case's intervention. */
    intervention: IdSchema,
    /** Which of the file's sources the response comes from. */
    sources: z.array(IdSchema).min(1).max(6),
    effects: z.array(VitalEffectSchema).min(1).max(6),
    /** What the learner should see happen, in a few words (authors, debriefs). */
    says: LocalizedTextSchema.optional(),
  })
  .strict();
export type TypicalResponse = z.infer<typeof TypicalResponseSchema>;

export const BodyModelSchema = z
  .object({
    schema: z.literal(BODY_MODEL_SCHEMA_ID),
    case: IdSchema,
    /** The case version it was checked against. */
    caseVersion: z.string().min(1),
    synthetic: z.literal(true),
    /** Stays false here: a clinician's review is recorded by whoever makes it, not by this file. */
    clinicianReviewed: z.literal(false),
    /** The model in a sentence or two: whose body, at what stage, and what it does if nothing is done. */
    pattern: LocalizedTextSchema,
    sources: z.array(PatternSourceSchema).min(1).max(12),
    /** What the case records that the baseline is taken from (ids of its findings, results or history). */
    fits: z.array(IdSchema).max(12).default([]),
    /** Where the baseline's numbers come from, by vital: `recorded` from the case, `reference` from an age's usual values. */
    from: z.record(z.string(), z.enum(["recorded", "reference"])).default({}),
    baseline: VitalsSchema,
    trends: z.array(TrendSchema).max(10).default([]),
    events: z.array(ScenarioEventSchema).max(10).default([]),
    alarms: AlarmLimitsSchema.optional(),
    noise: z.number().min(0).max(5).default(1),
    monitor: MonitorSchema.optional(),
    revealedBy: z.record(z.string(), z.array(IdSchema)).default({}),
    responses: z.array(TypicalResponseSchema).max(40).default([]),
    /** Nothing in the model moves: the report gives one set of values and records nothing in the case that changes them. */
    stable: z.literal(true).optional(),
    /** The clock the model needs to run, when the case keeps none (a case with its own clock keeps it). */
    minutesPerAction: z.number().min(0).max(10).optional(),
  })
  .strict();
export type BodyModel = z.infer<typeof BodyModelSchema>;
