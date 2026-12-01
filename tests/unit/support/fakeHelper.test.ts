import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';

const run = (state: object, ...args: string[]) => {
  const file = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json'); writeFileSync(file, JSON.stringify(state));
  const r = spawnSync(process.execPath, [resolve('tests/support/fake-helper.mjs'), ...args], { env: { ...process.env, MINIDJ_FAKE_HELPER_STATE: file }, encoding: 'utf8' });
  return { code: r.status, json: JSON.parse(r.stdout.trim()), calls: JSON.parse(readFileSync(file, 'utf8')).calls };
};

test("the fake helper's corner-hud says what its state says, and records the call", () => {
  expect(run({ cornerHud: true }, 'corner-hud')).toEqual({ code: 0, json: { running: true }, calls: [['corner-hud']] });
  expect(run({}, 'corner-hud')).toMatchObject({ code: 0, json: { running: false } });
});
