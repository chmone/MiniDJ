import type { EngineState } from '../shared/state';
import { lookAheadOn } from '../shared/lookAhead';
import type { Bus } from './bus';

export const LOOK_AHEAD_RESTART_LINE = 'Look-ahead went off: the audio engine started again, and its tape is empty';

/**
 * Carries the look-ahead switch to the engine, and writes one log line when a new engine starts after one
 * that went while look-ahead was on (the new engine starts with look-ahead off and an empty tape). The line
 * waits for the new engine's first state, so a quit, or a keeper that gives up, writes nothing.
 */
export function attachLookAhead(bus: Pick<Bus, 'on' | 'engineCommand'>, log: (line: string) => void): void {
  let wasOn = false;
  /** The engine went while look-ahead was on; the line is written when the next one reports. */
  let lostWhileOn = false;
  bus.on('command', (c: { cmd: string; on?: unknown }) => {
    if (c.cmd === 'setLookAhead') bus.engineCommand({ cmd: 'lookAhead', on: c.on === true });
  });
  bus.on('engine', (s: EngineState | null) => {
    if (s === null) {
      if (wasOn) { lostWhileOn = true; wasOn = false; }
      return;
    }
    if (lostWhileOn) { log(LOOK_AHEAD_RESTART_LINE); lostWhileOn = false; }
    wasOn = lookAheadOn(s);
  });
}
