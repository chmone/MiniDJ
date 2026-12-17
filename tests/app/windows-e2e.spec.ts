// The installed app on a throwaway Windows machine: run by the `e2e` job of .github/workflows/windows.yml
// through playwright.e2e.config.ts, after MiniDJ Setup was run with /S. Everywhere else it skips itself,
// and the default app suite (playwright.config.ts) leaves it out.
//
// The job sets:
//   MINIDJ_E2E_EXE       the installed MiniDJ.exe
//   MINIDJ_E2E_CABLE     the leg: fresh (Setup installed the cable), preinstalled (a cable was there and
//                        a yes is on record), declined (a cable was there and nothing is on record)
//   MINIDJ_E2E_DEFAULTS  a JSON file with the default playback and recording devices from before Setup
//   MINIDJ_ROUTED_APPS   minidj-helper.exe, so the helper's test tone stands in for Spotify (the
//                        remembered-default test routes a copy of the helper under a name of its own)
//   MINIDJ_INPUT_MATCH   CABLE Output
//   MINIDJ_E2E_HELPER    the helper built in the job, outside the install folder (an upgrade or an
//                        uninstall replaces or removes the installed one)
//   MINIDJ_E2E_SETUP     the installer, for the upgrade with MiniDJ running
//   MINIDJ_E2E_NEXT      the next version's installer and its latest.yml (the job's MiniDJ-Setup-next
//                        artifact), which the tests serve from this machine as a local copy of a release
//   MINIDJ_E2E_STEP      upgrade or uninstall: the job step that runs that test with MiniDJ running;
//                        update: the job step that runs the update from a local feed; in the main run,
//                        unset, those tests skip themselves
//
// The helper's test commands (`test tone`, `test listen`, … `test freeze`) run only in a test run: each helper this
// spec runs with one of them gets MINIDJ_TEST=1 (helperEnv), and no other helper does. MiniDJ itself is started in
// test mode by tests/support/launch.ts, and passes that on to the helpers it starts.
import { chromium, expect, test, type Browser, type Page } from '@playwright/test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { STAGING_ID_SENT } from '../../src/main/update/loadUpdater';
import type { UpdateState } from '../../src/main/update/updateService';
import type { ExposedEngineBridge } from '../../src/preload/engine';
import type { AppState, EngineState } from '../../src/shared/state';
import type { LiveState } from '../../src/shared/stream';
import { latestVersion, serveFolder, type Feed } from '../support/feedServer';
import { firstHeard, longestSilence, loudestBetween, quietestBetween, type GapRecording } from '../support/gaps';
import { guideCutOff } from '../support/guideFit';
import { launchApp, type AppHandle } from '../support/launch';
import { toneDb } from '../support/measure';
import { removeDir } from '../support/removeDir';
import { killedMiniDJ, type TaskkillResult } from '../support/taskkill';
import { readWav } from '../support/wav';

const exe = process.env.MINIDJ_E2E_EXE!;
const leg = process.env.MINIDJ_E2E_CABLE as 'fresh' | 'preinstalled' | 'declined' | undefined;
const managed = leg === 'fresh' || leg === 'preinstalled';
const helper = exe ? join(dirname(exe), 'resources', 'bin', 'minidj-helper.exe') : '';
/** The helper built in the job: outside the install folder, so it outlives an upgrade and an uninstall. */
const jobHelper = process.env.MINIDJ_E2E_HELPER || helper;
const step = process.env.MINIDJ_E2E_STEP as 'upgrade' | 'uninstall' | 'update' | undefined;
const cableDir = exe ? join(dirname(exe), 'resources', 'vbcable') : '';
const CABLE = 'VB-Audio Virtual Cable';
const RECORD_KEY = 'HKCU\\Software\\MiniDJ';
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const shortcut = () => join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Restore normal sound (MiniDJ).lnk');

const clip = (text: string, n = 400) => (text.length > n ? `${text.slice(0, n)}…` : text);
const at = (() => { const t0 = Date.now(); return () => `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s`; })();
const say = (text: string) => console.log(`[${at()}] ${text}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The environment a helper runs `a` with. The helper's `test` commands (a tone, a recording, the key witness, synthetic
 * key presses, a freeze) run only in a test run, so a helper given one of them, and only such a helper, gets
 * MINIDJ_TEST=1; every other command runs without it. With `testRun` false a `test` command runs without it too, to show
 * that it is refused.
 */
function helperEnv(a: readonly string[], testRun = a[0] === 'test'): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.MINIDJ_TEST;
  if (testRun) env.MINIDJ_TEST = '1';
  return env;
}
/** Starts a helper (the installed one, the job's, or a copy of it under another name) with `a`, in the environment `helperEnv` gives. */
const spawnHelper = (exe: string, a: string[]): ChildProcess => spawn(exe, a, { windowsHide: true, env: helperEnv(a) });

/**
 * Runs the installed helper (or `exe`): its exit code and the last JSON line it printed (null when it printed none).
 * `testRun` false runs a `test` command outside a test run (see helperEnv).
 */
function runHelper(a: string[], exe = helper, o: { testRun?: boolean } = {}): { status: number | null; json: any } {
  const r = spawnSync(exe, a, { encoding: 'utf8', timeout: 30000, windowsHide: true, env: helperEnv(a, o.testRun) });
  const lines = (r.stdout ?? '').trim().split('\n').filter((l) => l.trim());
  say(`${exe === helper ? 'helper' : exe === jobHelper ? "the job's helper" : basename(exe)} ${a.join(' ')} -> ${r.error ? `could not run (${r.error.message})` : `exit ${r.status}`}: ${clip(lines.at(-1) ?? '(no output)')}`);
  if (lines.length === 0) return { status: r.status, json: null };
  return { status: r.status, json: JSON.parse(lines.at(-1)!) };
}

/** As runHelper, without blocking the test while the helper runs, and printing nothing; `exe` is the helper to run. */
function runHelperAsync(a: string[], timeoutMs = 30000, exe = helper): Promise<{ status: number | null; json: any }> {
  return new Promise((resolve) => {
    const child = spawnHelper(exe, a);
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
/** As `run`, with the job's helper. */
function runJob(...a: string[]) {
  const r = runHelper(a, jobHelper);
  if (r.json === null) throw new Error(`the job's helper ${a.join(' ')} printed nothing (exit ${r.status})`);
  return r.json;
}
const onScream = (hz: number) => run('test', 'listen', '--loopback', 'Scream', '--hz', String(hz), '--seconds', '2').toneDb as number;
// What MiniDJ plays on Scream is checked by its overall level, not at exactly 440 Hz: MiniDJ's output follows the
// cable's clock, which on the runner can differ from Scream's by a few tenths of a percent, so the tone it plays is
// not exactly at 440 Hz; its level is what shows it plays.
const onScreamLevel = () => run('test', 'listen', '--loopback', 'Scream', '--hz', '440', '--seconds', '2').rmsDb as number;
const cableState = () => run('audio', 'cable', 'status').render?.state as string | undefined;
/** As onScream and cableState, with the job's helper. */
const onScreamJob = (hz: number) => runJob('test', 'listen', '--loopback', 'Scream', '--hz', String(hz), '--seconds', '2').toneDb as number;
const onScreamLevelJob = () => runJob('test', 'listen', '--loopback', 'Scream', '--hz', '440', '--seconds', '2').rmsDb as number;
const cableStateJob = () => runJob('audio', 'cable', 'status').render?.state as string | undefined;
/**
 * Prints, with the job's helper, every sound session Windows lists for the program `exeName`: its process,
 * the device it is on and whether it is active. For finding out why a routed app is or is not moved.
 */
function printSessions(label: string, exeName: string): void {
  const r = runHelper(['audio', 'sessions'], jobHelper);
  const mine = ((r.json?.sessions ?? []) as SessionRow[]).filter((x) => x.exe.toLowerCase() === exeName.toLowerCase());
  say(`sessions of ${exeName} ${label}: ${mine.length ? mine.map((x) => `[${x.pid}] ${x.device}${x.active ? ' (active)' : ' (inactive)'}`).join('; ') : 'none'}`);
}
interface SessionRow { pid: number; exe: string; device: string; deviceId: string; active: boolean }
/**
 * Awaits `poll` (the wait for the routed tone), then prints the sessions of `exeName` under `label`; if
 * the poll fails, prints them under `label` with "(the tone was not heard)" and fails with the poll's
 * error. Whatever `poll` times is so timed before the listing.
 */
async function printSessionsAfter(label: string, exeName: string, poll: () => Promise<void>): Promise<void> {
  try {
    await poll();
  } catch (e) {
    printSessions(`${label} (the tone was not heard)`, exeName);
    throw e;
  }
  printSessions(label, exeName);
}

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

/**
 * The process ids of the guards watching `beatFile`: the helper's processes whose command line has
 * `guard watch`, `--foreground` (the detached copy, which does the watching) and the beat file,
 * compared without regard to case, as Windows has them.
 */
function guardsWatching(beatFile: string): number[] {
  const text = powershell(`helper processes (for the guards watching ${beatFile})`, "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Filter \"Name = 'minidj-helper.exe'\" | ForEach-Object { \"$($_.ProcessId) $($_.CommandLine)\" }");
  const wanted = ['guard watch', '--foreground', beatFile.toLowerCase()];
  return text.split(/\r?\n/).flatMap((line) => {
    const m = /^(\d+) (.*)$/.exec(line.trim());
    const command = m?.[2]?.toLowerCase() ?? '';
    return m && wanted.every((w) => command.includes(w)) ? [Number(m[1])] : [];
  });
}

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
 * `exe` is the helper that listens (the installed one unless said otherwise).
 */
function listenOnScream(t0: number, exe = helper) {
  const results: { endMs: number; toneDb: number }[] = [];
  let stopped = false;
  const loop = (async () => {
    while (!stopped) {
      const r = await runHelperAsync(['test', 'listen', '--loopback', 'Scream', '--hz', '440', '--seconds', '2'], 30000, exe);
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
 * after `t0`). A read that gave no answer records that instead of a state. `exe` is the helper that reads.
 */
function sampleCable(t0: number, exe = helper) {
  const samples: { atMs: number; states: string[] }[] = [];
  let stopped = false;
  const loop = (async () => {
    while (!stopped) {
      const r = await runHelperAsync(['audio', 'cable', 'status'], 30000, exe);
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
/** Keypad 3, likewise (not Page Down). */
const isKp3 = (e: WitnessEvent) => e.scan === 0x51 && (e.flags & 1) === 0;
/** Keypad * (not Print Screen, the extended key that shares its scan code) and keypad / (the extended one). */
const isKpMul = (e: WitnessEvent) => e.scan === 0x37 && (e.flags & 1) === 0;
const isKpDiv = (e: WitnessEvent) => e.scan === 0x35 && (e.flags & 1) === 1;
/** Keypad 8 and 4 (not the arrows that share their scan codes), and keypad Enter (the extended Enter). */
const isKp8 = (e: WitnessEvent) => e.scan === 0x48 && (e.flags & 1) === 0;
const isKp4 = (e: WitnessEvent) => e.scan === 0x4b && (e.flags & 1) === 0;
const isKpEnter = (e: WitnessEvent) => e.scan === 0x1c && (e.flags & 1) === 1;
/** F13, and the navigation Home key: the extended one, not keypad 7 with Num Lock off, which shares its virtual key. */
const isF13 = (e: WitnessEvent) => e.vk === 0x7c;
const isHome = (e: WitnessEvent) => e.vk === 0x24 && (e.flags & 1) === 1;
const keysText = (events: WitnessEvent[]) => events.map((e) => `vk 0x${e.vk.toString(16)} scan 0x${e.scan.toString(16)}${e.flags & 0x80 ? ' up' : ' down'}${e.flags & 1 ? ' ext' : ''}`).join(', ') || 'nothing';

/**
 * The helper's `test witness`, for `seconds`: a keyboard hook of its own that passes every key event on
 * and prints it. Windows asks the newest hook first, so a hook installed after the witness sees every
 * key before it, and a key that hook keeps never reaches the witness, nor any window.
 */
function startWitness(seconds: number) {
  const child = spawnHelper(helper, ['test', 'witness', '--seconds', String(seconds)]);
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
  expectMachineAsAfterSetup();
});

/**
 * What any Setup leaves for the leg (the first install, the upgrade, an update): the cable, Scream the default, the
 * markers, the record, the sign-in check, the shortcut and the defaults from before Setup.
 */
function expectMachineAsAfterSetup(): void {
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
}

test('a routed app plays through MiniDJ', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable (the declined test covers what the app does then)');
  test.setTimeout(150000);
  const tone = spawnHelper(helper, ['test', 'tone', '--hz', '440', '--seconds', '120']);
  let h: AppHandle | null = null;
  try {
    say(`test tone started: ${await toneStarted(tone)}`);
    expect(onScream(440)).toBeGreaterThan(-45);
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } });
    const app = h;
    await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok'); await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
    expect(run('audio', 'cable', 'status').render.state).toBe('active');
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScream(440)).toBeLessThan(-70); await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamLevel()).toBeGreaterThan(-30);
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

/** The routed tone player of the test below: a copy of the job's helper under a name of its own. */
const TONE_EXE = 'minidj-e2e-tone.exe';
/** The routed player of the crash test below, likewise. */
const CRASH_EXE = 'minidj-e2e-crash.exe';
/** The routed player of the sleep test below, likewise. */
const SLEEP_EXE = 'minidj-e2e-sleep.exe';
/** The longest silence the routed app may have on the speakers when MiniDJ starts after a crash. */
const CRASH_SILENCE_LIMIT_MS = 3000;
/** A copy of the job's helper under the name `name`, in a folder of its own; returns its path. */
function playerCopy(name: string): string {
  const dir = join(tmpdir(), name.replace(/\.exe$/, ''));
  mkdirSync(dir, { recursive: true });
  const copy = join(dir, name);
  copyFileSync(jobHelper, copy);
  return copy;
}
function tonePlayerCopy(): string { return playerCopy(TONE_EXE); }

// The final review, C1: switched on, a cable that Windows remembers as the default playback device is
// the default again, and MiniDJ's engine plays on the default device: it would play into the cable and
// record itself while the speakers stayed silent. MiniDJ must have the default back on Scream before it
// routes anything. The machine is set up with the job's helper: CABLE Input made the default, then the
// cable switched off (Windows remembers it, and a switched-off device is never a default).
//
// The routed app is a program of its own, as Spotify is. What run 30 showed: with the installed
// helper's own tone routed, that helper (the one MiniDJ and this test read the defaults with) reported
// CABLE Input as the default while MiniDJ's engine played on Scream. Windows' per-app output setting
// applies to every process of the routed program, so the routed program must not be MiniDJ's helper.
// The routed player's own view is printed beside MiniDJ's. MiniDJ's log must show the default it
// moved back from the cable: without that line, nothing here would tell a remembered default put
// right from one that never came back.
test('a cable remembered as the default is not left the default: Scream is the default once MiniDJ holds, and the tone plays through MiniDJ', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable');
  test.setTimeout(150000);
  let tone: ChildProcess | null = null;
  let h: AppHandle | null = null;
  try {
    const tonePlayer = tonePlayerCopy();
    runJob('audio', 'cable', 'on'); await expect.poll(cableStateJob, { timeout: 15000 }).toBe('active');
    expect(runHelper(['audio', 'default-set', '--match', 'CABLE Input'], jobHelper).status).toBe(0);
    const set = defaultsNow(); say(`the default playback device, made so: ${set.renderName}`);
    expect(set.renderName).toContain('CABLE Input');
    runJob('audio', 'cable', 'off'); await expect.poll(cableStateJob, { timeout: 15000 }).toBe('disabled');
    const off = defaultsNow(); say(`with the cable off, the default playback device: ${off.renderName}`);
    expect(off.renderName).toContain('Scream');
    tone = spawnHelper(tonePlayer, ['test', 'tone', '--hz', '440', '--seconds', '120']);
    say(`test tone (${tonePlayer}) started: ${await toneStarted(tone)}`);
    expect(onScream(440)).toBeGreaterThan(-45);
    const launchedAt = Date.now();
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: TONE_EXE, MINIDJ_INPUT_MATCH: 'CABLE Output' } });
    const app = h;
    await expect.poll(async () => (await routingNow(app)).holding, { timeout: 30000 }).toBe(true);
    const heldAt = Date.now();
    const held = defaultsNow(); say(`MiniDJ held the cable ${heldAt - launchedAt} ms after the launch began; the default playback device then: ${held.renderName}`);
    // Windows can make the cable the default again just after MiniDJ's check as it takes hold; MiniDJ checks the
    // defaults again every 2 s (ROUTE_POLL_MS) and moves it back. So Scream must be the default within 5 s: that 2 s and 2 s more.
    let screamAt: number | null = held.renderName?.includes('Scream') ? heldAt : null;
    await expect.poll(() => {
      const name = (run('audio', 'devices') as { render: Device[] }).render.find((e) => e.default)?.name ?? null;
      if (screamAt === null && name?.includes('Scream')) screamAt = Date.now();
      return name;
    }, { timeout: 5000, message: 'Scream is the default playback device within 5 s of MiniDJ holding the cable' }).toContain('Scream');
    say(`the default playback device was Scream ${screamAt === null ? '(time not seen)' : `${screamAt - heldAt} ms`} after MiniDJ held the cable`);
    await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok');
    printSessions('when MiniDJ held the cable', TONE_EXE);
    await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
    printSessions('after the probe', TONE_EXE);
    // Through MiniDJ, and played on Scream: muted, Scream is silent; unmuted, the tone is on Scream again.
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScream(440)).toBeLessThan(-70);
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamLevel()).toBeGreaterThan(-30);
    const after = defaultsNow(); say(`at the end, the default playback device: ${after.renderName}`);
    const routed = runHelper(['audio', 'devices'], tonePlayer).json as { render: Device[] } | null;
    say(`the routed tone player is told the default playback device is ${routed?.render.find((e) => e.default)?.name ?? '(none)'}; MiniDJ's helper reads ${after.renderName}`);
    expect(after.renderName).toContain('Scream');
    const exited = app.waitForExit(); await app.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
    expect(cableState()).toBe('disabled');
    const logFile = join(app.userData, 'minidj.log');
    const log = existsSync(logFile) ? readFileSync(logFile, 'utf8') : '';
    say(`MiniDJ's log (${logFile}):\n${log.trim() || '(none)'}`);
    expect(log, 'MiniDJ moved the remembered default back from the cable').toMatch(/Routing: the cable had become a default device \(render\./);
    h = null; await app.close();
  } finally {
    await closeLeftOpen(h);
    tone?.kill();
    // Scream is the remembered default again for the tests that follow, whatever happened here.
    runHelper(['audio', 'default-set', '--match', 'Scream'], jobHelper);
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
  const tone = spawnHelper(helper, ['test', 'tone', '--hz', '440', '--seconds', '120']);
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
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScream(440)).toBeLessThan(-70); await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamLevel()).toBeGreaterThan(-30);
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
    expect(kill.error).toBeUndefined(); expect(killedMiniDJ(kill), 'taskkill ended MiniDJ itself').toBe(true);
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

/** How much of a 20 ms-window recording of Scream must cover a measured stretch: all of it but one window. */
const coversStretch = (r: GapRecording, ms: number) => Math.round(ms / r.windowMs) - 1;
/**
 * The windows above -45 dB that start in [stoppedAt + fromMs, stoppedAt + toMs) of a silent stretch, with the loudest
 * level left once the `allowed` loudest are set aside (-Infinity when none is left). The runner's Windows audio sends
 * stray fragments of 1.5 to 3 ms of tone (about -33 to -37 dB) into the cable, so up to 2 windows may be above -45 dB;
 * a tone that plays on is above it in every window, and fails the count and the loudest of the rest.
 */
function strayWindows(r: GapRecording, stoppedAt: number, fromMs: number, toMs: number, allowed = 2): { count: number; restDb: number; list: string } {
  const loud: { afterMs: number; db: number }[] = [];
  const levels: number[] = [];
  r.toneDb.forEach((level, i) => {
    const startMs = r.startedAtMs + i * r.windowMs;
    if (startMs < stoppedAt + fromMs || startMs >= stoppedAt + toMs) return;
    const db = typeof level === 'number' && !Number.isNaN(level) ? level : -Infinity;
    levels.push(db);
    if (db > -45) loud.push({ afterMs: startMs - stoppedAt, db });
  });
  levels.sort((a, b) => b - a);
  return { count: loud.length, restDb: levels[allowed] ?? -Infinity, list: loud.map((w) => `${w.afterMs} ms ${w.db.toFixed(1)} dB`).join(', ') || 'none' };
}
/** How long the look-ahead test's tones A and B play before they end on their own, in seconds. */
const LA_TONE_A_S = 45, LA_TONE_B_S = 30;
/** When `child` exits, by this test's clock. Call it as soon as the child is spawned, so that no exit is missed. */
function exitTime(child: ChildProcess): Promise<number> {
  return new Promise((resolve) => child.once('exit', () => resolve(Date.now())));
}
/**
 * Waits for a tone spawned at `spawnedAt` with `--seconds seconds` to end on its own, for up to 5 s past its expected
 * end (`spawnedAt` plus `seconds`). Returns when its process ended, or null when it had not.
 */
async function toneEndedOnItsOwn(label: string, tone: ChildProcess, ended: Promise<number>, spawnedAt: number, seconds: number): Promise<number | null> {
  const expectedEnd = spawnedAt + seconds * 1000;
  const at = await Promise.race([ended, sleep(Math.max(0, expectedEnd + 5000 - Date.now())).then(() => null)]);
  say(`${label} ${at === null ? `had not ended 5 s after its expected end (${seconds} s after it was spawned)` : `ended on its own ${at - spawnedAt} ms after it was spawned (expected ${seconds * 1000} ms); exit code ${tone.exitCode}`}`);
  return at;
}
/** Sleeps until `recordAt`, once sure that what had to come first, done by `readyAt`, left at least 2 s before it. */
async function sleepUntilRecording(label: string, readyAt: number, recordAt: number): Promise<void> {
  say(`${label}: ready ${recordAt - readyAt} ms before its recording starts`);
  expect(recordAt - readyAt, `${label}: what comes before the recording must be done at least 2000 ms before it starts (3 s before the tone ends on its own); the tone is too short for this runner`).toBeGreaterThanOrEqual(2000);
  await sleep(Math.max(0, recordAt - Date.now()));
}
// Look-ahead, on the real cable and speakers: switched on, MiniDJ plays the routed tone 2 bars late (a steady tone has no
// tempo, so 2 bars are 8 beats of 0.5 s, 4 s), so a tone that stops is still heard on Scream for 4 s; switched off and
// caught up, it stops at once. Each tone ends on its own: `test tone --seconds N` closes its stream at its deadline. A
// tone stopped with kill() left a 1.5 to 3 ms piece of its render buffer that Windows played into the cable 0.1 to 3 s
// later (run #116), and the silence checks heard it. Scream is recorded in 20 ms windows for 14 s from 3 s before the
// tone's expected end (when it was spawned, plus N s), and the stop is when its process ended: its stream closes just
// before that. Each phase's earlier steps must be done at least 2 s before its recording starts, or the test fails
// saying so. Each check keeps 2 s from the 4 s end: heard from 0.5 s to 2 s after the stop, silent from 6 s after it
// (with look-ahead off, from 2 s after it). What plays in the heard stretch left the cable 2 to 3.5 s before the stop,
// so it is the tone, and the stretch ends 2 s before the earliest end of the delayed tone. "Still heard after the stop":
// the silence begins no sooner than 2 s after it, which a build without the delay, or with a short one, fails. Each
// stretch must be covered by the recording, all of it but one window, so that none could pass on a recording that missed
// it; the heard stretch must be heard in at least 90 % of its windows, so that a loopback dropout or two cannot fail it.
// A 20 ms window is far wider than the few tenths of a percent by which MiniDJ's tone can be off 440 Hz on the runner
// (see onScreamLevel), so the windows measure MiniDJ's tone at 440 Hz.
test('look-ahead on: a routed tone that stops plays on through MiniDJ for 2 bars (4 s without a tempo), then stops; off, it stops at once', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable');
  test.setTimeout(150000);
  const aSpawnedAt = Date.now();
  const toneA = spawnHelper(helper, ['test', 'tone', '--hz', '440', '--seconds', String(LA_TONE_A_S)]);
  const aEnded = exitTime(toneA);
  let toneB: ChildProcess | null = null;
  let h: AppHandle | null = null;
  try {
    say(`tone A started: ${await toneStarted(toneA)}`);
    expect(onScream(440)).toBeGreaterThan(-45);
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } });
    const app = h;
    await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok'); await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
    const lookAheadNow = async (label: string) => {
      const e = await app.engineState();
      say(`${label}: look-ahead ${JSON.stringify(e?.lookAhead && { bars: e.lookAhead.bars, frames: e.lookAhead.frames, grid: e.lookAhead.grid !== null })}; tape ${JSON.stringify(e?.tape && { mode: e.tape.mode, behindMs: e.tape.behindMs })}`);
      return e;
    };
    expect((await lookAheadNow('before switching on'))?.lookAhead?.bars ?? 0).toBe(0);

    // On: 2 bars, 4 s behind; then at least 5 s more, so that all 4 s behind are tone.
    await app.main('__minidj.bus.command({ cmd: "setLookAhead", on: true })');
    await expect.poll(async () => (await app.engineState())?.tape?.behindMs, { timeout: 10000 }).toBe(4000);
    const behindAt = Date.now();
    expect((await lookAheadNow('switched on'))?.lookAhead?.bars).toBe(2);
    await sleepUntilRecording('tone A', Math.max(behindAt + 5000, Date.now()), aSpawnedAt + LA_TONE_A_S * 1000 - 3000);
    expect(toneA.exitCode, 'tone A is still playing when its recording starts').toBeNull();
    const recording = runHelperAsync(['test', 'gaps', '--loopback', 'Scream', '--hz', '440', '--seconds', '14', '--window-ms', '20'], 60000, jobHelper);
    const aEndedAt = await toneEndedOnItsOwn('tone A', toneA, aEnded, aSpawnedAt, LA_TONE_A_S);
    expect(aEndedAt).not.toBeNull(); expect(toneA.exitCode).toBe(0);
    const stoppedAt = aEndedAt!;
    const r = await recording; expect(r.status).toBe(0);
    const rec = r.json as GapRecording;
    const heardFrom = stoppedAt + 500, heardTo = stoppedAt + 2000;
    // Heard in at least 90 % of the stretch's windows: the quietest tenth is left out.
    const heardQuietAllowed = Math.floor(Math.round((heardTo - heardFrom) / rec.windowMs) / 10);
    const heard = quietestBetween(rec, heardFrom, heardTo, heardQuietAllowed);
    const silent = loudestBetween(rec, stoppedAt + 6000, stoppedAt + 9000);
    const stray = strayWindows(rec, stoppedAt, 6000, 9000);
    const tail = longestSilence(rec, { fromMs: stoppedAt });
    say(`look-ahead on, Scream from 3 s to 5.5 s after tone A stopped (20 ms windows, dB): ${levelsBetween(rec, stoppedAt + 3000, stoppedAt + 5500)}`);
    say(`look-ahead on: the recording began ${stoppedAt - rec.startedAtMs} ms before the stop (tone A ended on its own); heard from 500 to 2000 ms after the stop: quietest leaving out ${heardQuietAllowed} ${heard.db.toFixed(1)} dB over ${heard.windows} windows; 6 to 9 s after: loudest ${silent.db.toFixed(1)} dB over ${silent.windows} windows; the tone played on for ${tail === null ? '(no silence after the stop)' : `${tail.startMs - stoppedAt} ms after the stop (when its process ended), then ${tail.lengthMs} ms of silence${tail.heardAgain ? ', then heard again' : ' to the end of the recording'}`}`);
    expect(heard.windows).toBeGreaterThanOrEqual(coversStretch(rec, heardTo - heardFrom)); expect(heard.db).toBeGreaterThan(-45);
    // The silence after the stop begins no sooner than 2 s after the process ended.
    expect(tail).not.toBeNull(); expect(tail!.startMs - stoppedAt).toBeGreaterThanOrEqual(2000);
    expect(silent.windows).toBeGreaterThanOrEqual(coversStretch(rec, 3000));
    say(`look-ahead on, windows above -45 dB 6 to 9 s after the stop: ${stray.count} (${stray.list}); loudest leaving out 2: ${stray.restDb.toFixed(1)} dB`);
    expect(stray.count).toBeLessThanOrEqual(2); expect(stray.restDb).toBeLessThanOrEqual(-45);

    // Off, and caught up: a tone that stops is gone at once.
    await app.main('__minidj.bus.command({ cmd: "setLookAhead", on: false })');
    await app.dispatch({ id: 'catch_up', phase: 'down' }); await app.dispatch({ id: 'catch_up', phase: 'up' });
    await expect.poll(async () => (await app.engineState())?.tape?.mode, { timeout: 5000 }).toBe('live');
    expect((await lookAheadNow('switched off and caught up'))?.lookAhead?.bars ?? 0).toBe(0);
    const bSpawnedAt = Date.now();
    const b = spawnHelper(helper, ['test', 'tone', '--hz', '440', '--seconds', String(LA_TONE_B_S)]); toneB = b;
    const bEnded = exitTime(b);
    say(`tone B started: ${await toneStarted(b)}`);
    await expect.poll(() => probe440(app), { timeout: 30000 }).toBeGreaterThan(-45);
    // Scream plays it, so that the silence measured below could have failed.
    await expect.poll(() => onScreamLevelJob()).toBeGreaterThan(-30);
    await sleepUntilRecording('tone B', Date.now(), bSpawnedAt + LA_TONE_B_S * 1000 - 3000);
    expect(b.exitCode, 'tone B is still playing when its recording starts').toBeNull();
    const recording2 = runHelperAsync(['test', 'gaps', '--loopback', 'Scream', '--hz', '440', '--seconds', '14', '--window-ms', '20'], 60000, jobHelper);
    const bEndedAt = await toneEndedOnItsOwn('tone B', b, bEnded, bSpawnedAt, LA_TONE_B_S);
    expect(bEndedAt).not.toBeNull(); expect(b.exitCode).toBe(0);
    const stoppedAt2 = bEndedAt!;
    const r2 = await recording2; expect(r2.status).toBe(0);
    const rec2 = r2.json as GapRecording;
    const before2 = loudestBetween(rec2, rec2.startedAtMs, stoppedAt2);
    const silent2 = loudestBetween(rec2, stoppedAt2 + 2000, stoppedAt2 + 9000);
    const stray2 = strayWindows(rec2, stoppedAt2, 2000, 9000);
    const tail2 = longestSilence(rec2, { fromMs: rec2.startedAtMs });
    say(`look-ahead off, Scream from 0.3 s before tone B stopped to 1 s after (20 ms windows, dB): ${levelsBetween(rec2, stoppedAt2 - 300, stoppedAt2 + 1000)}`);
    say(`look-ahead off: the recording began ${stoppedAt2 - rec2.startedAtMs} ms before the stop (tone B ended on its own); before the stop: loudest ${before2.db.toFixed(1)} dB over ${before2.windows} windows; 2 to 9 s after: loudest ${silent2.db.toFixed(1)} dB over ${silent2.windows} windows; the tone played on for ${tail2 === null ? '(no silence)' : `${tail2.startMs - stoppedAt2} ms after the stop`}`);
    expect(silent2.windows).toBeGreaterThanOrEqual(coversStretch(rec2, 7000));
    say(`look-ahead off, windows above -45 dB 2 to 9 s after the stop: ${stray2.count} (${stray2.list}); loudest leaving out 2: ${stray2.restDb.toFixed(1)} dB`);
    expect(stray2.count).toBeLessThanOrEqual(2); expect(stray2.restDb).toBeLessThanOrEqual(-45);
    h = null; await app.close();
  } finally {
    await closeLeftOpen(h);
    toneA.kill();
    toneB?.kill();
  }
});

// The owner's follow-up: MiniDJ killed while it holds the cable leaves the routed app's route in Windows'
// memory. The next MiniDJ first clears that route, so switching the cable on does not move the app before
// MiniDJ listens; MiniDJ then routes the app once it hears the cable. This measures the silence the app
// then has on the speakers, in 20 ms windows, from a recording that starts before the new MiniDJ does. Its
// figure goes in docs/windows-proofs.md.
test('after MiniDJ is killed, the next MiniDJ takes the routed app back with only a short silence', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable');
  test.setTimeout(240000);
  const player = playerCopy(CRASH_EXE);
  const tone = spawnHelper(player, ['test', 'tone', '--hz', '440', '--seconds', '220']);
  const env = { MINIDJ_ROUTED_APPS: CRASH_EXE, MINIDJ_INPUT_MATCH: 'CABLE Output' };
  let first: AppHandle | null = null; let second: AppHandle | null = null;
  try {
    say(`test tone (${player}) started: ${await toneStarted(tone)}`);
    expect(onScreamJob(440)).toBeGreaterThan(-45);
    first = await launchApp({ executablePath: exe, env }); const a = first;
    await expect.poll(async () => (await engineNow(a))?.input.status, { timeout: 30000 }).toBe('ok');
    await expect.poll(() => probe440(a), { timeout: 15000 }).toBeGreaterThan(-45);
    await a.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamJob(440)).toBeLessThan(-70); await a.dispatch({ id: 'music_mute', phase: 'down' });
    const kill = spawnSync('taskkill', ['/F', '/T', '/IM', 'MiniDJ.exe'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    say(`taskkill /F /T /IM MiniDJ.exe: exit ${kill.status}`); expect(killedMiniDJ(kill), 'taskkill ended MiniDJ itself').toBe(true);
    await expect.poll(cableStateJob, { timeout: 5000 }).toBe('disabled');
    await expect.poll(() => onScreamJob(440), { timeout: 10000 }).toBeGreaterThan(-45);
    await a.waitForExit();
    // The measurement: a recording of Scream from before the new MiniDJ starts until well after it hears the tone.
    const recording = runHelperAsync(['test', 'gaps', '--loopback', 'Scream', '--hz', '440', '--seconds', '45', '--window-ms', '20'], 90000, jobHelper);
    await sleep(1500);
    const launchedAt = Date.now();
    second = await launchApp({ executablePath: exe, env }); const b = second;
    await expect.poll(async () => (await routingNow(b)).holding, { timeout: 30000 }).toBe(true);
    await printSessionsAfter('when the new MiniDJ heard the tone', CRASH_EXE, async () => {
      await expect.poll(() => probe440(b), { timeout: 30000 }).toBeGreaterThan(-45);
      say(`the new MiniDJ heard the tone ${Date.now() - launchedAt} ms after its launch began`);
    });
    const r = await recording;
    expect(r.status).toBe(0);
    const s = longestSilence(r.json as GapRecording, { fromMs: launchedAt });
    say(`the longest silence on Scream after the launch began: ${s ? `${s.lengthMs} ms, starting ${s.startMs - launchedAt} ms after it${s.heardAgain ? '' : ', and the tone was not heard again before the recording ended'}` : 'none'}`);
    expect(s?.heardAgain ?? true).toBe(true);
    expect(s?.lengthMs ?? 0).toBeLessThan(CRASH_SILENCE_LIMIT_MS);
    // Through MiniDJ: muted, Scream is silent.
    await b.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamJob(440)).toBeLessThan(-70);
    await b.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamLevelJob()).toBeGreaterThan(-30);
    const exited = b.waitForExit(); await b.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
    const logFile = join(b.userData, 'minidj.log');
    say(`the new MiniDJ's log:\n${existsSync(logFile) ? readFileSync(logFile, 'utf8').trim() : '(none)'}`);
    const log = existsSync(logFile) ? readFileSync(logFile, 'utf8') : '';
    const cleared = log.indexOf(`Routing: cleared the routes Windows remembers for ${CRASH_EXE} before switching the cable on`);
    expect(cleared, 'the new MiniDJ cleared the remembered route').toBeGreaterThanOrEqual(0);
    expect(log.indexOf('Routing: took hold of the cable', cleared)).toBeGreaterThan(cleared);
    second = null; await b.close();
  } finally {
    if (second) { const f = join(second.userData, 'minidj.log'); say(`the new MiniDJ's log, at the end:\n${existsSync(f) ? readFileSync(f, 'utf8').trim() : '(none)'}`); }
    await closeLeftOpen(second); await closeLeftOpen(first);
    // The player's route is not left in Windows' memory for the tests after this one.
    runHelper(['audio', 'route', 'clear', '--exe', CRASH_EXE], jobHelper);
    tone.kill();
  }
});

// The owner's follow-up: MiniDJ lets go when Windows goes to sleep, and takes hold again on wake. A runner
// cannot sleep, so Electron's own sleep and wake events are sent to the installed app; what MiniDJ then
// does with the cable, the routes and the guard is the real thing. Real sleep is on the owner's checklist.
test('Windows going to sleep lets go of the cable, and waking takes the routed app back', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable');
  test.setTimeout(180000);
  const player = playerCopy(SLEEP_EXE);
  const tone = spawnHelper(player, ['test', 'tone', '--hz', '440', '--seconds', '170']);
  let h: AppHandle | null = null;
  try {
    say(`test tone (${player}) started: ${await toneStarted(tone)}`);
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: SLEEP_EXE, MINIDJ_INPUT_MATCH: 'CABLE Output' } }); const app = h;
    await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok');
    await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamJob(440)).toBeLessThan(-70); await app.dispatch({ id: 'music_mute', phase: 'down' });
    const beatFile = join(app.userData, 'guard.beat'); const guards = guardsWatching(beatFile); say(`guards watching: ${guards.join(', ')}`); expect(guards).toHaveLength(1);
    const sleptAt = Date.now();
    await app.app.evaluate(({ powerMonitor }) => { powerMonitor.emit('suspend'); });
    await expect.poll(cableStateJob, { timeout: 5000 }).toBe('disabled'); const offMs = Date.now() - sleptAt;
    await expect.poll(() => onScreamJob(440), { timeout: 8000 }).toBeGreaterThan(-45); const backMs = Date.now() - sleptAt;
    say(`after the sleep event: the cable read off at ${offMs} ms, and the tone was heard on Scream in a recording that ended at ${backMs} ms`);
    expect(offMs).toBeLessThan(5000); expect(backMs).toBeLessThan(5000);
    await expect.poll(() => hudStatus(app), { timeout: 5000 }).toBe('STARTING');
    await sleep(3000); expect(cableStateJob()).toBe('disabled');
    expect(guardsWatching(beatFile)).toEqual(guards);
    const wokeAt = Date.now();
    await app.app.evaluate(({ powerMonitor }) => { powerMonitor.emit('resume'); });
    await expect.poll(async () => (await routingNow(app)).holding, { timeout: 15000 }).toBe(true); const holdMs = Date.now() - wokeAt;
    await printSessionsAfter('after the wake, when MiniDJ heard the tone', SLEEP_EXE, async () => {
      await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45); const heardMs = Date.now() - wokeAt;
      say(`after the wake event: MiniDJ held the cable at ${holdMs} ms and heard the tone at ${heardMs} ms`);
    });
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamJob(440)).toBeLessThan(-70);
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamLevelJob()).toBeGreaterThan(-30);
    const exited = app.waitForExit(); await app.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
    expect(cableState()).toBe('disabled');
    h = null; await app.close();
  } finally { await closeLeftOpen(h); tone.kill(); }
});

/**
 * The routed players of the three fail-open tests below: L ("late") plays first and is started again after MiniDJ has
 * gone; P ("playing") plays through MiniDJ when it goes. Copies of the job's helper under names no other test uses.
 */
const GONE = {
  quit: { late: 'minidj-e2e-quit-late.exe', playing: 'minidj-e2e-quit-playing.exe' },
  kill: { late: 'minidj-e2e-kill-late.exe', playing: 'minidj-e2e-kill-playing.exe' },
  freeze: { late: 'minidj-e2e-freeze-late.exe', playing: 'minidj-e2e-freeze-playing.exe' },
} as const;
/** How long the freeze test keeps MiniDJ frozen. */
const FREEZE_MS = 20000;
/** When P stops after MiniDJ went: past the five seconds in which it must be back, and for the freeze long before the thaw. L starts P_TO_L_MS after P's process has ended. */
const P_STOPS_AFTER_MS = { quit: 6000, kill: 6000, freeze: 8000 } as const;
/** From P's process ending to L's start: Scream must be silent over the second half of it. */
const P_TO_L_MS = 1000;
/** How early `test gaps` can place the first sound after a silence (the helper's READ_SLACK_SECONDS). */
const RECORDING_SLACK_MS = 50;
/**
 * The recording of Scream starts this long before MiniDJ goes. Scream must be shown silent over at least 25 windows
 * (0.5 s) before then, which leaves 2.5 s for the helper to open Scream and start counting.
 */
const RECORDING_LEAD_MS = 3000;
/** The recording's length: it ends about 16.5 s after MiniDJ went, some 2.3 s after L's five seconds end in the freeze test. */
const RECORDING_SECONDS = 19.5;
const FREEZE_REFUSED = 'test freeze runs only in a test run (MINIDJ_TEST=1)';
/** The devices of the active sound sessions of `exeName`, as the job's helper lists them. */
const activeDevices = (exeName: string) => ((runHelper(['audio', 'sessions'], jobHelper).json?.sessions ?? []) as SessionRow[])
  .filter((x) => x.exe.toLowerCase() === exeName.toLowerCase() && x.active).map((x) => x.device);

interface FrozenLine { frozen: number[]; threads: number; atMs: number }
interface ResumedLine { resumed: number[]; threads: number; atMs: number; ms: number }
/**
 * Freezes every MiniDJ.exe for `ms` with the job's helper (`test freeze`, like every test command, runs only in a test
 * run: spawnHelper sets MINIDJ_TEST=1 for it alone). `frozen` resolves with its first line, once every thread is suspended; `done` once it has resumed
 * them and ended. It is never killed: a killed freezer could not resume MiniDJ.
 */
function freezeMiniDJ(ms: number) {
  const child = spawnHelper(jobHelper, ['test', 'freeze', '--exe', 'MiniDJ.exe', '--ms', String(ms)]);
  let out = '';
  child.stdout?.setEncoding('utf8');
  const lines = () => out.split(/\r?\n/).filter((l) => l.trim()).map((l) => { try { return JSON.parse(l) as Record<string, unknown>; } catch { return { unreadable: l }; } });
  const frozen = new Promise<FrozenLine>((resolve, reject) => {
    child.stdout?.on('data', (chunk: string) => { out += chunk; const f = lines().find((j) => Array.isArray(j.frozen)); if (f) resolve(f as unknown as FrozenLine); });
    child.once('close', (code) => reject(new Error(`test freeze ended (${code}) without freezing MiniDJ: ${clip(out) || 'no output'}`)));
    child.once('error', (e) => reject(new Error(`test freeze could not run: ${e.message}`)));
  });
  frozen.catch(() => {});
  const done = new Promise<{ status: number | null; resumed: ResumedLine | null }>((resolve) => {
    child.once('close', (code) => resolve({ status: code, resumed: (lines().find((j) => Array.isArray(j.resumed)) as unknown as ResumedLine | undefined) ?? null }));
    child.once('error', () => resolve({ status: null, resumed: null }));
  });
  return { frozen, done };
}

/** Resolves true once `child` has exited, or false after `ms`. */
function exitedWithin(child: ChildProcess, ms: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    child.once('exit', () => { clearTimeout(timer); resolve(true); });
  });
}
/** How many processes named `exe` are running now. */
function playersRunning(exe: string): number {
  const r = spawnSync('tasklist', ['/FI', `IMAGENAME eq ${exe}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  return [...(r.stdout ?? '').matchAll(/^"[^"]+","\d+"/gm)].length;
}
/** The recording's 440 Hz level in each window that starts in [fromMs, toMs), rounded, for the log. */
function levelsBetween(r: GapRecording, fromMs: number, toMs: number): string {
  const out: string[] = [];
  r.toneDb.forEach((level, i) => { const at = r.startedAtMs + i * r.windowMs; if (at >= fromMs && at < toMs) out.push(typeof level === 'number' ? String(Math.round(level)) : '?'); });
  return out.join(' ');
}
// Section 9's fail-open, with MiniDJ itself: quit, killed and frozen, each with a routed app playing when MiniDJ goes
// (P) and one started only after it has gone (L), whose route Windows still remembers. Scream is recorded in 20 ms
// windows from before MiniDJ goes; each five seconds is measured from it, after showing Scream silent where the
// measurement begins, so that it could have failed. Nothing calls into MiniDJ while it is frozen: such a call would
// wait for the thaw.
async function musicBackWhenGone(how: 'quit' | 'kill' | 'freeze'): Promise<void> {
  const names = GONE[how];
  const late = playerCopy(names.late);
  const playing = playerCopy(names.playing);
  const tones: ChildProcess[] = [];
  const play = (path: string) => { const t = spawnHelper(path, ['test', 'tone', '--hz', '440', '--seconds', '190']); tones.push(t); return t; };
  let h: AppHandle | null = null;
  let freezer: ReturnType<typeof freezeMiniDJ> | null = null;
  try {
    // Before: L plays first and MiniDJ hears it, so its route to the cable is set and Windows remembers it; L stops.
    const first = play(late); say(`L (${late}) started: ${await toneStarted(first)}`);
    expect(onScreamJob(440)).toBeGreaterThan(-45);
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: `${names.late},${names.playing}`, MINIDJ_INPUT_MATCH: 'CABLE Output' } });
    const app = h;
    await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok');
    await printSessionsAfter('when MiniDJ heard L', names.late, async () => { await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45); });
    first.kill(); await sleep(1000);
    // P plays through MiniDJ, which is muted, so that Scream is silent while P goes through MiniDJ.
    const p = play(playing); say(`P (${playing}) started: ${await toneStarted(p)}`);
    await printSessionsAfter('when MiniDJ heard P', names.playing, async () => { await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45); });
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamJob(440)).toBeLessThan(-70);
    if (how === 'freeze') {
      // The freeze tool refuses outside a test run (without MINIDJ_TEST=1), and that leaves MiniDJ as it was.
      expect(runHelper(['test', 'freeze', '--exe', 'MiniDJ.exe', '--ms', '100'], jobHelper, { testRun: false })).toEqual({ status: 1, json: { error: FREEZE_REFUSED } });
      expect((await routingNow(app)).holding).toBe(true);
    }
    const recording = runHelperAsync(['test', 'gaps', '--loopback', 'Scream', '--hz', '440', '--seconds', String(RECORDING_SECONDS), '--window-ms', '20'], 80000, jobHelper);
    await sleep(RECORDING_LEAD_MS);
    // MiniDJ goes.
    let wentAt: number;
    let kill: TaskkillResult | null = null;
    if (how === 'quit') {
      const exited = app.waitForExit(); wentAt = Date.now();
      await app.main('__minidj.bus.command({ cmd: "quit" })');
      expect(await exited).toBe(0);
      expect(cableStateJob()).toBe('disabled');
    } else if (how === 'kill') {
      wentAt = Date.now();
      kill = spawnSync('taskkill', ['/F', '/T', '/IM', 'MiniDJ.exe'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
      await expect.poll(cableStateJob, { timeout: 5000 }).toBe('disabled');
    } else {
      freezer = freezeMiniDJ(FREEZE_MS);
      const frozen = await freezer.frozen; wentAt = frozen.atMs;
      say(`test freeze: ${JSON.stringify(frozen)}`);
      expect(frozen.frozen.length).toBeGreaterThan(0); expect(frozen.threads).toBeGreaterThan(0);
      await expect.poll(cableStateJob, { timeout: 8000 }).toBe('disabled');
    }
    const offMs = Date.now() - wentAt;
    // P stops; a second later L starts again (for the freeze, while MiniDJ is still frozen), and Scream must be silent
    // over the gap's last half, so that L's first sound comes out of silence. Only windows that end 50 ms before L
    // starts count: while nothing plays, loopback delivers nothing, and the helper places the first sound after such a
    // silence up to 50 ms early (its read slack), so a window just before L's start can hold L's first sound (runs
    // 46579372820 to 46597875052 failed that way; P's sound ends with its process, the logged levels show).
    await sleep(Math.max(0, wentAt + P_STOPS_AFTER_MS[how] - Date.now()));
    // P stops when its process has ended, not when it is asked to: the gap before L must be silent from then on.
    const askedAt = Date.now(); p.kill(); const pExited = await exitedWithin(p, 5000); const pStoppedAt = Date.now();
    say(`P asked to stop ${askedAt - wentAt} ms after; ${pExited ? `its process ended ${pStoppedAt - askedAt} ms later` : 'its process had not ended 5 s later'}; ${playersRunning(names.playing)} still running`);
    await sleep(P_TO_L_MS);
    const lStartedAt = Date.now(); const again = play(late); say(`L started again: ${await toneStarted(again)}`);
    const r = await recording; expect(r.status).toBe(0);
    const rec = r.json as GapRecording;
    const before = loudestBetween(rec, rec.startedAtMs, wentAt - rec.windowMs - RECORDING_SLACK_MS);
    const pBack = firstHeard(rec, { fromMs: wentAt });
    const between = loudestBetween(rec, lStartedAt - P_TO_L_MS / 2, lStartedAt - rec.windowMs - RECORDING_SLACK_MS);
    say(`Scream around P's stop and L's start (20 ms windows, dB, from 300 ms before P stopped): ${levelsBetween(rec, pStoppedAt - 300, lStartedAt + 300)}`);
    const lBack = firstHeard(rec, { fromMs: lStartedAt });
    say(`MiniDJ ${how}: the cable read off ${offMs} ms after; P was first heard on Scream ${pBack === null ? 'never' : `${pBack - wentAt} ms after`}; L, started ${lStartedAt - wentAt} ms after, was first heard ${lBack === null ? 'never' : `${lBack - lStartedAt} ms after its start`}; before: ${before.windows} windows, loudest ${before.db.toFixed(1)} dB; between P and L: loudest ${between.db.toFixed(1)} dB`);
    expect(before.windows).toBeGreaterThanOrEqual(25); expect(before.db).toBeLessThan(-70);
    expect(between.db).toBeLessThan(-70);
    expect(pBack).not.toBeNull(); expect(pBack!).toBeLessThan(pStoppedAt); expect(pBack! - wentAt).toBeLessThan(5000);
    expect(lBack).not.toBeNull(); expect(lBack! - lStartedAt).toBeLessThan(5000);
    if (how !== 'freeze') {
      // That L's figure could have failed: Windows still remembered L's route. Switched on, the cable takes L by itself,
      // onto the cable itself, while Scream stays the default (so it is L's own route, not a default that moved).
      runJob('audio', 'cable', 'on'); await expect.poll(cableStateJob, { timeout: 15000 }).toBe('active');
      // Windows may make the cable the default again as it comes back, and on the runner it then kept it the default
      // however often Scream was set back (runs 46597875052 to 46603872865: the helper's default-set answered ok each
      // second for 20 s). With the cable the default, an app that only follows the default would go onto the cable as
      // well, so L's own route cannot be told apart there: that extra check is then left out, and said so. The figures
      // above (the cable off, P back, the silence, L back within five seconds) are required either way.
      let screamDefault = (defaultsNow().renderName ?? '').includes('Scream');
      if (!screamDefault) {
        say('the cable came back as the default: Scream is set as the default again, for up to 20 s');
        screamDefault = await expect.poll(() => {
          const d = run('audio', 'devices') as { render: Device[] };
          const name = d.render.find((e) => e.default)?.name ?? '';
          if (!name.includes('Scream')) runHelper(['audio', 'default-set', '--match', 'Scream'], jobHelper);
          return name;
        }, { timeout: 20000, intervals: [1000] }).toContain('Scream').then(() => true, () => false);
      }
      if (screamDefault) {
        await expect.poll(() => onScreamJob(440), { timeout: 10000 }).toBeLessThan(-70);
        printSessions('with the cable switched on by the test', names.late);
        expect(defaultsNow().renderName).toContain('Scream');
        expect(activeDevices(names.late)).toEqual([expect.stringContaining('CABLE Input')]);
      } else {
        printSessions('with the cable switched on by the test (Windows kept the cable the default)', names.late);
        say("Windows kept the cable the default, so L's own remembered route cannot be told apart from the default here: that one check is left out");
      }
      runJob('audio', 'route', 'clear', '--exe', names.late);
      runJob('audio', 'cable', 'off'); await expect.poll(cableStateJob, { timeout: 15000 }).toBe('disabled');
    }
    if (how === 'quit') {
      // MiniDJ switched the cable off itself; its guard did nothing.
      expect(await app.guardLog()).not.toContain('cable-off');
    }
    if (how === 'kill') {
      say(`taskkill /F /T /IM MiniDJ.exe: ${kill!.error ? `could not run (${kill!.error.message})` : `exit ${kill!.status}`}: ${clip(`${kill!.stdout ?? ''}${kill!.stderr ?? ''}`.trim(), 2000)}`);
      expect(kill!.error).toBeUndefined(); expect(killedMiniDJ(kill!), 'taskkill ended MiniDJ itself').toBe(true);
      const ended = await Promise.race([app.waitForExit().then((code) => `exit code ${code}`), sleep(10000).then(() => null)]);
      say(`the app's process: ${ended ?? 'still running 10 s after the kill'}`); expect(ended).not.toBeNull();
      expect(guardEvents(await app.guardLog())).toContainEqual({ event: 'cable-off', reason: 'parent' });
    }
    if (how === 'freeze') {
      const done = await freezer!.done; freezer = null;
      say(`test freeze ended: exit ${done.status}, ${JSON.stringify(done.resumed)}`);
      expect(done.status).toBe(0); expect(done.resumed).not.toBeNull();
      const thawedAt = done.resumed!.atMs;
      // After the thaw MiniDJ takes the music back by its usual rules: it holds the cable again within 15 s and takes L, still playing.
      await expect.poll(async () => (await routingNow(app)).holding, { timeout: Math.max(2000, thawedAt + 15000 - Date.now()) }).toBe(true);
      const holdMs = Date.now() - thawedAt;
      say(`after the thaw: MiniDJ held the cable ${holdMs} ms after it`);
      expect(holdMs).toBeLessThan(15000);
      // MiniDJ is still muted (its probe measures after the mute, so it would read silence): L through MiniDJ shows as
      // Scream falling silent; unmuted, MiniDJ hears L and Scream plays MiniDJ's output.
      await printSessionsAfter('after the thaw, when Scream fell silent', names.late, async () => { await expect.poll(() => onScreamJob(440), { timeout: 15000 }).toBeLessThan(-70); });
      await app.dispatch({ id: 'music_mute', phase: 'down' });
      await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
      await expect.poll(() => onScreamLevelJob()).toBeGreaterThan(-30);
      const exited = app.waitForExit(); await app.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
      expect(cableStateJob()).toBe('disabled');
      const events = guardEvents(await app.guardLog());
      expect(events).toContainEqual({ event: 'cable-off', reason: 'heartbeat' }); expect(events).not.toContainEqual({ event: 'cable-off', reason: 'parent' });
    }
    h = null; await app.close();
  } finally {
    if (freezer) {
      // A test that failed during the freeze: MiniDJ is ended by force (a suspended process can still be ended), and the freezer runs out by itself.
      spawnSync('taskkill', ['/F', '/T', '/IM', 'MiniDJ.exe'], { timeout: 15000, windowsHide: true });
      await Promise.race([freezer.done, sleep(FREEZE_MS + 30000)]);
    }
    await closeLeftOpen(h);
    // The players' routes are cleared while they still play: `route clear --exe` finds a program by its sound
    // sessions, which end with it.
    for (const name of [names.late, names.playing]) runHelper(['audio', 'route', 'clear', '--exe', name], jobHelper);
    for (const t of tones) t.kill();
    // runHelper never throws, so nothing here can hide the test's own error.
    if (runHelper(['audio', 'cable', 'status'], jobHelper).json?.render?.state !== 'disabled') runHelper(['audio', 'cable', 'off'], jobHelper);
  }
}

test('MiniDJ quit: a routed app is back on the speakers within five seconds, and so is one started after MiniDJ has gone', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable');
  test.setTimeout(200000);
  await musicBackWhenGone('quit');
});

test('MiniDJ killed: a routed app is back on the speakers within five seconds, and so is one started after MiniDJ has gone', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable');
  test.setTimeout(200000);
  await musicBackWhenGone('kill');
});

test('MiniDJ frozen: a routed app is back on the speakers within five seconds, and so is one started while it is frozen; MiniDJ takes the music back when it thaws', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable');
  test.setTimeout(200000);
  await musicBackWhenGone('freeze');
});

// The brief's keypad test, in every leg: the keypad needs no cable. Besides the brief's checks: whether
// the key reached the window in front. The helper's `test witness` stands in for that window: it is
// started before the app, so the app's hook sees every key first, and a key the app keeps for itself
// never reaches it, nor notepad, which is in front.
test('keypad keys work with another window in front, and only when armed', async () => {
  test.setTimeout(150000);
  // The installed helper's key witness and synthetic key presses are test hooks, like every test command: outside a
  // test run (without MINIDJ_TEST=1) it refuses them, having touched nothing.
  for (const a of [['test', 'witness', '--seconds', '1'], ['test', 'sendkeys', 'a']]) {
    expect(runHelper(a, helper, { testRun: false })).toEqual({ status: 1, json: { error: `test ${a[1]} runs only in a test run (MINIDJ_TEST=1)` } });
  }
  const witness = startWitness(140);
  let h: AppHandle | null = null;
  let pad: ChildProcess | null = null;
  try {
    expect(await witness.ready(10000)).toBe(true);
    h = await launchApp({ executablePath: exe }); const app = h;
    // The keypad's state and the treble, printed each time they are looked at.
    const keypad = async () => { const k = (await app.main<AppState>('__minidj.bus.appState')).keypad; say(`keypad: ${JSON.stringify(k)}`); return k; };
    const treble = async () => { const v = (await app.engineState())!.music.eqHighDb; say(`eqHighDb: ${v}`); return v; };
    await expect.poll(async () => (await keypad()).available, { timeout: 15000 }).toBe(true);
    // The key guide is open: every cell and everything in it shows whole.
    expect(await guideCutOff(await app.windowByPath('/guide/'))).toEqual([]);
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
    // The * layer through the real hook: * held, then 9, raises the treble 6 dB; / alone brings everything home;
    // then 9 again, so that the Num Lock checks below start from 1.92 as before. None of these keys reaches the window in front.
    from = witness.events.length;
    sendKeys('kpmul:down', 'kp9', 'kpmul:up'); await expect.poll(() => treble()).toBeCloseTo(7.92, 1);
    sendKeys('kpdiv'); await expect.poll(() => treble()).toBeCloseTo(0, 1);
    sendKeys('kp9'); await expect.poll(() => treble()).toBeCloseTo(1.92, 1);
    await sleep(2000);
    const withStar = witness.events.slice(from);
    say(`the witness saw, with the * layer and /: ${keysText(withStar)}`);
    expect(withStar.filter((e) => isKpMul(e) || isKpDiv(e) || isKp9(e))).toEqual([]);
    // The Enter layer through the real hook: Enter held, then 8 (echo, held); the quick Enter-4 twice (a loop on, then off);
    // Enter with / (the next extra effect) and * held (the extra effect on). None of these keys reaches the window in front,
    // and Enter, down about 90 ms around each quick key (30 ms an event), never toggles the filter: its tap is spoiled.
    const layer = async () => { const e = (await app.engineState())!; say(`fx: ${JSON.stringify(e.fx)}; tape.mode: ${e.tape?.mode}; filterOn: ${e.music.filterOn}`); return e; };
    const filterOn = (await layer()).music.filterOn;
    from = witness.events.length;
    sendKeys('kpenter:down', 'kp8:down');
    await expect.poll(async () => (await layer()).fx?.echo, { timeout: 5000 }).toBe(true);
    sendKeys('kp8:up', 'kpenter:up');
    await expect.poll(async () => (await layer()).fx?.echo, { timeout: 5000 }).toBe(false);
    sendKeys('kpenter:down', 'kp4', 'kpenter:up');
    await expect.poll(async () => (await layer()).tape?.mode, { timeout: 5000 }).toBe('loop');
    expect((await layer()).music.filterOn).toBe(filterOn);
    sendKeys('kpenter:down', 'kp4', 'kpenter:up');
    await expect.poll(async () => (await layer()).tape?.mode, { timeout: 8000 }).toBe('live'); // the loop ends with its cycle: 2 s without a tempo
    sendKeys('kpenter:down', 'kpdiv', 'kpmul:down');
    await expect.poll(async () => (await layer()).fx, { timeout: 5000 }).toMatchObject({ extra: 'phaser', extraOn: true });
    sendKeys('kpmul:up', 'kpenter:up');
    await expect.poll(async () => (await layer()).fx?.extraOn, { timeout: 5000 }).toBe(false);
    expect((await layer()).music.filterOn).toBe(filterOn);
    // Anything that did get through has reached the witness by now.
    await sleep(500);
    const underEnter = witness.events.slice(from);
    say(`the witness saw, with the Enter layer: ${keysText(underEnter)}`);
    expect(underEnter.filter((e) => isKp8(e) || isKp4(e) || isKpEnter(e) || isKpDiv(e) || isKpMul(e))).toEqual([]);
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

// Keys held together, in every leg: the keypad needs no cable. As in the test above, the witness stands in
// for notepad, which is in front. Keypad 9 and 3 are held from the bottom of both bands until both have
// turned past the step a tap gives (about 0.3 s): a hold nobody let go of would then need over 3 s more
// to come within 1 dB of the top.
test('keypad keys work with Shift held and two at once, with another window in front', async () => {
  const witness = startWitness(110);
  let h: AppHandle | null = null;
  let pad: ChildProcess | null = null;
  try {
    expect(await witness.ready(10000)).toBe(true);
    h = await launchApp({ executablePath: exe }); const app = h;
    const keypad = async () => { const k = (await app.main<AppState>('__minidj.bus.appState')).keypad; say(`keypad: ${JSON.stringify(k)}`); return k; };
    const bands = async () => { const m = (await app.engineState())!.music; say(`eqHighDb: ${m.eqHighDb}; eqLowDb: ${m.eqLowDb}`); return [m.eqHighDb, m.eqLowDb]; };
    await expect.poll(async () => (await keypad()).available, { timeout: 15000 }).toBe(true);
    pad = spawn('notepad.exe'); pad.once('error', (e) => say(`notepad.exe could not run: ${e.message}`)); await sleep(2000);
    await expect.poll(() => inFront().split(':')[0]!.toLowerCase(), { timeout: 15000 }).toBe('notepad');
    if (!(await keypad()).numLockOff) sendKeys('numlock');
    const from = witness.events.length;
    // Shift held with keypad 9: the treble rises one step.
    sendKeys('shift+kp9'); await expect.poll(async () => (await bands())[0]).toBeCloseTo(1.92, 1);
    // Both bands to the bottom, then keypad 9 and 3 held together: treble and bass both turn up at once.
    for (let i = 0; i < 8; i++) for (const id of ['high_down', 'low_down'] as const) { await app.dispatch({ id, phase: 'down' }); await app.dispatch({ id, phase: 'up' }); }
    await expect.poll(bands, { timeout: 5000 }).toEqual([-12, -12]);
    try {
      sendKeys('kp9:down', 'kp3:down');
      await expect.poll(async () => Math.min(...(await bands())), { timeout: 10000, intervals: [50] }).toBeGreaterThan(-12 + 1.92 + 0.3);
    } finally {
      sendKeys('kp9:up', 'kp3:up');
    }
    // Let go: both stop well short of the top and stay where they stopped.
    const movement = async () => { const a = await bands(); await sleep(300); const b = await bands(); return Math.max(Math.abs(b[0]! - a[0]!), Math.abs(b[1]! - a[1]!)); };
    await expect.poll(movement, { timeout: 10000 }).toBeLessThan(0.01);
    const v = await bands(); await sleep(2000); const w = await bands();
    expect(Math.abs(w[0]! - v[0]!)).toBeLessThan(0.05); expect(Math.abs(w[1]! - v[1]!)).toBeLessThan(0.05);
    expect(Math.max(...v)).toBeLessThan(11);
    // None of these keypad keys reached the window in front.
    const seen = witness.events.slice(from);
    say(`the witness saw: ${keysText(seen)}`);
    expect(seen.filter((e) => isKp9(e) || isKp3(e))).toEqual([]);
    pad.kill(); h = null; await app.close();
  } finally {
    pad?.kill();
    witness.stop();
    await closeLeftOpen(h);
  }
});

// Macro keys, in every leg: they need no cable. As in the keypad tests, the witness stands in for notepad, which is
// in front: F13 and Ctrl+Home, assigned with macro keys on, act with Num Lock on and never reach it; with macro keys
// off, F13 reaches it and does nothing.
test('macro keys: F13 and Ctrl+Home act with Notepad in front and do not reach it, and pass through with macro keys off', async () => { // Review Focus 3
  test.setTimeout(120000);
  const witness = startWitness(100); let h: AppHandle | null = null; let pad: ChildProcess | null = null;
  try {
    expect(await witness.ready(10000)).toBe(true);
    h = await launchApp({ executablePath: exe }); const app = h;
    const keypad = async () => { const k = (await app.main<AppState>('__minidj.bus.appState')).keypad; say(`keypad: ${JSON.stringify(k)}`); return k; };
    const treble = async () => { const v = (await app.engineState())!.music.eqHighDb; say(`eqHighDb: ${v}`); return v; };
    await expect.poll(async () => (await keypad()).available, { timeout: 15000 }).toBe(true); await expect.poll(async () => (await app.engineState()) !== null, { timeout: 15000 }).toBe(true);
    await app.main('__minidj.bus.command({ cmd: "patchSettings", patch: { macroKeys: true, musicMacroKeys: { home: "high_up", f13: "high_down" } } })');
    pad = spawn('notepad.exe'); pad.once('error', (e) => say(`notepad.exe could not run: ${e.message}`)); await sleep(2000);
    await expect.poll(() => inFront().split(':')[0]!.toLowerCase(), { timeout: 15000 }).toBe('notepad');
    // Macro keys act whatever Num Lock says: shown with it on.
    const numLockWasOff = (await keypad()).numLockOff; if (numLockWasOff) sendKeys('numlock');
    await expect.poll(async () => (await keypad()).numLockOff, { timeout: 10000 }).toBe(false);
    let from = witness.events.length;
    sendKeys('f13'); await expect.poll(() => treble()).toBeCloseTo(-1.92, 1); sendKeys('ctrl+home'); await expect.poll(() => treble()).toBeCloseTo(0, 1);
    await sleep(2000); const taken = witness.events.slice(from); say(`the witness saw, with macro keys on: ${keysText(taken)}`);
    expect(taken.filter((e) => isF13(e) || isHome(e))).toEqual([]);
    await app.main('__minidj.bus.command({ cmd: "patchSettings", patch: { macroKeys: false } })'); await sleep(2500); // the new table reaches the hook
    from = witness.events.length; sendKeys('f13'); await sleep(2000); const passed = witness.events.slice(from); say(`the witness saw, with macro keys off: ${keysText(passed)}`);
    expect(passed.filter(isF13).length).toBeGreaterThan(0); expect(await treble()).toBeCloseTo(0, 1);
    if (numLockWasOff) sendKeys('numlock'); pad.kill(); h = null; await app.close();
  } finally { pad?.kill(); witness.stop(); await closeLeftOpen(h); }
});

// A real recording of the routed tone, in the managed legs, in the user's own Music\MiniDJ\Recordings (the job sets
// no MINIDJ_MUSIC_DIR); the file is removed afterwards.
test('a recording of the routed tone lands in Music\\MiniDJ\\Recordings at 48 kHz, 16-bit stereo, and the log names only the file', async () => {
  test.skip(!managed, 'the declined leg: no app is sent through MiniDJ');
  test.setTimeout(150000);
  const tone = spawnHelper(helper, ['test', 'tone', '--hz', '440', '--seconds', '120']); let h: AppHandle | null = null; let file = '';
  try {
    say(`test tone started: ${await toneStarted(tone)}`);
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } }); const app = h;
    await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok'); await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
    const music = await app.app.evaluate(({ app: electronApp }) => electronApp.getPath('music'));
    await app.main('__minidj.bus.command({ cmd: "startRecording" })');
    await expect.poll(async () => (await app.main<AppState>('__minidj.bus.appState')).record?.seconds ?? 0, { timeout: 20000 }).toBeGreaterThanOrEqual(4);
    await app.main('__minidj.bus.command({ cmd: "stopRecording" })');
    const r = (await app.main<AppState>('__minidj.bus.appState')).record!; file = join(music, 'MiniDJ', 'Recordings', r.file!); say(`recorded ${r.file} (${r.seconds} s)`);
    const logFile = join(app.userData, 'minidj.log'); h = null; await app.close({ keepData: true });
    const f = readWav(file); expect([f.sampleRate, f.channels, f.bits]).toEqual([48000, 2, 16]); expect(f.dataSize).toBe(f.fileSize - 44);
    const level = toneDb(f.l, 440, 48000, f.l.length - 48000); say(`the tone in the last second of the recording: ${level.toFixed(1)} dB`); expect(level).toBeGreaterThan(-45);
    const log = readFileSync(logFile, 'utf8'); expect(log).toContain(`Recording started: ${r.file}`); expect(log).not.toMatch(/Recordings[\\/]/);
    await app.removeData();
  } finally { await closeLeftOpen(h); tone.kill(); if (file) rmSync(file, { force: true }); }
});

// The Corner HUD running beside MiniDJ, in every leg: PowerShell holds its single-instance mutex, as proof P22 does,
// and MiniDJ, looking 2 s and 4 s after it starts, says so once (the message box is recorded, not shown).
test('a running Corner HUD is told once', async () => {
  test.setTimeout(90000);
  const holder = spawn('pwsh', ['-NoProfile', '-NonInteractive', '-Command', "$m = [System.Threading.Mutex]::new($true, 'Local\\VoicemeeterCornerHUD_OneInstance'); 'held'; Start-Sleep -Seconds 60"], { windowsHide: true });
  let h: AppHandle | null = null;
  try {
    await new Promise<void>((resolve, reject) => { const t = setTimeout(() => reject(new Error('PowerShell did not take the mutex within 15 s')), 15000); holder.stdout?.on('data', (c: Buffer) => { if (c.toString().includes('held')) { clearTimeout(t); resolve(); } }); });
    h = await launchApp({ executablePath: exe, env: { MINIDJ_CORNER_HUD_CHECKS_MS: '2000,4000', MINIDJ_TEST_DIALOGS: 'record' } }); const app = h;
    const messages = async () => (await app.main<{ message: string }[]>('__minidj.messages ?? []')).map((m) => m.message);
    await expect.poll(messages, { timeout: 20000 }).toEqual(['The Corner HUD is running.']);
    await sleep(4000); expect(await messages()).toHaveLength(1); expect(await app.main<boolean>('__minidj.settings.get().cornerHudWarned')).toBe(true);
    const logFile = join(app.userData, 'minidj.log'); h = null; await app.close({ keepData: true });
    expect(readFileSync(logFile, 'utf8').split('The Corner HUD is running').length - 1).toBe(1); await app.removeData();
  } finally { holder.kill(); await closeLeftOpen(h); }
});

// Start with Windows in the installed app, in every leg: the login item named MiniDJ is written and removed. (The
// upgrade and the uninstall write an entry of their own before Setup or the uninstaller runs: e2e-machine.ps1.)
test("Start with Windows writes MiniDJ's sign-in entry and removes it", async () => {
  let h: AppHandle | null = null;
  try {
    expect(regValue(RUN_KEY, 'MiniDJ')).toBeNull();
    h = await launchApp({ executablePath: exe }); const app = h;
    await app.main('__minidj.bus.command({ cmd: "patchSettings", patch: { startWithWindows: true } })');
    await expect.poll(() => regValue(RUN_KEY, 'MiniDJ')?.toLowerCase() ?? '', { timeout: 10000 }).toContain(exe.toLowerCase());
    await app.main('__minidj.bus.command({ cmd: "patchSettings", patch: { startWithWindows: false } })');
    await expect.poll(() => regValue(RUN_KEY, 'MiniDJ'), { timeout: 10000 }).toBeNull();
    h = null; await app.close();
  } finally { await closeLeftOpen(h); if (regValue(RUN_KEY, 'MiniDJ') !== null) regDelete(RUN_KEY, 'MiniDJ'); }
});

// The outputs, in the managed legs: the cable is never offered; Scream, chosen by its name, plays; a name that is not
// there leaves the Windows default (Scream) playing, and the name is not logged.
test('the outputs never list the cable; a chosen output plays, and a missing one falls back to the Windows default', async () => { // Review Focus 5
  test.skip(!managed, 'the declined leg: no app is sent through MiniDJ');
  test.setTimeout(150000);
  const tone = spawnHelper(helper, ['test', 'tone', '--hz', '440', '--seconds', '120']); let h: AppHandle | null = null;
  try {
    say(`test tone started: ${await toneStarted(tone)}`);
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } }); const app = h;
    await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok');
    const devices = () => app.main<{ inputs: string[]; outputs: string[]; outputMissing: boolean } | null>('__minidj.bus.devices');
    await expect.poll(async () => (await devices())?.outputs.length ?? 0, { timeout: 15000 }).toBeGreaterThan(0);
    const d = (await devices())!; say(`outputs offered: ${d.outputs.join(' | ')}`);
    expect(d.outputs.filter((n) => n.includes(CABLE) || n.startsWith('CABLE In'))).toEqual([]);
    const scream = d.outputs.find((n) => n.includes('Scream')); expect(scream, 'Scream is offered').toBeTruthy();
    await app.main(`__minidj.bus.command({ cmd: "patchSettings", patch: { outputDevice: ${JSON.stringify(scream)} } })`);
    await expect.poll(async () => (await devices())?.outputMissing, { timeout: 10000 }).toBe(false); await expect.poll(() => onScreamLevel(), { timeout: 15000 }).toBeGreaterThan(-30);
    await app.main('__minidj.bus.command({ cmd: "patchSettings", patch: { outputDevice: "No Such Speakers" } })');
    await expect.poll(async () => (await devices())?.outputMissing, { timeout: 10000 }).toBe(true); await expect.poll(() => onScreamLevel(), { timeout: 15000 }).toBeGreaterThan(-30); // Scream is the default
    expect(readFileSync(join(app.userData, 'minidj.log'), 'utf8')).not.toContain('No Such Speakers'); // device names are never logged
    h = null; await app.close();
  } finally { await closeLeftOpen(h); tone.kill(); }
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
  const tone = spawnHelper(helper, ['test', 'tone', '--hz', '440', '--seconds', '60']);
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
    tone = spawnHelper(helper, ['test', 'tone', '--hz', '440', '--seconds', '120']);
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
    // only make the test flaky on a slow runner. Reads are usually about 0.2 s apart, but one can wait for
    // its helper to start while MiniDJ itself starts (560 ms in run 46688754993, #109), so gaps may reach
    // 2 s: a cable left on for the 5 s MiniDJ waits for an input before it lets go would still be seen.
    expect(reads.length).toBeGreaterThanOrEqual(10);
    expect(reads[0]!.atMs).toBeLessThanOrEqual(launchAt);
    expect(reads.at(-1)!.atMs).toBeGreaterThan(checksEndAt - 500);
    expect(longest).toBeLessThan(2000);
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
  const tone = spawnHelper(helper, ['test', 'tone', '--hz', '440', '--seconds', '170']);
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
    await expect.poll(() => onScreamLevel()).toBeGreaterThan(-30);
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

// The final review, I3: Setup run again over a running MiniDJ (an upgrade), and the silent uninstall
// with MiniDJ running. electron-builder's own check ends every process in the install folder at once
// (MiniDJ, its guard and its keyboard helper); before it, Setup and the uninstaller switch a managed
// cable off and ask MiniDJ to quit cleanly (installer/minidj.nsh). The routed tone must be back on
// Scream within five seconds of Setup or the uninstaller starting. MiniDJ runs muted, so that Scream
// plays only what comes straight from the tone. What must outlive the install folder (the tone, the
// listening, the cable reads, the machine's own step) uses the job's helper. MiniDJ keeps its usual
// data folder: the --quit launch that Setup makes finds the running copy by it. The machine's own
// step (tests/windows/e2e-machine.ps1) runs Setup or the uninstaller, prints when it started them, and
// checks what they left, as in the steps without MiniDJ running. Each starts with an update downloaded
// (R-u9): MiniDJ checks the local feed and has the next version ready before Setup or the uninstaller
// starts, and that update must not install.

const MINIDJ_DATA = join(process.env.APPDATA ?? '', 'MiniDJ');

// ---- Updates: the next version's feed, and what the update tests read from outside MiniDJ (used by the upgrade and
// the uninstall below, which each start with an update downloaded, and by the update tests at the end of the file) ----

/** The next version's installer and its latest.yml, downloaded by the job: served as a local copy of a release. */
const NEXT_DIR = process.env.MINIDJ_E2E_NEXT ?? '';
/** The next version: the first version line of the next build's latest.yml. */
function nextVersion(): string {
  const v = latestVersion(readFileSync(join(NEXT_DIR, 'latest.yml'), 'utf8'));
  if (!v) throw new Error(`no version line in ${join(NEXT_DIR, 'latest.yml')}`);
  say(`the next version: ${v}`);
  return v;
}
/** The version of the installer the job runs by hand (MINIDJ_E2E_SETUP is MiniDJ-Setup-<version>.exe). */
function setupVersion(): string {
  const m = /^MiniDJ-Setup-(.+)\.exe$/i.exec(basename(process.env.MINIDJ_E2E_SETUP ?? ''));
  if (!m) throw new Error(`no version in the installer's name ${process.env.MINIDJ_E2E_SETUP}`);
  return m[1]!;
}
/** The version Windows lists for MiniDJ under Apps (its uninstall entry); null when there is none. */
const uninstallVersion = (): string | null => powershell('the uninstall entry', "Get-ChildItem -LiteralPath 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall' | ForEach-Object { Get-ItemProperty -LiteralPath $_.PSPath } | Where-Object { $_.DisplayName -like 'MiniDJ*' } | ForEach-Object { $_.DisplayVersion }").split(/\r?\n/)[0]?.trim() || null;
/** The image names of the running processes. */
function runningImages(): string[] {
  const r = spawnSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  return (r.stdout ?? '').split(/\r?\n/).map((l) => /^"([^"]+)"/.exec(l)?.[1] ?? '').filter(Boolean);
}
/** Setup, run by hand or by the updater, the uninstaller and its temporary copy. */
const INSTALLER_IMAGE = /^(minidj-setup.*|uninstall minidj|un_a|au_)\.exe$/i;
const runningNow = () => { const images = runningImages(); return { minidj: images.some((n) => n.toLowerCase() === 'minidj.exe'), installer: images.some((n) => INSTALLER_IMAGE.test(n)) }; };
const logSize = (file: string) => (existsSync(file) ? readFileSync(file).length : 0);
/** What was added to `file` after its first `from` bytes. */
const logSince = (file: string, from: number) => (existsSync(file) ? readFileSync(file).subarray(from).toString('utf8') : '');
/** This process's environment without MiniDJ's test settings: a MiniDJ started with it runs as a person's does. */
const personEnv = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^MINIDJ_/i.test(k)));
/** Asks the running MiniDJ to check, and waits up to 120 s for the next version to be downloaded. */
async function updateReady(app: AppHandle, next: string): Promise<void> {
  await app.main('__minidj.updates.checkNow()');
  await expect.poll(async () => { const s = await app.main<UpdateState>('__minidj.updates.state'); say(`update: ${JSON.stringify(s)}`); return s; }, { timeout: 120000, intervals: [2000] }).toEqual({ status: 'ready', version: next, percent: null });
}
/**
 * MiniDJ asked the feed only for latest.yml and the installer (with `installer`, the installer was asked for), and every
 * request carried the fixed staging id, never electron-updater's random one (R-u17). An update already downloaded is
 * taken from electron-updater's cache: then only latest.yml is asked for.
 */
function expectFeedRequests(feed: Feed, next: string, o: { installer: boolean }): void {
  const installer = `/MiniDJ-Setup-${next}.exe`;
  say(`the feed was asked for: ${feed.requests.map((r) => `${r.method} ${r.path} (x-user-staging-id ${r.headers['x-user-staging-id'] ?? 'none'})`).join(', ') || 'nothing'}`);
  expect(feed.requests.filter((r) => r.path !== '/latest.yml' && r.path !== installer)).toEqual([]);
  expect(feed.requests.some((r) => r.path === '/latest.yml')).toBe(true);
  if (o.installer) expect(feed.requests.some((r) => r.path === installer)).toBe(true);
  expect(feed.requests.filter((r) => r.headers['x-user-staging-id'] !== STAGING_ID_SENT)).toEqual([]);
}

async function musicBackWhile(action: 'upgrade' | 'uninstall'): Promise<void> {
  const next = nextVersion();
  const feed = await serveFolder(NEXT_DIR);
  const tone = spawnHelper(jobHelper, ['test', 'tone', '--hz', '440', '--seconds', '290']);
  const background: { stop(): Promise<void> }[] = [];
  let h: AppHandle | null = null;
  try {
    say(`test tone (the job's helper) started: ${await toneStarted(tone)}`);
    expect(onScreamJob(440)).toBeGreaterThan(-45);
    // The usual data folder outlives this test (the upgrade's lines are there for the uninstall): only what is written from here on counts.
    const logFile = join(MINIDJ_DATA, 'minidj.log');
    const logFrom = existsSync(logFile) ? readFileSync(logFile).length : 0;
    h = await launchApp({ executablePath: exe, env: { MINIDJ_USER_DATA: '', MINIDJ_UPDATE_URL: feed.url, MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } });
    const app = h;
    await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok');
    await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
    expect((await routingNow(app)).holding).toBe(true);
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamJob(440)).toBeLessThan(-70);
    await updateReady(app, next);

    const t0 = Date.now();
    const scream = listenOnScream(t0, jobHelper); background.push(scream);
    const cable = sampleCable(t0, jobHelper); background.push(cable);
    // At least one recording ends before the machine's step starts anything.
    for (const until = Date.now() + 10000; scream.results.length === 0 && Date.now() < until;) await sleep(50);
    const args = ['-NoProfile', '-File', join('tests', 'windows', 'e2e-machine.ps1'), '-Action', action === 'upgrade' ? 'Install' : 'Uninstall',
      '-Leg', leg!, '-Helper', jobHelper, '-Label', `after the ${action} with MiniDJ running`, ...(action === 'upgrade' ? ['-Upgrade', '-Setup', process.env.MINIDJ_E2E_SETUP ?? ''] : [])];
    say(`> pwsh ${args.join(' ')}`);
    const machine = spawn('pwsh', args, { windowsHide: true });
    let startedAt: number | null = null;
    let rest = '';
    machine.stdout?.setEncoding('utf8');
    machine.stdout?.on('data', (chunk: string) => {
      const lines = (rest + chunk).split(/\r?\n/);
      rest = lines.pop() ?? '';
      for (const line of lines) {
        const m = /MINIDJ-E2E-STARTED (\d+)/.exec(line);
        if (m && startedAt === null) startedAt = Number(m[1]);
        if (line.trim()) say(`  machine: ${line}`);
      }
    });
    machine.stderr?.setEncoding('utf8');
    machine.stderr?.on('data', (chunk: string) => say(`  machine (stderr): ${clip(chunk.trim())}`));
    const machineExit = await new Promise<number | null>((resolve) => { machine.once('close', (code) => resolve(code)); machine.once('error', () => resolve(null)); });
    say(`the machine's step ended with ${machineExit}`);
    expect(startedAt, 'the machine\'s step said when it started Setup or the uninstaller').not.toBeNull();
    const start = startedAt!;
    const heardEnd = await scream.first((db) => db > -45, start - t0 + 5000);
    await scream.stop(); await cable.stop();
    const ended = await Promise.race([app.waitForExit(), sleep(20000).then(() => null)]);

    const before = scream.results.filter((r) => t0 + r.endMs <= start);
    const backMs = heardEnd === null ? null : t0 + heardEnd - start;
    const off = cable.samples.find((s) => t0 + s.atMs >= start && s.states.length > 0 && s.states.every((x) => x === 'disabled'));
    const offMs = off ? t0 + off.atMs - start : null;
    say(`Scream before the ${action} started: ${before.map((r) => `${r.toneDb.toFixed(1)} dB`).join(', ') || 'no recording'}`);
    say(`the ${action} with MiniDJ running: every cable endpoint off by ${offMs ?? '(never seen)'} ms after it started; the tone heard on Scream in the recording that ended ${backMs ?? '(never)'} ms after it started; MiniDJ's process ended with ${ended ?? '(still running 20 s later)'}`);
    const log = existsSync(logFile) ? readFileSync(logFile).subarray(logFrom).toString('utf8') : '';
    say(`MiniDJ's log, as written in this test (${logFile}):\n${log.trim()}`);

    expect(machineExit, 'the machine\'s step and its checks').toBe(0);
    expect(before.length).toBeGreaterThan(0);
    expect(before.filter((r) => !(r.toneDb < -70)), 'the tone went through the muted MiniDJ before').toEqual([]);
    expect(backMs).not.toBeNull(); expect(backMs!).toBeLessThan(5000);
    // MiniDJ quit by itself, after its shutdown steps, and was not ended by force.
    expect(ended).toBe(0);
    expect(log).toContain('A second launch asked MiniDJ to quit (--quit)');
    expect(log).toContain('Routing: let go of the cable: MiniDJ is quitting');
    // The update MiniDJ had downloaded must not install after Setup or the uninstaller asked MiniDJ to quit. NSIS runs
    // one installer at a time, so a second Setup started by mistake could stop by itself and leave this looking right:
    // MiniDJ's log line is required as well.
    await sleep(Math.max(0, start + 45000 - Date.now()));
    const left = runningNow(); say(`45 s after the ${action} started: MiniDJ running ${left.minidj}, an installer running ${left.installer}`);
    expect(left).toEqual({ minidj: false, installer: false });
    if (action === 'upgrade') { const v = uninstallVersion(); expect(v).toBe(setupVersion()); expect(v).not.toBe(next); }
    else { expect(existsSync(exe)).toBe(false); expect(uninstallVersion()).toBeNull(); }
    expect(logSince(logFile, logFrom)).toContain(`Update: ${next} stays downloaded: Setup or the uninstaller asked MiniDJ to quit`);
    expectFeedRequests(feed, next, { installer: false });
  } finally {
    for (const b of background) await b.stop();
    // A MiniDJ still running here belongs to a test that failed before Setup or the uninstaller asked it to quit. It
    // is ended by force: an ordinary quit (closing it) would install the downloaded update beside the next job steps.
    if (runningNow().minidj) spawnSync('taskkill', ['/F', '/T', '/IM', 'MiniDJ.exe'], { timeout: 15000, windowsHide: true });
    await closeLeftOpen(h);
    tone.kill();
    await feed.close();
  }
}

test('Setup run again while MiniDJ plays gives the music back within five seconds', async () => {
  test.skip(step !== 'upgrade' || !managed, 'its own job step (MINIDJ_E2E_STEP=upgrade), in the managed legs');
  test.setTimeout(300000);
  await musicBackWhile('upgrade');
});

test('the silent uninstall while MiniDJ plays gives the music back within five seconds', async () => {
  test.skip(step !== 'uninstall' || !managed, 'its own job step (MINIDJ_E2E_STEP=uninstall), in the managed legs');
  test.setTimeout(300000);
  await musicBackWhile('uninstall');
});

// ---- Streaming (Go Live): a real quick tunnel and the Wi-Fi link, with a listener, in every leg ----
// Streaming needs no cable: in the managed legs the routed 440 Hz tone is what listeners hear, in the declined leg
// the app streams its silence. The timings printed here go to docs/windows-proofs.md.

/** The address headers a proxy could put a listener's address in, each with a marker no file may keep. */
const MARKERS = { 'X-Forwarded-For': '203.0.113.77', 'CF-Connecting-IP': '203.0.113.78', 'True-Client-IP': '203.0.113.79', Forwarded: 'for=203.0.113.80' };
/** The markers a client may send through Cloudflare: it refuses a request that sets its own CF-Connecting-IP (403) and keeps True-Client-IP for itself. */
const TUNNEL_MARKERS = { 'X-Forwarded-For': MARKERS['X-Forwarded-For'], Forwarded: MARKERS.Forwarded };
const liveNow = (app: AppHandle) => app.main<LiveState>('__minidj.bus.appState.live');
const liveCommand = (app: AppHandle, c: object) => app.main(`__minidj.bus.command(${JSON.stringify(c)})`);
/** The process ids of every cloudflared.exe running now (anyone's). */
function cloudflaredPids(): number[] {
  const r = spawnSync('tasklist', ['/FI', 'IMAGENAME eq cloudflared.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  return [...(r.stdout ?? '').matchAll(/^"cloudflared\.exe","(\d+)"/gim)].map((m) => Number(m[1]));
}
type ListenNow = { playing: boolean; levels: { leftDb440: number } | null };
const listenNow = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { __listen: ListenNow }).__listen }));
/** Every file under `root` that holds one of `needles` (read as latin1; a file that cannot be read is skipped and named). */
function filesHolding(root: string, needles: string[]): string[] {
  const found: string[] = [];
  const walk = (d: string) => {
    let names: string[] = [];
    try { names = readdirSync(d); } catch { return; }
    for (const name of names) {
      const p = join(d, name);
      try {
        const st = lstatSync(p);
        if (st.isDirectory()) walk(p);
        else if (st.isFile()) { const text = readFileSync(p, 'latin1'); for (const n of needles) if (text.includes(n)) found.push(`${p}: ${n}`); }
      } catch (e) {
        say(`  could not read ${p}: ${(e as Error).message}`);
      }
    }
  };
  walk(root);
  return found;
}
/** The installed app with the routed tone in the managed legs (the job's MINIDJ_ROUTED_APPS and MINIDJ_INPUT_MATCH). */
async function launchForStreaming(): Promise<{ app: AppHandle; tone: ChildProcess | null }> {
  // The tone lasts the tunnel test's whole 10 minutes (Go Live may wait out Cloudflare's 429s, and the page may take
  // 3 minutes to load before its level is read); each test ends it in its cleanup.
  const tone = managed ? spawnHelper(helper, ['test', 'tone', '--hz', '440', '--seconds', '600']) : null;
  if (tone) say(`test tone started: ${await toneStarted(tone)}`);
  const app = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: process.env.MINIDJ_ROUTED_APPS ?? 'minidj-helper.exe', MINIDJ_INPUT_MATCH: process.env.MINIDJ_INPUT_MATCH ?? 'CABLE Output' } });
  // In the managed legs the engine records the cable; in the declined leg it may not, has no input, and plays silence.
  if (managed) await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok');
  else await expect.poll(async () => (await engineNow(app))?.audioFlowing ?? false, { timeout: 30000 }).toBe(true);
  return { app, tone };
}
/** Go Live, live within 45 s with a trycloudflare.com link; one more try after a failure, with cloudflared's last lines printed. */
async function goLiveForReal(app: AppHandle): Promise<string> {
  // Cloudflare limits how often quick tunnels are made from one address, and GitHub's runners share addresses, so a
  // refusal with status 429 is waited out (20, 40 and 60 s) instead of failing the test; any other failure gets one
  // more try, as before.
  const busyWaits = [20000, 40000, 60000];
  let otherFailures = 0;
  for (let attempt = 1; ; attempt++) {
    const t0 = Date.now();
    await liveCommand(app, { cmd: 'goLive' });
    await expect.poll(async () => { const l = await liveNow(app); return (l.status === 'live' && l.url !== null) || l.status === 'failed'; }, { timeout: 45000 }).toBe(true).catch(() => {});
    const l = await liveNow(app);
    if (l.status === 'live' && l.url !== null) {
      say(`Go Live: live with ${l.url} after ${Date.now() - t0} ms (try ${attempt})`);
      expect(l.url).toMatch(/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/);
      return l.url;
    }
    const lines = (await app.main<string[]>('[...__minidj.goLive.tunnelLines]')).join('\n');
    say(`Go Live try ${attempt} did not go live within ${Date.now() - t0} ms (${JSON.stringify(l)}); cloudflared's last lines:\n${lines}`);
    await liveCommand(app, { cmd: 'stopLive' });
    const busy = /status 429/.test(lines);
    const wait = busy ? busyWaits.shift() : (++otherFailures < 2 ? 0 : undefined);
    if (wait === undefined) throw new Error(`Go Live did not go live (try ${attempt}); cloudflared's last lines:\n${lines}`);
    if (busy) say(`Cloudflare is limiting new quick tunnels (429): trying again in ${wait / 1000} s`);
    // Stop's 3 s tail first: a Go Live during it would only wait for it.
    await sleep(Math.max(wait, 4000));
  }
}
/** fetch, tried again every 3 s while it cannot reach the server at all (a name not found yet), for up to `ms`. */
async function fetchWithin(url: string, init: RequestInit, ms: number): Promise<Response> {
  const t0 = Date.now();
  for (;;) {
    try { return await fetch(url, init); } catch (e) {
      if (Date.now() - t0 > ms) throw e;
      say(`could not reach ${url} yet (${(e as Error & { cause?: { code?: string } }).cause?.code ?? (e as Error).message}); trying again in 3 s`);
      await sleep(3000);
    }
  }
}
/**
 * Opens the page at `url` in `browser`, trying the load again every 3 s for up to `withinMs` (a brand-new name can
 * take a while to reach this machine), and presses play. Each load that fails says why: the browser's error, or
 * the status and title of a page that is not the listener page (Cloudflare's own error page, say).
 */
async function openListener(browser: Browser, url: string, withinMs = 60000): Promise<Page> {
  const page = await browser.newPage();
  const t0 = Date.now();
  for (;;) {
    const why = await page.goto(url, { timeout: 15000 }).then(
      async (r) => (await page.getByTestId('listen-play').isVisible()) ? null : `status ${r?.status() ?? 'none'}, title "${clip(await page.title().catch(() => ''), 80)}"`,
      (e: Error) => clip(e.message.split('\n')[0] ?? String(e), 160));
    if (why === null) break;
    const after = Date.now() - t0;
    if (after > withinMs) throw new Error(`the listener page at ${url} did not load within ${withinMs / 1000} s (last: ${why})`);
    say(`the listener page did not load yet, ${after} ms in (${why}); trying again in 3 s`);
    await sleep(3000);
  }
  say(`the listener page loaded after ${Date.now() - t0} ms`);
  const pressed = Date.now();
  await page.getByTestId('listen-play').click();
  await expect.poll(async () => (await listenNow(page)).playing, { timeout: 20000 }).toBe(true);
  say(`playing ${Date.now() - pressed} ms after PLAY`);
  if (managed) {
    await expect.poll(async () => (await listenNow(page)).levels?.leftDb440 ?? -200, { timeout: 10000 }).toBeGreaterThan(-45);
    say(`the routed tone on the page: ${(await listenNow(page)).levels?.leftDb440.toFixed(1)} dB`);
  }
  return page;
}

test('Go Live: a listener hears MiniDJ through a real quick tunnel, and Stop and a kill leave no cloudflared running', async () => {
  // Two Go Lives (each may wait out Cloudflare's 429), and up to 3 minutes each for the page and the request below.
  test.setTimeout(600000);
  // A config of the runner's own for cloudflared, which MiniDJ's cloudflared must not read (it has a home of its own).
  const cfDir = join(homedir(), '.cloudflared');
  const cfFile = join(cfDir, 'config.yaml');
  const madeDir = !existsSync(cfDir);
  const earlier = existsSync(cfFile) ? readFileSync(cfFile) : null;
  mkdirSync(cfDir, { recursive: true });
  writeFileSync(cfFile, 'tunnel: 00000000-0000-0000-0000-000000000000\ncredentials-file: C:\\nowhere.json\n');
  let h: AppHandle | null = null;
  let tone: ChildProcess | null = null;
  let browser: Browser | null = null;
  try {
    say(`cloudflared.exe running before: ${cloudflaredPids().join(', ') || 'none'}`);
    ({ app: h, tone } = await launchForStreaming());
    const app = h;
    const url = await goLiveForReal(app);
    browser = await chromium.launch({ headless: false });
    // A brand-new link took 10 to 30 s to load in runs 46688754993 (#109) to 46708015548 (#111), and once more than
    // 60 s (1 to 2 s in run 46608218623, #108): the page and the request below are each given up to 3 minutes.
    const page = await openListener(browser, url, 180000);
    await expect.poll(async () => (await liveNow(app)).listeners, { timeout: 15000 }).toBe(1);
    say('MiniDJ says 1 listener');
    // A brand-new name can take a while to reach this machine's resolver (the browser may use another): a request
    // that fails to reach the server at all is tried again every 3 s for up to 3 minutes, as the page load is.
    const info = await fetchWithin(`${url}/info?l=x`, { headers: TUNNEL_MARKERS }, 180000);
    say(`a request through the tunnel with the marker headers: ${info.status}`);
    expect(info.status).toBe(200);
    const stoppedAt = Date.now();
    await liveCommand(app, { cmd: 'stopLive' });
    await expect(page.getByTestId('listen-status')).toHaveText('The stream has ended', { timeout: 10000 });
    say(`Stop: the page said the stream has ended after ${Date.now() - stoppedAt} ms`);
    await expect.poll(() => cloudflaredPids().length, { timeout: 10000 }).toBe(0);
    say(`Stop: no cloudflared.exe after ${Date.now() - stoppedAt} ms`);
    await expect.poll(() => fetch(url, { signal: AbortSignal.timeout(5000) }).then((r) => r.status !== 200, () => true), { timeout: 15000 }).toBe(true);
    say(`Stop: the link stopped serving the page after ${Date.now() - stoppedAt} ms`);
    expect(filesHolding(app.userData, ['203.0.113.', 'trycloudflare'])).toEqual([]);
    // Go Live again, then MiniDJ's main process alone ended by force (no /T): Windows ends cloudflared with it (R-s7).
    await sleep(4000);
    await goLiveForReal(app);
    const tunnelPids = cloudflaredPids();
    say(`cloudflared.exe running: ${tunnelPids.join(', ') || 'none'}`);
    expect(tunnelPids.length).toBe(1);
    // Who started cloudflared and who watches it, before and after the kill (diagnostics for R-s7's job).
    const tree = (what: string) => powershell(what, "Get-CimInstance Win32_Process -Filter \"Name='cloudflared.exe' OR Name='minidj-helper.exe' OR Name='MiniDJ.exe'\" | ForEach-Object { '{0} <- {1} {2} {3}' -f $_.ProcessId, $_.ParentProcessId, $_.Name, (($_.CommandLine -replace '\\s+', ' ') -replace '^(.{0,160}).*$', '$1') }");
    // MiniDJ's own main process, asked from inside it: the process the test tool started is the launch's wrapper, whose
    // child MiniDJ is (run 46597875052's tree: the helper's `tunnel run --parent` named the child, not the wrapper).
    const mainPid = await app.main<number>('process.pid');
    tree(`processes before the kill (MiniDJ's main process is ${mainPid}; the test tool started ${app.app.process().pid})`);
    const killedAt = Date.now();
    const kill = spawnSync('taskkill', ['/F', '/PID', String(mainPid)], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    say(`taskkill /F /PID: exit ${kill.status}: ${clip(`${kill.stdout ?? ''}${kill.stderr ?? ''}`.trim())}`);
    const gone = await expect.poll(() => cloudflaredPids().length, { timeout: 5000 }).toBe(0).then(() => true, () => false);
    if (!gone) tree('processes 5 s after the kill');
    expect(gone).toBe(true);
    say(`after the kill: no cloudflared.exe after ${Date.now() - killedAt} ms`);
  } finally {
    await browser?.close().catch(() => {});
    await closeLeftOpen(h);
    tone?.kill();
    if (earlier) writeFileSync(cfFile, earlier);
    else rmSync(madeDir ? cfDir : cfFile, { recursive: true, force: true });
  }
});

test("Go Live on the Wi-Fi: a listener at this PC's own address hears MiniDJ", async () => {
  test.setTimeout(120000);
  let h: AppHandle | null = null;
  let tone: ChildProcess | null = null;
  let browser: Browser | null = null;
  try {
    ({ app: h, tone } = await launchForStreaming());
    const app = h;
    await liveCommand(app, { cmd: 'setStream', stream: { lan: true } });
    const t0 = Date.now();
    await liveCommand(app, { cmd: 'goLive', wifiOnly: true });
    await expect.poll(async () => { const l = await liveNow(app); return l.status === 'live' && l.lanUrl !== null; }, { timeout: 10000 }).toBe(true);
    const lanUrl = (await liveNow(app)).lanUrl!;
    say(`live on the Wi-Fi at ${lanUrl} after ${Date.now() - t0} ms`);
    expect(lanUrl).toMatch(/^http:\/\/\d+\.\d+\.\d+\.\d+:\d+\/$/);
    expect(lanUrl.startsWith('http://127.')).toBe(false);
    expect(cloudflaredPids()).toEqual([]);
    browser = await chromium.launch({ headless: false });
    await openListener(browser, lanUrl);
    expect(cloudflaredPids()).toEqual([]);
    // Nothing strips headers on the Wi-Fi link, so every kind of forwarded address is sent here.
    const info = await fetch(`${lanUrl}info?l=x`, { headers: MARKERS });
    say(`a request on the Wi-Fi link with the marker headers: ${info.status}`);
    expect(info.status).toBe(200);
    await liveCommand(app, { cmd: 'stopLive' });
    expect(cloudflaredPids()).toEqual([]);
    await sleep(2000);
    expect(filesHolding(app.userData, ['203.0.113.'])).toEqual([]);
  } finally {
    await browser?.close().catch(() => {});
    await closeLeftOpen(h);
    tone?.kill();
  }
});

// ---- Updates from a local feed: the next version, served from this machine, in its own job step in every leg ----
// Restart to update in the fresh and declined legs, the update at quit in the preinstalled leg (R-u9). The job's step
// sets MINIDJ_E2E_STEP=update and runs only these two tests; in the main run both skip themselves.

/** The routed player of the update tests: a copy of the job's helper under a name of its own, which the settings file below names too. */
const UPDATE_EXE = 'minidj-e2e-update.exe';

// An update from a local copy of a release. The installed MiniDJ runs in test mode with its usual data folder and
// MINIDJ_UPDATE_URL pointing at the spec's feed; what the MiniDJ that Setup starts does (not in test mode, without a
// test driver) is read from outside: its log, the registry, its processes and the cable. That MiniDJ is an ordinary
// packaged copy, so a minute after it starts it checks GitHub as any copy does: its log may then say
// `Update: no release is published yet` (or name a real release), which nothing here relies on.
async function updateFromFeed(how: 'restart' | 'quit'): Promise<void> {
  const next = nextVersion();
  const feed = await serveFolder(NEXT_DIR);
  const settingsFile = join(MINIDJ_DATA, 'settings.json');
  const settingsBefore = existsSync(settingsFile) ? readFileSync(settingsFile) : null;
  const logFile = join(MINIDJ_DATA, 'minidj.log');
  const beatFile = join(MINIDJ_DATA, 'guard.beat');
  const player = playerCopy(UPDATE_EXE);
  const tone = spawnHelper(player, ['test', 'tone', '--hz', '440', '--seconds', '600']);
  let h: AppHandle | null = null;
  try {
    // A person's settings file, so that the MiniDJ Setup starts routes the tone player; every other setting takes its default.
    mkdirSync(MINIDJ_DATA, { recursive: true });
    writeFileSync(settingsFile, JSON.stringify({ version: 2, routedApps: [UPDATE_EXE] }));
    say(`test tone (${player}) started: ${await toneStarted(tone)}`);
    expect(onScreamJob(440)).toBeGreaterThan(-45);
    const logFrom = logSize(logFile);
    h = await launchApp({ executablePath: exe, env: { MINIDJ_USER_DATA: '', MINIDJ_UPDATE_URL: feed.url, MINIDJ_ROUTED_APPS: UPDATE_EXE, MINIDJ_INPUT_MATCH: 'CABLE Output' } });
    const app = h;
    if (managed) {
      // Through MiniDJ, which is muted: Scream plays only what comes straight from the tone.
      await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok');
      await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
      await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamJob(440)).toBeLessThan(-70);
    }
    await updateReady(app, next);
    // As in the fail-open tests: the recording leads by RECORDING_LEAD_MS, so that Scream's silence before the command
    // has room to show, and runs well past the five seconds.
    const recording = managed ? runHelperAsync(['test', 'gaps', '--loopback', 'Scream', '--hz', '440', '--seconds', '20', '--window-ms', '20'], 80000, jobHelper) : null;
    await sleep(RECORDING_LEAD_MS);
    const exited = app.waitForExit(); const wentAt = Date.now();
    await app.main(how === 'restart' ? '__minidj.bus.command({ cmd: "restartToUpdate" })' : '__minidj.bus.command({ cmd: "quit" })');
    expect(await exited).toBe(0); h = null;
    if (recording) {
      // The music is back on Scream within five seconds of the command, measured to 20 ms.
      const r = await recording; expect(r.status).toBe(0); const rec = r.json as GapRecording;
      const before = loudestBetween(rec, rec.startedAtMs, wentAt); const back = firstHeard(rec, { fromMs: wentAt });
      say(`${how}: the tone was first heard on Scream ${back === null ? 'never' : `${back - wentAt} ms after the command`} (before it: ${before.windows} windows, loudest ${before.db.toFixed(1)} dB)`);
      expect(before.windows).toBeGreaterThanOrEqual(25); expect(before.db).toBeLessThan(-70);
      expect(back).not.toBeNull(); expect(back! - wentAt).toBeLessThan(5000);
    }
    if (how === 'restart') {
      // Within 180 s Setup has installed the next version and started it, and the new MiniDJ wrote its start line.
      const startLine = ` INFO MiniDJ ${next} started on win32`;
      await expect.poll(() => {
        const v = uninstallVersion(); const now = runningNow(); const started = logSince(logFile, logFrom).includes(startLine);
        say(`after Restart to update: the uninstall entry reads ${v ?? 'nothing'}; MiniDJ running ${now.minidj}; its start line ${started ? 'written' : 'not yet'}`);
        return v === next && now.minidj && started;
      }, { timeout: 180000, intervals: [2000] }).toBe(true);
      const startedAt = logSince(logFile, logFrom).indexOf(startLine);
      if (managed) {
        // It takes its routed app from settings.json, holds the cable within 60 s and takes the tone: the tone is in the
        // cable's recording side, and Scream plays MiniDJ's output.
        await expect.poll(() => logSince(logFile, logFrom).indexOf('Routing: took hold of the cable', startedAt) > startedAt, { timeout: 60000, intervals: [2000] }).toBe(true);
        expect(cableStateJob()).toBe('active');
        await expect.poll(() => runJob('test', 'listen', '--capture', 'CABLE Output', '--hz', '440', '--seconds', '2').toneDb as number, { timeout: 30000 }).toBeGreaterThan(-45);
        await expect.poll(() => onScreamLevelJob(), { timeout: 15000 }).toBeGreaterThan(-30);
        expect(guardsWatching(beatFile)).toHaveLength(1);
      } else {
        // An update leaves a no alone: the cable stays on, on every endpoint, and no guard is started.
        await sleep(10000);
        expectEveryEndpoint('active');
        expect(guardsWatching(beatFile)).toEqual([]);
        expect(onScreamJob(440)).toBeGreaterThan(-45);
      }
      // Asked to quit as Setup asks, it quits cleanly.
      const q = spawnSync(exe, ['--quit'], { encoding: 'utf8', timeout: 30000, windowsHide: true, env: personEnv() });
      say(`MiniDJ.exe --quit: exit ${q.status}`); expect(q.status).toBe(0);
      await expect.poll(() => runningNow().minidj, { timeout: 20000 }).toBe(false);
      const log = logSince(logFile, logFrom);
      say(`MiniDJ's log, as written in this test:\n${log.trim()}`);
      for (const line of [`Update: found ${next}; downloading it`, `Update: ${next} is downloaded; it installs when MiniDJ restarts or quits`, `Update: installing ${next} now (Restart to update)`]) expect(log).toContain(line);
      expect(log.indexOf('A second launch asked MiniDJ to quit (--quit)', startedAt)).toBeGreaterThan(startedAt);
      if (managed) expect(log.indexOf('Routing: let go of the cable: MiniDJ is quitting', startedAt)).toBeGreaterThan(startedAt);
      // Only the new MiniDJ's quit: the old one's Restart to update may run past the steps' limit (Setup starts all the same).
      expect(log.slice(startedAt)).not.toContain('Shutdown: the steps did not finish');
    } else {
      // Within 180 s the update has installed and no installer is left running; no MiniDJ was started (R-u20).
      await expect.poll(() => {
        const v = uninstallVersion(); const now = runningNow();
        say(`after the quit: the uninstall entry reads ${v ?? 'nothing'}; an installer running ${now.installer}`);
        return v === next && !now.installer;
      }, { timeout: 180000, intervals: [2000] }).toBe(true);
      await sleep(5000);
      expect(runningNow().minidj).toBe(false);
      const log = logSince(logFile, logFrom);
      say(`MiniDJ's log, as written in this test:\n${log.trim()}`);
      expect(log).toContain(`Update: ${next} installs as MiniDJ quits`);
      expect(log).not.toContain(` INFO MiniDJ ${next} started`);
    }
    if (managed) expect(cableStateJob()).toBe('disabled'); else expectEveryEndpoint('active');
    await expect.poll(() => onScreamJob(440), { timeout: 10000 }).toBeGreaterThan(-45);
    expectMachineAsAfterSetup();
    expectFeedRequests(feed, next, { installer: true });
  } finally {
    // A MiniDJ still running here belongs to a test that failed: it is ended by force, because an ordinary quit
    // (closing it) would install the downloaded update beside the next job steps.
    if (h || runningNow().minidj) spawnSync('taskkill', ['/F', '/T', '/IM', 'MiniDJ.exe'], { timeout: 15000, windowsHide: true });
    await closeLeftOpen(h);
    // The player's route is cleared while it still plays: `route clear --exe` finds a program by its sound sessions,
    // which end with it.
    runHelper(['audio', 'route', 'clear', '--exe', UPDATE_EXE], jobHelper);
    tone.kill();
    if (settingsBefore === null) rmSync(settingsFile, { force: true }); else writeFileSync(settingsFile, settingsBefore);
    await feed.close();
  }
}

test('update from a local feed: Restart to update installs the next version and starts it again', async () => {
  test.skip(step !== 'update' || leg === 'preinstalled', 'its own job step (MINIDJ_E2E_STEP=update), in the fresh and declined legs');
  test.setTimeout(540000);
  await updateFromFeed('restart');
});

test('update from a local feed: a downloaded update installs when MiniDJ quits', async () => {
  test.skip(step !== 'update' || leg !== 'preinstalled', 'its own job step (MINIDJ_E2E_STEP=update), in the preinstalled leg');
  test.setTimeout(420000);
  await updateFromFeed('quit');
});
