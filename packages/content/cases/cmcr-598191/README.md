# cmcr-598191 — Fever, widespread rash and jaundice · 29-year-old woman

> **Facilitator guide — contains spoilers.** Learners open the case from the case library, where the title,
> summary, chief complaint, tags and triage note name no diagnosis. The patient (谢清和 / Xie Qinghe) is
> pseudonymous; the case is a teaching adaptation of a published case report, not medical advice.
> 导师指南，含剧透。患者为化名；本病例改编自已发表的病例报告，不构成医疗建议。
>
> **Status of the facts.** Version 1.1.0 was re-authored from the facts that version 1.0.0 extracted from the
> report. The full article was not available; no patient fact has been added or changed, and none has yet been
> checked against the full text (`extensions.sourceTextChecked: false`). The "To verify" list names what to look
> for in the source.

## Case card

| | |
|---|---|
| Case | `cmcr-598191` · v1.1.0 · CMCR additional collection (`cmcr-105`) |
| Source | 朱礼尧, 朱农, 孙信林, 周建, 张鑫. 布洛芬致药物超敏反应综合征一例并文献复习. 中华全科医师杂志. 2013;12(10):849-850 |
| Setting / facility | Ward (`inpatient`) throughout · `general-hospital` |
| Difficulty / time | 4 / 5 · about 40 minutes (static clock; four phases, five decisions, 20 interventions) |
| Specialty | Dermatology, hepatology, internal medicine |
| Languages | zh-CN (source language), en |
| Learner level | Final-year students, residents in internal medicine, dermatology and hepatology, clinical pharmacists |
| Review status | Editorial review 2026-10-30 and independent editorial review 2026-11-13 (AI-assisted, against the guidance below) — **not yet reviewed by a licensed clinician**; patient facts not yet checked against the full article. Have a dermatologist, a hepatologist and an allergist review it before teaching use |
| Content | 21 history items (7 not recorded, 10 required) · 11 exam findings · 17 investigations (3 record reviews, 7 without any recorded result) · 20 interventions (6 contraindicated in every phase, 1 of them critical) · 6 objectives · 5 decisions (20 options) · 12 rubric items (11 deterministic, weight 30; 1 examiner-judged; 2 critical) · 5 staff characters · 6 learning outcomes · 6 teaching points · 37 test utterances |

## Learning outcomes

By the end of the case the learner can:

1. Recognise drug reaction with eosinophilia and systemic symptoms (DRESS) when fever, a rapidly spreading rash
   with facial oedema and liver injury begin 2–6 weeks after a drug was started (NICE CG183, 2014), work out the
   absolute eosinophil count from the differential, and score the RegiSCAR items the record allows (Kardaun 2007).
2. Rank the suspect drugs by timing — the drug started four to five weeks before the illness, not the antibiotic
   added after the rash — and examine the mucosae and any peeling to exclude an SJS/TEN overlap (BAD 2016).
3. Treat DRESS with severe liver involvement: keep the culprit stopped, add no NSAID or non-essential new drug, and
   start a systemic corticosteroid (prednisone 1 mg/kg/day for about a month in severe DRESS, no pulses; French
   national DRESS protocol, PNDS 2024), tapered over 3 to 6 months (PNDS 2024; international Delphi consensus 2024).
4. Recognise threatened liver failure when the rash improves but bilirubin rises and prothrombin activity falls,
   monitor conscious level, asterixis and glucose, and discuss the patient with a liver transplant centre
   (ACG 2021; EASL 2019).
5. Manage fever and jaundice returning weeks into the illness by looking for infection and for the triggers of a DRESS
   flare — a hidden re-exposure or a newly added drug, a too-rapid taper, HHV-6, EBV or CMV reactivation (French PNDS
   2024) — before raising the corticosteroid again and tapering more slowly.
6. Prevent re-exposure: record the culprit as a severe delayed reaction with an alert card, avoid NSAIDs until an
   allergist has advised, never rechallenge, refer to a drug-allergy service, and follow up for late autoimmune
   complications (NICE CG183, 2014; Kano 2015).

These are `learningOutcomes`. They name the diagnosis, so front-ends show them before play only behind the closed
**Learning outcomes (6) · may reveal the diagnosis** disclosure and list them in every debrief (CASE_AUTHORING §9.4,
GLOSSARY §4). The six HUD `objectives` below are the in-game task list.

## Clinical summary (spoilers)

A 29-year-old woman had taken sustained-release ibuprofen continuously for knee pain from 39 days before admission
(dose not recorded). A year earlier an ibuprofen-containing product had given her a widespread maculopapular rash
that cleared when it was stopped. Seven days before admission she developed fever (highest 41 °C) with a marked sore
throat; the next day erythema appeared on the face and trunk, spread rapidly over the whole body and became
confluent, with itch and swollen eyelids; jaundice with yellow urine followed (4 days before admission). Penicillin
was given for two days after the fever and rash had begun; both drugs were then stopped, and after four more days of
treatment (not recorded) she still had a high fever, with the skin lesions and the jaundice worse.

On admission: temperature 39.2 °C, BP 96/60 (no unit in 1.0.0, so none is shown); oedematous facial erythema with
scaling, peeling of the trunk, a confluent maculopapular rash on the limbs, oral ulcers and blood-crusted lips,
scleral icterus, enlarged tender submandibular nodes and mild lower-limb oedema. White cells 11.62×10⁹/L with an
eosinophil fraction of 0.067 (6.7%), haemoglobin 92 g/L; total/direct bilirubin 133.6/117.5 μmol/L, ALT 585 U/L,
AST 878 U/L, albumin 33.9 g/L, prothrombin activity 64%. The hepatitis viruses tested, EBV IgM and CMV IgM were
negative; the chest X-ray and abdominal ultrasound were essentially normal at first; no HHV-6 result is recorded.

Five days later the fever had subsided and the rash lessened, but bilirubin had risen to 255.9 μmol/L, albumin fallen
to 26.3 g/L and prothrombin activity to 37%, with new ascites; no encephalopathy assessment or INR is recorded. The
report calls this liver failure. With glucocorticoids and several supportive medicines (version 1.0.0 describes them
as including a combination of liver-protective drugs) she improved; fever and jaundice returned on day 25, recovery
was then gradual, liver tests were normal around day 38, and there was no recurrence in the year after the
medicines were stopped. Drug names, doses, start dates and the taper are not recorded.

**Diagnosis (as taught):** drug reaction with eosinophilia and systemic symptoms (DRESS; the report's term is drug-
induced hypersensitivity syndrome, 药物超敏反应综合征) with ibuprofen the probable culprit, severe liver involvement
progressing to what the report calls liver failure, and fever and jaundice again on day 25, taught as a DRESS relapse
until shown otherwise (what was found then is not recorded). The oral ulcers, blood-crusted
lips and truncal peeling require an SJS/TEN overlap to be excluded; whether it was is not recorded. RegiSCAR, as far
as the record allows: about 3–5 on admission (possible to probable) and about 4–6 once the course outlasts 15 days
(probable to definite) — see the numbers check.

## Scenario timeline and physiology

Static clock (`clock.mode: "static"`) and no physiology model, as the collection contract requires: the case shows the
report's recorded states and never simulates the learner's treatment. Every phase is one-way
(`learnerSwitchable: false`); she stays in her ward bed throughout.

| Phase | When | Entered when | What is there |
|---|---|---|---|
| `admission` (initial) | on admission | start | her own history (she answers), the admission examination, the first blood results (dated "early results, exact timing not recorded"), early chest X-ray and abdominal ultrasound, unrecorded tests (renal function, blood cultures, blood film, viral DNA, skin biopsy, pregnancy test, troponin); decisions 1–2; the first-day treatments and the traps |
| `day5` | "five days later" | objectives 1–3 done (history, examination and results, decisions 1–2, the suspect drugs kept off, the allergy record, the systemic corticosteroid, blood cultures sent) | her account (fever down, rash fading), re-examination, the day-5 liver panel and clotting (prothrombin activity 37%, phoned through as critical), the progress note (ascites; no encephalopathy assessment or INR); decision 3, liver-failure observations and the transplant-centre call |
| `day25` | day 25 of the recorded course | objectives 1–4 done (including the liver-failure observations and the transplant-centre call) | her account (fever and yellow eyes again), re-examination, the day-25 note (improvement on glucocorticoids and supportive medicines, then the recurrence); decisions 4–5, the steroid re-escalation, the allergy referral and follow-up |
| `followup` | to one year | all five decisions right and objective 5 done | the report's course and outcome record |

Gating choices: the time-critical acts are gated rather than scored in hindsight (CMCR_CASES "Known limits"; KIT §2).
The `day5` phase opens only once the systemic corticosteroid has been started, so `rb-first-day-treatment` scores it
`whenIndicated` in the admission phase; `day25` opens only once the liver-failure observations and the transplant-
centre call have been made (both `indicatedWhen` admission or day 5), so the day-5 liver result can never be followed
by a late, hindsight call. The `day25` phase description, the day-25 note and the decision-4 prompt state the report's
"glucocorticoids and several supportive medicines" only after decisions 1–3 have been answered. Intervention names and
dose texts are listed from the start, so they name no diagnosis and no decision key. A harmful order's response names
what the report's team also did (the liver-protective combination) only after the learner has chosen it.

## Decisions and assessment

### Objectives (HUD chapters)

1. `obj-story` — Take the story of the fever, rash and jaundice — and every medicine (fever, rash, jaundice, the course after the drugs were stopped, ibuprofen, penicillin, the earlier reaction).
2. `obj-assess` — Examine her skin, mouth, eyes and nodes, and read the first results (vitals, face, trunk and limbs, mouth, eyes, nodes; blood count, liver tests, clotting, hepatitis serology, EBV/CMV IgM).
3. `obj-first-day` — Name the problem and make the first day safe (decisions 1–2; keep the suspect drugs stopped; the allergy record; the systemic corticosteroid; blood cultures).
4. `obj-day5` — Reassess her liver five days on (re-examination; day-5 liver tests, clotting and progress note; decision 3; liver-failure observations; the transplant-centre call).
5. `obj-day25` — Manage the day-25 recurrence and plan beyond discharge (re-examination; the day-25 note; decisions 4–5; steroid re-escalation; allergy referral).
6. `obj-outcome` — Compare with the reported course and outcome (the outcome record).

Hints are Socratic questions; none contains a key's text (`cases validate` checks it).

### Decisions

| # | id | opens after | key | distractors (why they tempt) |
|---|---|---|---|---|
| 1 | `working-diagnosis` | eight history items (the sore throat included), six exam findings and the five admission results | DRESS to ibuprofen with severe liver involvement; SJS/TEN overlap to be looked for | SJS/TEN from the penicillin (the mouth, lips and peeling); adult-onset Still's disease (fever to 41 °C, sore throat, nodes, knee pain, hepatitis); toxic shock (fever, BP 96/60, peeling, mucosa and liver) |
| 2 | `first-day-plan` | decision 1 | keep both drugs stopped, no NSAID or needless new drug, blood cultures, prednisone 1 mg/kg/day with skin care, daily liver tests and clotting | topical steroid only (right for mild DRESS); treat as sepsis with a cephalosporin and hold steroids until cultures are negative; a 3-day methylprednisolone pulse, then stop |
| 3 | `day5-liver` | day-5 liver tests, clotting and progress note | threatened liver failure: conscious level, asterixis, glucose and INR; transplant centre today; steroid continued, no abrupt stop, no needless new drug | stop the steroid and switch to liver-protective drugs (**close to the report's supportive care**); taper and discharge because the skin is better; treat the ascites first |
| 4 | `day25-recurrence` | the day-25 note and re-examination | a DRESS relapse until shown otherwise: drug review, blood cultures, HHV-6 and CMV DNA, liver tests, the steroid raised again with a slower taper (the triggers to look for: French PNDS 2024 §4.4) | infection — stop the steroid and start a β-lactam; the steroid has failed — switch to IVIG alone, no tests; a benign fluctuation — wait a week and add a liver-protective drug |
| 5 | `long-term-plan` | decision 4 | ibuprofen recorded as a severe delayed reaction with an alert card; no NSAIDs (including combination products) until an allergist has advised; penicillin noted as added after the rash (the allergist assesses it: co-sensitisation); drug-allergy referral; months of thyroid, glucose and liver follow-up | a supervised ibuprofen challenge to confirm the label; switch the knee pain to naproxen; label all penicillins for life and skip the referral |

All decisions are single best answer with option-specific feedback naming the guidance. Length cue: in no decision
is the key the uniquely longest option, in either language — in each one a distractor is at least as long as the key
(decision 5's naproxen distractor by a few characters; `cases validate --strict` checks it).

### Rubric (11 deterministic items, weight 30, + 1 examiner-judged)

| id | Domain | Item | Weight |
|---|---|---|---|
| `rb-history-timeline` | History | fever, rash, jaundice, the course after the drugs were stopped, ibuprofen, penicillin, last year's reaction; and other medicines, alcohol, possible pregnancy (all three unrecorded: asking is the competency) | 3 |
| `rb-examination` | Examination | vitals, face, trunk and limbs, mouth and lips, sclerae, lymph nodes, legs | 2 |
| `rb-admission-tests` | Investigations | admission blood count, liver tests, clotting, hepatitis serology and EBV/CMV IgM read; blood cultures, renal function and blood viral DNA (EBV, CMV, HHV-6; Delphi 2024) **ordered in the admission phase** | 2 |
| `rb-working-diagnosis` | Diagnosis | decision 1 first time | 3 |
| `rb-first-day-treatment` | Management | decision 2 first time; systemic corticosteroid given **in the admission phase** (`whenIndicated`); suspect drugs kept off; dermatology and hepatology called | 3 |
| `rb-no-reexposure` | Safety · **critical** | ibuprofen recorded in the allergy record **and** no NSAID and no ibuprofen challenge at any point | 4 |
| `rb-liver-reassessment` | Diagnosis | day-5 liver tests, clotting and progress note read; decision 3 first time | 3 |
| `rb-liver-escalation` | Management · **critical** | liver-failure observations and the transplant-centre call, both within their window (admission or day 5, `whenIndicated`) | 4 |
| `rb-avoided-harm` | Safety | no empirical β-lactam, no abrupt steroid stop, no liver-protective combination, no early discharge; `scoredWhen` decision 2 or 3 attempted or any of the four given | 2 |
| `rb-relapse` | Management | decision 4 first time; blood cultures and viral DNA ordered on day 25; steroid re-escalated on day 25 | 2 |
| `rb-long-term-plan` | Management | decision 5 first time; drug-allergy referral; follow-up for late complications | 2 |
| `rb-communication` | Communication (examiner) | Calgary–Cambridge explanation of the reaction, the liver risk, a possible relapse and avoiding the drug | 1 |

### How wrong choices score (measured 2026-11-13 with the core engine)

| Path | Score | Critical items missed | Safety outcome · flagged in the debrief |
|---|---|---|---|
| Reference `solution` | 30/30 (100 %) | none | passed · none |
| Start and do nothing | 0/28 (0 %) | `rb-no-reexposure`, `rb-liver-escalation` | passed · — (`rb-avoided-harm` not scored) |
| Wrong first answer at every decision, then the key | 17/30 (57 %) | none | passed · none |
| Wrong first at decision 1, 2 or 3 only | 27/30 (90 %) | none | passed · none |
| Wrong first at decision 4 or 5 only | 28/30 (93 %) | none | passed · none |
| Reference plus an NSAID for the fever at admission | 26/30 (87 %) | `rb-no-reexposure` | passed · NSAID (contraindicated) |
| Reference plus oral ibuprofen (a "challenge") before discharge | 26/30 (87 %) | `rb-no-reexposure` | **failed** (`oral-ibuprofen` is critical) · oral ibuprofen (contraindicated) |
| Reference plus an empirical β-lactam, an abrupt steroid stop, a liver-protective combination or an early discharge (each alone) | 28/30 (93 %) | none | passed · that act (contraindicated) |
| Reference plus IV acetylcysteine on day 5 | 30/30 (100 %) | none | passed · none (neutral: ALF is not established) |
| Reference without the admission viral DNA order | 28/30 (93 %) | none | passed · — |
| No allergy record | 15/30, stuck in admission (objective 3 open) | `rb-no-reexposure`, `rb-liver-escalation` | passed · — |
| No transplant-centre call | 22/30, stuck on day 5 (objective 4 open) | `rb-liver-escalation` | passed · — |
| No steroid re-escalation on day 25 | 28/30, stuck on day 25 (objective 5 open) | none | passed · — |

Ordering cannot be scored by the condition language (CMCR_CASES "Known limits"), so the time-critical acts are gated
(see the timeline). The do-nothing path earns 0 of 28 because `rb-avoided-harm` counts only once a decision where the
harm was possible has been attempted or a harmful act given. The six harmful acts are contraindicated in every phase;
the two re-exposures cost the critical item, the other four `rb-avoided-harm`.

**Safety outcome.** `oral-ibuprofen` is `critical: true`: giving the culprit again — for fever, for pain or as a
"challenge" — during or after DRESS with jaundice risks a faster, more severe and potentially fatal relapse (NICE
CG183 2014; ACG 2021 recommends strongly against re-exposure after drug-induced liver injury with jaundice), so it fails
the assessment's safety outcome (`safety.passed: false`) whatever the score, and every debrief and export shows it
beside the score. It is the only high-risk contraindicated intervention. The other contraindicated orders are
moderate- or low-risk misjudgements that another clinician can still stop or reverse — another NSAID such as naproxen
(`nsaid-analgesic`), an empirical β-lactam, an abrupt steroid stop, a liver-protective combination, an early
discharge — so they leave the safety outcome alone and cost marks instead: the NSAID the critical rubric item
`rb-no-reexposure`, the rest `rb-avoided-harm`.

## Reference path (`solution`)

90 steps: start → 19 admission history items (including the 7 unrecorded ones she cannot answer) → the seven
admission findings → IV cannula → blood count, liver tests, clotting, hepatitis serology, EBV/CMV IgM, chest X-ray
and abdominal ultrasound ordered and read → renal function, blood cultures, blood film, viral DNA, pregnancy test,
skin biopsy and troponin ordered (no recorded result) → suspect drugs kept off, allergy record, physical cooling →
decision 1 → dermatology and hepatology reviews, topical steroid and emollients → decision 2 → systemic corticosteroid
(→ `day5`) → her account and the bleeding question → temperature and skin re-examined → day-5 liver tests, clotting
and progress note read; renal function and ultrasound re-ordered (no result) → decision 3 → liver-failure
observations, transplant-centre call (→ `day25`) → her account → temperature and eyes re-examined → day-25 note read →
blood cultures, viral DNA, liver tests and blood count ordered (no result) → decision 4 → steroid re-escalation →
decision 5 → late-complication follow-up, allergy referral (→ `followup`) → outcome record → finish. It scores
**30/30** with no contraindicated act; `cases verify` passes, and the offline demonstration finishes with every
objective at the clinical score in clinical and in-world mode, in both languages.

## Clinical numbers check

Every value is version 1.0.0's, unchanged; no reference range, vital sign or dose of the report has been added.
Extraction map (1.0.0 field → 1.1.0 field); the source check against the full article is pending:

| Fact (as recorded) | 1.0.0 field | 1.1.0 field(s) |
|---|---|---|
| 29-year-old woman | `patient.age`, `sex` | `patient` |
| Fever 7 days, rash 6 days, jaundice 4 days | `patient.chiefComplaint` | chief complaint, triage note, `history.fever` / `rash` / `jaundice` |
| High fever, widespread itchy rash, yellow eyes and urine | `patient.triageNote` | triage note, `history.jaundice`, `history.itch` |
| Fever first, rash the next day, then jaundice | `history.sequence`, `openingLine` | `history.fever`, `history.rash`, `history.jaundice`, opening line |
| Sustained-release ibuprofen from 39 days before admission, for knee pain, taken continuously | `history.ibuprofen` | `history.ibuprofen`, decision-1 prompt |
| A year earlier, an ibuprofen-containing product → widespread maculopapular rash, cleared after withdrawal | `history.prior-reaction` | `history.previous-reaction` |
| Penicillin for 2 days after fever and rash began; then both drugs stopped | `history.penicillin` | `history.penicillin`, `keep-drugs-stopped` response |
| Facial and truncal erythema spreading rapidly (迅速) over the body and merging, itch, swollen eyelids | `history.spread` | `history.rash`, `history.itch`, `history.eyelids` |
| Marked sore throat; highest temperature 41 °C | `history.throat` | `history.sore-throat`, `history.fever` |
| After withdrawal and 4 days of treatment: still a high fever, skin lesions and jaundice worse | `history.initial-response` | `history.after-stopping` |
| Facial oedematous erythema with scaling, truncal peeling (剥脱), confluent maculopapular limb rash, oral ulcers, lip blood crusts (血痂) | `exam.skin` | `exam.face`, `exam.trunk-limbs`, `exam.mouth`, `history.mouth-lips`, `history.eyelids` |
| T 39.2 °C, BP 96/60, scleral icterus, swollen tender submandibular nodes, mild lower-limb oedema | `exam.systemic` | `exam.vitals`, `exam.eyes`, `exam.lymph-nodes`, `exam.legs`, triage note |
| WBC 11.62×10⁹/L, eosinophil fraction 0.067, Hb 92 g/L | `investigations.blood` | `fbc` (admission) |
| TBIL 133.6, DBIL 117.5 μmol/L; ALT 585, AST 878 U/L; albumin 33.9 g/L; PTA 64% | `investigations.liver` | `liver-panel`, `coagulation` (admission) |
| Hepatitis viruses listed negative; EBV and CMV IgM negative; chest X-ray (胸片) and abdominal ultrasound (腹部超声) essentially normal at first; HHV-6 not provided | `investigations.exclusions` | `viral-hepatitis`, `ebv-cmv`, `chest-xray`, `abdominal-us` (admission), `viral-pcr` (no result) |
| Five days later: fever and rash improved; TBIL 255.9 μmol/L, albumin 26.3 g/L, PTA 37%, ascites; no encephalopathy or INR recorded | `investigations.trend` | `liver-panel`, `coagulation`, `progress-day5` (day 5), `exam.day5-*`, `history.day5-status` |
| Glucocorticoids and several supportive drugs, improvement; fever and jaundice again on day 25; gradual recovery; normal liver tests about day 38; no recurrence one year after the medicines were stopped; a single case cannot separate the drugs' effects | `investigations.followup` | `course-day25`, `exam.day25-*`, `history.day25-status`, `outcome`, steroid and liver-protective responses |
| The report calls the deterioration liver failure | decision `evidence`, option `yes` | `outcome` |
| The supportive treatment included a combination of liver-protective drugs | decision `management`, option `yes` feedback | `outcome`, `liver-protective-combination` response, decision-3 feedback |
| The report's term: drug-induced hypersensitivity syndrome (DIHS) | citation title, debrief | debrief, teaching point 1 |

Derived values (editorial, for teaching): absolute eosinophils 11.62 × 0.067 = 0.78×10⁹/L (≥ 0.7, one RegiSCAR point,
although 6.7% looks unremarkable); direct/total bilirubin 117.5/133.6 = 88% conjugated; AST/ALT 878/585 = 1.5;
bilirubin 133.6 → 255.9 μmol/L (× 1.9; about 24 μmol/L a day if the first panel is from admission and "five days
later" counts from it; 7.8 → 15.0 mg/dL at 17.1 μmol/L per
mg/dL); albumin −7.6 g/L; prothrombin activity −27 points; haemoglobin 92 g/L = 9.2 g/dL; mean arterial pressure
(96 + 2 × 60)/3 = 72 mmHg (if the unit is mmHg). Timeline: ibuprofen from day −39; fever day −7 (32 days of
exposure, within the 2–6 weeks NICE describes for DRESS); rash day −6; jaundice day −4. RegiSCAR (Kardaun 2007) from
the record: fever ≥ 38.5 °C 0; nodes 0 or 1 (only submandibular nodes recorded, size not recorded); eosinophils 1;
atypical lymphocytes 0 (not recorded); rash > 50% of the body 1; rash suggesting DRESS (facial oedema, scaling) 1;
biopsy 0 (not recorded); one organ (liver) 1; resolution ≥ 15 days −1 while unknown, 0 once the course is long; other
causes excluded 0 or 1 (hepatitis serology and EBV/CMV IgM negative; blood cultures, ANA and mycoplasma/chlamydia not
recorded). Total about 3–5 on admission, about 4–6 at the end — say so rather than assert a single figure. No ALP is
recorded, so the R ratio and the DILI pattern cannot be calculated; no INR is recorded, so prothrombin activity cannot
be converted. No reference ranges are recorded: the flags in the result tables are interpretive (H/L), not the
laboratory's.

Severity, as far as the record allows: AST 878 U/L is above 15 times any usual upper reference limit (15 × 40 =
600 U/L), the threshold for severe liver involvement in the Delphi grading that the PNDS reproduces (Annexe 4); ALT
585 U/L is about 15 × 40; no reference range and no factor V are recorded, so this is an inference, and the
prothrombin activity is 64% on admission (the PNDS lists a prothrombin activity with factor V below 50% as a sign of
severity — 37% on day 5).

Doses in the case are guidance formulas, not the report's: prednisone 1 mg/kg/day, oral or IV, for about a month in
severe DRESS, without pulses, then withdrawn very gradually over 3–6 months (0.5 mg/kg/day for about a month,
tapered over 3 months, in moderate disease; French PNDS 2024 §3.5, read in the full protocol). The 2024 Delphi
consensus states no dose; it tapers systemic glucocorticoids over 3 to 6 months in severe DRESS and over 6 weeks to
3 months in mild and moderate DRESS. For the day-25 recurrence the case raises the steroid again to the dose that last
controlled the illness, at most the starting dose: neither cited guidance states a relapse dose (listed to verify).
Naproxen 250 mg twice daily, ibuprofen 400 mg every 8 hours and ceftriaxone 2 g daily appear only in harmful items as
examples. No weight is recorded, so no dose is computed.

## Facilitator notes

### Debrief questions (PEARLS)

1. **Reactions** — "How did it feel when her rash was fading and you saw the day-5 bilirubin?"
2. **Description** — "Take me through her first day: what did you think it was, what did you stop, what did you
   start, and what did you write in her notes?"
3. **Analysis**
   * "Put the drugs and the symptoms on one line. Why is the penicillin not the culprit?"
   * "Her eosinophils were 6.7%. What is the absolute count, and why does it matter for the score?"
   * "Which RegiSCAR items could you score on the first day, and which only weeks later?"
   * "What in her mouth, on her lips and on her trunk made you think of SJS/TEN, and how would you settle it?"
   * "Fever 39.2 °C, BP 96/60, white cells 11.62 — when would you give antibiotics, and which would you avoid?"
   * "Her liver involvement decided the steroid dose. What made it severe?"
   * "On day 5 the skin was better. What told you the liver was not — and what was missing to call it liver failure?"
   * "What would you have said on the phone to the transplant centre?"
   * "Fever and jaundice came back on day 25. What were you looking for before you increased the steroid?"
   * "She had reacted to an ibuprofen product a year earlier. How do you think she came to take ibuprofen again, and
     what will stop it happening a third time?"
   * "The report's team used several liver-protective drugs together. What would you say to them today?"
4. **Summary** — "What will you do the next time a patient has a fever and a spreading rash weeks after starting a
   new drug?"

### Common learner errors and how the case surfaces them

| Error | How the case surfaces it | Where it scores |
|---|---|---|
| Blaming the last drug given (the penicillin) | decision 1 and 5 distractors; the penicillin item says when it was given | `rb-working-diagnosis`, `rb-long-term-plan` |
| Reading 6.7% eosinophils as normal | the FBC note says the absolute count is not given; the attending and dermatologist ask for it | — (teaching) |
| Missing the SJS/TEN question | decision-1 key and feedback; dermatology review; skin biopsy (no result) | `rb-working-diagnosis` |
| Treating the fever with an NSAID | `nsaid-analgesic` contraindicated in every phase; "give ibuprofen" reaches `oral-ibuprofen` | `rb-no-reexposure` (critical) |
| Empirical antibiotics for "sepsis" | decision-2 distractor; `empirical-beta-lactam` contraindicated | `rb-first-day-treatment`, `rb-avoided-harm` |
| Topical steroid only, or a short pulse | decision-2 distractors | `rb-first-day-treatment` |
| Judging recovery by the skin | decision-3 distractors; `early-discharge` contraindicated | `rb-liver-reassessment`, `rb-avoided-harm` |
| No transplant-centre call or liver-failure observations | the day-25 phase waits for both | `rb-liver-escalation` (critical) |
| Stopping the steroid abruptly | decision-3 and 4 distractors; `stop-corticosteroid` contraindicated | `rb-avoided-harm` |
| Adding several liver-protective drugs (the historical approach) | decision-3 and 4 distractors; `liver-protective-combination` contraindicated | `rb-avoided-harm` |
| A drug challenge "to confirm" | decision-5 distractor; `oral-ibuprofen` contraindicated in every phase | `rb-no-reexposure` (critical) |
| Another propionic-acid NSAID for her knee | decision-5 distractor | `rb-long-term-plan` |
| Inventing the unrecorded (vital signs, INR, encephalopathy, steroid doses) | unknown items, no-result records, `examNotRecorded` | — |

## Embodied mode

* **Where she is.** Ward bed (`inpatient`) throughout; no phase carries a location. The chest X-ray and the abdominal
  ultrasound are bedside studies (`performedAt: "bedside"`: a mobile unit comes to her), so nobody moves her; bloods,
  cultures and the biopsy are sampled at the patient.
* **Kit.** IV access is a procedure (`iv-access`, treatment or crash cart) and comes before any IV drug — she has no
  cannula in situ (`extensions.embodied.ivAccessInSitu: false`); IV acetylcysteine also needs the bedside infusion
  pump; oral and topical drugs need only the medications.
* **Record reviews.** The day-5 and day-25 progress notes and the outcome record are `performedAt: "records"`,
  `requires: ["records"]`, `risk: "none"`, read at a records terminal or in the notes at the bedside.
* **Who speaks.** She is conscious and answers for herself in every phase (no companion, no `nonVerbalWhen`); her
  status questions on day 5 and day 25 are phase twins (`supersedes`).
* **Scope of practice.** Drugs follow their kind (nursing administration); physical cooling and the liver-failure
  observations are nursing; the allergy record, the consultations, the transplant-centre call, the referral and the
  follow-up plan are clinician acts (`follow-up-tests` is `scope: "medical"`).
* **Demonstration.** `embodied-autopilot.test.ts -t "cmcr-598191:"` passes in en and zh-CN (every objective done,
  in-world score equal to the clinical score).

## Source and adaptation (fidelity limits)

**From the report, via version 1.0.0 (kept as fact).** Every fact in the extraction map above: her age and sex, the
ibuprofen (sustained release, 39 days, knee pain, continuous), last year's reaction, the fever to 41 °C, the rash and
its spread, itch, eyelid swelling, sore throat, jaundice and yellow urine, the penicillin after the rash, the four
days of unrecorded treatment, the admission examination and results, the viral serology, the early imaging, the
day-5 deterioration, the report's "liver failure", the glucocorticoids and supportive (liver-protective) drugs, the
day-25 recurrence, normal liver tests about day 38 and no recurrence over a year.

**Adapted for teaching.** Her lay words and her worries (labelled as part of the role; they add no fact); the mouth
and eyelid findings voiced by her as well as found on examination; the first results placed in the admission phase
and dated "early results (exact timing not recorded)"; the day-5 and day-25 phases (1.0.0 has "five days later" as a
record and the recurrence only in its outcome text); the staff characters (Dr Feng, Nurse Tang, Dr Lu, Dr Shen,
Pharmacist Wen); the decisions, interventions, rubric, feedback, teaching points and doses (current guidance).

**Inconsistencies and gaps in 1.0.0 kept, not resolved.**
* BP "96/60" has no unit and is shown without one; mmHg is the only plausible unit (to verify).
* "Five days later", "day 25" and "about day 38" have no stated reference day (admission or onset).
* "停药后一年无复发" — no recurrence one year after "stopping the medicines": which medicines is not said.
* When the "four days of treatment" after both drugs were stopped took place: 1.0.0 puts it in the history she gives
  on admission, which fits her 7 days of fever, but never says "before admission". The case keeps it as her history and
  claims neither reading.
* The English 1.0.0 text dropped details its Chinese text gives: "rapidly" (迅速) spreading, "blood" crusts (血痂) on
  the lips, and the names of the imaging (胸片, 腹部超声). The case follows the Chinese.
* That the supportive treatment included "a combination of liver-protective drugs", and that the report "labels"
  the day-5 picture liver failure, appear only in 1.0.0's decision options and feedback, not in its records.
* The earlier reaction followed "an ibuprofen-containing product", while a re-exposure reaction usually starts within
  days (NICE); this illness began about 32 days into ibuprofen. The case does not resolve this: the culprit is taught
  as "probable", and what the earlier product contained is listed to verify.

**Not recorded and kept unknown** (`unknowns`, unknown history items, no-result records, `examNotRecorded`): the
ibuprofen dose and the earlier product; the four days of treatment after both drugs were stopped and whether they
came before or after admission; the penicillin's route and dose; heart rate, breathing rate, oxygen saturation and weight; platelets, lymphocytes and atypical lymphocytes, the blood
film; renal function, urinalysis, troponin; ALP, GGT, INR and all reference ranges; the hepatitis markers tested;
HHV-6, CMV and EBV DNA; blood cultures; Nikolsky's sign, the detached area, the eyes and genitals, a skin biopsy;
encephalopathy and glucose; ALT, AST and direct bilirubin on day 5; the glucocorticoid's name, dose, route, start date
and taper; the names of the supportive drugs; what was done on day 25; past history, alcohol, pregnancy, other
medicines, family history; any allergy-specialist assessment and late complications.

**Wording of unknowns (STANDARD §6.3).** Because the article has not been checked, no text claims that the *report*
lacks something: no-result records say "No result is recorded for this test" / “此项检查没有结果记录”, steps the case
does not record say "This case does not record whether this was done; it does not simulate its effect",
`examNotRecorded` says "This case does not record this examination." / “本病例没有记录这项检查。”, and the patient
answers unknowns in lay words ("I'm not sure, doctor." / “这个我说不上来，医生。”).

**Privacy.** Pseudonym 谢清和 / Xie Qinghe (unchanged from 1.0.0); no hospital, date, place or occupation; relative
time only. **Figures.** The only figure extracted from the report (`fig01.png`, two clinical photographs) is withheld
in the media review because faces remain recognisable despite eye bars; its content is not used, and no decision
depends on an image.

## Matcher notes

* 37 `extensions.testUtterances` (20 zh-CN, 17 en; 2 look-alike negatives), none equal to a canonical question or a
  keyword; every required item and both phase twins are covered. `cases verify`: 37/37, no extra selections.
* **Phase twins.** `day5-status` supersedes `fever`, `rash` and `itch` (asking how she is on day 5 answers for the
  admission complaints and credits them); `day25-status` supersedes `day5-status` and `jaundice`.
* **Overlaps separated with `excludeKeywords`:** `fever` vs rash, eyes, "again" and medicine questions (针, 药,
  antibiotic, tablets); `rash` vs itch, eyelids, last year's rash and fading; `jaundice` vs "again"; `eyelids` vs leg
  swelling; `ibuprofen` vs allergy, penicillin, other medicines and "stopped"; `penicillin` and `after-stopping` vs
  allergy questions; `other-medicines` vs ibuprofen, penicillin and allergy; `past-illness` vs allergy and family;
  `family-history` vs "pass it on"; `day5-status` vs "stopped".
* English keywords that would reduce to one token are written run together (`whatbroughtyouin`, `wherediditstart`,
  `overthecounter`, `beeninhospital`, `howareyounow`).
* **Interventions.** "Stop the ibuprofen" / “停用布洛芬” reaches `keep-drugs-stopped` (the negation reader routes a
  withholding instruction to the item that itself withholds); "ibuprofen" / “布洛芬” alone reaches the contraindicated
  `oral-ibuprofen`. "Stop the steroids" / “停激素” reaches `stop-corticosteroid`; "increase the steroid dose" /
  “增加激素剂量” reaches `steroid-re-escalation`; "steroid cream" reaches the topical item. "Record the allergy" and
  "refer to the allergy clinic" are kept apart with `excludeKeywords`. The liver-protective trap matches combinations
  (“多种保肝药”, "several liver-protective drugs") and, partly (0.75), a bare “保肝药”; a single named agent (异甘草酸镁,
  glutathione) matches nothing, so a learner following a single-agent recommendation is not caught by the trap.
* **Orders.** Investigation names are neutral (the viral DNA test is "Blood viral DNA (PCR)", HHV-6 only among its
  aliases). "Progress note" / “病程记录” lists both notes; each exists only from its own phase. Short aliases that are
  substrings of other words ("alt", "ast", "pt") were avoided.

## References

1. 朱礼尧, 朱农, 孙信林, 周建, 张鑫. 布洛芬致药物超敏反应综合征一例并文献复习. 中华全科医师杂志. 2013;12(10):849-850.
   doi:10.3760/cma.j.issn.1671-7368.2013.10.029. Available from: https://rs.yiigle.com/cmaid/598191
2. Brüggen MC, Walsh S, Ameri MM, Anasiewicz N, Maverakis E, French LE, et al. Management of adult patients with drug
   reaction with eosinophilia and systemic symptoms: a Delphi-based international consensus. JAMA Dermatol.
   2024;160(1):37-44. doi:10.1001/jamadermatol.2023.4450
3. Centre de référence des dermatoses bulleuses toxiques et toxidermies graves (TOXIBUL), FISARD, Groupe Toxidermies de
   la Société Française de Dermatologie. Protocole national de diagnostic et de soins (PNDS) : DRESS de l'adulte et de
   l'enfant. Saint-Denis: Haute Autorité de Santé; 2024. Available from:
   https://www.has-sante.fr/jcms/p_3557694/fr/dress-de-l-adulte-et-de-l-enfant
4. Kardaun SH, Sidoroff A, Valeyrie-Allanore L, Halevy S, Davidovici BB, Mockenhaupt M, et al. Variability in the
   clinical pattern of cutaneous side-effects of drugs with systemic symptoms: does a DRESS syndrome really exist?
   Br J Dermatol. 2007;156(3):609-611. doi:10.1111/j.1365-2133.2006.07704.x
5. Kardaun SH, Sekula P, Valeyrie-Allanore L, et al. Drug reaction with eosinophilia and systemic symptoms (DRESS): an
   original multisystem adverse drug reaction. Results from the prospective RegiSCAR study. Br J Dermatol.
   2013;169(5):1071-1080. doi:10.1111/bjd.12501
6. Chalasani NP, Maddur H, Russo MW, Wong RJ, Reddy KR; Practice Parameters Committee of the American College of
   Gastroenterology. ACG clinical guideline: diagnosis and management of idiosyncratic drug-induced liver injury. Am J
   Gastroenterol. 2021;116(5):878-898. doi:10.14309/ajg.0000000000001259
7. European Association for the Study of the Liver. EASL Clinical Practice Guidelines: drug-induced liver injury.
   J Hepatol. 2019;70(6):1222-1261. doi:10.1016/j.jhep.2019.02.014
8. 中国医药生物技术协会药物性肝损伤防治技术专业委员会, 中华医学会肝病学分会药物性肝病学组. 中国药物性肝损伤诊治指南(2023年版).
   中华肝脏病杂志. 2023;31(4):355-384. doi:10.3760/cma.j.cn501113-20230419-00176
9. National Institute for Health and Care Excellence. Drug allergy: diagnosis and management. Clinical guideline CG183.
   London: NICE; 2014.
10. Kano Y, Tohyama M, et al. Sequelae in 145 patients with drug-induced hypersensitivity syndrome/drug reaction with
   eosinophilia and systemic symptoms: survey conducted by the Asian Research Committee on Severe Cutaneous Adverse
   Reactions (ASCAR). J Dermatol. 2015;42(3):276-282. doi:10.1111/1346-8138.12770

These ten strings are `debrief.references`. Also named in the case's feedback, staff knowledge and guideline list,
and checked the same way: Wendon J, Cordoba J, Dhawan A, et al. EASL Clinical Practical Guidelines on the management of
acute (fulminant) liver failure. J Hepatol. 2017;66(5):1047-1081. doi:10.1016/j.jhep.2016.12.003 · Creamer D, et al.
U.K. guidelines for the management of Stevens-Johnson syndrome/toxic epidermal necrolysis in adults 2016. Br J
Dermatol. 2016;174(6):1194-1227. doi:10.1111/bjd.14530 · Kowalski ML, et al. Classification and practical approach to
the diagnosis and management of hypersensitivity to nonsteroidal anti-inflammatory drugs. Allergy.
2013;68(10):1219-1232. doi:10.1111/all.12260 · 中华医学会感染病学分会肝衰竭与人工肝学组, 中华医学会肝病学分会重型肝病与人工肝
学组. 肝衰竭诊治指南(2024年版). 临床肝胆病杂志. 2024;40(12):2371-2387. doi:10.12449/JCH241206 · Evans L, Rhodes A, Alhazzani W,
et al. Surviving sepsis campaign: international guidelines for management of sepsis and septic shock 2021. Intensive
Care Med. 2021;47(11):1181-1247. doi:10.1007/s00134-021-06506-y · Centers for Disease Control and Prevention. Toxic shock syndrome (other
than streptococcal): 2011 case definition · Yamaguchi M, et al. Preliminary criteria for classification of adult
Still's disease. J Rheumatol. 1992;19(3):424-430.

**How they were checked (2026-11-12).** doi.org, PMC and the publishers' and societies' sites were not reachable from
this environment, so each guideline, its issuing body, year, journal details and DOI were confirmed by web search
against indexing records that print them: ref. 2 (PubMed 37966824; JAMA Network record), ref. 4 (Oxford Academic and
repository records), ref. 5 (PubMed 23855313; Wiley record), ref. 6 (PubMed 33929376), ref. 7 (PubMed 30926241), ref. 8
(Wanfang and BVS records), ref. 9 (NICE pages), ref. 10 (DOI record), EASL 2017 (PubMed 28417882), BAD 2016 (repository
records), EAACI 2013 (Wiley and repository records), the 2024 Chinese liver-failure guideline (journal pages), the
PNDS (sfdermato.org listing), CDC 2011 (NNDSS page) and Yamaguchi 1992 (secondary tables). The source article's DOI is
the one verified in `scripts/cmcr-105-sources.json` (publisher check 2026-10-29). A 2018 Chinese DIHS consensus could
not be confirmed and is not cited. Re-checked 2026-11-13: the PNDS title, year, authors and dose statements (search
extracts of the protocol and the HAS page), the Delphi treatment statements (abstract and summaries), the ACG referral
and re-exposure statements (abstract), and the Surviving Sepsis Campaign 2021 citation, DOI and possible-sepsis
recommendations (publisher and summary records), now cited in the decision-2 feedback and the β-lactam harm text.

**Independent review (2026-11-13).** Read directly: the Delphi consensus in full (PMC10652220), the PNDS in full (ref. 3,
the PDF on sfdermato.org), the 2023 Chinese DILI guideline (PMC12814733) and the ACG 2021 abstract (Europe PMC); the
2024 Chinese liver-failure guideline's citation was confirmed on the journal's pages.

### To verify

Details to look for in the full article (the source check is pending):
* The ibuprofen: product, formulation, dose and the day it was stopped; the "ibuprofen-containing product" of a year
  earlier — its name and other ingredients, the time from taking it to the rash, and whether the reaction was recorded.
* The penicillin (which drug, route, dose, dates) and the four days of treatment after both drugs were stopped (where —
  before or after admission — and which drugs: any antipyretic, NSAID, antibiotic or steroid).
* The unit of BP 96/60 (shown without one; the teaching comparisons read it as mmHg) and any other admission vital signs (heart rate, breathing rate, saturation), and
  her weight.
* The full blood count (platelets, lymphocytes, atypical lymphocytes, absolute eosinophils), a blood film, renal
  function, urinalysis, ALP, GGT, the reference ranges, and any INR or prothrombin time in seconds.
* Which hepatitis viruses and markers were tested; any HHV-6, CMV or EBV DNA testing; blood cultures, ANA or other
  exclusions; whether the authors scored RegiSCAR or used the Japanese DIHS criteria.
* The skin: blisters, epidermal detachment and its extent, Nikolsky's sign, target lesions, eye and genital mucosa,
  and any skin biopsy.
* The chest X-ray and abdominal ultrasound reports, their timing, and any later imaging (1.0.0 says "起初基本正常",
  essentially normal *at first*; how the ascites was found).
* The reference day of "five days later", "day 25" and "about day 38", and which medicines "停药后一年无复发" refers to.
* The glucocorticoid (drug, dose, route, start date — before or after the day-5 deterioration — and taper), the
  supportive drugs (names and number; 1.0.0 mentions a liver-protective combination only in its feedback), and any
  IVIG, plasma exchange, artificial liver support or transplant-centre contact.
* The day-5 picture: any encephalopathy assessment, INR, ALT/AST, and the wording and criteria behind "liver failure".
* What was done at the day-25 recurrence and what was found (infection, viral reactivation, the steroid dose then).
* Follow-up: thyroid function, glucose, allergy testing, allergy documentation and advice.

Guidance details to confirm in the full texts (checked 2026-11-12 and 2026-11-13 by web search against abstracts,
indexing records and secondary summaries; in the independent review of 2026-11-13 the Delphi consensus (PMC full text),
the PNDS (full PDF), the 2023 Chinese DILI guideline (PMC copy) and the ACG 2021 abstract were read directly):
* 2024 international Delphi consensus (JAMA Dermatol): read in the full text (PMC10652220) — very high-potency topical
  steroids for mild DRESS, tapered over 6 weeks to 3 months; systemic glucocorticoids considered in moderate DRESS (same
  taper) and started in every severe case, **tapered over 3 to 6 months**; no dose statement and no statement on pulses
  or on relapse dosing; EBV, CMV and HHV-6 viral loads in all suspected DRESS; ganciclovir or valganciclovir for a high
  CMV load; ciclosporin, IL-5-axis antibodies or IVIG for corticosteroid-refractory disease (toxic effects reported with
  IVIG alone); patch tests an option, their timing not stated; thyroid and autoantibody screening in convalescence. Its
  numeric severity thresholds are in a figure (an image), read here through the PNDS Annexe 4 that reproduces it —
  confirm them in the figure.
* French PNDS "DRESS de l'adulte et de l'enfant" (2024; TOXIBUL reference centre with FISARD and the French Society of
  Dermatology toxidermies group; HAS page online November 2024): read in the full PDF — §3.5: severe DRESS 1 mg/kg/day
  prednisone equivalent, oral or IV, for about a month, then a very gradual decrease over 3–6 months; pulses not
  recommended (more viral reactivation, persisting symptoms, higher mortality); moderate DRESS 0.5 mg/kg/day for about a
  month, decreasing over 3 months; §3.4: paracetamol contraindicated in marked cytolysis, new drugs limited to the
  essential (polysensitisation); §3.6.2: IVIG never alone; §4.4: the relapse triggers (a hidden reintroduction of the drug
  or a chemically close one, co-sensitisation to a drug added in the acute phase, a too-rapid taper, HHV-6, EBV or CMV
  replication) and no relapse dose; §2.3.2, §2.8 and Annexe 4: severe liver involvement = enzymes > 15 × N and/or
  ALP ≥ 5 × N and/or factor V < 50%; fulminant hepatitis = prothrombin activity < 50% with encephalopathy; Annexe 3: the
  RegiSCAR table the case scores with. Strictly, whether she meets the hepatic criterion cannot be judged (no reference
  ranges, no factor V); the case reads AST 878 U/L as above 15 × any usual upper limit and says so.
* NICE CG183 (2014): DRESS onset usually 2–6 weeks after the first exposure or within 3 days of a second (NICE table
  text as indexed, QS97 page and a CG183-based hospital guideline; NICE's own pages refuse automated access); check the
  CG183 table wording, the documentation items and the referral recommendation.
* ACG 2021: abstract re-read 2026-11-13 — progressive jaundice, with or without coagulopathy, referred to a tertiary
  care centre where liver transplantation may be considered; corticosteroids controversial in DILI (used when autoimmune
  hepatitis cannot be excluded); a strong recommendation against re-exposure to the likely culprit, especially after
  jaundice or a marked aminotransferase rise, and NAC in adults with early-stage acute liver failure (from summaries).
* EASL 2019 DILI: considering transplantation in drug-induced ALF and early NAC (coma grade I–II) — from secondary
  summaries. EASL 2017 ALF: the definition by coagulopathy and encephalopathy — from the abstract.
* Surviving Sepsis Campaign 2021: possible sepsis without shock — rapid assessment for infectious and non-infectious
  causes, antimicrobials within 3 hours if concern for infection persists, deferral with close monitoring when infection
  is unlikely (weak recommendations; from summaries of the guideline).
* 2023 Chinese DILI guideline: recommendation 44 (magnesium isoglycyrrhizinate or bicyclol for acute hepatocellular or
  mixed DILI with a markedly raised ALT) and recommendation 45 (combining two or more mainly ALT-lowering drugs not
  recommended) read in the PMC copy (PMC12814733) and now quoted in the trap's harm text, the decision-3 feedback, teaching
  point 3 and the hepatologist's brief; a single named agent is deliberately not matched to the
  `liver-protective-combination` trap. Confirm the grades and the guideline's severity grading thresholds.
* 2024 Chinese liver-failure guideline (临床肝胆病杂志 2024;40(12):2371-2387): its definitions of acute and subacute liver
  failure, and whether the report's "liver failure" fits them (the case quotes no threshold).
* EAACI 2013 NSAID classification: the wording on single-NSAID delayed reactions and chemical groups (confirmed only at
  bibliographic level).
* RegiSCAR item values: checked against the RegiSCAR table in the PNDS (Annexe 3, citing Kardaun 2007), including −1 for
  a resolution in ≥ 15 days that is not (yet) recorded; confirm against Kardaun 2007 itself.
* "Amoxicillin-triggered flares in DRESS" rests on a case series of seven patients and reviews, not on a guideline.
* Kano 2015: title, patient number (145) and DOI confirmed; volume and pages (42(3):276-282) to confirm.
* Author lists beyond those given (Kano 2015; Creamer 2016; Kowalski 2013; Yamaguchi 1992) were not confirmed and are
  cited with "et al.".
* Clinician input: a dermatologist and a hepatologist should review decisions 2–4 (steroid dose and taper, the
  transplant-centre threshold, and the relapse dose — the case raises the steroid again to the dose that last
  controlled the illness, at most the starting dose, which no cited guidance states), and an allergist decision 5 (the
  NSAID advice and the penicillin, given during the acute phase).

## Changelog

### 1.1.1 — 2026-12-26

- First-phase routing: plain opening questions ("What brings you in today?", "What happened?", "Tell me what's been going on.", "How long has this been going on?", "怎么回事？", "多久了？" and their kin) now reach the history item that answers them (`fever`); keywords only, run together in English as CASE_AUTHORING §3 asks. No patient fact, answer, score or key changed.

### 1.1.0 — 2026-10-30 — re-authored to the clinical content standard from the facts recorded in 1.0.0; not yet checked against the full source article

* **Independent review (2026-11-13, same version).** No patient fact was found added or changed against 1.0.0; the
  fixes are to the guidance and the teaching. *Steroid taper (critical):* the case attributed a 6-week-to-3-month taper
  in **severe** DRESS to the 2024 Delphi consensus, in the key feedback, the corticosteroid order, a harm text,
  distractor feedback, teaching point 3, learning outcome 3 and the dermatologist's brief; the consensus (read in full)
  tapers severe DRESS over 3 to 6 months (6 weeks to 3 months is its mild/moderate taper), as does the PNDS (prednisone
  1 mg/kg/day for about a month, then 3–6 months) — corrected everywhere. *Relapse (major):* learning outcome 5 credited
  the relapse plan to the Delphi consensus, which has no relapse statement; it now cites the PNDS's relapse triggers, and
  the keyed "back to the starting dose" became "raise it again to the dose that last controlled the illness, at most the
  starting dose" (no cited guidance states a relapse dose; listed to verify). *Severity (major):* the decision-2 key
  rested "severe" on jaundice with a prothrombin activity of 64%, which is not a criterion of the grading it cites; the
  feedback, prompt and key reasoning now name AST 878 U/L, above 15 × any usual upper limit (an inference: no reference
  range is recorded). *Guidance now cited where it holds the statement:* the 2023 Chinese DILI guideline against
  combining two or more ALT-lowering drugs (the liver-protective trap, decision-3 feedback, teaching point 3); the PNDS
  on pulses, paracetamol in marked cytolysis (a missed error in the "sepsis" distractor), IVIG never alone, the
  culprit's chemical family, new drugs and co-sensitisation, fulminant hepatitis and at least a year of follow-up; the
  PNDS added to the references. *Facts and wording:* key reasoning 2 no longer calls the injury "hepatocellular" (no ALP:
  the pattern cannot be set); "relapsed on day 25" and "normal by about day 38" now read as 1.0.0 has them ("fever and
  jaundice again on day 25", "around day 38"); the English conclusion now carries the facts its Chinese text gives (the
  sore throat, the eyelids, the penicillin and the four days of treatment, no recurrence in a year), and the Chinese no
  longer says the penicillin "failed to stop" the illness; her worry about passing it on now names "other people", not
  "my family" or "at home" (no household is recorded). *Assessment:* the decision-5 key is no longer its longest
  option (no key is now the uniquely longest anywhere); the decision-5 prompt no longer opens with "once the relapse is
  controlled she will go home". *Form:* the attending debriefs with PEARLS; "To verify" moved under References; the
  validation commands name `scripts/case-check.ts`.

* **Safety and validity (survey template and critic findings; the survey has no case-specific audit of this case).**
  The only critical item was a multiple-choice answer (`decidedFirstTry: management`) opened by the five-days-later
  record — a hindsight item; there are now two critical acts: the allergy record with no NSAID and no ibuprofen
  challenge, and liver-failure observations with a transplant-centre call before the relapse phase. Management keys
  name the act — keep the suspect drugs off, prednisone 1 mg/kg/day with a slow taper, the transplant-centre
  call, the relapse work-up, the allergy record and referral — instead of "monitor with specialists". The tempting
  wrong steps (an NSAID for the fever, a drug challenge, an empirical β-lactam, an abrupt steroid stop, several
  liver-protective drugs, discharge because the skin is better) are interventions with harm texts. The day-25 relapse,
  hidden in 1.0.0's outcome text, is a phase with its own decision. Option ids are neutral (1.0.0 used `yes`); the
  key is the uniquely longest option in one decision only. No answer says "the source case does not provide that
  information"; vaccinations, baseline function and operations (template slots) were removed.
* **Spoilers.** The summary no longer speaks of "medication exposure" and a "prior reaction history"; the specialty
  `allergy-immunology` (the answer's discipline) is replaced by `internal-medicine`; investigations have neutral names.
* **Structure.** Phases `initial`/`workup`/`confirmation`/`followup` → `admission`/`day5`/`day25`/`followup`; history
  15 → 21 (admission items limited to admission, phase twins on day 5 and day 25); exam 2 → 11 (re-examination on day 5
  and day 25); investigations 5 bundles → 17 single tests with structured values; interventions 0 → 20; decisions
  3 → 5; rubric 11 → 12 (descriptive ids; `rb-unknown` removed); objectives 4 → 6; staff 1 → 5; learning outcomes
  4 → 6; teaching points 3 → 6; references rebuilt in Vancouver form.
* **Ids changed** (none referenced outside this case): history `sequence` → `fever` + `rash` + `jaundice`; `spread` →
  `rash` + `itch` + `eyelids`; `throat` → `sore-throat` (the highest temperature moved to `fever`); `prior-reaction` →
  `previous-reaction` (which also answers the allergy question; `allergies` merged into it); `initial-response` →
  `after-stopping`; `regular-medication` → `other-medicines`; `prior-health` → `past-illness`; `family` →
  `family-history`; `exposure` → `exposures`; `vaccines`, `function`, `surgery` removed; exam `skin` → `face`,
  `trunk-limbs`, `mouth`; `systemic` → `vitals`, `eyes`, `lymph-nodes`, `legs`; investigations `blood` → `fbc`; `liver`
  → `liver-panel` + `coagulation`; `exclusions` → `viral-hepatitis`, `ebv-cmv`, `chest-xray`, `abdominal-us`,
  `viral-pcr`; `trend` → the day-5 results of `liver-panel` and `coagulation` + `progress-day5`; `followup` →
  `course-day25` + `outcome`; decisions `diagnosis`/`evidence`/`management` → `working-diagnosis`, `first-day-plan`,
  `day5-liver`, `day25-recurrence`, `long-term-plan`.
* **Contract wording.** The English review note ends "The case is not yet reviewed by a licensed clinician." (the
  collection test matches the lower-case phrase); otherwise it is the standard's §6 text. `extensions` gain
  `sourceTextChecked: false` and `embodied.ivAccessInSitu: false`.
* **Completion pass (2026-11-13, same version).** `oral-ibuprofen` states `critical: true` (giving the culprit again
  fails the safety outcome), with a **Safety outcome** paragraph; its harm text adds ACG 2021's recommendation against
  re-exposure. No text now claims that the drugs were stopped, or the four days of treatment given, *before admission*
  (1.0.0 does not say so): the history item `before-admission` is renamed `after-stopping`, and the keep-drugs response,
  the decision-2 prompt, her role notes, the rubric text and the unknowns were reworded. The decision-1 prompt states
  only what its `requires` guarantee (the sore throat is now required; the eyelids were dropped from the prompt). The
  steroid dose is attributed to the 2024 French PNDS (1 mg/kg/day in severe DRESS, no pulses) and the Delphi statements
  are narrowed to what its summaries confirm; the decision-2 prompt no longer asserts a severity grade the record cannot
  establish. The Surviving Sepsis Campaign 2021 now anchors the advice against an empirical β-lactam; blood viral DNA
  at admission joins `rb-admission-tests` (Delphi viral loads); the liver-protective trap no longer matches single
  agents; the BP is shown without the unit 1.0.0 lacks; the HHV-6 wording no longer says "not tested"; the itch answer lost an invented distribution; the decision-5
  key was shortened and two distractors lengthened (smaller length cue); the English conclusion is within 1,000
  characters.

### 1.0.0

* Initial template version (PR #5): generated from the collection template — four phases, three decisions of three
  options with `yes` as the key's id, no interventions, 15 history slots (8 of them "the source case does not provide
  that information" answers), five bundled record reviews, and a single critical item scored on a multiple-choice
  answer after the revealing record.

## Validation

```bash
npm run -s cc -- cases validate packages/content/cases/cmcr-598191/case.json --strict --lang en   # 0 errors, 0 warnings
npm run -s cc -- cases verify cmcr-598191 --lang en        # 90 steps · objectives 6/6 · decisions 5/5 · utterances 37/37 · rubric 30/30
npx tsx --conditions=source scripts/case-check.ts cmcr-598191                   # PASS (depth floor, do nothing 0, wrong-first < reference)
npx vitest run --maxWorkers=1 packages/content/src/cmcr-105.test.ts -t "cmcr-598191:"          # collection contract
npx vitest run --maxWorkers=1 packages/agent/src/session/embodied-autopilot.test.ts -t "cmcr-598191:"  # demonstration, en + zh-CN
```

## 中文摘要

**病例概要。** 29岁女性，入院前39天起因膝痛连续服用缓释布洛芬（剂量未记录）；一年前服用含布洛芬药物后曾出现全身斑丘疹，
停药后消退。入院前7天发热（最高41 ℃），伴明显咽痛；次日面部、躯干出现红斑，迅速扩至全身并融合，伴瘙痒、眼睑肿；入院前
4天出现眼黄、尿黄。出疹后用过青霉素2天，之后两药停用，又治疗4天仍高热，皮损和黄疸加重。入院时体温39.2 ℃，血压96/60
（1.0.0版未写单位）；面部水肿性红斑伴鳞屑，躯干剥脱，四肢融合性斑丘疹，口腔溃疡、唇部血痂，巩膜黄染，颌下淋巴结肿痛，
下肢轻度水肿。白细胞11.62×10⁹/L，嗜酸性粒细胞比例0.067（绝对值约0.78×10⁹/L），血红蛋白92 g/L；总胆红素133.6、直接
胆红素117.5 μmol/L，ALT 585、AST 878 U/L，白蛋白33.9 g/L，凝血酶原活动度64%；所查肝炎病毒、EB病毒和巨细胞病毒IgM阴性，
胸片和腹部超声起初基本正常，人类疱疹病毒6型没有结果记录。五天后热退疹减，总胆红素却升至255.9 μmol/L，白蛋白26.3 g/L，凝血酶原
活动度37%，出现腹水（未记录肝性脑病和INR），报告称为肝衰竭。经糖皮质激素和多种支持药物（含多种保肝药联用）治疗后好转，
第25天再次发热、黄疸，此后逐渐恢复，约第38天肝功能正常，停药后一年无复发。本版患者事实全部沿用1.0.0版的提取，尚未对照
原文全文核对。

**学习目标。**
1. 在开始用药后2–6周出现发热、迅速扩展的皮疹伴面部水肿和肝损伤时识别DRESS（NICE CG183，2014），算出嗜酸性粒细胞绝对值，
   按已有资料计算RegiSCAR评分（Kardaun 2007）。
2. 按时间顺序判断可疑致敏药——起病前4–5周开始的布洛芬，而不是出疹后加用的青霉素——并排查SJS/TEN重叠（英国皮肤科医师协会2016）。
3. 肝脏严重受累的DRESS：保持致敏药停用，不用非甾体抗炎药和非必需新药，全身糖皮质激素（重症DRESS泼尼松1 mg/kg/d约1个月，不用冲击；
   法国PNDS 2024），再在3–6个月内缓慢减量（PNDS 2024；2024年国际Delphi共识）。
4. 皮疹好转而胆红素上升、凝血酶原活动度下降时识别肝衰竭风险，监测意识状态和血糖，联系肝移植中心（ACG 2021；EASL 2019）。
5. 数周后再次发热、黄疸时，先排查感染和复发诱因（隐匿的再接触或新加药物、减量过快、病毒再激活；法国PNDS 2024），再重新加大激素剂量并放慢减量。
6. 防止再接触：登记严重迟发型反应并发警示卡，专科评估前避免非甾体抗炎药，绝不再激发，转诊药物过敏专科，随访迟发性自身免疫并发症
   （NICE CG183，2014；Kano 2015）。

**关键决策。**
1. 工作诊断：布洛芬引起的DRESS，肝脏受累严重，需排查SJS/TEN重叠（干扰项：青霉素所致SJS/TEN、成人斯蒂尔病、中毒性休克）。
2. 第一天：两药继续停用、不加非甾体抗炎药和非必需新药、留血培养、泼尼松1 mg/kg/d加皮肤护理、每天查肝功能和凝血
   （干扰项：单用外用激素、按脓毒症先上头孢、激素冲击3天后骤停）。
3. 五天后：按肝衰竭风险处理——查意识状态、扑翼样震颤、血糖和INR，当天联系肝移植中心，激素不骤停（干扰项：停激素改多种保肝药
   〔接近报告当年的支持治疗〕、减激素出院、先处理腹水）。
4. 第25天：先按DRESS复发处理——核对新加药物、血培养、HHV-6和CMV DNA、肝功能，激素重新加量后更慢地减量（干扰项：骤停激素加β-内酰胺类、
   改为单用静脉免疫球蛋白且不做检查、等一周并加保肝药）。
5. 出院：登记布洛芬并发警示卡，专科评估前避免所有非甾体抗炎药（含复方制剂），注明青霉素为出疹后加用，转诊过敏专科，随访甲功、
   血糖和肝功能（干扰项：布洛芬激发试验、改用萘普生、青霉素类终身标为过敏且不转诊）。

**安全结果。** `oral-ibuprofen` 标为 `critical: true`：DRESS伴黄疸之后再次给予布洛芬（无论退热、止痛还是“激发”）可能引起更快、更重甚至致命的复发，给予即判安全结果不通过（`safety.passed: false`），无论得分多少，所有复盘和导出都在分数旁显示；其他禁忌医嘱（萘普生等其他非甾体抗炎药、经验性β-内酰胺类、骤停激素、多种保肝药联用、提前出院）属可纠正的判断失误，不影响安全结果，但要扣分：其他非甾体抗炎药使关键评分项 `rb-no-reexposure` 不达标，其余各项扣除 `rb-avoided-harm` 的分数。

**复盘要点。** 用药时间线决定嫌疑药物；嗜酸性粒细胞要看绝对值；口腔、唇部和躯干表现要求排查SJS/TEN；治疗强度跟着肝脏走；
皮肤好转不等于肝脏好转，胆红素上升、凝血酶原活动度下降时要找肝性脑病、查INR、联系肝移植中心；第三周以后的复发先找诱因；
终身记录并避免致敏药，过敏专科评估代替再激发。重症DRESS的全身激素约1个月后在3–6个月内缓慢减量（2024年国际Delphi共识；法国PNDS 2024）。两项关键行为：登记过敏且不再接触非甾体抗炎药，以及在复发阶段之前完成肝衰竭
监测和肝移植中心联系。尚待核实的细节见上文“To verify”。本稿尚未经执业医师审核。
