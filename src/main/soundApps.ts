import type { AudioCtl } from './helper/audioCtl';

export interface SoundApp { exe: string; playing: boolean }

/** The programs with a sound session: one entry each, playing ones first, then by name; MiniDJ itself is never listed. */
export async function listSoundApps(ctl: Pick<AudioCtl, 'sessions'>): Promise<SoundApp[]> {
  const byName = new Map<string, SoundApp>();
  for (const s of await ctl.sessions()) {
    const key = s.exe.toLowerCase();
    if (key === '' || key === 'minidj.exe') continue;
    const have = byName.get(key);
    if (have) have.playing ||= s.active;
    else byName.set(key, { exe: s.exe, playing: s.active });
  }
  return [...byName.values()].sort((a, b) => Number(b.playing) - Number(a.playing) || a.exe.toLowerCase().localeCompare(b.exe.toLowerCase()));
}
