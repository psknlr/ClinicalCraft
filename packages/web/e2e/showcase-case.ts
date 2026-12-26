/**
 * Write the laparoscopic fixture case, with a reference path that opens the field, as a case file for
 * `scripts/build-surgery-showcase.mjs` (e2e/operation-page.spec.ts runs this with tsx, from source).
 */
import fs from "node:fs";
import type { ProcedureOp } from "@clinicalcraft/core";
import { lapCholeCase } from "../src/ui/panels/__fixtures__/lap-chole-sit.js";

const reference: ProcedureOp[] = [
  { op: "plan-ports", plan: "three-port-left" },
  { op: "insufflate", pressure: 12 },
  { op: "insert", port: "A", instrument: "laparoscope" },
  { op: "insert", port: "B", instrument: "grasper" },
  { op: "insert", port: "C", instrument: "maryland" },
  { op: "retract", port: "B", structure: "gallbladder-infundibulum", direction: ["patient-left", "caudal"], force: "firm" },
  ...Array.from({ length: 6 }, (): ProcedureOp => ({ op: "dissect", port: "C", region: "hepatocystic-triangle", energy: false })),
];
fs.writeFileSync(process.argv[2], JSON.stringify({ ...lapCholeCase(), solution: reference.map((op) => ({ type: "operate", op })) }));
