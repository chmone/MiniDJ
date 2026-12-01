import { sanitizeSettings, type Settings } from './settings';

/** A change to the settings: any of the fields, an object field with any of its keys, a list whole. */
export type SettingsPatch = {
  readonly [K in keyof Settings]?: Settings[K] extends readonly unknown[]
    ? Settings[K]
    : Settings[K] extends object
      ? { readonly [J in keyof Settings[K]]?: Settings[K][J] }
      : Settings[K];
};

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A copy of a plain value (objects and arrays copied, the rest as it is). */
function clone(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(clone);
  if (isPlain(v)) {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v)) Object.defineProperty(o, k, { value: clone(v[k]), enumerable: true, writable: true, configurable: true });
    return o;
  }
  return v;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  }
  if (isPlain(a) || isPlain(b)) {
    if (!isPlain(a) || !isPlain(b)) return false;
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k]));
  }
  return Object.is(a, b);
}

/** Merges `patch` into a copy of `base`; null when a key is not one `base` has at that place. */
function merge(base: Record<string, unknown>, patch: Record<string, unknown>, top: boolean): Record<string, unknown> | null {
  const out = clone(base) as Record<string, unknown>;
  for (const k of Object.keys(patch)) {
    if (!Object.hasOwn(base, k) || (top && k === 'version')) return null;
    const b = base[k];
    const p = patch[k];
    if (isPlain(b) && isPlain(p)) {
      const m = merge(b, p, false);
      if (m === null) return null;
      out[k] = m;
    } else {
      out[k] = clone(p);
    }
  }
  return out;
}

/**
 * One validated change to the settings. Returns the new settings, or null when the patch is to be
 * ignored whole: it is not a plain object, names the version or a key the settings do not have (at
 * any depth), or holds anything the settings would not keep exactly as given.
 */
export function applySettingsPatch(base: Settings, patch: unknown): Settings | null {
  if (!isPlain(patch)) return null;
  const merged = merge(base as unknown as Record<string, unknown>, patch, true);
  if (merged === null) return null;
  const kept = sanitizeSettings(merged);
  return deepEqual(kept, merged) ? kept : null;
}
