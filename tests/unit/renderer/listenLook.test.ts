import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');
const tokens = (css: string) => Object.fromEntries([...css.matchAll(/(--[a-z-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]!.trim()]));
test('the listener page has the HUD’s colours, and no colour of its own', () => {
  const hud = tokens(read('src/renderer/hud/hud.css')); const listen = tokens(read('src/renderer/listen/listen.css'));
  for (const name of ['--body', '--panel', '--edge', '--rule', '--ivory', '--legend', '--dim', '--led-off', '--hot', '--amber', '--red']) expect(listen[name], name).toBe(hud[name]);
  const outside = read('src/renderer/listen/listen.css').split('\n').filter((l) => /#[0-9a-f]{3,8}\b|rgb\(/i.test(l) && !/^\s*--[a-z-]+:/.test(l));
  expect(outside).toEqual([]);
  expect(listen['--font']).toMatch(/^Bahnschrift, /);
});
test('the listener page loads nothing from anywhere else and is not an installable web app', () => {
  const html = read('src/renderer/listen/index.html');
  expect(html).not.toMatch(/https?:\/\//); expect(html).not.toMatch(/manifest/i); expect(html).toContain('<meta name="robots" content="noindex">');
});
