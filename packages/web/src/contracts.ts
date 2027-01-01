/**
 * Contract between the three.js world (src/world, src/atlas, src/shared) and
 * the application/UI layer (src/app, src/ui). The world knows nothing about
 * cases, agents or panels; the UI knows nothing about three.js.
 */
import type { Appearance, EquipmentCatalog, FacilityDefinition, VitalsSnapshot } from "@clinicalcraft/core";

export interface WorldSettings {
  sound: boolean;
  /** View bob / hand sway (V4 "行走动态"). Off = reduced motion. */
  bob: boolean;
  /** Pointer lock on click (off = drag to look). */
  pointer: boolean;
  sensitivity: number;
  /** Render quality: shadows + pixel ratio. */
  quality: "low" | "medium" | "high";
  locale: string;
}

export interface WorldSave {
  facilityId: string;
  position: [number, number, number];
  yaw: number;
  pitch?: number;
  blocks: { cell: [number, number, number]; type: string }[];
}

/** An NPC patient placed in a facility slot. */
export interface WorldPatient {
  slotId: string;
  caseId: string;
  name: string;
  appearance: Appearance;
  posture: "standing" | "sitting" | "lying";
  /** Floating name tag text, e.g. "患者 · 74岁男性". */
  tag: string;
  /**
   * The case's companion (the parent, the spouse…), drawn at the patient's side and going where they go: their
   * look and their tag ("Mother · Li Hua"). No body in the world model.
   */
  companion?: { appearance: Partial<Appearance>; label: string };
}

/**
 * Where the world model has the patient when it is not their own bed space (EMBODIED §8, patient transport):
 * a spot at a device (the CT table, the cath-lab table, a peak-flow station), another bed space, or wherever a
 * transport stopped — in a posture, lying or sitting on a support placement (or standing).
 */
export interface PatientSpot {
  x: number;
  z: number;
  level: string;
  /** Facing (degrees about +Y). */
  rot: number;
  posture: WorldPatient["posture"];
  /** The placement (without `eq:`) the patient lies or sits on — a scanner table, a bed, the trolley; null: standing. */
  support: string | null;
}

export type InteractionTarget =
  | { kind: "patient"; slotId: string; caseId: string; name: string; hint: string }
  | { kind: "staff"; staffId: string; role: string; name: string; hint: string }
  | {
      kind: "equipment";
      placementId: string;
      type: string;
      interaction: "workstation" | "monitor" | "bed" | "device" | "atlas" | "board" | "craft" | "sink" | "storage" | "none";
      capabilities: string[];
      name: string;
      hint: string;
      room: string | null;
    }
  | { kind: "door"; id: string; name: string; hint: string }
  /**
   * An elevator panel (EMBODIED R10): outside the car (`inside: false`) it
   * calls the car (handled by the world: the car door opens); inside, the
   * UI offers the levels to ride to (`WorldApi.rideElevator`). `stops`: the
   * levels the car serves, lowest first; `level`: the panel's level.
   */
  | { kind: "elevator"; connectorId: string; level: string; inside: boolean; name: string; hint: string; stops: string[] };

/** A point in the world: x/z and, in a multi-level facility, its level (default: the facility's default level). */
export interface WorldPoint {
  x: number;
  z: number;
  level?: string;
}

/** A level of the facility as the UI shows it. */
export interface WorldLevel {
  id: string;
  /** Localised name. */
  name: string;
  /** Floor elevation (m). */
  elevation: number;
}

export interface BlockInfo {
  cell: [number, number, number];
  type: string;
}

/**
 * A point of a route planned by the world model (`@clinicalcraft/world`
 * `PathPoint`): `via` names the connector (`connector:<id>`) used to reach it
 * — stairs and ramps are walked, an elevator is ridden.
 */
export interface RoutePoint {
  x: number;
  z: number;
  level: string;
  via?: string;
}

/** A body pose in the world model's convention (yaw 0 looks towards −Z; `level` is a facility level id). */
export interface BodyPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  level: string;
}

/** Where a moved body stopped: `arrived` false when it was aborted, blocked or interrupted by the player. */
export interface BodyMove {
  arrived: boolean;
  pose: BodyPose;
  /** Local detours around obstructions (an NPC in the way, a closed door). */
  replans: number;
}

/** Where a portable placement (a cart) stands now: world coordinates on `level`, `y` = that level's floor. */
export interface EquipmentSpot {
  x: number;
  y: number;
  z: number;
  level: string;
  /** Degrees (default: the placement's own rotation). */
  rot?: number;
}

/** A capture of the 3D viewport (no HUD) as a JPEG. */
export interface FrameCapture {
  mimeType: "image/jpeg";
  /** Base64, without a `data:` prefix. */
  data: string;
  width: number;
  height: number;
  /** The avatar's camera: eye position (`y` = eye height) and orientation. */
  pose: BodyPose;
}

export interface MoveInfo {
  x: number;
  z: number;
  yaw: number;
  region: string;
  roomId: string | null;
  moving: boolean;
  /** Level the avatar stands on and its localised name (multi-level facilities only). */
  level?: string;
  levelName?: string;
}

export type SoundKind = "tap" | "step" | "mine" | "place" | "success" | "door" | "alarm" | "beep";

export interface WorldCallbacks {
  /** `E`/click on an interactive target (doors are handled internally). */
  onInteract(target: InteractionTarget, who?: 0 | 1): void;
  /** Aim changed (for the target tooltip / crosshair). */
  onTarget(target: InteractionTarget | null, block: BlockInfo | null, who?: 0 | 1): void;
  /** Throttled (~10 Hz) movement updates. */
  onMove(info: MoveInfo): void;
  /** Build-zone inventory hook (V4 onBlock): "check" must return whether the player has the block. */
  onBlock(kind: "check" | "mine" | "place", type: string): boolean | void;
  onToast(title: string, body?: string): void;
  onSound(kind: SoundKind): void;
  /** Keyboard shortcuts the world captures while playing (J/M/B/Tab/Esc/digits). */
  onShortcut(action: "journal" | "map" | "inventory" | "pause" | "hotbar" | "chat", arg?: number): void;
  /** Pointer lock lost / window blurred while playing. */
  onPauseRequest(): void;
  /** The player opened or closed a door with E (renderer door id) — embodied mode mirrors it into the world model. */
  onDoor?(doorId: string, open: boolean): void;
  /**
   * The player pressed E on a door the world model locked: true when the app takes it (embodied mode asks
   * the world to `unlock` it — its key rules answer), else the world says it is locked.
   */
  onLockedDoor?(doorId: string): boolean;
}

export interface WorldOptions {
  canvas: HTMLCanvasElement;
  facility: FacilityDefinition;
  catalogs: EquipmentCatalog[];
  patients: WorldPatient[];
  settings: () => WorldSettings;
  saved?: WorldSave | null;
  callbacks: WorldCallbacks;
  /** Live vitals of the patient of a slot (drawn on the live screens — `vitals` / `ecg` — that show that slot's patient). */
  vitals?: (slotId: string) => VitalsSnapshot | null;
  /**
   * Which patient slot the live screen of a placement shows now, asked each time it is drawn (EMBODIED §6, THE
   * screen rule — the world model's `screenPatient`: what the device is connected to where it stands now, a cart
   * wheeled from another bed included): a slot id, or null — nobody ("no patient"). `undefined` (or no function):
   * no world model to ask (clinical mode, the harness), and nothing moves — the bed space it was built beside.
   */
  screenSlot?: (placementId: string) => string | null | undefined;
  /**
   * Equipment GLB/glTF models (EMBODIED §11, docs/ASSETS.md): `baseUrl` of relative model URIs
   * (default "/local-assets/"), `dracoPath` to load DRACO-compressed models; `false` draws voxel parts only.
   */
  models?: { baseUrl?: string; dracoPath?: string } | false;
  /**
   * How the hospital is drawn: the V4 voxel world (default), or as real rooms (docs/HOSPITAL.md) — the same walls,
   * doors, equipment and colliders, with ceilings, skirting, handrails and door frames, surfaces that are what they
   * stand for, light that falls from the ceiling panels, and a camera's finish.
   */
  look?: "voxel" | "lifelike";
  /** Doors open by themselves for whoever walks up to them, and close behind (default: with E). */
  autoDoors?: boolean;
  /** Lifelike: draw it in full however slow the computer (pictures to judge by eye). */
  full?: boolean;
}

export interface WorldApi {
  start(): void;
  pause(paused: boolean): void;
  /** Hotbar slot (V4: 0 talk, 1 journal, 2 map, 3-6 blocks wood/stone/glass/lamp, 7 inventory, 8 help). */
  select(slot: number): void;
  interact(): void;
  /** Build-zone mining (false) / placing (true). */
  build(place: boolean): void;
  serialize(): WorldSave;
  setKey(code: string, down: boolean): void;
  look(dx: number, dy: number): void;
  /**
   * Walk and look by stick (−1…1; null: let go): `who` 0 is the avatar, beside the keys and the mouse, 1 the second
   * player (docs/HOSPITAL.md).
   */
  steer(who: 0 | 1, s: { forward: number; side: number; lookX: number; lookY: number; sprint: boolean } | null): void;
  /** `E` for a player. */
  press(who: 0 | 1): void;
  /** A second player in the same hospital, on half of the picture — or one player again. */
  second(on: boolean): void;
  /** Where the second player is (null: there is none). */
  readonly guest: { x: number; z: number; level: string } | null;
  /** Nothing is drawn and nobody moves while another picture covers the canvas. */
  rest(on: boolean): void;
  /** Can someone stand here (nothing in the way; default level: the facility's)? */
  free(x: number, z: number, level?: string): boolean;
  /** Put a patient in their slot (in place of whoever is there), or empty it. */
  seat(patient: WorldPatient): void;
  unseat(slotId: string): void;
  /** Back to spawn (doors closed); progress kept. */
  reset(): void;
  /** Teleport onto the floor of `level` (default: the facility's default level). */
  teleport(x: number, z: number, yaw?: number, level?: string, pitch?: number): void;
  /** Animate an NPC: speaking (head bob), posture, accessory (oxygen mask…), affect tint. */
  setPatientState(slotId: string, state: { speaking?: boolean; posture?: WorldPatient["posture"]; accessory?: Appearance["accessory"]; distressed?: boolean }): void;
  setStaffSpeaking(staffId: string, speaking: boolean): void;
  /** The speaking animation of the patient's companion (`WorldPatient.companion`; none: nothing). */
  setCompanionSpeaking(slotId: string, speaking: boolean): void;
  /** Golden beacon over the current objective's destination (null hides it); stands on `level`'s floor. */
  setWaypoint(target: (WorldPoint & { label: string }) | null): void;
  /**
   * Autopilot `walk_to`: smooth path to a point (straight segments via doorways); resolves on arrival or
   * rejects if unreachable. A point on another level is reached via the stairs (or the elevator).
   */
  walkTo(target: WorldPoint, signal?: AbortSignal): Promise<void>;
  /** Draw the minimap / big map (V4 style) into a 2D canvas; `level` (default: the avatar's) picks the floor plan. */
  drawMap(canvas: HTMLCanvasElement, opts: { big: boolean; waypoint: WorldPoint | null; locale: string; level?: string }): void;
  /** World position of a placement / slot / staff / room (for waypoints), with its level in a multi-level facility. */
  locate(id: string): (WorldPoint & { label: string }) | null;
  /** The facility's levels, lowest first (one entry for a single-level facility). */
  levels(locale?: string): WorldLevel[];
  /**
   * Ride an elevator from the avatar's level to `level`: the avatar must be in the car (else it rejects);
   * the doors close, a short ride, the avatar arrives at the same spot of the car on `level` and the doors open.
   */
  rideElevator(connectorId: string, level: string): Promise<void>;
  /* ---- embodiment (docs/EMBODIED.md §2: the renderer animates what the world model plans) ---- */
  /**
   * Walk the avatar along a route planned by the world model (`NavPlan.path`: points walked, stairs climbed,
   * elevators ridden — never a route of the renderer's own), turning to `yaw` on arrival. Doors on the way
   * open and close behind; an obstruction is bypassed with a local detour; WASD, `signal` or a dead end stop
   * it (`arrived: false`, the pose where it stopped).
   */
  followRoute(route: RoutePoint[], opts?: { yaw?: number; signal?: AbortSignal }): Promise<BodyMove>;
  /** Walk a staff NPC (`staffId` without the `staff:` prefix) along a world-model route: the rig walks, doors open as it passes. */
  walkStaff(staffId: string, route: RoutePoint[], opts?: { yaw?: number; signal?: AbortSignal }): Promise<BodyMove>;
  /** Put a staff NPC at a pose at once (a restored world), or back at their post (`null`). */
  placeStaff(staffId: string, pose: BodyPose | null): void;
  /** Where a staff NPC is drawn now (null: unknown). */
  staffPose(staffId: string): BodyPose | null;
  /** Show a portable placement (a cart) where the world model says it stands, back at its own spot (`"home"`), or hide it while carried (`null`). */
  placeEquipment(placementId: string, at: EquipmentSpot | "home" | null): void;
  /**
   * Draw a cart in front of a walker while it is pushed (`by`: "avatar" or a staff id; `null`: stop) — no
   * collider meanwhile; the world model parks it (`placeEquipment`) when the push ends. A trolley (a bed, a
   * stretcher) is turned along the way. `at: "beside"`: drawn at the walker's side instead — the monitor that
   * travels with the patient beside their bed (`PatientPlace.transit.monitor`, EMBODIED §8.7).
   */
  pushEquipment(placementId: string, by: string | null, at?: "ahead" | "beside"): void;
  /**
   * Draw the patient where the world model has them (EMBODIED §8): at a spot (`PatientSpot`), or back in their
   * own bed space (`null`). Their collider (standing) and aim target follow.
   */
  placePatient(slotId: string, at: PatientSpot | null): void;
  /**
   * Draw the patient travelling with a walker while wheeled or walked (`by`: "avatar" or a staff id; `null`: stop):
   * lying on the trolley the walker pushes, else walking upright a step behind the walker (never lying without a
   * trolley under them). No collider meanwhile; the world model then says where they are (`placePatient`).
   */
  pushPatient(slotId: string, by: string | null, posture?: WorldPatient["posture"]): void;
  /**
   * Draw the patient walking with someone who asked them to follow (`escort_patient`, EMBODIED §8.4: `by` "avatar"
   * or a staff id; `null`: stop) — upright, a step behind on the walker's own path, their companion behind them; no
   * collider meanwhile. The world model says where they stay (`placePatient`).
   */
  escortPatient(slotId: string, by: string | null): void;
  /**
   * Draw a placement as it is in a behaviour state (a state's `look`, docs/FACILITIES.md "A look for each state":
   * the layers of its model, its screens' picture, its manikin). The state is the world model's
   * (`WorldRuntime.stateOf`) — the renderer follows it and decides nothing. A placement without looks: nothing.
   */
  setEquipmentState(placementId: string, state: string | null): void;
  /** The placements whose look follows their state (the ones `setEquipmentState` draws anew). */
  statefulEquipment(): string[];
  /** Open or close a door (renderer door id; a `door:` prefix is accepted). A locked door does not open. */
  setDoor(doorId: string, open: boolean): void;
  /** Lock / unlock a door: a locked door closes and stays shut for the player and for walkers. */
  setDoorLocked(doorId: string, locked: boolean): void;
  /** The avatar's view of the 3D world (the WebGL viewport only) as a JPEG at most `maxWidth` px wide. */
  captureFrame(opts: { maxWidth: number; quality: number }): FrameCapture | null;
  screenshot(): string;
  dispose(): void;
  /** Avatar pose; `level` is the level it stands on. */
  readonly position: { x: number; y: number; z: number; yaw: number; pitch: number; level: string };
  /** Test/QA hooks (window.__QA__ in ?qa mode). */
  readonly debug: Record<string, unknown>;
}

export type CreateWorld = (opts: WorldOptions) => WorldApi;

export interface AtlasApi {
  setMode(mode: "cutaway" | "muscles" | "organs" | "spleen"): void;
  focus(target: "spleen" | "lung" | "bone" | "heart" | "liver" | "overview"): void;
  reset(): void;
  rotate(): boolean;
  dispose(): void;
}

export interface AtlasOptions {
  canvas: HTMLCanvasElement;
  /** URL of the gzip-compressed GLB (installed locally via import-v4) — null shows the "not installed" state. */
  modelUrl: string | null;
  /** Organ catalog (V4 CASE_DATA.catalog) URL or data. */
  catalog: { id: string; kind: string; label: string; region: string; thorax: boolean; center: [number, number, number] }[] | null;
  reducedMotion: () => boolean;
  onStatus(text: string): void;
  onReady(): void;
  onSelect(info: { kind: string; label: string }): void;
}

export type CreateAtlas = (opts: AtlasOptions) => Promise<AtlasApi>;

/** Shared bedside-monitor renderer used by in-world screens and the monitor panel. */
export interface MonitorRenderer {
  draw(ctx: CanvasRenderingContext2D, width: number, height: number, snapshot: VitalsSnapshot | null, timeMs: number, locale: string): void;
}

/* ------------------------------------------------------------------ */
/* Laparoscopic view (the surgery window, src/laparoscopy)             */
/* ------------------------------------------------------------------ */

/** A point in the patient frame (m): +x the patient's left, +y cranial, +z anterior. */
export type LapVec3 = [number, number, number];

/**
 * What the laparoscope shows, derived by the UI from the case's procedure definition and the operator's
 * `FieldView` (`ui/panels/surgery-scene.ts`): plain geometry with no anatomy knowledge. Ducts and vessels
 * are keyed by their handle ("T1"…) — never by a structure id or name.
 */
export interface LapSceneSpec {
  /** An open operation: the surgeon's own view of the wound, with no scope and no round image edge. */
  open?: boolean;
  /** The operation is over: the wound is closed and dressed, or left open and dressed. */
  closed?: boolean;
  /** The skin is stitched. False for a wound left open on purpose, which is dressed and looked at again. */
  stitched?: boolean;
  /** A picture: the abdomen is insufflated and the laparoscope is in. */
  live: boolean;
  /** The scope: at the camera port, looking at the operative target. */
  camera: { at: LapVec3; target: LapVec3; up: LapVec3 } | null;
  /** Organs and parts in view (already displaced by any retraction). */
  organs: {
    id: string;
    points: LapVec3[];
    radius: number;
    shape: "blob" | "plate" | "band";
    tint: "liver" | "gallbladder" | "bowel" | "stomach" | "plate" | "ligament" | "tissue" | "muscle" | "fascia" | "gland";
    /** Dead tissue: drawn dark and dull, whatever its tint. */
    dead?: boolean;
    /** Drawn translucent: it would otherwise hide the operative target. */
    seeThrough: boolean;
    /** Node name in the case's anatomy model (GLB), when it has one. */
    mesh?: string;
    /** Mean displacement by retraction (applied to a GLB node). */
    offset: LapVec3;
  }[];
  /** Ducts and vessels in view, by handle. */
  tubes: { handle: string; points: LapVec3[]; radius: number; kind: "duct" | "artery" | "vein"; clips: number; divided: boolean; isolated: boolean }[];
  /** Tissue not yet dissected over each region (opacity 0 = cleared). */
  tissue: { id: string; centre: LapVec3; radius: number; opacity: number }[];
  /**
   * The window the traction holds open now over each region being dissected (`exposure` 0–1), apart from the
   * dissection done: let go, the tissue falls back and the window narrows; the tissue already cleared stays cleared.
   */
  windows: { id: string; centre: LapVec3; radius: number; exposure: number }[];
  /** Instrument shafts from their port to their tip. */
  shafts: { port: string; from: LapVec3; to: LapVec3; radius: number; instrument: string }[];
  /** Blood in the field: `pool` (bleeding seen), `haze` (the field is obscured), or none. */
  blood: "none" | "pool" | "haze";
  bile: boolean;
  stones: boolean;
  /** Where fluid collects (the operative target, a little posterior). */
  pool: LapVec3;
  /**
   * What the lifelike view adds (absent: the view works it out from the rest). The pulls held now: the part
   * grasped, where, and how far it is drawn (m) — the view moves the tissue itself, from `restTubes`.
   */
  grabs?: { port: string; organ: string; at: LapVec3; pull: LapVec3 }[];
  /** The ducts and vessels in view where they lie untouched, by handle. */
  restTubes?: { handle: string; points: LapVec3[] }[];
  /** Every dissection field: how far it is dissected and held open, by the operator's own bins (0–1); `open`: what has to be opened first is open. */
  regions?: { id: string; centre: LapVec3; radius: number; cleared: number; exposure: number; bed: boolean; covers: boolean; open: boolean }[];
  /** The organ being removed, its parts, and where it is now. */
  specimen?: { id: string; parts: string[]; state: "in-situ" | "detached" | "bagged" | "extracted" };
}

/** What a click in the laparoscopic view picked. */
export type LapPick = { kind: "tube"; handle: string } | { kind: "organ"; id: string };

/** What the instrument in the operator's hand does at the tissue it is on (the view's gestures, as intentions). */
export type LapGesture =
  | { kind: "pull"; port: string; organ: string; direction: LapVec3; force: "gentle" | "firm" | "excessive" }
  | { kind: "stroke"; port: string; region: string; energy: boolean }
  | { kind: "tube"; port: string; handle: string; energy: boolean }
  | { kind: "organ"; port: string; organ: string }
  | { kind: "suction" | "irrigate"; port: string };

/** What the hand is doing now, for the display beside it. */
export interface LapHandState {
  port: string;
  over: LapPick | { kind: "region"; id: string } | null;
  /** The pull while dragging: its force and length (0–1 of the longest). */
  pull: { force: "gentle" | "firm" | "excessive"; length: number } | null;
  /** Progress of a held action (0–1). */
  progress: number;
  /** Pointer position in the canvas (CSS pixels). */
  x: number;
  y: number;
}

/** Working the instruments directly in the picture. The view only offers gestures; the engine decides every step. */
export interface LapHands {
  /** The port in the operator's hand (null: none). */
  port(): string | null;
  /** The dissector works with energy. */
  energy(): boolean;
  /** A gesture was completed: returns false when it was not taken up (the preview falls back). */
  act(gesture: LapGesture): boolean;
  onState?(state: LapHandState | null): void;
}

export interface LaparoscopeOptions {
  canvas: HTMLCanvasElement;
  /** Container laid over the canvas for the handle labels (buttons, positioned through CSSOM). */
  labels: HTMLElement;
  /** The case's anatomy model (GLB) — optional: organ nodes named by structure id replace the drawn shapes. */
  modelUrl: string | null;
  /** The same model as bytes already at hand (a stand-alone page): used instead of `modelUrl`. */
  modelData?: ArrayBuffer;
  reducedMotion: () => boolean;
  onPick(pick: LapPick): void;
  /** The anatomy model loaded (true) or failed to load (false: the drawn shapes stay). */
  onModel?(ok: boolean): void;
  /** Accessible name of a handle label ("T1, free all round"). */
  labelTitle(handle: string): string;
  /** `low` for a small dock or a slow machine: no crevice shading, no multisampling (default `high`). */
  quality?: "high" | "low";
  /** Work the instruments in the picture (absent: the view only shows and picks). */
  hands?: LapHands;
  /** A sound of the operation, for whoever plays it. */
  onSound?(sound: "clip" | "cut" | "grasp" | "cautery-on" | "cautery-off" | "suction-on" | "suction-off"): void;
}

export interface LaparoscopeApi {
  /** Redraw from a new scene description (cheap when it did not change). */
  update(spec: LapSceneSpec): void;
  /** Highlight a handle (null: none). */
  select(handle: string | null): void;
  /** Allow a slight orbit about the target (off: back to the scope's own view). Returns the new state. */
  setOrbit(on: boolean): boolean;
  /** Back to the view from the camera port. */
  resetView(): void;
  /** Move the scope along its axis (−1 back … +1 closer, a relative step). */
  advance?(step: number): void;
  /** The step the hand asked for was refused: let go of its preview. */
  settle?(): void;
  /** Release everything, the WebGL context included (every window gets a fresh canvas). */
  dispose(): void;
}
