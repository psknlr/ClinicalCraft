/**
 * @clinicalcraft/world — contracts (docs/EMBODIED.md).
 *
 * The world model is pure and deterministic: no DOM, no three.js, no
 * `node:*`, no `Date.now()` / `Math.random()` (clocks and id generators are
 * injected). The same code runs in the browser (behind the three.js view) and
 * headless (CLI, HTTP server, MCP, benchmark).
 *
 * Layers (EMBODIED §2): static (facility, catalogs, collision, navigation,
 * registry) · physical (`WorldStateStore`, versioned) · clinical (the core
 * engine — authoritative for every clinical outcome; reached only through a
 * `ClinicalPort`, i.e. the session's normal tool path).
 */
import type {
  ActorRole as CoreActorRole,
  BehaviorOperation as CoreBehaviorOperation,
  CaseDefinition,
  Destination as CoreDestination,
  Posture as CorePosture,
  ClinicalEffect as CoreClinicalEffect,
  Condition,
  DeviceBehavior as CoreDeviceBehavior,
  EquipmentCatalog,
  EquipmentType,
  FacilityDefinition,
  LocalizedText,
  SessionState,
  VitalsSnapshot,
  WorldPredicate as CoreWorldPredicate,
} from "@clinicalcraft/core";
import { LEARNER_BODY } from "@clinicalcraft/core";
import type { WallSpec } from "./walls.js";

/* ------------------------------------------------------------------ */
/* Identifiers                                                         */
/* ------------------------------------------------------------------ */

/**
 * Agent-facing entity id, prefixed by kind (EMBODIED §3):
 * `eq:<placementId>` · `patient:<slotId>` · `staff:<staffId>` · `actor:<name>` ·
 * `room:<roomId>` · `door:<ownerId>:<side>:<n>` · `level:<levelId>` ·
 * `connector:<id>` · `item:<id>`. three.js objects/mesh indices are never ids.
 */
export type EntityId = string;

/** An entity that can act: the learner's avatar (`actor:clinician`), other `actor:*` bodies, or staff (`staff:*`). */
export type ActorId = string;

/**
 * The learner's avatar (controlled by the human in the browser, or by the clinician agent / autopilot / MCP client):
 * core's `LEARNER_BODY` (`actor:clinician`), one source for the world and the care team's resolvers.
 */
export const PRIMARY_ACTOR: ActorId = LEARNER_BODY;

export type EntityKind = "patient" | "staff" | "actor" | "equipment" | "door" | "room" | "level" | "connector" | "item";

/** `interaction.kind` of equipment types (core schema), plus the built-in kinds of non-equipment entities. */
export type InteractionKind =
  | "workstation"
  | "monitor"
  | "bed"
  | "device"
  | "atlas"
  | "board"
  | "craft"
  | "door"
  | "sink"
  | "storage"
  | "talk"
  | "none";

/* ------------------------------------------------------------------ */
/* Geometry                                                            */
/* ------------------------------------------------------------------ */

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A body pose. `yaw` in radians with the renderer's convention (0 looks towards −Z); `level` is a facility level id. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  level: string;
}

/** Axis-aligned box in world coordinates (metres; +Y up; north = −Z). */
export interface Aabb {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/** What a collider is made of (navigation and visibility treat them differently). `sign`: the post of a free-standing sign. */
export type ColliderKind = "wall" | "partition" | "window" | "door" | "equipment" | "npc" | "tree" | "block" | "sign" | "obstacle" | "slab" | "ramp" | "rail";

/**
 * The walkable top of a ramp collider (a stairs or ramp flight, EMBODIED
 * R10): the surface rises linearly along `axis` from `y0` at coordinate
 * `from` (the foot) to `y1` at `to` (the head) and is level beyond them; the
 * flight is solid from its box's `minY` up to the surface.
 */
export interface RampSurface {
  axis: "x" | "z";
  from: number;
  to: number;
  y0: number;
  y1: number;
}

/** One collider of the collision model. Ids are stable so the renderer can toggle doors / move carts. */
export interface Collider extends Aabb {
  id: string;
  kind: ColliderKind;
  level: string;
  /** Owning entity (door, placement, slot, staff…), if any. */
  entity?: EntityId;
  /** Blocks line of sight (walls, partitions, closed doors, solid equipment taller than eye height). Windows: false. */
  opaque: boolean;
  /** Passable for path planning (doors open automatically unless locked). */
  passable: boolean;
  /** `ramp` colliders: the walkable surface (physics follows it; navigation treats the flight as a connector portal). */
  ramp?: RampSurface;
}

/**
 * Pure derivation of every collider of a facility (EMBODIED R2) — the single
 * source of truth for physics, navigation and visibility in every runtime.
 */
export interface CollisionModel {
  /** Walkable bounds (facility `bounds`). */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  colliders: Collider[];
  /** Door records (ids match renderer door records and `door:` entity ids). */
  doors: DoorSpec[];
  /** The wall layout the wall/partition/window/door colliders were derived from (the renderer draws the same walls). */
  walls: WallSpec[];
}

export interface DoorSpec {
  /** `door:<ownerKey>:<side>:<n>`; without the prefix it is the renderer's door record id. */
  id: EntityId;
  name: LocalizedText;
  level: string;
  kind: "door" | "double-door" | "sliding-door";
  centre: Vec2;
  /** Wall axis the door sits in. */
  axis: "x" | "z";
  width: number;
  /** Leaf height (m). */
  height: number;
  /** Interior (partition) door vs building entrance. */
  interior: boolean;
  /** Building or room whose wall the door is in, and the side of it. */
  owner: string;
  side: "n" | "s" | "e" | "w";
  /** Collider ids of the closed leaves. */
  colliders: string[];
  /** Rooms on either side (if any): [inside the owner's rect, outside]. */
  rooms: [string | null, string | null];
  /** Doorway area (opening × wall thickness / 2 + 0.9 m each side): a closing door would hit whoever stands here. */
  area: { minX: number; maxX: number; minZ: number; maxZ: number };
}

/* ------------------------------------------------------------------ */
/* Levels, connectors, access (core facility schema additions)         */
/* ------------------------------------------------------------------ */

export interface LevelInfo {
  id: string;
  name: LocalizedText;
  /** Floor elevation in metres (level L0 = 0). */
  elevation: number;
  /** Storey height (walls) in metres. */
  height: number;
}

export interface ConnectorInfo {
  id: EntityId;
  kind: "stairs" | "elevator" | "ramp";
  name: LocalizedText;
  /** Endpoints (one per level served; elevators may serve more than two). */
  stops: { level: string; x: number; z: number }[];
  /** Seconds to traverse between adjacent stops (stairs: per level). */
  travelSeconds: number;
  /** Usable by wheelchairs/beds (ramps, elevators). */
  accessible: boolean;
  /** Roles allowed (empty = everyone). */
  roles: string[];
}

export interface AccessZone {
  id: string;
  name: LocalizedText;
  level: string;
  rect: { x: number; z: number; w: number; d: number };
  /** Roles allowed to enter; others cannot plan through it (`ACCESS_DENIED`). */
  roles: string[];
}

/* ------------------------------------------------------------------ */
/* Semantic registry                                                   */
/* ------------------------------------------------------------------ */

/** Static, semantic description of one entity (independent of meshes). */
export interface SemanticEntity {
  id: EntityId;
  kind: EntityKind;
  /** Equipment type id, room kind, staff role, "patient", door kind, connector kind… */
  type: string;
  name: LocalizedText;
  level: string;
  /** Room id (without the `room:` prefix) or null outdoors / corridors without a room. */
  room: string | null;
  /** Footprint centre on the floor (level elevation applied to y). */
  position: Vec3;
  /** Degrees about +Y. */
  rot: number;
  /** Rotated footprint (w along X, d along Z, h up) — equipment, beds, patients, staff. */
  footprint?: { w: number; d: number; h: number };
  capabilities: string[];
  interaction: InteractionKind;
  /** Equipment that can be moved (`cart`: wheeled to a new spot; `handheld`: carried by an actor). */
  portable?: "cart" | "handheld";
  /** Interaction reach in metres from the footprint (defaults per interaction kind). */
  reach: number;
  /** Declared interaction points (equipment `interactionPoints`) in world coordinates. */
  interactionPoints?: Vec2[];
  tags: string[];
  /** Public descriptor (what a bystander sees): patient name tag / age-sex tag / posture; staff role and name. */
  public?: Record<string, string>;
  /** Equipment type (for equipment entities). */
  equipmentType?: EquipmentType;
  /** A device's behaviour state at the start when its placement sets one (`Placement.state`; else its type's `initial`). */
  initialState?: string;
}

/** Binding of the encounter to the world: the case's patient in its slot. */
export interface EncounterBinding {
  caseDef: CaseDefinition;
  /** Patient slot id the case is placed in (core `assignPatientSlot`, or chosen by the front-end). */
  slotId: string | null;
  locale: string;
}

/* ------------------------------------------------------------------ */
/* Physical state                                                      */
/* ------------------------------------------------------------------ */

/** Actor roles (core `ACTOR_ROLES`). */
export type ActorRole = CoreActorRole;

export interface ActorState {
  id: ActorId;
  role: ActorRole;
  /** Who drives this body right now. */
  controller: "human" | "agent" | "npc" | "script";
  pose: Pose;
  room: string | null;
  /** Current task (navigation / delegated task / skill), if any. */
  task: { id: string; kind: string; label: string; startedAt: number } | null;
  /** Handheld items carried (entity ids), at most `MAX_HELD`. */
  holding: EntityId[];
  /** Entity ids this actor has seen (EMBODIED R7 "remembered"). */
  seen: EntityId[];
  /** Simulated minute until which hand hygiene is valid (WHO moment 1), or null. */
  handsCleanUntil: number | null;
  /**
   * Where this actor last saw each movable thing it has perceived (portable
   * equipment, staff, other actors): what it believes while not perceiving
   * it (lead note 1) — or where a colleague said it is (`SeenPlace.toldBy`).
   * Absent until the first sighting.
   */
  lastSeen?: Record<EntityId, SeenPlace>;
  /**
   * Movable things this actor went to where it believed them and did not find (EMBODIED §4 "Whereabouts", audit
   * 2026-11-12 P1-8): where it looked and when. It knows only that they are not there — until it sees them again or a
   * colleague tells it where they are. Absent until the first.
   */
  missed?: Record<EntityId, MissedPlace>;
}

/** A place where an actor saw something (its position, level and facing). */
export interface SeenPlace {
  level: string;
  x: number;
  y: number;
  z: number;
  rot?: number;
  /** Not seen: a colleague said it is there (`WorldRuntime.askWhereabouts`) — where they had last seen it or left it. */
  toldBy?: ActorId;
  /**
   * What the actor saw of it there (a sighting, never a colleague's word): its behaviour state (`out-of-service` when
   * out of service; absent for a thing with none) and its entity version then — what it is listed with while believed
   * there (`ObservedEntity.state`, `stateVersion`; audit 2026-11-12 W1).
   */
  state?: string;
  version?: number;
}

/** Where an actor looked for a thing and did not find it (`ActorState.missed`): the place, its room, the simulated minute. */
export interface MissedPlace {
  level: string;
  x: number;
  z: number;
  room: string | null;
  at: number;
}

/**
 * What an actor knows of where a thing is (EMBODIED §4 "Whereabouts", audit P1-8; `WorldRuntime.whereabouts`):
 * `perceived` — it sees it (or it is in its hands) now; `fixed` — a thing that never moves (a room, a door, fixed
 * equipment, the encounter's patient), where it is; `last-seen` — where it last saw it; `told` — where a colleague
 * said it is; `usual` — portable equipment never seen: where the department keeps it; `missing` — it looked where it
 * believed it was and it was not there: whereabouts unknown (`missed`). `place` is null only when missing; `room`,
 * `level` and the localised `label` (absent for perceived and fixed things) describe the belief.
 */
export interface Whereabouts {
  entityId: EntityId;
  kind: "perceived" | "fixed" | "last-seen" | "told" | "usual" | "missing";
  place: SeenPlace | null;
  room: string | null;
  level: string | null;
  label?: string;
  /** `told`: who said so. */
  toldBy?: ActorId;
  /** `missing`: where it looked and when. */
  missed?: MissedPlace;
  /**
   * Believed elsewhere (`last-seen`, `told`, `usual`): the place it is believed at is in the actor's sight from where it
   * stands — were it there, the actor would perceive it (the same rule: in view, or close by with a line of sight). Not
   * a sighting: nothing is recorded. Absent otherwise.
   */
  inSight?: boolean;
}

/** The answer to "where is …?" asked of colleagues (`WorldRuntime.askWhereabouts`). */
export interface WhereaboutsAnswer {
  /** The colleague who knew where it is (null: nobody asked did). */
  answeredBy: ActorId | null;
  /** What that colleague knows — or, when one colleague was asked and did not know, what they do know (usually kept, missing); null: nothing. */
  whereabouts: Whereabouts | null;
  /** The colleagues asked, in order. */
  asked: ActorId[];
  /** The asker now believes the thing is where the colleague said (its knowledge changed). */
  updated: boolean;
  /** The answer in the world's language: who said where it is, what the one colleague asked does know, or that nobody knew. */
  message: string;
}

export const MAX_HELD = 2;

/** Stored (physical) state of one entity. Derived states (mirroring clinical facts) are never stored (EMBODIED R6). */
export interface EntityRuntimeState {
  /** Monotonic per-entity version (optimistic concurrency, EMBODIED R4). */
  version: number;
  /** Behaviour state (device state machine), if the entity has one. */
  state?: string;
  /** Behaviour data (e.g. ECG leads placed on which patient). */
  data?: Record<string, unknown>;
  /** Actor holding a reservation (multi-step operation), if any. */
  reservedBy?: ActorId | null;
  /** Moved cart / dropped item position (overrides the registry position). */
  position?: Vec3 & { level: string; rot?: number };
  /** Actor carrying a handheld item. */
  heldBy?: ActorId | null;
  /** Door state. */
  door?: { open: boolean; locked: boolean };
  /** Scenario-controlled availability (`out-of-service` devices). */
  available?: boolean;
  /**
   * Out of everyone's sight until found (`conceal.ts`): `true` — where it lies (a swab dropped under the Mayo stand),
   * found by searching within reach; an entity id — inside that (a swab in the wound: the patient), found only by
   * searching it.
   */
  concealed?: true | EntityId;
  /** The patient (`patient:<slot>`): where the body is once it moved (EMBODIED §8, patient transport). */
  patient?: PatientPlaceState;
  /** An item kept in custody (`EquipmentType.custody`): the receipts of its hand-overs, oldest first (the last `MAX_RECEIPTS`). */
  receipts?: HandoffReceipt[];
}

/** Receipts kept per item in custody (the oldest dropped first; their numbers go on). */
export const MAX_RECEIPTS = 32;

/**
 * One hand-over of an item kept in custody (`EquipmentType.custody`: a labelled specimen, a medication box — EMBODIED
 * §8.1, audit 2026-11-12 P2-12): who handed what to whom, where and at which simulated minute, what the item was then,
 * and the receiver's confirmation — made by the receiver's own act (`confirm_receipt`), never by the one who handed
 * it over.
 */
export interface HandoffReceipt {
  /** `<item>#<n>`: the item's n-th hand-over. */
  id: string;
  /** The item and its equipment type. */
  item: EntityId;
  type: string;
  /** The item's own state when it was handed over (a specimen tube's `collected`); null: it has none. */
  state: string | null;
  /** Who handed it over, and their role. */
  from: ActorId;
  fromRole: ActorRole;
  /** Who received it, and their role. */
  to: ActorId;
  toRole: ActorRole;
  /** The room it was handed over in (null: between rooms). */
  room: string | null;
  /** The simulated minute of the hand-over, and the action that made it. */
  at: number;
  actionId: string;
  /** The simulated minute the receiver confirmed it; null: not yet. */
  confirmedAt: number | null;
  /** The receiver's action that confirmed it. */
  confirmActionId?: string;
}

/** A body posture (core `Posture`). */
export type BodyPosture = CorePosture;

/**
 * Where the patient is, as stored (EMBODIED §8, review G8): a bed space (a patient slot) or a spot at a
 * provider (the CT table, beside the C-arm, in front of the peak-flow station) or wherever a transport
 * stopped. Absent until the patient first moves: the case's slot, its bed, the clinical posture.
 */
export interface PatientPlaceState {
  /** The bed space the patient occupies (a patient slot id), or null (at a provider, in transit). */
  slot: string | null;
  /** The equipment the patient was brought to (`eq:<id>`), or null. */
  provider: EntityId | null;
  /** Where a transport back goes: the bed space (or provider) the patient belongs to. */
  home: { slot: string | null; provider: EntityId | null };
  /**
   * A spot that is not a bed space (at a provider, where a transport stopped, walking with someone — where they stand,
   * advanced by their own steps: `escort`): level, centre and facing (degrees); null in a slot.
   */
  spot: { level: string; x: number; z: number; rot: number } | null;
  /** The posture the place forces (lying on a table or a trolley, standing at a station); null: the clinical one. */
  posture: BodyPosture | null;
  /** The wheeled bed / trolley that travels with the patient (`eq:<id>`), or null. */
  trolley: EntityId | null;
  /** What the patient lies or sits on at the spot (a table, the scanner, the trolley), or null (standing). In a slot: its bed. */
  support: EntityId | null;
  /**
   * The actor the patient walks with (`escort_patient`, EMBODIED §8.4): while set, the patient goes wherever that
   * actor goes on their own feet — their own `spot`, advanced by their own steps along a route planned for them to the
   * actor's side (never derived from the actor's pose, never through a wall or a window: audit 2026-11-12 W3) —
   * standing, with no body on the floor of their own. Absent or null: they stay where they are.
   */
  escort?: ActorId | null;
  /**
   * A posture the patient took when asked (`reposition_patient`: "lie down on the couch", "sit up for me") and the
   * clinical posture it was asked over: it holds while clinical state still gives `over` — an intervention that
   * positions the patient, a transport or a transfer replaces it. Absent or null: the clinical posture.
   */
  asked?: { posture: BodyPosture; over: BodyPosture } | null;
  /**
   * The patient's journeys so far, oldest first (EMBODIED §8.7; the last `MAX_PATIENT_LEGS`): one leg per transport or
   * transfer that moved them, and per walk they made with someone (§8.4). Absent until the first.
   */
  legs?: PatientLeg[];
}

/**
 * How the patient travelled on a leg (EMBODIED §8.4, audit 2026-11-12 P2-11): `walk` — on their own feet beside the
 * body that took them (`by`); `bed` / `trolley` / `wheelchair` — wheeled on it (`PatientLeg.vehicle`; the equipment
 * type decides, `TRAVEL_MODES`). A relocation has none (no journey).
 */
export type TravelMode = "walk" | "bed" | "trolley" | "wheelchair";

/** Where a leg of the patient's journey starts or ends: a bed space, a device, the room. */
export interface LegEnd {
  slot: string | null;
  provider: EntityId | null;
  room: string | null;
}

/**
 * One leg of the patient's journey (EMBODIED §8.7), recorded by the world when the patient arrives — or stops short:
 * who held responsibility in transit (`by`, the body that wheeled or walked them, with its `role`; null: the team
 * carried out a transfer, nobody named), where from and to, the simulated minutes of departure and arrival, and the
 * monitor that travelled with them (a device providing cardiac monitoring at their side all the way; null: none).
 */
export interface PatientLeg {
  by: ActorId | null;
  role: string | null;
  from: LegEnd;
  to: LegEnd;
  departedAt: number;
  arrivedAt: number;
  monitor: EntityId | null;
  /** `arrived`; `stopped`: the walk ended short (interrupted, or the patient could no longer go on). */
  status: "arrived" | "stopped";
  /**
   * What moved them (audit 2026-11-12 P2-11): `transport` — a body took them somewhere (`transport_patient`: wheeled,
   * or walking beside a patient who can walk); `escort` — they walked with someone on their own feet (`escort_patient`:
   * one leg per walk of the one they follow, or per stretch of a hand-steered walk); `relocation` — a clinical phase
   * or an intervention moved them (`cause`): no journey — nobody held them in transit, `departedAt` = `arrivedAt`,
   * `mode` null, `distance` 0.
   */
  kind: "transport" | "escort" | "relocation";
  /** How they travelled (null: a relocation). */
  mode: TravelMode | null;
  /** What they were wheeled on (their bed, a stretcher), or null (on foot; a relocation). */
  vehicle: EntityId | null;
  /** Metres they travelled: the route of a transport; on an escort leg, the follower's own path; 0 for a relocation. */
  distance: number;
  /**
   * The handover: who received them where a transport arrived — a colleague other than `by` at their bedside there
   * (THE bedside rule), nearest first — with that colleague's role; null: nobody did (`by` stays responsible), and
   * always null for an escort leg (the walker stays with them) or a relocation.
   */
  receivedBy: ActorId | null;
  receivedRole: string | null;
  /** A relocation's cause, when the session gave it: the phase entered or the intervention given. */
  cause?: { phase: string } | { intervention: string };
}

/** Where the patient is now, resolved (`WorldRuntime.patientPlace`). */
export interface PatientPlace {
  slot: string | null;
  provider: EntityId | null;
  home: { slot: string | null; provider: EntityId | null };
  level: string;
  /** The body's centre on the floor (a bed's centre when lying on it). */
  x: number;
  y: number;
  z: number;
  /** Facing (degrees about +Y). */
  rot: number;
  room: string | null;
  /** The posture now: the place's, else the clinical one (an intervention's authored posture, else the case's). */
  posture: BodyPosture;
  support: EntityId | null;
  trolley: EntityId | null;
  /** The body's footprint now (a bed's when lying on it). */
  footprint: { w: number; d: number; h: number };
  /**
   * While a body wheels (or walks) the patient somewhere (`transport_patient` in progress): who, on which trolley
   * (null: walking), in which posture, and the monitor that travels with them (`monitor`, absent when none: on their
   * bed or trolley, beside the walker on foot — EMBODIED §8.7, audit W4) — renderers draw them travelling with the
   * walker. Absent otherwise.
   */
  transit?: { by: ActorId; trolley: EntityId | null; posture: BodyPosture; monitor?: EntityId };
  /** The actor the patient walks with now (`escort_patient`): renderers draw them following that actor. Absent otherwise. */
  escort?: ActorId;
}

/**
 * Where a step takes the patient: an authored destination (core `Destination`: a setting, a room kind, a
 * capability), a bed space (`slot`), a provider (`provider`: an equipment id or alias), or `home` (where a
 * transport back goes).
 */
export type PatientDestination = CoreDestination | { slot: string } | { provider: EntityId } | { home: true };

/** The outcome of `WorldRuntime.relocatePatient`. */
export type PatientRelocation =
  | { ok: true; moved: boolean; place: PatientPlace; name: string; message: string }
  | { ok: false; reason: "no-destination" | "no-patient"; message: string };

/** Temporary obstacle (wet floor, blocked corridor) injected by a scenario or an instructor. */
export interface DynamicObstacle {
  id: string;
  level: string;
  rect: { x: number; z: number; w: number; d: number };
  label: LocalizedText;
}

/**
 * Read access to the physical state the static grids depend on (EMBODIED
 * §2): implemented by the world state store, read by the navigation grids
 * (`NavGrids`, `GridAStarBackend`) and the occlusion grids
 * (`VisibilityModel`). Door state is read at query/compose time; after a
 * change of locks, obstacles, displaced or removed entities call the
 * backend's / visibility model's `invalidate(area)`. Every member is optional.
 */
export interface WorldDynamics {
  /** Door state; absent = closed and unlocked (passable for planning, opaque for visibility). */
  doorState?(doorId: EntityId): { open: boolean; locked: boolean } | null | undefined;
  /** Temporary obstacles (wet floor, blocked corridor). */
  obstacles?(): readonly DynamicObstacle[];
  /** Portable entities away from their registry position (moved carts, dropped items). */
  displaced?(): readonly { id: EntityId; position: Vec3 & { level: string; rot?: number } }[];
  /** Entities without a body in the world right now (a carried handheld item). */
  removed?(): readonly EntityId[];
  /** Pose of an actor (`actor:*`) or of a staff member away from their post (follow goals). */
  actorPose?(id: ActorId): Pose | null | undefined;
  /**
   * Bodies that block walking but are not in the collision model (the patient after moving or changing
   * posture: its static body, if any, is listed in `removed`). Not opaque.
   */
  bodies?(): readonly { id: EntityId; level: string; area: { minX: number; maxX: number; minZ: number; maxZ: number } }[];
  /**
   * Where an entity that moves outside the other mechanisms is now (the patient's body, EMBODIED §8): its floor
   * centre, level and footprint — goals on it lead there; null / undefined: where the registry (or `displaced`) has it.
   */
  placeOf?(id: EntityId): { level: string; x: number; z: number; footprint: { w: number; d: number } } | null | undefined;
}

export interface WorldStateSnapshot {
  format: "clinicalcraft-world@1";
  facilityId: string;
  version: number;
  actors: ActorState[];
  entities: Record<EntityId, EntityRuntimeState>;
  obstacles: DynamicObstacle[];
  /** Last results by action id (idempotency window). */
  results: WorldActionResult[];
  /**
   * A patient transport walking when the snapshot was taken (EMBODIED §8.4): who wheels whom where. A walk's poses
   * are committed when it ends, so the bodies are saved where the journey started; a session restored from the
   * snapshot has the same walker carry it out (`restoredJourney`) — one transfer, its walk charged once.
   */
  journey?: WorldJourney;
}

/** A patient transport in progress (`WorldStateSnapshot.journey`). */
export interface WorldJourney {
  /** The walker. */
  by: ActorId;
  patient: EntityId;
  /** The transport's action id. */
  actionId: string;
  /** The `transport_patient` parameters (the destination). */
  parameters: Record<string, unknown>;
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

export type WorldEvent = (
  | { id: string; type: "actor.moved"; actorId: ActorId; from: Pose; to: Pose; distance: number; travelSeconds: number }
  | { id: string; type: "actor.entered-room"; actorId: ActorId; room: string | null; level: string }
  | { id: string; type: "actor.discovered"; actorId: ActorId; entities: EntityId[] }
  | { id: string; type: "entity.state"; entityId: EntityId; from: string | null; to: string | null; operation: string; actorId: ActorId }
  | { id: string; type: "entity.moved"; entityId: EntityId; to: Vec3 & { level: string }; actorId: ActorId }
  /** An item concealed by a scenario (`actorId` "scenario"), or revealed by someone's search (`concealed: false`). */
  | { id: string; type: "entity.concealed"; entityId: EntityId; concealed: boolean; actorId: ActorId }
  | { id: string; type: "item.held"; entityId: EntityId; actorId: ActorId; held: boolean }
  /**
   * An item kept in custody changed hands (`receipt.confirmedAt` null: handed over by `actorId`, the receiver to
   * confirm) or its receiver confirmed the receipt (`actorId` = the receiver). EMBODIED §8.1, audit 2026-11-12 P2-12.
   */
  | { id: string; type: "item.handoff"; entityId: EntityId; actorId: ActorId; receipt: HandoffReceipt }
  | { id: string; type: "door.changed"; entityId: EntityId; open: boolean; locked: boolean; actorId: ActorId | null }
  | { id: string; type: "reservation.changed"; entityId: EntityId; reservedBy: ActorId | null }
  | { id: string; type: "obstacle.changed"; obstacle: DynamicObstacle; present: boolean }
  /** Scenario control: a device taken out of service (`available: false`) or back in service. */
  | { id: string; type: "entity.availability"; entityId: EntityId; available: boolean }
  | { id: string; type: "hygiene"; actorId: ActorId; until: number }
  | { id: string; type: "task.changed"; actorId: ActorId; task: ActorState["task"] }
  | { id: string; type: "action.completed"; actionId: string; actorId: ActorId; operation: string; status: WorldActionResult["status"]; errorCode?: WorldErrorCode }
  /** The patient's body moved (a transport by `by`, or a relocation by the team: `by` null) along `path`. */
  | { id: string; type: "patient.moved"; entityId: EntityId; from: PatientPlace; to: PatientPlace; by: ActorId | null; distance: number; path: PathPoint[] }
  /** The patient's posture changed where they are (clinical state: positioning, a transfer; or asked to: `reposition_patient`). */
  | { id: string; type: "patient.posture"; entityId: EntityId; from: BodyPosture; to: BodyPosture }
  /**
   * The patient started walking with an actor (`escort`: that actor) or stopped (`escort` null: they stay where
   * they are); `actorId` asked for it (null: it ended by itself — a transport, a transfer, clinical state).
   */
  | { id: string; type: "patient.escort"; entityId: EntityId; escort: ActorId | null; actorId: ActorId | null }
  /**
   * A journey of the patient set off (EMBODIED §8.4, audit 2026-11-12 P2-11): a transport (`kind: "transport"`, to
   * `to`) or a walk with someone (`kind: "escort"`, `to` null: wherever the walker goes) — who holds them in transit
   * (`by`, `role`), how (`mode`, `vehicle`), with which monitor, from where, at which simulated minute. A relocation
   * has no departure (no journey).
   */
  | { id: string; type: "patient.departed"; entityId: EntityId; kind: "transport" | "escort"; by: ActorId; role: string; mode: TravelMode; vehicle: EntityId | null; monitor: EntityId | null; from: LegEnd; to: LegEnd | null; at: number }
  /**
   * A leg of the patient's journey ended — they arrived, or stopped short (`leg.status`) — or a relocation moved them
   * (`leg.kind: "relocation"`): the leg as recorded (`PatientPlaceState.legs`), with the handover. `path`: the
   * follower's own path on an escort leg (from where they stood to where they arrived, along the walker's way).
   */
  | { id: string; type: "patient.arrived"; entityId: EntityId; leg: PatientLeg; path?: PathPoint[] }
) & {
  /**
   * The actor an action was done for (`WorldActionRequest.onBehalfOf`, a
   * delegated task): its observations report the event as its delegate's.
   */
  onBehalfOf?: ActorId;
};

export interface WorldEventSummary {
  id: string;
  type: WorldEvent["type"];
  /** Localised one-line summary. */
  summary: string;
}

/* ------------------------------------------------------------------ */
/* Perception                                                          */
/* ------------------------------------------------------------------ */

/** Epistemic level of an observed entity (EMBODIED R7). */
export type Awareness = "visible" | "nearby" | "remembered" | "mapped";

export interface PerceptionOptions {
  /** Max distance for `visible` (m). Default 15. */
  visibilityRange: number;
  /** Horizontal field of view (degrees). Default 120. */
  fovDeg: number;
  /** Radius for `nearby` (m, same level). Default 8. */
  nearbyRange: number;
  /** Max entities per observation (nearest first). Default 40. */
  maxEntities: number;
  /** Include reachability (path planning per entity) — costlier. Default true for ≤ maxEntities. */
  reachability: boolean;
}

export const DEFAULT_PERCEPTION: PerceptionOptions = { visibilityRange: 15, fovDeg: 120, nearbyRange: 8, maxEntities: 40, reachability: true };

export interface ObservedEntity {
  id: EntityId;
  kind: EntityKind;
  type: string;
  /** Localised name (patients: their display name + public tag). */
  name: string;
  level: string;
  room: string | null;
  /** Metres from the actor to the entity footprint. */
  distance: number;
  /** Degrees relative to the actor's facing (−180…180, + = right). */
  bearing: number;
  awareness: Awareness;
  visible: boolean;
  /** A path exists for this actor (null = not computed). */
  reachable: boolean | null;
  pathDistance?: number;
  /** Within interaction reach with line of sight right now. */
  inReach: boolean;
  capabilities?: string[];
  /**
   * Behaviour state (stored or derived), e.g. "idle", "attached", "open". A thing believed elsewhere (`lastKnown`):
   * the state it was in when the actor last saw it (`last-seen`), else none — never the state it is in now.
   */
  state?: string;
  /** The entity's version (EMBODIED R4); believed elsewhere: its version when last seen, else 0. */
  stateVersion: number;
  /**
   * Operations offered now (depend on the behaviour, its state and the actor's role). None for a thing believed
   * elsewhere or missing (`lastKnown`): nothing is done at it from here, and what it offers depends on where it is.
   */
  availableActions: string[];
  /** Bystander-visible cues (patients: posture, distressed, accessory; monitors: screen summary when visible). */
  cues?: Record<string, string>;
  /**
   * A movable thing not perceived now is reported where the actor believes
   * it is (lead note 1), and this says which belief: `usual` — where the
   * department keeps it (portable equipment not seen yet); `last-seen` —
   * where the actor last saw it (it may have moved since); `told` — where a
   * colleague said it is; `missing` — the actor looked where it believed it
   * was and it was not there (audit P1-8): its whereabouts are unknown, `room`
   * is null and distance and bearing measure to where it looked — never to
   * where it is. `level`, `room`, distances, bearing and reachability then
   * measure to that place; `state` is the one last seen (none unless
   * `last-seen`) and `availableActions` is empty: what it is and offers now
   * is not known from here (audit 2026-11-12 W1). Absent for perceived things
   * and things that never move.
   */
  lastKnown?: { kind: "usual" | "last-seen" | "told" | "missing"; label: string };
  /**
   * A carried item the actor perceives in someone else's hands: who carries it (their id and name — a member of staff
   * with their role, e.g. "Lin Xiao (Nurse)"). EMBODIED §8.1, audit 2026-11-12 P2-12.
   */
  holder?: { id: ActorId; name: string };
}

export interface WorldObservation {
  observationId: string;
  worldVersion: number;
  /** Simulated clinical minute. */
  clock: number;
  actor: { id: ActorId; role: ActorRole; pose: Pose; room: string | null; roomName: string | null; level: string; task: ActorState["task"]; holding: EntityId[] };
  entities: ObservedEntity[];
  truncated: boolean;
  recentEvents: WorldEventSummary[];
}

export interface EntityQuery {
  kind?: EntityKind | EntityKind[];
  /** Equipment type id / staff role / room kind. */
  type?: string;
  /** Every capability required. */
  capabilities?: string[];
  /** Case-insensitive substring of the localised name (either locale). */
  name?: string;
  room?: string;
  level?: string;
  /** Only entities this actor is aware of at these levels (default: visible, nearby, remembered, mapped). */
  awareness?: Awareness[];
  maxDistance?: number;
  visibleOnly?: boolean;
  reachableOnly?: boolean;
  /** Sort by straight-line or path distance (default "path" when reachability is computed). */
  sort?: "distance" | "path";
  limit?: number;
}

/** Facts about the patient the world may show (supplied by the session; never case answers). */
export interface PatientCues {
  posture?: "standing" | "sitting" | "lying";
  distressed?: boolean;
  accessory?: string | null;
  speaking?: boolean;
  /** The patient cannot speak now (`patient.nonVerbalWhen`): the authored reason in the session language ("" without one). */
  cannotSpeak?: string;
}

/** Read-only view of the clinical side the world needs (supplied by the session). */
export interface ClinicalView {
  caseDef: CaseDefinition;
  state(): SessionState;
  /** Bedside snapshot as `check_vitals` shows it (monitor screens show this when visible and attached). */
  bedside(): VitalsSnapshot | null;
  cues(slotId: string): PatientCues;
  /** Simulated minute (state().clock). */
  clock(): number;
}

/* ------------------------------------------------------------------ */
/* Navigation                                                          */
/* ------------------------------------------------------------------ */

/** Goals (mineflayer-pathfinder semantics, EMBODIED §7). Ranges in metres from the target footprint. */
export type NavGoal =
  /**
   * `yaw`: the heading to arrive with (radians, `Pose.yaw`'s convention) — a body back where it stood, turned as it
   * stood; absent: along the walk's last segment (where it stands already: as it is).
   */
  | { kind: "point"; x: number; z: number; level?: string; range?: number; yaw?: number }
  | { kind: "entity"; id: EntityId; range?: number }
  | { kind: "interact"; id: EntityId; operation?: string }
  | { kind: "room"; id: string }
  | { kind: "follow"; id: EntityId; range?: number }
  /** `sameRoom`: only spots in the target's own room (a screen is never read through a window, EMBODIED §6). */
  | { kind: "look"; id: EntityId; range?: number; sameRoom?: boolean }
  | { kind: "any"; goals: NavGoal[] };

export type NavErrorCode =
  | "TARGET_NOT_FOUND"
  | "TARGET_NOT_REACHABLE"
  | "PATH_BLOCKED"
  | "STALE_DESTINATION"
  | "MOVEMENT_INTERRUPTED"
  | "NAVIGATION_TIMEOUT"
  | "ACCESS_DENIED"
  | "NO_INTERACTION_POINT";

export interface PathPoint {
  x: number;
  z: number;
  level: string;
  /** Connector used to reach this point from the previous one, if any. */
  via?: EntityId;
}

export interface NavRequest {
  actorId: ActorId;
  from: Pose;
  goal: NavGoal;
  role: ActorRole;
  /** Max A* expansions per level segment. */
  maxExpanded?: number;
  /** Only connectors usable with a wheelchair, bed or cart (no stairs) — e.g. while pushing a cart. */
  accessibleOnly?: boolean;
  /**
   * Plan through movable obstacles — displaced carts, obstacles, other bodies: a team moving a patient sets
   * them aside (the route a relocation records). Walls, fixed equipment, locks and zones still apply.
   */
  ignoreObstacles?: boolean;
  /**
   * Where the planning actor believes things are (EMBODIED §4 "Whereabouts", audit P1-8): a goal on one of these
   * entities leads to that place — the interaction points, reach and line of sight of its footprint standing there —
   * instead of where it really is. The action bus passes the actor's stale beliefs; a custom backend may ignore it.
   */
  believed?: Readonly<Record<EntityId, SeenPlace>>;
  /**
   * Where other bodies stand now: a goal cell closer to one of them than a body's depth (`BODY_FOOTPRINT.standing.d`) is
   * left out — a place to stand that no other body stands on (`WorldRuntime.plan`'s `clear`). A goal whose every cell
   * is taken fails as it would with none. Walks leave it out: bodies pass and meet.
   */
  occupied?: readonly { level: string; x: number; z: number }[];
}

export type NavPlan =
  | {
      ok: true;
      goal: NavGoal;
      path: PathPoint[];
      /** Metres along the path (connectors count their walking length). */
      length: number;
      /** Walking time at the avatar's speed plus connector times. */
      travelSeconds: number;
      /** Final pose (facing the target for interact/look goals). */
      target: Pose;
      /**
       * The entity whose interaction point was chosen (interact/any goals); for a goal's `operation` (EMBODIED §7), what
       * placed the spot: the patient for an operation the patient alone places, else the thing whose operation it is.
       */
      targetEntity?: EntityId;
    }
  | { ok: false; goal: NavGoal; code: NavErrorCode; message: string; details?: Record<string, unknown> };

/** Pluggable planner (EMBODIED R12). The default is the grid A* with a level portal graph. */
export interface NavigationBackend {
  readonly id: string;
  plan(request: NavRequest): NavPlan;
  /** Recompute blocked cells in an area (moved cart, door locked, obstacle). */
  invalidate(area?: { level: string; minX: number; maxX: number; minZ: number; maxZ: number }): void;
}

/** Walking speed used for travel time (the avatar's walk speed, V4 PHYSICS.speed). */
export const WALK_SPEED = 3.9;

/** Navigation telemetry (EMBODIED §7, proposal §8.5). */
export interface NavigationRecord {
  actionId: string;
  actorId: ActorId;
  goal: NavGoal;
  ok: boolean;
  code?: NavErrorCode;
  length: number;
  replans: number;
  travelSeconds: number;
  arrivalError: number;
  path: PathPoint[];
}

/* ------------------------------------------------------------------ */
/* Spatial policy                                                      */
/* ------------------------------------------------------------------ */

/**
 * What a clinical tool call needs (EMBODIED §6). `at-provider` with
 * `fixedOnly`: only non-portable providers count (a station or request
 * terminal — the alternative to bringing a bedside device to the patient);
 * `providerKinds` narrows the interaction kinds that count (default
 * workstation, device, monitor). `bedside-provider` `delivered`:
 * capabilities whose goods are delivered to the bedside
 * (`DELIVERED_CAPABILITIES`: pharmacy-dispensed drugs, blood products) — they
 * need an in-service provider somewhere in the facility, never one at the
 * bedside. `at-patient` `why`: what is done there (`sample`: the specimen is
 * taken at the patient; `observations`: vitals by hand; `notes`: a record
 * review read in the notes at the bedside), for the message.
 * `monitor-screen`: the patient's attached monitor read from its screen —
 * within `range` with line of sight from the monitor's own room.
 * `clinical`: a fact of the patient's clinical state the engine must hold
 * (`condition`, core Condition DSL) — e.g. IV access before an IV drug, a
 * sample before a lab order; `need` names it, `interventionId` the
 * intervention that establishes it. `all-of`: every option must hold.
 */
export type SpatialRequirement =
  | { kind: "anywhere" }
  | { kind: "near-patient"; range: number; lineOfSight: boolean }
  | { kind: "at-patient"; range: number; why?: "sample" | "observations" | "notes" }
  | { kind: "at-provider"; capabilities: string[]; range?: number; fixedOnly?: boolean; providerKinds?: InteractionKind[] }
  | { kind: "bedside-provider"; capabilities: string[]; patientRange: number; delivered?: string[] }
  | { kind: "monitor-screen"; range: number }
  | { kind: "clinical"; condition: Condition; need: "iv-access" | "sample" | (string & {}); interventionId?: string }
  /**
   * The patient within reach of an in-service device providing every capability (a study done on the patient
   * at a fixed device — the CT scanner, the C-arm — or a patient-performed test at a station): no walk of the
   * actor fixes it — the patient is brought there (`transport_patient`, review G8).
   */
  /** `beds`: a bed-kind placement providing the capabilities counts as well (an operating table). */
  | { kind: "patient-at-provider"; capabilities: string[]; beds?: boolean }
  | { kind: "any-of"; options: SpatialRequirement[] }
  | { kind: "all-of"; options: SpatialRequirement[] };

/** The clinical tool call being checked, in engine terms (no dependency on the agent package). */
export interface ClinicalIntent {
  tool: string;
  /**
   * `operate`: a step of the case's operation (docs/PROCEDURE.md); `observe`: the operative field on the laparoscopic
   * screen; `count`: an entry of the surgical count (docs/TEAM.md §4.3) — where it is made is the device operation's
   * own requirement (at the count board, the wand at the table); `acquire`: the acquisition of an ordered study (EMBODIED
   * §8.7) — the patient on the device a study done on them needs (`anywhere`: acquired at the order).
   */
  kind: "ask" | "examine" | "vitals" | "order" | "read" | "acquire" | "intervene" | "operate" | "observe" | "consult" | "delegate" | "cognitive" | "count";
  itemId?: string;
  findingId?: string;
  investigationId?: string;
  interventionId?: string;
  /** Staff role/agent for consult/delegate. */
  agent?: string;
}

export type SpatialErrorCode = "SPATIAL_REQUIREMENT_UNMET" | "SPATIAL_PRECONDITION_CHANGED";

/**
 * The way forward of a recoverable refusal: walk to `goal` (pass it to
 * `navigate_to`); then, when set, do `then` before retrying — a fetch:
 * `move_to` the cart (`targetId`) with `goal` the patient.
 */
export interface ActionHint {
  goal: NavGoal;
  label: string;
  then?: { operation: string; targetId: EntityId; goal?: NavGoal; parameters?: Record<string, unknown> };
}

export type SpatialCheck =
  | { ok: true; requirement: SpatialRequirement; satisfiedBy: EntityId[] }
  | {
      ok: false;
      code: SpatialErrorCode;
      requirement: SpatialRequirement;
      /**
       * Which part failed: "not-near-patient", "not-at-patient", "patient-not-visible", "no-provider-in-reach",
       * "provider-not-at-bedside" (hint: fetch the cart and `move_to` it to the patient; null when none can be brought),
       * "provider-busy" (every provider at the bedside is reserved by someone else; hint: an alternative to fetch),
       * "no-monitor-attached", "monitor-not-in-view", "clinical-prerequisite" (no hint: `details.prerequisite` names
       * the tool call that establishes it), "no-provider-in-facility", "no-patient" (no patient bound to the world).
       */
      reason: string;
      /** Localised explanation. */
      message: string;
      /** Where to go: pass `hint.goal` to `navigate_to`, then do `hint.then` if set (null when nothing in the facility satisfies it). */
      hint: ActionHint | null;
      /** Measurements behind the reason: `distance`, `range`, `missing` capabilities, `providers`… */
      details?: Record<string, unknown>;
    };

export interface SpatialPolicy {
  requirementFor(intent: ClinicalIntent, binding: EncounterBinding): SpatialRequirement;
}

/** Bedside radius around the patient slot (same as the web world's `BEDSIDE_RADIUS`). */
export const BEDSIDE_RADIUS = 6;

/** Default ranges (m, from the target footprint). */
export const RANGES = { talk: 3, contact: 1.5, screen: 6, interact: 1.5 } as const;

/* ------------------------------------------------------------------ */
/* Device behaviours (catalog `behavior`, EMBODIED §8)                 */
/* ------------------------------------------------------------------ */

/**
 * World predicates (preconditions of operations, skill pre/postconditions) —
 * the core catalog schema's `WorldPredicate` (zod-validated in catalogs).
 */
export type WorldPredicate = CoreWorldPredicate;

/**
 * The clinical side of an operation: a clinical tool run through the
 * session's tool path. `select`: "param" (operation parameter
 * `investigation` / `intervention` / `finding`), the first case item whose
 * `requires` is provided by this device (`capability`), or the case's
 * monitoring intervention (`monitoring`).
 */
export type ClinicalEffect = CoreClinicalEffect;

/** One operation of a device behaviour (core `BehaviorOperation`): `from` states ("*" = any), `to`, `requires`, `clinical`, `durationSeconds`, `reserve`/`release`, `roles`. */
export type BehaviorOperation = CoreBehaviorOperation;

/** Declarative device state machine (core `DeviceBehavior`); `derived` states mirror the engine and are never stored (EMBODIED R6). */
export type DeviceBehavior = CoreDeviceBehavior;

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

/** Generic operations; device-specific operations come from behaviours. */
export type WorldOperation =
  | "navigate"
  | "approach"
  | "look_at"
  | "interact"
  | "open"
  | "close"
  | "lock"
  | "unlock"
  | "pick_up"
  | "put_down"
  | "equip"
  | "move_to"
  | "wash_hands"
  /** Search within reach of where the actor stands, or a thing within reach (`targetId`: the wound): what is concealed there is revealed. */
  | "search"
  | "cancel"
  | (string & {});

export interface WorldActionRequest {
  /** Caller-chosen id; a retried request with the same id returns the recorded result. */
  actionId: string;
  actorId: ActorId;
  operation: WorldOperation;
  targetId?: EntityId;
  goal?: NavGoal;
  /**
   * The operation's parameters. `navigate`: `clear: true` — a walk to where the body will stand and work (the care
   * team's walk to the operating table): it ends on a spot no other body stands on (`WorldRuntime.plan`'s `clear`),
   * else where it would end.
   */
  parameters?: Record<string, unknown>;
  /** Strict global check (rarely needed). */
  expectedWorldVersion?: number;
  /** Optimistic concurrency on the target entity (recommended). */
  expectedTargetVersion?: number;
  /**
   * The actor this action is done for (a delegated task, EMBODIED §8): the
   * events it causes are that actor's to observe, wherever it is (G13).
   */
  onBehalfOf?: ActorId;
}

export type WorldErrorCode =
  | NavErrorCode
  | SpatialErrorCode
  | "INVALID_REQUEST"
  | "UNKNOWN_ACTOR"
  | "OPERATION_NOT_SUPPORTED"
  | "PRECONDITION_FAILED"
  | "NOT_IN_RANGE"
  | "NOT_VISIBLE"
  | "NOT_AUTHORIZED"
  | "DEVICE_BUSY"
  | "DEVICE_UNAVAILABLE"
  | "STALE_STATE"
  | "HANDS_FULL"
  | "NOT_HOLDING"
  | "CANCELLED"
  | "CLINICAL_REJECTED"
  | "APPROVAL_DENIED";

export interface WorldActionResult {
  actionId: string;
  status: "completed" | "failed" | "cancelled";
  errorCode?: WorldErrorCode;
  /** Localised, model- and learner-facing. */
  message: string;
  worldVersion: number;
  targetVersion?: number;
  /** Navigation details (navigate/approach/move_to). */
  navigation?: NavigationRecord;
  /** Simulated seconds this action took (travel + operation duration). */
  elapsedSeconds?: number;
  /** Outcome of the clinical effect (tool name, ok, output) — present when a clinical tool ran. */
  clinical?: { tool: string; ok: boolean; output: string };
  /** Ids of engine domain events caused by the clinical effect. */
  clinicalEventIds?: string[];
  events: WorldEvent[];
  /** Where to go / what to do next when the failure is recoverable (`then`: an operation to do on arrival, e.g. a fetch). */
  hint?: ActionHint | null;
  /**
   * A moved item (`move_to`): how far it actually moved and where it stands now, and `already_at_destination` when
   * it already satisfied the destination and nothing was moved (docs/EMBODIED.md §5).
   */
  moved?: { entityId: EntityId; displacement: number; at: { x: number; z: number; level: string }; satisfied: boolean; alreadyAtDestination?: true };
  /**
   * A walk to a movable thing the actor did not perceive and believed elsewhere than it is (EMBODIED §4, audit P1-8):
   * it went where it believed the thing was (`kind`: how it knew; `room`: there), and `found` says what it found there —
   * `in-view`: not there, but in view from there, so the walk went on to it; `absent`: neither — it now knows the thing
   * is missing (`STALE_DESTINATION`); `unknown`: it already knew it was missing, so there was nowhere to go (no walk).
   */
  belief?: { entityId: EntityId; kind: "last-seen" | "told" | "usual" | "missing"; room: string | null; found: "in-view" | "absent" | "unknown" };
  /**
   * The receipt this action wrote (EMBODIED §8.1, audit 2026-11-12 P2-12): a `hand_over` of an item kept in custody
   * (the receiver to confirm), or a `confirm_receipt` (confirmed).
   */
  receipt?: HandoffReceipt;
}

/** Result of running a clinical tool through the session's tool path (hooks → precheck → approval → engine). */
export interface ClinicalInvokeResult {
  ok: boolean;
  output: string;
  /**
   * "denied" when the approval gate or a hook refused; "rejected" when the engine refused; "spatial" when the
   * session's spatial gate refused (its re-check right before the engine commit: the body moved while an
   * approval was pending) — `code`, `message` and `hint` say which and where to go (review C13);
   * "unauthorized" when the acting body's role may not do this (authority, scope of practice — review G2).
   * None of them committed anything.
   */
  outcome: "ok" | "denied" | "rejected" | "error" | "cancelled" | "spatial" | "unauthorized";
  clinicalEventIds: string[];
  /** Outcome "spatial": the refusal's code. */
  code?: Extract<WorldErrorCode, "SPATIAL_REQUIREMENT_UNMET" | "SPATIAL_PRECONDITION_CHANGED">;
  /** Outcomes "spatial" / "unauthorized": the reason, in the session's language. */
  message?: string;
  /** Outcome "spatial": where to go (a navigation goal), or null when no walk fixes it. */
  hint?: ActionHint | null;
}

/** What the action bus tells the session about a clinical effect (review C4). */
export interface ClinicalInvokeContext {
  /** The world action carrying the effect out: the session runs the tool through exactly that action's caller. */
  actionId: string;
}

/** The session side the action bus calls for clinical effects (EMBODIED R3: one path to a clinical effect). */
export interface ClinicalPort {
  invoke(actorId: ActorId, tool: string, args: Record<string, unknown>, signal?: AbortSignal, context?: ClinicalInvokeContext): Promise<ClinicalInvokeResult>;
  /** Charge simulated time (travel, operation duration): `advance-time { reason }` on simulated clocks; no-op on static clocks. */
  elapse(seconds: number, reason: "travel" | "procedure"): void;
}

/**
 * Moves bodies along planned paths. Headless: instant. Browser: animates the
 * avatar/NPC rig and resolves on arrival (EMBODIED §2). The world commits the
 * pose the mover reports.
 */
export interface Mover {
  move(actorId: ActorId, plan: Extract<NavPlan, { ok: true }>, signal?: AbortSignal): Promise<{ arrived: boolean; pose: Pose; replans: number }>;
  /** Show a moved cart / held item (browser); headless no-op. */
  placeEntity?(entityId: EntityId, position: (Vec3 & { level: string; rot?: number }) | null): void;
  /** Door animation (browser); headless no-op. */
  setDoor?(entityId: EntityId, open: boolean): void;
}

/** Camera frames (browser runtime only; EMBODIED §4). */
export interface CameraSensor {
  frame(actorId: ActorId, opts: { maxWidth: number; quality: number }): Promise<CameraObservation | null>;
}

export interface CameraObservation {
  mimeType: "image/png" | "image/jpeg";
  /** Base64 (no data: prefix). */
  imageData: string;
  width: number;
  height: number;
  /** Simulated minute and wall time (ms since epoch, injected clock). */
  clock: number;
  timestamp: number;
  cameraPose: Pose;
}

/* ------------------------------------------------------------------ */
/* The runtime                                                          */
/* ------------------------------------------------------------------ */

export interface WorldRuntimeOptions {
  facility: FacilityDefinition;
  catalogs: EquipmentCatalog[];
  binding: EncounterBinding;
  clinical: ClinicalView;
  /**
   * The session's tool path (EMBODIED R3): operations with a clinical effect
   * run their tool through it, and travel / procedure time is charged with
   * `elapse`. Without a port, clinical operations fail (`CLINICAL_REJECTED`)
   * and no time is charged.
   */
  port?: ClinicalPort;
  /** Injected clock (ms) and id generator (determinism). */
  now: () => number;
  newId: () => string;
  perception?: Partial<PerceptionOptions>;
  policy?: SpatialPolicy;
  backend?: NavigationBackend;
  mover?: Mover;
  camera?: CameraSensor;
  /** Restore physical state (resume). */
  snapshot?: WorldStateSnapshot;
  /** Initial pose of the primary actor (default: facility spawn). */
  spawn?: Pose;
  /** Receives one span per world action and observation (EMBODIED §10; `TraceRecorder` implements it). */
  trace?: TraceSink;
}

/**
 * One world per encounter. Every state-changing method goes through the
 * action bus (validation, authority, preconditions, spatial checks, clinical
 * effect via `ClinicalPort`, TOCTOU re-check, commit, events).
 */
export interface WorldRuntime {
  readonly facility: FacilityDefinition;
  readonly levels: LevelInfo[];
  readonly collision: CollisionModel;
  readonly version: number;

  /* registry */
  entity(id: EntityId): SemanticEntity | null;
  entities(): SemanticEntity[];
  /** Resolve a possibly unprefixed id ("ecg-cart-01" → "eq:ecg-cart-01") when unambiguous. */
  resolveId(idOrAlias: string): EntityId | null;

  /* actors */
  actor(id: ActorId): ActorState | null;
  actors(): ActorState[];
  /** Sensor update from a human-controlled body (browser, ~10 Hz). Not an action; bumps only the actor's own version. */
  updatePose(actorId: ActorId, pose: Pose): void;

  /* perception (read-only) */
  observe(actorId: ActorId, opts?: Partial<PerceptionOptions>): WorldObservation;
  find(actorId: ActorId, query: EntityQuery): ObservedEntity[];
  inspect(actorId: ActorId, id: EntityId): (ObservedEntity & { description: string; usage?: string; operations: { op: string; name: string; available: boolean; reason?: string; code?: string }[] }) | null;
  /**
   * What the world says now to each operation an entity offers, for this actor (§8.2): the action bus's own checks, in
   * its order — first where the actor believes a movable thing it does not perceive is (believed elsewhere, or known to
   * be missing: refused there, `NOT_IN_RANGE`, never by its true place or state — audit P1-8, W1), then its `precheck` —
   * role and control, availability, reservation and busy, held by another, record binding, state, preconditions; never
   * where the actor stands, which a short walk fixes — `available` (= `availableActions` for a thing in view, and none
   * for one believed elsewhere or missing), or the refusal's code and message, and `fixable` when the refusal carries a
   * way the actor can take (a place to go, then what to do there: the hint the action bus returns on the attempt —
   * fetch the cart to the patient, wash at the sink, switch the evacuator on, walk to where the thing is believed to
   * be). Read-only: no trace span, nothing remembered (`inspect` also judges where the actor stands and records the
   * look). A front-end greys out what is not available and not fixable, and leaves a fixable one to ask (its hint comes
   * back: "Go there"; docs/EMBODIED.md §8.2). Empty for an unknown id.
   */
  offers(actorId: ActorId, id: EntityId): { op: string; available: boolean; code?: WorldErrorCode; reason?: string; fixable?: true }[];
  /**
   * Whether a search by this actor — of `targetId`, or where it stands — is refused before it runs, and why: its role,
   * and the wound rule (§8.6: the patient during the operation, in the team's room, by whoever holds `retract`). The one
   * check a `search` request goes through. Read-only. Null: the world would carry it out.
   */
  searchRefusal(actorId: ActorId, targetId?: EntityId): { code: WorldErrorCode; message: string } | null;
  /**
   * In-service devices of an equipment type near an entity — the same level, footprint to footprint within `within` m
   * (default the `nearbyState` range), itself excluded — with their behaviour state, nearest first: what a
   * `nearbyState` precondition reads (devices that depend on devices). `states`: every state it is in — a carried
   * item is "held" and in its own lifecycle state; `nearbyState` matches any.
   */
  nearby(aroundId: EntityId, type: string, within?: number): { id: EntityId; state: string | null; states: string[] }[];
  roomInfo(actorId: ActorId, roomId?: string): { id: string; name: string; kind: string; level: string; exits: { door: EntityId; to: string | null; toName: string }[]; entities: ObservedEntity[] } | null;
  canSee(actorId: ActorId, id: EntityId): boolean;
  /**
   * Localised name of where a point is (lead note 2): its room; in no room
   * inside a building, that building's corridor; outdoors, the facility's
   * outdoor region (`outdoorRegion`, e.g. "Healing Garden"). In `locale`
   * (default: the world's).
   */
  regionName(at: { level: string; x: number; z: number }, locale?: string): string;
  /**
   * What an actor knows of where a thing is (EMBODIED §4 "Whereabouts", audit P1-8): perceived now, fixed, last seen,
   * told by a colleague, usually kept, or missing (looked for and not found); null for unknown ids and things it does
   * not know at all. Read-only (records nothing).
   */
  whereabouts(actorId: ActorId, id: EntityId): Whereabouts | null;
  /**
   * "Where is …?" asked of a colleague (`colleagueId`), or of every colleague nearest first until one knows (EMBODIED
   * §4, audit P1-8): a colleague answers from what they know first-hand or were told — they see it, saw it last or left
   * it there, or were told —, never from where it really is; a place the asker already looked at without finding it is
   * no answer. When one knows, the asker now believes it is there (told: `SeenPlace.toldBy`; no longer missing).
   * Memory only: no version changes, no event; the trace records the inquiry and the update.
   */
  askWhereabouts(askerId: ActorId, id: EntityId, colleagueId?: ActorId): WhereaboutsAnswer;
  /**
   * The receipts of hand-overs of items kept in custody (EMBODIED §8.1, audit 2026-11-12 P2-12): of one item, oldest
   * first, or of every item, by simulated minute then item. Read-only.
   */
  receipts(id?: EntityId): HandoffReceipt[];
  /**
   * The receipts an actor is to confirm now — THE custody rule (EMBODIED §8.1, `awaitingConfirmation`): of the items in
   * its hands, those whose last hand-over names it and awaits its confirmation. What a front-end offers "Sign for it"
   * on and what a member of staff signs for in their round. Read-only, unrecorded (no trace span).
   */
  receiptsToConfirm(actorId: ActorId): HandoffReceipt[];

  /* navigation (read-only planning) */
  /**
   * A route as the actor's navigation would plan it: a goal on a movable thing it believes elsewhere leads to that belief
   * (§4). `clear`: a place to stand, not a walk — no goal cell another body stands on (any other actor's or member of
   * staff's on that level, `NavRequest.occupied`): where a body is put, as a place's start puts the learner's at the
   * operating table.
   */
  plan(actorId: ActorId, goal: NavGoal, opts?: { clear?: boolean }): NavPlan;

  /* spatial policy */
  /**
   * Is the actor where `intent` can be carried out (EMBODIED §6)? The session
   * calls it before the approval gate and again (`recheck: true`, failures
   * then carry `SPATIAL_PRECONDITION_CHANGED`) immediately before the engine commit.
   */
  checkSpatial(actorId: ActorId, intent: ClinicalIntent, opts?: { recheck?: boolean }): SpatialCheck;
  /**
   * Is a record-backed board (`derived: "case-record"`) bound to the encounter now — in the patient's room? Only then
   * does it show and write the case record (a session re-checks it right before committing a board's clinical act).
   */
  recordBound(id: EntityId): boolean;
  /** The room at a point (null: outdoors, a corridor without a room, or off the plan). */
  roomAt(at: { level: string; x: number; z: number }): string | null;
  /** The room an entity or actor is in now (a moved, dropped or carried item: where it is, not where it was placed); null outdoors or unknown. */
  roomOf(id: EntityId): string | null;
  /**
   * THE bedside rule (EMBODIED §6), where the entity stands now (a moved cart
   * where it was parked, a carried item with its holder): on the patient
   * slot's level, and in the slot's room — or within `BEDSIDE_RADIUS` of the
   * slot point and visible from it or a short walk away, across a room
   * boundary only for an open slot (outdoors) or a cart just outside the
   * room. Never through a wall. The policy, device preconditions, the
   * patient's monitor, delegation, skills and the benchmark all use it.
   * False for unknown ids and without a patient slot.
   */
  atBedside(id: EntityId): boolean;
  /** In-service equipment providing `capability` that is at the bedside now (`atBedside`), in registry order. */
  bedsideProviders(capability: string): EntityId[];
  /**
   * THE capability rule: what a device provides now — nothing out of service; in a behaviour state that declares
   * `supplies`, only those (a laparoscopy tower switched off gives no picture and no gas); otherwise all of its
   * capabilities. Empty for anything that is not equipment.
   */
  provides(id: EntityId): string[];
  /**
   * The behaviour state an entity is in now (EMBODIED §8.1): stored, or the state its placement starts in; a
   * door's record; derived from the case (a monitor's attachment, a record-backed board); a carried item's
   * "held" / "equipped". Null for an entity without a behaviour. What is drawn of a device follows it (a state's
   * `look`): front-ends ask here, whoever changed the state.
   */
  stateOf(id: EntityId): string | null;

  /* the patient's body (EMBODIED §8, patient transport) */
  /** Where the patient is now (bed space or provider, posture, support, trolley, home); null without a patient. */
  patientPlace(): PatientPlace | null;
  /** The patient's monitor where the patient is now: the bed space's linked monitor, else one at the bedside; null: none. */
  patientMonitor(): EntityId | null;
  /**
   * THE screen rule (EMBODIED §6 `monitor-screen`): the patient's monitor this actor can read now — in service,
   * from the monitor's own room, within the screen range with line of sight (never through a window) — or null.
   * Attachment is the engine's (`monitorAttached`), not part of this rule.
   */
  screenInView(actorId: ActorId): EntityId | null;
  /**
   * THE screen rule, the device's side (EMBODIED §6, audit 2026-11-12 P2-13): the patient whose bedside the live
   * screen (`vitals` / `ecg`) of device `id` shows now — the patient's monitor; another device in service at their
   * bedside, by their bed (no other bed space of their room nearer), in use (a stored behaviour out of its initial
   * state: the ECG cart from `prepare` to `reset`) — or null: it shows nobody. Wherever the device was wheeled;
   * front-ends draw that patient's bedside snapshot or "no patient", and never bind a screen to a bed themselves.
   */
  screenPatient(id: EntityId): EntityId | null;
  /**
   * Move the patient to a destination at once: a transfer the team carries out (a disposition, entering a phase
   * with a location) — nobody walks, no time is charged (the clinical act's own time). Already there: nothing
   * moves; no such place in the facility: the patient stays (`ok: false`, a localised message). `cause`: the phase or
   * the intervention that moved them, recorded on the leg (a relocation: no journey, EMBODIED §8.4).
   */
  relocatePatient(destination: PatientDestination, cause?: { phase: string } | { intervention: string }): PatientRelocation;
  /** Re-read the patient's clinical posture (after an intervention): the body's collider follows; true when the body changed. */
  refreshPatient(): boolean;

  /* actions */
  execute(request: WorldActionRequest, signal?: AbortSignal): Promise<WorldActionResult>;
  /** Last result of an action (feedback / idempotency). */
  feedback(actionId: string): WorldActionResult | null;
  cancel(actorId: ActorId): boolean;

  /* scenario / instructor controls (benchmark, tests) */
  setObstacle(obstacle: DynamicObstacle, present: boolean): void;
  setAvailability(id: EntityId, available: boolean): void;
  /** Put a handheld item beside another placement at once (scenario initial conditions; nobody carries it). */
  /**
   * Put a handheld item beside a placement (or the patient) at once (a scenario's initial conditions); `concealed`:
   * out of sight until searched for; `inside`: concealed in that placement (the wound), found only by searching it.
   */
  placeItem(id: EntityId, besideId: EntityId, opts?: { concealed?: boolean; inside?: boolean }): void;
  setDoor(id: EntityId, state: { open?: boolean; locked?: boolean }): void;

  /* events & persistence */
  subscribe(listener: (event: WorldEvent, version: number) => void): () => void;
  /**
   * The transport a restored snapshot was taken in the middle of (`WorldStateSnapshot.journey`), once: the session
   * resumes it with the same walker; null otherwise (and on every later call).
   */
  restoredJourney(): WorldJourney | null;
  snapshot(): WorldStateSnapshot;
}

/* ------------------------------------------------------------------ */
/* Traces (EMBODIED §10)                                               */
/* ------------------------------------------------------------------ */

export type TraceSpanKind = "observation" | "plan" | "navigation" | "interaction" | "clinical_action" | "state_change" | "verification" | "assessment";

export interface TraceSpan {
  id: string;
  parentId: string | null;
  kind: TraceSpanKind;
  /** Tool or operation name. */
  name: string;
  actorId: ActorId | null;
  /** Wall-clock ms (injected) and simulated minute at start/end. */
  startedAt: number;
  endedAt: number;
  clockStart: number;
  clockEnd: number;
  worldVersion: number;
  ok: boolean;
  /** Action id, clinical event ids, entity ids, error code… */
  refs: { actionId?: string; clinicalEventIds?: string[]; entities?: EntityId[]; errorCode?: string };
  /** Small structured payload (no large blobs, no secrets). */
  data?: Record<string, unknown>;
}

export interface EpisodeTrace {
  format: "clinicalcraft-trace@1";
  episodeId: string;
  caseId: string;
  facilityId: string;
  embodiment: "clinical" | "embodied";
  spans: TraceSpan[];
}

/** Where the runtime writes spans (`TraceRecorder` implements it): `add` assigns the span id. */
export interface TraceSink {
  add(span: Omit<TraceSpan, "id">): TraceSpan;
}

/* ------------------------------------------------------------------ */
/* Re-exports for convenience                                          */
/* ------------------------------------------------------------------ */

export type { Condition };
