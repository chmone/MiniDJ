import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');

test('the installer carries cloudflared, the licences and the notices, and keeps the LAME .wasm outside the archive', () => {
  const yml = read('electron-builder.yml').replace(/\r\n/g, '\n');
  for (const [from, to] of [['vendor/bin/cloudflared.exe', 'bin/cloudflared.exe'], ['vendor/bin/cloudflared-LICENSE.txt', 'bin/cloudflared-LICENSE.txt'], ['resources/licenses', 'licenses'],
    ['node_modules/hls.js/LICENSE', 'licenses/hls.js-LICENSE.txt'], ['node_modules/wasm-media-encoders/LICENSE', 'licenses/wasm-media-encoders-LICENSE.txt']]) {
    expect(yml).toMatch(new RegExp(`- from: ${from!.replace(/[.]/g, '\\.')}\\n\\s+to: ${to!.replace(/[.]/g, '\\.')}\\n`));
  }
  expect(yml).toMatch(/asarUnpack:\n\s+- out\/renderer\/assets\/\*\.wasm\n/);
});
test('the notices name each piece with its version, licence and source', () => {
  const n = read('resources/licenses/THIRD-PARTY-NOTICES.txt');
  for (const s of ['cloudflared 2026.11.2', 'Apache-2.0', 'LAME 3.100', 'LGPL', 'https://lame.sourceforge.io/', 'wasm-media-encoders 0.7.0', 'https://github.com/arseneyr/wasm-media-encoders', 'hls.js 1.7.4', 'https://github.com/video-dev/hls.js', 'https://github.com/cloudflare/cloudflared']) expect(n).toContain(s);
  expect(read('resources/licenses/LAME-COPYING.txt').startsWith('GNU LIBRARY GENERAL PUBLIC LICENSE\n\nVersion 2, June 1991')).toBe(true);
});
test('both new packages are pinned exactly', () => {
  const p = JSON.parse(read('package.json')) as { devDependencies: Record<string, string> };
  expect([p.devDependencies['hls.js'], p.devDependencies['wasm-media-encoders']]).toEqual(['1.7.4', '0.7.0']);
});
