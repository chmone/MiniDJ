// How far behind the live edge a listener may be when they press play again after a pause (design 6.8, R-s4). Pure,
// shared by the page and the tests.

/** At most this many seconds behind the live edge, play leaves the listener where they are. */
export const BEHIND_S = 5;
/** Further behind, play moves them to about this many seconds behind it: where a player starts (R-s4). */
export const CATCH_UP_S = 3;

/**
 * Where play after a pause moves a player that has fallen more than BEHIND_S behind the live edge (the end of what it
 * may seek to): to the player's own live position where it has one (hls.js's, about CATCH_UP_S behind the edge),
 * else CATCH_UP_S behind the edge, never outside what it may seek to and never backwards. Null leaves it where it is.
 */
export function catchUpTo(o: { currentTime: number; start: number; edge: number; syncPosition: number | null }): number | null {
  if (!Number.isFinite(o.edge) || !(o.edge - o.currentTime > BEHIND_S)) return null;
  const wanted = o.syncPosition !== null && Number.isFinite(o.syncPosition) ? o.syncPosition : o.edge - CATCH_UP_S;
  const to = Math.min(o.edge, Math.max(o.start, wanted));
  return to > o.currentTime ? to : null;
}
