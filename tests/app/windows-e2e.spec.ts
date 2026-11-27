// The installed app on a throwaway Windows machine: run by the `e2e` job of .github/workflows/windows.yml
// through playwright.e2e.config.ts, after MiniDJ Setup was run with /S. Everywhere else it skips itself.
//
// The job sets:
//   MINIDJ_E2E_EXE       the installed MiniDJ.exe
//   MINIDJ_E2E_CABLE     the leg: fresh (Setup installed the cable), preinstalled (a cable was there and
//                        a yes is on record), declined (a cable was there and nothing is on record)
//   MINIDJ_E2E_DEFAULTS  a JSON file with the default playback and recording devices from before Setup
//   MINIDJ_ROUTED_APPS   minidj-helper.exe, so the helper's test tone stands in for Spotify
//   MINIDJ_INPUT_MATCH   CABLE Output
//   MINIDJ_E2E_PART_B    1 once the guard, the global keypad and the consent work have landed
import { expect, test } from '@playwright/test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { launchApp, type AppHandle } from '../support/launch';

const exe = process.env.MINIDJ_E2E_EXE!;
const leg = process.env.MINIDJ_E2E_CABLE as 'fresh' | 'preinstalled' | 'declined' | undefined;
const managed = leg === 'fresh' || leg === 'preinstalled';
const partB = process.env.MINIDJ_E2E_PART_B === '1';
const helper = exe ? join(dirname(exe), 'resources', 'bin', 'minidj-helper.exe') : '';
const cableDir = exe ? join(dirname(exe), 'resources', 'vbcable') : '';
const CABLE = 'VB-Audio Virtual Cable';
const RECORD_KEY = 'HKCU\\Software\\MiniDJ';
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const shortcut = () => join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Restore normal sound (MiniDJ).lnk');
const PART_B = 'Part B: needs the guard, the global keypad and the "use the cable only when Setup said so" work';

const clip = (text: string, n = 400) => (text.length > n ? `${text.slice(0, n)}…` : text);
const at = (() => { const t0 = Date.now(); return () => `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s`; })();
const say = (text: string) => console.log(`[${at()}] ${text}`);

/** Runs the installed helper and returns the last JSON line it printed (whatever its exit code). */
function run(...a: string[]) {
  const r = spawnSync(helper, a, { encoding: 'utf8', timeout: 30000, windowsHide: true });
  const lines = (r.stdout ?? '').trim().split('\n').filter((l) => l.trim());
  say(`helper ${a.join(' ')} -> ${r.error ? `could not run (${r.error.message})` : `exit ${r.status}`}: ${clip(lines.at(-1) ?? '(no output)')}`);
  if (lines.length === 0) throw new Error(`helper ${a.join(' ')} printed nothing (exit ${r.status}, stderr ${clip(r.stderr ?? '')})`);
  return JSON.parse(lines.at(-1)!);
}
const onScream = (hz: number) => run('test', 'listen', '--loopback', 'Scream', '--hz', String(hz), '--seconds', '2').toneDb as number;
const cableState = () => run('audio', 'cable', 'status').render?.state as string | undefined;

/** Resolves with the `{"pid":…}` line `test tone` prints once it plays, or a note after 10 s. */
function toneStarted(tone: ChildProcess): Promise<string> {
  return new Promise((resolve) => {
    let out = '';
    const timer = setTimeout(() => resolve(`no pid line within 10 s (output so far: ${clip(out) || 'none'})`), 10000);
    tone.stdout?.setEncoding('utf8');
    tone.stdout?.on('data', (chunk: string) => {
      out += chunk;
      if (/"pid":\d+/.test(out)) { clearTimeout(timer); resolve(out.trim()); }
    });
    tone.once('exit', (code) => { clearTimeout(timer); resolve(`exited with ${code} (output: ${clip(out) || 'none'})`); });
  });
}

/** A value under an HKCU key, as `reg query` prints it, or null when it is not there. */
function regValue(key: string, name: string): string | null {
  const r = spawnSync('reg', ['query', key, '/v', name], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  const m = r.status === 0 ? new RegExp(`^\\s*${name}\\s+REG_\\w+\\s+(.*?)\\s*$`, 'm').exec(r.stdout) : null;
  const value = m?.[1] ?? null;
  say(`reg ${key} ${name}: ${value ?? '(absent)'}`);
  return value;
}
const regDword = (key: string, name: string) => { const v = regValue(key, name); return v === null ? null : Number.parseInt(v, 16); };

type Device = { id: string; name: string; state: string; default: boolean };
type Defaults = { render: string | null; capture: string | null; renderName: string | null; captureName: string | null };

/** The default playback and recording devices now, printed with every device. */
function defaultsNow(): Defaults {
  const d = run('audio', 'devices') as { render: Device[]; capture: Device[] };
  for (const flow of ['render', 'capture'] as const) for (const e of d[flow]) say(`  ${flow} ${e.state.padEnd(10)} ${e.default ? 'default' : '       '} ${e.name}`);
  const r = d.render.find((e) => e.default) ?? null; const c = d.capture.find((e) => e.default) ?? null;
  return { render: r?.id ?? null, capture: c?.id ?? null, renderName: r?.name ?? null, captureName: c?.name ?? null };
}

/**
 * The default that Setup must have left: the one from before. Except that a cable endpoint that was
 * the default before (on the build machine the cable is the only recording device) cannot still be
 * the default once the cable is switched off: a disabled device is never a default, so none is expected.
 */
function expectedDefault(before: Defaults, flow: 'render' | 'capture', cableOff: boolean): string | null {
  const name = flow === 'render' ? before.renderName : before.captureName;
  if (cableOff && name?.includes(CABLE)) return null;
  return before[flow];
}

// The tests run in this order, one at a time (playwright.e2e.config.ts); a failure does not stop the next.
// On a GitHub Actions runner the installed app must be given: a missing one fails test 1 there
// instead of skipping everything.
test.skip(process.platform !== 'win32' || (!exe && process.env.GITHUB_ACTIONS !== 'true'), 'Windows runner only');

test('the installer left the machine as it found it', () => {
  say(`leg ${leg}; installed app ${exe || '(MINIDJ_E2E_EXE not set)'} (${exe && existsSync(exe) ? 'present' : 'MISSING'})`);
  expect(exe, 'MINIDJ_E2E_EXE names the installed MiniDJ.exe').toBeTruthy();
  expect(existsSync(exe), `${exe} exists`).toBe(true);
  expect(['fresh', 'preinstalled', 'declined']).toContain(leg);
  const s = run('audio', 'cable', 'status');
  const installedBy = regDword(RECORD_KEY, 'CableInstalledByMiniDJ');
  const manage = regDword(RECORD_KEY, 'ManageCable');
  const guard = regValue(RUN_KEY, 'MiniDJGuard');
  const markers = { managed: existsSync(join(cableDir, 'managed-by-minidj')), installed: existsSync(join(cableDir, 'installed-by-minidj')) };
  say(`markers: managed-by-minidj ${markers.managed}, installed-by-minidj ${markers.installed}; shortcut ${existsSync(shortcut())}`);
  const before = JSON.parse(readFileSync(process.env.MINIDJ_E2E_DEFAULTS!, 'utf8')) as Defaults;
  say(`defaults before Setup: playback ${before.renderName ?? 'none'}, recording ${before.captureName ?? 'none'}`);
  const now = defaultsNow();
  say(`defaults now: playback ${now.renderName ?? 'none'}, recording ${now.captureName ?? 'none'}`);

  expect(s.present).toBe(true);
  // The brief's checks, with the declined leg's cable left switched on as it was.
  expect(s.render.state).toBe(managed ? 'disabled' : 'active');
  expect(s.capture.state).toBe(managed ? 'disabled' : 'active');
  // Every endpoint with the cable's name follows, "CABLE In 16ch" included.
  const extra = (s.extra as { name: string; state: string }[]).map((e) => `${e.name}: ${e.state}`);
  expect(extra).toEqual((s.extra as { name: string }[]).map((e) => `${e.name}: ${managed ? 'disabled' : 'active'}`));
  expect(run('audio', 'devices').render.find((d: { default: boolean }) => d.default).name).toContain('Scream');
  expect(existsSync(join(dirname(exe), 'resources', 'vbcable', 'installed-by-minidj'))).toBe(process.env.MINIDJ_E2E_CABLE === 'fresh');
  expect(markers.managed).toBe(managed);
  expect({ CableInstalledByMiniDJ: installedBy, ManageCable: manage }).toEqual(
    leg === 'fresh' ? { CableInstalledByMiniDJ: 1, ManageCable: 1 } : leg === 'preinstalled' ? { CableInstalledByMiniDJ: null, ManageCable: 1 } : { CableInstalledByMiniDJ: null, ManageCable: null });
  if (managed) expect(guard).toContain('guard check --app-exe MiniDJ.exe');
  else expect(guard).toBeNull();
  expect(existsSync(shortcut())).toBe(managed);
  expect({ render: now.render, capture: now.capture }).toEqual({ render: expectedDefault(before, 'render', managed), capture: expectedDefault(before, 'capture', managed) });
});

test('a routed app plays through MiniDJ', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable (what the app does then is Part B)');
  test.setTimeout(150000);
  const tone = spawn(helper, ['test', 'tone', '--hz', '440', '--seconds', '120'], { windowsHide: true });
  let h: AppHandle | null = null;
  try {
    say(`test tone started: ${await toneStarted(tone)}`);
    expect(onScream(440)).toBeGreaterThan(-45);
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } });
    const app = h;
    const engine = async () => { const e = await app.engineState(); const r = (await app.main<{ routing: unknown }>('__minidj.bus.appState')).routing; say(`engine: ${JSON.stringify(e && { audioFlowing: e.audioFlowing, input: e.input, muted: e.music.muted })}; routing: ${JSON.stringify(r)}`); return e; };
    await expect.poll(async () => (await engine())?.input.status, { timeout: 30000 }).toBe('ok'); await expect.poll(async () => { const p = await app.probe([440], 1); const v = p.toneDb[0][0]; say(`probe 440 Hz: ${v?.toFixed(1)} dB`); return v; }, { timeout: 15000 }).toBeGreaterThan(-45);
    expect(run('audio', 'cable', 'status').render.state).toBe('active');
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScream(440)).toBeLessThan(-70); await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScream(440)).toBeGreaterThan(-45);
    say(`engine at the end: ${JSON.stringify(await app.engineState())}`);
    // Closed as asked, the app switches the cable off itself and stands its guard down: the guard
    // writes a `cable-off` line only when it had to do that job.
    h = null;
    await app.close({ keepData: true });
    expect(cableState()).toBe('disabled');
    expect(await app.guardLog()).not.toContain('cable-off');
    await app.removeData();
  } finally {
    if (h) await h.close().catch((e: unknown) => say(`closing after a failure: ${(e as Error).message}`));
    tone.kill();
  }
});

// The brief's second test in full: the kill needs the guard.
test('a routed app plays through MiniDJ, and survives MiniDJ being killed', async () => {
  test.skip(!partB, PART_B);
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable');
  test.setTimeout(150000);
  const tone = spawn(helper, ['test', 'tone', '--hz', '440', '--seconds', '120']); expect(onScream(440)).toBeGreaterThan(-45);
  const h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } });
  await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 30000 }).toBe('ok'); await expect.poll(async () => (await h.probe([440], 1)).toneDb[0][0], { timeout: 15000 }).toBeGreaterThan(-45);
  expect(run('audio', 'cable', 'status').render.state).toBe('active');
  await h.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScream(440)).toBeLessThan(-70); await h.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScream(440)).toBeGreaterThan(-45);
  const killedAt = Date.now(); spawnSync('taskkill', ['/F', '/T', '/IM', 'MiniDJ.exe'], { stdio: 'inherit' }); await expect.poll(() => run('audio', 'cable', 'status').render.state, { timeout: 5000 }).toBe('disabled'); await expect.poll(() => onScream(440), { timeout: 6000 }).toBeGreaterThan(-45); expect(Date.now() - killedAt).toBeLessThan(9000); tone.kill();
});

test('keypad keys work with another window in front, and only when armed', async () => {
  test.skip(!partB, PART_B);
  test.skip(!managed, 'the declined leg');
  const h = await launchApp({ executablePath: exe }); await expect.poll(async () => (await h.main<{ keypad: { available: boolean } }>('__minidj.bus.appState')).keypad.available, { timeout: 15000 }).toBe(true);
  const pad = spawn('notepad.exe'); await new Promise((r) => setTimeout(r, 2000)); const armed = async () => (await h.main<{ keypad: { numLockOff: boolean } }>('__minidj.bus.appState')).keypad.numLockOff; if (!(await armed())) spawnSync(helper, ['test', 'sendkeys', 'numlock']);
  spawnSync(helper, ['test', 'sendkeys', 'kp9']); await expect.poll(async () => (await h.engineState())!.music.eqHighDb).toBeCloseTo(1.92, 1);
  spawnSync(helper, ['test', 'sendkeys', 'numlock', 'kp9']); await new Promise((r) => setTimeout(r, 800)); expect((await h.engineState())!.music.eqHighDb).toBeCloseTo(1.92, 1); spawnSync(helper, ['test', 'sendkeys', 'numlock']); pad.kill(); await h.close();
});

test('quitting normally also switches the cable off', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable (what the app does then is Part B)');
  const h = await launchApp({ executablePath: exe });
  try {
    await expect.poll(() => run('audio', 'cable', 'status').render.state, { timeout: 15000 }).toBe('active');
    const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
    expect(run('audio', 'cable', 'status').render.state).toBe('disabled');
    // The app switched it off itself, not its guard after it had gone.
    expect(await h.guardLog()).not.toContain('cable-off');
  } finally {
    await h.close().catch((e: unknown) => say(`closing: ${(e as Error).message}`));
  }
});

test('the declined leg: the app leaves the cable alone', async () => {
  test.skip(!partB, PART_B);
  test.skip(leg !== 'declined', 'only the declined leg');
  test.setTimeout(120000);
  const tone = spawn(helper, ['test', 'tone', '--hz', '440', '--seconds', '60'], { windowsHide: true });
  try {
    await expect.poll(() => onScream(440), { timeout: 10000 }).toBeGreaterThan(-45);
    // Told to listen to the cable, it must still not open it.
    const h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } });
    const hud = await h.windowByPath('/hud/');
    await expect(hud.getByText('NOT SET UP')).toBeVisible({ timeout: 15000 });
    await new Promise((r) => setTimeout(r, 8000));
    const e = await h.engineState(); say(`engine: ${JSON.stringify(e)}`);
    expect(e?.input.status).not.toBe('ok'); expect(e?.input.label ?? '').not.toContain('CABLE');
    expect(run('audio', 'cable', 'status').render.state).toBe('active');
    expect(onScream(440)).toBeGreaterThan(-45);
    const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
    expect(run('audio', 'cable', 'status').render.state).toBe('active');
    expect(onScream(440)).toBeGreaterThan(-45);
  } finally {
    tone.kill();
  }
});

test('with the microphone blocked for desktop apps the app never switches the cable on', async () => {
  test.skip(!partB, PART_B);
  test.skip(leg !== 'fresh', 'one managed leg only');
  test.setTimeout(120000);
  const keys = ['HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged'];
  const set = (value: 'Allow' | 'Deny') => { for (const k of keys) { const r = spawnSync('reg', ['add', k, '/v', 'Value', '/t', 'REG_SZ', '/d', value, '/f'], { encoding: 'utf8' }); say(`reg add ${k} Value=${value}: exit ${r.status}`); } };
  set('Deny');
  try {
    const h = await launchApp({ executablePath: exe });
    const routing = async () => { const r = (await h.main<{ routing: { problem: string | null; holding: boolean } }>('__minidj.bus.appState')).routing; say(`routing: ${JSON.stringify(r)}`); return r; };
    await expect.poll(async () => (await routing()).problem, { timeout: 15000 }).toBe('mic-blocked');
    for (let i = 0; i < 5; i++) { expect(cableState()).toBe('disabled'); await new Promise((r) => setTimeout(r, 1000)); }
    set('Allow');
    await expect.poll(async () => (await routing()).holding, { timeout: 10000 }).toBe(true);
    expect(cableState()).toBe('active');
    const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
  } finally {
    set('Allow');
  }
});
