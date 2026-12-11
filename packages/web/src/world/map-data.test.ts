/**
 * `MapLayers.locate` (map-data.ts): the label a waypoint shows for a member of staff.
 */
import { describe, expect, it } from "vitest";
import { MapLayers } from "./map-data.js";
import type { VoxelWorld } from "./voxel-world.js";

const world = (locale: string) =>
  ({
    facility: {
      patientSlots: [],
      rooms: [],
      buildings: [],
      staff: [
        { id: "doc-ito", role: "attending", x: 2, z: 3, name: { en: "Dr Ito (surgeon)", "zh-CN": "伊藤医生（主刀）" } },
        { id: "nurse-lin", role: "nurse", x: 4, z: 5, name: { en: "Lin Xiao", "zh-CN": "林晓" } },
      ],
    },
    ctx: { placements: new Map(), npcs: new Map() },
    levels: { multi: false, list: [] },
    level: "ground",
    locale,
    S: { patient: "Patient" },
    spawn: { x: 0, z: 0 },
    people: { patients: new Map() },
  }) as unknown as VoxelWorld;

describe("locate: a member of staff's waypoint label", () => {
  it("the role and the name; a name the facility already qualifies in brackets alone — in both languages", () => {
    const en = new MapLayers(world("en"));
    expect(en.locate("doc-ito")).toEqual({ x: 2, z: 3, label: "Dr Ito (surgeon)" });
    expect(en.locate("nurse-lin")).toEqual({ x: 4, z: 5, label: "Nurse · Lin Xiao" });
    const zh = new MapLayers(world("zh-CN"));
    expect(zh.locate("doc-ito")?.label).toBe("伊藤医生（主刀）");
    expect(zh.locate("nurse-lin")?.label).toBe("护士 · 林晓");
  });
});
