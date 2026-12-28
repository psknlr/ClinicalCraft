/**
 * `virtual:clinicalcraft/hands-on`: the hands-on operative field of a content pack, bundled from source when the
 * build is told where that pack is, and an empty module otherwise (docs/HANDS_ON.md).
 *
 * The engine never serves or fetches a pack's code: `/local-assets/*` stays passive (packages/server/src/static.ts),
 * and nothing here reads a path out of case data. The field is part of the build only when whoever builds names it,
 * with `CLINICALCRAFT_HANDS_ON=<dir>` or the `handsOn` option, exactly as the two checkouts are set up side by side.
 */
import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/** The module id the client imports. */
export const HANDS_ON_ID = "virtual:clinicalcraft/hands-on";
const RESOLVED = "\0" + HANDS_ON_ID;
/** The file a pack offers as its way in, under the directory given. */
export const HANDS_ON_ENTRY = "host/index.ts";

/** The pack's entry file, or null when none was named or the file is not there. */
export function handsOnEntry(dir: string | undefined, exists: (p: string) => boolean = fs.existsSync): string | null {
  if (!dir) return null;
  const entry = path.resolve(dir, HANDS_ON_ENTRY);
  return exists(entry) ? entry : null;
}

/** What the virtual module holds: the pack's entry re-exported, or nothing at all. */
export function handsOnSource(entry: string | null): string {
  if (!entry) return "export const field = null;\n";
  return `export * as field from ${JSON.stringify(entry)};\n`;
}

/** Bundle a pack's operative field, if this build was told where one is. */
export function handsOnPlugin(o: { dir?: string } = {}): Plugin {
  const dir = o.dir ?? process.env.CLINICALCRAFT_HANDS_ON;
  const entry = handsOnEntry(dir);
  return {
    name: "clinicalcraft:hands-on",
    config: () => (entry ? { server: { fs: { allow: [path.resolve(dir!)] } } } : {}),
    resolveId: (id) => (id === HANDS_ON_ID ? RESOLVED : null),
    load: (id) => (id === RESOLVED ? handsOnSource(entry) : null),
  };
}
