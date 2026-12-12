/**
 * Conversation panel (patient, companion or a staff NPC): V4 pixel portrait
 * and tags, a streaming chat log with speaker names, suggested questions
 * (the case's canonical history questions not yet asked, grouped by topic),
 * free text (Enter sends, `@nurse` addressing), the offline badge, the
 * grounding indicator and — for the patient — Examine / Treat / Notes tabs.
 * Embodied mode: every colleague is asked in words — "Please put the patient
 * on the monitor", "Please come to the bedside", "You can go back now" —
 * offered as chips for what the session says they may be handed now
 * (`RoleState.delegable`: by role; the operating table's work by control): they
 * acknowledge, do it with their own body and report in their own voice (the
 * session's `staff-requests.ts`), or say it is not their job and who can; the
 * operating table's work (Hold port …, Let go, Hold the camera, Camera on …,
 * Pass the …) is asked of them by name as a delegation, a refusal shown as the
 * session words it (who holds the control). A colleague named in an `@`
 * mention — by name, or by the position they hold in the team ("@一助",
 * "@扶镜手", "@first assistant") — is resolved as the session resolves it
 * (`address.ts`) and answers in their own window. A colleague is
 * always a named staff member (`app/staff.ts`: the one the world would send
 * to this patient when the window was opened for a role, e.g. `@nurse`), and
 * the learner's words go to that person (`user_message.staff`): they answer
 * in their own name, this window shows only their thread.
 *
 * Moving the patient (embodied, EMBODIED §8.4) is said, not clicked through a
 * menu: the patient window offers "Please follow me", "Please wait here",
 * "Back to bed" and "Please come with me to ‹the CT scanner›" — sentences the
 * session understands the same way when typed —, and a nurse, paramedic,
 * porter or attending can be asked to take the patient to a study or back.
 */
import { availableInPhase, RESOLVE_THRESHOLD, resolveHits, THEATRE_TASK_CONTROL, type Resolution, type RoleState } from "@clinicalcraft/agent";
import {
  dosesGiven,
  historyAvailable,
  instrumentControl,
  matchExam,
  matchInterventions,
  matchSpecificity,
  observeField,
  procedureFor,
  type CaseDefinition,
  type ExamFinding,
  type FieldView,
  type HistoryItem,
  type InstrumentId,
  type ProcedureOp,
  type Intervention,
  type SessionState,
} from "@clinicalcraft/core";
import { atOperatingTable, operationTitle } from "@clinicalcraft/world";
import type { App } from "../../app/context.js";
import { statusLabel } from "../../app/llm.js";
import { trTask } from "../../app/embodied-link.js";
import { missingCaps } from "../../app/stations.js";
import { delegateLine, delegationSummary, staffById, staffForAgent, type StaffRef } from "../../app/staff.js";
import type { ChatItem } from "../../app/store.js";
import { awayFromBed, studyDestinations } from "../../app/destinations.js";
import { ageText, sexText } from "../../app/world-bridge.js";
import { isQualifiedName } from "../../world/strings.js";
import { ct, getLocale, tr, trList, trMaybe } from "../../i18n/index.js";
import { clear, h, mount } from "../dom.js";
import type { PanelView } from "../panel.js";
import { portrait, STAFF_COLOURS } from "../portrait.js";
import { parseAddress, staffAddress } from "../address.js";
import { capList } from "./common.js";
import { label, stepVerdictOf, type FieldSeat } from "./surgery-controls.js";
import { bedsideTests } from "./tests-tab.js";
import { searchOrder, treatRow } from "./treat-row.js";
import { distanceNotice, offered, onlyDistance, refusalNote } from "./verdicts.js";

export { treatRow };

/** Cases whose full treatment list the learner opened in the Treat tab (kept open across re-renders). */
const treatListOpen = new Set<string>();

export { parseAddress };

export interface ConversationArgs {
  agent: string;
  staffId?: string;
  staffRole?: string;
  name?: string;
  tab?: "talk" | "exam" | "treat" | "tests" | "notes";
  focusInput?: boolean;
}

/**
 * The history questions the panel suggests in the session's phase: those that
 * can be asked there (`historyAvailable` — an item superseded by a phase twin
 * is left out even when it is listed for the phase, as in `/ask` and
 * `list_options`).
 */
export function suggestedHistory(c: CaseDefinition, state: Pick<SessionState, "phase">): HistoryItem[] {
  return c.history.filter((hi) => historyAvailable(c, hi.id, state.phase));
}

/**
 * The exam search: findings of the phase matched against `text`, resolved as
 * the examine tool does (`resolveFinding`): a clear winner, else a tie broken
 * by the more specific phrase (`matchSpecificity`), else ambiguous.
 */
export function resolveExamSearch(c: CaseDefinition, text: string, locale: string, phase: string): { hits: ReturnType<typeof matchExam>; resolution: Resolution } {
  const hits = matchExam(c, text, locale, { phase });
  return { hits, resolution: resolveHits(hits, text, (id) => matchSpecificity(c, "exam", text, locale, id)) };
}

function roleLabel(agent: string): string {
  return trMaybe(`role.${agent}`, agent);
}

/**
 * The caption under a member of staff's portrait: their role and name ("Nurse · Lin Xiao" / "护士 · 林晓"); the name
 * alone when it already says who they are — the facility's own words in brackets ("Dr Ito (surgeon)", "伊藤医生（主刀）":
 * `isQualifiedName`) or the role in it ("Nurse Feng (triage)") —, never a role before it.
 */
export function staffCaption(role: string, name: string): string {
  const word = roleLabel(role);
  return isQualifiedName(name) || name.toLowerCase().includes(word.toLowerCase()) ? name : `${word} · ${name}`;
}

/** Bedside tasks offered as chips — said to the colleague in words — when the session says they may be handed them. */
export const DELEGATE_TASKS = ["attach_monitor", "record_ecg", "obtain_iv_access"] as const;
export type DelegateTask = (typeof DELEGATE_TASKS)[number];

/**
 * The bedside tasks a colleague may be asked to do now: those of their delegation tasks the session says they may be
 * handed (`RoleState.delegable` — by role; nothing for the colleague standing by). None without their state.
 */
export function delegateTasks(state: Pick<RoleState, "delegable"> | null | undefined): DelegateTask[] {
  const tasks = state?.delegable ?? [];
  return DELEGATE_TASKS.filter((t) => tasks.includes(t));
}

/** The operating table's work offered as chips, asked of the colleague by name (`/delegate staff:<id> <task> [target]`). */
export interface TheatreOffer {
  /** Hold port …: each port of an instrument worked with traction (core `instrumentControl`) the field lets them take now (their own hand-over of it: the control, the two-port limit, consent). */
  hold: string[];
  /** Let go: they hold a port. */
  release: boolean;
  /** Hold the camera: the camera port is not theirs already. */
  camera: boolean;
  /** Camera on …: the field's regions. */
  aim: string[];
  /** Pass the …: each instrument the field lets them pass now. */
  pass: string[];
}

/**
 * The operating table's chips for a colleague, from what the session says they may be handed now
 * (`RoleState.delegable`: the operating table's tasks by control — the stand-in who operates and the colleague standing
 * by have none) and what the field takes from them now (`stepVerdictOf` with their body: core `fieldGate` and the
 * engine's own verdict — a port is offered to hold when its instrument is worked with traction (core
 * `instrumentControl`: the grasper; never an operating instrument: docs/PROCEDURE.md §3) and their own hand-over of it
 * is taken: the control, at most two ports, consent —, an instrument to pass only when their pass of it is), its
 * regions to aim at. Null before the operation, or when none of it is theirs. The session decides the rest: a refusal
 * says why and who holds the control.
 */
export function theatreOffer(state: Pick<RoleState, "delegable"> | null | undefined, staffId: string, f: FieldSeat | null, v: Pick<FieldView, "ports" | "regions" | "camera"> | null, instruments: readonly string[]): TheatreOffer | null {
  const tasks = state?.delegable ?? [];
  if (!v || !f) return null;
  const body = `staff:${staffId}`;
  const takes = (op: ProcedureOp) => stepVerdictOf(f, op, body) === null;
  const offer: TheatreOffer = {
    hold: tasks.includes("hold_traction") ? v.ports.filter((p) => p.instrument && p.holder !== staffId && instrumentControl(p.instrument) === THEATRE_TASK_CONTROL.hold_traction && takes({ op: "hand-over", port: p.port, to: staffId })).map((p) => p.port) : [],
    release: tasks.includes("release_traction") && v.ports.some((p) => p.holder === staffId),
    camera: tasks.includes("hold_camera") && v.camera?.holder !== staffId,
    aim: tasks.includes("aim_camera") ? v.regions.map((r) => r.id) : [],
    pass: tasks.includes("pass_instrument") ? instruments.filter((i) => takes({ op: "pass", instrument: i as InstrumentId })) : [],
  };
  return offer.hold.length || offer.release || offer.camera || offer.aim.length || offer.pass.length ? offer : null;
}

/** The line a theatre chip sends: a delegation by name, with what it needs (a port, a region, an instrument). */
export function theatreLine(staffId: string, task: string, target?: string): string {
  return `/delegate staff:${staffId} ${task}${target ? ` ${target}` : ""}`;
}

export function conversationPanel(app: App, args: ConversationArgs): () => PanelView {
  return () => {
    const game = app.game;
    if (!game) throw new Error("no game");
    const c = game.caseDef;
    const store = game.session.store;
    const isPatient = args.agent === "patient" || args.agent === "companion";
    const companion = c.patient.persona.companion;
    const agents = new Set<string>(isPatient ? ["patient", "companion"] : [args.agent]);
    // the colleague by name: the staff member aimed at, else the one this agent stands for here (`@nurse`: as the session
    // picks them — never the colleague standing by while the learner holds their place)
    const staffCtx = { facility: game.facility, slotId: game.slotId, world: game.session.world(), view: { caseDef: c, state: store.snapshot?.state ?? game.session.session.state, facility: game.facility } };
    const staff: StaffRef | null = isPatient ? null : args.staffId ? (staffById(args.staffId, staffCtx) ?? { staffId: args.staffId, role: args.staffRole ?? "", name: args.name ?? args.staffId }) : staffForAgent(args.agent, staffCtx);
    const staffRole = staff?.role || args.staffRole || args.agent;
    const staffName = staff?.name ?? roleLabel(staffRole);
    let tab: NonNullable<ConversationArgs["tab"]> = isPatient ? (args.tab === "tests" && !game.embodied ? "talk" : args.tab ?? "talk") : "talk";
    if (staff) game.activeStaff = staff.staffId;

    /* ---------------- talk tab ---------------- */
    const log = h("div", { class: "chat-log", role: "log", "aria-live": "polite", "aria-label": tr("conv.tab.talk") });
    const typing = h("div", { class: "typing", hidden: true });
    const input = h("input", {
      class: "chat-input",
      type: "text",
      autocomplete: "off",
      maxlength: "800",
      placeholder: isPatient ? tr("conv.placeholder") : staff ? tr("conv.placeholderStaff", { name: staffName }) : tr("conv.placeholderRole", { role: staffName }),
      "aria-label": isPatient ? tr("conv.placeholder") : staff ? tr("conv.placeholderStaff", { name: staffName }) : tr("conv.placeholderRole", { role: staffName }),
    });
    const sendBtn = h("button", { class: "primary", type: "submit" }, tr("conv.send"));
    const stopBtn = h("button", { type: "button", hidden: true, onclick: () => game.session.interrupt() }, tr("conv.stop"));
    const form = h("form", { class: "chat-form", onsubmit: (e: Event) => (e.preventDefault(), send()) }, input, sendBtn, stopBtn);
    const suggestions = h("div", { class: "suggestions" });
    const badge = h("div", { class: "llm-badge" });
    const grounded = h("div", { class: "grounded" });

    const send = (): void => {
      const raw = input.value.trim();
      if (!raw) return;
      input.value = "";
      if (/^[/／]/.test(raw)) {
        // Commands the web handles through its own UI (language, settings, export, leaving the case)
        // never reach the session: there they would change the session behind the UI's back.
        if (webCommand(app, raw)) return;
        // Other slash commands (/help, /vitals, /results…): the output is shown in this conversation.
        app.submit({ type: "user_message", text: raw }, isPatient ? "patient" : args.agent);
        return;
      }
      const available = game.session.session.availableAgents();
      const addressed = parseAddress(raw, available);
      // a colleague named in an `@` mention — by name or by the position they hold in this encounter ("@一助", "@扶镜手",
      // "@first assistant"): the session's own parse and resolver; they answer in their own window
      const named = addressed.to ? null : staffAddress(raw, { facility: game.facility, caseDef: c, state: store.snapshot?.state ?? game.session.session.state }, available);
      if (named?.kind === "ambiguous") {
        const names = named.staffIds.map((id) => staffById(id, staffCtx)?.name ?? id).join(getLocale().startsWith("zh") ? "、" : ", ");
        app.toast(tr("conv.addressAmbiguous", { names }), "", "warning");
        input.value = raw;
        return;
      }
      // the learner's own place named ("@一助" as the first assistant): nobody else holds it — said, nothing sent
      if (named?.kind === "self") {
        app.toast(tr("conv.addressSelf", { place: tr(`place.${named.place}`) }), "", "warning");
        input.value = raw;
        return;
      }
      if (named?.kind === "one") {
        if (named.text) app.say(named.text, named.agent, named.staffId);
        if (!staff || named.staffId !== staff.staffId) {
          const who = staffById(named.staffId, staffCtx);
          app.open("conversation", { agent: named.agent, staffId: named.staffId, staffRole: named.role, ...(who ? { name: who.name } : {}), focusInput: true });
        }
        return;
      }
      const to = addressed.to ?? (isPatient ? "patient" : args.agent);
      if (!addressed.text && !addressed.to) return;
      if (addressed.to && !addressed.text) {
        // "@nurse" alone: switch to that person's window instead of sending an empty line.
        if (!agents.has(addressed.to)) app.open("conversation", { agent: addressed.to, focusInput: true });
        return;
      }
      // Someone addressed from this window (`@nurse …`) answers here too.
      if (!agents.has(to)) {
        agents.add(to);
        renderedVersion = -1;
      }
      // the colleague of this window by name; in-world, words for the patient need the learner within earshot
      app.say(addressed.text, to, staff && to === args.agent ? staff.staffId : null);
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        send();
      }
      e.stopPropagation();
    });

    const renderBadge = (): void => {
      clear(badge);
      const offline = store.offline;
      const label = statusLabel(app.choice());
      badge.className = `llm-badge ${offline ? "offline" : "online"}`;
      badge.append(
        h("b", null, offline ? tr("conv.offlineBadge") : tr("conv.onlineBadge", { provider: label.provider, model: store.config?.model || label.model })),
        h("small", null, offline ? tr("conv.offlineExplain") : tr("conv.onlineExplain")),
      );
    };

    const renderGrounded = (): void => {
      clear(grounded);
      if (!isPatient) return;
      const last = [...store.chat].reverse().find((m) => m.role === "agent" && (m.agent === "patient" || m.agent === "companion") && !m.streaming);
      if (!last) return;
      grounded.append(h("div", { class: "eyebrow" }, tr("conv.grounded")));
      if (!last.grounded.length) {
        grounded.append(h("small", { class: "muted" }, tr("conv.groundedNone")));
        return;
      }
      const chips = h("div", { class: "fact-chips" });
      for (const id of last.grounded) {
        const item = c.history.find((x) => x.id === id);
        chips.append(h("span", { class: ["fact-chip", item?.disclosure === "unknown" ? "unknown" : ""], title: item ? ct(item.source) : id }, item ? ct(item.question) : id));
      }
      grounded.append(chips);
    };

    /** The colleague's state as the session knows it now (embodied: `staffStates`), or null. */
    const roleStateOf = (staffId: string): RoleState | null => game.session.session.staffStates().find((r) => r.actorId === `staff:${staffId}`) ?? null;

    /** The operating table's chips for this colleague (`theatreOffer`), each a delegation by name; null: none. */
    const theatreSection = (staffId: string, role: RoleState | null): HTMLElement[] | null => {
      const state = store.snapshot?.state ?? game.session.session.state;
      const def = procedureFor(c, state);
      const v: FieldView | null = def && state.procedure ? observeField(def, state.procedure) : null;
      const world = game.session.world();
      const seat = { c, s: state, facility: game.facility, ...(world ? { atTable: (body: string) => atOperatingTable(world, body) } : {}) };
      const offer = theatreOffer(role, staffId, seat, v, def?.instruments.map((i) => i.id) ?? []);
      if (!offer || !v) return null;
      // a command for the session (never words to say): its line and its outcome stay in this colleague's window
      const send = (task: string, target?: string) => app.submit({ type: "user_message", text: theatreLine(staffId, task, target) }, args.agent, staffId);
      const chip = (task: string, text: string, target?: string) => h("button", { type: "button", dataset: { task, ...(target ? { target } : {}) }, onclick: () => send(task, target) }, text);
      const picker = (task: string, text: string, options: { value: string; label: string }[]) => {
        const sel = h("select", { "aria-label": text, dataset: { task } }, options.map((o) => h("option", { value: o.value }, o.label)));
        return h("span", { class: "theatre-pick" }, sel, h("button", { type: "button", dataset: { task }, onclick: () => send(task, sel.value) }, text));
      };
      const regionName = (id: string) => {
        const r = v.regions.find((x) => x.id === id) ?? def?.regions.find((x) => x.id === id);
        return r ? ct(r.name) : id;
      };
      return [
        h("div", { class: "eyebrow delegate-head" }, tr("conv.theatre")),
        h("p", { class: "small muted" }, tr("conv.theatreHint")),
        h(
          "div",
          { class: "chips theatre-chips", id: "theatre-chips" },
          offer.hold.map((port) => chip("hold_traction", tr("emb.chip.hold_traction", { port }), port)),
          offer.release ? chip("release_traction", tr("emb.chip.release_traction")) : null,
          offer.camera ? chip("hold_camera", tr("emb.chip.hold_camera")) : null,
          offer.aim.length ? picker("aim_camera", tr("emb.chip.aim_camera"), offer.aim.map((id) => ({ value: id, label: regionName(id) }))) : null,
          offer.pass.length ? picker("pass_instrument", tr("emb.chip.pass_instrument"), offer.pass.map((i) => ({ value: i, label: label("instrument", i) }))) : null,
        ),
      ];
    };

    const renderSuggestions = (): void => {
      clear(suggestions);
      if (!isPatient) {
        const prompts = trList(
          (args.agent === "nurse" || args.agent === "radiologist" || args.agent === "pathologist" || args.agent === "attending" ? `prompt.${args.agent}` : "prompt.default") as "prompt.nurse",
        );
        suggestions.append(
          h("div", { class: "eyebrow" }, tr("conv.quick")),
          h(
            "div",
            { class: "chips" },
            prompts.map((p) => h("button", { type: "button", onclick: () => app.say(p, args.agent, staff?.staffId ?? null) }, p)),
          ),
        );
        // embodied: what the session says this colleague may be handed now (their role; the operating table's by control)
        const role = game.embodied && staff ? roleStateOf(staff.staffId) : null;
        // a bedside task their role may do — in words: they answer and act themselves
        const tasks = delegateTasks(role);
        if (staff && tasks.length) {
          suggestions.append(
            h("div", { class: "eyebrow delegate-head" }, tr("conv.delegate")),
            h("p", { class: "small muted" }, tr("conv.delegateHint")),
            h(
              "div",
              { class: "chips delegate-chips", id: "delegate-chips" },
              tasks.map((task) => h("button", { type: "button", dataset: { task }, title: tr(`req.say.${task}`), onclick: () => app.say(tr(`req.say.${task}`), args.agent, staff.staffId) }, trTask(task))),
            ),
          );
        }
        // embodied: the operating table's work, asked of them by name — as their controls allow, the session says
        const theatre = staff ? theatreSection(staff.staffId, role) : null;
        if (theatre) suggestions.append(...theatre);
        // embodied: ask this colleague to take the patient to a study or back to bed — in words, as typed
        const world = game.embodied ? game.session.world() : null;
        if (world && staff && (role?.delegable ?? []).includes("transport_patient")) {
          const take = (text: string, dest: string) => h("button", { type: "button", dataset: { take: dest }, onclick: () => app.say(text, args.agent, staff.staffId) }, text);
          suggestions.append(
            h("div", { class: "eyebrow delegate-head" }, tr("conv.moveTake")),
            h("p", { class: "small muted" }, tr("conv.moveTakeHint", { name: staffName })),
            h(
              "div",
              { class: "chips move-chips", id: "take-chips" },
              studyDestinations(world, c, getLocale()).map((d) => take(tr("move.take", { place: d.name }), d.id)),
              awayFromBed(world) ? take(tr("move.takeBack"), "home") : null,
            ),
          );
        }
        // embodied: any colleague comes to the bedside when asked, and goes back to their post
        if (world && staff) {
          const ask = (key: "req.say.come" | "req.say.back", kind: string) => h("button", { type: "button", dataset: { ask: kind }, onclick: () => app.say(tr(key), args.agent, staff.staffId) }, tr(key));
          suggestions.append(h("div", { class: "eyebrow delegate-head" }, tr("conv.staffMove")), h("div", { class: "chips move-chips", id: "come-chips" }, ask("req.say.come", "come"), ask("req.say.back", "back")));
        }
        return;
      }
      // embodied: walking with the patient — said to them (the session understands the same sentences typed)
      const world = game.embodied ? game.session.world() : null;
      if (world) {
        const say = (text: string, kind: string, label = text) => h("button", { type: "button", dataset: { move: kind }, onclick: () => app.say(text, "patient") }, label);
        const place = world.patientPlace();
        const escorted = place?.escort !== undefined;
        // the two postures they are not in now (lie down, sit up, stand up) — not while walking with you
        const postures = escorted || !place ? [] : (["lying", "sitting", "standing"] as const).filter((p) => p !== place.posture);
        suggestions.append(
          h("div", { class: "eyebrow delegate-head" }, tr("conv.move")),
          h("p", { class: "small muted" }, tr("conv.moveHint")),
          h(
            "div",
            { class: "chips move-chips", id: "move-chips" },
            escorted ? say(tr("move.wait"), "wait") : say(tr("move.follow"), "follow"),
            postures.map((p) => say(tr(`pose.${p}`), p)),
            studyDestinations(world, c, getLocale()).map((d) => say(tr("move.withMe", { place: d.name }), d.id)),
            awayFromBed(world) ? say(tr("move.back"), "home", tr("move.backLabel")) : null,
          ),
        );
      }
      const state = store.snapshot?.state ?? game.session.session.state;
      const items = suggestedHistory(c, state);
      const open = items.filter((hi) => !state.asked.includes(hi.id));
      suggestions.append(
        h("div", { class: "suggest-head" }, h("h3", null, tr("conv.suggested")), h("span", { class: "muted small" }, tr("conv.askedCount", { n: items.length - open.length, total: items.length }))),
        h("p", { class: "small muted" }, tr("conv.suggestedHint")),
      );
      if (!open.length) {
        suggestions.append(h("div", { class: "empty" }, tr("conv.allAsked")));
        return;
      }
      const groups = new Map<string, HistoryItem[]>();
      for (const hi of open) groups.set(hi.topic, [...(groups.get(hi.topic) ?? []), hi]);
      let first = true;
      for (const [topic, list] of groups) {
        const details = h(
          "details",
          { class: "topic", open: first || groups.size <= 3 },
          h("summary", null, trMaybe(`topic.${topic}`, topic), h("span", { class: "count" }, String(list.length))),
          list.map((hi) =>
            h(
              "button",
              { type: "button", class: "question", dataset: { item: hi.id }, onclick: () => app.act({ type: "ask", itemId: hi.id, via: "button" }) },
              h("span", null, ct(hi.question)),
              h("span", { class: "tick" }, tr("conv.ask")),
            ),
          ),
        );
        first = false;
        suggestions.append(details);
      }
    };

    let renderedVersion = -1;
    const renderLog = (): void => {
      if (renderedVersion === store.version) return;
      renderedVersion = store.version;
      const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
      clear(log);
      const items = store.chatFor(agents, staff?.staffId ?? null);
      if (!items.length) log.append(h("div", { class: "chat-empty" }, isPatient ? tr("conv.empty") : staff ? tr("conv.emptyStaff", { name: staffName }) : tr("conv.emptyRole", { role: staffName })));
      const nameOf = (id: string) => staffById(id, staffCtx)?.name ?? null;
      // world entities and actors by name (a delegation's steps)
      const entityName = (id: string) => {
        const e = staffCtx.world?.entity(id);
        return e ? ct(e.name) : null;
      };
      // a thing's operation by the name the world gives it (a delegation's step: never the catalog operation's id)
      const operationOf = (id: string, op: string): string | null => {
        const e = staffCtx.world?.entity(id);
        return e ? operationTitle(e, op, getLocale()) : null;
      };
      // what an operating table's delegation names, by name (a port by its letter, a region, an instrument)
      const targetName = (x: string): string | null => {
        const s0 = store.snapshot?.state ?? game.session.session.state;
        const def = procedureFor(c, s0);
        if (s0.procedure?.ports.some((p) => p.site === x)) return x;
        const region = def?.regions.find((r) => r.id === x);
        if (region) return ct(region.name);
        if (def?.instruments.some((i) => i.id === x)) return label("instrument", x);
        return entityName(x);
      };
      for (const m of items) log.append(chatBubble(m, c, nameOf, entityName, targetName, operationOf));
      const busy = store.busyAmong(agents);
      typing.hidden = !busy;
      if (busy) {
        const who = busy.agent === "patient" ? ct(c.patient.displayName) : busy.agent === "companion" && companion ? ct(companion.name) : isPatient ? roleLabel(busy.agent) : staffName;
        const text = busy.phase === "awaiting_approval" ? tr("turn.approval") : busy.phase === "executing_tools" ? tr("turn.tools", { name: who }) : busy.phase === "streaming" ? tr("turn.speaking", { name: who }) : tr("turn.thinking", { name: who });
        mount(typing, h("span", { class: "dots", "aria-hidden": "true" }, h("i"), h("i"), h("i")), text);
        log.append(typing);
      }
      stopBtn.hidden = !busy;
      if (nearBottom || items.length < 3) log.scrollTop = log.scrollHeight;
      renderGrounded();
    };

    const talk = (): HTMLElement => {
      const caption = isPatient
        ? args.agent === "companion" && companion
          ? `${ct(companion.name)} · ${roleLabel("companion")}`
          : tr("conv.portraitCaption", { sex: sexText(c), age: ageText(c) })
        : staff
          ? // "Nurse · Lin Xiao"; a name that already says who they are ("Dr Mori (assistant surgeon)") alone
            staffCaption(staffRole, staffName)
          : roleLabel(staffRole);
      const look = isPatient ? (args.agent === "companion" && companion?.appearance ? { ...c.patient.appearance, ...companion.appearance } : c.patient.appearance) : { ...(STAFF_COLOURS[staffRole] ?? { shirt: "#6d9fba" }), hair: "#3b3027" };
      const tags = isPatient ? c.patient.tags.map((x) => h("span", { class: "tag" }, ct(x))) : [];
      const side = h(
        "div",
        { class: "convo-side" },
        portrait(look, caption),
        tags.length ? h("div", { class: "tags" }, tags) : null,
        isPatient ? h("p", { class: "small muted" }, ct((c.extensions?.v4 as { patientPanel?: { note?: never } } | undefined)?.patientPanel?.note) || tr("conv.note")) : null,
        badge,
        grounded,
      );
      // in the scrub nurse's place no history is taken and no one consulted: said before the session refuses it
      const seat = (store.snapshot?.state ?? game.session.session.state).seat;
      const main = h(
        "div",
        { class: "convo-main" },
        isPatient && seat === "scrub-nurse" ? h("p", { class: "notice", id: "conv-scrub-note", role: "note" }, tr("scrub.notYours")) : null,
        log,
        form,
        h("p", { class: "small muted address-hint" }, tr("conv.addressHint")),
        suggestions,
      );
      return h("div", { class: "split convo" }, side, main);
    };

    /* ---------------- examine tab ---------------- */
    const examine = (): HTMLElement => {
      const wrap = h("div", { class: "exam-tab" });
      const state = store.snapshot?.state ?? game.session.session.state;
      // clinical mode: the facility's bedside capabilities (embodied rows follow the world's verdict)
      const caps = game.embodied ? new Set<string>() : game.stations.bedsideCaps(game.slotId);
      const result = h("div", { class: "exam-result" });
      const q = h("input", { type: "text", placeholder: tr("exam.search"), "aria-label": tr("exam.search"), autocomplete: "off" });
      q.addEventListener("keydown", (e) => e.stopPropagation());
      const doSearch = (e?: Event) => {
        e?.preventDefault();
        const text = q.value.trim();
        if (!text) return;
        // Same resolution as the examine tool: perform only a clear winner (≥ 0.55 and ahead of the
        // runner-up). A weak or tied match ("examine the eyes" ~ "palpate the abdomen" at 0.5) is not
        // that manoeuvre: say it is not recorded and offer the closest recorded ones to choose from.
        const { hits, resolution } = resolveExamSearch(c, text, getLocale(), state.phase);
        mount(result);
        if (resolution.kind === "id") {
          const f = c.exam.find((x) => x.id === resolution.id);
          if (f) perform(f);
          return;
        }
        // Two strong, close matches: ask which; only weak matches: not recorded, closest offered.
        const strong = resolution.kind === "ambiguous" && (hits[0]?.score ?? 0) >= RESOLVE_THRESHOLD;
        if (!strong) result.append(h("div", { class: "notice", id: "exam-not-recorded" }, ct(c.examNotRecorded) || tr("exam.notRecorded")));
        if (resolution.kind === "ambiguous") {
          const options = resolution.ids.map((id) => c.exam.find((x) => x.id === id)).filter((f): f is ExamFinding => !!f);
          result.append(
            h("p", { class: "small muted" }, tr(strong ? "exam.which" : "exam.closest")),
            h(
              "div",
              { class: "row wrap exam-candidates" },
              options.map((f) => h("button", { type: "button", class: "candidate", dataset: { finding: f.id }, onclick: () => perform(f) }, ct(f.maneuver))),
            ),
          );
        }
      };
      // embodied: the world's verdict from where the learner stands (the click itself goes through act: a short
      // step, or the refusal with the way there)
      const emb = game.embodied;
      const verdictOf = (f: ExamFinding) => emb?.verdict({ type: "examine", findingId: f.id }) ?? null;
      const perform = (f: ExamFinding) => {
        if (!emb) {
          const missing = missingCaps(f.requires, caps);
          if (missing.length) {
            app.toast(ct(f.maneuver), tr("exam.needs", { caps: capList(missing) }), "warning");
            return;
          }
        }
        app.act({ type: "examine", findingId: f.id });
      };
      wrap.append(h("p", { class: "small muted" }, tr("exam.lead")), h("form", { class: "exam-search", onsubmit: doSearch }, q, h("button", { class: "primary" }, tr("exam.do"))), result);
      const items = c.exam.filter((f) => availableInPhase(f, state));
      if (!items.length) {
        wrap.append(h("div", { class: "notice" }, ct(c.examNotRecorded) || tr("exam.none")));
        return wrap;
      }
      const verdicts = new Map(items.map((f) => [f.id, verdictOf(f)] as const));
      const away = emb ? distanceNotice(game, [...verdicts.values()].filter((v) => !!v)) : null;
      if (away) wrap.append(away);
      const groups = new Map<string, ExamFinding[]>();
      for (const f of items) groups.set(f.system, [...(groups.get(f.system) ?? []), f]);
      for (const [system, list] of groups) {
        wrap.append(
          h("h4", { class: "group-title" }, trMaybe(`system.${system}`, system)),
          h(
            "div",
            { class: "exam-list" },
            list.map((f) => {
              const done = state.examined.includes(f.id);
              const v = verdicts.get(f.id) ?? null;
              // clinical mode: the facility's bedside capabilities; embodied: the world's verdict
              const missing = v ? [] : missingCaps(f.requires, caps);
              const refusedHere = !!v && v.kind === "refused" && !onlyDistance(v);
              const disabled = !done && (v ? !offered(v) : missing.length > 0);
              return h(
                "div",
                { class: ["exam-row", done ? "done" : "", f.abnormal && done ? "abnormal" : ""] },
                h(
                  "button",
                  { type: "button", class: "question", disabled, dataset: { finding: f.id }, onclick: () => perform(f) },
                  h("span", null, ct(f.maneuver)),
                  h("span", { class: "tick" }, done ? tr("exam.done") : missing.length ? tr("exam.needs", { caps: capList(missing) }) : refusedHere ? tr("exam.notHere") : tr("exam.do") + " →"),
                ),
                !done && v ? refusalNote(v) : null,
                done ? h("div", { class: "finding" }, ct(f.finding)) : null,
              );
            }),
          ),
        );
      }
      return wrap;
    };

    /* ---------------- treat tab ---------------- */
    const treat = (): HTMLElement => {
      const wrap = h("div", { class: "treat-tab" });
      const scope = store.config?.practiceScope ?? game.session.settings.practiceScope;
      wrap.append(h("p", { class: "small muted" }, tr("treat.lead")));
      if (scope !== "full") wrap.append(h("p", { class: "notice" }, tr("treat.scopeLocked")));
      if (!c.interventions.length) {
        wrap.append(h("div", { class: "empty" }, tr("treat.empty")));
        return wrap;
      }
      // clinical mode: the facility's bedside capabilities (embodied rows follow the world's verdict)
      const caps = game.embodied ? new Set<string>() : game.stations.bedsideCaps(game.slotId);
      const result = h("div");
      const q = h("input", { type: "text", placeholder: tr("treat.search"), "aria-label": tr("treat.search"), autocomplete: "off" });
      q.addEventListener("keydown", (e) => e.stopPropagation());
      const search = (e?: Event) => {
        e?.preventDefault();
        const text = q.value.trim();
        const hits = text ? matchInterventions(c, text, getLocale()) : [];
        mount(result);
        if (!hits.length) {
          result.append(h("div", { class: "empty" }, tr("treat.noMatch")));
          return;
        }
        // words that state a dose are an order: each row found gives the words that order its item (its own clause
        // when they order several), its dose checked against the dose prepared (docs/PROTOCOL.md §3.2) — never
        // silently the preset
        for (const hit of hits.slice(0, 4)) {
          const iv = c.interventions.find((x) => x.id === hit.id);
          if (iv) result.append(treatRow(app, game, iv, caps, scope !== "full", searchOrder(c, text, iv.id, getLocale())));
        }
      };
      wrap.append(h("form", { class: "exam-search", onsubmit: search }, q, h("button", { class: "primary" }, tr("treat.find"))), result);
      // embodied: away from the patient, one notice with the way there (the rows keep only their own reasons)
      const emb = game.embodied;
      const away = emb ? distanceNotice(game, c.interventions.map((iv) => emb.verdict({ type: "intervene", interventionId: iv.id }))) : null;
      if (away) wrap.insertBefore(away, wrap.children[1] ?? null);
      // what was given so far, ready to give again — the engine's record (`dosesGiven`: an attempt out of order gave
      // nothing; a resumed encounter keeps what it gave)
      const state = store.snapshot?.state ?? game.session.session.state;
      const given = c.interventions.filter((iv) => dosesGiven(state, iv.id) > 0);
      if (given.length) {
        wrap.append(h("h4", { class: "group-title" }, tr("treat.givenTitle")), h("div", { class: "treat-list" }, given.map((iv) => treatRow(app, game, iv, caps, scope !== "full"))));
      }
      // every treatment of the case only on request: the list names options — later steps, a decision's answer — the
      // learner has not thought of yet, so it is closed until they open it (it stays open for this case once opened)
      const groups = new Map<string, Intervention[]>();
      for (const iv of c.interventions) groups.set(iv.kind, [...(groups.get(iv.kind) ?? []), iv]);
      const all = h(
        "details",
        { class: "topic treat-all", open: treatListOpen.has(c.id) },
        h("summary", null, h("span", null, tr("treat.browseAll")), h("span", { class: "count" }, String(c.interventions.length))),
        h("p", { class: "small muted" }, tr("treat.browseAllNote")),
        ...[...groups].flatMap(([kind, list]) => [h("h4", { class: "group-title" }, trMaybe(`kind.${kind}`, kind)), h("div", { class: "treat-list" }, list.map((iv) => treatRow(app, game, iv, caps, scope !== "full")))]),
      ) as HTMLDetailsElement;
      all.addEventListener("toggle", () => (all.open ? treatListOpen.add(c.id) : treatListOpen.delete(c.id)));
      wrap.append(all);
      return wrap;
    };

    /* ---------------- tests tab (embodied: order at the patient's side) ---------------- */
    const tests = (): HTMLElement => bedsideTests(app, game);

    /* ---------------- notes tab ---------------- */
    const notes = (): HTMLElement => {
      const state = store.snapshot?.state ?? game.session.session.state;
      const area = h("textarea", { rows: "4", placeholder: tr("notes.placeholder"), "aria-label": tr("notes.placeholder"), maxlength: "4000" });
      area.addEventListener("keydown", (e) => e.stopPropagation());
      return h(
        "div",
        { class: "notes-tab" },
        h("p", { class: "small muted" }, tr("notes.lead")),
        area,
        h(
          "div",
          { class: "row wrap", style: "margin:10px 0 18px" },
          h(
            "button",
            {
              class: "primary",
              type: "button",
              onclick: () => {
                const text = area.value.trim();
                if (!text) return;
                app.act({ type: "note", text });
                area.value = "";
              },
            },
            tr("notes.add"),
          ),
        ),
        state.notes.length
          ? h(
              "div",
              { class: "note-list" },
              [...state.notes].reverse().map((n) => h("div", { class: "note-item" }, h("small", null, tr("notes.at", { min: Math.round(n.at) })), h("p", null, n.text))),
            )
          : h("div", { class: "empty" }, tr("notes.empty")),
      );
    };

    /* ---------------- tabs ---------------- */
    const tabBody = h("div", { class: "tab-body" });
    // the bedside tests tab in embodied mode (clinical mode orders at the workstations, as V4 does)
    const tabs = isPatient ? (game.embodied ? (["talk", "exam", "treat", "tests", "notes"] as const) : (["talk", "exam", "treat", "notes"] as const)) : (["talk"] as const);
    const tabBar = h("div", { class: "tabs", role: "tablist" });
    const tabButtons = new Map<string, HTMLButtonElement>();
    for (const id of tabs) {
      const b = h("button", { type: "button", role: "tab", class: "tab", id: `tab-${id}`, "aria-selected": String(id === tab), dataset: { tab: id }, onclick: () => select(id) }, tr(`conv.tab.${id}`));
      tabButtons.set(id, b);
      tabBar.append(b);
    }
    let talkEl: HTMLElement | null = null;
    const select = (id: typeof tab): void => {
      tab = id;
      for (const [k, b] of tabButtons) {
        b.setAttribute("aria-selected", String(k === id));
        b.classList.toggle("active", k === id);
      }
      clear(tabBody);
      if (id === "talk") {
        talkEl ??= talk();
        tabBody.append(talkEl);
        renderedVersion = -1;
        renderLog();
        renderSuggestions();
        renderBadge();
        requestAnimationFrame(() => (log.scrollTop = log.scrollHeight));
      } else tabBody.append(id === "exam" ? examine() : id === "treat" ? treat() : id === "tests" ? tests() : notes());
    };
    select(tab);

    let lastState = store.snapshot?.state;
    // where the patient is and whom they walk with (the movement chips follow the world, not clinical state)
    const placeKey = (): string => {
      const p = game.embodied ? game.session.world()?.patientPlace() : null;
      return p ? `${p.slot ?? ""}|${p.provider ?? ""}|${p.escort ?? ""}|${p.posture}` : "";
    };
    let lastPlace = placeKey();
    return {
      id: "conversation",
      kicker: isPatient ? tr("conv.kicker") : tr("conv.kickerStaff"),
      title: isPatient ? tr("conv.titlePatient") : tr("conv.titleStaff", { name: staffName }),
      variant: "wide",
      body: [tabs.length > 1 ? tabBar : null, tabBody],
      focus: args.focusInput || !isPatient ? input : null,
      update() {
        const state = store.snapshot?.state;
        const place = placeKey();
        const placeChanged = place !== lastPlace;
        lastPlace = place;
        const stateChanged = state !== lastState;
        lastState = state;
        if (tab === "talk") {
          renderLog();
          // (never under a choice being made in one of its lists: the operating table's pickers)
          const choosing = document.activeElement instanceof HTMLSelectElement && suggestions.contains(document.activeElement);
          if ((stateChanged || placeChanged) && !choosing) renderSuggestions();
          renderBadge();
        } else if (stateChanged) {
          const scroll = tabBody.parentElement?.scrollTop ?? 0;
          select(tab);
          if (tabBody.parentElement) tabBody.parentElement.scrollTop = scroll;
        }
      },
      dispose() {
        if (staff && game.activeStaff === staff.staffId) game.activeStaff = null;
      },
    };
  };
}

function chatBubble(m: ChatItem, c: CaseDefinition, nameOf: (staffId: string) => string | null = () => null, entityName: (id: string) => string | null = () => null, targetName: (target: string) => string | null = () => null, operationOf: (id: string, op: string) => string | null = () => null): HTMLElement {
  // a delegation's outcome in words (the session's text names operations and entities by id)
  const delegation = m.role === "system" && m.speaker === "/delegate" ? delegationSummary(m.data, entityName, operationOf) : null;
  if (delegation) {
    return h(
      "div",
      { class: ["msg", "system", `tone-${m.tone}`, "delegation-result"], title: m.text },
      h("b", null, tr("conv.delegateTitle")),
      h("span", null, [delegation.head, ...delegation.steps].join("\n")),
    );
  }
  if (m.role === "system") {
    return h("div", { class: ["msg", "system", `tone-${m.tone}`], role: m.tone === "error" ? "note" : null }, m.speaker ? h("b", null, m.speaker) : null, m.text ? h("span", null, m.text) : null);
  }
  const learner = m.role === "learner";
  // the learner's delegation (the delegate chips) as a sentence, the command itself in the tooltip
  const delegated = learner && m.tone === "command" ? delegateLine(m.text, nameOf, targetName) : null;
  if (delegated) {
    return h(
      "div",
      { class: ["msg", "learner", `agent-${m.agent}`, "delegation"], dataset: { agent: m.agent } },
      h("div", { class: "who" }, tr("role.learner")),
      h("div", { class: "bubble", title: m.text }, delegated),
    );
  }
  // said to a colleague by name: "Learner → Lin Xiao" (else the role: "Learner → Nurse")
  const to = m.staffId ? nameOf(m.staffId) : null;
  const name = learner ? (m.agent !== "patient" && m.agent !== "companion" ? `${tr("role.learner")} → ${to ?? trMaybe(`role.${m.agent}`, m.agent)}` : tr("role.learner")) : m.speaker === "monitor" ? tr("role.monitor") : m.speaker;
  const meta: (HTMLElement | null)[] = [];
  if (!learner && m.nonverbal) meta.push(h("i", { class: "nonverbal" }, m.nonverbal));
  if (!learner && m.grounding === "template") meta.push(h("small", { class: "grounding-note" }, tr("conv.groundingTemplate")));
  const factIds = !learner ? m.grounded.filter((id) => c.history.some((x) => x.id === id)) : [];
  return h(
    "div",
    { class: ["msg", learner ? "learner" : "agent", `agent-${m.agent}`, m.streaming ? "streaming" : "", m.tone === "command" ? "tone-command" : ""], dataset: { agent: m.agent } },
    h("div", { class: "who" }, name),
    h("div", { class: "bubble" }, m.text || (m.streaming ? "…" : ""), meta),
    factIds.length ? h("div", { class: "facts", title: tr("conv.grounded") }, "◆ ".repeat(Math.min(factIds.length, 5)).trim()) : null,
  );
}

/**
 * Handle a slash command the web owns: `/lang` switches the whole UI (and the
 * session) like the settings panel; provider/model/approval/scope open the
 * settings; `/export` downloads the learning record; `/quit` and `/clear`
 * point to the pause menu; `/assess` runs and says where the result is.
 * Returns false for every other command (the session runs it).
 */
export function webCommand(app: App, raw: string): boolean {
  const m = /^[/／]\s*(\S+)\s*([\s\S]*)$/.exec(raw.trim());
  if (!m) return false;
  const name = m[1]!.toLowerCase();
  const arg = m[2]!.trim();
  switch (name) {
    case "lang": {
      const v = arg.toLowerCase();
      const locale = /^(zh|zh-cn|cn|中文)$/.test(v) ? "zh-CN" : /^(en|english|英文)$/.test(v) ? "en" : null;
      if (locale) app.setLocale(locale);
      else app.toast(tr("conv.cmd.langUsage"), tr("conv.cmd.langCurrent", { locale: getLocale() }));
      return true;
    }
    case "provider":
    case "model":
    case "approval":
    case "scope":
      app.toast(tr("conv.cmd.settings", { name }));
      app.open("settings");
      return true;
    case "export":
      app.exportRecord();
      return true;
    case "quit":
    case "exit":
    case "clear":
      app.toast(tr("conv.cmd.menu", { name }));
      return true;
    case "assess":
      app.submit({ type: "assess" });
      app.toast(tr("conv.cmd.assess"));
      return true;
    default:
      return false;
  }
}

