/**
 * Game controllers while walking (docs/HOSPITAL.md): the left stick walks, the right stick looks, a button works
 * what is in front of you. At a bedside and in theatre the controllers are those pages' own (bedside/pad.ts).
 *
 * One controller plays alongside the keyboard and mouse, as the same person. A second one joins as a second person
 * when its holder presses a button. One controller can also be handed to a second person while the first keeps the
 * keyboard. Pure but for the reading of the pads, so a test drives it without a controller.
 */
import type { Steer } from "../world/guest.js";

export type Who = 0 | 1;
export type WalkButton = "use" | "back" | "patients" | "map" | "menu";

const DEAD = 0.16;
const BUTTONS: Readonly<Record<WalkButton, readonly number[]>> = { use: [0, 7], back: [1], patients: [3, 2], map: [8], menu: [9] };
const SPRINT = [10, 6, 4];

export interface RawPad {
  index: number;
  axes: readonly number[];
  buttons: readonly { pressed: boolean }[];
}

/** A stick with its rest position cut out, and full travel still full. */
export function stick(x: number, y: number): [number, number] {
  const d = Math.hypot(x, y);
  if (d < DEAD) return [0, 0];
  const k = Math.min(1, (d - DEAD) / (1 - DEAD)) / d;
  return [x * k, y * k];
}

export function steerOf(p: RawPad): Steer {
  const on = (i: number): number => (p.buttons[i]?.pressed ? 1 : 0);
  const [side, back] = stick(p.axes[0] ?? 0, p.axes[1] ?? 0), [lookX, lookY] = stick(p.axes[2] ?? 0, p.axes[3] ?? 0);
  return {
    forward: on(12) - on(13) || -back,
    side: on(15) - on(14) || side,
    lookX,
    lookY,
    sprint: SPRINT.some((i) => !!p.buttons[i]?.pressed),
  };
}

export interface WalkHost {
  /** Are the players walking now (no window open, nobody at a bedside)? */
  walking(): boolean;
  two(): boolean;
  steer(who: Who, s: Steer | null): void;
  press(button: WalkButton, who: Who): void;
  /** The menu button at a bedside or in theatre: back to the walk. */
  away(): void;
  /** A second controller asks to join. */
  join(): void;
  changed(count: number): void;
}

export interface WalkPads {
  tick(): void;
  count(): number;
  stop(): void;
}

const readAll = (): RawPad[] => {
  try {
    return [...(navigator.getGamepads?.() ?? [])].filter((g): g is Gamepad => !!g && g.connected);
  } catch {
    return [];
  }
};

export function walkPads(host: WalkHost, opts: { read?: () => RawPad[]; frame?: (fn: () => void) => () => void } = {}): WalkPads {
  const read = opts.read ?? readAll, was = new Map<number, Set<number>>();
  let count = 0, driving: [boolean, boolean] = [false, false];
  const tick = (): void => {
    const pads = read();
    if (pads.length !== count) {
      count = pads.length;
      host.changed(count);
    }
    const walking = host.walking(), two = host.two(), now: [boolean, boolean] = [false, false];
    for (const [seat, p] of pads.entries()) {
      const before = was.get(p.index), down = new Set(p.buttons.flatMap((b, i) => (b.pressed ? [i] : [])));
      was.set(p.index, down);
      // two people: two controllers are one each, a single one belongs to whoever has no keyboard
      const who: Who = two && (pads.length === 1 || seat > 0) ? 1 : 0;
      // a button already down when the walk resumes was pressed for something else
      const fresh = (list: readonly number[]): boolean => !!before && list.some((i) => down.has(i) && !before.has(i));
      if (!walking) {
        if (fresh(BUTTONS.menu)) host.away();
        continue;
      }
      if (!two && seat > 0) {
        if (fresh([0, 9])) host.join();
        continue;
      }
      if (seat > 1) continue;
      for (const b of Object.keys(BUTTONS) as WalkButton[]) if (fresh(BUTTONS[b])) host.press(b, who);
      now[who] = true;
      host.steer(who, steerOf(p));
    }
    for (const w of [0, 1] as const) if (driving[w] && !now[w]) host.steer(w, null);
    driving = now;
  };
  let on = true;
  const stop = opts.frame
    ? opts.frame(tick)
    : ((): (() => void) => {
        const step = (): void => {
          if (!on) return;
          tick();
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
        return () => (on = false);
      })();
  return { tick, count: () => count, stop };
}
