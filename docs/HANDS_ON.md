# The hands-on operative field · 可亲手操作的术野

A content pack may carry an **operative field** for its cases: the operation performed with the
pointer, on tissue that is cut, clipped, drilled and sutured, instead of chosen from a list. This
page is the contract between such a pack and the web client. Case 126's laparoscopic window
(`docs/PROCEDURE.md`) is the engine's own operative model and is not affected by anything here.

## 1. What the engine does, and what it never does

- The engine shows the field in a window of its own and records each finished step.
- The engine **never serves or fetches a pack's code**. `/local-assets/*` stays passive
  (`docs/ASSETS.md`), and no path to a script is ever read out of case data. The field is part of
  the web build only when whoever builds names the pack's directory, and it is then the builder's
  own code, bundled from source like any other module.
- The engine does not read the field's state. A step counts when the field says the learner has
  finished it, and the session decides what follows, exactly as for a button in the Treat tab.

## 2. Building with a pack's field

```bash
CLINICALCRAFT_HANDS_ON=../SurgeryCraft/operate npm run build   # or npm run dev
```

The directory must hold `host/index.ts`. With no variable, or no such file, the build carries no
field, the window is never offered and nothing else changes. The plugin is
`packages/web/src/build/hands-on-plugin.ts`; the client sees the module as
`virtual:clinicalcraft/hands-on`.

## 3. What a pack's `host/index.ts` exports

```ts
/** The pack's own number for a case, or null when that case has no operation to perform. */
export function operationOf(caseId: string): number | null;

/** Put the operation into an element and begin. */
export function mount(
  root: HTMLElement,
  caseId: string,
  o: { onStep: (stepId: string) => void; onFound?: (findingId: string) => void; onAsked?: (historyId: string) => void; onEnd?: () => void; lang?: "en" | "zh" },
): Promise<{ dispose(): void; resize(): void; pause(on: boolean): void }>;
```

- `caseId` is the case's own id (`cmcr-1657430`).
- `onStep` fires once for each recorded step, with **the id of the case's intervention for that
  step**. The engine submits `{ type: "intervene", interventionId }` through the learner's usual
  action path. An id the case does not have is refused by the session, like any other bad action.
- `onFound` fires once for each examination the learner makes in the field with their own hands and
  eyes (a tongue looked at, a pulse felt), with **the id of the case's own finding**. The engine
  submits `{ type: "examine", findingId }` through the same path. A field without examinations never
  calls it.
- `onAsked` fires when the learner puts one of the case's own questions to the patient in the field,
  with **the id of the case's own history item**. The engine submits `{ type: "ask", itemId }` once
  through the same path, so the answer is the case's and stands in the transcript.
- A field that needs pictures or models of its own reads them from `/local-assets/` (passive files
  only: `docs/ASSETS.md`), put there by whoever installs the pack.
- `mount` owns everything inside `root`, including its look; it must scope its styles to that
  element. The window calls `dispose()` when it closes and `resize()` when it changes size.
- Both languages come from the pack. The engine passes the learner's language and translates
  nothing of the operation itself.

## 4. What the learner sees

A **Field** button appears beside Surgery while the case has an operation in this build
(`packages/web/src/ui/hud.ts`). The window is `packages/web/src/ui/panels/operative.ts`. A step the
session refuses is reported in the window, and the field is told nothing: it is a view of the
operation, not a second record.

## 5. Limits

- One pack at a time, named at build time. There is no runtime discovery and no per-case path in
  case data.
- A pack's field runs with the app's own permissions, so only build with a pack you trust, as you
  would with any dependency.
- The field is not validated by `cases validate`: it is code, not content. What it claims about an
  operation is the pack's responsibility, and the pack should say whether a clinician has reviewed
  it.
- Fidelity limits of the engine's own operative model (`docs/PROCEDURE.md` §10) apply to a pack's
  field as well: these are teaching models, not calibrated ones.
