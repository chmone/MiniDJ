import { expect, test } from 'vitest';
import { followLookAheadBounds, hudSize, keepOnScreen, placeGuide, placeHud, resizeKeepingCorner, savedPosition } from '../../../src/main/hudPlacement'; import { DEFAULT_SETTINGS } from '../../../src/shared/settings';
const one = [{ x: 0, y: 0, width: 1920, height: 1080 }]; const two = [...one, { x: 1920, y: 0, width: 2560, height: 1440 }];
test('default is bottom right of the first display', () => { expect(placeHud(DEFAULT_SETTINGS.hud, one)).toEqual({ x: 1920 - 366 - 24, y: 1080 - 306 - 70, width: 366, height: 306 }); });
test('bottom left and the second monitor are honoured', () => { expect(placeHud({ ...DEFAULT_SETTINGS.hud, corner: 'bottom-left', monitor: 1, view: 'compact' }, two)).toEqual({ x: 1920 + 24, y: 1440 - 154 - 70, width: 240, height: 154 }); });
test('a saved position on an attached display is kept', () => { expect(placeHud({ ...DEFAULT_SETTINGS.hud, x: 2000, y: 300 }, two)).toMatchObject({ x: 2000, y: 300 }); });
// The compact view grew from 132 to 154 px tall for its status line: one saved flush with the bottom edge must still show whole.
test('a saved position is moved wholly inside its display as far as the HUD fits', () => {
  expect(placeHud({ ...DEFAULT_SETTINGS.hud, view: 'compact', x: 1600, y: 1080 - 132 }, one)).toEqual({ x: 1600, y: 1080 - 154, width: 240, height: 154 });
  expect(placeHud({ ...DEFAULT_SETTINGS.hud, x: 100, y: 100 }, one)).toEqual({ x: 100, y: 100, width: 366, height: 306 });
});
test('a saved position on a missing display falls back to the anchor', () => { expect(placeHud({ ...DEFAULT_SETTINGS.hud, x: 2000, y: 300, monitor: 1 }, one)).toEqual({ x: 1530, y: 704, width: 366, height: 306 }); });
test('changing view keeps the anchored corner still', () => { expect(resizeKeepingCorner({ x: 1530, y: 704, width: 366, height: 306 }, 'compact', 'bottom-right', one[0]!)).toEqual({ x: 1656, y: 856, width: 240, height: 154 }); expect(resizeKeepingCorner({ x: 24, y: 856, width: 240, height: 154 }, 'large', 'bottom-left', one[0]!)).toEqual({ x: 24, y: 704, width: 366, height: 306 }); });

test('a saved position with only 40 px on a display is kept on that display, moved wholly onto it; one with less falls back to the corner', () => {
  // Only 30 pixels of the window would be on the display.
  expect(placeHud({ ...DEFAULT_SETTINGS.hud, x: 1920 - 30, y: 300 }, one)).toEqual({ x: 1530, y: 704, width: 366, height: 306 });
  // 40 pixels: kept on that display, moved wholly onto it (1920 - 366).
  expect(placeHud({ ...DEFAULT_SETTINGS.hud, x: 1920 - 40, y: 300 }, one)).toMatchObject({ x: 1554, y: 300 });
});

test('a monitor index past the attached displays uses the first display', () => {
  expect(placeHud({ ...DEFAULT_SETTINGS.hud, monitor: 5 }, one)).toEqual({ x: 1530, y: 704, width: 366, height: 306 });
});

test('growing near the top of a display stays on it', () => {
  expect(resizeKeepingCorner({ x: 100, y: 10, width: 240, height: 132 }, 'large', 'bottom-right', one[0]!)).toEqual({ x: 0, y: 0, width: 366, height: 306 });
});

test('keepOnScreen leaves a window that shows 40 pixels alone and pulls a lost one back', () => {
  const r = { x: 1920 - 40, y: 1080 - 40, width: 366, height: 306 };
  expect(keepOnScreen(r, one)).toEqual(r);
  expect(keepOnScreen({ ...r, x: 5000, y: -900 }, one)).toEqual({ x: 1880, y: -266, width: 366, height: 306 });
  expect(keepOnScreen({ x: -1000, y: 200, width: 366, height: 306 }, one)).toEqual({ x: -326, y: 200, width: 366, height: 306 });
  // On the second display it is the nearer one that takes it.
  expect(keepOnScreen({ x: 5000, y: 200, width: 366, height: 306 }, two)).toEqual({ x: 4440, y: 200, width: 366, height: 306 });
});

test('the guide goes above the HUD, aligned to its corner side, or below when there is no room', () => {
  const size = { width: 300, height: 200 };
  expect(placeGuide({ x: 1530, y: 704, width: 366, height: 306 }, size, 'bottom-right', one[0]!)).toEqual({ x: 1596, y: 496, width: 300, height: 200 });
  expect(placeGuide({ x: 24, y: 704, width: 366, height: 306 }, size, 'bottom-left', one[0]!)).toEqual({ x: 24, y: 496, width: 300, height: 200 });
  expect(placeGuide({ x: 24, y: 50, width: 366, height: 306 }, size, 'bottom-left', one[0]!)).toEqual({ x: 24, y: 364, width: 300, height: 200 });
  // No room either way: it stays on the display, above.
  expect(placeGuide({ x: 24, y: 100, width: 366, height: 306 }, { width: 300, height: 700 }, 'bottom-left', one[0]!)).toEqual({ x: 24, y: 0, width: 300, height: 700 });
});

test('with look-ahead the HUD is 72 px taller in the large view and 30 px in the compact view', () => {
  expect([hudSize('large'), hudSize('large', true), hudSize('compact', true)]).toEqual([{ width: 366, height: 306 }, { width: 366, height: 378 }, { width: 240, height: 184 }]);
  expect(placeHud(DEFAULT_SETTINGS.hud, one, true)).toEqual({ x: 1530, y: 632, width: 366, height: 378 });
});
test('switching look-ahead grows and shrinks the window upward from its anchored corner, in either view', () => {
  expect(resizeKeepingCorner({ x: 1530, y: 704, width: 366, height: 306 }, 'large', 'bottom-right', one[0]!, true)).toEqual({ x: 1530, y: 632, width: 366, height: 378 });
  expect(resizeKeepingCorner({ x: 1530, y: 632, width: 366, height: 378 }, 'large', 'bottom-right', one[0]!, false)).toEqual({ x: 1530, y: 704, width: 366, height: 306 });
  expect(resizeKeepingCorner({ x: 1530, y: 632, width: 366, height: 378 }, 'compact', 'bottom-right', one[0]!, true)).toEqual({ x: 1656, y: 826, width: 240, height: 184 });
});
test('a position saved while look-ahead is on brings the window back with the same bottom edge', () => { // Review Focus 4
  const dropped = { x: 100, y: 228, width: 366, height: 378 }; const saved = savedPosition(dropped, 'large', true); expect(saved).toEqual({ x: 100, y: 300 });
  const back = placeHud({ ...DEFAULT_SETTINGS.hud, ...saved }, one); expect(back.y + back.height).toBe(dropped.y + dropped.height);
  expect(placeHud({ ...DEFAULT_SETTINGS.hud, ...saved }, one, true)).toEqual(dropped);
  expect(savedPosition({ x: 24, y: 856, width: 240, height: 154 }, 'compact', false)).toEqual({ x: 24, y: 856 });
});
test('look-ahead on then off near the top of the screen puts the HUD back where it was', () => { // whole-step review, finding 7
  const at = { x: 1530, y: 10, width: 366, height: 306 };
  const grown = followLookAheadBounds(at, 'large', 'bottom-right', one[0]!, true, null);
  expect(grown).toEqual({ x: 1530, y: 0, width: 366, height: 378 }); // clamped to the top: the bottom edge moved down
  expect(followLookAheadBounds(grown, 'large', 'bottom-right', one[0]!, false, { before: at, after: grown })).toEqual(at);
  // Moved since it grew (or no record): the bottom edge stays where it is.
  const moved = { ...grown, y: 100 };
  expect(followLookAheadBounds(moved, 'large', 'bottom-right', one[0]!, false, { before: at, after: grown })).toEqual({ x: 1530, y: 172, width: 366, height: 306 });
  expect(followLookAheadBounds(grown, 'large', 'bottom-right', one[0]!, false, null)).toEqual({ x: 1530, y: 72, width: 366, height: 306 });
  // A record from another view (switched while on) is not used.
  const compactAt = { x: 1656, y: 10, width: 240, height: 154 };
  expect(followLookAheadBounds(grown, 'large', 'bottom-right', one[0]!, false, { before: compactAt, after: grown })).toEqual({ x: 1530, y: 72, width: 366, height: 306 });
});
