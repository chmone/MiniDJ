// The installed app on a throwaway Windows machine: run by the `e2e` job of .github/workflows/windows.yml
// through playwright.e2e.config.ts, after MiniDJ Setup was run with /S. Everywhere else it skips itself,
// and the default app suite (playwright.config.ts) leaves it out.
//
// The job sets:
//   MINIDJ_E2E_EXE       the installed MiniDJ.exe
//   MINIDJ_E2E_CABLE     the leg: fresh (Setup installed the cable), preinstalled (a cable was there and
//                        a yes is on record), declined (a cable was there and nothing is on record)
//   MINIDJ_E2E_DEFAULTS  a JSON file with the default playback and recording devices from before Setup
//   MINIDJ_ROUTED_APPS   minidj-helper.exe, so the helper's test tone stands in for Spotify
//   MINIDJ_INPUT_MATCH   CABLE Output
import { expect, test } from '@playwright/test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ExposedEngineBridge } from '../../src/preload/engine';
import type { AppState, EngineState } from '../../src/shared/state';
import { launchApp, type AppHandle } from '../support/launch';
import { removeDir } from '../support/removeDir';

const exe = process.env.MINIDJ_E2E_EXE!;
const leg = process.env.MINIDJ_E2E_CABLE as 'fresh' | 'preinstalled' | 'declined' | undefined;
const managed = leg === 'fresh' || leg === 'preinstalled';
const helper = exe ? join(dirname(exe), 'resources', 'bin', 'minidj-helper.exe') : '';
const cableDir = exe ? join(dirname(exe), 'resources', 'vbcable') : '';
const CABLE = 'VB-Audio Virtual Cable';
const RECORD_KEY = 'HKCU\\Software\\MiniDJ';
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const shortcut = () => join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Restore normal sound (MiniDJ).lnk');

const clip = (text: string, n = 400) => (text.length > n ? `${text.slice(0, n)}…` : text);
const at = (() => { const t0 = Date.now(); return () => `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s`; })();
const say = (text: string) => console.log(`[${at()}] ${text}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs the installed helper: its exit code and the last JSON line it printed (null when it printed none). */
function runHelper(a: string[]): { status: number | null; json: any } {
  const r = spawnSync(helper, a, { encoding: 'utf8', timeout: 30000, windowsHide: true });
  const lines = (r.stdout ?? '').trim().split('\n').filter((l) => l.trim());
  say(`helper ${a.join(' ')} -> ${r.error ? `could not run (${r.error.message})` : `exit ${r.status}`}: ${clip(lines.at(-1) ?? '(no output)')}`);
  if (lines.length === 0) return { status: r.status, json: null };
  return { status: r.status, json: JSON.parse(lines.at(-1)!) };
}

/** As runHelper, without blocking the test while the helper runs, and printing nothing. */
function runHelperAsync(a: string[], timeoutMs = 30000): Promise<{ status: number | null; json: any }> {
  return new Promise((resolve) => {
    const child = spawn(helper, a, { windowsHide: true });
    let out = '';
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => { out += chunk; });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.once('error', (e) => { clearTimeout(timer); resolve({ status: null, json: { error: `could not run: ${e.message}` } }); });
    child.once('close', (code) => {
      clearTimeout(timer);
      const last = out.trim().split('\n').filter((l) => l.trim()).at(-1);
      let json: unknown = null;
      try { json = last === undefined ? null : JSON.parse(last); } catch { json = { unreadable: last }; }
      resolve({ status: code, json });
    });
  });
}

/** Runs the installed helper and returns the last JSON line it printed (whatever its exit code). */
function run(...a: string[]) {
  const r = runHelper(a);
  if (r.json === null) throw new Error(`helper ${a.join(' ')} printed nothing (exit ${r.status})`);
  return r.json;
}
const onScream = (hz: number) => run('test', 'listen', '--loopback', 'Scream', '--hz', String(hz), '--seconds', '2').toneDb as number;
const cableState = () => run('audio', 'cable', 'status').render?.state as string | undefined;

/** Every endpoint of the cable (both sides and "CABLE In 16ch") as `name: state`, from one `audio cable status`. */
function cableEndpoints(): string[] {
  const s = run('audio', 'cable', 'status') as { present: boolean; render: { name: string; state: string } | null; capture: { name: string; state: string } | null; extra?: { name: string; state: string }[] };
  return [s.render ?? { name: 'the playback side', state: 'missing' }, s.capture ?? { name: 'the recording side', state: 'missing' }, ...(s.extra ?? [])].map((e) => `${e.name}: ${e.state}`);
}
/** Every endpoint of the cable is `state`. */
function expectEveryEndpoint(state: 'active' | 'disabled'): void {
  const now = cableEndpoints();
  expect(now).toEqual(now.map((e) => `${e.slice(0, e.lastIndexOf(': '))}: ${state}`));
}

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

/** A value under a registry key, as `reg query` prints it, or null when it is not there. */
function regValue(key: string, name: string): string | null {
  const r = spawnSync('reg', ['query', key, '/v', name], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  const m = r.status === 0 ? new RegExp(`^\\s*${name}\\s+REG_\\w+\\s+(.*?)\\s*$`, 'm').exec(r.stdout) : null;
  const value = m?.[1] ?? null;
  say(`reg ${key} ${name}: ${value ?? '(absent)'}`);
  return value;
}
const regDword = (key: string, name: string) => { const v = regValue(key, name); return v === null ? null : Number.parseInt(v, 16); };
function regSet(key: string, name: string, type: 'REG_SZ' | 'REG_DWORD', data: string): void {
  const r = spawnSync('reg', ['add', key, '/v', name, '/t', type, '/d', data, '/f'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  say(`reg add ${key} ${name} = ${data}: exit ${r.status}`);
  if (r.status !== 0) throw new Error(`reg add ${key} /v ${name} failed (exit ${r.status}): ${clip(`${r.stdout ?? ''}${r.stderr ?? ''}`)}`);
}
function regDelete(key: string, name: string): void {
  const r = spawnSync('reg', ['delete', key, '/v', name, '/f'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  say(`reg delete ${key} ${name}: exit ${r.status}`);
  if (r.status !== 0) throw new Error(`reg delete ${key} /v ${name} failed (exit ${r.status}): ${clip(`${r.stdout ?? ''}${r.stderr ?? ''}`)}`);
}

/** What PowerShell prints for `script` (one line per item), printed under `what`. */
function powershell(what: string, script: string): string {
  const r = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 60000, windowsHide: true });
  const text = (r.stdout ?? '').trim();
  say(`${what}: ${text || `nothing (exit ${r.status}${r.error ? `, ${r.error.message}` : ''}; ${clip((r.stderr ?? '').trim()) || 'no error output'})`}`);
  return text;
}

/** The program whose window is in front, as `name: window title`, or `none`. */
const inFront = () => powershell('the window in front', [
  "Add-Type -Namespace MiniDJE2E -Name Front -MemberDefinition '[DllImport(\"user32.dll\")] public static extern System.IntPtr GetForegroundWindow(); [DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(System.IntPtr w, out uint pid);'",
  '$id = [uint32]0',
  '$null = [MiniDJE2E.Front]::GetWindowThreadProcessId([MiniDJE2E.Front]::GetForegroundWindow(), [ref]$id)',
  "if ($id -eq 0) { 'none' } else { $p = Get-Process -Id $id; \"$($p.ProcessName): $($p.MainWindowTitle)\" }",
].join('; '));

/** The helper's processes with their command lines, as Windows has them. */
const helperProcesses = () => powershell('helper processes', "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Filter \"Name = 'minidj-helper.exe'\" | ForEach-Object { \"[$($_.ProcessId)] $($_.CommandLine)\" }");

/** The engine's state, printed with the routing state. */
async function engineNow(app: AppHandle): Promise<EngineState | null> {
  const e = await app.engineState();
  const r = (await app.main<AppState>('__minidj.bus.appState')).routing;
  say(`engine: ${JSON.stringify(e && { audioFlowing: e.audioFlowing, input: e.input, muted: e.music.muted })}; routing: ${JSON.stringify(r)}`);
  return e;
}
/** The level of a 440 Hz tone in one second of what the engine plays (after its mute), printed. */
async function probe440(app: AppHandle): Promise<number | undefined> {
  const v = (await app.probe([440], 1)).toneDb[0]?.[0];
  say(`probe 440 Hz: ${v?.toFixed(1) ?? '(no reading)'} dB`);
  return v;
}

/**
 * Listens for the 440 Hz tone on Scream again and again from now on, each two-second recording started
 * as the last one ends, until stopped. `first(accepts, limitMs)` resolves with when the first recording
 * whose level `accepts` ended (in ms after `t0`, the way docs/windows-proofs.md times things), waiting
 * for one until five seconds past `limitMs` so that a late one is still measured; null if none came.
 */
function listenOnScream(t0: number) {
  const results: { endMs: number; toneDb: number }[] = [];
  let stopped = false;
  const loop = (async () => {
    while (!stopped) {
      const r = await runHelperAsync(['test', 'listen', '--loopback', 'Scream', '--hz', '440', '--seconds', '2']);
      const endMs = Date.now() - t0;
      const toneDb = typeof r.json?.toneDb === 'number' ? (r.json.toneDb as number) : Number.NaN;
      say(`Scream, in the recording that ended ${endMs} ms after: ${Number.isNaN(toneDb) ? `no level (exit ${r.status}: ${clip(JSON.stringify(r.json))})` : `${toneDb.toFixed(1)} dB`}`);
      results.push({ endMs, toneDb });
      // A recording that failed at once is not tried again in a tight loop.
      if (Number.isNaN(toneDb)) await sleep(250);
    }
  })();
  return {
    /** Every recording so far, with when it ended (ms after `t0`) and the tone's level in it. */
    results,
    async first(accepts: (db: number) => boolean, limitMs: number): Promise<number | null> {
      for (;;) {
        const hit = results.find((r) => accepts(r.toneDb));
        if (hit) return hit.endMs;
        if (Date.now() - t0 > limitMs + 5000) return null;
        await sleep(50);
      }
    },
    /** Stops after the recording under way; at once if already stopped. */
    async stop(): Promise<void> { stopped = true; await loop; },
  };
}

/**
 * Reads `audio cable status` again and again from now on, starting each read 150 ms after the last one
 * ended (about every 200 ms), until stopped: every endpoint's state in each, with when it was read (ms
 * after `t0`). A read that gave no answer records that instead of a state.
 */
function sampleCable(t0: number) {
  const samples: { atMs: number; states: string[] }[] = [];
  let stopped = false;
  const loop = (async () => {
    while (!stopped) {
      const r = await runHelperAsync(['audio', 'cable', 'status']);
      const j = r.json as { render?: { state: string } | null; capture?: { state: string } | null; extra?: { state: string }[] } | null;
      const states = j?.render || j?.capture ? [j.render?.state ?? 'missing', j.capture?.state ?? 'missing', ...(j.extra ?? []).map((e) => e.state)] : [`no answer (exit ${r.status}: ${clip(JSON.stringify(r.json))})`];
      samples.push({ atMs: Date.now() - t0, states });
      await sleep(150);
    }
  })();
  return {
    samples,
    /** Stops after the read under way; at once if already stopped. */
    async stop(): Promise<void> { stopped = true; await loop; },
  };
}

/** The HUD's status line (in its large view, the one it opens in), printed. */
async function hudStatus(app: AppHandle): Promise<string> {
  const text = (await (await app.windowByPath('/hud/')).getByTestId('status-text').textContent()) ?? '(no status line)';
  say(`the HUD's status line: ${text}`);
  return text;
}

const MIC_STORE = 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone';
/** "Let desktop apps access your microphone", where Settings keeps it. */
const DESKTOP_APPS = `HKCU\\${MIC_STORE}\\NonPackaged`;
/** setup-audio.ps1 forces microphone access on with this policy, which may stand above the switch. */
const MIC_POLICY = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\AppPrivacy';

/** Prints every microphone switch Windows keeps, and returns the policy's value (null when there is none). */
function micSwitches(): number | null {
  for (const k of [`HKLM\\${MIC_STORE}`, `HKLM\\${MIC_STORE}\\NonPackaged`, `HKCU\\${MIC_STORE}`, DESKTOP_APPS]) regValue(k, 'Value');
  return regDword(MIC_POLICY, 'LetAppsAccessMicrophone');
}
const setDesktopApps = (value: 'Allow' | 'Deny') => regSet(DESKTOP_APPS, 'Value', 'REG_SZ', value);

/** The microphone switches as they are now: `takeOver` lifts the policy, so that the switch for desktop apps alone decides, and sets that switch; `restore` puts both back. */
function micSwitchesNow() {
  const policy = micSwitches();
  const desktop = regValue(DESKTOP_APPS, 'Value');
  return {
    takeOver(start: 'Allow' | 'Deny'): void {
      if (regDword(MIC_POLICY, 'LetAppsAccessMicrophone') !== null) regDelete(MIC_POLICY, 'LetAppsAccessMicrophone');
      setDesktopApps(start);
    },
    restore(): void {
      try {
        setDesktopApps(desktop === 'Deny' ? 'Deny' : 'Allow');
        if (policy !== null) regSet(MIC_POLICY, 'LetAppsAccessMicrophone', 'REG_DWORD', String(policy));
        micSwitches();
      } catch (e) {
        say(`could not put the microphone switches back: ${(e as Error).message}`);
      }
    },
  };
}

/** The routing state, printed with Electron's microphone status (what the app's answer comes from). */
async function routingNow(app: AppHandle): Promise<AppState['routing']> {
  const r = (await app.main<AppState>('__minidj.bus.appState')).routing;
  const status = await app.app.evaluate(({ systemPreferences }) => systemPreferences.getMediaAccessStatus('microphone'));
  say(`routing: ${JSON.stringify(r)}; Electron's microphone status: ${status}`);
  return r;
}

/** The lines of a guard's log (`guard.beat.log`), each read as JSON. */
const guardEvents = (log: string) => log.split(/\r?\n/).filter((l) => l.trim()).map((l) => { try { return JSON.parse(l) as unknown; } catch { return { unreadable: l }; } });

type WitnessEvent = { vk: number; scan: number; flags: number };
/** Keypad 9, with Num Lock on or off: its scan code, and not the extended key (Page Up) that shares it. */
const isKp9 = (e: WitnessEvent) => e.scan === 0x49 && (e.flags & 1) === 0;
const keysText = (events: WitnessEvent[]) => events.map((e) => `vk 0x${e.vk.toString(16)} scan 0x${e.scan.toString(16)}${e.flags & 0x80 ? ' up' : ' down'}${e.flags & 1 ? ' ext' : ''}`).join(', ') || 'nothing';

/**
 * The helper's `test witness`, for `seconds`: a keyboard hook of its own that passes every key event on
 * and prints it. Windows asks the newest hook first, so a hook installed after the witness sees every
 * key before it, and a key that hook keeps never reaches the witness, nor any window.
 */
function startWitness(seconds: number) {
  const child = spawn(helper, ['test', 'witness', '--seconds', String(seconds)], { windowsHide: true });
  const events: WitnessEvent[] = [];
  let ready = false;
  let rest = '';
  let other = '';
  let ended: string | null = null;
  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (chunk: string) => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      let j: Record<string, unknown> | null = null;
      try { j = JSON.parse(line) as Record<string, unknown>; } catch { /* not JSON */ }
      if (j?.ready === true) ready = true;
      else if (j && typeof j.vk === 'number' && typeof j.scan === 'number' && typeof j.flags === 'number') events.push(j as WitnessEvent);
      else if (line.trim()) other += `${line.trim()} `;
    }
  });
  child.once('exit', (code) => { ended = `ended with ${code}`; });
  child.once('error', (e) => { ended = `could not run: ${e.message}`; });
  return {
    events,
    /** Whether its hook is in, waiting up to `ms` for its ready line. */
    async ready(ms: number): Promise<boolean> {
      const deadline = Date.now() + ms;
      while (!ready && ended === null && Date.now() < deadline) await sleep(50);
      say(`test witness: ${ready ? 'its hook is in' : 'NOT ready'}; ${ended ?? 'running'}; other output: ${clip(other) || 'none'}`);
      return ready;
    },
    stop: () => child.kill(),
  };
}

/** `test sendkeys` with the installed helper; throws, with what the helper said, if the keys could not be sent. */
function sendKeys(...tokens: string[]): void {
  const r = runHelper(['test', 'sendkeys', ...tokens]);
  if (r.status !== 0) throw new Error(`helper test sendkeys ${tokens.join(' ')} failed (exit ${r.status}): ${JSON.stringify(r.json)}`);
}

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

/** Closes an app left open by a test that failed before it closed the app itself. */
async function closeLeftOpen(h: AppHandle | null): Promise<void> {
  if (h) await h.close().catch((e: unknown) => say(`closing after a failure: ${(e as Error).message}`));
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
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable (the declined test covers what the app does then)');
  test.setTimeout(150000);
  const tone = spawn(helper, ['test', 'tone', '--hz', '440', '--seconds', '120'], { windowsHide: true });
  let h: AppHandle | null = null;
  try {
    say(`test tone started: ${await toneStarted(tone)}`);
    expect(onScream(440)).toBeGreaterThan(-45);
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } });
    const app = h;
    await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok'); await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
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
    await closeLeftOpen(h);
    tone.kill();
  }
});

// The brief's second test in full: killed outright, MiniDJ must still give the music back. Its data
// folder is under a path with a space and a letter outside ASCII: the helper starts the guard again
// from its own command line, and the beat file's path, which is on that line, must survive it.
test('a routed app plays through MiniDJ, and survives MiniDJ being killed', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable');
  test.setTimeout(150000);
  const dataParent = join(tmpdir(), 'MiniDJ test é');
  mkdirSync(dataParent, { recursive: true });
  const tone = spawn(helper, ['test', 'tone', '--hz', '440', '--seconds', '120'], { windowsHide: true });
  let h: AppHandle | null = null;
  try {
    say(`test tone started: ${await toneStarted(tone)}`);
    expect(onScream(440)).toBeGreaterThan(-45);
    h = await launchApp({ executablePath: exe, dataParent, env: { MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } });
    const app = h;
    say(`the app's data folder: ${app.userData}`);
    expect(dirname(app.userData)).toBe(dataParent);
    await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok'); await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
    expect(run('audio', 'cable', 'status').render.state).toBe('active');
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScream(440)).toBeLessThan(-70); await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScream(440)).toBeGreaterThan(-45);
    // The guard watching beside it, its beat file in that folder.
    helperProcesses();
    const beating = existsSync(join(app.userData, 'guard.beat'));
    say(`guard.beat in the app's data folder: ${beating ? 'there' : 'MISSING'}`);
    expect(beating).toBe(true);
    // taskkill's output is printed, and its exit code checked, after the timed checks.
    const killedAt = Date.now(); const kill = spawnSync('taskkill', ['/F', '/T', '/IM', 'MiniDJ.exe'], { encoding: 'utf8', timeout: 15000, windowsHide: true }); await expect.poll(() => run('audio', 'cable', 'status').render.state, { timeout: 5000 }).toBe('disabled'); const offMs = Date.now() - killedAt; await expect.poll(() => onScream(440), { timeout: 6000 }).toBeGreaterThan(-45); const backMs = Date.now() - killedAt;
    say(`after the kill: the cable read disabled at ${offMs} ms, and the tone was heard on Scream again in a recording that ended at ${backMs} ms`);
    expect(Date.now() - killedAt).toBeLessThan(9000); tone.kill();
    // The plan's limit, from the kill: the cable off and the music back on the speakers within five seconds.
    expect(offMs).toBeLessThan(5000); expect(backMs).toBeLessThan(5000);
    say(`taskkill /F /T /IM MiniDJ.exe: ${kill.error ? `could not run (${kill.error.message})` : `exit ${kill.status}`}: ${clip(`${kill.stdout ?? ''}${kill.stderr ?? ''}`.trim(), 2000)}`);
    expect(kill.error).toBeUndefined(); expect(kill.status).toBe(0);
    // MiniDJ itself was ended, and the guard, which had been watching its process, switched the cable off.
    const ended = await Promise.race([app.waitForExit().then((code) => `exit code ${code}`), sleep(10000).then(() => null)]);
    say(`the app's process: ${ended ?? 'still running 10 s after the kill'}`);
    expect(ended).not.toBeNull();
    const events = guardEvents(await app.guardLog());
    expect(events).toContainEqual({ event: 'cable-off', reason: 'parent' });
  } finally {
    await closeLeftOpen(h);
    tone.kill();
    const e = await removeDir(dataParent);
    if (e) say(`could not remove ${dataParent}: ${e.message}`);
  }
});

// The brief's keypad test, in every leg: the keypad needs no cable. Besides the brief's checks: whether
// the key reached the window in front. The helper's `test witness` stands in for that window: it is
// started before the app, so the app's hook sees every key first, and a key the app keeps for itself
// never reaches it, nor notepad, which is in front.
test('keypad keys work with another window in front, and only when armed', async () => {
  test.setTimeout(120000);
  const witness = startWitness(100);
  let h: AppHandle | null = null;
  let pad: ChildProcess | null = null;
  try {
    expect(await witness.ready(10000)).toBe(true);
    h = await launchApp({ executablePath: exe }); const app = h;
    // The keypad's state and the treble, printed each time they are looked at.
    const keypad = async () => { const k = (await app.main<AppState>('__minidj.bus.appState')).keypad; say(`keypad: ${JSON.stringify(k)}`); return k; };
    const treble = async () => { const v = (await app.engineState())!.music.eqHighDb; say(`eqHighDb: ${v}`); return v; };
    await expect.poll(async () => (await keypad()).available, { timeout: 15000 }).toBe(true);
    pad = spawn('notepad.exe'); pad.once('error', (e) => say(`notepad.exe could not run: ${e.message}`)); await sleep(2000);
    await expect.poll(() => inFront().split(':')[0]!.toLowerCase(), { timeout: 15000 }).toBe('notepad');
    const armed = async () => (await keypad()).numLockOff; if (!(await armed())) sendKeys('numlock');
    let from = witness.events.length;
    sendKeys('kp9'); await expect.poll(() => treble()).toBeCloseTo(1.92, 1);
    // Anything that did get through has reached the witness by now.
    await sleep(500);
    const whileArmed = witness.events.slice(from);
    say(`the witness saw, with the keypad armed: ${keysText(whileArmed)}`);
    expect(whileArmed.filter(isKp9)).toEqual([]);
    from = witness.events.length;
    sendKeys('numlock', 'kp9'); await sleep(800); expect(await treble()).toBeCloseTo(1.92, 1);
    // With Num Lock on the keypad types again: the same key now reaches the window in front.
    const withNumLock = witness.events.slice(from);
    say(`the witness saw, with Num Lock on: ${keysText(withNumLock)}`);
    expect(withNumLock.filter(isKp9).length).toBeGreaterThan(0);
    sendKeys('numlock'); pad.kill(); h = null; await app.close();
  } finally {
    pad?.kill();
    witness.stop();
    await closeLeftOpen(h);
  }
});

test('quitting normally also switches the cable off', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable (the declined test covers what the app does then)');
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

// Without Setup's yes the app touches nothing of the cable, even when told to listen to it. What shows
// that no cable command ran is the machine itself: the cable stays on, on every endpoint, through the
// app's run and its quit, and the app's data folder holds no beat file (no guard was started).
test('the declined leg: the app leaves the cable alone', async () => {
  test.skip(leg !== 'declined', 'only the declined leg');
  test.setTimeout(120000);
  const tone = spawn(helper, ['test', 'tone', '--hz', '440', '--seconds', '60'], { windowsHide: true });
  let h: AppHandle | null = null;
  try {
    say(`test tone started: ${await toneStarted(tone)}`);
    expectEveryEndpoint('active');
    await expect.poll(() => onScream(440), { timeout: 10000 }).toBeGreaterThan(-45);
    // Told to listen to the cable, it must still not open it.
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } });
    const app = h;
    const hud = await app.windowByPath('/hud/');
    await expect(hud.getByText('NOT SET UP')).toBeVisible({ timeout: 15000 });
    const told = await app.engine.evaluate(() => (window as unknown as { minidjEngine: ExposedEngineBridge }).minidjEngine.config.inputMatch);
    say(`the engine was told to listen to: "${told}"`);
    expect(told).toBe('');
    await sleep(8000);
    const e = await engineNow(app); say(`engine: ${JSON.stringify(e)}`);
    expect(e?.input.status).not.toBe('ok'); expect(e?.input.label ?? '').not.toContain('CABLE');
    expect(e?.audioFlowing).toBe(true);
    expect((await app.main<AppState>('__minidj.bus.appState')).routing).toEqual({ cable: 'unavailable', holding: false, apps: [], problem: 'not-set-up' });
    expect(run('audio', 'cable', 'status').render.state).toBe('active');
    expectEveryEndpoint('active');
    expect(onScream(440)).toBeGreaterThan(-45);
    const exited = app.waitForExit(); await app.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
    expect(run('audio', 'cable', 'status').render.state).toBe('active');
    expectEveryEndpoint('active');
    expect(onScream(440)).toBeGreaterThan(-45);
    // The folder is the app's own, which it used: it is there and not empty.
    const files = readdirSync(app.userData);
    say(`in ${app.userData}: ${files.join(', ')}`);
    expect(files.length).toBeGreaterThan(0);
    expect(files).not.toContain('guard.beat');
    h = null; await app.close();
  } finally {
    await closeLeftOpen(h);
    tone.kill();
  }
});

// Recording from the cable needs Windows to let desktop apps use the microphone. With that switch off,
// the music would go into a cable nobody can record from: the app must say so, never switch the cable
// on, and leave the music on the speakers; once the switch is on again it must take hold by itself.
// From before the launch until the checks end, the cable is read about every 200 ms in the background,
// and a routed tone is listened for on Scream in back-to-back two-second recordings, each of which
// measures its last second. In one managed leg.
test('with the microphone blocked for desktop apps the app never switches the cable on', async () => {
  test.skip(leg !== 'fresh', 'one managed leg only');
  test.setTimeout(150000);
  const mic = micSwitchesNow();
  const listenToCable = () => runHelper(['test', 'listen', '--capture', 'CABLE Output', '--hz', '440', '--seconds', '1']);
  const background: { stop(): Promise<void> }[] = [];
  let tone: ChildProcess | null = null;
  let h: AppHandle | null = null;
  let cableOnHere = false;
  try {
    mic.takeOver('Allow');
    // That the switch decides on this machine: a desktop app (the helper) can record from the cable
    // with it on, and cannot with it off.
    cableOnHere = true; run('audio', 'cable', 'on'); await expect.poll(cableState, { timeout: 15000 }).toBe('active');
    const allowed = listenToCable();
    setDesktopApps('Deny');
    const denied = listenToCable();
    run('audio', 'cable', 'off'); await expect.poll(cableState, { timeout: 15000 }).toBe('disabled'); cableOnHere = false;
    expect(allowed.status, 'recording from the cable with the switch on').toBe(0);
    expect(denied.status, 'recording from the cable with the switch off').not.toBe(0);
    // Refused for want of access (E_ACCESSDENIED), not for any other reason a recording can fail.
    expect(String(denied.json?.error ?? '')).toContain('0x80070005');
    micSwitches();

    // The tone starts only now, with the cable off: Windows may still remember it on the cable from the
    // kill test, and the check above had the cable on.
    tone = spawn(helper, ['test', 'tone', '--hz', '440', '--seconds', '120'], { windowsHide: true });
    say(`test tone started: ${await toneStarted(tone)}`);
    expect(onScream(440)).toBeGreaterThan(-45);
    const t0 = Date.now();
    const cable = sampleCable(t0); background.push(cable);
    const scream = listenOnScream(t0); background.push(scream);
    for (const until = Date.now() + 5000; cable.samples.length === 0 && Date.now() < until;) await sleep(20);
    const launchAt = Date.now() - t0;
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } });
    const app = h;
    await expect.poll(async () => (await routingNow(app)).problem, { timeout: 15000 }).toBe('mic-blocked');
    await expect.poll(() => hudStatus(app), { timeout: 10000 }).toBe('MIC BLOCKED');
    for (let i = 0; i < 5; i++) { expect(cableState()).toBe('disabled'); await sleep(1000); }
    expect((await routingNow(app)).problem).toBe('mic-blocked');
    const checksEndAt = Date.now() - t0;
    await cable.stop(); await scream.stop();
    const reads = cable.samples;
    const gaps = reads.slice(1).map((s, i) => s.atMs - reads[i]!.atMs);
    const longest = gaps.length ? Math.max(...gaps) : Number.POSITIVE_INFINITY;
    const active = reads.filter((s) => s.states.includes('active'));
    const unread = reads.filter((s) => s.states.some((x) => x !== 'active' && x !== 'disabled'));
    say(`the cable, read ${reads.length} times from ${reads[0]?.atMs} to ${reads.at(-1)?.atMs} ms (the launch began at ${launchAt} ms, the checks ended at ${checksEndAt} ms; the longest gap ${longest} ms): an endpoint active in ${active.length} of them${active.length ? `, first at ${active[0]!.atMs} ms` : ''}; ${unread.length} without an answer${unread.length ? ` (${unread[0]!.states.join(', ')})` : ''}`);
    // The reads cover the whole time, from before the launch until the checks ended, so a switch-on that
    // lasted longer than the longest gap plus one read (gaps are measured between the ends of reads)
    // would have been seen. A shorter one could slip between reads: at launch MiniDJ would take hold at
    // once, and the next routing tick could let go again 0.1 to 0.3 s later. That the cable is never
    // switched on while access is denied is pinned by the routing unit tests; a tighter bound here would
    // only make the test flaky on a slow runner.
    expect(reads.length).toBeGreaterThanOrEqual(10);
    expect(reads[0]!.atMs).toBeLessThanOrEqual(launchAt);
    expect(reads.at(-1)!.atMs).toBeGreaterThan(checksEndAt - 500);
    expect(longest).toBeLessThan(500);
    expect(active).toEqual([]);
    expect(unread).toEqual([]);
    say(`Scream over the same time: ${scream.results.map((r) => `${r.toneDb.toFixed(1)} dB (ending ${r.endMs} ms)`).join(', ')}`);
    expect(scream.results.length).toBeGreaterThanOrEqual(3);
    expect(scream.results.filter((r) => !(r.toneDb > -45))).toEqual([]);
    const onAt = Date.now(); setDesktopApps('Allow');
    await expect.poll(async () => (await routingNow(app)).holding, { timeout: 10000 }).toBe(true);
    say(`switched on: holding by ${Date.now() - onAt} ms`);
    expect(cableState()).toBe('active');
    // And it records from the cable now.
    await expect.poll(async () => { const e = await engineNow(app); return e && `${e.input.status} ${e.input.label}`; }, { timeout: 15000 }).toMatch(/^(ok|silent) .*CABLE Output/);
    const exited = app.waitForExit(); await app.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
    expect(cableState()).toBe('disabled');
    h = null; await app.close();
  } finally {
    for (const b of background) await b.stop();
    mic.restore();
    tone?.kill();
    await closeLeftOpen(h);
    if (cableOnHere) run('audio', 'cable', 'off');
  }
});

// The same switch turned off while the app holds the cable with a routed tone playing through it.
// Windows may go on giving the app silence, so the app has to notice from its own answer: it must let
// go and the tone be back on the speakers within the anti-goal's five seconds, and once the switch is
// on again it must take hold again by itself. MiniDJ is muted meanwhile, so that whatever Scream plays
// comes straight from the tone: while the tone goes through MiniDJ, Scream is silent.
test('with the microphone blocked while the app holds the cable, the app lets go at once and takes hold again when allowed', async () => {
  test.skip(leg !== 'fresh', 'one managed leg only');
  test.setTimeout(180000);
  const mic = micSwitchesNow();
  const tone = spawn(helper, ['test', 'tone', '--hz', '440', '--seconds', '170'], { windowsHide: true });
  const listening: ReturnType<typeof listenOnScream>[] = [];
  let h: AppHandle | null = null;
  try {
    mic.takeOver('Allow');
    say(`test tone started: ${await toneStarted(tone)}`);
    expect(onScream(440)).toBeGreaterThan(-45);
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } });
    const app = h;
    await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok'); await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
    expect((await routingNow(app)).holding).toBe(true);
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScream(440)).toBeLessThan(-70);

    const offAt = Date.now(); setDesktopApps('Deny');
    const off = listenOnScream(offAt); listening.push(off);
    await expect.poll(async () => (await routingNow(app)).problem, { timeout: 5000 }).toBe('mic-blocked');
    const blockedMs = Date.now() - offAt;
    await expect.poll(() => cableEndpoints().every((e) => e.endsWith(': disabled')), { timeout: 5000 }).toBe(true);
    const cableOffMs = Date.now() - offAt;
    const backMs = await off.first((db) => db > -45, 5000);
    await off.stop();
    say(`switched off: the problem read mic-blocked by ${blockedMs} ms and every cable endpoint off by ${cableOffMs} ms; the tone was first heard on Scream in the recording that ended at ${backMs ?? '(none)'} ms`);
    expect(blockedMs).toBeLessThan(5000); expect(cableOffMs).toBeLessThan(5000);
    expect(backMs).not.toBeNull(); expect(backMs!).toBeLessThan(5000);
    expectEveryEndpoint('disabled');
    expect((await routingNow(app)).holding).toBe(false);
    // What the HUD says about it.
    await expect.poll(() => hudStatus(app), { timeout: 5000 }).toBe('MIC BLOCKED');

    const onAt = Date.now(); setDesktopApps('Allow');
    const on = listenOnScream(onAt); listening.push(on);
    await expect.poll(async () => (await routingNow(app)).holding, { timeout: 10000 }).toBe(true);
    const holdMs = Date.now() - onAt;
    await expect.poll(() => cableEndpoints().every((e) => e.endsWith(': active')), { timeout: 10000 }).toBe(true);
    const cableOnMs = Date.now() - onAt;
    // Silent on Scream again: the tone goes through the cable into MiniDJ, which is muted.
    const throughMs = await on.first((db) => db < -70, 10000);
    await on.stop();
    say(`switched on: holding by ${holdMs} ms and every cable endpoint on by ${cableOnMs} ms; Scream was first silent (the tone through MiniDJ) in the recording that ended at ${throughMs ?? '(none)'} ms`);
    expect(throughMs).not.toBeNull(); expect(throughMs!).toBeLessThan(10000);
    expect(holdMs).toBeLessThan(10000); expect(cableOnMs).toBeLessThan(10000);
    // Unmuted, the tone is heard through MiniDJ.
    await app.dispatch({ id: 'music_mute', phase: 'down' });
    await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
    await expect.poll(() => onScream(440)).toBeGreaterThan(-45);
    const exited = app.waitForExit(); await app.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
    expect(cableState()).toBe('disabled');
    h = null; await app.close();
  } finally {
    for (const l of listening) await l.stop();
    mic.restore();
    tone.kill();
    await closeLeftOpen(h);
  }
});
