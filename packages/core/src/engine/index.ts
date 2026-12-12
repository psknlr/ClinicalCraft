/**
 * @clinicalcraft/core engine — the deterministic clinical simulation
 * (docs/ARCHITECTURE.md §3). Every export is a pure function of its inputs.
 */

// validation & loading
export { parseCase, parseFacility, parseCatalog, issuesFromZodError, contentWarnings, formatPath } from "./parse.js";
export { checkCaseIntegrity } from "./integrity.js";
export { checkTeamDefinition, teamFacilityIssues } from "./team.js";
// the care team's positions, places and controls (docs/TEAM.md §1)
export {
  bodyControls,
  canJoinTeam,
  DUTY_POSITION,
  DUTY_PRIORITY,
  dutyPosition,
  effectiveTeam,
  fieldControlFor,
  fieldControls,
  initialPhase,
  instrumentControl,
  isPlace,
  joinPath,
  LEARNER_BODY,
  LEGACY_COLLEAGUE,
  memberBody,
  memberControls,
  memberPosition,
  normaliseStep,
  operatingTeam,
  operatorOf,
  passingRequired,
  placeMember,
  placePartIn,
  placeRefs,
  positionOfMember,
  refOfBody,
  ROLE_POSITION,
  seatCheck,
  seatMember,
  seatsOf,
  staffPosition,
  standingBy,
  standInOf,
  stepPartyRefusal,
  teamMember,
  type ControlPurpose,
  type Controls,
  type FieldGateRefusal,
  type TeamChoice,
} from "./seats.js";
export { placePath, withPlacePath } from "./place-path.js";
// what along the operation's reference path is asked of a place (docs/TEAM.md §1): a place with no part is not offered
export { partJudged, placePart, type PlacePart } from "./place-part.js";
// the operative field's gate before the physics, one composition for the session's precheck and a front-end's offers
export { fieldGate, type FieldGate, type FieldStep } from "./field-gate.js";
export { checkContentStandard, citedDois, caseTestUtterances, CONTENT_MINIMUMS, WELL_FORMED_DOI, type TestUtterance } from "./content-standard.js";
export { verifyCase } from "./verify.js";

// the operative field (docs/PROCEDURE.md)
export * from "./procedure/index.js";

// session lifecycle
export { createSession, malformedStartReason, operateRefusal, reduce, replay, RESULTING_ACTS, type StepRefusal } from "./reducer.js";

// queries
export { evaluate, conditionRefs, elapsedSinceLeaves, lastGiven, lastGivenRecord, dosesGiven, maxDosesReached, resultFor, resultKey, parseResultKey, isOrderReady, awaitingAcquisition, activeHolds, type ConditionRef } from "./conditions.js";
export { explainCondition, requirementLeaves, type Requirement } from "./explain.js";
export { correctionMatches, correctionMade, correctionsFor } from "./corrections.js";
export { progress, currentObjective, currentWaypoint, availableDecisions, orderStatus, presentedOptions } from "./queries.js";
export { historyTwin, historyAvailable, historyCredited, creditedHistory, supersededIn, supersededItems, hasHistoryTwins } from "./twins.js";
export {
  vitalsAt,
  vitalValue,
  alarmsAt,
  patientAlarmsAt,
  unmeasurableAt,
  alarmingVitals,
  shownVitals,
  MONITORED_VITALS,
  OBSERVED_VITALS,
  monitorAttached,
  monitorAttachedAt,
  ecgAttached,
  measuredVitals,
  spotCheckVitals,
  alarmLevel,
  alarmLimitsFor,
  roundVital,
  trendContribution,
  effectFraction,
  DEFAULT_ALARM_LIMITS,
  NOISE_AMPLITUDE,
  NORMAL_ADULT_VITALS,
  PHYSIOLOGICAL_RANGES,
  type AlarmLimit,
} from "./physiology.js";
export { arrestKind, applyArrest, UNMEASURABLE_IN_ARREST, ARREST_MAX_ETCO2, type ArrestKind } from "./arrest.js";
export { inExtremis, oxygenAccessory, patientCues, patientPosture, type OxygenAccessory, type PatientBystanderCues } from "./cues.js";
export { historyVoice, patientNonVerbal, type HistoryVoice } from "./speech.js";

// matching
export {
  normalizeQuery,
  matchOrders,
  orderWarnings,
  matchHistory,
  matchExam,
  matchInterventions,
  matchSpecificity,
  distinctHistoryHits,
  interventionNegation,
  MATCH_THRESHOLD,
  EXCLUDE_KEYWORD_FACTOR,
  NEGATED_EXCLUDE_FACTOR,
  ELLIPSIS_FACTOR,
  NEGATED_MARGIN,
  type InterventionNegation,
  type MatchKind,
} from "./matcher.js";
export { analyzeNegation, type NegationAnalysis } from "./negation.js";
export {
  compactText,
  stripGreeting,
  tokenize,
  tokensMatch,
  canonicalToken,
  foldSpelling,
  phraseScore,
  phraseCoverage,
  phraseEvidence,
  longestCommonSubstring,
  ENGLISH_STOP_WORDS,
  ENGLISH_LEMMAS,
} from "./text.js";

// doses: an order's stated dose against an intervention's preset (docs/PROTOCOL.md §3.2)
export { BOLUS_MINUTES, checkOrder, compareDose, doseErrorSeverity, formatDose, infusionMinutes, TENFOLD, TWOFOLD, WEIGHT_BASED_TOLERANCE, type DoseComparison, type DoseQueryReason, type IncomparableDoseReason, type OrderCheck } from "./dose.js";
export { doseMentions, doseRoute, parseDose, readingDose, readOrder, ROUTE_WORDS, type DoseMention, type OrderReading, type UnclearDose, type UnclearDoseReason } from "./dose-read.js";
export { isHighAlert } from "./high-alert.js";

// assessment
export { assess, countCriticalAlarms, isScored, safetyPassed, scoresPlace } from "./assessment.js";
export { ENGINE_VERSION } from "./version.js";

// new investigations (docs/STUDIES.md)
export { phaseReached, reachPhase, recordAvailability, type RecordState } from "./records.js";
export { caseData, datumStatus, type DatumStatus } from "./datum.js";
export { applyAlarm, openAlarm, type AlarmResult } from "./alarm.js";
export { nextEvent, pendingEvents, type PendingEvent } from "./next-event.js";
export { anaesthetised, applyAnaesthesia, canLeaveAnaesthetisedPatient, responsibleAnaesthetist, type AnaesthesiaResult } from "./anaesthesia.js";
export { applyStudy, BEDSIDE_COLLECTORS, DEPARTMENT_COLLECTORS, evaluateStudy, OPERATIVE_IMAGING, operativeImagingAsked, seeded, studyCategory, studyCollectors, studyObservations, studyOrderBlock, studyProfile, studyStatus, unmetPrerequisites, type StudyResult } from "./study.js";

// the surgical count (docs/TEAM.md §4.3)
export { applyCount, closureOnOpenCount, compareCount, countLedger, countOpenItems, countSettled, countStatus, countSummary, evaluateCount, type CountLedgerView, type CountReport, type CountResult } from "./count.js";

// facility helpers
export {
  mergeCatalogs,
  placementCapabilities,
  facilityCapabilities,
  caseCapabilityGaps,
  investigationNeeds,
  type CapabilityGap,
  regionAt,
  assignPatientSlot,
  resolveWaypoint,
  LEVEL_CHANGE_PENALTY,
  checkFacility,
  checkCatalogs,
  placementBox,
  rectContains,
  SPATIAL_TOLERANCE,
  facilityLevels,
  defaultLevelId,
  roomLevel,
  entityLevel,
  buildingLevels,
  type Box,
  type ResolveWaypointOptions,
} from "./facility.js";

// room templates (EMBODIED R10)
export { compileFacility, checkRoomTemplate, parseRoomTemplate, rotateLocal, rotateSide, offsetSign, type CompileResult } from "./templates.js";
// GLB / glTF equipment models (EMBODIED §11, docs/ASSETS.md)
export {
  checkModelReference,
  encodeGlb,
  fitModel,
  GLB_DECODER_EXTENSIONS,
  GLB_RENDERER_EXTENSIONS,
  GlbError,
  LAYER_NODE,
  modelScale,
  parseGlb,
  type AssetIssue,
  type GlbBounds,
  type GlbInfo,
  type ModelCheckOptions,
  type ModelFit,
} from "./glb.js";
export { drawnManikin, hasLooks, initialState, lookLayers, lookOf, sameFigure, type DrawnManikin, type ResolvedLook } from "./looks.js";

// utilities
export { createRng, hashString, seedFrom } from "./random.js";

export type {
  Issue,
  ParseResult,
  ObjectiveProgress,
  DecisionAvailability,
  OrderStatus,
  ReplayRejection,
  ReplayResult,
  AlarmLevel,
  VitalAlarm,
  VitalsSnapshot,
  DisplayedVitals,
  MatchHit,
  MatchOptions,
  AssessmentReport,
  AssessedDoseError,
  PatientSlot,
  WaypointLocation,
  VerifyResult,
} from "./types.js";
