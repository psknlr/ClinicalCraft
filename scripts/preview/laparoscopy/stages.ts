/** stages.ts <out dir> <n,n,...> : stills of the operation after n steps of the case's reference path. */
// @ts-nocheck
import { execFileSync } from "node:child_process";
const [, script, out, list] = process.argv;
if (list) for (const n of list.split(",")) execFileSync(process.execPath, [script, out], { stdio: "inherit", env: { ...process.env, OPS: n } });
else {
  const p = await import("./page.js");
  p.run(2.5);
  p.still(`${out}/step-${process.env.OPS}.png`);
  process.exit(0);
}
