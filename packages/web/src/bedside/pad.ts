/**
 * Game controllers (docs/BEDSIDE.md): one controller works both hands, two work one each, so one player can hold
 * both or two can share the case — one as surgeon, one as assistant. A pointer and a finger keep working
 * throughout; a controller only ever moves a highlight and presses, so nothing depends on having one.
 *
 * Pure but for the reading of the pads: `watchPads` is given a way to read them and a way to be ticked, so a test
 * drives it without a browser or a controller. A controller plugged in or pulled out mid-case is picked up at the
 * next tick and changes nothing else.
 */
export type Player = 0 | 1;

/** What a controller is doing now, as this page reads it. */
export interface PadRead {
  index: number;
  id: string;
  /** −1…1, the stick or the d-pad on the vertical. */
  y: number;
  x: number;
  press: boolean;
  back: boolean;
  nextHand: boolean;
  prevHand: boolean;
}

export interface PadHost {
  /** Move the highlight by n for this player. */
  move(by: number, player: Player): void;
  /** Press what is highlighted. */
  press(player: Player): void;
  /** The press is over (a button that is held to confirm stops here). */
  release?(player: Player): void;
  /** Step back (close the theatre, put an instrument down). */
  back(player: Player): void;
  /** Work the next or the previous hand. */
  hand(by: number, player: Player): void;
  /** How many controllers are on, and who holds what: for the legend on screen. */
  changed?(pads: PadRead[]): void;
}

export interface PadWatch {
  /** Read the pads once and act on what changed. Called for you while the page runs. */
  tick(at: number): void;
  pads(): PadRead[];
  stop(): void;
}

const DEAD = 0.4;
const FIRST = 320;
const AGAIN = 110;

/** The standard mapping, as a browser reports it: 0 south, 1 east, 4/5 shoulders, 12–15 d-pad. */
export function readPad(g: Gamepad): PadRead {
  const axis = (i: number): number => (Math.abs(g.axes[i] ?? 0) > DEAD ? (g.axes[i] ?? 0) : 0);
  const on = (i: number): boolean => !!g.buttons[i]?.pressed;
  const dpadY = (on(13) ? 1 : 0) - (on(12) ? 1 : 0);
  const dpadX = (on(15) ? 1 : 0) - (on(14) ? 1 : 0);
  return {
    index: g.index,
    id: g.id,
    y: dpadY || axis(1),
    x: dpadX || axis(0),
    press: on(0) || on(7),
    back: on(1),
    nextHand: on(5),
    prevHand: on(4),
  };
}

/**
 * Can this page read controllers at all? A page inside a frame is only allowed to when the frame says so, and a
 * browser that refuses throws or offers nothing. This says what the page can do, never whether one is plugged in.
 */
export function padsAllowed(nav: Pick<Navigator, "getGamepads"> = navigator): boolean {
  try {
    if (typeof nav.getGamepads !== "function") return false;
    nav.getGamepads();
    return true;
  } catch {
    return false;
  }
}

export function watchPads(host: PadHost, opts: { read?: () => PadRead[]; frame?: (fn: (at: number) => void) => () => void } = {}): PadWatch {
  const read =
    opts.read ??
    ((): PadRead[] => {
      try {
        return [...(navigator.getGamepads?.() ?? [])].filter((g): g is Gamepad => !!g && g.connected).map(readPad);
      } catch {
        return [];
      }
    });
  let pads: PadRead[] = [];
  const held = new Map<number, { next: number; press: boolean; back: boolean; nextHand: boolean; prevHand: boolean }>();

  // a button already down when a window opens was pressed for the one before it: it has to come up first
  let first = true;
  const tick = (at: number): void => {
    const now = read();
    if (first) for (const p of now) held.set(p.index, { next: 0, press: p.press, back: p.back, nextHand: p.nextHand, prevHand: p.prevHand });
    first = false;
    if (now.length !== pads.length || now.some((p, i) => p.index !== pads[i]?.index)) {
      pads = now;
      for (const k of [...held.keys()]) if (!now.some((p) => p.index === k)) held.delete(k);
      host.changed?.(now);
    } else pads = now;
    for (const [seat, p] of now.entries()) {
      // with one controller a player works every hand; with two, each controller is a player of its own
      const player: Player = seat === 0 ? 0 : 1;
      const was = held.get(p.index) ?? { next: 0, press: false, back: false, nextHand: false, prevHand: false };
      if (Math.abs(p.y) > 0) {
        if (at >= was.next) {
          host.move(p.y > 0 ? 1 : -1, player);
          was.next = at + (was.next ? AGAIN : FIRST);
        }
      } else was.next = 0;
      if (p.press && !was.press) host.press(player);
      if (!p.press && was.press) host.release?.(player);
      if (p.back && !was.back) host.back(player);
      if (p.nextHand && !was.nextHand) host.hand(1, player);
      if (p.prevHand && !was.prevHand) host.hand(-1, player);
      held.set(p.index, { next: was.next, press: p.press, back: p.back, nextHand: p.nextHand, prevHand: p.prevHand });
    }
  };

  const stopFrame = opts.frame ? opts.frame(tick) : loop(tick);
  return { tick, pads: () => pads, stop: stopFrame };
}

function loop(tick: (at: number) => void): () => void {
  if (typeof requestAnimationFrame !== "function") return () => {};
  let on = true;
  const step = (at: number): void => {
    if (!on) return;
    tick(at);
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return () => {
    on = false;
  };
}

/**
 * A controller driving the controls already on screen: the ring moves through the buttons of one panel and presses
 * one, so every button is reachable without naming each. A button held to confirm is held for as long as the
 * controller's own button is. The pointer, a finger and the keyboard are untouched.
 */
export function padRing(host: { root: HTMLElement; back(): void; hand(by: number): void; changed?(pads: PadRead[]): void }, opts: Parameters<typeof watchPads>[1] = {}): PadWatch {
  const { root } = host;
  const spots = (): HTMLElement[] =>
    [...root.querySelectorAll<HTMLElement>("button:not([disabled]), input, select, a[href]")].filter((el) => el.offsetWidth > 0 || el.offsetHeight > 0);
  let at = -1;
  const here = (): HTMLElement | null => {
    const el = root.ownerDocument.activeElement as HTMLElement | null;
    return el && root.contains(el) ? el : null;
  };
  const move = (by: number): void => {
    const all = spots();
    if (!all.length) return;
    const now = all.indexOf(root.ownerDocument.activeElement as HTMLElement);
    at = ((now >= 0 ? now : at) + by + all.length) % all.length;
    const el = all[at]!;
    el.focus();
    el.scrollIntoView({ block: "nearest" });
  };
  return watchPads(
    {
      move,
      press: () => {
        const el = here();
        if (!el) return move(1);
        if (el.classList.contains("hold")) el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        else el.click();
      },
      release: () => {
        const el = here();
        if (el?.classList.contains("hold")) el.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
      },
      back: () => host.back(),
      hand: (by) => host.hand(by),
      changed: (pads) => host.changed?.(pads),
    },
    opts,
  );
}

/** What the controllers on now do, in one line, or what stops them. */
export function padLine(pads: PadRead[], text: { blocked: string; one: string; two: string; keys: string }): string | null {
  if (!padsAllowed()) return text.blocked;
  if (!pads.length) return null;
  return `${pads.length > 1 ? text.two : text.one} · ${text.keys}`;
}
