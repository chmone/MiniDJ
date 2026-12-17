import type { EngineState } from '../shared/state';
import { lookAheadOn } from '../shared/lookAhead';
import type { Bus } from './bus';

export const LOOK_AHEAD_RESTART_LINE = 'Look-ahead went off: the audio engine started again, and its tape is empty';

/**
 * Carries the look-ahead switch to the engine, and writes one log line when the engine goes while
 * look-ahead is on (the engine starts with look-ahead off and an empty tape).
 */
export function attachLookAhead(bus: Pick<Bus, 'on' | 'engineCommand'>, log: (line: string) => void): void {
  let wasOn = false;
  bus.on('command', (c: { cmd: string; on?: unknown }) => {
    if (c.cmd === 'setLookAhead') bus.engineCommand({ cmd: 'lookAhead', on: c.on === true });
  });
  bus.on('engine', (s: EngineState | null) => {
    if (s === null) {
      if (wasOn) { log(LOOK_AHEAD_RESTART_LINE); wasOn = false; }
    } else wasOn = lookAheadOn(s);
  });
}
