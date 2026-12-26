import { afterEach, describe, expect, it, vi } from "vitest";
import type { WebGLRenderer } from "three";
import type { WorldOptions } from "../contracts.js";
import { conversationPortraits } from "./portraits.js";

afterEach(() => vi.unstubAllGlobals());

describe("conversation portraits", () => {
  it("does not cache an unavailable portrait while the WebGL context is lost", async () => {
    const isContextLost = vi.fn(() => true);
    const getContext = vi.fn(() => ({ isContextLost }));
    const get2dContext = vi.fn(() => ({}));
    vi.stubGlobal("document", {
      createElement: vi.fn(() => ({ getContext: get2dContext })),
    });

    const renderer = { getContext } as unknown as WebGLRenderer;
    const opts = {
      facility: {},
      patients: [{ slotId: "patient-1", appearance: { skin: "#cba88a" } }],
    } as unknown as WorldOptions;
    const portrait = conversationPortraits(opts, renderer);

    await expect(portrait("patient", "patient-1")).resolves.toBeNull();
    await expect(portrait("patient", "patient-1")).resolves.toBeNull();

    expect(get2dContext).toHaveBeenCalledTimes(2);
    expect(getContext).toHaveBeenCalledTimes(2);
    expect(isContextLost).toHaveBeenCalledTimes(2);
  });
});
