# The bedside worked by hand

A case's patient drawn lifelike in their bed, examined and treated with the learner's own hand: an instrument is picked
up, brought to a place on the body, pressed, tapped, held or moved there; the patient answers as the case records; every
act goes through the case engine. It is `packages/web/src/bedside/` (the picture and its controls),
`packages/core/src/schema/bedside.ts` (`clinicalcraft/bedside@1`) and one small scene file a case,
`packages/content/bedside/<case id>.json`.

## The rules

1. **Nothing new, unless it says so.** A scene adds no fact; where a report records too little to examine, typical findings may
   be laid over it from a file of their own, each marked on the screen as synthetic (below). Every sign and state names the examination finding it pictures (`from`), and
   shows only in the phases that finding belongs to. What isn't recorded isn't drawn: no invented rash, posture, sound,
   tenderness, scan or fundus picture. What can't be drawn truly is told (`inWords`).
2. **The engine decides.** The view reports which place was reached with what. `examine`, `intervene`, `ask`, `order`,
   `answer` go to the engine and only its answer is shown.
3. **Modesty.** Nobody is undressed: the chest stays under the gown, the pelvis under the sheet. A minor keeps the gown over
   the whole trunk. Genital, breast, pelvic and rectal examinations are `private`: never drawn, only told. So are
   catheters.
4. A case's text, review status and scoring are untouched by its scene.

## A scene file

| Field | Meaning |
|---|---|
| `raise` | How far the bed's back is up at first, degrees (lying flat 10–20, propped 30–45, sitting 55–66). |
| `signs[]` | Something on the skin: `kind`, `place` or `at`, `size`, `strength`, `raised` (mm), `along`, `from`. |
| `pregnant` | A pregnancy that shows: `weeks` and the `phases` it shows in. |
| `without` | A limb the case says was lost. |
| `through` | (on a sign or state) phases that lie between two of its `from` findings: it is still there, though the record doesn't repeat it. Checked. |
| `states[]` | Something about the whole patient: `what`, `amount` 0–1, `from`. |
| `exam{}` | Each finding: `tool`, `places` (all of them must be reached), and `ask`, `sound`, `response`. |
| `treat{}` | Each treatment: `act` and `places`. |
| `inWords[]` | A finding told and not drawn, and why. |

`draftBedside(case)` works one out from the words; `node scripts/bedside-scenes.mjs notes.json` writes the final files from
short notes laid over that draft, and refuses what doesn't fit the case (`bedsideIssues`). A draft is a start and is often
wrong: read every line of it against the finding.

### Notes

```json
{ "case-id": {
  "raise": 30,
  "signs": [{ "kind": "bruise", "place": "flank-right", "size": [0.6, 0.9, 0.7], "strength": 1, "from": ["skin"] }],
  "states": [["pale", 0.6, ["general"]]],
  "exam": { "legs": ["feel", ["calf-left", "calf-right"], { "response": "wince" }] },
  "treat": { "iv": ["cannula", ["elbow-crease-left"]] },
  "inWords": { "fundi": "No picture of the fundus is made up; the finding is told." } } }
```

Only what differs from the draft is written. `"sound": null` or `"response": null` takes a drafted one away. In `exam`,
the third part is needed only for `ask`, `sound` or `response`.

### Examining

- `look` a light held over the place; `feel` the hand pressing; `percuss` two taps; `listen` the stethoscope (needs
  `sound`); `torch` eyes, mouth, small things; `scope` ear or fundus; `hammer` reflexes (`jerk`, `jerk-brisk`, `jerk-weak`,
  `jerk-none`); `fork`, `pin` sensation; `move` a limb or the neck taken and moved (`stiff`, `limp`); `tape` measuring;
  `vitals` cuff, probe and thermometer in turn (places `upper-arm-right`, `fingertip-left`, `forehead`); `cuff`,
  `oximeter`, `thermometer` alone; `ask` the patient does something (needs `ask`: `raise-arms`, `raise-legs`,
  `finger-nose`, `smile`, `follow-finger`, `tongue`, `squeeze`, `sit-up`, `breathe-in`, `cough`, `count`, `walk`; the
  response may be `weak-left|right|both`, `paralysed-left|right|both`, `droop-left|right`, `unsteady`, `cannot`); `speak` consciousness, orientation,
  mood, behaviour (response `cannot` when they can't answer); `private` never drawn, also for things that are not on the
  body (a bag searched, a chart read, a growth curve).
- Two to four places are usually enough: those the finding speaks of, sound side and sick side. More is a chore.
- `response` only where the finding says it: `wince` (tender, painful), `guard` (guarding, rigid), `plantar-up|down`,
  `pupils-react|fixed|unequal`. A finding of no tenderness has no response.
- `sound`: `breath`, `breath-quiet`, `breath-none`, `breath-bronchial`, `crackles`, `wheeze`, `stridor`, `rub`, `heart`,
  `heart-irregular`, `murmur-systolic`, `murmur-diastolic`, `murmur-continuous`, `gallop`, `heart-muffled`, `bowel`,
  `bowel-quiet`, `bowel-none`, `bowel-tinkling`, `bruit`. The one that tells most when a finding has several.
- Weight, height, growth: `tape` or `ask` `walk`. A smell, a history taken from papers: `private` or `speak`, with `inWords`.

### Places

`face forehead mouth nose chin scalp neck trachea thyroid aortic pulmonary tricuspid apex sternum epigastrium umbilical
suprapubic back sacrum`, and with `-left` / `-right` (the patient's own side): `eye ear cheek jaw neck-vein supraclavicular
lung-upper lung-mid lung-base chest-side upper-belly flank lower-belly groin shoulder upper-arm elbow elbow-crease forearm
wrist hand fingertip hip thigh knee shin calf ankle foot sole toe`. The patient lies on their back: `back` and `sacrum`
can't be reached with the hand, so use `flank`, `chest-side` or `lung-base` for the back of the chest, and tell the rest.

### Signs

`bruise redness rash purpura wheals wound ulcer necrosis pigment mottling blisters scar pallor crust lump spiders yellow
puncture striae blue veins scaling`. A `lump` only raises the surface (a swelling, a node, a mass, oedema of one part); put a colour over
it with a second sign.

`size` is three half-lengths (across, along the body, front to back) in **decimetres of the body's own rest frame**, the
same for everybody whatever their size; `place` gives the centre, or `at` gives it in the same frame: +X the patient's left, +Y
towards the head, +Z the front. Some centres: mouth 0, 6.6, 1.55; eye ±0.31, 7.28, 1.36; cheek ±0.46, 6.95, 1.2; neck 0, 5.95,
0.85; thyroid 0, 5.85, 0.85; umbilicus 0, 2.0, 1.45; epigastrium 0, 2.95, 1.55; lower belly ±0.75, 1.25, 1.25; flank ±1.12, 2.1,
0.75; elbow ±3.1, 3.5, 0.2; forearm ±3.65, 2.95, 1.0; hand ±4.55, 2.05, 2.25; thigh ±1.4, −1.9, 0.75; knee ±1.6, −3.7, 0.75; shin
±1.8, −5.0, 0.55; calf ±1.8, −4.9, −0.35; ankle ±2.15, −7.2, 0.3; foot ±2.2, −7.85, 1.1. A 1 cm spot is about 0.05 half-size; a whole
forearm about 0.8 × 1.1 × 0.8; both cheeks two signs of 0.35. Depth (the third number) must reach the skin: at least 0.2.
`along` is the direction a wound, scar or stretch mark runs. `raised` in mm: a node 3–6, a goitre 8–12, a swollen calf 4–6, a
big mass 15–30. What lies under the gown or the sheet (chest, pelvis, back; a minor's belly) can't be seen: tell it.

### States

`pale flushed blue yellow sweating distended swollen-legs swollen-face in-pain breathless drowsy unconscious eyes-closed
droop-left droop-right ptosis-left ptosis-right pupils-large pupils-small pupil-left-large pupil-right-large neck-veins-full
lying-still restless red-eyes gaze-left gaze-right convulsing tremor breathing-deep ventilated thin obese`. Mild 0.3, clear 0.6, marked 0.9. `drowsy` 0.35 heavy lids,
0.9 nearly shut; `unconscious` 1. `blue` and `yellow` colour lips, nails and eyes first. A pregnancy or ascites that shows is
`distended` with its amount (term 1).

### Treating

By hand: `cannula inject infuse swallow inhale mask cannula-nose airway monitor electrodes dress press compress-chest shock
tube-nose sample needle warm cool splint wash apply`. With one long press: `call` (phoned or referred), `sign` (written,
ordered, agreed, admitted, discharged, stopped), `tell` (explained to the patient or family), `team` (an operation, a scan-guided
or specialist procedure, anything the team does while the learner directs), `raise-bed`, `lie-flat`, `turn`, `ventilator`,
`private`, `catheter`, `drain`.

- `inject` is a syringe: into a vein `forearm-right`, a muscle `thigh-right`, under the skin `lower-belly-left` (a child:
  `thigh-right`). `infuse` is a bag or a pump through the cannula. Tablets, syrups, chewed or sublingual medicines are
  `swallow` at `mouth`. Creams, dressings touched, a splint loosened, a sting scraped: `apply` or `dress` at the place.
- Regimens for home, "start", "stop", "withhold", "continue" as a plan are `sign`. A side the case names is the side used.

## Typical examinations

Some reports record almost no examination. For those, `packages/content/patterns/<case id>.json`
(`clinicalcraft/exam-patterns@1`, `packages/core/src/schema/patterns.ts`) holds the findings that usually go with the
diagnosis at that stage, age and sex, as **invented patient data written from published clinical sources**. They are not facts
of the reported patient and no clinician has reviewed them.

- The published `case.json` is never touched. `withPatterns` and `sceneWithPatterns` lay the file over the case when the app or the
  stand-alone page opens it; the command line, the server, the benchmark and an agent play the case as published.
- Every finding's id begins with `typical-`, carries `pattern` with its sources once laid over, and is shown with `PATTERN_NOTE`
  wherever its words are shown. `synthetic: true` and `clinicianReviewed: false` are fixed by the schema. They are never
  required, never scored and never counted as missed.
- **The record wins.** `fits` names what in the case a finding follows from or had to agree with; an abnormal finding needs a
  source or a `fits`. Read the case's `unknowns` too: what it says was not measured is not made up (cmcr-33632, SpO₂).
- Normal findings a learner would check belong in it as much as abnormal ones. No operation, dose, test result or treatment does.
- Children's heart and breathing rates follow Fleming et al. (Lancet 2011); a resting adult's vital signs keep to the ranges of the
  Synthea synthetic patient generator (Apache-2.0; ranges only, no record copied). A stated pulse is also the pulse heard.
- `phases` is always given. `hand` is a scene's `exam` entry; `signs`, `states` and `inWords` are as in a scene. `rate` on `hand` is a
  heart that is not the patient's own (a baby's before birth).

`patternIssues` refuses what does not fit; `packages/core/src/engine/patterns.test.ts` and the bedside tests check every file.

### Typical treatments

The same file holds `treat`: the ordinary bedside care that goes with the case at that stage, for a record that leaves the
learner almost nothing to do with their hands. A cannula, the blood for the tests the case itself orders, oxygen where the
record or the saturation calls for it, fluid for a patient who is dry and not overloaded, something for fever or pain where
nothing in the record argues against it, a blanket for a cold one.

- Same rules as the examinations: id begins with `typical-`, laid over by `withPatterns`, marked `pattern` with its sources,
  shown with `PATTERN_NOTE`, never required and never scored.
- The parts of an intervention that score or harm are **not in the schema at all**: no `critical`, no `contraindicatedWhen`,
  no `indicatedWhen`, no `harm`, no checklist, no dose to compare. The risk may only be `none` or `low`.
- `safeBecause` says, in a line, what was looked for in the record before it was offered — liver disease before paracetamol,
  heart or kidney failure before fluid — and `fits` names what in the case it follows from.
- No dose is invented for the patient: the name says the dose is the one prescribed.
- Sources are named per treatment and listed in the file: PubMed-indexed reviews and guidelines, with their DOIs.

## Marks that stay, colour that settles

A scar does not vanish because the case has moved to the next stage, and a bruise is still there a day later, fainter. Once
the record has shown such a mark, `shownNow` keeps it and takes it down a stated amount for each stage since, no further than
its floor (`HEALS`, `encounter.ts`): a scar and stretch marks stay as they are, a wound, a dead patch, a crust or a lump fade
slowly, a bruise or purpura fade away. How fast is this simulation's convention, not a measurement.

Skin colour settles rather than switches (`view.ts`): sweat and a flush in seconds, pallor over half a minute, yellow over
minutes, because bilirubin leaves the skin slowly. A view asked to keep still is drawn as it is, with no easing.

## A body that answers

A report that records no vital signs leaves the monitor dark and nothing to answer the learner. For those cases
`packages/content/body/<case id>.json` (`clinicalcraft/body-model@1`, `packages/core/src/schema/body.ts`) holds a
typical body: a baseline, what it does untreated, and what the case's own treatments do to it.

- `withBody` lays it over the case when the app or the stand-alone page opens it, as `withPatterns` does; the
  published case is never touched, and the command line, the server, the benchmark and an agent play it as published.
- **The record wins.** `from` says of every number whether it is `recorded` (the report states it; `fits` names the
  findings) or `reference` (the usual value for that age). A case with a `physiology` of its own keeps it, and an
  intervention with its own `effects` keeps those.
- The course is a trend per abnormal vital: untreated it drifts further, and once one of the case's own reference-path
  treatments is given (and no step the case marks `critical` has been taken) it comes back. A treatment answers only
  towards the usual range, and only where the vital is away from it.
- `bodyPattern` is set on the case by the merge, and `BODY_NOTE` is shown with the numbers wherever they appear: they
  are synthetic and no clinician has reviewed them.
- The rates and sizes are a teaching convention, which each file states in `pattern` and in a `teaching-model` source.
  The ranges come from Fleming et al. (Lancet 2011) for children, the Synthea generator for adults, and the AAP tables
  for a child's blood pressure.
- The drawn patient follows the same signal, not the monitor (`bodyLook`): colour, sweat, breathing and how awake they
  are change as the numbers change, whether or not anyone has attached a monitor. A recorded sign always wins where it
  is stronger. Nothing of this is a finding, and no number is shown on the body.

## By hand, step by step

`procedure()` (`packages/web/src/bedside/encounter.ts`) turns a treatment into the steps it really takes: a cannula is
cleaned, entered and secured; a tap is cleaned, numbed, aspirated and dressed; a drain adds its tube; a nasal tube is
measured, passed, listened for and taped; an airway is tilted, passed, listened for and taped; a shock is padded, then
held. Each step has its own instrument, its own place and its own words (`STEP`), the next step is offered only once the
one before it is done, and the engine receives the treatment only when the last step is finished. The steps are ordinary
technique, the same for every patient, and no clinician has reviewed them.

A step let go of part way is a slip: the patient winces, the step starts again, and the line says so and counts the try.
A press anywhere but the step's own place does nothing, so the steps cannot be taken out of order.

## Bodies, performance, sources

`scripts/people/build-human.mjs` makes `packages/web/src/bedside/human.bin` from the MakeHuman base mesh, targets and rig
(CC0 1.0; none of its program code is used): one body shaped by age, sex and weight, its skin, cloth, hair and signs worked out in
shaders. Faces and hair a case does not describe come from its id: a figure, not a likeness. A slow machine gets fewer pixels, then a
plainer picture (`laparoscopy/pace.ts`). Sounds are synthesised (`sound.ts`).

`node packages/web/scripts/build-bedside-page.mjs --groups groups.json --out page.html` makes a stand-alone page of chosen cases.

## In the app, and on its own

In the app the patient window's Examine and Treat tabs open it (`ui/panels/bedside.ts`); an act waits for the running
session's answer (`app/bedside.ts`, `actAndSettle`), so approvals, the transcript and in-world rules apply as elsewhere.
`node packages/web/scripts/build-bedside-page.mjs --groups groups.json --out page.html` builds chosen cases into one file.

## Tests

`packages/web/src/bedside/encounter.test.ts` works every case by hand without a picture, in every phase: each finding is
reached and taken by the engine, and nobody under eighteen is uncovered at the trunk. `packages/web/e2e/bedside-page.spec.ts`
does a few in a real browser, and keeps its pictures (CI artifact `e2e-shots`).
