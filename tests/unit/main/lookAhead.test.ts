import { EventEmitter } from 'node:events';
import { expect, test } from 'vitest';
import { attachLookAhead, LOOK_AHEAD_RESTART_LINE } from '../../../src/main/lookAhead';
import type { EngineCommand } from '../../../src/preload/engine';
import type { EngineState } from '../../../src/shared/state';

function fakeBus() { const e = new EventEmitter(); const sent: EngineCommand[] = []; return Object.assign(e, { sent, engineCommand: (c: EngineCommand) => void sent.push(c) }); }
const engine = (bars: number) => ({ lookAhead: { bars } }) as unknown as EngineState;
test('the switch command reaches the engine', () => {
  const bus = fakeBus(); attachLookAhead(bus as never, () => {});
  bus.emit('command', { cmd: 'setLookAhead', on: true }); bus.emit('command', { cmd: 'setLookAhead', on: false }); bus.emit('command', { cmd: 'toggleHud' });
  expect(bus.sent).toEqual([{ cmd: 'lookAhead', on: true }, { cmd: 'lookAhead', on: false }]);
});
test('an engine that goes while look-ahead is on gives one log line; one switched off first gives none', () => {
  const bus = fakeBus(), lines: string[] = []; attachLookAhead(bus as never, (l) => lines.push(l));
  bus.emit('engine', engine(2), false); bus.emit('engine', null, false); bus.emit('engine', null, false); expect(lines).toEqual([LOOK_AHEAD_RESTART_LINE]);
  bus.emit('engine', engine(2), false); bus.emit('engine', engine(0), false); bus.emit('engine', null, false); expect(lines).toHaveLength(1);
  expect(LOOK_AHEAD_RESTART_LINE).toBe('Look-ahead went off: the audio engine started again, and its tape is empty');
});
