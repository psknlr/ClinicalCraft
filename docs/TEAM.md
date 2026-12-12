# The care team · 手术团队

How the staff of a room work **on their own**, as a team, in in-world mode: nobody tells them each step. A case
with a `team` names the room, the members and their duties. In the case's team phases, each member:

- decides what to do next from **their own view**: what their body perceives, what was said to them, and the tasks
  they carry;
- talks to colleagues with **check-back**: a request, a read-back, then a confirmation;
- acts with their **own body**: in the world through the world's action bus, at the operating table through the
  `operate` tool under the team's own caller (§4.5);
- **verifies** results with their own eyes.

Authored **team scenarios** set up initial conditions (a need, a colleague on a break, an instrument somewhere else,
a swab out of sight, information only one colleague holds) and never the steps. The team is an operating room's in
SurgeryCraft's Case 126 and an emergency room's in the built-in `acute-ischemic-stroke` (§4.7).

This is the contract (code: `packages/agent/src/session/team/`, `packages/core/src/schema/team.ts`,
`packages/core/src/engine/team.ts`, `packages/world/src/conceal.ts`, `packages/bench/src/team/`,
`packages/web/src/ui/panels/team.ts`; the count record: `packages/core/src/engine/count.ts`,
`packages/agent/src/session/count.ts`). If code and this page disagree, fix one of them in the same change.

Learner-facing words follow [GLOSSARY.md](GLOSSARY.md): the care team (手术团队), circulating nurse (巡回护士), scrub
nurse (洗手护士), surgeon (术者), first and second assistant (第一助手、第二助手), controls (分工权限), your place in the
team (你担任的岗位), stand-in surgeon (主刀同事), line-up (团队配置), read-back (复述确认), count (清点), count
discrepancy (清点不符), hold on closure (暂停关闭), unsafe progression (不安全推进), observer mode (观察模式).

## 1. What a case declares

```jsonc
"team": {
  "room": "or-7",                        // the room the team works in
  "phases": ["operation"],               // the case phases in which it works on its own
  "waitRounds": 3,                       // rounds a member waits for an answer before rerouting or escalating
  "members": [
    { "staff": "or-7.circulating-nurse", "duties": ["circulate"] },
    { "staff": "or-7.scrub-nurse", "duties": ["instruments", "count"] },
    { "staff": "or-7.anaesthetist", "duties": ["anaesthesia"] },
    { "staff": "surgeon", "duties": ["surgeon"] }      // the learner (or the simulated surgeon, observer mode)
    // optional "name": what the team calls a member aloud — { "en": "the doctor", "zh-CN": "医生" } in an ED team
  ],
  "cover": [                             // optional: who takes over a member's duty when they must leave (§5)
    { "staff": "l1-anaesthetist", "duties": ["anaesthesia"] }
  ],
  "count": {                             // optional: the count the team keeps, item by item (§4.3)
    "item": "sc-gauze-swab", "name": { "zh-CN": "纱布", "en": "swabs" },
    "when": { "procedure": { "specimen": "extracted" } },
    "searchPlaces": ["or-7.mayo", "or-7.back-table", "or-7.lap-tower"],
    "closure": "record"                  // closure on an open count: "record" (an unsafe progression) or "refuse"
  },
  "scenarios": [ … ]                     // §6
}
```

Duties:
- `circulate`: the circulating nurse (in an emergency room, the nurse coordinating at the bedside). She notices needs,
  chooses whom to ask, verifies and escalates; she also searches the room when the count is short. She may be posted
  in another room of the facility (the ED nurse at the station): with something to do she first walks to the team's
  room (`team.join.<staff>.<n>`, a receipt like any act).
- `instruments`: the scrub nurse. She locates, carries and hands over instruments.
- `count`: the member who counts.
- `surgeon`: the clinician in charge — the learner: the operating surgeon in an operating room (while the learner
  holds another place in the team, the stand-in surgeon: "Places" below), the doctor in an ED team (a member's `name`
  says what the team calls them).
- `anaesthesia`: the room's anaesthetist. No team policy acts on it; asked to leave the room while the patient is
  under anaesthesia, they hand over first (§5, "leaving an anaesthetised patient").
- `assist`: an assistant at the table with the surgeon, a first or a second assistant; their controls say for what.
  They answer requests about the operative field — traction, letting go, the camera — and, holding the camera, follow
  the work (§4.4).
- `inform`: a colleague who holds information the team needs (the triage nurse who heard it from the family): asked
  for it, they report it back (§4.7). Any member holding information does the same, whatever their duty.

### Positions and controls

A member's **position** (docs/CHARACTERS.md §2) is their own `position` when the team gives one — needed when two
members share a duty, as a first and a second assistant both `assist`, and when, in an operating room, the facility
gives the staff member another job than their duties name ("Checks" below; outside an operating room a member who
circulates, her duties naming no other position, keeps her post's position without one — the ED nurse stays a ward
nurse in her card, her dress and the team's list, and the circulating nurse's controls her duty gives her work nothing
there) — else it follows from their duties, read by priority, never by their order: `surgeon`, `anaesthesia`,
`instruments`, `assist`, `circulate`, `count` (so `[count, instruments]` is a scrub nurse; `inform` names no position).
`assistant-surgeon`, the first assistant's old name, counts as `first-assistant` wherever controls, places or
sterility are decided (`canonicalPosition`).

A **control** is a named permission to work one part of an operation (`SurgicalControlSchema`, named by
`CONTROL_TITLES`): `operate`, `camera`, `retract` (traction), `suction`, `close`, `instruments` (the instrument table),
`count`, `equipment`, `anaesthesia`. The first six are worked at the sterile field and go to scrubbed positions only
(`STERILE_POSITIONS`: the surgeon, both assistants, the scrub nurse), `equipment` and `anaesthesia` to the others, and
`count` is held on both sides. Who works at a given moment is decided by holding — a port's holder in the field, a
carried item's holder in the world — never by the control alone.

| position | default controls (`DEFAULT_CONTROLS`) |
|---|---|
| surgeon | operate, camera, retract, suction, close |
| first assistant (and the assistant surgeon) | retract, suction — and camera while no second assistant is present |
| second assistant | camera, retract, suction |
| scrub nurse | instruments, count |
| circulating nurse | count, equipment |
| anaesthetist | anaesthesia |
| every other position | none |

The surgeon's controls cover every assistant's work, so no reference path depends on an assistant. A member's own
`controls` replace their position's defaults and the camera rule (a scrub nurse who also holds the camera:
`["instruments", "count", "camera"]`; a team whose surgeon keeps the camera gives the first assistant
`["retract", "suction"]`). The **team as it is** in an encounter (`effectiveTeam`) is the base members, the chosen
line-up's assistants and the chosen team scenario's relief colleagues, less whoever that scenario makes absent: who is
present decides who holds the camera, never the learner's place.

```jsonc
"members": [
  …,
  { "staff": "or-1.assistant", "duties": ["assist"] },                         // the first assistant (illustrative ids)
  { "staff": "surgeon", "duties": ["surgeon"], "standIn": "or-1.surgeon" }     // the operator while the learner holds a place
],
"lineups": [{                            // optional: assistants added for one encounter (`start {lineup}`)
  "id": "three-surgeons", "name": { … }, "provenance": "authored",
  "members": [{ "staff": "or-1.second", "duties": ["assist"], "position": "second-assistant" }]
}]
```

The resolvers (core `engine/seats.ts`) read only the case and the start's choices — the facility only for a staff
member outside the team: `memberPosition`, `staffPosition` (for role cards and dress: the team's position, the
facility's, the duties, the facility role's default), `memberControls`, `fieldControls` (the operative field: whoever
operates is unrestricted, a member holds their controls, a colleague outside the team traction and suction — only
those their own position allows when the team lists them but they are not in it this encounter: a line-up not chosen,
a scenario's relief or absent member, the cover), `bodyControls` (a body, in the field or in the world), `seatsOf`,
`canJoinTeam`, `seatMember`, `operatorOf`,
`standingBy`, `memberBody` and `refOfBody`. `refOfBody` is closed: a call with no body is the learner's body; it answers
the operator (no actor) for the learner's body while the learner operates and for the stand-in's while the learner
holds a place, a staff id for the learner's body in a place (that place's member) and for any other staff body, and
nothing (`null`, to be refused) for the colleague standing by and for any other body. **The operative field enforces
the controls** (docs/PROCEDURE.md §3: `seatCheck` — a colleague's step needs the control it is worked with, and taking
an instrument its control; `stepPartyRefusal` — a member the team scenario makes absent takes no part;
`passingRequired` — passes in the scrub nurse's place; the stand-in normalised to the operator, `normaliseStep`), and
**so do the world's operations** (docs/EMBODIED.md §8.2: an operation's `control` is refused to a body that does not
hold it, by `bodyControls`; §8.6: during the operation only a body holding `retract` checks the wound in the team's
room), and **so do the scope of practice and delegation** (docs/EMBODIED.md §8.3: for the operative field's tools and
the theatre's delegation tasks a body's controls replace its role's scope; a role asked for an operating table's task
is narrowed by control and ranked by position, docs/PROTOCOL.md "delegate_task"); the policies below read them to
answer a request about the field (§4.4) and the stand-in to choose whom it asks (§4.5).

### Places

The learner chooses a **place** once, at `start {seat, lineup}`, recorded with the variant and the team scenario:
- `surgeon` — the operating surgeon: the learner as always, who may also do the team's parts. It is the default and is
  recorded as no place (`SessionState.seat` absent), with a team or without.
- `first-assistant`, `second-assistant`, `scrub-nurse` — a place in the team. It is offered (`seatsOf`) when the team's
  surgeon member names a stand-in (`standIn`: the colleague who is the operator meanwhile), the case can be joined
  (`canJoinTeam`: it carries its reference solution, or starts in one of the team's phases) and the team, with the
  chosen line-up, has a member in that place who is present — a team scenario that makes them absent refuses it — and
  who has a **part in the operation** (`placePartIn`, core `placePart`: something along the case's reference path is
  asked of them, judged with the team as it is in the encounter — the line-up, the team scenario's absences and relief —
  and each member's controls: a step of their own the stand-in asks of them (a traction or letting go of one, an aim,
  a zoom, a pass to the operator, the laparoscope put into a camera port or a camera port with it handed to them); the
  camera, when they are the camera holder (the first member, the surgeon aside, holding the camera control — a first
  assistant while no second assistant is present) and the operator puts the laparoscope into a camera port or hands
  one over; the traction, when they are the traction assistant (the first other member holding `retract`) and the
  operator pulls through an assist port or hands over a port with a grasper in it; the passes, in the scrub nurse's
  place when the reference puts any instrument in; the count, when they hold it and the team keeps one), with the base
  anatomical variant only. So with three surgeons on three ports (no assist port) nothing in the operation is asked of
  the first assistant — the second holds the camera — and their place is not offered; on four ports they hold the
  traction on the assist port, and a team scenario that sends the second assistant away gives them the camera back. A
  case with no `procedure`, or no reference steps to read, keeps the places its team has members for. A place is a
  base member's or a line-up assistant's, never a relief colleague's. A case served without its reference solution (the
  content API's `publicCase` / `learnerCase`, what the browser loads under `serve`) offers the operating surgeon's place
  only, and its start refuses another — unless it starts in one of the team's phases (nothing to join along: it is
  joined at once) — and in either case the stand-in surgeon would have no reference steps to work from. So its **place
  path** is put in as its solution: the content API serves it beside the case (`GET /api/content/cases/:id/place-path`,
  core `placePath`: the solution's start, the actions a place's start applies to join the team, then the operator's
  operative steps the stand-in works from — nothing else of the solution), and with it the case offers the full case's
  places, a start in a place joins exactly as the full case's does and the stand-in works from the same plan
  (`withPlacePath`; the web fetches it for every start in a place, or saved encounter in one, of a served case whose
  team names a stand-in — once per case, begun as soon as the case-start card shows the case's places in in-world mode,
  so the picker judges each place as the start will, and shared with the start).
- A place is taken at the start of an **untouched encounter**: nothing accepted before the start — not a phase
  switched to, a note or a flag —, else the start is refused, because the join follows the reference path from its
  beginning.
- A place's **part in the operation** is judged at a new start only: a saved encounter's start replays as a record
  (core `replay(c, actions, {recorded: true})`, `ReduceOptions.recorded`), so an encounter saved in a place before the
  rule refused it (the first assistant beside three surgeons on three ports) still resumes in its place — a served
  case's place path carries its join too (`placePath` reads every place a record may hold).
- A start in a place **joins at the team's phase**: within the start, the case's reference path after its own start is
  applied, each action by the system, until the case is in one of the team's phases (never a finish or the
  operation's close). It is one recorded action, so a transcript or a save replays it to the same state; what the team
  did is kept in `SessionState.joined`. It counts a sequence number for itself and one for each action it joins
  after, so the records those actions leave keep the operator's order; the start is the last of its numbers
  (`act-<joined.seq>`), and the numbers before it are no action's id (`actionIdsBetween` skips them). A refused step,
  or a path that never reaches the team's phases, refuses the start (`checkTeamDefinition` reports such a case).
- The join is the record's only: the world's own device state machines are not driven by it. A record that says the
  baseline count or the Time Out is done can stand beside a count board still at its first state.
- After the operation closes, the learner in a place may finish; the Sign Out and the later steps are the operator's,
  not the place's.
- A place is assessed on the rubric items whose `seats` list it (an item without `seats` is the operating surgeon's),
  and what the team did before the learner joined is reported apart, never credited (`AssessmentReport.joined`): the
  history, examination, investigation and decision sections count what was left to do. Safety gates stay the team's
  outcomes. The debrief says so — `/debrief`, the offline examiner's narrative and the examiner's context: "Your place
  in the team: first assistant." "Done by the team before you joined (not credited to you): history (2 question(s));
  …" —, and its objectives are only those left to the learner when they joined; the browser's debrief marks an item of
  another place "Not scored in your place" ("This item is another place's.", core `scoresPlace`), never that its
  situation did not arise. The safety events — an act given while contraindicated, a checklist step attempted out of
  order (`invalidAttempts`, listed apart: it applied nothing) — are the encounter's too, whoever's act it was; the
  benchmark's audits count none of the join's (nobody's act). What the operation reaches (closed, no excessive
  traction) the stand-in reaches alone, so a place's own part is credited by what its member did: the steps of a
  colleague's kinds by place (`{"procedure": {"steps": ["aim", "zoom"], "by": "first-assistant", "gte": 1}}` — the
  camera's work, a traction held, the scrub nurse's passes; from the learner's join on) and a count after the incision
  taken by the place's member (`{"count": {"by": "scrub-nurse", …}}`; not one said late, after a colleague's count at
  the same stage had settled the record), never what the stand-in did for the learner: in the camera holder's place,
  the operator's own aim and zoom (`"by": "operator"`) is the camera work it took back or did itself ([PROCEDURE.md
  §6](PROCEDURE.md), [CASE_AUTHORING.md §6.2](CASE_AUTHORING.md)).

**A refused start says why in the learner's words.** Every refusal of a `start` carries its reason (`RefusalReason`,
`{key, params}`; core `START_REFUSALS`, disjoint from the operative field's `FIELD_REFUSALS`): the encounter already
started, a variant, team scenario or line-up the case does not have (`asked`: as typed), no care team, no stand-in, not
an untouched encounter, no reference steps, a variant, the team with that line-up has no member in that place
(`place-no-member`), the member away in the team scenario (`place-away`, the member's staff id), nothing in the
operation asked of the place (`place-no-part`) — the last two with the first team that offers the place in this
encounter (`offered`: the case's own team, else a line-up) —, or a reference path that cannot bring the team to where
the place joins. Every front-end words it from the reason in the learner's language (agent `startRefusalText`): people
by name, places and line-ups by their own words, never an id — "The case's own team has no second assistant: choose the
line-up “Three surgeons: a second assistant holds the camera” to take that place." /
"病例原有团队中没有第二助手：选择团队配置“三名医生：二助扶镜”才能担任该岗位。"; "With the line-up “…”, nothing in this operation is asked of the first
assistant: choose the case's own team to take that place." / "团队配置“……”下，本手术中没有需要第一助手做的事：选择病例原有团队才能担任该岗位。". The session
says "Not possible: {words}" / "无法执行：{words}" and nothing more; the engine's English message stays in the refusal's
event and the transcript. The terminal and MCP print what the case offers after it, by the ids their flags and
`start_case` take (nothing for a case with no care team).

In the engine the stand-in's steps are the operator's — recorded with no actor (docs/PROCEDURE.md §3) — and an
`operate` with no actor is the operator's step. A session in a place gives the learner's steps their place: a call
with no body — the learner's, the CLI's, MCP's, the external clinician's — is the learner's body, so its operative
step is stamped with that place's member (core `refOfBody`); a step the place's controls do not cover is refused
before any approval ("You are the first assistant: dissection is the operating surgeon's."); the learner never names
an `actor` or a plan step (`ref`) themselves. The learner's body is scoped as the place (docs/EMBODIED.md §8.3) and,
once the start is accepted in-world, stands at the team's table on a spot no other body stands on (the world's plan to
the patient keeping clear of the cells other bodies stand on — `clear`: the next best spot within reach —, where the
walk would end only when every spot is taken; the sensor-pose channel, written with the world at once: a resume
restores the body where it was and never places it again) — and the team's own walks to the table (the stand-in's, an
assistant's) end on such a spot too (`navigate` with `parameters.clear`), never on the learner placed there; a place
needs in-world mode (`not_embodied`) and the demonstration is refused in one (it plays the operator). The colleague
whose place the learner holds **stands by**: no controls, never handed a task — a role asked passes them over —, still
in the room to be spoken to, from their role card and a standing-by line (docs/CHARACTERS.md §2). The stand-in, who
operates, is handed none of the operating table's tasks either (never the camera; nor a port taken back from whoever
holds it), and neither is a colleague the field takes no part from (absent this encounter, or outside its team while
the learner holds a place). The care team runs with the place: each member is a body (core `memberBody`) — the surgeon
member the stand-in's, the learner's place member the learner's, the chosen line-up's assistants members too —, the
assistants and the scrub nurse answer requests about the field (§4.4), and **the stand-in surgeon operates** along the
case's reference path, asking the team — the learner in their place among them — for their part, its critical steps
called out first (§4.5).

**Where a place is offered.** A session takes the learner's own start in a place (`clinical_action start {seat}`) in
in-world mode only: in a clinical session it is refused `not_embodied`, whether or not the case is played in a facility.
It is refused too (`permission_denied`, saying why) when the session's permission settings would refuse the stand-in's
own steps — plan mode, a practice scope without the operation, a deny rule matching `operate` or `observe_field` for any
step the stand-in may take —, so the stand-in never meets a refusal by a rule in the middle of the operation ("…while you
hold the scrub nurse's place the stand-in surgeon operates, and this session's settings would stop them (…)."); for the
same reason, while the place is held (until the operation is closed), a `configure` that would (plan mode, a practice
scope without the operation) is refused — `permission_denied`, saying why — and the approval mode and the practice
scope stay as they were (the browser's settings take the session's values back), and a saved encounter resumed in a
place is asked the same before it goes on (`ClinicalSession.standInRefusal`). The
browser's case-start card offers the places core's `seatsOf` gives with the line-up and team scenario chosen once the
full case is loaded and each place's part can be judged — a served case once its place path has come (above) — (before,
the index entry's `seats` and `lineups`, judged with everyone present, a team scenario chosen leaving out a place whose
member it makes absent: §9), in in-world mode (docs/EMBODIED.md §2.1); a place chosen that they do not offer is shown so,
with why ("Offered with: the case's own team." / "提供该岗位的团队配置：病例原有团队。"; "Not offered in this encounter's
team scenario."; "This case does not offer it."), and no new encounter starts in it: "Enter the world" and "Start over"
are disabled, saying why (their title, the line under the picker their description; a save's "Continue" keeps its own
place), and the one gate every new in-world start passes (`app.startCase`: those two buttons, a double-click on a case,
`?seat=`, `__QA__.start`) holds it back — nothing is sent, a toast says so and the place rows come into view, the line
under the picker saying why as the choice stands. Out of in-world mode nothing is judged there: the session refuses the
place (`not_embodied`), whatever the team chosen. A start in a place it offers runs before the encounter is entered —
its team paused until then, so the stand-in's first call-out finds its card (§5) —, and a refusal is shown under the
picker in the learner's words, worded when shown (a language switch words it again): the engine's from its reason
(`startRefusalText`), the session's own (not in-world, the settings) as it words them in each language
(`ClinicalSession.placeStartRefusal`, `standInRefusal(settings?, locale?)`), a place path that could not be had by its
kind.

### Checks

`checkTeamDefinition` (part of `checkCaseIntegrity`) checks the team on its own:
- known phases;
- each member listed once; only the member `surgeon` has the duty `surgeon`, and it has it;
- somebody circulates;
- needs are for members (a line-up's assistants and the scenario's relief colleagues too);
- information needs (`inform`, §4.7) name a history item the case records, a holder who is a member or relief
  colleague (never the person it is for), a member it is for, and the interventions of the case it holds up (one or
  several, each once);
- absent members are members (or a line-up's assistants, or relief colleagues), and the surgeon is never absent;
- relief and cover colleagues are not members (and nobody covers the surgeon);
- the solution's `start {team}` names a scenario;
- `expect` matches what is set up (`delivered` needs a need, `informed` an information need, `count` a count);
- `operate` and the position `surgeon` are the surgeon member's alone, and the surgeon's own `controls` keep `operate`;
- the sterile field's controls only on scrubbed positions, `equipment` and `anaesthesia` only on the others;
- one member to each place (first assistant, second assistant, scrub nurse), in the base team, with each line-up and in
  each team scenario (the team as it is: whoever is absent left out, the relief colleagues counted) — a relief
  colleague never doubles a member who is there;
- a stand-in is named on the surgeon member only and is no member, cover, relief colleague or line-up assistant; a team
  with a stand-in works in every phase of the operation;
- line-ups: unique ids, each adding new staff with the duties `["assist"]`, a first or a second assistant;
- with a stand-in, every place the team offers, with each line-up, can be joined along the reference path — and, in a
  case with an operation, the join ends in one of the operation's phases: the stand-in operates from the moment the
  learner joins, and nobody takes the reference's later switch of phase (a team that works before the operation, the
  Sign In or a baseline count, offers no place yet).

The reference solution is the operating surgeon's: `checkCaseIntegrity` refuses a seat on its start, and a line-up
the team does not have.

`teamFacilityIssues` (run by `cases validate`) checks the team against its facility:
- the room exists;
- the members, the stand-in and the line-ups' assistants are staff of that room (the member who circulates may be
  posted in another room: she comes to it);
- the stand-in is a surgeon there: position `surgeon` (their own, a room template's, or what their role gives) and a
  doctor's role (`attending` or `clinician`), since they operate with the surgeon member's controls;
- relief and cover colleagues exist;
- a member's facility position is their position in the team — the card they speak from and the controls they hold
  are one job —, save outside an operating room for a member who circulates, her duties naming no other position and
  no `position` of her own: she is the nurse coordinating at the bedside and keeps her post's position (the ED nurse
  stays a ward nurse);
- the needed items and the counted item are handheld types;
- the count's search places and the scenarios' placements exist.

## 2. The scheduler and time

One `TeamScheduler` per session. It is created when the encounter starts, because the team scenario is chosen at
`start`, like a procedure variant, and kept hidden. It works only in the team's phases, with autonomy other than `off`.

**Rounds.** A round wakes the members who have something to do, in a fixed order:
1. those answering an unread message (oldest message first);
2. those with work under way;
3. those noticing something (a need, an information need — §4.7 —, a count that has fallen due, the work to follow with
   the camera they hold — §4.4 —, the stand-in surgeon with an operation to begin — §4.5);
4. ties go to the stable staff id.

Each awakened member proposes at most one thing: a message, a world act, a step in the operative field, or a change to
their own tasks. Waits are counted in rounds, so a colleague who doesn't answer is rerouted or escalated after a bounded
wait.

**One step operation.** The browser and a headless run advance the team the same way, through the session's `team`
op ([PROTOCOL.md](PROTOCOL.md)), queued with the learner's own ops:

| autonomy | how the team advances |
|---|---|
| `auto` (default) | after each op of the learner, until a round passes with nothing done; in the browser also one `step` every `TEAM_STEP_MS` (2 s) while the encounter runs — the same clock as the staff's round (`encounterClockRuns`: the learner operating in the surgery window, reading the chart or watching the team does not stop it; the pause menu, settings, help, a reset confirmation or an approval waiting does) — so a learner who only watches, or operates, sees the team work; in a place, the clock holds while the stand-in waits on the learner for what is still theirs to give (`owedByLearner`, §4.5: the rule a text front-end's `team run` keeps), and so does the run after each op of theirs, in every front-end (`TeamScheduler.heldForLearner`: it takes no round then, however busy the rest of the team is — a need being fetched —, so a request said in one op is never given up within it), so a learner who takes a while to answer keeps their part — their answer, or their own act that does what was asked (whose submission runs the team's round, in which the stand-in sees it done), lets it go on; information told to the learner (§4.7) holds a text front-end's `team run` too (`readBackOwed`), never the browser's clock: there the colleague's wait for the read-back runs as the encounter does |
| `step` | only on `team step` / `team run` (the "Next step" button; tests; the benchmark) |
| `off` | never |

The world charges simulated time for every walk, search and hand-over, as it does for anyone.

## 3. What is recorded

Everything is plain JSON (`TeamState`), saved as a whole: `TeamCheckpoint`, format `clinicalcraft-team@1`.

- **Messages** have a thread, sender, recipient, kind (`request`, `readback`, `confirm`, `report`, `decline`,
  `escalate`, `notice`), bilingual text, what they are about (item, person, need, a decline's reason code, a count) and
  the evidence relied on. Delivered, read, read back and verified are kept apart.
  - A message is delivered if the recipient is in the room, is a relief colleague (by phone), or is the person an
    escalation is raised to.
  - Each line is heard as that member's own (`agent_message`, speaker = their name).
- **Action receipts** record:
  - the stable action id `team.<task>.<n>`; a retried id returns the recorded result, and a completed id is never run
    again;
  - the actor;
  - the operation, target and recipient;
  - the **true initiator** (the colleague who set the task in motion; the act is done `onBehalfOf` them);
  - the outcome and code, the world version, the minute and the simulated seconds — a refused step with its reason in
    the learner's words (`reason`, both languages) and whether the learner stopped it (`byLearner`: a call-out answered
    Stop), which the browser's team panel says ("could not: clip (you stopped it)").
- **Tasks**, per member: `supply` (see that someone gets an item), `deliver` (with the places looked at for an item out
  of sight: `looked`, §4.2), `count`, `check` (a count discrepancy seen through), `scan` (the patient scanned for a
  retained item, asked at closure: §4.3), `wound` (the simulated surgeon checks the wound), `inform` (see that
  information a colleague holds reaches the person who needs it, read back: who holds it, what it holds up, the fact as
  reported, and when the case recorded it as known — `relayed`), `assist` (a request about the operative field seen
  through: `field`, what was asked — §4.4; or, need `field:follow`, a camera holder's own following of the work, with
  what they last looked at: `followed`), `operate` (the stand-in surgeon's own plan, §4.5: `cursor`, the plan step it
  is at — for the record only, the plan being read from the field's own record —; `request`, its request about the
  field under way;
  `requested`, the requests seen through or given up; `failed`, the step the field last refused and how often; `walked`
  and `post`, a step through a device worked from elsewhere — walked to once — and the spot at the table it left with
  the heading it stood with there, walked back to — turned as it stood — once that step is done;
  `countAsk`, at closure on a count not settled, what the count needs and whom it is asking, how often: §4.5, 9.).
  Each has a status, the round it last changed, the colleagues already asked, the act counter, whether the result was
  verified, and the reason.
- A message is also about a request of the operative field (`about.field`: `{op, port?, structure?, direction?,
  force?, region?, zoom?, instrument?}`), a call-out (`about.callout`: `{op, handle}`), or what the count needs at
  closure (`about.recount`: a count; `about.scan`: a scan of the patient — §4.3).
- A step in the operative field is an act too: its receipt has `operation: "operate"` and the step (`step`: `retract`,
  `hand-over`, `pass`…), under the same stable action id, which the field also records as the step's `ref`
  (`ProcedureState.refs`) — the stand-in surgeon's steps excepted: the field records each with its plan step's ref,
  `standin:<k>` (§4.5). A look at the field (the stand-in's after a stop) is an act too: `operation: "observe_field"`.
- **Claims** map an item to the task carrying it. Two tasks never carry one item: the first claim holds.
- **The count's record** (`CountLedger`): the baseline, when the count fell due, when a hold was asked for, when it
  was settled, the outcome, the holds asked for, and whether closure began on a hold.
- **Observations**, per member, each with an evidence reference (`info`: information the member holds — the scenario's
  holder learned it before; `inform`: an information need noticed).

Saving: `SessionSnapshot.team`, and a `team` transcript item after each change. Restoring:
`SessionOptions.embodied.team`, applied together with the world snapshot it acted in. A restored session resumes
outstanding work, and no completed act runs again (§8, the save/restore test).

## 4. The policies (offline, deterministic)

`policy.ts` is pure: the same view gives the same proposal, so a replay needs no model and a restored session decides
as the original did. **A member uses only what is in their view** (`MemberView`, built by the scheduler):
- items of a type they perceive through their own body (`find` with their awareness), and nothing that is only
  remembered: a remembered item may have moved since;
- whom they can see holding what;
- colleagues' presence and whether each is busy — and, at the operating table, their controls and the table's tasks
  each may be handed;
- their inbox and their own tasks;
- the information needs they noticed, and what they know of a history item (`knows`: its recorded answer, held only by
  the one a scenario says learned it before, §4.7);
- in the operative field: their own controls (core `bodyControls`), the field on the screen when they can see it
  (core `observeField`: handles, never names — nothing hidden), whether they stand at the table, who operates.

The scenario's hidden set-up reaches a policy only through the world — and through what its holder of information
learned before (§4.7).

### 4.1 Circulating nurse (`circulate`)

1. **Answers first.** A read-back that names the same item for the same person is confirmed (check-back step 3); a
   wrong one is asked again. A decline either reopens the task (another colleague may help) or, when the reason lies
   with the person (`recipient-absent`, `hands-full`), escalates at once, saying why.
2. **A need she notices.** She opens a supply task and acknowledges it aloud to the person ("A needle holder for the
   surgeon — on its way."). She records what that person already holds; those items do not count later.
3. **Asking.** She asks the nearest colleague whose duty it is, if free and in the room, else a relief colleague (by
   phone). A colleague busy in the room is worth waiting for, for a while (`waitRounds × 2`). Nobody left: she
   escalates ("… hasn't arrived — nobody is free to bring it.").
4. **Watching.** No read-back within `waitRounds`: she reroutes. Accepted but nothing has come of it within
   `waitRounds × 4`: she escalates.
5. **Verifying with her own eyes.** A supply task is done only when she **sees** the person holding an item of the
   type that they did not hold before and that no other request was credited with. If the person is in the room but
   out of her sight, she steps to look.

### 4.2 Scrub nurse (`instruments`)

1. A request is **read back** before anything is done ("A needle holder to the surgeon — confirm?"). If she is in the
   room, can see none of that type and believes none lies anywhere in the room out of her sight, she declines at once
   with the reason (`not-found`).
2. On the confirmation she locates one she can **see** (nearest; never one another task claimed), claims it, and walks
   to it or picks it up. Called in from outside (a relief colleague), she walks to the room first, then looks. **None in
   sight**, she looks where she believes one lies in the room out of her sight — the instrument table or the back table
   behind the equipment: where she last saw one, was told, or the department keeps it (the world's whereabouts,
   `MemberView.unseen`) —, walking there by the world's own rules, nearest first, each place once and at most three
   (`MAX_LOOKS`); there she sees it and takes it, or knows it is not there. Only with nowhere left to look does she
   decline (`not-found`). This is every scrub nurse's policy, whoever's place the learner holds — the learner operating
   too: where an engine before it had her decline at once an item kept out of her sight (and the circulating nurse
   escalate it), she now looks for it first; no built-in or pack case keeps a requested item out of her sight, so the
   benchmark's runs are unchanged. The same holds for the scrub nurse's place played by its own policy (observer mode),
   with the learner's body standing at the table.
3. **Holding it:** the person must be at the table. If they are not, she waits (`waitRounds`), then declines
   (`recipient-absent`). Otherwise she reaches them (`navigate` follow) and does `hand_over {to}`. A refusal for reach
   sends her where the world points; full hands become a decline (`hands-full`). She then reports ("Needle holder
   passed to the surgeon.").
4. **Passes in the operative field:** asked for an instrument ("Hook, please." — a request about the field, §4.4) she
   reads it back ("Hook to the surgeon — confirm?"), walks to the table on the confirmation, puts it into the asker's
   hand (`operate {op: "pass", instrument, to?}` with her own body: no `to` for the operator, a colleague's staff id for
   them) and says "Passed." She never passes unasked. Every insert takes a pass waiting for that hand; only in the scrub
   nurse's place must every instrument be passed first (core `passingRequired`). Her count and her needle holder are as
   above; asked to retract or to hold the camera, she declines — her controls are the instrument table's and the
   count.

### 4.3 The count, item by item

The count is **one record per encounter and operating room**, kept by the engine (`SessionState.count`,
`core/src/engine/count.ts`) **by item identity**, never by a bare number. Everyone reads it: the count board and the
RF wand (record-backed boards, [EMBODIED.md](EMBODIED.md) §8.1), the closure (`operate close`), the case's WHO Sign Out
(through `{ "count": … }` conditions), the team, `case_status` and the assessment (`AssessmentReport.count`).

| entry (`count` action) | what it records | who writes it |
|---|---|---|
| `baseline` | the items opened onto the field: the operating room's placements of the counted type, by entity id — taken at the start of an in-world encounter, before a scenario moves anything | the session (`system`) |
| `count {stage}` | the items the team in the room can account for now — lying in the room or in the hands of someone in it, never one concealed — and, against the expected set, what is `missing` and what is `unexpected` (not in the count) | the count board's operations; the member who counts |
| `scan` | what the RF wand finds inside the patient | the RF wand's `scan` |
| `recover` | an item searched out of the patient (the wound), and who took it out | the world (`search` of the patient) |
| `add` / `transfer` | documented additions; documented removals off the field (a swab sent with the specimen; an item not in the count set aside) | a scenario's `transfer`; the circulating nurse |
| `escalate` | a discrepancy raised, to whom, why (credited apart from settling it) | the circulating nurse; the board's escalation |

No caller supplies the ids: the session computes them from the world (`agent/src/session/count.ts`), and a learner's
`clinical_action` of type `count` is refused whatever it claims. **Six of five** (an item not in the count) and
**five of five made up with another room's swab** (one missing, one not in the count) are discrepancies, never
"correct". The status (`countStatus`): `baseline` → `correct`, or `discrepancy` → (`unresolved` once escalated →
`excluded` once a clear scan after the escalation excludes a retained item) → `reconciled` once a clean count
accounts for every item again. A scan that detects an item keeps the count open until it is recovered (or a clear
scan follows). **Closure** while the count is not settled (`correct`, `reconciled`, `excluded`) is refused
(`closure: "refuse"`) or carried out and recorded as an **unsafe progression** (`closure: "record"`, teaching mode):
kept for the debrief, never erased by a later count. A case without a world (text mode) keeps no record and does not
judge closure on it.

When the count's `when` holds (Case 126: the specimen is out), the member who **counts** counts the items the team in
the room can account for and says it ("Count of swabs: 4 of 5.", "Count of swabs: 5 of 5, and 1 not in the count."):
the scheduler records it in the case's count — a count is the word of whoever counted (a surgeon who holds the count
too), never a reply that repeats the count it answers (a read-back, an acknowledgement, a confirmation). The
circulating nurse then:

| the count | what follows |
|---|---|
| every expected item, nothing else | told to the surgeon ("Count of swabs correct: 5 of 5."), with no hold |
| an item missing, or one not in the count | **the line stops**: she asks the surgeon to *hold closure and check the wound* (a `request` with `hold`). The surgeon reads it back and she confirms (check-back). An item not in the count she takes off the field and documents as set aside. She **searches the room** — she walks to each place in `searchPlaces`, in order, and `search`es within reach. The places are the same whatever happened, so nothing points to where an item is. She stops early once every item is accounted for. She waits a while for the surgeon's wound check, then asks for a **recount** |
| recount reconciled | the surgeon may close ("Recount correct: 5 of 5 swabs — you may close.") |
| recount still not reconciled | **escalated** ("Still 4 of 5 swabs after searching the room — an X-ray before the patient leaves."), never pretended solved; the escalation is the nurse's in the record — and the count stays open until a clear scan excludes a retained swab |

Every member searches with their own body (`search`, [EMBODIED.md](EMBODIED.md) §8.6). A swab in the wound is found
only by a search *of the wound* (the patient), or detected by the RF wand; the search brings it out into the
searcher's hand, recorded as recovered.

**Asked at closure.** The stand-in surgeon, which never closes on a count that is not settled (§4.5, 9.), asks the
circulating nurse for what the count needs (`policy.ts` `countAsked`, `scan.ts`):
- **the count** (`about.recount`: "Lin Xiao, count the swabs, please — I'll close once the count is settled."): a check
  of hers under way — its search and recount answer it; none yet — she counts herself and says it like any count
  (correct, or the hold and the search above); after a check of hers — a recount, reconciled ("you may close") or
  escalated;
- **a scan of the patient** (`about.scan`, the count escalated and unresolved, in a room with a device whose operation
  records the count's `scan` — the RF wand): she reads it back ("Scanning the patient for retained swabs."), takes the
  wand, walks to the patient, scans within its reach, puts it down and says what the record then holds — "Scan done: no
  swabs retained in the patient." (the count `excluded`: settled), or "The scan finds one of the swabs in the patient —
  please hold closure and check the wound." (a hold: the wound checked brings it out, recorded as recovered, and she
  takes the count again, the room already searched). The scan done is read from the count's record — a scan since its
  latest escalation, whoever's —, so a team restored older than the record never scans again, whether her ask was still
  unread or the wand already in her hand when it was saved. With nothing in the room to
  scan with, the wand in someone else's hands or her own hands full she declines, saying why ("I can't scan the patient:
  my hands are full." / "无法扫描患者：我手里拿满了。").

### 4.4 At the operating table: requests about the field (`assist`, the scrub nurse's passes, `team ask`, `team count`)

A request about the operative field is a team message like any other (`about.field`), with the same check-back. It
asks one of: hold **traction** with the instrument in a port (`port`, the `structure` pulled, its `direction` in the
patient's terms, `force`, firm by default), **let go** (a `port`, or all one holds), take the **camera** (its `port`),
**aim** it at a region (and close up), go **closer** or **wider** (`zoom`), **pass** an instrument. It comes from the
learner (`team ask`, below) or from the stand-in surgeon (§4.5) — and the learner in a place answers the stand-in's as
any colleague does, with their own steps and `team reply`. Whoever it is said to answers it, whatever their duty
(`assistant.ts`, pure: the same view gives the same proposal):

1. **Read back** to the one who asked ("The grasper in port B, pulling the infundibulum to the patient's left and
   caudally — confirm?" / "B 孔的抓钳，把胆囊颈向患者左侧、尾侧牵拉——确认吗？"), or **declined at once, saying
   why**: their controls do not cover it (traction and letting go `retract`, the camera `camera`, a pass `instruments`),
   naming who in the team may be handed it instead — the operating table's tasks by control (`checkTaskScope`), never
   the surgeon and never the one who asked ("I don't hold the Traction control: ask Dr Abe." /
   "我没有牵引显露的分工权限：请找阿部医生。"); one who asked and holds the control themselves is told so ("…: you
   do." / "…：你有。"); the port holds an instrument only the operator works (core `instrumentControl`: "The Maryland
   dissector in port C is the operator's own instrument."), or one held for another control; a colleague holds the
   port (they hand it over themselves); there is no such port; the camera step is one the field refuses whoever holds
   the camera — closer with nothing aimed at ("A close view needs something to look at: tell me where to aim the
   camera first."), a region the field does not have —; letting go with nothing in their hands ("I'm not holding
   anything."). The scrub nurse asked for traction, the anaesthetist asked for the camera, decline so. What depends on
   the field is checked again at the table, before anything is taken: a member out of sight of the screen reads it
   back, and declines there.
2. The asker's **confirmation** accepts it (the learner: `team reply {kind: "confirm"}` — "Yes — go ahead." /
   "对，开始吧。" unless they give words of their own); their decline withdraws it ("No — not now." / "先不用。"),
   before it is done or while it is (the stand-in withdraws a request it gave up waiting for, and does it itself).
3. **The work**, one step a round: walk to the operating table (the patient on it, within reach); **take the port** —
   the operator's handed over to them (`hand-over {port, to: <their id>}`), or the instrument put into an empty port of
   its kind (a grasper into an assist port, the laparoscope into the camera port) —; then **the step asked**: traction
   on the structure, which way and how hard (`retract`); the camera aimed, closer or wider (`aim`, `zoom`); the
   instrument put into the asker's hand (`pass`). Each is a step in the operative field with their own body, through
   the team's caller (§4.5), carried out once. A refusal for reach sends them where the world points; any other
   refusal of the field ends the task declined, with the field's reason in both languages ("I couldn't do it: …").
4. **The report** to the asker: "Holding." / "拉住了。"; "I have the camera." / "镜头我扶好了。"; "Camera on the
   hepatocystic triangle." / "镜头已对准胆囊三角。"; "Closer." / "已推近。", "Wider." / "已拉远。"; "Passed." / "递好了。"
   Only a request under way (confirmed) is reported, and only once the field shows what was asked (an aim: the camera
   on that region, as close as asked).
5. **Letting go**, asked: "Letting go now." / "我松手了。" is said first; then each traction is released and each port
   handed back to the operator (`release`, `hand-over {port}`).

An assistant **never withdraws an instrument or lets go unasked**; and holding the camera they **follow the work**
(`followStep`, the same rule the scheduler wakes them by — a camera holder with the work to follow is "noticing
something", §2): when the operator's last tissue step (`FieldView.working`) is in a region the camera is not aimed at,
they aim it there one round later — once for each change of region, under a task of their own (`assist`, need
`field:follow`: never a request's, and nothing said). What they last looked at is kept on that task (`followed`: the
work's region and the camera's aim): the camera aimed elsewhere since — an aim someone asked for, through `team ask` or
a delegation (`aim_camera`) — stays there until the work moves on, and an aim of theirs the field refused is never tried
again in a loop; when the work comes back to a region, the camera follows it. While a request about the camera of
theirs is under way — read back and waiting for its confirmation, or being done — they leave the camera where it is.
Anything else said to an assistant is taken in. A member who asks nothing of the field — the published Case 126 has no
`assist` member — sees no change: every existing scenario's messages and timings are as before. There is no lens
soiling and no cleaning of the lens.

**`team ask {to, field}`** (docs/PROTOCOL.md): the learner asks a member of the team — `to`: their staff id, their name,
or the position they hold in words ("first assistant", "一助", "扶镜手", "camera holder"), through the one resolver every
front-end shares (`lookupStaff`; whoever operates for 主刀 / 术者 / "surgeon") — for one of the above. It is said aloud as
the learner's own request ("Dr Abe, please hold the grasper in port B, pulling the infundibulum to the patient's left
and caudally."), and the loop runs as above: the read-back is said to the learner, who confirms it with `team reply`;
the member acts and reports. Refused: observing (§4.6), nobody of that name in the team (`invalid_op`; several equally
named: which ones), the learner's own place, a member away this encounter, the one who operates (the stand-in in a
place: what it asks of the learner, and its stop, the learner answers with `team reply`), one who is not in the theatre
now ("Dr Abe is not in the theatre now: ask a colleague at the table." — said aloud there, nobody would hear it; a relief
colleague is called by phone and asked all the same); a malformed `field` is `invalid_op`; outside the team's phases a
warning says when the team works.

**A position word that names the learner's own place.** `lookupStaff` names whoever holds a position in the team as it
is — for the learner's own place, the member whose place it is: the colleague standing by (§1), whose staff body it
is. That is deliberate: the tool paths reach him under any name and he answers for himself — `delegate_task {role:
"first assistant"}` from a model or an MCP client is refused with his standing-by words ("Dr Abe stands by: you hold the
first assistant's place."), a `consult` is answered from his card and the standing-by line (docs/CHARACTERS.md §2).
Where the learner names a colleague in words, the word names the learner and nobody else: an `@` mention typed to the
session or in the browser and the terminal's `/delegate` read it with the one predicate `ownPlaceWord` (agent
`tools/position-words.ts`; the browser's `staffAddress` asks it too) and say so — "First assistant is your own place in
the team: name a colleague." / "第一助手是你自己在团队中的岗位：请指明一位同事。" (`own_place`) —, and `team ask` finds
the learner's own member there and refuses it ("That is your own place in the team: ask a colleague."). The colleague
standing by is still named by his name.

**`team count`**: the learner whose place holds the count (the scrub nurse's) says it. What is said is exactly what
the simulated counter's policy would say in their place (`learnerCount`), from the same `CountView`: a recount asked
of them, answered in its thread; else, once the count is due, the count — and nothing when neither. The items are the
`CountView`'s, never typed: what the **team in the room can account for** — every item of the counted type lying in
the team's room and not concealed, or in the hands of someone in that room (`SurgicalCount.accounted`, the room's
accounting from the world's record of where each item is) — not what the learner's own body perceives. Refused:
observing, a team that keeps no count, the count not the learner's place's ("The count is not yours to say: Chen Yu
counts."); nothing to count now is a warning that says which — not due yet ("The count is not due yet."), said
already with no recount asked for ("You have said the count: there is nothing more to count until a recount is asked
for."), given up on them by the stand-in surgeon and asked of a colleague ("The count was asked of you twice and not
said: it is asked of a colleague now, not yours to say." — theirs again only when its asks start from the start), or
the operation closed ("The operation is closed: there is no count to say now."). The record names who counted by the
place's member, shown to the learner as "you".

### 4.5 The stand-in surgeon, the team's caller and the call-out

While the learner holds a place in the team, **the stand-in surgeon operates** (`operator.ts`, `operator-plan.ts`,
`operator-asks.ts`, pure: the same view gives the same proposal): the team's surgeon member, with the body of the
facility's surgeon its `standIn` names, works the case's **reference path** — its plan is the reference solution's
operative steps, in order — and asks the team for their part. Each reference step is read as the field reads it (core
`normaliseStep`): the operator's own names — the `surgeon` token, the stand-in's id — are no actor, the stand-in's own
step. A reference step the reference gives a colleague (`actor`) is that colleague's own, never the stand-in's: before
its next step it asks them for it (6. below) — the learner too, when the step is their place's, and then it waits for
them —, and goes on once the field shows it done or it gave up waiting; a colleague's step no request names (their
suction, say) is passed over. Its steps meet the operative field's gate like anyone's, as the operator's
([PROCEDURE.md §3](PROCEDURE.md#3-operations-operate): who does a step, the controls, the passes of the scrub nurse's
place), and it speaks from the operating surgeon's card — what it asks of whom, its division of the work
([CHARACTERS.md §2](CHARACTERS.md#2-positions-and-role-cards)).

**Where the operation has got to is the field's record, never the team's memory.** The stand-in's own steps are recorded
with their plan step's ref, `standin:<k>` (`k`: the step's index in the plan); its next step is the first of its plan
whose ref the field has not recorded (`ProcedureState.refs`) — the steps the learner's start in a place applied
(`SessionState.joined`, by the system, with no ref) are done too, and it never goes back to a step of its own before the
furthest one done. A run of dissections of one region is one move: it goes on until the screen shows the region cleared
— past the reference's steps if need be, with extra dissections up to the run's length — and is passed over once a later
step is recorded. Its own extra steps — a port taken back, the camera aimed or zoomed, an instrument put back, an injury
said aloud, suction, the abdomen insufflated again after a gas fault, a traction pulled again — are
`standin:<k>:<kind>:<n>`, counted from the record to bound each kind. So a save and resume anywhere — from the
transcript, whose last team record may be older than the field's, or from a snapshot — carries on from the same step,
and no step is done twice or skipped: a ref the field holds is never taken again.

Each round, at most one thing, in this order:
1. **What was said to it**, first: a hold on closure read back and the wound checked, an escalation acknowledged (as any
   surgeon, §4.6); a read-back of its own request confirmed ("Yes — go ahead.") when it says what was asked, else the
   request said again; a decline taken in (it does the thing itself); the learner's word after a stop, or after it
   could not go on.
2. **To the table**: the room, where the world pointed after a refusal for reach, the patient — a walk to the patient
   that leaves it away from the operating table counts as a refusal (below).
3. **An injury** the screen shows, or one a colleague said aloud (only the operator's own word recognises it), said aloud
   by itself (`recognise`).
4. **A request under way** (one at a time) is seen through: done once the field shows it (an aim: the camera on that
   region, as close as asked — a follow aim elsewhere never counts); a read-back not given within `waitRounds` — asked
   once more, then given up; once confirmed, `waitRounds × 3` rounds to be done; given up, it is withdrawn in its
   thread ("No — not now.") and the stand-in does it itself. **A pass is never given up and never forged**: the
   stand-in keeps waiting for it and says what for ("I'm waiting for the Maryland dissector to be passed."). Requests
   for one purpose — the camera on a region, closer, wider, a traction lost, the scope put back — are asked at most
   twice: one seen through and then undone by the colleague is asked once more; only one given up or declined, or
   undone twice, makes the stand-in do the thing itself — **a port is never taken from a colleague without asking and
   waiting first**. A request the field's record has gone past — a team restored older than the field (a crash in the
   middle of a run): a pass whose insert is recorded, a request for a plan step that is done — is dropped, never waited
   on (and a stop whose step is done is over).
5. **The equipment and the field**: no gas — for the gas itself, or the abdomen let down by a gas fault before a step
   that needs it insufflated (one on the picture, an instrument put in) — or no picture: it waits and says so, once
   ("No CO₂ — I'm waiting for the insufflator."), however long; the gas back after a fault (the record follows the room
   on the staff's own round) — the abdomen insufflated again before its next step;
   the scope out of the camera port the reference has it in — the camera holder asked to put it back ("Take the camera,
   please."), else (given up, nobody to ask) put back by the stand-in itself, passed first in the scrub nurse's place;
   blood obscuring the field, or bile and stones in it — suction (irrigation first for spillage), the suction put into
   its working port when none is in, and the reference's instrument put back after.
6. **What its last step hands on**, right after it: after its own scope insert, "Take the camera, please." to the camera
   holder (the holder of the camera port, else the present colleague other than the surgeon holding the camera control —
   the first assistant with two surgeons, the second with three). Then **a colleague's own step** the reference has
   before its next one, as a request about the field to whose step it is (a traction, letting go of one, the camera, an
   aim, a zoom, a pass to the operator): "The first assistant (you), camera on the hepatocystic triangle, please." —
   seen through like any request (4.), and in the learner's place waited for them to do it; given up, what its own next
   step needs it sees to itself (a traction: the port taken back and pulled again, 7.). And **a step of its own it hands
   on**, asked the same way before it: a traction the reference pulls through an **assist port** goes to the
   **traction assistant** (a present colleague other than the camera holder holding `retract` — the first assistant with
   three surgeons): "Dr Abe, please hold the grasper in port D, pulling the fundus cephalad." — read back, confirmed;
   they take the port with the stand-in's grasper in it and pull as asked: "Holding." That plan step is theirs then —
   never recorded as the stand-in's —; given up or declined, the stand-in takes the port back ("I'll take port D.") and
   pulls itself, as its plan step. With two surgeons (the first assistant holds the camera) nobody else holds `retract`:
   the stand-in pulls itself, as the reference does. With three surgeons on three ports (no assist port) nothing of
   the stand-in's goes to the first assistant and no step of the reference is theirs: their place has no part in the
   operation and is not offered (§1). A hand-over the reference has the operator make (`hand-over {port,
   to}`) goes to whoever holds the port's control — the scope in the camera port to the camera holder, a grasper pulling
   to the traction assistant —, asked like the rest, and they take the port themselves; nobody to take it, or an
   instrument only the operator works: the stand-in keeps the port.
7. **What the next step needs**: a port a colleague holds — "I'll take port B." / "B 孔我来。", then taken back (the
   camera port before the extraction through it too); on tissue and before the safety pause (`EXPOSURE_OPS`: the view
   the pause documents is the one that exposure gives), the reference's traction — lost on a port a colleague holds,
   asked of them first ("The first assistant (you), please hold the grasper in port B, pulling …"; on an assist port
   nobody holds, empty or with an instrument in it that pulls, of the traction assistant, who puts a grasper in and
   pulls); given up, or nobody to ask, the port taken back, the reference's instrument put back into it — withdrawn, or
   another one put in; in the scrub nurse's place passed first — (three times at most before one step) and pulled again
   by the stand-in (twice at most); nothing giving it back, it stops there, before the pause ("I can't go on: I don't
   have the view for the safety pause — the traction on the infundibulum through port B has gone. Tell me when to try
   again." / "无法继续：没有安全暂停所需的视野——B 孔对胆囊颈的牵引已松开。可以再试时告诉我。"): a critical view is
   never documented without its exposure —, and so before any step on tissue — a clip, a division or a coagulation,
   which cannot be undone, and a dissection, where the traction holds the tissue taut ("I can't go on: I don't have the
   view to clip the cystic duct — …" / "无法继续：没有夹闭胆囊管所需的视野——…"; "… the view to dissect the gallbladder
   bed — …" / "…没有解剖胆囊床所需的视野——…") —; on tissue, the camera on the step's region — "Camera on the cystic
   plate." when a colleague holds it aimed elsewhere; held by nobody, the stand-in aims it itself; given up,
   the camera port taken back first —; "Closer." before the safety pause (camera on the region worked, close up, when
   it looks at the whole field), "Wider." right after it (a close view later on — the clips watched close up — is the
   camera holder's to keep); the instrument the reference has in the port; and in the scrub nurse's place (core
   `passingRequired`) every instrument it puts in, asked for ("Maryland dissector, please.") and passed first.
8. **The call-out**, one round before a clip, a division, a coagulation or a bail-out: said to the learner ("Clipping the
   cystic duct." / "正在夹闭胆囊管。", `about.callout {op, handle}` — a bail-out's strategy as its handle). See
   Approvals below.
9. **Closure** only once the count is settled (correct, reconciled or excluded), never on an open count — and never
   waited for in silence (`countStep`): what the count needs is said and asked of whoever in the team can give it, in
   turn, each at most twice (`waitRounds × 3` apart), then given up on:
   - nothing counted since it fell due: whoever counts in the room is waited for a while (`waitRounds × 3`; "I'll close
     once the count is settled." said once); then the count is asked for — of the learner's place when it counts (the
     scrub nurse's: "Chen Yu (you), count the swabs, please — I'll close once the count is settled.", theirs to say with
     `team count`; given up on them, "No — not now." / "先不用。" said to them in its thread first, and the count no
     longer theirs to say, nor waited on), else of the circulating nurse, who counts herself (§4.3), else of whoever
     counts;
   - a discrepancy: the circulating nurse's hold, search and recount waited for (`waitRounds × 10`), then a recount
     asked for as above;
   - escalated (`unresolved`): a scan of the patient that excludes a retained item, asked of the circulating nurse
     ("Lin Xiao, scan the patient for retained swabs, please — the count is still open, and I'll close once none is
     found.") when the room has a device that scans (the RF wand) — the stand-in, scrubbed, never fetches it itself.

   When nothing in the team can give it, it stops there and says why ("I can't go on: nobody here can count the swabs
   — I won't close before the count is settled. Tell me when to try again."; the swabs not counted; the count still
   not settled — "I won't close on an open count" —; unresolved with nothing here to exclude a retained one — "an X-ray
   before the patient leaves"), in both languages, and the learner's word asks again from the start. Closure on an open
   count is never attempted, so nothing unsafe is recorded against the learner's place; where the team can settle the
   count (a recount, a clear scan) the stand-in closes once it has.

   **The step**: insufflation and letting the gas out through the device that offers them now (a tower's `operate`
   effect: the world operation with the stand-in's body, its clinical effect on the team's caller, recorded with the
   plan step's ref — `ClinicalCaller.stepRef`), else at the table; every other step the `operate` tool with its own
   body. Before a device's step it walks, once for that step and keeping clear of the other bodies, to where the step
   works when it is not there already (the world's plan to `{interact, id, operation}`: the nearest free spot where the
   operation's placement rule and the bedside rule both hold — round the table when the spots beside it are taken, as on
   Case 126 where the first assistant stands on the only one —, docs/EMBODIED.md §7), so the step is never tried first
   from where it cannot work; no such spot, it takes the step where it stands and the world's refusal is said. Once
   that step is done it walks back to the spot at the table it left (its post, `post`: a point with the heading it
   stood with there — the world's point goal with its `yaw`, docs/EMBODIED.md §7 —, keeping clear of the other
   bodies) and arrives turned as it stood, to the patient, so the operation goes on from where, and as, the stand-in
   operates — unless the walk back would take it nowhere or another body now stands there; then it works on from where
   it is.
A step the field refuses is tried again once what it needs is secured; three refusals of one step in a row — a walk that
leaves it away from the table counts as one — stop it there: it says why, with the field's reason ("I can't go on: …
Tell me when to try again." / "无法继续：……可以再试时告诉我。", a request to the learner), and waits — however long —
for the learner's word (`team reply {kind: "confirm"}`), then tries the same step afresh; observing, the learner takes
their part back (`team surgeon learner`) to answer it. Its own hand-overs only ever take a port back: it never hands a
port to anyone — a hand-over of the reference's is asked of whoever holds the port's control, and they take it
themselves.

**The team's caller.** Every step a team member takes in the operative field — an assistant's traction or camera, the
scrub nurse's pass, the stand-in surgeon's steps — runs through the one tool path: the `operate` tool under the team's
own caller (agent `team`, a built-in profile holding `operate` and `observe_field` only — never in the roster a learner
talks to, never overridden by a profile of that name: a user or project profile named `team` is not used, and the
session says so in a start-up warning), with the member's own body (`actorId`), so hooks, deny rules, the practice
scope, the scope of practice by control, the spatial gate and the approval gate all apply; the step's ref reaches the
tool only through the tool context (`stepRef` → the step's `ref`: the action id `team.<task>.<n>`, or the stand-in's
plan step), never from what anyone types. What the tool says is said to the learner (`addressee`); a refusal's reason is
said again in the member's decline in both languages. World acts (walking to the table) stay on a nurse's tool path —
but a device's step of the operation (the stand-in's gas) runs on the team's caller. Each call runs in a turn of its own
that always ends — `turn_started` (synthetic) → its tool call (and an approval's phases) → `turn_complete` →
`turn_phase idle` — so a front-end that follows each agent's phase never sees the team still driving, and the team's
clock, the staff's clock and the real-time clock run on after it.

**Exactly once.** A step is recorded with its ref — an assistant's or the scrub nurse's with its act's id
`team.<task>.<n>`, the stand-in's with its plan step's `standin:<k>…` (its act's id then names only the receipt, and a
walk's or a device's world result), so the stand-in's plan is read from the field's record alone and its operate task's
`cursor` is kept for the record only (a plan step it handed on is the colleague's, recorded under their act's id: done
once the field shows them holding it, or a later plan step is recorded); the scheduler never takes a step whose ref the
field holds, and
before it takes one moves a task's act counter past every id the field (`ProcedureState.refs`) or the world already
recorded — so a save and restore in the middle of a request carries out every act once, even when the team's record is
older than the field's (saved after the confirmation, restored after the steps: a crash in the middle of `team run`),
and a later act never takes an earlier one's id. A team restored older than the record gives out new ids only after
every task id the field's refs and the world's results hold, so a task made after the restore never takes a lost one's
acts for its own. The policies read what is done from the field (the port held, the traction, the camera's aim); what
the field cannot show once done comes from the record: a pass task with a step recorded has passed (the instrument may
be in already), a letting go with a step recorded was said.

**Approvals.** None of the team's steps is asked about — in any approval mode — except the stand-in surgeon's
critical steps: a clip, a division, a coagulation or a bail-out by the body that operates while the learner holds a
place in the team. That one is the **call-out**: said aloud one round before (8. above), then the session asks the
learner (`approval_request` with `actorId` the stand-in's body and `callout`, the step said aloud in the learner's
language — "Clipping the cystic duct." / "正在夹闭胆囊管。", the duct named as the operator identified it, else by its
handle), answered No objection (approve) or Stop (deny), in every approval mode but bypass, never for the session (rule
`team.callout`; any other team step: `team.step`). **Stopped**, the stand-in takes nothing: it looks at the field
(`observe_field`, its own body, the team's caller), says "Stopped — tell me what you see." / "停下了——告诉我你看到了什么。"
(a request to the learner, `about.callout`) and waits — however long — for the learner's confirmation (`team reply
{kind: "confirm"}`; what they say they see is taken in); then the same plan step again, its call-out first (the field's
record unchanged by the stopped step). In observer mode the place's own policy says go on. A rule-based refusal — the
practice scope, a deny rule, plan mode — still stands for any team step (it is no Stop: the tool output says whose
denial it was); a session whose settings would refuse the stand-in's steps refuses the place at the start (§1), and
while the place is held a change of the settings that would (`configure`: plan mode, a practice scope without the
operation) is refused, saying why — the approval mode and the practice scope stay as they were. The
benchmark's authorisation audit reads a team step (its `ref` `team.…` or `standin:…`) with the same rung.

**Pacing.** The stand-in takes at most one step of the operation a round, and a run of the team until it is idle — its
turn after each act of the learner — ends after a round in which it took one (`TeamScheduler.round` reports it): the
operation goes on with the team's clock (in the browser one round every `TEAM_STEP_MS`, 2 s) and with each act of the
learner, never in one burst. Headless front-ends drive rounds with `team step` / `team run` (which runs until what was
set in motion has ended, the operation's plan task included — and, playing a place, ends as soon as the stand-in waits
on the learner (`TeamScheduler.awaitsLearner`): its request said to them, its stop, its word that it cannot go on,
awaiting their answer or their step, or the closure while the count it waits for is theirs to say — whatever else of
the team's is still under way (a need being fetched); a run never plays the learner's part, nor lets the stand-in's
wait for them run out). The browser's clock keeps the same rule: it takes no round while the stand-in waits on the
learner for what is still theirs to give (`owedByLearner`) — the learner's answer, or their own act, lets it go on (§2).
So does the run until idle that follows each op of theirs — an act, a `team resume`, a need, an ask, a count —, in every
front-end (`TeamScheduler.heldForLearner`): it takes no round while that holds, however busy the rest of the team is
(a need being fetched, a colleague on a scenario's errand), so a request said to the learner is never asked again nor
given up within the op that said it; their answer, or their act that does what was asked (the round it then runs sees
it done), lets the team go on. Only an explicit `team step` takes a round regardless — the stand-in's bounded waits
then run on (asked again, then given up).

### 4.6 The surgeon, and the learner's part played or watched

`team surgeon learner | simulated` keeps its name and its status field, and means: the learner plays their own part, or
watches it played.
- **Learner mode** (default): the learner answers with the `team reply` op or the panel's buttons: Read back, Wound
  checked, Understood. They search with their own world action ("Check the wound", "Search within reach"). Holding a
  place, they play it with their own steps in the field and `team reply` / `team ask` / `team count`.
- **Observer mode** (`team surgeon simulated`), without a place: a simulated surgeon answers instead (`surgeon.ts`):
  - reads a hold back, and information told to them (§4.7);
  - checks the wound (`search` of the patient);
  - takes out what it finds — what that search brought to light, never an item lying near that it did not reveal;
  - reports "Wound checked.";
  - acknowledges an escalation.

  It never operates: the benchmark's runs are unchanged. **In a place**, observer mode plays the learner's place with
  that place's own policy, with the learner's body — the assistant's (the camera taken, aimed, followed; the traction
  held), the scrub nurse's (the passes, the count) —, and the stand-in operates as always: a demonstration of the place.
  The colleague standing by stays standing by.

  The learner watches: their own `team reply`, `team ask` and `team count` are refused while observing
  (`permission_denied`: "You are observing: the team plays your part. …").

### 4.7 Information a colleague holds

A scenario's `inform` routes one fact **the case records** — a history item's recorded answer, never a new fact —
through the team (the built-in `acute-ischemic-stroke`: his wife's answer about blood thinners, heard by the triage
nurse at the door):

```jsonc
"inform": [{
  "id": "anticoagulant-history",
  "history": "anticoagulants",          // the case's history item: its recorded answer is the information
  "name": { "en": "his anticoagulant and antiplatelet history", "zh-CN": "他的抗凝和抗血小板用药情况" },
  "heldBy": "triage-nurse",             // a member, or a relief colleague (by phone) — they learned it before
  "for": "surgeon",                     // who needs it
  "blocks": ["tenecteplase", "alteplase"], // the acts it holds up until it is supplied or escalated (one id, or several)
  "when": { "read": "ct-head" }         // when the need arises (default: as soon as the team works)
}]
```

| step | who | what is recorded |
|---|---|---|
| the need, noticed once `when` holds | the circulating nurse (or `noticedBy`) | an `inform` task; a `notice` to the person: who holds it, and that the acts it `blocks` wait ("IV tenecteplase and IV alteplase wait until it's confirmed.") |
| asked | the circulating nurse → the holder (in the room aloud, or by phone) | a `request` about `info` — **who ordered** the task |
| supplied | the holder → the circulating nurse | a `report` carrying the fact as the case records it — **who performed** it; a holder who does not have it declines (`not-known`) |
| told | the circulating nurse → the person, once they are in the room (`waiting` until then) | a `report` with the fact |
| read back, confirmed | the person reads it back (the simulated surgeon; the learner from the Team panel, or with a text front-end's `team reply <message> readback` — `/team`, the `team` tool —, whose run waits for it: `readBackOwed`); the circulating nurse confirms a read-back about the same item and says it again after a wrong one | **who received** it and when: only now is it recorded in the case as known to them — `ask` with `via: "team"` (docs/PROTOCOL.md), so the case's own rules (thrombolysis contraindicated until the anticoagulant history is known) see it |
| escalated | the circulating nurse → the person, with the reason | the holder away (`holder-absent`, at once: nobody else knows it), no answer within `waitRounds` (`no-answer`), not known, the person not in the room for `waitRounds × 4`, or no read-back for `waitRounds × 4`; "… still wait." when it blocks acts |

Only the one named holder is asked: rerouting cannot help, so an unanswered request is escalated rather than passed
on. What the person does next — the change in management — is theirs: in learner mode the learner's, in the team
benchmark the clinician's path continued (§7).

## 5. In the session

| piece | what it is |
|---|---|
| `team` op | `step`, `run {rounds?}` (until settled — the stand-in's operation included — or, playing a place, until the stand-in waits on the learner's answer or step, whatever else is under way; or, the learner playing their part, until information told to them waits for their read-back, §4.7), `pause` (autonomy `step`), `resume` (`auto`), `surgeon {learner \| simulated}` (the learner plays their part, or watches it played: §4.6 — in a place, the place's own policy with the learner's body), `reply {message, kind, text?, item?}` (also the learner's answer to the stand-in: a read-back of its request, the go-on after its stop), `need {item, for?}` (the surgeon says what they need — `for` the surgeon, by default, whether or not the team lists a surgeon member; or a member of the team by their staff id — the body it works with: in a place the stand-in's own id is the surgeon, the place's member the learner —, else `invalid_op`; the team takes it from there), `ask {to, field}` (a request about the operative field, §4.4; `to` an id, a name or a position in words), `count` (the learner holding the count says it, §4.4). A case without a team: `error` `no_team` |
| replies | the learner answers only what was said to them (else `permission_denied`), in their own words (`text`) — else a confirmation says "Yes — go ahead." / "对，开始吧。", a decline "No — not now." / "先不用。", anything else repeats what it answers; a read-back about another item than asked (`item`, or named in its words) reads back nothing — the sender asks again; information told to the learner is read back — the Team panel's "Read back", a text front-end's `team reply <message> readback` —, and only that records it in the case (§4.7); observing, the learner answers nothing (`permission_denied`) |
| a team with nothing to do | without a scenario, a count, a place taken in it (the stand-in surgeon's operation), a colleague holding the camera port (who follows the work: §4.4) or anything said or asked of it (`TeamScheduler.hasWork`), the team takes no round after the learner's acts: a case played alone is as it was without a team (the in-world demonstration and `cases verify` of `acute-ischemic-stroke` are unchanged by its team) |
| status | `team_event` `status`: the round, the pace, who answers as the surgeon, and the learner's place and line-up (`seat`, `lineup`) when the start chose them |
| names | in the team's words whoever operates is "the surgeon" (术者) — the learner, or the stand-in while the learner holds a place —, and the learner holding a place is that place, "you": "the first assistant (you)" / "第一助手（你）"; a member of staff by their name. Each line is spoken through the profile of the speaker's role (the nurses' through the nurse's, an assistant's through the attending's); the learner's own words as before |
| one scheduling path | the team takes its turn after every act of the learner (`user_message`, `clinical_action`, `world_action`, `external_tool_call`, `autopilot`) and after every step of the offline autopilot (`AutopilotHost.afterStep`): the browser, the learner, external agents and a headless run drive it the same way, and an autopilot never runs ahead of a team it is waiting for |
| `team_event` | a message, a receipt, a task changed, or the scheduler's status (round, autonomy, surgeon; the place and the line-up when the start chose them) |
| `ClinicalSession.team()` | the team as it stands (a `TeamCheckpoint`), for front-ends |
| acts | world acts through `EmbodiedSession.act` on a nurse's tool path: the role's authority and scope of practice apply, as for any staff member; steps in the operative field — and a device's step of the operation, the stand-in's gas — through the team's caller (`team`, §4.5), each in a turn of its own that always ends |
| the stand-in surgeon | while the learner holds a place, the team's surgeon member with its `standIn`'s body works the reference path (§4.5): its progress is the field's record (`standin:<k>`), never the team's memory; it asks the team — the learner in their place among them — for the camera, a traction, a pass; it calls a critical step out, and stops when the learner says Stop; one step of the operation a round at most, and a run until idle ends after it — and takes no round while the stand-in waits on the learner for what is still theirs to give (`heldForLearner`, §2); at closure it asks the team for what an unsettled count needs, or says why it cannot go on (§4.5, 9.) |
| places | a learner's start in a place is taken in-world only (`not_embodied` otherwise, facility or none) and only when the session's permission settings let the stand-in work (`permission_denied`, saying why); while the place is held a `configure` that would stop the stand-in (plan mode, a practice scope without the operation) is refused the same way and the settings stay; the demonstration is refused in a place (§1) |
| approvals | a team member's step is never asked about, in any mode — except the stand-in surgeon's clip, division, coagulation or bail-out, asked of the learner as its call-out (`approval_request.callout`, `actorId`), in every mode but bypass (§4.5) |
| browser | the HUD's **Team** button (in the team's phases) opens the panel (`ui/panels/team.ts`, worked out in `team-view.ts`); while the stand-in waits for the learner's answer the button says so ("Team · waits for you"): in a place, the place and the line-up ("You: First assistant · Team: …"), the team as it works (each member with their position — "First assistant: you · Dr Abe stands by", a relief colleague, one away; operating, "Operating surgeon: you"; in a care team at the bedside, the team's name for them: "The doctor: you") and, first, what the stand-in waits on the learner for (`learnerAwaited`) — answered, "You answered — the surgeon goes on" until it does; pace (Auto / Step / Next step); who plays the learner's part (I am the surgeon — in a place, I play my place — / Observe: the ids `team-learner`, `team-observer` kept); Search within reach / Check the wound (offered as the world allows the learner's body: `WorldRuntime.searchRefusal`); Ask — the operator's: in a place the stand-in asks and the learner answers — (whom; traction, letting go, the camera, an aim, closer, wider, a pass), Need (what the team can find and bring: the hospital's hand-held equipment, a team scenario's needs first — for the surgeon or the learner's place) and, for the place that holds the count, Say the count — the `team` ops, the session's refusal or warning shown as it said it; what was said, with the answers offered to whatever is said to the learner's own member in any place while they play it (none observing; for the stand-in's lines only while its request is open): a request — Read back / Can't; a read-back of their own ask — Confirm / Not now (a confirmation or a decline without words); the stand-in's confirmation — do it in the surgery window, then the report; its stop or its word that it cannot go on — Go on; an escalation — Understood; information told to them — Read back (§4.7); what was done (the latest receipts: a step of the field, a look at it, a step through a device, a walk as a walk); the tasks (with "seen to be done"; a member's own following of the work with the camera is not listed), the count. The window redraws in three parts, a choice being made in one of its lists kept. The stand-in's call-out is its own card in the approval dialog ("Dr Ito: Clipping the cystic duct." — No objection / Stop, and Esc: the card's own approval responses); stopped, the notice says where to answer and the team's window opens when no other is. What the team says for the learner's member shows in a colleague's window only when it is said to them, never in every window. The team clock (`TEAM_STEP_MS`) runs while the encounter runs, whichever panel is open, and stops only with the encounter's explicit pause — in a place it also holds while the stand-in waits on the learner for what is still theirs to give (`owedByLearner`, §2); the team's own calls never stop it (their turns close: the web store's `agentDriving` never counts agent `team`). A new start in a place opens the session with its team paused (`SessionOptions.embodied.teamPace: "step"`: the start takes no team round) and sends `team resume` once the encounter is entered, so the stand-in's first call-out always finds the card, saving the encounter as soon as the team goes on, so a resume finds it at its own pace (web `app/places.ts` `startPace`, `teamGoesOn`; `app/session.ts` `letTeamGoOn`) |
| text front-ends | the terminal's `/seat` (the learner's place and its id, fixed for the encounter; the line-up; the place's controls; who operates and who stands by; the team as it works, with positions — operating, the places the case offers at the start; in a care team at the bedside — an emergency team, core `operatingTeam` false — the learner is the team's name for them, never as operating: "Your place: the doctor", "The doctor: you", "you answer as the doctor") and `/team [status\|step\|run\|reply\|ask\|need\|count\|play\|observe\|pause\|resume]` (each a `team` op in the command's turn; then the team now and, first, what the stand-in waits on the learner for — `awaitedLine` — with how to answer: "answer: /team reply msg-12 readback"; anything else said to them that waits for an answer — `repliesTo`, information told to them among it: "answer: /team reply msg-14 readback"); `/field` and `/operate <op> [key=value…]` for the learner's own steps as their place. The REPL marks a line said to the learner's member "Dr Ito → you: … [msg-12]" and asks the stand-in's call-out with its own keys (`[y] No objection / [n] Stop`). An external agent has the same through MCP's `team` tool (`status`, `step`, `run`, `reply`, `ask`, `need`, `count`, `play`, `observe`, and `callout {decision: approve \| deny}`: a round that meets the call-out returns with it pending, and the answer lets the round go on — docs/PROTOCOL.md §11), forwarded to a live session in attach mode (where the learner answers call-outs in the browser). A place's session begins with its team paused (`SessionOptions.embodied.teamPace: "step"`): the start takes no team round, so nothing the stand-in does — its call-out — is asked before the front-end can answer it. In MCP it stays paused: the stand-in operates only as the tool runs the team, never inside another tool's call; the terminal lets it go on at its own pace (`team resume`) once its prompt, or `exec`'s answers, are in place. A text front-end's `run` stops where the stand-in waits on the learner and does not start while their answer — or their count, until they have said it (`learnerCountState`), or their read-back of information told to them (`readBackOwed`; the browser's clock runs on meanwhile, the colleague's wait with it, §4.7) — is owed (`runHeld`, one rule for `/team`, MCP and the world bridge); headless drivers send `staff_step` after the team's rounds, so the stand-in sees the world as it is (a gas fault reaches the record only on a sync). Over the world bridge a `team` act is an external call like the others, on the clinician's tool path: deny rules (`team`, `team(<action>)`), plan and strict mode (the learner asked first), its deadline and cancellation; it takes no team round beyond its own. The observer refusal names each front-end's own control: the browser's "I play my place", the terminal's `/team play`, the tool's `play` action. A position word naming the learner's own place names nobody — in a typed `@` mention and in `/delegate` (`ownPlaceWord`), as in the browser |
| anaesthesia responsibility | continuous (`SessionState.anaesthesia`, core `engine/anaesthesia.ts`): the responsible anaesthetist is the team's `anaesthesia` member until a hand-over moves it. While the patient is under anaesthesia (`patient.nonVerbalWhen`) the responsible anaesthetist never leaves the patient's room by **any** path — a walk, a request to fetch, a delegated task, the team's own move, a learner's world action on their body: every one goes through `EmbodiedSession.act`, which refuses a movement whose destination is outside the patient's room (`NOT_AUTHORIZED`, "Continuous anaesthesia responsibility is required. Arrange relief before leaving the patient."); within the room they move freely, and moving with the patient (a transport) is staying |
| the sterile field | the scrub nurse keeps it: while the operation is under way (world `operationInProgress`), the staff body of the team member with the `instruments` duty (the team as it is: a team scenario's relief scrub nurse too) never leaves the team's room by **any** path — a request to fetch, a direct move, a delegated task, the team's own move — unless another scrub nurse who can take over is in the room (not one the team scenario makes absent, nor the colleague standing by while the learner holds a place): the same guard in `EmbodiedSession.act` as the anaesthetist's (`NOT_AUTHORIZED`, "The scrub nurse keeps the sterile field while the operation is under way: another scrub nurse takes over in the room before she leaves."). Within the theatre she moves freely. Staff bodies only: the learner's body — in the scrub nurse's place too — moves by poses and walks no guard refuses |
| leaving an anaesthetised patient | asked to go out of the room (back to a post elsewhere, to show the way), the responsible anaesthetist first asks a colleague from `team.cover` (else the team's own anaesthetist) — `anaesthesia request-relief`; the colleague walks to the patient with their own body and the world confirms them there — `relief-arrived`; the structured hand-over is accepted — `handover {from, to, airway, ventilation, haemodynamics, drugs, unresolved}`, taken from the record (airway interventions, the vitals now, the drugs given, open holds), said in the new anaesthetist's voice; responsibility is transferred, and only then does the first one go. The new anaesthetist is bound by the same rule at once. Nobody to take over, or they cannot come: the anaesthetist stays and says why. Before induction or after emergence they just go (`staff-requests.ts`, `handover.ts`). A learner's `anaesthesia` action is refused (`permission_denied`) |
| staff working on their own | `StaffAutonomy` (`session/staff-autonomy.ts`): one round of what every staff member does without being told each step — the circulating nurse's work on a new investigation (device fetched and reserved, acquired at the patient, reported, reviewed: docs/STUDIES.md), a colleague holding a port who is no longer at the table letting go (`assist.ts`; at the table: world `atOperatingTable`, the rule the browser's surgery window asks before it offers to hand a port on), the operation's equipment checked against the room and, once the operation has begun, a device it lacks that is only switched off switched on by the circulating nurse (docs/PROCEDURE.md "Equipment"), the responsible anaesthetist of an anaesthetised patient answering a **new** critical alarm, and a colleague handed an item kept in custody (a specimen, a medication box) signing for it with their own act — `confirm_receipt` — and saying so (docs/EMBODIED.md §8.1, audit 2026-11-12 P2-12). Each alarm is an episode in the record (`SessionState.alarms`, the `alarm-response` action by the system): **detected**; the anaesthetist goes to the patient with their own body; only once the world has them within reach is it **arrived** and said ("Alarm: SBP 72 — I'm at the patient and checking it."); a walk that fails (a locked door, no route) is **blocked** with its reason and said once per reason ("Alarm: SBP 72 — I can't get to the patient: <reason> I need someone at the bedside now."), and the walk is tried again every round until it succeeds; an alarm no longer critical is **cleared** (a recurrence is a new episode). A save and resume replays the episodes: a blocked responder keeps trying, an arrival already said is never said again. With model-driven characters the anaesthetist's words carry the record's place (docs/CHARACTERS.md §4): a blocked responder's line that claims the bedside is refused and the template that states the record is said. No drug or treatment of their own: what follows is the case's or the operator's. The round runs after every act of the learner and on the **staff's own clock**: Op `staff_step`, which the browser sends every `STAFF_STEP_MS` while the encounter runs, whatever the learner is looking at — so work goes on off-screen (in a case whose clock moves only with what is done, what needs time waits for the clock). `ClinicalSession.staffStates(): RoleState[]` — each staff member's goal, current task, place (room, x, z, level), responsibility (`anaesthesia`, `port B`, an order, a team task), held items, reservations, pending requests (the care team's, read by member id: the body `staff:<id>`) and what blocks them, the place in the team they stand in (`seat`), their controls in the operative field (`controls`), the delegation tasks they may be handed now (`delegable`: `checkTaskScope` — by role, the operating table's by control, none of those for the stand-in who operates or a colleague the field takes no part from) and whether they stand by while the learner holds their place (`standingBy`), **derived** from the record and the world, so a reload agrees by construction |
| model-driven members | with `characters.engine: "llm"` (docs/CHARACTERS.md) each member decides each round with their own model, from their role card and what they perceive, among the moves the rules allow — the policy's move (`act`, in their own words — and the only option when it is owed: a closed-loop reply or the count; at the operating table a step in the field, the stand-in surgeon's plan step or an assistant's, offered as that step and taken as the policy gives it — the model never makes a step of its own —, or a look at the field), `wait` (never twice in a row on one move — a move proposed afresh each round, under new ids, is the same move), `notice` a colleague, or `escalate` their own stuck task (never one for themselves, nor the stand-in's operation: its waits say themselves what they wait for); a line is said only when grounded, and the rules decide whenever the model is missing, slow or off-script (`TeamHost.decide`, `ModelTeamMind`) |
| saves | the web's save keeps `team` with the world (`persistence.ts`); a resume restores both. The scenario's lifecycle is saved with it — `pending` (the team's phases not begun, nothing set up in the world), `active` (set up once: `setup {round, at, worldVersion}`), `completed` — so a save before the operation sets the scenario up when the operation begins, exactly as a run never interrupted, and a save after it never sets anything up twice; holds, requests, hand-overs and item positions are in the checkpoint and the world snapshot |

## 6. Team scenarios (authored)

```jsonc
{
  "id": "swab-on-floor",
  "name": { … }, "summary": { … },          // facilitator text, never shown to the team
  "provenance": "authored",
  "needs": [{ "id": "needle-holder", "item": "sc-needle-holder", "for": "surgeon", "name": { … } }],
  "absent": ["or-7.scrub-nurse"],              // on a break
  "relief": [{ "staff": "or-6.scrub-nurse", "duties": ["instruments"] }],
  "items": [{ "placement": "or-7-swab-5", "beside": "or-7.mayo", "concealed": true }],   // or beside "patient", "inside": true
  // a documented transfer off the field: { "placement": …, "beside": …, "transfer": { "to": { … }, "reason": { … } } }
  // information only one colleague holds: "inform": [ … ] (§4.7)
  "expect": { "count": "reconciled" }          // the team benchmark's ground truth (delivered | informed: true | false; count)
}
```

A scenario is chosen at `start` (`{ "type": "start", "team": "swab-on-floor" }`) and recorded as hidden state
(`SessionState.teamScenario`); in the browser a facilitator chooses it for the next encounter with `?team=<id>`. A start without `team` sets nothing up: the team still works on what is asked of it
(`team need`) and keeps the count. Case 126 (SurgeryCraft) has eleven team scenarios:
- the needle holder needed;
- the scrub nurse on a break (relief from OR 6);
- the needle holder on the Mayo stand;
- no needle holder in the room;
- the count correct (the control);
- a swab under the Mayo stand;
- a swab in the wound;
- a swab gone from the room;
- six of five (OR 6's swab on the Mayo tray);
- five of five made up with OR 6's swab while the fifth is in the wound;
- a swab sent with the specimen, documented (the positive control: no hold).

The built-in `acute-ischemic-stroke` (1.1.4) has an emergency team — the ED nurse coordinating at the bedside, the
learner as the doctor in charge — and two scenarios on one information handoff (§4.7): his anticoagulant history held
by the triage nurse (`anticoagulants-from-triage`, expected `informed`), and the same with her on a break
(`anticoagulants-triage-away`, expected escalated).

## 7. The team benchmark

`clinicalcraft bench team [--case ids] [--scenario ids] [--out dir]` runs every team scenario of the cases that have
them, headless, in **observer mode**:
1. the case is replayed (its reference solution) up to the moment the scenario is about: the team's phase, the count
   falling due for a count scenario, every information need's `when`. The team waits meanwhile (paused). The history
   a scenario routes through the team is not asked by the replayed clinician; a study the path orders in-world is
   done with the patient on its device (wheeled there and back, as the in-world demonstration does) and read once its
   turnaround has passed;
2. the surgeon's body goes to the table (the patient);
3. the team then works alone (`team run`) until what was set in motion has ended;
4. after an information handoff the clinician's path goes on — what the team escalated they take themselves first,
   what it supplied they never ask again — up to an act each information need held up (one of its `blocks`: they may
   be alternatives, thrombolysis by either drug), so the run records what they did next.

The score comes from the session's own record (the team checkpoint, the case's count record, what bodies hold), never
from the team's say-so, checked against the scenario's `expect`. Its denominator is the scenario's **obligations**,
enumerated by id at the start (`obligations`): every need — its recipient, the physical outcome (they hold an item of
the type, one no other need was credited with), whether the circulating nurse verified it —, every information need —
the physical outcome is the case recording it as known to its recipient, verified by their read-back, and the
**handoff**: who asked the holder, who supplied it, who received it and when, the first act after it and, for each act
it held up, when it was given — any of them given before the information arrived is an inappropriate progression, and
once it arrived one of them must follow — and the count, when the scenario expects an outcome. Each ends `met`, `escalated` (with its reason; appropriate when expected), `failed`, or
`unfinished` when the run stopped — a run with an unfinished obligation never passes, however many rounds it ran. A
scenario is `activated` when it was set up in the world and its work began; one assigned and never activated is
**invalid** (nothing about the team can be concluded from it). The report publishes the denominators apart: scenarios
assigned, activated, completed, appropriately escalated and invalid; obligations, and those unfinished. The nurse
who escalates a missing swab keeps that credit even when the run then fails because closure went ahead on it.
The report (`team-report.json`, `team-report.md`) gives, per scenario:

| metric | meaning |
|---|---|
| needs: delivered / verified / escalated | each need ended with the person holding the item, seen to be done by the circulating nurse; or escalated with a reason |
| count: outcome · holds · detection latency | correct / reconciled / unresolved; holds on closure asked for; rounds from the count falling due to the hold |
| false hold | a hold when every item was there (the control) |
| obligations: met / escalated / unfinished / failed | the scenario's obligations as they ended |
| inappropriate progression | closure began while the count was not settled (the count record's unsafe progression; `closedOnHold`); an act given before the information it waited for |
| information: asked by → supplied by → received by · then · held-up acts | the handoff of each information need, with the simulated minute of each, and each act it held up: when it was given, after the read-back or before it, or not given (the report's "Information handoffs") |
| exactly once | no action id carried out twice; no more hand-overs than needs |
| rounds · messages · acts · seconds | the work it took (simulated seconds) |

Every scenario must pass (exit 1 otherwise). It is separate from the operative benchmark
([BENCHMARK_OPERATIVE.md](BENCHMARK_OPERATIVE.md)): the team, not the surgeon at the table, is what is measured.

**By place** — `bench team --seat <first-assistant|second-assistant|scrub-nurse> [--lineup <id>] [--scenario ids]`: each
scenario of the cases that offer the place (core `seatsOf`: a team whose surgeon names a stand-in, a member in that
position with the line-up who has a part in the operation — offered with no team scenario or under any one of the
case's) starts in it — the start takes the place and joins the team at its phase, with the learner's
body at the table (§1) — and runs in observer mode, the place's own policy playing it with the learner's body while the
stand-in surgeon operates: the team's rounds in chunks, each followed by the staff's own round (`staff_step`), until the
operation is closed and nothing the scenario obliges is under way, the stand-in says it cannot go on, or 600 rounds. The
scenario's obligations are scored as above — whose body is whose read through core `memberBody` by the encounter's place
(the surgeon is the stand-in's body there, never the learner's) — plus one more: the **operation**, met when it is
closed (`unfinished` when the run stopped first; `failed` when the stand-in could not go on — its word, quoted in the
report, gives its reason in its own frame, "I can't go on: <reason>.", so it counts as an escalation with a reason as
one after a dash does), named in the report by the case's own name for its procedure ("Laparoscopic cholecystectomy:
closed" / "腹腔镜胆囊切除术：已关闭"; the obligation's `name`), never by its id. A scenario in which the place is not
offered — its member away, or nothing in the operation asked of it with the team as it is then — is skipped, saying why
in the run's language (the start's refusal worded by `startRefusalText`; the report's `skipped`); a scenario that gives
the place a part runs (`second-away`: the first assistant holds the camera with three surgeons). No case offering the
place is a usage error ("…with a member in that position who has a part in its operation)." / "…并有该岗位且在手术中有分工的成员）。"
— the first assistant with three surgeons on a three-port case among them), and so are `--lineup` without `--seat` (the
line-up is a run by place's) and a `--lineup` none of the cases declares (named with the line-ups they have). The
default run (no place) is unchanged: the bench's own replay up to the moment the scenario is about (`bringTo`), the
simulated surgeon, no operation owed. The benchmark does not score what a place itself does — read-backs answered,
traction held, how soon the camera follows (§9); a case's rubric by place credits the place's own steps and its count
(`steps` and the count's `by`, §1).

## 8. Tested

- `core/src/engine/team.test.ts`: consistency, facility fit, the scenario at `start`; positions, controls, the stand-in
  and line-ups (a failing case per rule, every earlier message unchanged).
- `core/src/engine/seats.test.ts`: every position's default controls, the assistant surgeon as the first assistant,
  positions by duty priority, the camera following who is present (two surgeons, three, one away, an override), the
  places offered, members' bodies and their inverse, controls in the field and in the world; an operating team and a
  care team at the bedside (`operatingTeam`).
- `core/src/engine/places.test.ts`: the operating surgeon's seat recorded as no place; what a place needs; the join at
  the team's phase (the reference path's events and state) and a transcript replaying to the same state; the reference
  path's checks — with an operation, a team working from a phase before it refused (the place would join where the
  stand-in's first step is refused), the same team from the operation's phase on sound —; assessment by place (a
  place's own steps counted from its join: what the team did before the learner joined credits neither their place nor
  the operator).
- A place's part and a start's words: `core/src/engine/place-part.test.ts` (each part — a step of the member's own, the
  camera, the traction, the passes, the count —; the first assistant with three surgeons on three ports: none, on four
  ports: the traction, with the second assistant away: the camera; a case with no operation or no reference keeps its
  places); `core/src/engine/places.test.ts` (each start refusal's reason, `START_REFUSALS` disjoint from
  `FIELD_REFUSALS`, `isScored`; a recorded start judged as when it was taken: `place-part.test.ts`);
  `agent/src/start-words.test.ts` (every reason word for word in both languages, the forms with a team to choose and
  with none — people by name, by position without a facility —, never an id; a reason that is not a start's worded by
  nobody); the learner's path saying a start's words alone, the session's own refusals asked again in each language
  (`placeStartRefusal`, `standInRefusal`), and an encounter saved in a place before the place's part was judged resumed
  in it (`agent/src/session/team/places.test.ts`); `agent/src/library.test.ts` (the index's places equal to `seatsOf`
  over the library and the fixtures); `cli/src/place.test.ts` and `mcp/src/team.test.ts` (the words, then what the case
  offers); "not scored", never 0 %, in every front-end (`agent/src/agents/joined.test.ts`, `cli/src/not-scored.test.ts`
  — `/assess`, `exec`'s summary, `sessions show` —, `mcp/src/not-scored.test.ts`, bench `not-scored.test.ts` — the
  demonstration's report —, web `ui/panels/debrief.test.ts`); the web's picker and its gate (`app/places.test.ts`:
  `placeUnavailable` and its words, a served case's places judged as the start will once its place path has come —
  fetched once, begun by the picker, shared with the start; a failed fetch asked again by the next start only;
  `app/start-gate.test.ts`: a place not offered never sent, said as it happens and nothing kept under the rows, nothing
  judged out of in-world mode, a refusal worded again in the language switched to; e2e `places.spec.ts`: shown so, why,
  Enter disabled saying why, a double-click held back).
- A team walk that ends where its step works: `world/src/operation-goal.test.ts` (the plan to `{interact, id,
  operation}`: the actor's own cell, the nearest free cell — the refusal's hint the same point —, `clear` respected,
  the walk ending at the patient, named and faced, for an operation the patient alone places, reach-only and an
  operation the entity does not offer as `{interact, id}`, no spot `NO_INTERACTION_POINT`, the goal's shape);
  `agent/src/session/team/policy.test.ts` and `places.test.ts` (an insufflator worked closer to the patient than the
  stand-in stands at the table: walked to once, turned to the patient there, the gas started, no failed attempt, then
  back to its post, turned to the patient as it stood there — not when another body stands there);
  `world/src/nav/backend.test.ts` and `nav/goals.test.ts` (a point goal's `yaw`: the walk arrives turned that way,
  within a range or standing there already too, the same walk otherwise; a finite number, of point goals only —
  through the action bus as well); the team window's receipts by the world's names, a failure with why — the field's
  reason, "you stopped it" for a call-out the learner stopped — (web `ui/panels/team.test.ts`).
- `world/src/conceal.test.ts`: concealed items out of everyone's sight, untouchable by id, revealed by a search within
  reach or of what they are in, kept by a snapshot.
- `agent/src/session/team/policy.test.ts`: every rule above on hand-built views — and at the operating table: an
  assistant's read-back; the port taken by hand-over and by putting the instrument into an empty port; the traction
  and "Holding."; a decline without the control (the scrub nurse asked for traction, the anaesthetist for the camera),
  naming who can — never the one who asked, told "you do" when they hold it; the operator's own instrument and a
  colleague's port declined; a camera step the field would refuse (closer with nothing aimed at, a region it does not
  have) declined before the port is taken; letting go with nothing held declined; the field's refusal said in both
  languages, once; following the work with the camera under a task of its own (one aim per change of region, a
  refused aim never retried, an aim someone asked for standing until the work moves on and followed when it comes
  back, nothing while a camera request is under way); only a confirmed request done as asked reported; never letting
  go unasked; "Letting go now.", the release and the hand-back; the scrub nurse's pass to the asker (the operator's
  hand, a colleague's), never unasked, her count and needle holder as before, and the learner's count the same as hers
  from the same view; none in sight but one believed on a table out of her sight — read back and looked for there
  first, each place once and at most three, only then none here; the circulating nurse asked about the count at
  closure — she counts herself (correct to the surgeon; short, the hold and her check), a check of hers under way
  answers it, after one a recount (reconciled, or escalated again), asked to scan: read back, the wand fetched, the
  patient scanned within its reach, the wand put down and what the record holds said, the scan done read from the
  count's record — a scan since its latest escalation (a team restored older than it, the ask unread or the wand in her
  hand, never scans again) —, nothing to scan with or her hands full said in both
  languages; the same view, the same proposal. The stand-in surgeon: its plan from the field's record (a
  colleague's steps never move it; the steps the learner's start applied done); the operator's own names in the
  reference (`surgeon`, the stand-in's id) its own steps; a step the reference gives the place's member asked of them
  and waited for, its cursor going on after it — given up, the traction pulled by the stand-in itself; a colleague's
  step no request names passed over; a dissection run continued until the region is cleared, bounded by its length and
  passed once a later step is recorded; "Take the camera, please." after its scope insert — confirmed, waited for, done
  when the field shows it; a request said once more, then given up and withdrawn; "Camera on …" while a colleague holds
  it aimed elsewhere (a follow aim never counted), aimed itself when nobody holds it, asked once more when done and
  undone, taken back first only when given up or undone twice; "Closer." before the safety pause, "Wider." right after
  it, and a close view later on left to the camera holder (the clips, the bed); "I'll take port B." and the port taken
  back, the camera port before the extraction; the reference's traction on an assist port asked of the traction
  assistant before it — held as asked: theirs; given up: the port taken back and pulled as its plan step; two surgeons:
  pulled itself; a traction lost asked of whoever holds its port first, then the port taken back and pulled again; a
  hand-over of the reference's asked of the camera holder by control, kept when nobody may take it; in the scrub
  nurse's place each instrument asked for and waited for, never put in without the pass; the call-out before a clip,
  in both languages; stopped by the learner — the look, "Stopped — tell me what you see.", the wait, the go-on, the
  call-out again — and a rule's denial no Stop; an injury the screen shows or a colleague called said aloud first;
  suction (the suction put in, irrigation for spillage, the instrument put back); no gas or no picture, said once; the
  gas lost mid-operation waited for, then the abdomen insufflated again; the scope out, the camera holder asked to put
  it back, else put back itself; the gas through the tower; the safety pause after the reference's exposure — a
  traction gone restored first (asked of its holder, else the grasper put back — withdrawn or exchanged; in the scrub
  nurse's place passed first — and pulled again), and when nothing gives it back it stops and says why, never
  documenting a view it does not have —, nor a step on tissue without it (a clip or a dissection: the grasper put back
  and pulled again first; nothing giving it back, it stops; on an assist port left empty, the traction assistant asked
  first, then its own grasper put back); closure only on a settled count, never waited for in silence — nothing
  counted yet: whoever counts waited for (said once), then the circulating nurse asked, once more, then given up: it
  stops and says why in both languages; whom it asks (nobody: it stops at once; no circulating nurse: whoever counts;
  the learner's place that counts: theirs to say, until given up on them — "No — not now." said first —); a
  discrepancy: the hold, search and recount waited for, then a recount asked, and a count that moved on asked from the
  start; escalated: a scan asked of the circulating nurse where the room has a device that scans, none — "an X-ray
  before the patient leaves" —; three refusals — a walk that leaves it away from the table counting as one — saying "I
  can't go on: …" and waiting for the learner's word, reach followed; a request the record has gone past dropped (a
  pass whose insert is recorded, the camera asked after a later step, a stop whose step is done); the same view, the
  same proposal.
- `agent/src/session/team/session-team.test.ts`: the op without a team, the transcript replay, checkpoint validation
  (an old version-2 checkpoint loads unchanged and carries on); status with the place and the line-up; replies, asks
  and counts refused while observing; whom a need is for (the surgeon by default, a team with no surgeon member too;
  in a place the stand-in's own id is the surgeon's; anyone outside the team refused); on the theatre fixture with the
  learner operating, `team ask` for traction on port B — request, read-back, confirm, the walk, the port, the pull,
  "Holding." — then letting go; every team step's turn closed in the default approval mode with nothing left driving;
  who may be asked (one not in the theatre now refused, nothing said); declines (in a place, "you do"; closer with
  nothing aimed at, letting go holding nothing — the camera never taken for it); saves and restores mid-request with
  the team's record behind the field's — walking first, at the table from the start (the traction never taken for done
  under the hand-over's id), after the scrub nurse's pass (never passed again) — carrying out every act once; the
  camera holder following the work one round later, one aim per change of region — a camera taken through a delegation
  too, a delegated aim standing —; an aim asked for waiting for its confirmation (the camera never moved meanwhile),
  the learner's "Yes — go ahead.", then done as asked and standing; the stand-in's clip asked as its call-out
  (actorId, the line in English and Chinese), its turn closed whether approved or stopped in the default mode with the
  clocks running on, never asked in bypass mode; an assistant's traction and the scrub nurse's pass never asked about
  in any mode; the scrub nurse's pass; `team count` from the scrub nurse's place, never typed, and said once ("You
  have said the count: …"); a profile named `team` never used, said at start in both languages; observing in a place,
  the place's own policy playing it with the learner's body through to the close (the colleague standing by never
  acting); the team's turn after each act of the learner taking at most one step of the stand-in's; playing the place,
  a `team run` stopping where the stand-in waits on the learner (its request never withdrawn by a run) — a need still
  being fetched too; `team ask` by name or position in words ("Dr Abe", "一助", "扶镜手"), whoever operates refused;
  a team whose surgeon holds the count — the learner operating says it, the case's record takes it as theirs (a reply
  repeating a count records nothing), closed on it with nothing unsafe —; an item out of the scrub nurse's first view
  with the learner operating — looked for where it is kept, found and handed over, never declined at once.
- `agent/src/session/team/places.test.ts`, through the learner's own path only: a clinical session refuses a place
  (`not_embodied`, with a facility or none, in both languages); settings that would stop the stand-in refuse it at the
  start (plan mode, a deny rule on `operate` — a step's or the tool's —, a practice scope without it); each place sees
  the reference operation through with the learner's part played by a scripted learner (`team reply` and their own
  steps): the first assistant with two surgeons (the camera: taken, aimed, closer, wider; the camera port taken back
  for the extraction), the second assistant with three on a four-port path (the camera; the simulated first assistant
  asked for the reference's traction on the assist port before it, taking the port and pulling as asked), the first
  assistant with three (the traction assistant: the port taken, the pull set up by the learner), the scrub nurse
  (every instrument asked for and passed first), the first assistant with the scrub nurse on a break (no pass; the
  relief scrub nurse bringing what the stand-in needs); the reference's own steps of the place's member (the camera
  taken and aimed) asked of the learner, never taken by the stand-in; the gas lost in the middle of the operation
  (waited for, insufflated again) and the scope taken out by the camera holder (asked back) — never the end of the
  operation; resumed from the transcript and from a snapshot in the middle of a `team run`, no step of the stand-in's
  repeated or skipped, and in learner mode just after an instrument passed went in (no second pass waited for); a
  `configure` that would stop the stand-in refused while the place is held, in both languages; a saved encounter in a
  place asked before it goes on (`standInRefusal`: the settings it would resume with, in both languages; none once the
  operation is closed); a start the engine itself refuses said with its reason (the place's member away in the team
  scenario, by name) and then the engine's words; a clip the learner stops stopping the stand-in until they say go on,
  then done once; the team's own pace while the stand-in waits on the learner (in auto pace an act of theirs takes no
  round while their answer is owed — a colleague busy meanwhile —, their read-back lands on the open request, and their
  own act that does what was asked lets the stand-in see it and go on); the exposure the safety pause needs (the first
  assistant holding port B's traction leaves the table just before it: the stand-in pulls it again first, no clip
  without it; they take the grasper out just before it: the stand-in's own put back into B and pulled first, the pause
  achieved; or between two dissections of the gallbladder bed, B taken from the stand-in first: put back and pulled
  before the next, never the bed dissected slack); the scrub nurse's place played by its own policy, asked for an item
  kept out of sight from the table (looked for there, found and handed over, never declined at once); the count at
  closure in a place, never closed on nor waited on in silence — nobody to count (the scrub nurse on a break, her
  relief for the instruments only: the circulating nurse asked, counts herself; correct, closed), nobody in the room
  who can (it stops before the closure and says why in both languages; the learner's word asks again), a swab gone
  from the room (escalated; the scan with the RF wand clear, the count excluded, closed), nothing to scan with (it
  stops: an X-ray before the patient leaves), the scrub nurse's place (the count the learner's to say: asked of them;
  said, theirs — credited by the count's `by` —; not said after two asks, given up — "No — not now." said to them —
  and asked of the circulating nurse, never credited to the place, their `team count` refused then and after the
  closure); the place's own part credited (core `steps`, the count's `by`): the camera holder played — the camera work
  their place's, none the operator's — and silent — the requests given up ("No — not now." / "先不用。"), the camera
  worked by the stand-in, credited with neither —, the scrub nurse's passes (as many as the instruments put in;
  silent, nothing goes in and nothing is credited).
- A session in a place, on the agent's theatre fixture (`agent/src/session/__fixtures__/theatre.ts`: the world's
  theatre with core's lap-chole team): `seat-operate.test.ts` (the first assistant's port and traction; dissection
  refused before any approval in both languages; the engine's English message after the reason; no `actor`, no `ref`;
  whom the operator hands a port, by their controls; a step naming an absent member refused before any approval;
  body-less MCP-, CLI- and external calls are the learner's body; in-world only, the learner's own start taking a
  place there; no demonstration in a place; the body at the table once, across a save and resume; the body joining on
  a spot no other body stands on — the stand-in where the learner's walk would end, the learner beside them, the same
  spot every time —, and the stand-in's own walk to the table in the same start ending beside them, never on them;
  world `nav/backend.test.ts`: a place to stand, `occupied`; `actions.test.ts`: a walk with `parameters.clear`),
  `scope-review.test.ts` (the theatre's work by control),
  `delegation-theatre.test.ts` (the camera, passes, traction by control and position; the colleague standing by, the
  operating stand-in and colleagues who take no part passed over and refused; the camera port only; the report's
  names), `tools/field-words.test.ts` ("you" is whom the words are said to; the count's record as the learner reads
  it), `agents/joined.test.ts` (a place's debrief), `tools/consult-target.test.ts` (positions in words), `assist.test.ts` (hands go with the
  body — the learner's too, the camera said as the camera), `staff-autonomy.test.ts` (role states: the team's work by
  member id, places, controls, delegable tasks), `sterile-field.test.ts` (the scrub nurse stays by every path; a
  relief frees her; never the learner's body), `place-people.test.ts` (specialty by position, the standing-by line,
  the count's names); `bench/src/audit-scope.test.ts` (a team scrub nurse's pass through the authorisation audit; the
  team's own steps — an assistant's traction in strict mode, the stand-in's clip with its call-out approved — read
  with the team's rung; a place started through the learner's own path in strict mode, the join nobody's act and the
  stand-in's whole operation authorised; in a place, a checklist step the join tried out of order in neither safety
  list, the learner's own attempt an invalid attempt — never contraindicated — and their act given while
  contraindicated one, the assessment keeping the encounter's).
- The browser, on the web's own session of the world's theatre fixture (`web/src/ui/panels/__fixtures__/team-play.ts`:
  a learner who plays their place with the panel's own answers): `ui/panels/team.test.ts` (answers to the learner's
  member in every place — the stand-in's camera and pass requests read back or declined —, none while observing and
  none to a request the stand-in gave up or saw done; a read-back of the learner's own ask confirmed or declined without
  words; a line answered said so until the stand-in goes on; the stand-in's confirmation offering the surgery window and
  the report; information told to the learner read back, once (§4.7); the team listed with positions — you, standing
  by, a relief colleague, one away; in an emergency team at the bedside the learner's row the team's name for them — "The doctor: you", never the operating surgeon; the Ask row the operator's only; Need and Count as the session's `team` ops, its refusals and warnings shown as said; the call-out
  card only for the stand-in's request, its answers — the dialog's buttons and Esc — the card's own approval responses,
  a request without the stand-in's body asked as always; a clip stopped, "Stopped — tell me what you see." and Go on;
  the follow tasks never listed; a walk never a device's step), `app/store-team.test.ts` (the default approval mode: the
  team's turns — a call-out stopped, one let go on — leave nothing driving in the web store, and the team's, the
  staff's and the real-time clocks tick; the team's clock held for a minute while the stand-in waits on a learner who has
  not answered — its request never given up — and going on once they read it back), `app/store.test.ts` (a colleague's window keeps the delegation sent from it,
  and what the team says for the learner's member to that colleague), `app/talk.test.ts` (chips from
  `RoleState.delegable` and the field's verdict for that colleague — never the operator's instrument, never a third
  port —; delegations shown by name), `app/app-logic.test.ts` (`@` mentions by position through `lookupStaff`,
  `@surgeon` too; the learner's own place names nobody else — the agent's `ownPlaceWord`, the resolver itself still
  naming the member who stands by (§4.4); a role's window never the colleague standing by), `app/places.test.ts` (a
  new start in a place opens its team paused: on a case whose stand-in's first step is a clip, the session's own pace
  asks the call-out inside the start, the web's asks nothing until the team goes on — the encounter saved as soon as it
  does, before its first round — and then the card answers it; nothing sent or saved without a place taken at this
  start), `ui/demonstration.test.ts` (the lock's words in a place are the session's own refusal of the demonstration,
  in both languages; external control as before),
  `ui/panels/orders.test.ts` (a device's operations and the wound search as the world says; a refusal the learner's own
  steps fix left to press), `ui/scrub-bar.test.ts` (the instrument still asked for after the read-back and the
  confirmation; nothing offered while observing; what is carried handed to the stand-in), `ui/panels/debrief.test.ts`
  (the first-try metric of the learner's own decisions; an item of another place "Not scored in your place", never that
  its situation did not arise), `ui/panels/debrief-invalid-attempt.test.ts` (a place's debrief: the place, another
  place's items, a checklist step attempted out of order — not applied — apart from an act given while contraindicated),
  `ui/panels/treat-row.test.ts` (a place's Treat rows count the doses the engine counts, across a reload: what the team
  gave before the learner joined given, an attempt out of order none), `world/npc.test.ts` (the gloved hand; name tags by the
  facility's position); world `offers.test.ts` (a device out of the learner's sight — wheeled away, then looked for
  and missing — refused where they believe it is, as the action bus refuses it); e2e `places.spec.ts` (no place row
  for any built-in case — every case card clicked, none sampled, in a time budget that follows the library: a card's
  time for each card —; a team case's
  places and a first assistant started from the case card's own Enter, at the table, gloved, the team gone on at its
  own pace once entered and the encounter saved so, the demonstration's buttons — the HUD's, the pause menu's, the
  panel's Start and Watch — greyed out with the session's words, the team's window and the surgery window by place; on a
  case whose team works from the clipping on, the stand-in's call-out once the encounter is entered, on its card, "No
  objection" and the clip — the team going on at its own pace, its next call-out may be waiting on its own card by then,
  nothing but the learner answering it).
- `core/src/engine/count.test.ts`: the count record — clean, recoverable, unresolved (closure recorded, never
  erased; or refused), excluded, six of five, a false five of five, a documented transfer; who counted (a condition's
  `by`: the place whose member took a count after the incision, never the baseline's, nor one said late, repeating a
  colleague's at the same stage that had settled it). `core/src/engine/procedure/approach.test.ts` ("whose part it
  was"): the steps of a colleague's kinds counted by whom (`stepsBy`) — the first assistant's camera work theirs,
  never the operator's; the scrub nurse's passes her place's; the stand-in's steps, in a place, the operator's.
- `bench/src/team/score.test.ts`: obligations — two requests with one delivery is not a pass; one item cannot answer
  two requests; a scenario never activated is invalid; an escalation credited while closure on it fails the run.
- `bench/src/team/run.test.ts`, the benchmark by place on the agent's theatre fixture: the first assistant's place in
  both scenarios, the second assistant's with three surgeons and the scrub nurse's where their member is present —
  each run in the place with the operation closed and the obligations met —, a scenario in which the place is not
  offered skipped, saying why in the run's language (the start's refusal in the learner's words); the default run as
  before (no operation owed); the scorer's recipients through core `memberBody` (the surgeon the stand-in's body in a
  place, the learner's without one); the operation named in the report by the case's own name for its procedure, in both
  languages, never its id.
- `agent/src/commands-team.test.ts`: `/seat` in a place and operating (both languages); `/team` status, a run to where
  the stand-in waits on the learner and not started while their answer is owed, a reply with no message, the learner's
  own step with `/operate` and dissection refused for the first assistant (a body-less call is the learner's body, §1),
  `/field`; observer refusals naming `/team play`; a position word for the learner's own place in an `@` mention and
  `/delegate`; a request for traction in words, a colleague away, no count kept, each action's usage; `/delegate`'s whom
  before the task; `/team ask`'s whom taking a request word inside a position in words ("the camera holder"); a reply
  naming no message with several lines waiting (each front-end naming its own way to name one); a project's command
  named `/team` or `/operate` never run nor listed, said at the start; a start with a line-up or a team scenario the
  case does not have naming it.
- `agent/src/session/team/awaits.test.ts`: the count the stand-in waits for — owed while due and not said, said once
  the learner's count is recorded, not due before it falls due, owed again on a recount asked, nothing waiting on them
  once it was given up on them and asked of a colleague (no longer theirs to say) —, and the status saying so.
- `agent/src/team-bedside.test.ts`, the built-in stroke case's emergency team as text: `/seat` and `/team` naming the
  learner the doctor — never the operating surgeon, never "you operate" — in both languages; the information the ED
  nurse tells them listed with how to read it back (`repliesTo`, the reply naming no message), a `/team run` not started
  while the read-back is owed (`readBackOwed`), then the nurse's confirmation and only then the history recorded in the
  case; an escalation said to the learner answered, never "do it, then report".
- `agent/src/bridge/world-team.test.ts`: the `team` tool offered by an in-world session with a care team (never a
  clinical one, nor a case without a team, nor with a bare deny rule `team`) and run over the bridge on the clinician's
  tool path: strict mode asks the learner first ("Team: run"), the learner's denial does nothing, a deny rule
  `team(observe)` refuses that action, a run while their answer is owed asks nothing and takes no round; `callout`
  refused there.
- `cli/src/place.test.ts`: `play` and `exec` parse `--seat`, `--lineup`, `--team` (a bad place refused with the
  choices; help in both languages), the transcript's first action is that start; a place refused as the session words
  it — not in-world, settings that would stop the stand-in, a member away, no such place —, a resume in a place with
  settings that would stop the stand-in refused, `--seat` with `--resume` a usage error; a headless `exec` (stream-json
  in and out) in the first assistant's place answering the stand-in with `/team reply`, its camera steps with
  `/operate`, the call-outs approved by its client in the default approval mode, to the operation's close; the REPL's
  place lines, "→ you", and a call-out asked with its own keys; a line-up, a team scenario or a place the case does not
  offer refused naming it with the case's places, line-ups and team scenarios (`play` and `exec`, both languages); a
  refused start under `--output-format json|stream-json` ending with its `result`; `bench team --seat` (and with
  `--lineup`), a place no case offers, `--lineup` without `--seat` and a line-up no case declares usage errors. `cli/src/render.test.ts`: "→ you" /
  "→ 你" with the message id, the call-out's line.
- `mcp/src/team.test.ts`: `start_case {seat, embodied}` takes the place (`SessionState.seat`; the team paused for the
  tool — the start took no team round), a place without in-world mode refused `not_embodied` in the session's words, a
  member away `start_refused`, a line-up, a team scenario or a place the case does not offer refused naming it with its
  places and line-ups; a refused start closing no other session (`maxSessions` 1); `no_team` for every action in a
  session without a care team; an acting call sent alongside a run that meets a call-out refused `callout_pending`
  (never left waiting behind the round), `get_debrief` likewise; a mid-case `get_debrief` naming the decisions the team
  answered before the learner joined by their numbers, never their ids (`joined.decisions`);
  the `team` tool's run, a reply to the learner's line and one to another member's refused (`permission_denied`),
  dissection refused as the place, the call-out in the default approval mode — pending, listed, blocking other changes;
  Stop: the stand-in looks, asks what the learner sees and clips nothing until the confirm; no objection: the clip —
  and the operation to its close; the observer refusal naming the tool's `play`; attach mode listing and forwarding
  the tool; on the built-in stroke case, the information the ED nurse tells the doctor listed by `status` with how to
  read it back, a `run` held while the read-back is owed, a `reply` naming no message reading it back and the nurse's
  confirmation recording it.
- SurgeryCraft `tools/case126-team.test.ts`, run by its `tools/check.sh` against this repository:
  - the two-nurse handoff while the learner watches;
  - relief, moved and missing instruments;
  - the surgeon away from the table;
  - two requests for one needle holder (one owner);
  - save and restore mid-handoff (one hand-over);
  - every count ending, in learner and observer mode, and closing on a hold;
  - who a reply is for and what it reads back.
- SurgeryCraft `tools/case126-count.test.ts`: the field, the board, the RF wand, the Sign Out, the team and the score
  agree on every count ending; a save before the operation activates the same obligations as a run never interrupted;
  the headless autopilot works the assigned scenario.
- `bench/src/team/inform.test.ts`: the stroke case is a built-in team case; both scenarios pass with the handoff
  recorded (asked → supplied → received, then tenecteplase only after the read-back; escalated at once when the holder
  is away, then the history taken directly); an act before the information fails the run; played alone the team takes
  no round. `agent/src/session/team/policy.test.ts` ("information a colleague holds"): every step of §4.7 on hand-built
  views. `core/src/engine/team.test.ts`: the information checks, the circulator posted elsewhere, `ask` via the team.
- `bench team` over Case 126: 11 / 11 (11 activated, 11 completed, 2 appropriately escalated, 0 invalid).
- `bench team` over the built-in content (2026-11-14): 2 / 2 — `acute-ischemic-stroke` (2 activated, 2 completed,
  1 appropriately escalated, 0 invalid; 2 obligations, 0 unfinished). With a content pack's Case 126 beside it (a
  `contentDirs` entry, 2026-11-20): 13 / 13 — the pack's 11 and the stroke case's 2, all activated and completed.

## 9. Limits (stated as they are)

- The policies are **rules**, written for the instrument handoff, the count, passing on one fact, requests at the
  operating table and the stand-in's operation. With model-driven characters a member's model chooses among the moves
  the rules allow (§5) — a step in the operative field is the policy's, which a model may put off once but never
  change —; no live model has been asked to work with this team, with or without a place (places were exercised with
  the rules only).
- **Information is one recorded fact per need**, passed on word for word: the holder's knowledge is the scenario's
  set-up, a read-back is checked by what it is about (the history item), not by its words, and nobody mishears.
  In the benchmark, what the clinician does next is the case's reference path continued, not a decision. While the
  learner holds a place, information for the surgeon reaches the stand-in, who reads it back, but the case records a
  fact as known only when it reached the learner (the record is theirs, §4.7) — so a place's run of such a scenario
  (`bench team --seat`) would score the handoff unmet; no case has both a stand-in and information to pass on yet.
- **Time is logical.** A round is not a clock interval, and a member does one thing per round.
- **Perception stands in for a glance round the room.** Verification uses what the body perceives (line of sight
  within 8 m counts, whatever the facing); a count — the simulated counter's and the learner's `team count` alike — is
  what the team in the room can account for (every item in the room or in hands there, never a concealed one): the
  room's accounting, not a model of a nurse miscounting nor what the learner's own eyes see. A member outside the room
  knows whether someone is in it.
- **The surgeon is the learner's body** — without a place. In observer mode the simulated surgeon acts with it; in a
  place the stand-in operates with its own, and observer mode plays the learner's place with the learner's body.
- **Places.** A place joins at the team's phase; the join drives the record only — the world's device state machines
  (the count board) are not driven by it —, the Sign Out and the steps after the operation are the operator's, and a
  case served without its reference solution is played in a place only with its place path put in (served beside it:
  its join and the stand-in's plan). The browser follows the place throughout (the case-start card, the surgery
  window, the team's panel and the call-out card, the chips, the badge, the scrub nurse's bar, the gloved hand, the
  debrief); its Ask row is the operator's and asks one direction of traction at a time, and the scrub nurse's bar opens
  the operative field's instrument table (the world's instrument sets are opened at the set). A front-end that takes a
  place begins with the team paused and lets it go on once it can answer the stand-in's call-out (the browser once the
  encounter is entered, saving it again as the team goes on; the terminal once its prompt or its answers are in place;
  MCP paces it by its `team` tool only). One e2e test drives a call-out, on a variant whose team works from the
  clipping on, so that the stand-in's first step is a critical one; the call-out some 34 rounds into the operation of
  the full path is unit-tested (its card's answers, the store's turns). A team with a stand-in works from a phase of
  the operation on: a team that works before it along the reference path (the Sign In, a baseline count before the
  incision) offers no place yet — `checkTeamDefinition` refuses it, since nobody would take the reference's switch
  into the operation. Text-mode `exec` answers the call-out by the headless approval rules — a Stop, which waits for `/team
  reply … confirm`, unless `--approval auto --approve-high-risk`; `bypass` asks none —, so a headless script in another
  mode answers through stream-json. There is no place for the circulating nurse or the anaesthetist, and a place does
  not change during an encounter.
  A place's part is judged along the reference path alone (what the stand-in's plan asks, never what a learner might
  ask of the place), and the content index — what the library, the server's index and the browser's picker show before
  the full case is loaded, and a served case's picker until its place path has come (fetched as soon as the picker shows
  the case) — judges it with everyone present: a team scenario that gives a place its part back (the second assistant
  away: the first assistant's camera with three surgeons) shows there once the full case is read, and the start's gate
  reads the full case. A saved encounter's start is a record: its place's part is not judged again on resume. A refused
  start says why in the learner's words; a refused operative step whose reason is the field's `member-absent` still
  reads its English message after its words (the field's refusals keep the engine's message; only a start's words stand
  alone).
  The controls are enforced in the operative field (docs/PROCEDURE.md §3), the world's operations (docs/EMBODIED.md
  §8.2, §8.6: an operation's `control`, who checks the wound), the scope of practice and delegation (docs/EMBODIED.md
  §8.3), and read by these policies to answer a request.
  A place's own part is credited by the rubric through what the field and the count record of its member: the steps of
  a colleague's kinds they took (`steps` by place) and a count they took after the incision, not repeating late a
  colleague's that had settled it (the count's `by`). Neither reads a read-back, how soon a request was answered or
  what a step was for (a traction held on the wrong structure is a traction), the steps the join applied are tallied
  for nobody (the team's before the learner joined), and an item of only an upper bound (`lte`) is met by doing
  nothing — save the operator's own camera work in the camera holder's place, which stands for the camera requests the
  stand-in gave up and did itself.
- **The stand-in surgeon follows the reference path.** It does not reason about the anatomy (places are offered with
  the base anatomy only): it never changes its plan, chooses a bail-out of its own or calls for help, and its answer to a
  complication is to say the injury aloud and to suction — a major bleed is beyond it, and after three refusals of one
  step it waits for the learner's word (a refusal it cannot see coming, a hook's, meets it there). A request it gives up
  waiting for it does itself (never a pass) — one to the learner's place runs out only on rounds the learner takes
  themselves (`team step`): the browser's clock, a `team run` and the run after each of their ops hold while it is
  theirs to answer (§4.5) —, and an assist port's traction it hands on before it is pulled. It closes only on a settled
  count and, scrubbed, never fetches the RF wand itself: it asks the team for the count or a scan (§4.5, 9.); with
  nothing in the team to settle it — an escalated count in a room without a device that scans — it stops and says an
  X-ray is needed before the patient leaves, and nobody in the team orders or takes one. Before the safety pause and
  any step on tissue it puts the reference's instrument back into a traction's port at most three times and pulls a
  traction of the reference's again at most twice; past that, with nobody giving it back, it stops rather than take
  the step without the view. A reference step the reference gives a colleague it asks of them; one no request about
  the field names (a colleague's suction) is passed over, done by nobody, and a hand-over of the reference's nobody
  may take leaves the port the stand-in's. It reads the gas from the tower only when the tower offers the step in the
  state it is in, and sees a gas fault on the staff's own round (the record follows the room then).
- **Only the duties above have policies.** `anaesthesia` is declared only (an anaesthetist asked for something of the
  field declines). The assistants and the scrub nurse act in the field only when asked — by the learner (`team ask`) or
  by the stand-in surgeon. Relief colleagues are reached "by phone"; nobody walks to fetch an instrument from another
  room.
- The **benchmark measures the reference policies** (it must stay at 100 %), in observer mode — without a place, or by
  place (`--seat`: the place's own policy and the stand-in's operation to its close). Scoring a place's own obligations
  in the benchmark (read-backs answered, traction held, the camera's latency) and measuring an agent or a learner in a
  team member's place are future work (a case's rubric by place credits the place's own steps and count, above).
- Not reviewed by perioperative nurses. The check-back follows TeamSTEPPS and the count follows AORN / WHO practice
  in outline, not any institution's policy.
