import { expect, test } from 'vitest';
import { keepOnScreen, placeGuide, placeHud, resizeKeepingCorner } from '../../../src/main/hudPlacement'; import { DEFAULT_SETTINGS } from '../../../src/shared/settings';
const one = [{ x: 0, y: 0, width: 1920, height: 1080 }]; const two = [...one, { x: 1920, y: 0, width: 2560, height: 1440 }];
test('default is bottom right of the first display', () => { expect(placeHud(DEFAULT_SETTINGS.hud, one)).toEqual({ x: 1920 - 366 - 24, y: 1080 - 306 - 70, width: 366, height: 306 }); });
test('bottom left and the second monitor are honoured', () => { expect(placeHud({ ...DEFAULT_SETTINGS.hud, corner: 'bottom-left', monitor: 1, view: 'compact' }, two)).toEqual({ x: 1920 + 24, y: 1440 - 132 - 70, width: 240, height: 132 }); });
test('a saved position on an attached display is kept', () => { expect(placeHud({ ...DEFAULT_SETTINGS.hud, x: 2000, y: 300 }, two)).toMatchObject({ x: 2000, y: 300 }); });
test('a saved position on a missing display falls back to the anchor', () => { expect(placeHud({ ...DEFAULT_SETTINGS.hud, x: 2000, y: 300, monitor: 1 }, one)).toEqual({ x: 1530, y: 704, width: 366, height: 306 }); });
test('changing view keeps the anchored corner still', () => { expect(resizeKeepingCorner({ x: 1530, y: 704, width: 366, height: 306 }, 'compact', 'bottom-right', one[0]!)).toEqual({ x: 1656, y: 878, width: 240, height: 132 }); expect(resizeKeepingCorner({ x: 24, y: 878, width: 240, height: 132 }, 'large', 'bottom-left', one[0]!)).toEqual({ x: 24, y: 704, width: 366, height: 306 }); });

test('a saved position that barely touches a display is not kept', () => {
  // Only 30 pixels of the window would be on the display.
  expect(placeHud({ ...DEFAULT_SETTINGS.hud, x: 1920 - 30, y: 300 }, one)).toEqual({ x: 1530, y: 704, width: 366, height: 306 });
  expect(placeHud({ ...DEFAULT_SETTINGS.hud, x: 1920 - 40, y: 300 }, one)).toMatchObject({ x: 1880, y: 300 });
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
