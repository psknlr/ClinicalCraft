/** The hands-on operative field, bundled by the Vite plugin in src/build/hands-on-plugin.ts (docs/HANDS_ON.md). */
declare module "virtual:clinicalcraft/hands-on" {
  import type { HandsOnModule } from "./operative/hands-on.js";
  /** The pack's field, or null when this build carries none. */
  export const field: HandsOnModule | null;
}
