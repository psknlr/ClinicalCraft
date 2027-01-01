/**
 * The two walkable hospitals as data: every facility's room templates expanded into the flat form the world draws,
 * and the equipment catalogues they use. Read from packages/content, checked against the schemas.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compileFacility, EquipmentCatalogSchema, FacilitySchema, RoomTemplateSchema, type EquipmentCatalog, type FacilityDefinition } from "@clinicalcraft/core";

export const CONTENT = process.env.CC_CONTENT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../content");
export const HOSPITALS = ["general-hospital", "teaching-hospital"] as const;

const read = (file: string): unknown => JSON.parse(fs.readFileSync(path.join(CONTENT, file), "utf8"));
const all = (dir: string): string[] => fs.readdirSync(path.join(CONTENT, dir)).filter((f) => f.endsWith(".json")).sort().map((f) => `${dir}/${f}`);

export function readHospitals(ids: readonly string[] = HOSPITALS): { facilities: FacilityDefinition[]; catalogs: EquipmentCatalog[] } {
  const first = "catalogs/materials.json";
  const catalogs = [first, ...all("catalogs").filter((f) => f !== first)].map((f) => EquipmentCatalogSchema.parse(read(f)));
  const templates = all("templates").map((f) => RoomTemplateSchema.parse(read(f)));
  const facilities = ids.map((id) => {
    const made = compileFacility(FacilitySchema.parse(read(`facilities/${id}.json`)), templates);
    if (!made.ok) throw new Error(`${id}: ${made.issues.map((i) => `${i.path} ${i.message}`).join("; ")}`);
    return made.facility;
  });
  return { facilities, catalogs };
}
