/**
 * Web content (docs/EMBODIED.md §11). The case library is an index bundled
 * at build time (`virtual:clinicalcraft/case-index`: the Vite plugin in
 * src/build indexes packages/content with the shared `caseIndexEntry`
 * builder) — exactly what the library cards, filters and facility choice
 * need. Each full case is its own lazy chunk (non-eager `import.meta.glob`),
 * loaded on demand (`loadCase`): validated with `parseCase`, cached (LRU),
 * with bounded concurrency and a per-case status for the UI (a failed chunk
 * cannot be retried in place — browsers remember a failed `import()` for the
 * page's lifetime — so the UI offers a reload for it). Cases offered
 * by `clinicalcraft serve` join the index from its paginated listing
 * (`GET /api/content/cases`) and load from `/api/content/cases/:id`; an
 * older server without the listing has its cases fetched in full. A server
 * case comes without its reference solution: a start in a place in its care
 * team fetches beside it what that start needs (`placeReady`:
 * `GET /api/content/cases/:id/place-path`).
 * Facilities, room templates and equipment catalogs stay bundled (small;
 * the world needs them at once); facilities that place room templates are
 * compiled here (`compileFacility`), so the world only sees flat facilities.
 */
import { canCompleteWith, caseIndexEntry, compareLibraryOrder, createLimiter, libraryOrder, mapLimit, normalizeIndexEntry, type CaseIndexEntry } from "@clinicalcraft/agent";
import {
  ClinicalActionSchema,
  compileFacility,
  facilityCapabilities,
  parseCase,
  parseCatalog,
  parseFacility,
  parseRoomTemplate,
  standInOf,
  withPlacePath,
  type CaseDefinition,
  type ClinicalAction,
  type EquipmentCatalog,
  type FacilityDefinition,
  type RoomTemplate,
} from "@clinicalcraft/core";
import { CASE_FOLDERS, CASE_INDEX, CASE_INDEX_ISSUES } from "virtual:clinicalcraft/case-index";

const caseModules = import.meta.glob("../../../content/cases/*/case.json", { import: "default" }) as Record<string, () => Promise<unknown>>;
const facilityFiles = import.meta.glob("../../../content/facilities/*.json", { eager: true, import: "default" }) as Record<string, unknown>;
const catalogFiles = import.meta.glob("../../../content/catalogs/*.json", { eager: true, import: "default" }) as Record<string, unknown>;
const templateFiles = import.meta.glob("../../../content/templates/*.json", { eager: true, import: "default" }) as Record<string, unknown>;

/** What the case library shows: the case's index entry, and where the full case comes from. */
export interface CaseCard extends CaseIndexEntry {
  /** "server": from `clinicalcraft serve`'s contentDirs (`/api/content/*`), not bundled; no reference solution. */
  source: "bundled" | "server";
}

/** Where a full case stands: not requested, on its way, loaded (in the cache), invalid, or failed to load (retry possible). */
export type CaseStatus = "idle" | "loading" | "ready" | "invalid" | "failed";

/** The result of `loadCase`. */
export type CaseLoad = { ok: true; def: CaseDefinition } | { ok: false; reason: "unknown" | "invalid" | "failed"; issues: string[] };

/** Content `clinicalcraft serve` offers as full documents (`/api/content/*` payloads), to add to the bundle. */
export interface ServerContent {
  cases: unknown[];
  facilities: unknown[];
  catalogs: unknown[];
}

/** What a content index is built from (the bundle, or test data). */
export interface ContentSources {
  /** Index entries of the bundled cases. */
  entries: readonly CaseIndexEntry[];
  /** Loader of each bundled case's raw JSON, by id. */
  loaders: ReadonlyMap<string, () => Promise<unknown>>;
  /** Facility JSON documents by file name. */
  facilities: Readonly<Record<string, unknown>>;
  /** Equipment catalog JSON documents by file name. */
  catalogs: Readonly<Record<string, unknown>>;
  /** Room template JSON documents by file name (facilities' `instances` are compiled with them). */
  templates?: Readonly<Record<string, unknown>>;
  /** Problems found while indexing. */
  issues?: readonly string[];
}

export interface ContentOptions {
  /** Full cases loading at once (default 4). */
  concurrency?: number;
  /** Full cases kept in memory (default 24; the case being played is held by the game anyway). */
  cacheSize?: number;
}

export interface ContentIndex {
  /** The library, in library order. */
  cards: CaseCard[];
  facilities: Map<string, FacilityDefinition>;
  catalogs: Map<string, EquipmentCatalog>;
  issues: string[];
  /** The full case when it is loaded (and valid), else null — never starts a load. */
  peekCase(id: string): CaseDefinition | null;
  /** Load, validate and cache a full case (one request per case at a time; failures may be retried). */
  loadCase(id: string): Promise<CaseLoad>;
  caseStatus(id: string): CaseStatus;
  /** Validation issues of an invalid case, or the error of a failed load. */
  caseIssues(id: string): string[];
  /** Called whenever a case's status changes. Returns an unsubscribe function. */
  onCaseStatus(listener: (id: string, status: CaseStatus) => void): () => void;
  catalogsFor(facility: FacilityDefinition): EquipmentCatalog[];
  /**
   * Facilities that can host a case: a slot accepting its setting (clinic-v4 only for outpatient cases)
   * and every objective and decision completable with the facility's equipment (the index entry's
   * `capabilityNeeds`, the same verdict as core's `caseCapabilityGaps` on the full case).
   */
  facilitiesFor(card: CaseCard): FacilityDefinition[];
  defaultFacility(card: CaseCard): FacilityDefinition | null;
  /**
   * Add index entries from a server listing (validated with `normalizeIndexEntry`; bundled and known
   * ids are never replaced); `fetchCase` loads one in full when it is needed. Returns the number added.
   */
  addServerEntries(entries: readonly unknown[], fetchCase: (id: string) => Promise<unknown>): number;
  /**
   * Add full server documents (validated with the core parsers; bundled ids are never replaced).
   * Returns the number of cases, facilities and catalogs added.
   */
  addServerContent(payload: ServerContent): number;
}

function fmt(file: string, issues: { path: string; message: string }[]): string[] {
  return issues.slice(0, 6).map((i) => `${file.replace(/^.*content\//, "")}: ${i.path || "(root)"} — ${i.message}`);
}

/** 16 hex digits of two FNV-1a hashes: a version stamp for server documents that come without an index entry. */
function hashText(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x01000193) ^ (b >>> 15);
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** A content index over the given sources (the app uses `loadContent()`; tests build their own). */
export function createContentIndex(sources: ContentSources, options: ContentOptions = {}): ContentIndex {
  const issues: string[] = [...(sources.issues ?? [])];
  const cards: CaseCard[] = libraryOrder(sources.entries.map((e) => ({ ...e, source: "bundled" as const })));
  const known = new Set(cards.map((c) => c.id));
  const loaders = new Map(sources.loaders);
  const cacheSize = Math.max(1, options.cacheSize ?? 24);
  const limit = createLimiter(options.concurrency ?? 4);

  const catalogs = new Map<string, EquipmentCatalog>();
  const catalogEntries = Object.entries(sources.catalogs).sort(([a], [b]) => (a.endsWith("/materials.json") ? -1 : b.endsWith("/materials.json") ? 1 : a.localeCompare(b)));
  for (const [file, json] of catalogEntries) {
    const r = parseCatalog(json);
    if (r.ok) catalogs.set(r.value.id, r.value);
    else issues.push(...fmt(file, r.issues));
  }
  const templates = new Map<string, RoomTemplate>();
  for (const [file, json] of Object.entries(sources.templates ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    const r = parseRoomTemplate(json);
    if (r.ok) templates.set(r.value.id, r.value);
    else issues.push(...fmt(file, r.issues));
  }
  /** A parsed facility, flat: room-template instances compiled (null and issues reported when it does not compile). */
  const flat = (file: string, f: FacilityDefinition): FacilityDefinition | null => {
    const compiled = compileFacility(f, templates);
    if (compiled.ok) return compiled.facility;
    issues.push(...fmt(file, compiled.issues.filter((i) => i.severity === "error")));
    return null;
  };
  const facilities = new Map<string, FacilityDefinition>();
  for (const [file, json] of Object.entries(sources.facilities)) {
    const r = parseFacility(json);
    const f = r.ok ? flat(file, r.value) : null;
    if (f) facilities.set(f.id, f);
    else if (!r.ok) issues.push(...fmt(file, r.issues));
  }

  /* ---- full cases ---------------------------------------------------- */

  const cache = new Map<string, CaseDefinition>(); // LRU: least recently used first
  const invalid = new Map<string, string[]>();
  const failed = new Map<string, string[]>();
  const running = new Map<string, Promise<CaseLoad>>();
  const listeners = new Set<(id: string, status: CaseStatus) => void>();

  const caseStatus = (id: string): CaseStatus =>
    cache.has(id) ? "ready" : invalid.has(id) ? "invalid" : running.has(id) ? "loading" : failed.has(id) ? "failed" : "idle";
  const notify = (id: string) => {
    const status = caseStatus(id);
    for (const fn of listeners) {
      try {
        fn(id, status);
      } catch (err) {
        console.error(err);
      }
    }
  };
  const remember = (id: string, def: CaseDefinition) => {
    cache.delete(id);
    cache.set(id, def);
    while (cache.size > cacheSize) cache.delete(cache.keys().next().value!);
  };

  const loadCase = (id: string): Promise<CaseLoad> => {
    const hit = cache.get(id);
    if (hit) {
      remember(id, hit);
      return Promise.resolve({ ok: true, def: hit });
    }
    const bad = invalid.get(id);
    if (bad) return Promise.resolve({ ok: false, reason: "invalid", issues: bad });
    const pending = running.get(id);
    if (pending) return pending;
    const load = loaders.get(id);
    if (!load) return Promise.resolve({ ok: false, reason: "unknown", issues: [] });
    failed.delete(id);
    const task = limit(async (): Promise<CaseLoad> => {
      const raw = await load();
      if (!raw || typeof raw !== "object") throw new Error("empty case document");
      const r = parseCase(raw);
      if (!r.ok || r.value.id !== id) {
        const found = r.ok ? [`cases/${id}/case.json: id — the document is case "${r.value.id}"`] : fmt(`cases/${id}/case.json`, r.issues);
        invalid.set(id, found);
        return { ok: false, reason: "invalid", issues: found };
      }
      remember(id, r.value);
      return { ok: true, def: r.value };
    })
      .catch((err: unknown): CaseLoad => {
        const message = [errorText(err)];
        failed.set(id, message);
        return { ok: false, reason: "failed", issues: message };
      })
      .finally(() => {
        running.delete(id);
        notify(id);
      });
    running.set(id, task);
    notify(id);
    return task;
  };

  /* ---- facility choice ------------------------------------------------ */

  const catalogsFor = (facility: FacilityDefinition): EquipmentCatalog[] => {
    const listed = (facility.catalogs ?? []).map((id) => catalogs.get(id)).filter((c): c is EquipmentCatalog => !!c);
    return listed.length ? listed : [...catalogs.values()];
  };
  const capabilities = new Map<string, ReadonlySet<string>>();
  const capabilitiesOf = (f: FacilityDefinition): ReadonlySet<string> => {
    let caps = capabilities.get(f.id);
    if (!caps) {
      caps = facilityCapabilities(f, catalogsFor(f));
      capabilities.set(f.id, caps);
    }
    return caps;
  };
  const facilitiesFor = (c: CaseCard): FacilityDefinition[] =>
    [...facilities.values()].filter((f) => {
      if (f.id === "clinic-v4" && c.setting !== "outpatient") return false;
      if (!(f.patientSlots.some((s) => s.accepts.includes(c.setting as never)) || f.id === c.facility)) return false;
      return f.id === c.facility || canCompleteWith(c, capabilitiesOf(f));
    });
  const defaultFacility = (c: CaseCard): FacilityDefinition | null => {
    const options = facilitiesFor(c);
    return (c.facility ? options.find((f) => f.id === c.facility) : undefined) ?? options.find((f) => f.id === "general-hospital") ?? options[0] ?? null;
  };

  /* ---- server content ------------------------------------------------- */

  const addCard = (card: CaseCard) => {
    cards.push(card);
    known.add(card.id);
  };

  const addServerEntries = (entries: readonly unknown[], fetchCase: (id: string) => Promise<unknown>): number => {
    let added = 0;
    for (const raw of entries) {
      const entry = normalizeIndexEntry(raw);
      if (!entry || known.has(entry.id)) continue;
      addCard({ ...entry, source: "server" });
      loaders.set(entry.id, () => fetchCase(entry.id));
      added++;
    }
    // Server cases take their place in the library order (not appended at the end).
    if (added) cards.sort(compareLibraryOrder);
    return added;
  };

  const addServerContent = (payload: ServerContent): number => {
    let added = 0;
    for (const json of payload.catalogs) {
      const r = parseCatalog(json);
      if (r.ok && !catalogs.has(r.value.id)) {
        catalogs.set(r.value.id, r.value);
        added++;
      } else if (!r.ok) issues.push(...fmt("server catalog", r.issues));
    }
    for (const json of payload.facilities) {
      const r = parseFacility(json);
      if (r.ok && !facilities.has(r.value.id)) {
        // the server sends compiled facilities; one that still places templates is compiled with the bundled ones
        const f = flat("server facility", r.value);
        if (!f) continue;
        facilities.set(f.id, f);
        added++;
      } else if (!r.ok) issues.push(...fmt("server facility", r.issues));
    }
    for (const json of payload.cases) {
      const entry = caseIndexEntry(json, hashText(JSON.stringify(json)));
      if (!entry || known.has(entry.id)) continue;
      const r = parseCase(json);
      if (!r.ok) {
        issues.push(...fmt(`server case ${entry.id}`, r.issues));
        continue;
      }
      addCard({ ...entry, source: "server" });
      loaders.set(entry.id, async () => json);
      remember(entry.id, r.value);
      added++;
    }
    cards.sort(compareLibraryOrder);
    capabilities.clear();
    return added;
  };

  return {
    cards,
    facilities,
    catalogs,
    issues,
    peekCase: (id) => cache.get(id) ?? null,
    loadCase,
    caseStatus,
    caseIssues: (id) => invalid.get(id) ?? failed.get(id) ?? [],
    onCaseStatus: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    catalogsFor,
    facilitiesFor,
    defaultFacility,
    addServerEntries,
    addServerContent,
  };
}

/** The bundled cases' loaders by id (index folder → glob chunk). */
function bundledLoaders(): Map<string, () => Promise<unknown>> {
  const byFolder = new Map(Object.entries(caseModules).map(([file, load]) => [file.split("/").at(-2)!, load]));
  const loaders = new Map<string, () => Promise<unknown>>();
  for (const [id, folder] of Object.entries(CASE_FOLDERS)) {
    const load = byFolder.get(folder);
    if (load) loaders.set(id, load);
  }
  return loaders;
}

/** What the bundle holds: the case index, the lazy case chunks, facilities and catalogs. */
export function bundledSources(): ContentSources {
  return { entries: CASE_INDEX, loaders: bundledLoaders(), facilities: facilityFiles, catalogs: catalogFiles, templates: templateFiles, issues: CASE_INDEX_ISSUES };
}

let bundled: ContentIndex | null = null;

/** The app's content index: the bundled library (one instance per page). */
export function loadContent(): ContentIndex {
  bundled ??= createContentIndex(bundledSources());
  return bundled;
}

/** `GET` a JSON document (null on any failure). */
export type JsonGetter = (url: string) => Promise<unknown>;

/**
 * Fetch a full case from `clinicalcraft serve` (`GET /api/content/cases/:id`;
 * the browser revalidates its cached copy with the ETag). Throws with the
 * server's message (unknown or invalid case) or the HTTP status.
 */
export async function fetchServerCase(id: string, timeoutMs = 20_000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // `?spoilers=1`: with a published case's source — the web shows it only once the case is complete (sources panel, debrief).
    const res = await fetch(`/api/content/cases/${encodeURIComponent(id)}?spoilers=1`, { signal: ctrl.signal, headers: { accept: "application/json" } });
    const json = (res.headers.get("content-type") ?? "").includes("json") ? ((await res.json().catch(() => null)) as { error?: { message?: unknown } } | null) : null;
    if (res.ok && json && typeof json === "object") return json;
    throw new Error(typeof json?.error?.message === "string" ? json.error.message : `HTTP ${res.status}`);
  } finally {
    clearTimeout(timer);
  }
}

const LEGACY_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
/** Server listing pages fetched at most (× 200 entries). */
const MAX_LISTING_PAGES = 50;

/** Every entry of the server's paginated case index, or null when it has none (an older server). */
async function serverIndexEntries(get: JsonGetter): Promise<unknown[] | null> {
  const entries: unknown[] = [];
  for (let page = 0; page < MAX_LISTING_PAGES; page++) {
    const body = (await get(`/api/content/cases?offset=${entries.length}&limit=200`)) as { items?: unknown; total?: unknown } | null;
    if (!body || typeof body !== "object" || !Array.isArray(body.items) || typeof body.total !== "number") return page === 0 ? null : entries;
    entries.push(...body.items);
    if (body.items.length === 0 || entries.length >= body.total) break;
  }
  return entries;
}

/**
 * Add what `clinicalcraft serve` offers beyond the bundle — facilities and
 * catalogs from `GET /api/content/index`, cases from its paginated index
 * (`GET /api/content/cases`, loaded in full only when needed: `fetchCase`,
 * default `GET /api/content/cases/:id` through `get`). An older server
 * without the listing has its new cases fetched in full (4 at a time).
 * Returns the number of cases, facilities and catalogs added.
 */
export async function loadServerContent(index: ContentIndex, get: JsonGetter, fetchCase?: (id: string) => Promise<unknown>): Promise<number> {
  const listing = (await get("/api/content/index")) as { cases?: { id?: unknown }[]; facilities?: { id?: unknown }[]; catalogs?: { id?: unknown }[] } | null;
  if (!listing || typeof listing !== "object") return 0;
  const ids = (list: { id?: unknown }[] | undefined) => (Array.isArray(list) ? list.map((x) => x?.id).filter((id): id is string => typeof id === "string" && LEGACY_ID.test(id)) : []);
  const fetchAll = async (kind: string, wanted: string[]) => (await mapLimit(wanted, 4, (id) => get(`/api/content/${kind}/${encodeURIComponent(id)}`))).filter((x) => x !== null && typeof x === "object");
  const catalogs = await fetchAll("catalogs", ids(listing.catalogs).filter((id) => !index.catalogs.has(id)));
  const facilities = await fetchAll("facilities", ids(listing.facilities).filter((id) => !index.facilities.has(id)));
  let added = index.addServerContent({ cases: [], facilities, catalogs });
  const entries = await serverIndexEntries(get);
  if (entries) {
    const full =
      fetchCase ??
      (async (id: string) => {
        const doc = await get(`/api/content/cases/${encodeURIComponent(id)}?spoilers=1`);
        if (!doc || typeof doc !== "object") throw new Error(`the server did not send case "${id}"`);
        return doc;
      });
    return added + index.addServerEntries(entries, full);
  }
  const known = new Set(index.cards.map((c) => c.id));
  const cases = await fetchAll("cases", ids(listing.cases).filter((id) => !known.has(id)));
  added += index.addServerContent({ cases, facilities: [], catalogs: [] });
  return added;
}

/** Most actions a place path may carry (a case's reference solution is far shorter). */
const MAX_PLACE_PATH = 5000;

/**
 * The place path a server sent for a case (`{id, path}`, untrusted): every action valid, or null — never a path for
 * another case, and never part of one (a path with an action dropped would join the team along another path).
 */
export function placePathOf(body: unknown, id: string): ClinicalAction[] | null {
  const b = body && typeof body === "object" ? (body as { id?: unknown; path?: unknown }) : null;
  if (!b || b.id !== id || !Array.isArray(b.path) || b.path.length > MAX_PLACE_PATH) return null;
  const path: ClinicalAction[] = [];
  for (const a of b.path) {
    const r = ClinicalActionSchema.safeParse(a);
    if (!r.success) return null;
    path.push(r.data as ClinicalAction);
  }
  return path;
}

/**
 * Why a case's place path could not be had (`PlacePathError.kind`): the server answered with an error (`http`, its
 * status — 404 from a server without the endpoint), nothing came back in time (`timeout`), the request failed
 * (`network`), or what came back is not this case's path (`malformed`). The app words each in the UI language.
 */
export type PlacePathFailure = "http" | "timeout" | "network" | "malformed";

/** A place path that could not be had: its kind and HTTP status, worded by the app; `message` (the cause as it came) is for the console only. */
export class PlacePathError extends Error {
  constructor(
    readonly kind: PlacePathFailure,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "PlacePathError";
  }
}

/**
 * `GET /api/content/cases/:id/place-path` from `clinicalcraft serve`: the part of a case's reference solution a place
 * in its care team needs. Throws a `PlacePathError`: the HTTP status, a timeout, a failed request, an answer not JSON.
 */
export async function fetchPlacePath(id: string, timeoutMs = 20_000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`/api/content/cases/${encodeURIComponent(id)}/place-path`, { signal: ctrl.signal, headers: { accept: "application/json" } });
    const json = (res.headers.get("content-type") ?? "").includes("json") ? ((await res.json().catch(() => null)) as { error?: { message?: unknown } } | null) : null;
    if (res.ok && json && typeof json === "object") return json;
    const said = typeof json?.error?.message === "string" ? json.error.message : `HTTP ${res.status}`;
    throw new PlacePathError(res.ok ? "malformed" : "http", said, res.status);
  } catch (err) {
    if (err instanceof PlacePathError) throw err;
    if (ctrl.signal.aborted) throw new PlacePathError("timeout", `no place path for case "${id}" within ${timeoutMs} ms`);
    throw new PlacePathError("network", err instanceof Error ? err.message : String(err));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A case ready for a start in a place in its care team (docs/TEAM.md §1): a bundled case carries its reference
 * solution; a case `clinicalcraft serve` sends comes without it — and a place joins the team along it, and the stand-in
 * surgeon works from its operative steps, even where nothing is joined (a case that starts in the team's phase) — so
 * its place path is fetched beside it (`fetchPath`, default `fetchPlacePath`) and put in as its solution (core
 * `withPlacePath`): core's own start then joins exactly as it does for the full case, and the stand-in works from the
 * same steps. Never the rest of the solution. A case that carries its solution, or offers no place in its team (no
 * team, no stand-in surgeon), is as it is. Throws a `PlacePathError`.
 */
export async function placeReady(def: CaseDefinition, fetchPath: (id: string) => Promise<unknown> = fetchPlacePath): Promise<CaseDefinition> {
  if (!needsPlacePath(def)) return def;
  const path = placePathOf(await fetchPath(def.id), def.id);
  if (!path) throw new PlacePathError("malformed", `the server sent no place path for case "${def.id}"`);
  return withPlacePath(def, path);
}

/** Whether a case needs its place path fetched for a start in a place (`placeReady`): a team with a stand-in surgeon, and no solution of its own. */
export function needsPlacePath(def: CaseDefinition): boolean {
  return !!def.team && !!standInOf(def) && def.solution.length === 0;
}

/**
 * The place paths of the cases `clinicalcraft serve` sends without their solution (docs/TEAM.md §1), one fetch per case
 * at a time: the intro's place picker begins it the first time it shows such a case (`prefetch`), so it judges each
 * place's part in the operation as the start will; the start waits for the same fetch (`ready`). What came is kept
 * for the case as it was loaded (a case loaded again is fetched again); a fetch that failed is asked again by the next
 * start, never by the picker.
 */
export interface PlacePaths {
  /** The case ready for a start in a place (`placeReady`): the fetch under way or done, else a new one. Throws a `PlacePathError`. */
  ready(def: CaseDefinition): Promise<CaseDefinition>;
  /** Begins the fetch for a case that needs one (`needsPlacePath`), unless one is under way, came or failed. */
  prefetch(def: CaseDefinition): void;
  /** The case with its place path once it has come; the case as it is until then (or when it needs none). */
  peek(def: CaseDefinition): CaseDefinition;
  /** Whether a start in a place would wait for this case's path to come (it needs one and has none yet). */
  waiting(def: CaseDefinition): boolean;
}

/**
 * The place paths a page fetches (`PlacePaths`): `fetchPath` asks the server (default `fetchPlacePath`), and `fetched`
 * hears each case whose path came — the picker draws its rows again.
 */
export function placePaths(fetchPath: (id: string) => Promise<unknown> = fetchPlacePath, fetched: (id: string) => void = () => undefined): PlacePaths {
  type Entry = { base: CaseDefinition; ready: Promise<CaseDefinition>; def?: CaseDefinition; failed?: true };
  const entries = new Map<string, Entry>();
  const begin = (def: CaseDefinition): Entry => {
    const entry: Entry = { base: def, ready: placeReady(def, fetchPath) };
    entries.set(def.id, entry);
    entry.ready.then(
      (full) => {
        if (entries.get(def.id) !== entry) return;
        entry.def = full;
        fetched(def.id);
      },
      () => {
        if (entries.get(def.id) === entry) entry.failed = true;
      },
    );
    return entry;
  };
  const current = (def: CaseDefinition): Entry | undefined => {
    const entry = entries.get(def.id);
    return entry?.base === def ? entry : undefined;
  };
  return {
    ready: (def) => {
      if (!needsPlacePath(def)) return Promise.resolve(def);
      const entry = current(def);
      return (entry && !entry.failed ? entry : begin(def)).ready;
    },
    prefetch: (def) => {
      if (needsPlacePath(def) && !current(def)) begin(def);
    },
    peek: (def) => current(def)?.def ?? def,
    waiting: (def) => needsPlacePath(def) && !current(def)?.def,
  };
}
