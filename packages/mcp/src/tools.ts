/**
 * MCP tool catalog (docs/PROTOCOL.md §11): `list_cases`, `start_case`, every
 * clinical tool of §3 with a required `session_id` (schemas and behaviour
 * come from the agent package's tool definitions), the world tools of
 * embodied mode (§12; refused with `not_embodied` on a clinical session) and
 * `get_debrief`.
 *
 * Errors: malformed arguments are JSON-RPC `-32602` (thrown as `RpcError`);
 * failures while running a tool — unknown session, unknown case, engine
 * rejections, approval refusals — are results with `isError: true` so the
 * calling model can read and recover. A refusal that needs confirmation
 * (`refused.confirm: "required"`) runs when the client calls again with
 * `confirm: true` (every state-changing tool accepts it).
 */
import { decisionNumber, EmbodimentError, inScope, isHiddenByDeny, rt, seatLines, staffName, startOffers, TEAM_TOOL, validateArgs, WORLD_READ_ONLY_TOOLS, WORLD_TOOL_SPECS, type ClinicalSession, type PracticeScope, type ToolDefinition, type WorldToolSpec } from "@clinicalcraft/agent";
import type { CaseLibrary } from "@clinicalcraft/agent/node";
import { normalizeLocale, POSITION_TITLES, progress, SEAT_POSITIONS, standInOf, t, type AssessmentReport, type CaseDefinition, type ClinicalAction, type Seat } from "@clinicalcraft/core";
import { bridgedTools } from "./bridge.js";
import { calloutFirst, pendingCallout, teamTool } from "./team.js";
import { assessmentText, caseHandle, caseListing, casesText, resolveCaseRef } from "./format.js";
import { mm } from "./i18n.js";
import { RPC_ERRORS, RpcError } from "./jsonrpc.js";
import type { McpSession, SessionManager } from "./sessions.js";

/**
 * MCP `ToolAnnotations` (spec 2025-06-18): hints for clients deciding how to
 * present or confirm a call — never a security boundary (the approval gate
 * and `confirm: true` are).
 */
export interface McpToolAnnotations {
  /** Human-readable title (also the tool's top-level `title`). */
  title: string;
  /** The tool does not modify its environment (the encounter, the session or the server's sessions). */
  readOnlyHint: boolean;
  /** It may act irreversibly at high risk on the simulated patient (calls the approval gate can rate `high`). */
  destructiveHint: boolean;
  /** Repeating a call with the same arguments has no further effect. */
  idempotentHint: boolean;
  /** It reaches outside a closed world: always false (a closed simulation over local case data). */
  openWorldHint: boolean;
}

/** A tool as listed by `tools/list`. */
export interface McpToolSpec {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: McpToolAnnotations;
}

/** A `tools/call` result. */
export interface McpToolResult {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  [key: string]: unknown;
}

export interface ToolHost {
  readonly sessions: SessionManager;
  /** Diagnostics (stderr). */
  log?: (message: string) => void;
  /** Server-wide locale (settings), used before a session exists. */
  readonly locale: string;
  readonly practiceScope: PracticeScope;
  readonly deny: readonly string[];
  /** The case library (index for listing; a case is validated when it is started). */
  library(): Promise<CaseLibrary>;
}

const LOCALE_SCHEMA = { type: "string", enum: ["zh-CN", "en"], description: "Session language (default: the server settings' locale)." };
const SESSION_ID_SCHEMA = { type: "string", minLength: 1, maxLength: 200, description: "Id returned by start_case." };

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const RECORDS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;

/**
 * Annotations of every tool (docs/PROTOCOL.md §11, MCP).
 * Read-only: they only read the encounter. Everything else changes it — even
 * a repeated `ask_patient`, `examine` or `read_result` records the act and
 * spends simulated minutes on a simulated clock; `consult` records a scored
 * hint when the attending gives one. Destructive: `intervene` (drugs and
 * procedures act on the patient; contraindicated ones harm, high-risk ones
 * need confirmation) and `order_test` (invasive investigations such as
 * angiography are rated `high`). Idempotent: read-only tools, `set_phase`
 * (the same phase again changes nothing), `update_workup` (it replaces the
 * plan) and `finish_case` (a finished case refuses a repeat).
 */
export const TOOL_ANNOTATIONS: Readonly<Record<string, McpToolAnnotations>> = {
  list_cases: { title: "List cases", ...READ_ONLY },
  start_case: { title: "Start a case", ...RECORDS },
  get_debrief: { title: "Assessment & debrief", ...READ_ONLY },
  ask_patient: { title: "Ask the patient", ...RECORDS },
  list_options: { title: "List options", ...READ_ONLY },
  examine: { title: "Examine", ...RECORDS },
  order_test: { title: "Order a test", ...RECORDS, destructiveHint: true },
  read_result: { title: "Read a result", ...RECORDS },
  check_vitals: { title: "Check vitals", ...READ_ONLY },
  intervene: { title: "Intervene", ...RECORDS, destructiveHint: true },
  consult: { title: "Consult a colleague", ...RECORDS },
  answer_decision: { title: "Answer a decision", ...RECORDS },
  set_phase: { title: "Switch phase", ...RECORDS, idempotentHint: true },
  wait: { title: "Wait", ...RECORDS },
  update_workup: { title: "Update the work-up plan", ...RECORDS, idempotentHint: true },
  case_status: { title: "Case status", ...READ_ONLY },
  finish_case: { title: "Finish the case", ...RECORDS, idempotentHint: true },
  request_hint: { title: "Ask for a teaching hint (counts against the score)", ...RECORDS },
  // The operative field (docs/PROCEDURE.md §7): looking only reads; every step acts on the patient (clip, divide,
  // coagulate and bail-out are high-risk and need confirmation).
  observe_field: { title: "Look at the operative field", ...READ_ONLY },
  operate: { title: "Operative step", ...RECORDS, destructiveHint: true },
  // New investigations (docs/STUDIES.md): the published record is looked up (recorded as a read); an order is a new
  // simulated study (the same request_key again is the same order); its status and reports only read.
  retrieve_report: { title: "Retrieve an existing report", ...RECORDS, idempotentHint: true },
  order_study: { title: "Order a new investigation", ...RECORDS, idempotentHint: true },
  read_study: { title: "Read a new investigation", ...READ_ONLY },
  list_studies: { title: "List new investigations", ...READ_ONLY },
  // Embodied mode (§12). Perception only reads (the body's memory of what it saw is not encounter state);
  // walking moves the body and spends simulated time; operations with a clinical effect (a device giving a
  // drug, delegated or skill steps) act on the patient through the approval gate.
  observe_world: { title: "Look around", ...READ_ONLY },
  get_agent_state: { title: "Where am I", ...READ_ONLY },
  find_entities: { title: "Find people, places and equipment", ...READ_ONLY },
  find_objects: { title: "Find equipment", ...READ_ONLY },
  inspect_object: { title: "Inspect", ...READ_ONLY },
  get_nearby_objects: { title: "What is nearby", ...READ_ONLY },
  get_visible_objects: { title: "What is in view", ...READ_ONLY },
  get_room_info: { title: "Room information", ...READ_ONLY },
  get_action_feedback: { title: "Action feedback", ...READ_ONLY },
  // asking a colleague changes only what the body knows (its memory), never the encounter
  ask_whereabouts: { title: "Ask where something is", ...READ_ONLY },
  navigate_to: { title: "Walk to", ...RECORDS },
  approach_object: { title: "Approach", ...RECORDS },
  look_at: { title: "Look at", ...RECORDS },
  interact_object: { title: "Operate equipment", ...RECORDS, destructiveHint: true },
  // moves the patient (and spends simulated time); the same destination again changes nothing
  transport_patient: { title: "Transport the patient", ...RECORDS, idempotentHint: true },
  cancel_action: { title: "Cancel an action", ...RECORDS, idempotentHint: true },
  delegate_task: { title: "Delegate a task", ...RECORDS, destructiveHint: true },
  execute_skill: { title: "Run a skill", ...RECORDS, destructiveHint: true },
  // the care team (docs/TEAM.md §5): every action is recorded in the team's record — a round, a reply, a request —, a
  // round may let the stand-in operate, and answering its call-out lets a critical step go ahead (that step itself is
  // the stand-in's, asked as its call-out)
  team: { title: "The care team", ...RECORDS },
};

/** World tools this server lists (embodied sessions; camera frames need a browser, never headless). */
export const MCP_WORLD_TOOLS: readonly string[] = WORLD_TOOL_SPECS.map((spec) => spec.name).filter((name) => name !== "get_camera_frame");

/** A tool's annotations; one missing from the table gets the spec's cautious defaults (still a closed world). */
export function toolAnnotations(name: string): McpToolAnnotations {
  return { ...(TOOL_ANNOTATIONS[name] ?? { title: name, readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false }) };
}

function withSessionId(schema: Record<string, unknown>): Record<string, unknown> {
  const properties = (schema.properties ?? {}) as Record<string, unknown>;
  const required = Array.isArray(schema.required) ? (schema.required as string[]) : [];
  return { ...schema, type: "object", properties: { session_id: SESSION_ID_SCHEMA, ...properties }, required: ["session_id", ...required.filter((r) => r !== "session_id")], additionalProperties: false };
}

/**
 * Optional on every state-changing tool: the second step of a confirmation.
 * Read-only tools never need approval.
 */
const CONFIRM_SCHEMA = {
  type: "boolean",
  description:
    "Only after a previous identical call was refused as needing confirmation (high-risk or always-ask actions such as thrombolysis, ask rules): " +
    "set true once the person you act for has agreed to this action. Never set it on a first attempt.",
};

function withConfirm(schema: Record<string, unknown>): Record<string, unknown> {
  return { ...schema, properties: { ...((schema.properties ?? {}) as Record<string, unknown>), confirm: CONFIRM_SCHEMA } };
}

/** The operative field's tools (listed for every session; they answer "this case has no operation" elsewhere). */
const OPERATIVE: readonly string[] = ["observe_field", "operate"];

function clinicalSpec(tool: ToolDefinition<Record<string, unknown>>): McpToolSpec {
  const schema = withSessionId(tool.inputSchema);
  const annotations = toolAnnotations(tool.name);
  return {
    name: tool.name,
    title: annotations.title,
    // `confirm` follows the approval gate (tools it never asks about are read-only there), not the hints.
    description: `${tool.description}${OPERATIVE.includes(tool.name) ? " Only in a case with an operation (start_case says so), once case_status says it is under way; in-world sessions: at the operating table." : ""} Requires session_id from start_case.${tool.readOnly ? "" : " High-risk or always-ask actions need a second call with confirm: true after the user agreed."}`,
    inputSchema: tool.readOnly ? schema : withConfirm(schema),
    annotations,
  };
}

function worldSpec(spec: WorldToolSpec): McpToolSpec {
  const readOnly = WORLD_READ_ONLY_TOOLS.includes(spec.name);
  const schema = withSessionId(spec.inputSchema);
  const annotations = toolAnnotations(spec.name);
  return {
    name: spec.name,
    title: annotations.title,
    description:
      `${spec.description} In-world (embodied) sessions only (start_case with embodied: true); requires session_id.` +
      (readOnly ? "" : " A step that needs approval (e.g. a device giving a high-risk drug) needs a second call with confirm: true after the user agreed."),
    inputSchema: readOnly ? schema : withConfirm(schema),
    annotations,
  };
}

/** The `team` tool (agent `TEAM_TOOL`): listed for every session — it answers "no care team" elsewhere. */
function teamSpec(): McpToolSpec {
  const annotations = toolAnnotations(TEAM_TOOL.name);
  return {
    name: TEAM_TOOL.name,
    title: annotations.title,
    description: `${TEAM_TOOL.description} Only in an in-world session of a case with a care team (elsewhere every action answers no_team); requires session_id. In a place in the team (start_case seat) the team is paced by this tool, and a call-out waits for your answer (callout) before anything else.`,
    inputSchema: withSessionId(TEAM_TOOL.inputSchema),
    annotations,
  };
}

/** The tools this server lists, honouring the practice scope and bare `deny` rules. */
export function mcpTools(host: Pick<ToolHost, "practiceScope" | "deny">): McpToolSpec[] {
  const clinical = [...bridgedTools().values()].filter((tool) => inScope(tool.scope, host.practiceScope) && !isHiddenByDeny(tool.name, host.deny)).map(clinicalSpec);
  const world = WORLD_TOOL_SPECS.filter((spec) => MCP_WORLD_TOOLS.includes(spec.name) && inScope(spec.scope ?? "history-only", host.practiceScope) && !isHiddenByDeny(spec.name, host.deny)).map(worldSpec);
  return [
    {
      name: "list_cases",
      title: toolAnnotations("list_cases").title,
      description:
        "List the available clinical cases (opaque id handle, spoiler-free title and summary, specialty, difficulty, clinical review status, " +
        "and how many learning outcomes the case has — get_debrief lists them once the case is complete, since they usually name the diagnosis).",
      inputSchema: { type: "object", properties: { locale: LOCALE_SCHEMA }, additionalProperties: false },
      annotations: toolAnnotations("list_cases"),
    },
    {
      name: "start_case",
      title: toolAnnotations("start_case").title,
      description:
        "Start an encounter with a case and become the clinician. Returns session_id (pass it to every clinical tool) and the opening: " +
        "who the patient is, the chief complaint and what they say first.",
      inputSchema: {
        type: "object",
        properties: {
          // No enum: the ids name the diagnoses. list_cases gives opaque handles.
          case_id: { type: "string", minLength: 1, description: "Case handle (`id`) from list_cases." },
          locale: LOCALE_SCHEMA,
          facility_id: { type: "string", minLength: 1, description: "Facility override (default: the case's facility)." },
          embodied: {
            type: "boolean",
            description:
              "In-world mode (embodied): you get a body in the case's hospital (a headless world) — walk with navigate_to, look with observe_world, operate equipment with interact_object; " +
              "clinical tools then need you in the right place. Fixed for the encounter. Default: the server settings (embodiment).",
          },
          seat: {
            type: "string",
            enum: [...SEAT_POSITIONS],
            description:
              "Your place in the care team, fixed for the encounter: surgeon (operating surgeon, the default — you may also do the team's parts), first-assistant, second-assistant or scrub-nurse. " +
              "A place in the team needs an in-world session — embodied: true, or a server whose default is in-world (clinicalcraft mcp --embodied); in a clinical session it is refused not_embodied — " +
              "and a case whose team has a stand-in surgeon, who then operates while you play your place (the team tool; operate as your place).",
          },
          lineup: { type: "string", minLength: 1, maxLength: 80, description: "The care team's line-up for the encounter (one of the case team's line-ups, e.g. three-surgeons)." },
          team: { type: "string", minLength: 1, maxLength: 80, description: "A team scenario for the encounter (one of the case team's scenarios: a facilitator's choice the team is not told)." },
        },
        required: ["case_id"],
        additionalProperties: false,
      },
      annotations: toolAnnotations("start_case"),
    },
    ...clinical,
    ...world,
    // the care team's `team`, unless a bare deny rule withholds it (as the other tools)
    ...(isHiddenByDeny(TEAM_TOOL.name, host.deny) ? [] : [teamSpec()]),
    {
      name: "get_debrief",
      title: toolAnnotations("get_debrief").title,
      description:
        "Assess the encounter so far (objectives, required history/exam, essential investigations, decisions, safety, examiner judgements) " +
        "and, once the case is complete, the case debrief with its learning outcomes and review status. A teaching-script measure, not a validated competency score.",
      inputSchema: { type: "object", properties: { session_id: SESSION_ID_SCHEMA }, required: ["session_id"], additionalProperties: false },
      annotations: toolAnnotations("get_debrief"),
    },
  ];
}

/** "Notice: …" lines for session warnings (offline responder, grounding fallbacks), or "". */
function noticeLines(locale: string, warnings: readonly string[]): string {
  return warnings.map((w) => mm(locale, "notice.line", { text: w })).join("\n");
}

/** A text result (optionally an error, optionally with structured content). */
export function textResult(text: string, structured?: Record<string, unknown>, isError = false): McpToolResult {
  return { content: [{ type: "text", text }], ...(structured ? { structuredContent: structured } : {}), ...(isError ? { isError: true } : {}) };
}

function findSession(host: ToolHost, id: string): { entry: McpSession } | { error: McpToolResult } {
  const entry = host.sessions.get(id);
  if (entry) return { entry };
  const open = host.sessions.list().map((s) => s.id);
  const error = textResult(mm(host.locale, "session.unknown", { id, open: open.length ? open.join(", ") : mm(host.locale, "session.none") }), { error: "unknown_session", session_id: id }, true);
  return { error };
}

/** Validate `args` against a listed tool's schema; throws `RpcError(-32602)`. */
export function checkArguments(spec: McpToolSpec, args: unknown): Record<string, unknown> {
  if (args !== undefined && args !== null && (typeof args !== "object" || Array.isArray(args))) {
    throw new RpcError(RPC_ERRORS.invalidParams, `Invalid arguments for ${spec.name}: arguments must be an object`);
  }
  const result = validateArgs(spec.inputSchema, args ?? {});
  if (!result.ok) throw new RpcError(RPC_ERRORS.invalidParams, `Invalid arguments for ${spec.name}: ${result.errors.join("; ")}`, { errors: result.errors });
  return result.value as Record<string, unknown>;
}

/** Execute a validated tool call. */
export async function callTool(host: ToolHost, name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<McpToolResult> {
  switch (name) {
    case "list_cases": {
      const L = normalizeLocale(typeof args.locale === "string" ? args.locale : host.locale);
      // The case index in library order (published first, difficulty, id — the CLI's order); listed by opaque handle, never by id.
      const cases = await (await host.library()).entries();
      return textResult(casesText(cases, L), { cases: cases.map((c) => caseListing(c, L)) });
    }
    case "start_case":
      return startCase(host, args);
    case "team": {
      const found = findSession(host, String(args.session_id));
      if ("error" in found) return found.error;
      const entry = found.entry;
      return host.sessions.exclusive(entry, () => teamTool(entry, args));
    }
    case "get_debrief": {
      const found = findSession(host, String(args.session_id));
      if ("error" in found) return found.error;
      const entry = found.entry;
      // the assessment would queue behind the round a call-out stopped: answered first — checked when the call runs, a
      // call queued before the call-out was raised included
      return host.sessions.exclusive(entry, () => {
        const pending = pendingCallout(entry);
        return pending ? Promise.resolve(calloutFirst(entry, pending)) : debrief(entry);
      });
    }
    default: {
      const found = findSession(host, String(args.session_id));
      if ("error" in found) return found.error;
      const entry = found.entry;
      const { session_id: _sid, confirm, ...toolArgs } = args;
      // World tools act in an embodied session's world: a clinical session has none (the mode is fixed per encounter).
      if (MCP_WORLD_TOOLS.includes(name) && entry.session.embodiment !== "embodied") {
        return textResult(mm(entry.session.locale, "embodied.required", { tool: name }), { session_id: entry.id, tool: name, ok: false, error: "not_embodied" }, true);
      }
      return host.sessions.exclusive(entry, async () => {
        // the stand-in's call-out waits for the learner's answer (the team tool): a call that changes the encounter would
        // wait behind the round it stopped — only looking runs meanwhile. Checked when the call runs: one queued before
        // the call-out was raised is refused too, never left behind the waiting round (the answer queues after it)
        const pending = pendingCallout(entry);
        if (pending && !toolAnnotations(name).readOnlyHint) return calloutFirst(entry, pending);
        const outcome = await entry.runner.run(name, toolArgs, signal, { confirmed: confirm === true });
        if (outcome.status === "refused") {
          const refused = {
            reason: outcome.reason,
            ruleId: outcome.ruleId,
            ...(outcome.reason === "ask" ? { risk: outcome.risk ?? null, confirm: "required" } : {}),
            // An approval asked inside the call (a world operation's clinical effect, a delegated or skill step).
            ...(outcome.innerTool ? { tool: outcome.innerTool } : {}),
            // What the refused step (or call) does: "Give Tenecteplase?"; a skill lists its steps (review S1).
            ...(outcome.summary ? { summary: outcome.summary } : {}),
          };
          const text = outcome.detail ? `${outcome.message}\n\n${outcome.detail}` : outcome.message;
          return textResult(text, { session_id: entry.id, tool: name, ok: false, refused }, true);
        }
        const { output, notices } = outcome;
        const warnings = outcome.warnings ?? [];
        const text = [output.output, notices.length > 0 ? notices.map((n) => `! ${n}`).join("\n") : "", noticeLines(entry.session.locale, warnings)].filter(Boolean).join("\n\n");
        return textResult(text, { session_id: entry.id, tool: name, ok: output.ok, data: output.data ?? null, ...(outcome.actionIds?.length ? { actionIds: outcome.actionIds } : {}), ...(notices.length ? { notices } : {}), ...(warnings.length ? { warnings } : {}) }, !output.ok);
      });
    }
  }
}

/** The start `start_case` asks for (`seat`, `lineup`, `team`), or null: the encounter starts as always. */
function startOf(args: Record<string, unknown>): Extract<ClinicalAction, { type: "start" }> | null {
  const seat = typeof args.seat === "string" ? (args.seat as Seat) : undefined;
  const lineup = typeof args.lineup === "string" ? args.lineup : undefined;
  const team = typeof args.team === "string" ? args.team : undefined;
  if (!seat && !lineup && !team) return null;
  return { type: "start", ...(seat ? { seat } : {}), ...(lineup ? { lineup } : {}), ...(team ? { team } : {}) };
}

/**
 * The encounter's first action, the start asked for: null when the session took it; else what the session said — its
 * error (a place in clinical mode: `not_embodied`; settings that would stop the stand-in: `permission_denied`) or the
 * engine's refusal (a warning: `start_refused`: a line-up, a team scenario or a place the case does not offer, a member
 * away, a place with nothing to do) — word for word, in the learner's words (core `START_REFUSALS`), followed by what the
 * case offers (`startOffers`: its places and line-ups by the ids `start_case` takes; its team scenarios are the
 * facilitator's, not listed to a client that may be the learner) — nothing for a case with no care team, whose refusal
 * says so. A place's session begins with its team paused (`teamPace: "step"`): the start takes no team round, and the
 * stand-in operates only as the `team` tool runs the team — never inside another tool's call.
 */
async function takeStart(session: ClinicalSession, start: Extract<ClinicalAction, { type: "start" }>): Promise<{ message: string; code: string } | null> {
  const events = await session.run({ type: "clinical_action", action: start });
  if (session.state.started) return null;
  for (const e of events) {
    if (e.msg.type === "error") return { message: e.msg.message, code: e.msg.code ?? "start_refused" };
    if (e.msg.type === "warning") {
      const offers = session.caseDef.team ? startOffers({ caseDef: session.caseDef, locale: session.locale }, { scenarios: false }) : [];
      return { message: [e.msg.message, ...offers].join("\n"), code: "start_refused" };
    }
  }
  return { message: JSON.stringify(start), code: "start_refused" };
}

async function startCase(host: ToolHost, args: Record<string, unknown>): Promise<McpToolResult> {
  const ref = String(args.case_id);
  const locale = typeof args.locale === "string" ? normalizeLocale(args.locale) : null;
  const L = locale ?? host.locale;
  const known = resolveCaseRef(await (await host.library()).entries(), ref);
  if (!known) return textResult(mm(L, "start.unknownCase", { ref }), { error: "unknown_case", case_id: ref }, true);
  const start = startOf(args);
  // a place in the team: the team begins paused — the `team` tool paces it
  const place = start?.seat !== undefined && start.seat !== "surgeon";
  let entry: McpSession;
  try {
    // opened, not listed: a start refused at its first action never closes another session (`maxSessions`)
    entry = await host.sessions.open({
      caseId: known.id,
      locale,
      facilityId: typeof args.facility_id === "string" ? args.facility_id : null,
      embodied: typeof args.embodied === "boolean" ? args.embodied : null,
      ...(place ? { teamPace: "step" as const } : {}),
    });
  } catch (err) {
    // No facility or no place in it for the case (review C15): its stable code and the reason in the session language.
    if (err instanceof EmbodimentError) return textResult(mm(L, "start.failed", { message: err.localized(L) }), { error: err.code, case_id: ref }, true);
    // Unknown facility (BootstrapError), unreadable settings…: the model can pick another case.
    return textResult(mm(L, "start.failed", { message: err instanceof Error ? err.message : String(err) }), { error: "start_failed", case_id: ref }, true);
  }
  // a place in the team, a line-up, a team scenario: the encounter's first action (no call reaches the session yet) —
  // refused, the session is dropped
  const refused = start ? await takeStart(entry.session, start) : null;
  if (refused) {
    const SL = entry.session.locale;
    await host.sessions.discard(entry);
    return textResult(mm(SL, "start.failed", { message: refused.message }), { error: refused.code, case_id: ref }, true);
  }
  await host.sessions.admit(entry);
  return host.sessions.exclusive(entry, async () => {
    const session = entry.session;
    const SL = session.locale;
    const seat = session.state.seat ?? null;
    // The learner-facing case card (same as `/case` in the REPL) …
    const card = (await session.run({ type: "slash_command", name: "case", args: "" })).flatMap((e) => (e.msg.type === "command_output" ? [e.msg] : []))[0];
    // … and the patient's first words when approached (an empty message = approach) — not for a learner who joins the
    // team at the operating table in a place.
    const approach = seat ? [] : await session.run({ type: "user_message", text: "", to: "patient" });
    // E.g. "no API key for provider … — using the deterministic offline responder": the client must know.
    const warnings = [...new Set(approach.flatMap((e) => (e.msg.type === "warning" ? [e.msg.message] : [])))];
    for (const w of warnings) host.log?.(w);
    const replies = approach.flatMap((e) => (e.msg.type === "agent_message" ? [e.msg] : []));
    const c = session.caseDef;
    const opening = seat ? "" : replies.map((r) => r.text).join("\n") || t(c.patient.persona.openingLine, SL);
    const speaker = seat ? "" : (replies[0]?.speaker ?? t(c.patient.displayName, SL));
    // A narration (the patient cannot speak, or an opening line written as an aside) is no one's words.
    const narrated = replies[0]?.grounding === "narrated";
    const embodied = session.embodiment === "embodied";
    const place = session.placeLabel();
    // a place in the team: the place, its controls, who works where, and how the team tool paces the team
    const standIn = standInOf(c);
    const placeText = seat
      ? [
          seatLines({ caseDef: c, facility: session.facility, state: session.state, locale: SL }).join("\n"),
          mm(SL, "start.place", { place: t(POSITION_TITLES[seat], SL), standIn: standIn ? staffName({ facility: session.facility, locale: SL }, standIn) : "-" }),
        ]
      : [];
    const text = [
      mm(SL, "start.header", { session: session.id }),
      card?.text ?? "",
      ...(seat ? placeText : [narrated ? mm(SL, "start.narration", { text: opening }) : mm(SL, "start.says", { speaker, text: opening })]),
      mm(SL, "start.next", { session: session.id }),
      // a case with an operation: how it is done (never with intervene, a count or a device)
      c.procedure ? mm(SL, "start.operation", { name: t(c.procedure.name, SL) }) : "",
      embodied ? mm(SL, "start.embodied", { place: place ?? "-" }) : "",
      noticeLines(SL, warnings),
    ]
      .filter(Boolean)
      .join("\n\n");
    const cardData = card?.data && typeof card.data === "object" ? { ...(card.data as Record<string, unknown>), id: caseHandle(c.id) } : null;
    return textResult(text, {
      session_id: session.id,
      case_id: caseHandle(c.id),
      locale: SL,
      opening,
      speaker,
      case: cardData,
      approvalMode: session.settings.approvalMode,
      practiceScope: session.settings.practiceScope,
      provider: session.settings.provider,
      embodiment: session.embodiment,
      operation: c.procedure != null,
      ...(embodied ? { place } : {}),
      // a place in the team chosen at the start, and the line-up (absent: the operating surgeon, as always)
      ...(seat ? { seat } : {}),
      ...(session.state.lineup ? { lineup: session.state.lineup } : {}),
      ...(warnings.length ? { warnings } : {}),
    });
  });
}

/**
 * The assessment report as a client may see it before the case is complete: the case's handle, how many essential
 * tests are missing (not which), and every decision — locked ones too — by its number in case order, never its
 * authored id (ids can name the diagnosis or the answer); in a place in the team, the decisions the team had answered
 * before the learner joined (`joined.decisions`) by their numbers too.
 */
export function midCaseReport(report: AssessmentReport, c: Pick<CaseDefinition, "id" | "decisions">): Record<string, unknown> {
  const { essentialMissing, ...investigations } = report.investigations;
  const decisions = report.decisions.map(({ id, ...d }) => ({ number: decisionNumber(c, id), ...d }));
  const joined = report.joined ? { joined: { ...report.joined, decisions: report.joined.decisions.map((id) => decisionNumber(c, id)) } } : {};
  return { ...report, caseId: caseHandle(c.id), investigations: { ...investigations, essentialMissingCount: essentialMissing.length }, decisions, ...joined };
}

async function debrief(entry: McpSession): Promise<McpToolResult> {
  const session = entry.session;
  const L = session.locale;
  const events = await session.run({ type: "assess" });
  const assessment = events.flatMap((e) => (e.msg.type === "assessment" ? [e.msg] : []))[0];
  if (!assessment) {
    const problems = events.flatMap((e) => (e.msg.type === "error" ? [e.msg.message] : []));
    return textResult(mm(L, "debrief.failed", { message: problems.join("; ") || "-" }), { session_id: entry.id, error: "assessment_failed" }, true);
  }
  const c = session.caseDef;
  const complete = session.state.finished || progress(c, session.state).complete;
  let caseDebrief: { text: string; data: unknown } | null = null;
  if (complete) {
    const out = (await session.run({ type: "slash_command", name: "debrief", args: "" })).flatMap((e) => (e.msg.type === "command_output" ? [e.msg] : []))[0];
    if (out) caseDebrief = { text: out.text, data: out.data ?? null };
  }
  const summary = assessmentText(c, assessment.report, assessment.narrative, assessment.judged, L, { notice: caseDebrief === null, final: complete, critical: caseDebrief === null });
  const text = caseDebrief ? `${summary}\n\n${caseDebrief.text}` : summary;
  return textResult(text, {
    session_id: entry.id,
    complete,
    // Mid-case: the handle, not the diagnosis-bearing caseId, how many essential tests are missing, not which (an
    // answer key), and decisions by number, not by id. The debrief names all of them once the case is complete.
    report: complete ? assessment.report : midCaseReport(assessment.report, c),
    narrative: assessment.narrative,
    judged: assessment.judged,
    debrief: caseDebrief?.data ?? null,
    notice: rt(L, "cmd.debrief.notice"),
  });
}
