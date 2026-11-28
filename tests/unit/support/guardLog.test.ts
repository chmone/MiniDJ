import { expect, test } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readGuardLog } from '../../support/guardLog';

// The installed-app tests read what the real guard wrote beside its beat file. A folder that is not the
// app's must not pass for "the guard never acted".

const folder = () => mkdtempSync(join(tmpdir(), 'minidj-gl-'));

test('the log beside the beat file is read', () => {
  const dir = folder(); writeFileSync(join(dir, 'guard.beat'), 'ok 12'); writeFileSync(join(dir, 'guard.beat.log'), '{"event":"cable-off","reason":"parent"}\n');
  expect(readGuardLog(dir)).toBe('{"event":"cable-off","reason":"parent"}\n');
});

test('a beat file without a log means the guard never acted', () => {
  const dir = folder(); writeFileSync(join(dir, 'guard.beat'), 'stop');
  expect(readGuardLog(dir)).toBe('');
});

test('a folder without a beat file is refused, whether or not a log is there', () => {
  const dir = folder();
  expect(() => readGuardLog(dir)).toThrow(/no guard\.beat in/);
  writeFileSync(join(dir, 'guard.beat.log'), '{"event":"cable-off","reason":"parent"}\n');
  expect(() => readGuardLog(dir)).toThrow(/no guard\.beat in/);
});

test('a folder that is not there is refused', () => {
  expect(() => readGuardLog(join(folder(), 'gone'))).toThrow(/no guard\.beat in/);
});

test('a log that is there but cannot be read is an error, not an empty log', () => {
  const dir = folder(); writeFileSync(join(dir, 'guard.beat'), 'ok 1'); mkdirSync(join(dir, 'guard.beat.log'));
  expect(() => readGuardLog(dir)).toThrow();
});
