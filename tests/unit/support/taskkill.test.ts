import { expect, test } from 'vitest';
import { killedMiniDJ } from '../../support/taskkill';
const ok = (pid: number, parent: number) => `SUCCESS: The process with PID ${pid} (child process of PID ${parent}) has been terminated.`;
const failing = [...[1360, 6420, 5800, 1996, 8688, 4924, 6060, 1200].map((p) => ok(p, 9516)), ok(9516, 7648),
  'ERROR: The process with PID 3648 (child process of PID 9516) could not be terminated.', 'Reason: The operation attempted is not supported.'].join('\r\n');
test('exit 128 with MiniDJ itself among the ended processes is accepted', () => {
  expect(killedMiniDJ({ status: 128, stdout: failing, stderr: '' })).toBe(true);
});
test('exit 128 with MiniDJ itself among the processes that could not be ended is not', () => {
  const survived = [ok(1360, 9516), ok(6420, 9516), 'ERROR: The process with PID 9516 (child process of PID 7648) could not be terminated.', 'Reason: Access is denied.'].join('\r\n');
  expect(killedMiniDJ({ status: 128, stdout: survived, stderr: '' })).toBe(false);
  expect(killedMiniDJ({ status: 128, stdout: survived.replace(' (child process of PID 7648)', ''), stderr: '' })).toBe(false);
});
test('exit 128 with only errors is not', () => {
  expect(killedMiniDJ({ status: 128, stdout: 'ERROR: The process with PID 9516 could not be terminated.\r\nReason: Access is denied.', stderr: '' })).toBe(false);
});
test('exit 0 is accepted, and a taskkill that did not run is not', () => {
  expect(killedMiniDJ({ status: 0, stdout: '' })).toBe(true);
  expect(killedMiniDJ({ status: null, error: new Error('x') })).toBe(false);
});
