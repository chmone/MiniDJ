import { expect, test } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveHelper } from '../../../src/main/helper/helperPath';
import { endRunsForExit, makeSpawner } from '../../../src/main/helper/jsonProcess';

// Beyond the brief: the spawner the keyboard source will use, against small stand-in helpers.

function script(body: string) {
  const file = join(mkdtempSync(join(tmpdir(), 'minidj-spawn-')), 'child.mjs');
  writeFileSync(file, body);
  return makeSpawner(resolveHelper({ MINIDJ_HELPER: file }, '/res', '/app', process.platform)!);
}

const ended = (c: { onExit(cb: (code: number | null) => void): void }) => new Promise<number | null>((r) => c.onExit(r));

test('a long-running helper takes lines in and gives lines out, and its end comes after its last line', async () => {
  const spawn = script("import { createInterface } from 'node:readline';\nconsole.log(JSON.stringify({ args: process.argv.slice(2) }));\ncreateInterface({ input: process.stdin }).on('line', (l) => console.log(l.toUpperCase())).on('close', () => console.log('bye'));\n");
  const c = spawn(['keys']); const lines: string[] = []; c.onLine((l) => lines.push(l));
  c.stdin.write('hello\n'); c.stdin.end();
  expect(await ended(c)).toBe(0);
  expect(lines).toEqual(['{"args":["keys"]}', 'HELLO', 'bye']);
  expect(c.stdin.write('late\n')).toBe(false);
  // A listener added after the end hears of it at once.
  expect(await ended(c)).toBe(0);
});

test('a long-running helper ends with the app', async () => {
  const c = script('setInterval(() => {}, 1000);\n')(['keys']);
  const end = ended(c);
  await new Promise((r) => setTimeout(r, 300));
  endRunsForExit();
  expect(await end).toBeNull();
});

test('a helper that cannot be started ends at once without throwing', async () => {
  const c = makeSpawner({ command: '/nonexistent/minidj-helper.exe', prefix: [], env: {} })(['keys']);
  expect(() => c.stdin.write('x\n')).not.toThrow();
  await ended(c);
  expect(c.stdin.write('x\n')).toBe(false);
});
