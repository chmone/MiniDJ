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
