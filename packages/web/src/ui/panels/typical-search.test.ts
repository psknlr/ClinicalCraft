/** Typical examinations (docs/BEDSIDE.md) in the Examine tab's search: asked for by name they are done; a loose question still reads "not recorded". */
import { ExamPatternsSchema, parseCase, withPatterns, type CaseDefinition } from "@clinicalcraft/core";
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { resolveExamSearch } from "./conversation.js";

const read = (p: string): unknown => JSON.parse(fs.readFileSync(new URL(`../../../../content/${p}`, import.meta.url), "utf8"));
const smzl = (): CaseDefinition => {
  const p = parseCase(read("cases/smzl-lung-adeno/case.json"));
  if (!p.ok) throw new Error("smzl-lung-adeno does not parse");
  return withPatterns(p.value, ExamPatternsSchema.parse(read("patterns/smzl-lung-adeno.json")));
};

describe("a case with typical examinations", () => {
  const c = smzl(), phase = c.phases[0]!.id, ask = (q: string) => resolveExamSearch(c, q, "zh-CN", phase).resolution;
  it("does the one that is named", () => expect(ask("触诊脾脏")).toEqual({ kind: "id", id: "typical-spleen-pre" }));
  it("offers the closest for a loose question, and nothing for one it does not hold", () => {
    expect(ask("腹部触诊")).toMatchObject({ kind: "ambiguous", ids: ["typical-spleen-pre", "typical-liver-pre"] });
    expect(ask("直肠指诊").kind).toBe("none");
  });
});
