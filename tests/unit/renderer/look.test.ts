import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8').toLowerCase();
test('nothing of the Corner HUD’s look is left in the HUD or the guide', () => {
  const old = ['#0d131d', '#17212f', '#354457', '#e7edf5', '#8e9bad', '#273443', '#54d7b6', '#6ca7ea', '#eea35b', '#ff7474', '--bg', '--text', '--muted', '--track', '--green', '--blue', '--orange', '--tick', '--border'];
  for (const file of ['src/renderer/hud/hud.css', 'src/renderer/hud/Hud.tsx', 'src/renderer/hud/format.ts', 'src/renderer/guide/main.tsx', 'src/renderer/settings/settings.css']) {
    const text = read(file);
    for (const o of old) expect(text.includes(o), `${file} still has ${o}`).toBe(false);
  }
  expect(read('src/renderer/hud/hud.css')).toContain("--font: bahnschrift, 'segoe ui variable text', 'segoe ui', arial, system-ui, sans-serif;");
});
test("the settings page wears the HUD's look: its stylesheet uses the tokens only, and the page loads the HUD's", () => {
  const css = read('src/renderer/settings/settings.css'); expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/); expect(css).not.toMatch(/\b(rgb|hsl)a?\(/);
  expect(read('src/renderer/settings/main.tsx')).toContain("import '../hud/hud.css'"); expect(read('src/renderer/settings/main.tsx')).not.toContain('forwardkeys');
});
