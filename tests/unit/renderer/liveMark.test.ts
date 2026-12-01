import { expect, test } from 'vitest';
import { liveMark } from '../../../src/renderer/hud/format';
import { LIVE_OFF, type LiveState } from '../../../src/shared/stream';
const live = (o: Partial<LiveState>): LiveState => ({ ...LIVE_OFF, ...o });
test('the LIVE mark for each live state', () => {
  expect([liveMark(undefined), liveMark(null), liveMark(LIVE_OFF)]).toEqual([null, null, null]);
  expect(liveMark(live({ status: 'starting' }))).toEqual({ light: 'amber', text: 'GOING LIVE', colour: 'var(--legend)' });
  expect(liveMark(live({ status: 'live', url: 'https://a.trycloudflare.com', listeners: 3 }))).toEqual({ light: 'hot', text: 'LIVE 3', colour: 'var(--hot)' });
  for (const problem of ['no-sound', 'link-changed', 'link-dropped', 'no-network', 'tunnel-failed'] as const) expect(liveMark(live({ status: 'live', listeners: 0, problem }))).toEqual({ light: 'amber', text: 'LIVE 0', colour: 'var(--amber)' });
  expect(liveMark(live({ status: 'failed', problem: 'tunnel-timeout' }))).toEqual({ light: 'red', text: 'NO LINK', colour: 'var(--red)' });
});
