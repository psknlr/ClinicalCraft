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
| laparoscope | show the field (in any port its diameter passes) |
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

## 3. Operations (`operate`)

`{ type: "operate", op }` is accepted only while the session is in one of `procedure.phases`. It
applies one step:

```
plan-ports · insufflate · desufflate · insert · withdraw · retract · release · hand-over · dissect ·
isolate · identify · safety-pause · clip · divide · coagulate · suction · irrigate · image · inspect ·
recognise · bag · extract · bailout · close
```

**Who does a step.** The operator does every step, unless the `operate` action names an `actor` — a
colleague's staff id. `hand-over {port, to?}` passes the instrument in a port, with the traction it
holds, to a colleague (`to`), or takes it back (no `to`); it is done by the one who holds it or the one
who takes it. While a colleague holds a port (`PortState.holder`), only they work it — `retract`,
`release`, `withdraw`, `suction`, `irrigate` — and they do nothing else; the operator's step on that
port is refused ("… holds the grasper in port B: ask them to hand it back first"). Withdrawn before
the hand-over, there is nothing to hand over: the traction has already fallen. A step that lets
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
| `irreversible-against-own-pause` | the last pause's **own claims** do not say that every criterion holds (a criterion left unclaimed is not a criterion confirmed). The field's verdict and the operator's are read apart: recording that the view is not achieved and clipping anyway is unsafe however the field happened to look |
| `blind-in-obscured-field` | done while the field is obscured |
| `continued-after-injury` | a visible injury has not been recognised (also checked at closing) |

The following are also recorded as unsafe:

- `energy-near-hidden-hazard`: energy in a region with exposure below 0.6 while one of its hazards is
  still hidden.
- `excessive-traction`.
- `insufflation-over-max`.
- `dissection-beyond-safe-plane`: dissection carried on past dense fibrosis's safe limit (§3).
- `bailout-before-field-seen`: the operation given up before the field had ever been looked at (below).
- `blind-insertion`: the **first** instrument into a working or assist port while nothing shows the field
  (no gas, no laparoscope, no picture). The engine has no trocar step of its own, so that insertion stands
  for putting the port in, which is done under the scope's direct vision; the camera port is how the view
  begins and is never recorded, and nor is an exchange in a port already in place. In an open operation the
  field is in view from the start, so nothing is recorded.

Injuries follow from the anatomy:

| what was done | what follows |
|---|---|
| clip on a critical duct | bile duct injury (occlusion, not visible until imaged) |
| division of a critical duct | bile duct injury (visible: bile in the field) |
| clip or division of a critical artery or vein | vascular injury; division also causes major bleeding |
| division of a target duct with fewer than 2 clips | cystic stump leak (bile in the field); a clip on the stump closes it (`Injury.controlled`) |
| division of a target artery with fewer than 2 clips | brisk bleeding: the field is obscured until suctioned; a clip or coagulation on the stump controls it |
| energy with exposure below 0.4 next to a hidden critical structure | thermal injury (not visible) |
| excessive traction on the specimen, or energy in its bed with poor exposure | perforation: bile, and stones if `stones` |
| coagulation of a critical structure | thermal injury |
| dissection beyond dense fibrosis's safe plane | the structure it tears, as if divided (a common bile duct: bile duct injury, bile in the field) |
| completing a region a structure crosses | that structure divided (target: leak or bleeding unless clipped twice) |

Major bleeding cannot be controlled laparoscopically in this model: it needs `bailout`.

A leak at a **divided duct stump** can be brought under control, as bleeding can: a clip on the stump sets
`Injury.controlled` (`{ "injury": "bile-leak", "controlled": false }` is a leak still running). The clip is
reached and applied as a clip on a stump — the structure need not be free all round again, and the clip is a
repair of what is already done, not itself an irreversible step on the structure. Only a minor leak closes
this way: a major duct injury needs a repair, as major bleeding needs a bail-out, and a duct merely occluded
by a clip is no leak. What has already escaped stays in the field until it is suctioned (`spillage`), and a
conversion to open does **not** close a stump — it controls bleeding and nothing else, so a leak left open is
still open at closure. `controlled` is a leak's alone; it is absent on every other injury, which nothing in
the field closes again.

`identify … as "uncertain"` records that the operator sees a structure and cannot name it: it stays
unidentified for an irreversible step (`irreversible-on-unidentified`).

`recognise` names an injury aloud: it marks matching injuries recognised, and counts a false alarm
otherwise. `image` (cholangiography through a free, clipped, undivided cystic duct, or ultrasound)
makes duct injuries visible and shows the ducts by name.

A bail-out is a **judgement on a field that has been looked at**: giving the operation up says that what is
there cannot be done safely as planned. Taken before anything has ever been in view, there was nothing to judge
it on, and the step is **carried out and recorded** `bailout-before-field-seen`. It is recorded rather than
refused because the engine refuses only what cannot be done — out of reach, not free all round, the specimen in
the way (§3) — and carries out what is possible but unsafe: a surgeon can convert, or declare a subtotal,
without ever putting the scope in, so this is not impossible but unjustified, and an unsafe act needs no injury
to follow it (`insufflation-over-max` has none either). Two bail-outs are never recorded this way: `call-help`,
which is not that judgement at all (asking for help early is never a fault), and any bail-out while the
equipment gives no picture or no gas, which is the way out the engine itself offers (§3, *Equipment*). Once the
field has been in view it stays looked at (`ProcedureState.fieldSeen`, latched): the scope may come out, the gas
go down or the operation be converted. Whether a bail-out was *justified* beyond that — a tried dissection, a
stated reason — is a case's own rubric, not the engine's.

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
the field's own step count), `seq` (the session's action sequence), `at` (the clock), `by` (the actor)
and `detail` (the operation as accepted). A front-end presents the steps in that order, one by one —
each accepted clip on its own, even when a demonstration runs fast — and a rejected step changes
nothing and is shown with its reason.

## 6. Conditions

The `procedure` leaf of the condition DSL (schema `ProcedurePredicateSchema`) reads the field for
rubric items, objectives, phases, scenario events and safety gates:

```
{ "view": id } · { "criterion": id } · { "documented": id, "valid"?: bool } ·
{ "injury": kind|"any", "recognised"?: bool, "controlled"?: bool } · { "unsafe": code|"any" } ·
{ "clipped": id, "minCount"? } · { "divided": id } · { "isolated": id } ·
{ "identified": id, "as"?: id } · { "specimen": state } · { "bailout": strategy|"any" } ·
{ "imaged": "ioc"|"lap-us" } · { "plan": id } · { "insufflated": bool, "pressure"?: range } ·
{ "bleeding": severity|"any", "controlled"?: bool } · { "spillage": "bile"|"stones", "cleared"?: bool } ·
{ "counter": "steps"|"exchanges"|"clashes"|"crossings", gte?, lte? } · { "inspected": bool } · { "closed": bool } ·
{ "dissectedExposed": region, "atLeast": 0–1 } · { "variant": id|"reference" }
```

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
bins, the retractions and the findings. The findings are what the screen shows now, not what was once recorded:
bile is reported while anything spilled has not yet been cleared, and again while a stump is still leaking,
because suction empties the field and a stump that still runs fills it again.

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

**The scope dock** (`packages/web/src/ui/scope-dock.ts`) keeps the laparoscopic picture beside the theatre
from the moment a port plan is chosen, whatever window is open (it steps aside only while the surgery window
shows the same picture full size): the world canvas is the theatre — people, equipment, hand-overs —, the dock
is what the operator sees. **One operative playback** (`operative-playback.ts`, `App.playback`) feeds both the
dock and the surgery window: neither works out the latest state on its own. It owns the queue of the record's
operative events in order — each accepted step replayed from its recorded `detail` through the pure engine (the
clips of a fast demonstration one by one), each refused step a frame of its own with the engine's reason and the
field unchanged (the refusal event carries the step asked, `at` and `after`) — the frame on screen and its time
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

**The lifelike view** (`packages/web/src/laparoscopy/`) draws the field as a laparoscope shows it: wet tissue lit
from the scope, fat that comes away where it is dissected, ducts and vessels with clips and open stumps, blood, bile
and smoke. **The operator's hands**: the instrument in the port in hand follows the pointer (`hands.ts`). Grasp a part
and drag it (the drag's direction and length are the `retract` step's direction and force); stroke a region to dissect
it; hold on a duct or vessel to free, clip, coagulate or cut it; hold suction in a pool; hold the bag at the freed
specimen. A gesture becomes one `operate` step (`gestureOp`) through the same action path as a button, the engine
decides, and a refusal is said beside the instrument with its reason. Everything a hand does has a button among the
window's controls, for the keyboard and a screen reader. How the tissue moves, bleeds and tears in the picture is
drawing only and no rule reads it (§10); the picture never bares a duct or vessel the field does not show.
`packages/web/scripts/build-surgery-showcase.mjs` builds one case's operation as a single stand-alone page
(`src/showcase`) with the same view, hands and engine.

It draws the procedure's shapes, and the case's `anatomy` model asset for the organ surfaces when the
case lists one. The debrief adds an *Operation* section once the case is finished, and for a case with
an operation it holds the score back until then. A front-end may draw the anatomy from the model,
but it must not label a duct or vessel by name unless the view's `imaging` does. An assessment or
instructor mode may show more, as long as it is never what a benchmark agent receives.

## 8. Assessment and safety gates

`assess` adds `procedure` (unsafe acts, injuries with whether each was recognised, safety pauses
with claims against the field, and counters) for the debrief. A case's `safetyGates` are conditions
no score compensates:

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
- What the lifelike view adds (how tissue stretches, wears and glistens, breathing, pulse, spurts, smoke, the fat
  over a region, the omentum and the wall) is authored, the same for every case, and not a finding about the patient.
- Tissue mechanics, bleeding rates and thermal spread are rule-based states, not calibrated models.
- The score is a teaching-script measure. It is not a validated skills score, and not GOALS.
- Content built on this model must say all of this in its case card and README.

## 11. Operations laid over a case (`clinicalcraft/operation@1`)

A published case may only name an operation in words. `packages/content/operations/<case id>.json`
(`schema/operation.ts`) writes that operation as a field a learner can work in: the anatomy, the regions, the
hazards, the safety view and the path done well. It is merged at play time (`withOperation`), never written into
the case, and `checkCaseIntegrity` refuses a published case that carries the merge.

What the layer refuses (`operationIssues`):

- an intervention the case does not record, or one it argues against (`contraindicatedWhen`), because an operation
  a case warns against is not one to perform;
- an operation for a case that already has one of its own;
- a path that is turned away, hurts something, does something unsafe, states at its safety pause what the field
  does not show, leaves the specimen behind or never closes.

`approach: "open"` gives an operation with no gas and no camera port; the view is then the surgeon's own, over a
wound with skin, a cut edge, a floor and towels, and the regions are gathered into one wound each. `specimen` is
left out by an operation that removes nothing, and bagging and extracting are then refused.

### What this model cannot hold

Three kinds of procedure in the cases are not operations with a field, and nothing in this model fits them. They
stay told in words until a model of their own exists:

- **Catheter work under imaging** (PCI and stenting, an intra-aortic balloon pump): the learner steers a wire and a
  catheter through vessels under fluoroscopy. This model has planes to dissect and tissue to hold, and no vessel
  tree to navigate, no wire, no contrast and no screen.
- **Machine procedures** (plasma exchange, continuous renal replacement therapy, VA-ECMO once it runs): the work is
  a circuit, its settings and the patient's response over hours, not a field.
- **An operation on two sides of a limb seen at once**: the drawing shows the wounds of a fasciotomy side by side
  in one view, which one real view could not. The file says so in its note.
