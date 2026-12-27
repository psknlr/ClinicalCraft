/**
 * The bedside worked by hand, inside the app (docs/BEDSIDE.md): each case's scene is its own small chunk, the body
 * is fetched once, and an action of the hand goes through the running session like any other of the learner's —
 * answered when the session has taken it, refused it, or been told no at the approval gate.
 */
import { BedsideSceneSchema, isTypical, sceneWithPatterns, type CaseDefinition, type BedsideScene, type ClinicalAction } from "@clinicalcraft/core";
import bodyUrl from "../bedside/human.bin?url";
import { readHuman, type HumanData } from "../bedside/human-data.js";
import type { App } from "./context.js";
import { loadPatterns } from "./patterns.js";
import type { LogEntry } from "./store.js";

const sceneFiles = import.meta.glob("../../../content/bedside/*.json", { import: "default" }) as Record<string, () => Promise<unknown>>;
const scenes = new Map(Object.entries(sceneFiles).map(([file, load]) => [file.slice(file.lastIndexOf("/") + 1, -5), load]));

/** Whether the case can be worked by hand (it has a bedside scene). */
export const bedsideOffered = (caseId: string): boolean => scenes.has(caseId);

/** The scene of the case being played, with its typical examinations if the case was loaded with them. */
export async function loadScene(c: CaseDefinition): Promise<BedsideScene | null> {
  const caseId = c.id, load = scenes.get(caseId);
  if (!load) return null;
  const r = BedsideSceneSchema.safeParse(await load());
  if (!r.success) console.warn(`bedside scene of ${caseId} is not valid`, r.error.issues);
  return r.success ? sceneWithPatterns(r.data, c.exam.some(isTypical) ? await loadPatterns(c) : null) : null;
}

let body: Promise<HumanData> | null = null;
/** The body every patient is shaped from: fetched once (a failed fetch may be tried again). */
export function loadBody(): Promise<HumanData> {
  body ??= (async () => {
    const res = await fetch(bodyUrl);
    if (!res.ok || !res.body) throw new Error(`body: ${res.status}`);
    const raw = await res.arrayBuffer(), head = new Uint8Array(raw, 0, 2);
    // some servers unpack it on the way
    const packed = head[0] === 0x1f && head[1] === 0x8b;
    return readHuman(packed ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : raw);
  })().catch((err: unknown) => {
    body = null;
    throw err;
  });
  return body;
}

export type Settled = { ok: true } | { ok: false; message: string };

/** Submit a learner action and wait for what the session makes of it. */
export function actAndSettle(app: Pick<App, "act" | "game">, action: ClinicalAction): Promise<Settled> {
  const session = app.game?.session;
  if (!session) return Promise.resolve({ ok: false, message: "" });
  const store = session.store, before = session.session.state.seq;
  return new Promise((resolve) => {
    let id: string | null = null, denied = false;
    const done = (r: Settled): void => {
      offChange();
      offEntry();
      resolve(r);
    };
    const look = (): void => {
      if (id === null) return;
      const why = store.failureOf(id);
      if (why !== undefined) done({ ok: false, message: why });
      else if (session.session.state.seq > before) done({ ok: true });
      else if (denied || app.game?.session !== session) done({ ok: false, message: "" });
    };
    const offEntry = store.onEntry((e: LogEntry) => {
      if (e.kind === "event" && e.event.id === id && e.event.msg.type === "turn_aborted") denied = true;
      look();
    });
    const offChange = store.onChange(look);
    id = app.act(action);
    if (id === null) return done({ ok: false, message: "" });
    look();
  });
}
