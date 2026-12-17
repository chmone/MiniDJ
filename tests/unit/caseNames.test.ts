import { expect, test } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Every file under `dir`, relative to the repository's root. */
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
}

// Windows does not tell file names apart by case: two names that differ only in case break its build
// (Windows proofs run #115: `./LookAheadStrip` found `lookAheadStrip.ts`), though Linux builds them.
// Script imports leave out the extension, so `Name.tsx` and `name.ts` clash too (a stylesheet such as `hud.css`
// is imported with its extension, so it does not clash with `Hud.tsx`).
test('no two source or test files differ only in the case of their names, extensions aside', () => {
  const seen = new Map<string, string>();
  const clashes: string[] = [];
  for (const f of [...files('src'), ...files('tests')].filter((f) => /\.(ts|tsx|js|mjs)$/.test(f))) {
    const base = f.replace(/\.[^./\\]+$/, '');
    const other = seen.get(base.toLowerCase());
    if (other === undefined) seen.set(base.toLowerCase(), base);
    else if (other !== base) clashes.push(`${other} and ${base}`);
  }
  expect(clashes).toEqual([]);
});
