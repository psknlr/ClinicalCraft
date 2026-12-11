/**
 * @clinicalcraft/agent — isomorphic exports (browser-safe; no `node:*`
 * imports). Node-only helpers live in `@clinicalcraft/agent/node`.
 * See docs/PROTOCOL.md for the contract of every module.
 */

// contracts
export * from "./protocol.js";
export * from "./providers/types.js";
export * from "./tools/types.js";
export * from "./settings/schema.js";
export * from "./hooks/types.js";
export * from "./agents/types.js";
export * from "./session/types.js";

// providers
export * from "./providers/catalog.js";
export * from "./providers/sse.js";
export * from "./providers/errors.js";
export * from "./providers/structured.js";
export * from "./providers/anthropic.js";
export * from "./providers/openai.js";
export * from "./providers/proxy.js";
export * from "./providers/offline.js";
export * from "./providers/scripted.js";
export * from "./providers/factory.js";

// names exported by two modules: pick one explicitly
export { MISSING_TOOL_RESULT } from "./providers/anthropic.js";
export type { SettingsLayer } from "./settings/schema.js";
export type { SettingsLayer as SettingsLayerInput } from "./settings/merge.js";

// settings, permissions, hooks
export * from "./settings/merge.js";
export * from "./permissions.js";
export * from "./hooks/runner.js";

// tools
export * from "./tools/index.js";

// embodied mode (docs/EMBODIED.md): skills
export * from "./skills/index.js";

// agents
export * from "./agents/markdown.js";
export * from "./agents/builtin.js";
export * from "./agents/prompts.js";
export * from "./agents/offline.js";

// runtime
export * from "./library.js";
export * from "./case-source.js";
export * from "./critical.js";
export * from "./safety.js";
export * from "./concurrency.js";
export * from "./terminal.js";
export * from "./loop.js";
export * from "./commands.js";
export * from "./compaction.js";
export * from "./memory.js";
export * from "./transcript.js";

// session
export * from "./session/router.js";
export * from "./session/i18n.js";
export * from "./session/grounding.js";
export * from "./session/answer-polarity.js";
export * from "./session/patient-pipeline.js";
export * from "./session/events.js";
export * from "./session/approvals.js";
export * from "./session/notifications.js";
export * from "./session/models.js";
export * from "./session/examiner.js";
export * from "./session/autopilot.js";
export * from "./session/trace.js";
export * from "./session/embodied-types.js";
export type { ActionReceipt, FieldAsk, FieldAskOp, MemberId, MessageKind, PlanStep, SeenInjury, StandInRequest, SurgeonMode, TaskStatus, TeamAutonomy, TeamCheckpoint, TeamMessage, TeamState, TeamTask } from "./session/team/types.js";
export { extraRef, nextStep, planRef } from "./session/team/operator-plan.js";
export { validTeamCheckpoint } from "./session/team/checkpoint.js";
export { CALLOUT_OPS, calloutLine, isCallout, isCalloutRequest, isCalloutStep, isTeamStepRef, TEAM_CALLER } from "./session/team/callout.js";
export { FIELD_ASK_OPS, parseFieldAsk } from "./session/team/ask-input.js";
export { answered, awaitedLine, haltOf, learnerAwaited, learnerCountState, owedByLearner, readBackOwed, repliesTo, type ReplyKind } from "./session/team/awaits.js";
export { FOLLOW_NEED } from "./session/team/assistant.js";
// the care team for text front-ends (docs/TEAM.md §5): `/seat`, `/team`, the `team` tool of an external agent
export { bodyName, defaultReplyTarget, noReplyTarget, saidLines, seatLines, staffName, startOffers, teamLines, type AnswerWords, type OpenLine, type TeamStatusReport, type TeamTextContext } from "./team-text.js";
// a start the engine refused, in the learner's words (core START_REFUSALS; docs/TEAM.md §1)
export { isStartRefusal, startRefusalText, type StartWordsContext } from "./start-words.js";
export { runHeld, TEAM_TOOL, TEAM_TOOL_ACTIONS, TEAM_TOOL_WORDS, teamTool, teamToolCall, teamToolResult, type CalloutPending, type TeamOp, type TeamToolAction, type TeamToolCall, type TeamToolData, type TeamToolHost } from "./team-tool.js";
// whom the learner names (docs/PROTOCOL.md §3): the one room-aware resolver, positions in words included
export { encounterRoom, lookupStaff, type StaffLookup } from "./tools/consult-target.js";
export { membersInPosition, ownPlaceWord, positionWord, type PositionWord, type TeamView } from "./tools/position-words.js";
// the debrief of a place in the team (docs/TEAM.md §1): the place and what the team did before the learner joined
export { joinedLines, joinedParts, ownObjectives } from "./agents/joined.js";
export type { RoleState } from "./session/staff-autonomy.js";
export { PROFILE_POSITION, ROLE_CARDS, SHARED_PROTOCOL, positionOf, roleCardOf, roleSection, type RoleCard } from "./characters/roles.js";
export { lineProblem, ModelTeamMind, type MindHost, type MindModel } from "./characters/team-mind.js";
export { wordLine, type LineRequest, type WordedLine } from "./characters/voice.js";
export { actionIdOf, actionIdsBetween, clinicalActionFeedback, type ClinicalActionFeedback } from "./session/action-ids.js";
export * from "./session/device-ops.js";
export * from "./session/delegation.js";
export * from "./session/embodied.js";
export * from "./session/embodied-autopilot.js";
export * from "./session/movement-intents.js";
export * from "./session/staff-intents.js";
export * from "./session/staff-voice.js";
export * from "./session/session.js";

// world bridge: an external agent in a live browser session (docs/EMBODIED.md §12)
export * from "./bridge/index.js";
