import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { captureConsole, LOG_NAME, LogFile, scrub } from '../../../src/main/logFile';

// The final review, I6: a log file testers can send. Timestamped lines, kept to a bounded size, never
// throwing and never making its caller wait, with nothing in it that identifies the person.

const dir = () => mkdtempSync(join(tmpdir(), 'minidj-log-'));
const lines = (d: string, name = LOG_NAME) => readFileSync(join(d, name), 'utf8').split('\n').filter((l) => l !== '');
const STAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z (INFO|WARN|ERROR) /;

test('lines go to minidj.log with a time and a level, in order, written after the caller has moved on', async () => {
  const d = dir(); const log = new LogFile({ dir: d });
  log.write('info', 'one'); log.write('warn', 'two'); log.write('error', 'three\nwith a second line');
  expect(readdirSync(d)).toEqual([]);
  await log.flush();
  const got = lines(d);
  expect(got).toHaveLength(4);
  expect(got.slice(0, 3).every((l) => STAMP.test(l))).toBe(true);
  expect(got.map((l) => l.replace(STAMP, '$1 '))).toEqual(['INFO one', 'WARN two', 'ERROR three', '  with a second line']);
});

test('at the size limit the file becomes minidj.log.old, replacing the one before, and a new one starts', async () => {
  const d = dir(); const log = new LogFile({ dir: d, maxBytes: 1000 });
  const line = (i: number) => `line ${String(i).padStart(4, '0')} ${'x'.repeat(60)}`;
  for (let i = 0; i < 60; i++) { log.write('info', line(i)); if (i % 5 === 4) await log.flush(); }
  await log.flush();
  expect(readdirSync(d).sort()).toEqual([LOG_NAME, `${LOG_NAME}.old`]);
  for (const name of [LOG_NAME, `${LOG_NAME}.old`]) expect(readFileSync(join(d, name)).length).toBeLessThanOrEqual(1000);
  // The newest lines, without a gap, across the two files.
  const kept = [...lines(d, `${LOG_NAME}.old`), ...lines(d)].map((l) => Number(/line (\d+)/.exec(l)![1]));
  expect(kept.at(-1)).toBe(59);
  expect(kept).toEqual(kept.map((_, i) => kept[0]! + i));
});

test('a folder that cannot be written to never throws, and flushing it ends', async () => {
  const d = dir(); const notADir = join(d, 'file'); writeFileSync(notADir, 'x');
  const log = new LogFile({ dir: join(notADir, 'MiniDJ') });
  expect(() => { for (let i = 0; i < 10; i++) log.write('warn', `w ${i}`); }).not.toThrow();
  await expect(log.flush()).resolves.toBeUndefined();
  expect(() => log.flushSync()).not.toThrow();
});

test('the lines still waiting are written at once by flushSync, for the last moment of the process', () => {
  const d = dir(); const log = new LogFile({ dir: d });
  log.write('info', 'before exit'); log.flushSync();
  expect(lines(d).map((l) => l.replace(STAMP, '$1 '))).toEqual(['INFO before exit']);
});

test('too many lines waiting at once: the oldest are dropped, and the log says how many', async () => {
  const d = dir(); const log = new LogFile({ dir: d });
  for (let i = 0; i < 2500; i++) log.write('info', `n ${i}`);
  await log.flush();
  const got = lines(d).map((l) => l.replace(STAMP, ''));
  expect(got[0]).toBe('(500 earlier lines were dropped: too many at once)');
  expect(got.slice(1)).toEqual(Array.from({ length: 2000 }, (_, i) => `n ${i + 500}`));
});

test('nothing that identifies the person: home folders and user folder names are taken out', () => {
  expect(scrub('could not remove C:\\Users\\Alice Smith\\AppData\\Roaming\\MiniDJ\\x', 'C:\\Users\\Carol')).toBe('could not remove C:\\Users\\<user>\\AppData\\Roaming\\MiniDJ\\x');
  expect(scrub('spawn C:\\Users\\ALICES~1\\AppData\\Local\\Programs\\MiniDJ\\resources\\bin\\minidj-helper.exe EACCES', 'C:\\Users\\Carol')).toBe('spawn C:\\Users\\<user>\\AppData\\Local\\Programs\\MiniDJ\\resources\\bin\\minidj-helper.exe EACCES');
  expect(scrub('c:/users/alice/x and C:\\Users\\Bob\\y', 'C:\\Users\\Carol')).toBe('c:/users/<user>/x and C:\\Users\\<user>\\y');
  expect(scrub('/home/bob/.config/MiniDJ and /root/x', '/home/carol')).toBe('/home/<user>/.config/MiniDJ and /root/x');
  // The user's own home becomes ~ first, under /home and under C:\Users (both slash forms, any case); others stay <user>.
  expect(scrub('could not open /home/bob/MiniDJ/x and /home/eve/y', '/home/bob')).toBe('could not open ~/MiniDJ/x and /home/<user>/y');
  expect(scrub('C:\\Users\\Alice Smith\\MiniDJ\\x and C:\\Users\\Bob\\y', 'C:\\Users\\Alice Smith')).toBe('~\\MiniDJ\\x and C:\\Users\\<user>\\y');
  expect(scrub('c:/users/alice smith/MiniDJ/x and C:/Users/Bob/y', 'C:\\Users\\Alice Smith')).toBe('~/MiniDJ/x and C:/Users/<user>/y');
  expect(scrub('C:\\USERS\\ALICE\\x', 'C:/Users/Alice')).toBe('~\\x');
  // A home that is only the start of a longer folder name is not cut.
  expect(scrub('/home/anna/x and /home/ann/y', '/home/ann')).toBe('/home/<user>/x and ~/y');
  expect(scrub('C:\\Users\\Alice Smith\\x', 'C:\\Users\\Alice')).toBe('C:\\Users\\<user>\\x');
  expect(scrub('in /home/ann', '/home/ann')).toBe('in ~');
  expect(scrub('opened "/home/ann" shown', '/home/ann')).toBe('opened "~" shown');
  expect(scrub('at C:\\Users\\Alice"', 'C:\\Users\\Alice')).toBe('at ~"');
  expect(scrub('D:\\Profiles\\carol\\MiniDJ\\minidj.log', 'D:\\Profiles\\carol')).toBe('~\\MiniDJ\\minidj.log');
  expect(scrub('Routing: took hold of the cable', 'C:\\Users\\Alice')).toBe('Routing: took hold of the cable');
});

test('the console\'s warnings and errors go to the log too, and still to the console', async () => {
  const d = dir(); const log = new LogFile({ dir: d, home: 'C:\\Users\\Alice' });
  const warn = vi.fn(); const error = vi.fn(); const fake = { warn, error };
  captureConsole(log, fake);
  fake.warn('Guard: %s', 'the guard has gone'); fake.error('[engine] broke', new Error('boom'));
  expect(warn).toHaveBeenCalledWith('Guard: %s', 'the guard has gone'); expect(error).toHaveBeenCalledTimes(1);
  await log.flush();
  const got = lines(d).map((l) => l.replace(STAMP, '$1 '));
  expect(got[0]).toBe('WARN Guard: the guard has gone');
  expect(got[1]).toMatch(/^ERROR \[engine\] broke Error: boom/);
});
