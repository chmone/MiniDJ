import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { fetchPinned } from '../../../scripts/pinned-file.mjs';

const body = Buffer.from('cloudflared stand-in');
const sha = createHash('sha256').update(body).digest('hex');
const ok = async () => new Response(body, { status: 200 });
const dir = () => mkdtempSync(join(tmpdir(), 'minidj-pinned-'));

test('a file whose SHA-256 is the pinned one is written in place', async () => {
  const d = dir(); const r = await fetchPinned({ name: 'x', url: 'https://example.invalid/x', sha256: sha, to: 'bin/x.exe' }, d, ok);
  expect(r).toEqual({ name: 'x', url: 'https://example.invalid/x', sha256: sha, path: join(d, 'bin', 'x.exe') });
  expect(readFileSync(join(d, 'bin', 'x.exe'))).toEqual(body);
});
test('a wrong pin, no pin, an HTTP error or a place outside the folder is refused, and nothing is written', async () => {
  const d = dir();
  await expect(fetchPinned({ name: 'x', url: 'u', sha256: '0'.repeat(64), to: 'bin/x.exe' }, d, ok)).rejects.toThrow(/does not match/);
  await expect(fetchPinned({ name: 'x', url: 'u', to: 'bin/x.exe' }, d, ok)).rejects.toThrow(/not pinned/);
  await expect(fetchPinned({ name: 'x', url: 'u', sha256: 'ABC', to: 'bin/x.exe' }, d, ok)).rejects.toThrow(/not pinned/);
  await expect(fetchPinned({ name: 'x', url: 'u', sha256: sha, to: 'bin/x.exe' }, d, async () => new Response('', { status: 404 }))).rejects.toThrow(/HTTP 404/);
  await expect(fetchPinned({ name: 'x', url: 'u', sha256: sha, to: '../x.exe' }, d, ok)).rejects.toThrow(/outside/);
  expect(existsSync(join(d, 'bin')) ? readdirSync(join(d, 'bin')) : []).toEqual([]);
});
test('cloudflared 2026.11.2 and its licence are pinned to Cloudflare’s published checksums', () => {
  const lock = JSON.parse(readFileSync(new URL('../../../vendor/vendor.lock.json', import.meta.url), 'utf8')) as { files: { name: string; url: string; sha256: string; to: string }[] };
  expect(lock.files).toEqual([
    { name: 'cloudflared', url: 'https://github.com/cloudflare/cloudflared/releases/download/2026.11.2/cloudflared-windows-amd64.exe', sha256: '555b46c85582461d189cac30d14ad05480d612613801be9f110b8ce08c5b2113', to: 'bin/cloudflared.exe' },
    { name: 'cloudflared-licence', url: 'https://raw.githubusercontent.com/cloudflare/cloudflared/2026.11.2/LICENSE', sha256: '58d1e17ffe5109a7ae296caafcadfdbe6a7d176f0bc4ab01e12a689b0499d8bd', to: 'bin/cloudflared-LICENSE.txt' },
  ]);
});
