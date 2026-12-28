/** The hands-on plugin: a pack's field is bundled only when the build is told where it is, and never otherwise. */
import { describe, expect, it } from "vitest";
import { handsOnEntry, handsOnPlugin, handsOnSource, HANDS_ON_ID } from "./hands-on-plugin.js";

describe("hands-on field plugin", () => {
  it("has no entry when no directory is named", () => {
    expect(handsOnEntry(undefined)).toBeNull();
    expect(handsOnEntry("")).toBeNull();
  });

  it("has no entry when the directory holds no way in", () => {
    expect(handsOnEntry("/packs/surgerycraft/operate", () => false)).toBeNull();
  });

  it("takes the pack's own entry file", () => {
    const seen: string[] = [];
    const entry = handsOnEntry("/packs/surgerycraft/operate", (p) => (seen.push(p), true));
    expect(entry).toBe("/packs/surgerycraft/operate/host/index.ts");
    expect(seen).toEqual(["/packs/surgerycraft/operate/host/index.ts"]);
  });

  it("gives an empty module without an entry, and the pack's with one", () => {
    expect(handsOnSource(null)).toContain("field = null");
    expect(handsOnSource(null)).not.toContain("import");
    expect(handsOnSource("/packs/op/host/index.ts")).toBe('export * as field from "/packs/op/host/index.ts";\n');
  });

  it("answers only its own module id", () => {
    const p = handsOnPlugin({ dir: undefined });
    const resolve = p.resolveId as (id: string) => string | null;
    const load = p.load as (id: string) => string | null;
    expect(resolve("virtual:clinicalcraft/case-index")).toBeNull();
    const id = resolve(HANDS_ON_ID);
    expect(id).toBe("\0" + HANDS_ON_ID);
    expect(load(id!)).toContain("field = null");
    expect(load("some/other/module.ts")).toBeNull();
  });
});
