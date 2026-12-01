import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { sanitizeSettings, type Settings } from '../shared/settings';

/**
 * The user's settings on disk (`settings.json` in `dir`). Loading survives a missing, broken or old
 * file; saving never throws. Objects it hands out are copies, so callers cannot change its state.
 */
export class SettingsStore {
  private current: Settings | null = null;
  private first = false;

  constructor(private readonly dir: string) {}

  private get file(): string { return join(this.dir, 'settings.json'); }

  /** True when the last `load()` found no settings file (a broken or unreadable one is not a first run). */
  get firstRun(): boolean { return this.first; }

  load(): Settings {
    this.first = false;
    this.current = sanitizeSettings(this.read());
    return structuredClone(this.current);
  }

  get(): Settings {
    if (!this.current) this.load();
    return structuredClone(this.current!);
  }

  /** Applies `patch` to a copy, sanitises the outcome, saves it and returns it. */
  update(patch: (s: Settings) => void): Settings {
    const draft = this.get();
    patch(draft);
    const next = sanitizeSettings(draft);
    if (isDeepStrictEqual(next, this.current)) return structuredClone(next);
    this.current = next;
    this.save(next);
    return structuredClone(this.current);
  }

  /** Sanitises `next`, makes it the settings and saves it even when nothing changed. */
  put(next: Settings): Settings {
    this.current = sanitizeSettings(next);
    this.save(this.current);
    return structuredClone(this.current);
  }

  /** The parsed file, or undefined when there is none or it cannot be used. */
  private read(): unknown {
    let text: string;
    try {
      text = readFileSync(this.file, 'utf8').replace(/^\uFEFF/, '');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') this.first = true;
      else console.error('Could not read settings:', e);
      return undefined;
    }
    try {
      return JSON.parse(text);
    } catch {
      try {
        copyFileSync(this.file, join(this.dir, 'settings.bad.json'));
      } catch (e) {
        console.error('Could not keep a copy of the broken settings file:', e);
      }
      return undefined;
    }
  }

  private save(s: Settings): void {
    const tmp = `${this.file}.tmp`;
    try {
      mkdirSync(this.dir, { recursive: true });
      writeFileSync(tmp, JSON.stringify(s, null, 2));
      renameSync(tmp, this.file);
    } catch (e) {
      console.error('Could not save settings:', e);
      try { rmSync(tmp, { force: true }); } catch { /* nothing more to do */ }
    }
  }
}
