/**
 * An operation the record only names, written so that the learner can perform it (docs/PROCEDURE.md,
 * docs/BEDSIDE.md): the anatomy, the stations, the instruments, the hazards and the safety view of an operation
 * the case records in words. A file of its own, never part of the published case: the operation is the one the
 * record names, and everything the record does not give — where each structure lies, what is at risk, how many
 * steps a plane takes — is written from published sources as a teaching model. No clinician has reviewed it.
 */
import { z } from "zod";
import { IdSchema, LocalizedTextSchema } from "./common.js";
import { ProcedureDefinitionSchema, ProcedureOpSchema } from "./procedure.js";
import { PatternSourceSchema } from "./patterns.js";

export const OPERATION_SCHEMA_ID = "clinicalcraft/operation@1";

/** Every operation laid over a case is named for the treatment the case records. */
export const OperationModelSchema = z
  .object({
    schema: z.literal(OPERATION_SCHEMA_ID),
    case: IdSchema,
    /** The case version it was checked against. */
    caseVersion: z.string().min(1),
    synthetic: z.literal(true),
    /** Stays false here: a clinician's review is recorded by whoever makes it, not by this file. */
    clinicianReviewed: z.literal(false),
    /** The case's own treatment this operation performs: it must be one the case records. */
    intervention: IdSchema,
    /**
     * What a clinician's review of this operation leaves out, in a sentence: a step added after the review was
     * made is not covered by it, and the page has to say so rather than let the review stand for the whole.
     */
    reviewNote: LocalizedTextSchema.optional(),
    /** What this model is, in a sentence or two: whose operation, and what of it the record gives. */
    pattern: LocalizedTextSchema,
    sources: z.array(PatternSourceSchema).min(1).max(12),
    /** What the case itself records that the operation follows from (ids of its findings, tests and treatments). */
    fits: z.array(IdSchema).max(12).default([]),
    procedure: ProcedureDefinitionSchema,
    /**
     * The operation done well, step by step: the path a learner is shown and measured against. It must play from
     * the start of the operation with nothing refused, nothing hurt and nothing left open, and the engine checks
     * that it does (engine/operation.ts). The first steps of it — the plan, the gas, the instruments — are what a
     * page that begins in the middle of an operation opens with.
     */
    path: z.array(ProcedureOpSchema).max(80).default([]),
  })
  .strict();
export type OperationModel = z.infer<typeof OperationModelSchema>;
