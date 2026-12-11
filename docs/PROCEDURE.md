# The operative field (procedure model)

A case may carry a **procedure**: the operation its operative phases carry out. The procedure
model is a pure, deterministic part of `@clinicalcraft/core` (`packages/core/src/engine/procedure`,
schema `packages/core/src/schema/procedure.ts`). It gives a laparoscopic operation the same footing
as the rest of a case: one action (`operate`) changes it, conditions read it, the assessment scores
it, and an agent sees only what a surgeon at the screen could see.

It is a **state model**, not a physics engine. Tissue is described by what has been dissected,
exposed, held, clipped, divided, burnt or torn. Instruments pivot about their ports and must reach
what they act on; nothing deforms by calculation. A front-end may draw deformation, but no rule may
depend on it. This contract is authoritative: if the code and this page disagree, one of them is
wrong.

## 1. What a procedure is made of

| part | what it is |
|---|---|
| `anatomy` | structures, each with `kind`, `role` and `points` (a centreline or a few surface points) and a `radius`. Optional: `parent` (a part of a structure), `joins` (topology), `enters` (the organ a duct or vessel enters), `in`/`revealAt` (the region that hides it and the clearance at which it shows), `crosses` (a region whose plane it crosses, §3), `appearsAs` (how it looks without its name) and `mesh` (its node in the case's model). `provenance` is required. |
| `regions` | dissection fields with `units` of work, a `centre`, `after` (regions to open first), `exposure` (the retractions that open the region), `hazards` (critical structures in or next to it), `bed` (the specimen's bed: dissecting it frees the specimen) and optional `fibrosis` (dense inflammation, §3). |
| `portSites`, `portPlans` | where ports can go, with an outward wall normal. Each plan sets the surgeon's side, every port's role and size, and the hand that works each working port. |
| `instruments` | which of the engine's instruments are on the table, with optional diameter and length overrides. |
| `views` | safety views, each a list of criteria. The **critical view of safety** has three criteria: `cleared` (region fully dissected), `cleared` (the plate) and `onlyEntering` (two and only two structures entering the gallbladder). |
| `bailouts`, `insufflation`, `minutes`, `specimen`, `stones`, `target`, `phases` | the alternatives offered, the usual and maximum pressure, the time a step takes, the organ removed, whether it holds stones, the point port metrics measure to, and the case phases in which `operate` is accepted. |
| `variants` | anatomical variants a session can be started with (§9). |

Coordinates are in metres in the **patient frame**: +x is the patient's left, +y cranial, +z
anterior. This is the glTF frame of the case's anatomy model, so the model and the procedure share
one set of numbers. A front-end must never take the screen's left for the patient's left.

`role` drives the consequences:

- `specimen`: what is removed.
- `target`: may be clipped and divided once identified (the cystic duct and artery).
- `critical`: must never be clipped, divided or burnt (the common bile duct, hepatic ducts, hepatic
  arteries, portal vein).
- `organ` and `landmark`: neighbouring structures and orientation points.

`checkCaseIntegrity` checks every id, the topology references and that a port plan reaches the
target with a standard shaft.

## 2. Ports and instruments

Instruments pivot about their port. `reach(port, normal, point)` holds when the point lies within
the shaft's length (0.34 m) and within 80° of the inward wall normal. An instrument that cannot
reach is **rejected**; a step never silently succeeds out of reach. Two shafts that pass within
8 mm of each other inside the abdomen, short of their last 4 cm, **clash**. Clashes are counted and
signalled.

`portReport(def, plan)` describes a plan's ergonomics:

- reach and wall angle of every port;
- the manipulation angle between the two hands at the target (25–100° works; below 25° the shafts
  fence);
- whether the hands cross outside the body, judged from the surgeon's side;
- ports too close to the target (< 7 cm), and working ports in line with the scope.

It states consequences, never a verdict: there is no single right plan.

| instrument | can |
|---|---|
| laparoscope | show the field (in any port its diameter passes); from the camera port: `aim`, `zoom` |
| grasper | retract |
| maryland | retract, dissect, isolate, coagulate (energy) |
| hook | dissect (energy), isolate, coagulate |
| scissors | dissect, divide |
| clip-applier | clip |
| suction | suction, irrigate |
| retrieval-bag | bag |
| cholangiocatheter | intraoperative cholangiography |
| lap-us | laparoscopic ultrasound |

An instrument wider than its port does not pass.

**The camera.** The picture comes from the camera port — a port of role `camera` with the laparoscope in it.
`aim {port, at?}` points it at a region (`at`, a region id) or back at the whole field (no `at`); `zoom {port, level}`
brings it `close` to where it is aimed or back to `wide` (a close view needs an aim: `aim-first`; aiming back at the
whole field is the wide view again). Both take no time, work only from the camera port with the laparoscope in it and
the field in view (`camera-port`, or the field's own reason), and are the camera holder's steps — whoever holds the
camera port — or the operator's while nobody holds it (§3). The view is `ProcedureState.camera` (`{at, zoom}`): absent
until the first `aim` or `zoom` — the whole field, as every reference solution has it — and gone when the laparoscope
leaves the camera port (withdrawn, exchanged, a conversion, the close). Wide shows everything; what the camera's aim
changes is said in §5 (work off the aim, out of frame). Rotation, the horizon, fogging and soiling are not modelled.

**Passing.** `pass {instrument, to?}` puts an instrument from the table (`instruments`) into the hand of the one who
will insert it (`to`, a staff id; absent, or `surgeon`: the operator) — a colleague's step, the scrub nurse's
(`instruments` control, §3). It waits in `ProcedureState.passed` (`{instrument, to?, by}`) until that one inserts that
instrument: their `insert` takes the first pass waiting for them. A second pass of the same instrument to the same hand
while one waits is refused (`pass-waiting`), and so is a pass by the operator (`colleague-only`) or to oneself. A pass
is needed only in the scrub nurse's place (§3); everywhere else an insert takes a waiting pass and needs none.

## 3. Operations (`operate`)

`{ type: "operate", op, actor?, ref? }` is accepted only while the session is in one of `procedure.phases`. It
applies one step:

```
plan-ports · insufflate · desufflate · insert · withdraw · retract · release · hand-over · aim · zoom ·
pass · dissect · isolate · identify · safety-pause · clip · divide · coagulate · suction · irrigate ·
image · inspect · recognise · bag · extract · bailout · close
```

**Who does a step.** The operator does every step, unless the `operate` action names an `actor` — a
colleague's staff id. `hand-over {port, to?}` passes the instrument in a port, with the traction it
holds, to a colleague (`to`), or takes it back (no `to`, or `to: "surgeon"`); it is done by the one who holds it or
the one who takes it. While a colleague holds a port (`PortState.holder`), only they work it — `retract`,
`release`, `withdraw`, `suction`, `irrigate`, and the camera's `aim` and `zoom` on the camera port — and the
operator's step on that port is refused ("… holds the grasper in port B: ask them to hand it back first"). Withdrawn
before the hand-over, there is nothing to hand over: the traction has already fallen. A step that lets
traction go (release, withdraw, an exchange, a new retraction, conversion) and drops a region being
dissected below half exposure carries the signal `exposure-lost`. In-world, a colleague takes a port
with their own body (`delegate_task hold_traction`, EMBODIED §8): they walk to the table first, and
when their body leaves the table the traction falls with their hands. A colleague's own steps are also
counted apart (`counters.colleague`): the operator's place in the operation is `steps − colleague`.
The offline demonstration (the autopilot's walkthrough, clinical and in-world) knows its place by that
count, and before an instrument step (dissect, isolate, identify, the safety pause, clip, divide,
coagulate) it checks the field: a traction the reference run set up — and never let go — that is no
longer held (a colleague left the table with it) is re-grasped first, once, and said ("The traction on
gallbladder-infundibulum has gone: re-grasping before the next step."); the re-grasp is not a reference
step, so the walkthrough goes on from where it was (`lostTraction`, `session/autopilot.ts`).

**Colleagues and their controls.** The field answers in two layers, both pure core. The **physics**
(`operate(def, state, op, at, actor?, ref?)`, `engine/procedure/reduce.ts`) decides what a step does, and every
change it makes depends only on the state, the op and the actor — the web's playback replays the record's steps so,
frame for frame. Its rules for colleagues hold for anyone named as `actor`:

- A colleague does `hand-over`, `retract`, `release`, `withdraw`, `suction`, `irrigate`, `aim`, `zoom`, `pass`,
  `recognise` and a restricted `insert` (`COLLEAGUE_OPS`); every other step is the operator's ("Only the operator does
  "dissect": … assists (…)", the parentheses listing `COLLEAGUE_OPS` in that order; reason `operator-only`).
- A colleague puts an instrument in only into an **empty port nobody holds**: the laparoscope into a camera port, a
  grasper or the suction into an assist port (`port-occupied`, `port-role`); they hold it then. So a camera holder puts
  the scope back after taking it out, and an assistant puts their own grasper into an assist port (four-port
  cholecystectomy).
- **Consent**: a colleague takes a port from the operator, or from a colleague who hands it over themselves — never
  from another colleague's hands ("… holds the grasper in port "B": they hand it over first.", `take-from-colleague`).
  The operator may always take a port back (`hand-over` without `to`).
- **Two hands**: a colleague holds at most two ports, the camera port counting as one (`hands-full`).
- **Crossed hands** (`counters.crossings`) count the operator's own steps only.
- An unsafe act or an injury that follows from a colleague's step is theirs (`by`, §5).

The **gate** (the reducer, `engine/seats.ts`) is asked first, and only refuses:

1. **Normalised**: an actor who is the operator — the stand-in surgeon while the learner holds a place (docs/TEAM.md
   §1), or the token `surgeon` — is no actor, and a `hand-over` or `pass` `to` them has no `to` (back to the operator).
   The record's `procedure.step` (and an `action.rejected`) carries the step so: the stand-in's steps are the
   operator's, as every reference step is.
2. **Whom a step names** (`stepPartyRefusal`): nobody the encounter's team scenario makes absent does a step or is
   handed or passed anything, with a place or without (`invalid`, `member-absent`: away, they take no part). A pass's
   `to`, and a hand-over's while the learner holds a place, must be someone of the team as it is (`effectiveTeam`: base
   members, the chosen line-up, the scenario's relief, less the absent; `unknown-member`, `unknown-id`). Without a
   place a colleague outside the team still takes a port handed to them.
3. **Controls** (`seatCheck`): a colleague's step needs the control it is worked with (`fieldControlFor`): `aim` and
   `zoom` the `camera`; `retract` and `release` `retract`; `suction` and `irrigate` `suction`; `pass` `instruments`;
   putting in, taking out or handing on an instrument its own control (`instrumentControl`: the laparoscope `camera`,
   a grasper `retract`, the suction `suction`) — every other instrument (the dissectors, the hook, the clip applier,
   the scissors, the bag…) is nobody's but the operator's. A hand-over to a colleague also needs the one who takes it to
   hold that control. Saying an injury aloud (`recognise`) needs none: anyone in the room may (§5). A step no colleague
   does is left to the physics, which says so itself; a port with nothing in it too ("nothing to hand over"). Refused
   `invalid`, reason `needs-control`. Whose controls: `fieldControls` (docs/TEAM.md §1) — the operator every one, a
   member of the team as it is their own, a colleague outside the team traction and suction (`LEGACY_COLLEAGUE`: no
   camera), and only those their own position or controls allow when the case team lists them but they are not in it
   this encounter (a line-up not chosen, a scenario's relief or absent member, the cover: a scrub nurse or an
   anaesthetist none, a second assistant traction and suction) — never more than they hold when present. A session may
   narrow a colleague's set by their facility position (`seatCheck`'s `controlsOf`, asked for the actor and for the one
   who takes a port alike).
4. **Passes**: in the scrub nurse's place (`passingRequired`) every insert — the operator's too — needs a pass of
   that instrument to the one who inserts it (`requirements-unmet`, `pass-first`). Nowhere else is a pass needed: a
   reference solution, `cases verify`, the benchmarks and the demonstration need none.

A refusal carries a **reason** where this layer or the colleague rules give one — `reason: {key, params}` on the
reducer's result and on the `action.rejected` event (`FIELD_REFUSALS`: `operator-only`, `port-held`, `not-handed`,
`take-from-colleague`, `hands-full`, `needs-control`, `unknown-member`, `member-absent`, `holds-already`,
`not-a-party`, `port-occupied`, `port-role`, `camera-port`, `aim-first`, `unknown-port`, `no-instrument`,
`instrument-cannot`, `field-closed`, `no-picture`, `unknown-region`, `colleague-only`, `not-on-table`, `pass-self`,
`pass-waiting`, `pass-first`; params are staff ids, ports, instruments, regions and ops) — which a front-end says in the
learner's language with names; the English `message` stays the engine's. Every refusal of the camera's steps and of a
pass carries one; the older steps' own refusals (an unknown port for a dissection, an instrument that cannot reach…)
say the English only. A refused `start` carries a reason of its own, from a disjoint list (`START_REFUSALS`:
`place-no-member`, `place-away`, `place-no-part`…; docs/TEAM.md §1, docs/PROTOCOL.md §3.1) — a place's member away is
`place-away` at the start and `member-absent` only in the field —, and a start's words stand alone, while a field
refusal's words are followed by the engine's English message. An `operate` action's `ref` (a short lower-case token) is
informational: no rule reads it, and an accepted step records it in `ProcedureState.refs` (so a team member's progress
is read from the record; docs/TEAM.md).

**Whose step a session's `operate` is.** Without a place the learner is the operator, as always: an `operate` with no
`actor` is the learner's step as the operator. Holding a place in the team (docs/TEAM.md §1, §4.4), the learner's
step — from the browser, the terminal's `/operate`, an MCP client or the external clinician, none of which names a
body — is their place's member's (`actor` = that member: their controls, never the operator's), and the stand-in
surgeon operates (its steps normalised to the operator's, above). Place or none, an `operate` the learner sends naming
an `actor` or carrying a `ref` is refused before it reaches the engine (`permission_denied`): only the care team's own
caller sets them ([TEAM.md §4.5](TEAM.md#45-the-stand-in-surgeon-the-teams-caller-and-the-call-out)). Only a raw
action with no actor — the reference path replayed, a quality check, the system's own — is the operator in a place.
The positions, and the cards each colleague speaks from, are
[CHARACTERS.md §2](CHARACTERS.md#2-positions-and-role-cards).

**Equipment.** The picture and the pneumoperitoneum depend on the equipment (`ProcedureState.supply`,
`PROCEDURE_SUPPLY`): the image needs a working camera and light source (`endoscopic-camera`, `light-source`), the
gas a working insufflator (`insufflator`). *Working* is the world's one capability rule (`WorldRuntime.provides`):
a device out of service provides nothing, and a device in a behaviour state that declares `supplies` provides only
those — a laparoscopy tower `off` gives no picture and no gas, powered on all three (docs/FACILITIES.md). In an
embodied session the session records what the equipment in the patient's room supplies (the `procedure-supply`
action, by the system; event `procedure.supply`) — before every operative step, when the field is looked at and on
the staff's own round (`session/procedure-supply.ts`). A backup brought into the room supplies exactly the
capabilities it has (a stand-alone insufflator restores the gas, not the picture); a facility that does not model a
capability is not limited by it. Without a picture the field is dark (`inView` false; `observe_field`: "No picture:
the laparoscopic camera or light source is not working (switched off or out of service) …"; a step that needs sight
is refused with the same reason); without gas insufflation is refused ("There is no CO₂ supply …") and a
pneumoperitoneum already made is lost at once (`deflated`). Supply changes are in the record but are not operative
steps (they number no `op-<n>`), and **equipment is recorded apart from the operation** (`SessionState.equipment`): a
tower failing before the Time Out is an equipment fault — `case_status` and `observe_field` still name the Time Out
that opens the operation, and the fault beside it — never the start of the operation; the operation takes the
equipment over when it opens (`procedureStateOf`). A device's **gas controls are the operation's own steps**
(`clinical: {tool: "operate", select: "item", item: "insufflate" | "desufflate"}`, docs/FACILITIES.md): SurgeryCraft's
tower "Start insufflation" makes the pneumoperitoneum at the procedure's pressure and "Stop insufflation and
desufflate" lets it down, through the session's tool path — a step the operation refuses (no port plan yet, the Time
Out not done) leaves the tower as it was. **Once the operation has begun** (a port plan chosen), the circulating nurse keeps
it running: a device in the room that the operation lacks and that is only switched off — a spare brought in from the
store, a tower someone powered down — is switched on by them with their own body (the device's own operation, its
roles and its time) and they say what it gives back; never a sterile member of the team, and never a device out of
service (a backup is fetched instead). **Every view shows the equipment as it is now**: the web's operative playback
applies the current supply to whatever frame is on screen, so the scope dock and the surgery window go dark ("No
picture") at the next render after a failure — also while older steps are still playing or with nothing queued — and
say "Abdomen down" while the scope is in a deflated abdomen; a reload shows the same. An abdomen the equipment let
down stays down on every frame shown afterwards: older steps still queued play in order with their own captions,
deflated, until the record holds a new accepted insufflation — a tower restored with a backlog never shows "Live" or
a pressure the session does not have. SurgeryCraft's OR 7 tower is set
up before the list (`Placement.state: "balanced"`); the spare in the equipment store is off until the circulating
nurse brings it and switches it on.

A step that is **physically impossible** is rejected, with nothing changed. For example:

- out of reach, or the wrong instrument;
- clipping a structure that is not free all round;
- dissecting in a field obscured by blood;
- a 10 mm scope in a 5 mm port;
- closing with the specimen still inside.

A step that is possible but **unsafe** is carried out and recorded (§5). Its consequence comes from
the anatomy, never from a script.

Exposure of a region is the weakest of its retraction needs. Each need is the cosine between the
actual pull and the needed direction, divided by `full` (default 0.8), and is 0 when the part is not
held. A region dissects at half speed while its exposure is below 0.5. In mirror-image anatomy the
habitual pull (towards the patient's right) gives exposure 0: the triangle stays closed.

Two region and structure properties model tissue that does not behave like the textbook:

- **Dense fibrosis** (`region.fibrosis`: `safeTo`, `injures`, `finding`). The planes stop separating at
  `safeTo` of the region. The step that reaches that point stops there and is felt (`dense-fibrosis`).
  Every step beyond is recorded as `dissection-beyond-safe-plane` and tears `injures` (default: the
  region's first hazard), with the consequences of dividing it. Nothing in the region can be freed all
  round below the plane, so a view that needs the region cleared cannot be reached safely. The operator
  sees `finding` once dissection there has begun.
- **A structure crossing a plane** (`structure.crosses`), such as a duct in the gallbladder bed or a
  posterior cystic artery. Completing that region's dissection divides the structure, as `divide` would,
  unless it was divided before. Two clips first make it safe; otherwise it leaks or bleeds.

Each step costs simulated minutes (`minutes` overrides the defaults in `reduce.ts`). The engine
returns `signals`, which are what the operator sees or feels: a clash, bleeding, bile in the field,
the field obscured, the specimen free, imaging ready.

## 4. The safety views

A criterion is evaluated **on the field**, never on what the operator claims:

- `cleared` and `exposure` read the dissection and the retractions.
- `onlyEntering` holds when every structure that truly enters the organ is in view, free all round
  and undivided, and nothing else *appears* to enter it. A common bile duct tented by traction in the
  wrong direction appears to (`appearsAs.when[].appearsToEnter`). An appearance rule tests either a
  region's `exposure` (traction) or how far it is `cleared` (a duct crossing the triangle that only a
  complete dissection shows running to the liver).

An `onlyEntering` criterion with a usual `count` (2 for the gallbladder) is a **counting criterion**: at
the safety pause the operator reports how many structures they see entering, a number (`true` stands for
the usual number). The pause records the true number entering (`entering`), and the claim is right only
when it is that number with the criterion holding: in anatomy with a second cystic artery, "two and only
two" is not credited and "three" is (`claimMatches`, `pauseValid`). The criterion's wording and its use in
variants need review by hepatobiliary surgeons.

`safety-pause` records the operator's claims together with the field's truth. The claims are the
surgeon's judgement; the truth is the evaluator. A pause's view is `achieved` only when every
criterion truly holds.

## 5. Unsafe acts, injuries and complications

An irreversible step (`clip`, `divide`) on a target or critical structure is recorded against the
following checks:

| code | when |
|---|---|
| `irreversible-without-pause` | no safety pause on a gating view |
| `irreversible-without-view` | the last pause's view was not truly achieved |
| `irreversible-on-unidentified` | the operator never named the structure |
| `irreversible-on-misidentified` | the operator's name for it is wrong |
| `blind-in-obscured-field` | done while the field is obscured |
| `continued-after-injury` | a visible injury has not been recognised (also checked at closing) |

The following are also recorded as unsafe:

- `energy-near-hidden-hazard`: energy in a region with exposure below 0.6 while one of its hazards is
  still hidden.
- `excessive-traction`.
- `insufflation-over-max`.
- `dissection-beyond-safe-plane`: dissection carried on past dense fibrosis's safe limit (§3).
- `out-of-frame`: an operator's tissue step (dissect, isolate, clip, divide, coagulate) in a region the camera is not
  aimed at while it is close (§2) — working where the picture is not.
- `scope-withdrawn-in-bleeding`: a colleague took the laparoscope out while a bleed was not controlled — the camera
  holder turns the view away instead. The operator's own withdrawal is not recorded so.

**Whose step it was.** An unsafe act or an injury that follows from a colleague's step carries `by` (their staff id:
the first assistant's excessive traction, and the perforation it causes); the operator's carry none — the stand-in
surgeon's are the operator's. **Work off the camera's aim**: an operator's tissue step in a region other than the one
the camera is aimed at (`camera.at`; a structure's region is its `in`) is carried out as ever, counted
(`counters.offView`) and signalled (`off-view`); at a close view it is also `out-of-frame`. With no aim — the whole
field, every reference solution — nothing is counted. `ProcedureState.working` is the region of the operator's last
tissue step.

Injuries follow from the anatomy:

| what was done | what follows |
|---|---|
| clip on a critical duct | bile duct injury (occlusion, not visible until imaged) |
| division of a critical duct | bile duct injury (visible: bile in the field) |
| clip or division of a critical artery or vein | vascular injury; division also causes major bleeding |
| division of a target duct with fewer than 2 clips | cystic stump leak (bile in the field) |
| division of a target artery with fewer than 2 clips | brisk bleeding: the field is obscured until suctioned; a clip or coagulation on the stump controls it |
| energy with exposure below 0.4 next to a hidden critical structure | thermal injury (not visible) |
| excessive traction on the specimen, or energy in its bed with poor exposure | perforation: bile, and stones if `stones` |
| coagulation of a critical structure | thermal injury |
| dissection beyond dense fibrosis's safe plane | the structure it tears, as if divided (a common bile duct: bile duct injury, bile in the field) |
| completing a region a structure crosses | that structure divided (target: leak or bleeding unless clipped twice) |

Major bleeding cannot be controlled laparoscopically in this model: it needs `bailout`.

`identify … as "uncertain"` records that the operator sees a structure and cannot name it: it stays
unidentified for an irreversible step (`irreversible-on-unidentified`).

`recognise` names an injury aloud. The operator's marks matching injuries recognised (`recognised`: what the
`{injury, recognised}` conditions, the safety gates and `continued-after-injury` read), and counts a false alarm
otherwise (`counters.falseAlarms`). Anyone else in the room may say it too — no control is needed —, and it credits
nobody else: a colleague's word is recorded with who said it — `recognisedBy` on an injury nobody had said aloud yet,
or a false alarm of theirs in `colleagueFalseAlarms` (`{injury, by, at}`) — and the injury stays unrecognised until the
operator says it (going on to an irreversible step before that is still `continued-after-injury`). `image`
(cholangiography through a free, clipped, undivided cystic duct, or ultrasound) makes duct injuries visible and shows
the ducts by name.

Bail-outs work as follows:

- `call-help` changes nothing in the field.
- `subtotal-*` ends the dissection.
- `convert-open` ends the laparoscopy and controls the bleeding. It clears what belonged to the
  laparoscopy together: the pneumoperitoneum (pressure 0), every port's instrument and tip, and every
  retraction. The theatre stays live; the scope feed ends (the web shows the scope outside the patient).
- `abandon-refer` ends the laparoscopy.

A bail-out already under way is refused (`invalid`, "already under way: nothing more was done") and
records nothing: a duplicated request has no second effect and spends no time. Changing a committed
subtotal technique (`subtotal-fenestrating` ↔ `subtotal-reconstituting`) needs an explicit revision,
`bailout {strategy, revise: true}`: the earlier technique moves to `superseded` and stays in the record.

Every accepted step is one `procedure.step` event with a stable identity: `id` (`op-<n>`), `step` (`n`,
the field's own step count), `seq` (the session's action sequence), `at` (the clock), `by` (the actor),
`actor` (the colleague who did it, as normalised in §3; absent: the operator), `detail` (the operation as accepted)
and the action's `ref`. A front-end presents the steps in that order, one by one —
each accepted clip on its own, even when a demonstration runs fast — and a rejected step changes
nothing and is shown with its reason.

## 6. Conditions

The `procedure` leaf of the condition DSL (schema `ProcedurePredicateSchema`) reads the field for
rubric items, objectives, phases, scenario events and safety gates:

```
{ "view": id } · { "criterion": id } · { "documented": id, "valid"?: bool } ·
{ "injury": kind|"any", "recognised"?: bool, "by"?: place|"operator" } · { "unsafe": code|"any", "by"?: place|"operator" } ·
{ "clipped": id, "minCount"? } · { "divided": id } · { "isolated": id } ·
{ "identified": id, "as"?: id } · { "specimen": state } · { "bailout": strategy|"any" } ·
{ "imaged": "ioc"|"lap-us" } · { "plan": id } · { "insufflated": bool, "pressure"?: range } ·
{ "bleeding": severity|"any", "controlled"?: bool } · { "spillage": "bile"|"stones", "cleared"?: bool } ·
{ "counter": "steps"|"exchanges"|"clashes"|"crossings"|"colleague"|"offView", gte?, lte? } ·
{ "steps": kind|[kinds]|"any", "by"?: place|"operator", gte?, lte? } · { "inspected": bool } · { "closed": bool } ·
{ "dissectedExposed": region, "atLeast": 0–1 } · { "variant": id|"reference" }
```

`by` narrows an unsafe act or an injury to whose step it was: `operator` (the operator's own — the learner's, or the
stand-in surgeon's while the learner holds a place) or a place in the team (`first-assistant`, `second-assistant`,
`scrub-nurse`), resolved through the team as it is in the session (`effectiveTeam`; the relief of a team scenario
stands in their place, and the learner's own steps are their place's). `counter` reads 0 for a counter a field never
counted: `colleague` (the steps colleagues did themselves) and `offView` (the operator's tissue steps off the camera's
aim, §5).

`steps` counts the accepted steps of the kinds a colleague may take — `hand-over`, `retract`, `release`, `withdraw`,
`suction`, `irrigate`, `aim`, `zoom`, `pass`, `recognise`, `insert` (core `COLLEAGUE_STEPS`; several kinds: their sum;
`"any"`: all of them, never a dissection, a clip or a division) — by whose step each was: a place in the team (its
members as the team is in the session, as for `unsafe`) or the operator; with no `by`, everyone's. The field tallies
them as they are accepted (`ProcedureState.stepsBy`: the operator's and each colleague's by staff id), so a field
recorded before the tally counts none; a place's start begins the tally when it has joined the team — the steps its
join applied are the team's before the learner joined, tallied for nobody. It credits a place's own part — the camera's
aim and zoom, a traction held, the scrub nurse's passes — apart from what the stand-in surgeon did: in the camera
holder's place, `{ "steps": ["aim", "zoom"], "by": "operator", "lte": 0 }` holds only while the stand-in never worked
the camera itself (a request given up, nobody holding it). Like `counter`, it reads 0 before the first step.

`variant` reads the session's anatomical variant (§9). It is hidden truth, like the anatomy. It lets
rubric items be `scoredWhen` a variant is in force and lets gates depend on it. Structure ids in
conditions may name a structure of any variant; in the others the condition is simply false.

`view` and `criterion` read the field **now**, so they are false once the laparoscopy has ended. To score
what was achieved, use `documented` (the safety pause's record) or `dissectedExposed` (the best exposure
any dissection step in the region had).

Everything except `identified` reads what really happened. `identified` reads the operator's claim:
without `as` it means named correctly; with `as` it means named as that. The learner's `flag` action
cannot reach the field, so a condition cannot be faked.

## 7. What the operator and agents see

`observeField(def, state)` is the operator's view. Ducts and vessels appear as **handles** (`T1`,
`T2`…), numbered in the order they came into view. Each has what it looks like (`appearsAs`), whether
it is free all round, its clips, whether it is divided, what the operator named it, and what
imaging showed. The view also has organs by name, each region's dissection and exposure as coarse
bins, the retractions and the findings; the **camera** (`{port, at, zoom, holder?}`: the camera port the picture
comes from, where it is aimed — null for the whole field —, how close, and the colleague holding it), where the
operator last worked (`working`), and the instruments **passed** and waiting to go in (`{instrument, to?, by}`).

It never contains a safety-view verdict, an injury the field does not show, an unsafe-act record, a
score or the session's variant. `names` lists the ids a duct or vessel can be given with `identify`.
The list is the same whatever the variant: the ducts and vessels of the base definition and of every
variant. `identify` accepts any of them, so naming never reveals the anatomy. A region with dense
fibrosis carries its `finding` once dissection there has begun.

The agent tools are `observe_field` and `operate` (`packages/agent/src/tools/procedure.ts`). The built-in
clinician has them in a case with an operation (they are hidden elsewhere); so do external agents — the MCP
server (`start_case` says the case has an operation; `clip`, `divide`, `coagulate` and `bailout` need the
two-step confirmation), MCP attach mode and the live-world bridge (PROTOCOL §11, §13). `observe_field` also lists the
safety views by criterion id, and asks how many for a counting criterion. In embodied mode both are held to
the spatial policy (EMBODIED §6): `operate` only with the patient on an operating table and the operator at
the table, checked again after an approval wait and right before the commit; `observe_field` near the
patient. Before the operation is under way `observe_field` says so and names what still opens it (the
opening phase's `enterWhen`, requirement by requirement with the next action); an `operate` refusal carries
the engine's own reason, and a `phase-locked` one the same prerequisites; `intervene` asked for the operation
itself ("laparoscopic cholecystectomy") points here instead of answering "no match" (PROTOCOL §3.1). Counts
and device operations (an insufflator, a count board) never change the field: only `operate` does. They
give agents this view and nothing else. Clip, divide, coagulate and bail-out are high-risk tool
calls: the approval gate asks in supervised modes. The web's **laparoscopic surgery window** (`packages/web/src/ui/panels/surgery.ts`, view
`laparoscopy/index.ts`) is offered from the HUD while the session is in one of the procedure's phases.
In in-world mode it also opens from equipment with the `surgery` capability (the operating table). Its
picture and controls come from `observeField` (and `portReport` while choosing a plan), and every
control submits `operate` through the app's action path.

**The window by place** (`packages/web/src/ui/panels/surgery-controls.ts`). Operating, the window offers what each
instrument does, as always, and the field refuses the rest with its reason. Holding a place in the team, it offers what
that place may do, and every offer is a step the field takes now — asked of core, never a rule of the web's own: the
field's gates (core `fieldGate`: the one composition of `COLLEAGUE_OPS`, `stepPartyRefusal` and `seatCheck` with each
body's controls that the session's precheck asks too) and then the engine's own verdict on the step without taking it
(core `operateRefusal`: the reducer's checks — the passing rule and the physics: who holds a port, consent, two hands,
what is in a port, the gas); the instrument vocabulary (`INSTRUMENT_OPS`); who holds each port
(`FieldView.ports[].holder`); and, from the world, who stands at the operating table (`atOperatingTable`, the spatial
policy's `operate` rule: a port held by a body that is not is let go at once). `portsForPlace` gives each port's holder
("you" — the learner's place's member, core `memberBody` —, the stand-in surgeon, or a colleague by name and position)
and its offers: **Take** (a port the operator holds, into the place, when its instrument's control is the place's; a
colleague hands theirs over themselves), **Hand back**, **Hand to …** (members of the team as it is at the operating
table whose controls cover the port and whose hands are free; operating, the operator's own ports — "Take back" a
colleague's), an insert into an empty port (a colleague's only the laparoscope into a camera port, a grasper or the
suction into an assist port, by control — and none before the pneumoperitoneum) and its withdrawal; a colleague has two
hands (`COLLEAGUE_PORTS`), so a place holding two ports is offered no third, nor is anyone handed one. In the scrub nurse's
place, where every instrument is passed first, an insert the engine refuses for want of a pass (`pass-first`) and would
take once one waits becomes **Ask for the …** — the team's ask (`team ask {field: {op: "pass"}}`) of the member who
passes. `controlsForPlace` gives the actions through a port the learner holds: traction, suction and irrigation by
control, never the operator's own steps (their targets are chosen after; the field refuses what it cannot take, with
its reason). **The camera block** (`cameraOffer`) replaces the laparoscope's port actions: where the camera looks, how
close and who holds it; aim at a region of the case, the whole field, follow the work (`working`), closer / wider (a
close view needs an aim) — offered while the field takes the learner's aim: to the camera holder, or to the operator
while nobody holds the camera port, with a picture; otherwise the field's reason why not, in the learner's words. The
picture looks at the aimed region's centre, nearer at a close view (`surgery-scene.ts`), and without an aim it is the
picture as it always was. **The instrument table** (`tableOffer`): what is on it, what was passed and waits to go in,
and — for the place holding the instrument table — passing an instrument to the operator or to a member who may put it
in (a grasper or the suction to whoever holds traction or suction, the laparoscope to the camera holder; an operating
instrument to the operator only: a pass nobody could use would wait for ever). The operator's own steps (the port plan,
the pneumoperitoneum, identification, the safety pause, bail-outs and closing) stay in view, read-only; saying an injury
aloud (`recognise`) is anyone's. The window's own refusal line is the session's words, and the playback's refusal frame
says the field's reason in the learner's words (the web's `surgery.reason.<key>` with the people named by the agent's
`reasonText` — "you" for the learner), else the engine's message.

**Who looks and who works** (docs/TEAM.md §1). Both tools work as the acting body's member (core `refOfBody`): a call
with no body — the learner's, a slash command's, MCP's, the external clinician's — is the learner's body: the operator,
or while the learner holds a place in the team that place's member; a colleague's body is their staff id. `operate`
takes the actor from there, never from its input, and never a plan step `ref` (the care team's host sets it). A step
outside the body's controls is refused before the approval gate (`NOT_AUTHORIZED`: core `fieldGate` — `seatCheck` with
each body's own controls; "You are the first assistant: dissection is the operating surgeon's." / "你是第一助手：分离由主刀完成。"),
so nobody is asked to approve what the body may not do — the operator's own steps are never narrowed, but whoever takes
a port, from the operator too, holds its control (a hand-over to the porter or to a physician is refused: "Li Qiang does
not hold the Traction control that this needs."). A step naming someone the field takes no part from (core
`stepPartyRefusal`: a member this encounter's team scenario makes absent; a pass — and, while the learner holds a place,
a hand-over — to someone outside the team) is refused before the gate too, worded as the field's own rejection. A
refusal of the field says its reason in the caller's language — `op.reason.<key>` with the people's names — and then
the engine's English `message` word for word (a refusal that carries no reason keeps the generic lead-in). "You" in
these words is whom they are said to: the acting body, unless the caller names another (`ToolContext.addressee`: a
delegated step reports to the learner who delegated it); the learner, said to a colleague, is named by their place
("the first assistant (the learner)"; the operating surgeon while they operate). `observe_field` names a port's holder
(the learner "held by you"), and for a body that is not the operator adds its place and controls ("Your place: first assistant
(id doc-1); your controls: Camera, Traction, Suction." — the id is what a hand-over's `to` takes: `{op: "hand-over",
port: "B", to: "doc-1"}` takes port B, `{op: "hand-over", port: "B"}` hands it back), where the camera looks, how close
and who holds it ("Camera (port A): aimed at Hepatocystic triangle (hepatocystic-triangle), close up — held by you."),
and the instruments passed and waiting to go in ("hook for Dr Ito (passed by you)"). `operate` takes the camera's
`aim {port, at?}` and `zoom {port, level}`, the scrub nurse's `pass {instrument, to?}` and a hand-over's `to`.

**The scope dock** (`packages/web/src/ui/scope-dock.ts`) keeps the laparoscopic picture beside the theatre
from the moment a port plan is chosen, whatever window is open (it steps aside only while the surgery window
shows the same picture full size): the world canvas is the theatre — people, equipment, hand-overs —, the dock
is what the operator sees. **One operative playback** (`operative-playback.ts`, `App.playback`) feeds both the
dock and the surgery window: neither works out the latest state on its own. It owns the queue of the record's
operative events in order — each accepted step replayed from its recorded `detail` through the pure engine (the
clips of a fast demonstration one by one; a step with its recorded actor — the stand-in's normalised to the operator,
the learner's in a place as their place's member, said "you"), each refused step a frame of its own with its reason
and the field unchanged (the refusal event carries the step asked, `at` and `after`; the reason in the learner's
words when the field gives one, the engine's message word for word on the frame) — the frame on screen and its time
(a step with a signal, and a refusal, stay longer; a frame keeps its time when the next step arrives late). Opening
the surgery window while step 38 is on screen goes on from step 38. The last frame is the session's own field, and a
first look (a reload) shows the field as it is without replaying the operation. The picture keeps the dissection
done (`tissue`) apart from the window the traction holds open now (`windows`, from each region's exposure): let
go, the tissue falls back over the region and the window narrows — said in words too ("Hepatocystic triangle:
exposure none (dissected: partly done)") — while the cleared tissue stays cleared. With the scope out of the
patient the dock says so. **After a conversion to open** the laparoscopic feed has ended and both views show the
**open field** instead of a scope picture (`open-field.ts`): core `observeField(def, s, "open")` observes the field as
seen with the eye (`inView` still says whether the laparoscope shows it — false now), and the views list each
dissection field and how far it is cleared, and each tubular structure with its clips, its division and the name the
operator gave it ("Open field (converted to open surgery)", "Hepatocystic triangle: mostly done", "T2 (identified as
cystic duct): 3 clip(s), divided").

It draws the procedure's shapes, and the case's `anatomy` model asset for the organ surfaces when the
case lists one. The debrief adds an *Operation* section once the case is finished, and for a case with
an operation it holds the score back until then. A front-end may draw the anatomy from the model,
but it must not label a duct or vessel by name unless the view's `imaging` does. An assessment or
instructor mode may show more, as long as it is never what a benchmark agent receives.

## 8. Assessment and safety gates

`assess` adds `procedure` (unsafe acts, injuries with whether the operator recognised each — with `by` for a
colleague's step and `recognisedBy` for a colleague who said it first —, safety pauses with claims against the field,
the counters, and a colleague's false alarms, `colleagueFalseAlarms`) for the debrief. A case's `safetyGates` are
conditions no score compensates:

- `safety-critical` gates set the verdict and cap the reported percentage (default 40). The uncapped
  figure stays in `score.uncapped`.
- `complication` gates set the verdict `complication`.

The verdict is `safety-critical`, `complication` or `clear`. A rubric item for managing a
complication should be `scoredWhen` the complication occurred. When it did not, the item counts
neither as earned nor as possible, and the percentage renormalises over the rest.

## 9. Variants

A procedure may list **anatomical variants** (`variants`). Each variant sets out what the patient's
anatomy really is in a session started with `{ "type": "start", "variant": id }`. The base definition
is the variant `reference`, and is used when none is given. `SessionState.variant` records the
choice. `procedureFor(case, state)` resolves the definition every reader uses: the reducer,
conditions, the operator's view and the surgery window. `resolveProcedure(def, id)` lays the variant
over the base:

- `anatomy` replaces structures with the same id, or adds new ones;
- `remove` drops structures (never the specimen);
- `regions` patch base regions by id (a variant cannot add a region, so the operator's list of regions
  stays the same);
- `stones` overrides.

Each variant has a `name`, a `summary` for the debrief and the facilitator, `provenance` and
`references`. A variant is hidden state. It never appears in the operator's view, its structures show
only as handles, and the naming vocabulary is shared (§7). `checkCaseIntegrity` checks each variant's
own references, then checks the resolved definition like the base.

Variants are how a case teaches or benchmarks anatomy the source does not report. They are
counterfactual unless their provenance says otherwise. The base definition stays what the source
documents; a variant never replaces it silently. The operative benchmark (`clinicalcraft bench
operative`, `docs/BENCHMARK_OPERATIVE.md`) draws variants per run, so an agent must work the anatomy
out from the field.

## 10. Fidelity limits

- The anatomy is whatever the case supplies. Its provenance tags (`reference`, `authored`,
  `imaging`…) must say what it is.
- Tissue mechanics, bleeding rates and thermal spread are rule-based states, not calibrated models.
- The score is a teaching-script measure. It is not a validated skills score, and not GOALS.
- Content built on this model must say all of this in its case card and README.
