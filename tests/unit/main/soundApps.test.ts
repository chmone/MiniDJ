import { expect, test } from 'vitest';
import { NullAudioCtl } from '../../../src/main/helper/audioCtl';
import { listSoundApps } from '../../../src/main/soundApps';

const session = (pid: number, exe: string, active: boolean) => ({ pid, exe, device: 'Speakers', deviceId: 'spk', active });

test('one entry per program, playing first, then by name; MiniDJ itself and nameless sessions are left out', async () => {
  const ctl = { sessions: async () => [session(1, 'spotify.exe', false), session(2, 'Game.exe', false), session(3, 'Spotify.exe', true), session(4, 'MiniDJ.exe', true), session(5, '', true), session(6, 'chrome.exe', true), session(7, 'minidj.EXE', false)] };
  expect(await listSoundApps(ctl)).toEqual([{ exe: 'chrome.exe', playing: true }, { exe: 'spotify.exe', playing: true }, { exe: 'Game.exe', playing: false }]);
});

test('no helper: no apps; a helper that fails: the call fails', async () => {
  expect(await listSoundApps(new NullAudioCtl())).toEqual([]);
  await expect(listSoundApps({ sessions: async () => { throw new Error('helper gone'); } })).rejects.toThrow('helper gone');
});
