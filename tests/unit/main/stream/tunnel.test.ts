import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { cleanUpLeftoverTunnel, endTunnelsForExit, isBusyLine, isRegisteredLine, isTunnelProcess, parseLaunchReport, parseMetricsPort, parseTunnelUrl, Tunnel, type TunnelOptions } from '../../../../src/main/stream/tunnel';

const FAKE = resolve(import.meta.dirname, '../../../support/fake-cloudflared.mjs');
const LAUNCHER = resolve(import.meta.dirname, '../../../support/fake-tunnel-launcher.mjs');
const LINK = /^https:\/\/test-[a-z0-9]{8}\.trycloudflare\.com$/;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Whether `pid` runs; one that has ended but not been reaped yet does not. */
function alive(pid: number): boolean {
  try { process.kill(pid, 0); } catch { return false; }
  try { const stat = readFileSync(`/proc/${pid}/stat`, 'utf8'); return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z'; } catch { return true; }
}
async function endsWithin(pid: number, ms: number): Promise<boolean> {
  const until = Date.now() + ms;
  while (alive(pid) && Date.now() < until) await sleep(50);
  return !alive(pid);
}
type Event = { pid: number; event: string; args?: string[]; home?: { HOME?: string; USERPROFILE?: string }; tunnelVars?: string[]; url?: string };
const events = (log: string): Event[] => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Event) : []);

const tunnels: Tunnel[] = []; const strays: number[] = [];
afterEach(async () => {
  for (const t of tunnels.splice(0)) await t.stop();
  for (const pid of strays.splice(0)) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
});
function setUp(mode: string, extra: Record<string, string> = {}, o: Partial<TunnelOptions> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-tunnel-'));
  const log = join(dir, 'fake.log'); const homeDir = join(dir, 'tunnel-home'); const pidFile = join(dir, 'tunnel.pid');
  const env = { ...process.env, FAKE_CLOUDFLARED: mode, FAKE_CLOUDFLARED_LOG: log, TUNNEL_TOKEN: 'x', ...extra };
  if (mode === '') delete (env as Record<string, string | undefined>).FAKE_CLOUDFLARED;
  const t = new Tunnel({ program: FAKE, homeDir, pidFile, env, ...o }); tunnels.push(t);
  return { t, dir, log, homeDir, pidFile };
}

test('the link is the first trycloudflare.com address, never the API’s; a registered connection is recognised', () => {
  expect(parseTunnelUrl('2026-12-01T10:00:00Z INF |  https://test-ab12cd34.trycloudflare.com    |')).toBe('https://test-ab12cd34.trycloudflare.com');
  expect(parseTunnelUrl('ERR failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": i/o timeout')).toBeNull();
  expect(parseTunnelUrl('INF |  https://API.trycloudflare.com  |')).toBeNull();
  expect(parseTunnelUrl('INF |  http://x.trycloudflare.com  |')).toBeNull();
  expect(parseTunnelUrl('INF see https://x.trycloudflare.com.evil.example now')).toBeNull();
  expect(parseTunnelUrl('INF Thank you for trying Cloudflare Tunnel. (https://www.cloudflare.com/website-terms/) https://developers.cloudflare.com/x')).toBeNull();
  expect(isRegisteredLine('INF Registered tunnel connection connIndex=0 connection=0f6e1a2b event=0 ip=198.41.200.13 location=ams08 protocol=quic')).toBe(true);
  expect(isRegisteredLine('INF Requesting new quick Tunnel on trycloudflare.com...')).toBe(false);
});

test("cloudflared's metrics port is read from its own line, and only ever on 127.0.0.1", () => {
  expect(parseMetricsPort('2026-12-01T10:00:01Z INF Starting metrics server on 127.0.0.1:53817/metrics')).toBe(53817);
  for (const line of ['INF Starting metrics server on [::1]:20241/metrics', 'INF Starting metrics server on 0.0.0.0:20241/metrics', 'INF Starting metrics server on 192.168.1.5:20241/metrics',
    'INF Starting metrics server on 127.0.0.1:0/metrics', 'INF Starting metrics server on 127.0.0.1:99999/metrics', 'INF Registered tunnel connection connIndex=0']) expect(parseMetricsPort(line), line).toBeNull();
});

test('a tunnel is ready with its link once a connection is registered, and runs with a home of its own and no TUNNEL_ variables', async () => {
  const { t, log, homeDir, pidFile } = setUp('');
  mkdirSync(homeDir, { recursive: true }); writeFileSync(join(homeDir, 'config.yaml'), 'tunnel: someone-elses');
  const r = await t.start('http://127.0.0.1:1234');
  expect(r.ok).toBe(true); if (!r.ok) return;
  expect(r.url).toMatch(LINK); expect(r.ms).toBeLessThan(3000);
  const start = events(log).find((e) => e.event === 'start')!;
  expect(start.args).toEqual(['tunnel', '--no-autoupdate', '--metrics', '127.0.0.1:0', '--url', 'http://127.0.0.1:1234']);
  expect(start.home).toEqual({ HOME: homeDir, USERPROFILE: homeDir }); expect(start.tunnelVars).toEqual([]);
  expect(existsSync(join(homeDir, 'config.yaml'))).toBe(false);
  expect(Number(readFileSync(pidFile, 'utf8'))).toBe(start.pid);
  expect(t.running).toBe(true); expect(t.lastLines.some(isRegisteredLine)).toBe(true);
});

for (const mode of ['silent', 'no-connection']) {
  test(`${mode}: ended at the time limit`, async () => {
    const { t, log, pidFile } = setUp(mode, {}, { readyMs: 1000 });
    const t0 = Date.now(); const r = await t.start('http://127.0.0.1:1234');
    expect(r).toMatchObject({ ok: false, problem: 'tunnel-timeout' }); expect(Date.now() - t0).toBeLessThan(3000);
    const pid = events(log).find((e) => e.event === 'start')!.pid;
    expect(await endsWithin(pid, 3000)).toBe(true); expect(existsSync(pidFile)).toBe(false); expect(t.running).toBe(false);
  });
}

test('die: failed, with the scrubbed error line', async () => {
  const { t } = setUp('die');
  const r = await t.start('http://127.0.0.1:1234');
  expect(r).toMatchObject({ ok: false, problem: 'tunnel-failed' }); if (r.ok) return;
  expect(r.detail).toContain('<link>'); expect(r.detail).toContain('<address>'); expect(r.detail).toContain('location=<place>');
  for (const raw of ['198.41.', 'https:', 'fra12']) expect(r.detail).not.toContain(raw);
});

test("Cloudflare refusing new quick tunnels for now (429) is recognised in cloudflared's last line", () => {
  for (const line of ['quick tunnel provisioning failed with status 429', 'quick tunnel provisioning failed with status 429: [1015] You are being rate limited',
    '2026-12-01T10:00:00Z ERR quick tunnel provisioning failed with status 429']) expect(isBusyLine(line), line).toBe(true);
  for (const line of ['quick tunnel provisioning failed with status 500', 'quick tunnel provisioning failed with status 4290', 'quick tunnel provisioning failed: [1001] x',
    'INF Requesting new quick Tunnel on trycloudflare.com...']) expect(isBusyLine(line), line).toBe(false);
});

// Node may report a program's end before the last lines it printed have been read. A ready answer then would be for
// a program that has gone, with no 'exit' to follow: the HUD would say LIVE for good.
test('a program whose end is seen before its last lines is a failure, even when those lines hold its link and a registered connection', async () => {
  const { t, pidFile } = setUp('ended-before-lines');
  const exits: unknown[] = []; t.on('exit', (c: unknown) => exits.push(c));
  expect(await t.start('http://127.0.0.1:1234')).toEqual({ ok: false, problem: 'tunnel-failed', detail: 'exit code 1' });
  expect(t.lastLines.some((l) => parseTunnelUrl(l) !== null)).toBe(true); expect(t.lastLines.some(isRegisteredLine)).toBe(true); // read, after its end
  expect(t.running).toBe(false); expect(existsSync(pidFile)).toBe(false); expect(exits).toEqual([]);
});

// On Windows, ending the program gives it no moment to print anything.
test.skipIf(process.platform === 'win32')('a registered connection read after the time limit has ended the program is a timeout, not ready', async () => {
  const { t } = setUp('registered-at-kill', {}, { readyMs: 1000 });
  expect(await t.start('http://127.0.0.1:1234')).toMatchObject({ ok: false, problem: 'tunnel-timeout' });
  expect(t.lastLines.some(isRegisteredLine)).toBe(true); expect(t.running).toBe(false);
});

test('busy: told apart from other failures, saying it is Cloudflare refusing new links for now', async () => {
  const { t, pidFile } = setUp('busy');
  expect(await t.start('http://127.0.0.1:1234')).toEqual({ ok: false, problem: 'tunnel-busy', detail: 'quick tunnel provisioning failed with status 429' });
  expect(t.running).toBe(false); expect(existsSync(pidFile)).toBe(false);
});

test('missing: a program that is not there, or none', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-tunnel-'));
  const a = new Tunnel({ program: join(dir, 'nope.exe'), homeDir: join(dir, 'h'), pidFile: join(dir, 'p') }); tunnels.push(a);
  expect(await a.start('http://127.0.0.1:1')).toEqual({ ok: false, problem: 'tunnel-missing', detail: null });
  const b = new Tunnel({ program: null, homeDir: join(dir, 'h'), pidFile: join(dir, 'p') }); tunnels.push(b);
  expect(await b.start('http://127.0.0.1:1')).toEqual({ ok: false, problem: 'tunnel-missing', detail: null });
});

test.skipIf(process.platform === 'win32')('blocked: a program that is there but cannot be started', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-tunnel-')); const program = join(dir, 'cloudflared.bin');
  writeFileSync(program, '#!/bin/sh\nexit 0\n'); chmodSync(program, 0o644);
  const t = new Tunnel({ program, homeDir: join(dir, 'h'), pidFile: join(dir, 'p') }); tunnels.push(t);
  expect(await t.start('http://127.0.0.1:1')).toEqual({ ok: false, problem: 'tunnel-blocked', detail: 'EACCES' });
});

test('a ready tunnel whose program ends by itself says so once; the next one stays', async () => {
  const { t, pidFile, log, dir } = setUp('die-later', { FAKE_CLOUDFLARED_DIE_MS: '500' });
  const exits: (number | null)[] = []; t.on('exit', (code: number | null) => exits.push(code));
  expect((await t.start('http://127.0.0.1:1234')).ok).toBe(true);
  const until = Date.now() + 3000; while (exits.length === 0 && Date.now() < until) await sleep(50);
  expect(exits).toEqual([1]); expect(t.running).toBe(false); expect(existsSync(pidFile)).toBe(false);
  const again = new Tunnel({ program: FAKE, homeDir: join(dir, 'tunnel-home'), pidFile, env: { ...process.env, FAKE_CLOUDFLARED: 'die-later', FAKE_CLOUDFLARED_LOG: log, FAKE_CLOUDFLARED_DIE_MS: '500' } }); tunnels.push(again);
  expect((await again.start('http://127.0.0.1:1234')).ok).toBe(true);
  await sleep(1500); expect(again.running).toBe(true); expect(exits).toEqual([1]);
});

test("a ready tunnel's connection to Cloudflare is watched through its readiness answer: lost and staying lost, then back; nothing after stop", async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-tunnel-')); const connection = join(dir, 'connection');
  const { t } = setUp('', { FAKE_CLOUDFLARED_CONNECTION: connection });
  const seen: boolean[] = []; t.on('connection', (c: boolean) => seen.push(c));
  const until = async (n: number, ms: number) => { const end = Date.now() + ms; while (seen.length < n && Date.now() < end) await sleep(50); };
  expect((await t.start('http://127.0.0.1:1234')).ok).toBe(true);
  expect(t.lastLines.some((l) => parseMetricsPort(l) !== null)).toBe(true);
  await sleep(1500); expect(seen).toEqual([]); // connected, as at the start: nothing to say
  writeFileSync(connection, 'down'); await until(1, 4000); expect(seen).toEqual([false]);
  await sleep(2500); expect(seen).toEqual([false]); // still lost: said once
  writeFileSync(connection, 'up'); await until(2, 4000); expect(seen).toEqual([false, true]);
  await t.stop();
  writeFileSync(connection, 'down'); await sleep(2500); expect(seen).toEqual([false, true]);
});

// R-s7's fallback: through the launcher (the helper's `tunnel run`, here its stand-in), as a packaged MiniDJ on Windows.
test('through the launcher: ready as before, the program gets its arguments, its home and no TUNNEL_ variable, and the pid file holds its own process id', async () => {
  const { t, log, homeDir, pidFile } = setUp('', {}, { launcher: LAUNCHER });
  const r = await t.start('http://127.0.0.1:1234');
  expect(r.ok).toBe(true); if (!r.ok) return;
  expect(r.url).toMatch(LINK);
  const start = events(log).find((e) => e.event === 'start')!;
  expect(start.args).toEqual(['tunnel', '--no-autoupdate', '--metrics', '127.0.0.1:0', '--url', 'http://127.0.0.1:1234']);
  expect(start.home).toEqual({ HOME: homeDir, USERPROFILE: homeDir }); expect(start.tunnelVars).toEqual([]);
  expect(Number(readFileSync(pidFile, 'utf8'))).toBe(start.pid);
  expect(t.lastLines.some((l) => parseLaunchReport(l) !== null)).toBe(false); expect(t.lastLines.some(isRegisteredLine)).toBe(true);
  await t.stop();
  expect(await endsWithin(start.pid, 3000)).toBe(true); expect(existsSync(pidFile)).toBe(false);
});

test('through the launcher: a program that ends by itself is said once, with its exit code; Windows refusing it is told apart', async () => {
  const { t } = setUp('die-later', { FAKE_CLOUDFLARED_DIE_MS: '500' }, { launcher: LAUNCHER });
  const exits: (number | null)[] = []; t.on('exit', (code: number | null) => exits.push(code));
  expect((await t.start('http://127.0.0.1:1234')).ok).toBe(true);
  const until = Date.now() + 3000; while (exits.length === 0 && Date.now() < until) await sleep(50);
  expect(exits).toEqual([1]); expect(t.running).toBe(false);
  const refused = setUp('', { FAKE_LAUNCHER_REFUSE: '1' }, { launcher: LAUNCHER });
  expect(await refused.t.start('http://127.0.0.1:1234')).toEqual({ ok: false, problem: 'tunnel-blocked', detail: 'AssignProcessToJobObject: Access is denied. (0x80070005)' });
  expect(existsSync(refused.pidFile)).toBe(false);
});

test("the launcher's first line: the program's process id, or why it could not start (missing or not)", () => {
  expect(parseLaunchReport('{"pid":4242}')).toEqual({ pid: 4242 });
  expect(parseLaunchReport('{"error":"CreateProcessW: The system cannot find the file specified. (0x80070002)","missing":true}')).toEqual({ error: 'CreateProcessW: The system cannot find the file specified. (0x80070002)', missing: true });
  expect(parseLaunchReport('{"error":"unknown command tunnel"}')).toEqual({ error: 'unknown command tunnel', missing: false });
  for (const line of ['', 'INF Starting tunnel', '{"pid":0}', '{"pid":-3}', '{"pid":1.5}', '{"pid":"7"}', '[1]', 'null', '{}']) expect(parseLaunchReport(line), line).toBeNull();
});

test('stop ends it, says nothing, and removes the pid file', async () => {
  const { t, log, pidFile } = setUp('');
  const exits: unknown[] = []; t.on('exit', (c: unknown) => exits.push(c));
  expect((await t.start('http://127.0.0.1:1234')).ok).toBe(true);
  const pid = events(log).find((e) => e.event === 'start')!.pid;
  await t.stop();
  expect(await endsWithin(pid, 3000)).toBe(true); expect(exits).toEqual([]); expect(existsSync(pidFile)).toBe(false); expect(t.running).toBe(false);
});

test('a start while a stop is under way waits for the old program to end, and the new one keeps its pid file', async () => {
  const { t, log, pidFile } = setUp('');
  expect((await t.start('http://127.0.0.1:1234')).ok).toBe(true);
  const first = events(log).find((e) => e.event === 'start')!.pid;
  const stopping = t.stop();
  const again = await t.start('http://127.0.0.1:1234');
  await stopping;
  expect(again.ok).toBe(true);
  const second = events(log).filter((e) => e.event === 'start')[1]!.pid;
  expect(alive(first)).toBe(false);
  expect(alive(second)).toBe(true);
  expect(Number(readFileSync(pidFile, 'utf8'))).toBe(second);
});

test('only the last 50 lines are kept', async () => {
  const { t } = setUp('', { FAKE_CLOUDFLARED_LINES: '80' });
  expect((await t.start('http://127.0.0.1:1234')).ok).toBe(true);
  expect(t.lastLines.length).toBe(50); expect(isRegisteredLine(t.lastLines.at(-1)!)).toBe(true);
});

test('endTunnelsForExit kills every tunnel still running', async () => {
  const a = setUp(''), b = setUp('');
  expect((await a.t.start('http://127.0.0.1:1')).ok).toBe(true); expect((await b.t.start('http://127.0.0.1:2')).ok).toBe(true);
  const pids = [...events(a.log), ...events(b.log)].filter((e) => e.event === 'start').map((e) => e.pid);
  endTunnelsForExit();
  for (const pid of pids) expect(await endsWithin(pid, 3000)).toBe(true);
});

test('a leftover from an earlier run is ended at start; anything else named in the file is left alone, the same program from another folder too', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-tunnel-')); const pidFile = join(dir, 'tunnel.pid');
  const env = { ...process.env }; delete env.FAKE_CLOUDFLARED;
  const fake = spawn(process.execPath, [FAKE, 'tunnel'], { env, stdio: 'ignore' }); strays.push(fake.pid!);
  writeFileSync(pidFile, String(fake.pid));
  expect(await cleanUpLeftoverTunnel(pidFile, FAKE)).toBe(true);
  expect(await endsWithin(fake.pid!, 3000)).toBe(true); expect(existsSync(pidFile)).toBe(false);
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); strays.push(other.pid!);
  writeFileSync(pidFile, String(other.pid));
  expect(await cleanUpLeftoverTunnel(pidFile, FAKE)).toBe(false);
  await sleep(200); expect(alive(other.pid!)).toBe(true); expect(existsSync(pidFile)).toBe(false);
  // A program of the same name run from elsewhere (the owner's own cloudflared under a reused process id) is not ours.
  const elsewhere = join(mkdtempSync(join(tmpdir(), 'minidj-own-')), 'fake-cloudflared.mjs'); writeFileSync(elsewhere, readFileSync(FAKE));
  const own = spawn(process.execPath, [elsewhere, 'tunnel'], { env, stdio: 'ignore' }); strays.push(own.pid!);
  await sleep(200); writeFileSync(pidFile, String(own.pid));
  expect(await cleanUpLeftoverTunnel(pidFile, FAKE)).toBe(false);
  await sleep(200); expect(alive(own.pid!)).toBe(true);
  writeFileSync(pidFile, String(fake.pid)); expect(await cleanUpLeftoverTunnel(pidFile, FAKE)).toBe(false); expect(existsSync(pidFile)).toBe(false);
  expect(await cleanUpLeftoverTunnel(pidFile, FAKE)).toBe(false);
});

test('on Windows a leftover is ours only when Windows gives our program’s full path for it (in any case); another path, or none, is not', async () => {
  const program = 'C:\\Users\\Kat\\AppData\\Local\\Programs\\MiniDJ\\resources\\bin\\cloudflared.exe';
  const win = (path: string | null) => ({ platform: 'win32' as const, imagePath: async () => path });
  expect(await isTunnelProcess(4242, program, win('c:\\users\\kat\\appdata\\local\\programs\\minidj\\resources\\bin\\CLOUDFLARED.EXE'))).toBe(true);
  expect(await isTunnelProcess(4242, program, win('C:\\Program Files (x86)\\cloudflared\\cloudflared.exe'))).toBe(false);
  expect(await isTunnelProcess(4242, program, win('C:\\Users\\Kat\\Downloads\\cloudflared.exe'))).toBe(false);
  expect(await isTunnelProcess(4242, program, win(null))).toBe(false);
});

test('the first start waits for the clean-up of a program left from an earlier run', async () => {
  let cleaned!: () => void; const waitFor = new Promise<void>((r) => { cleaned = r; });
  const { t, log } = setUp('', {}, { waitFor });
  const starting = t.start('http://127.0.0.1:1234');
  await sleep(700); expect(events(log)).toEqual([]);
  cleaned(); expect((await starting).ok).toBe(true); expect(events(log).filter((e) => e.event === 'start')).toHaveLength(1);
});
