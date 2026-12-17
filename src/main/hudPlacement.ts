// Where the HUD and the keybind guide go on the user's displays. Pure geometry, no Electron.
import { LOOK_AHEAD_GROWTH_PX } from '../shared/lookAhead';
import type { Settings } from '../shared/settings';

export const HUD_SIZES = { large: { width: 366, height: 306 }, compact: { width: 240, height: 154 } } as const;
export const HUD_MARGIN_X = 24, HUD_MARGIN_BOTTOM = 70;
/** A window must keep at least this much of itself, across and down, on some display. */
export const MIN_VISIBLE_PX = 40;
/** Space between the HUD and the guide. */
export const GUIDE_GAP_PX = 8;

export interface Rect { x: number; y: number; width: number; height: number }
type Corner = Settings['hud']['corner'];

/** The HUD's size: taller by LOOK_AHEAD_GROWTH_PX while look-ahead is on. */
export function hudSize(view: 'compact' | 'large', lookAhead = false): { width: number; height: number } {
  const { width, height } = HUD_SIZES[view];
  return { width, height: lookAhead ? height + LOOK_AHEAD_GROWTH_PX[view] : height };
}

/**
 * The position to save for a window at `bounds` while it is in `view`: the strip grows the window
 * upward, so with look-ahead on the saved y is the one the window would have with it off (same bottom edge).
 */
export function savedPosition(bounds: Rect, view: 'compact' | 'large', lookAhead: boolean): { x: number; y: number } {
  return { x: bounds.x, y: lookAhead ? bounds.y + LOOK_AHEAD_GROWTH_PX[view] : bounds.y };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Whether at least MIN_VISIBLE_PX of `r` lies on `d` in both directions. */
function showsOn(r: Rect, d: Rect): boolean {
  const across = Math.min(r.x + r.width, d.x + d.width) - Math.max(r.x, d.x);
  const down = Math.min(r.y + r.height, d.y + d.height) - Math.max(r.y, d.y);
  return across >= MIN_VISIBLE_PX && down >= MIN_VISIBLE_PX;
}

/** The anchor for a window of `size` in `corner` of display `d`. */
function anchor(size: { width: number; height: number }, corner: Corner, d: Rect): Rect {
  const x = corner === 'bottom-left' ? d.x + HUD_MARGIN_X : d.x + d.width - size.width - HUD_MARGIN_X;
  return { x, y: d.y + d.height - size.height - HUD_MARGIN_BOTTOM, ...size };
}

/**
 * The saved position if at least MIN_VISIBLE_PX of it shows on a display, moved wholly inside that display
 * (as far as the HUD fits), so that a HUD that has grown since it was saved shows whole; else the corner
 * anchor on displays[monitor] (or displays[0]).
 */
export function placeHud(s: Settings['hud'], displays: Rect[], lookAhead = false): Rect {
  const size = hudSize(s.view, lookAhead);
  if (s.x !== null && s.y !== null) {
    const saved = { x: s.x, y: lookAhead ? s.y - LOOK_AHEAD_GROWTH_PX[s.view] : s.y, ...size };
    const on = displays.find((d) => showsOn(saved, d));
    if (on) return inside(saved, on);
  }
  const d = displays[s.monitor] ?? displays[0];
  if (!d) return { x: 0, y: 0, ...size };
  return anchor(size, s.corner, d);
}

/** Moves `r` into `d` as far as it fits, keeping its size. */
function inside(r: Rect, d: Rect): Rect {
  return { ...r, x: clamp(r.x, d.x, Math.max(d.x, d.x + d.width - r.width)), y: clamp(r.y, d.y, Math.max(d.y, d.y + d.height - r.height)) };
}

/** The window resized to view `to` with its anchored bottom corner where it was, kept on `display`. */
export function resizeKeepingCorner(current: Rect, to: 'compact' | 'large', corner: Corner, display: Rect, lookAhead = false): Rect {
  const size = hudSize(to, lookAhead);
  const x = corner === 'bottom-left' ? current.x : current.x + current.width - size.width;
  const y = current.y + current.height - size.height;
  return inside({ x, y, ...size }, display);
}

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/**
 * The window's bounds when look-ahead goes on (grown upward from its anchored bottom corner, kept on
 * `display`) or off (shrunk back the same way). Growing near the top of the display moves the bottom edge
 * down; so, going off, a window still exactly where growing put it (`grown.after`) goes back to where it was
 * before (`grown.before`), if that has the size it now needs.
 */
export function followLookAheadBounds(current: Rect, view: 'compact' | 'large', corner: Corner, display: Rect, on: boolean, grown: { before: Rect; after: Rect } | null): Rect {
  if (!on && grown !== null && sameRect(current, grown.after)) {
    const size = hudSize(view, false);
    if (grown.before.width === size.width && grown.before.height === size.height) return { ...grown.before };
  }
  return resizeKeepingCorner(current, view, corner, display, on);
}

/** `r` unchanged if MIN_VISIBLE_PX of it shows on some display, else moved the shortest way until it does. */
export function keepOnScreen(r: Rect, displays: Rect[]): Rect {
  if (displays.length === 0 || displays.some((d) => showsOn(r, d))) return r;
  let best = r;
  let bestDistance = Infinity;
  for (const d of displays) {
    const x = clamp(r.x, d.x - r.width + MIN_VISIBLE_PX, d.x + d.width - MIN_VISIBLE_PX);
    const y = clamp(r.y, d.y - r.height + MIN_VISIBLE_PX, d.y + d.height - MIN_VISIBLE_PX);
    const distance = Math.hypot(x - r.x, y - r.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = { ...r, x, y };
    }
  }
  return best;
}

/**
 * The guide's place: above the HUD (below when there is no room above), lined up with the HUD's
 * anchored side, and on the display.
 */
export function placeGuide(hud: Rect, size: { width: number; height: number }, corner: Corner, display: Rect): Rect {
  const x = corner === 'bottom-left' ? hud.x : hud.x + hud.width - size.width;
  const above = hud.y - GUIDE_GAP_PX - size.height;
  const below = hud.y + hud.height + GUIDE_GAP_PX;
  const fitsAbove = above >= display.y;
  const fitsBelow = below + size.height <= display.y + display.height;
  const y = fitsAbove || !fitsBelow ? above : below;
  return inside({ x, y, ...size }, display);
}
