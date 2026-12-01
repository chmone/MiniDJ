// What the listener page says, in plain words, and when it tries again.

export const LISTEN_WORDS = {
  press: 'Press play',
  connecting: 'Connecting…',
  playing: 'Playing',
  reconnecting: 'Reconnecting…',
  ended: 'The stream has ended',
  full: 'The room is full',
  unsupported: "This browser can't play the stream",
} as const;

/** On iPhone browsers other than Safari. */
export const SAFARI_HINT = 'To keep listening with the screen locked, open this link in Safari.';

/** The wait before try `attempt` (from 0) to play again: 1, 2, 4 and 8 s, then every 8 s. */
export function retryDelayMs(attempt: number): number {
  return Math.min(8000, 1000 * 2 ** Math.max(0, Math.min(3, attempt)));
}

/**
 * How long a new player on try `attempt` (from 0, the first since it last played) may take to start playing before
 * it is made again: 10 s, then 5 s more on each try, at most 30 s. A start is given far longer than the 3 s a stall
 * gets once the player has played, so a reconnect whose first sound comes a few seconds late still plays.
 */
export function startAllowanceMs(attempt: number): number {
  return Math.min(30000, 10000 + 5000 * Math.max(0, attempt));
}
