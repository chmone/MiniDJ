// Runs cloudflared as a Cloudflare quick tunnel to the stream's loopback socket, reads its link, and ends it.
// It runs as an ordinary child of MiniDJ's main process (not detached), so Windows ends it with MiniDJ through
// the job Node puts its children in (R-s7); a packaged MiniDJ on Windows starts it through the helper instead, in a
// job of the helper's own that ends it when MiniDJ ends however it ends (R-s7's fallback, after the runner saw
// cloudflared outlive a killed MiniDJ). Its process id waits in a file while it runs, so the next start can
// end one left over, and the app's last moment ends any still running. Its output stays in memory (the last 50
// lines) and is written nowhere; its home folder is its own, so a user's own .cloudflared set-up is never read,
// and no TUNNEL_* variable reaches it (R-p12). While its link is up, cloudflared's own readiness answer (on a
// loopback port of its own) is asked every second whether it still has a connection to Cloudflare. No Electron import.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { get as httpGet, type ClientRequest } from 'node:http';
import { win32 } from 'node:path';
import { createInterface } from 'node:readline';
import type { LiveProblem } from '../../shared/stream';
import { scrubTunnelLine } from './scrub';

export type TunnelProblem = Extract<LiveProblem, 'tunnel-missing' | 'tunnel-blocked' | 'tunnel-failed' | 'tunnel-timeout' | 'tunnel-busy'>;
export type TunnelStart = { ok: true; url: string; ms: number } | { ok: false; problem: TunnelProblem; detail: string | null };

export interface TunnelOptions {
  /** cloudflared, or in a test run the stand-in (a .mjs file runs with this executable as Node); null: there is none. */
  program: string | null;
  /** The program's own home folder, emptied at each start. */
  homeDir: string;
  /** Holds the running program's process id. */
  pidFile: string;
  /** From the start to a link that works (30 s). */
  readyMs?: number;
  /** The environment to start from (this process's by default). */
  env?: NodeJS.ProcessEnv;
  /** Waited for before the first start: the clean-up of a program left from an earlier run. */
  waitFor?: Promise<unknown>;
  /**
   * R-s7's fallback (a packaged MiniDJ on Windows): the helper that starts the program in a Windows job of its own,
   * which ends it when MiniDJ ends however it ends (`tunnel run`; a .mjs stand-in runs with this executable as Node).
   * Absent or null: the program is started directly.
   */
  launcher?: string | null;
}

/** The launcher's first line: the program's process id, or why the program could not start; null for anything else. */
export function parseLaunchReport(line: string): { pid: number } | { error: string; missing: boolean } | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  if (typeof r.pid === 'number' && Number.isInteger(r.pid) && r.pid > 0) return { pid: r.pid };
  if (typeof r.error === 'string') return { error: r.error, missing: r.missing === true };
  return null;
}

/** The program's lines kept in memory. */
export const TUNNEL_LINES_KEPT = 50;
const READY_MS = 30000;
const STOP_WAIT_MS = 2000;
/** How often a ready tunnel's connection to Cloudflare is asked about, and how long one question may take. */
export const CONNECTION_ASK_EVERY_MS = 1000;
const CONNECTION_ASK_MS = 2000;
/**
 * Where cloudflared's metrics server listens: 127.0.0.1 and a free port, so only this PC can ask it, and it never
 * takes the fixed ports (20241 to 20245) of a cloudflared the owner runs themselves.
 */
const METRICS_AT = '127.0.0.1:0';

/** Every tunnel program running, for the app's last moment. */
const runningChildren = new Set<ChildProcess>();

/** For the app's last moment: kills every tunnel program still running, synchronously. */
export function endTunnelsForExit(): void {
  for (const child of runningChildren) {
    try {
      child.kill();
    } catch {
      // Gone already.
    }
  }
  runningChildren.clear();
}

const LINK = /https:\/\/([a-z0-9-]+)\.trycloudflare\.com(?=[\s|"']|$)/gi;

/** The first quick-tunnel link in a line (never Cloudflare's own api.trycloudflare.com), or null. */
export function parseTunnelUrl(line: string): string | null {
  for (const m of line.matchAll(LINK)) if (m[1]!.toLowerCase() !== 'api') return m[0];
  return null;
}

export function isRegisteredLine(line: string): boolean {
  return /Registered tunnel connection/.test(line);
}

/**
 * cloudflared's line when Cloudflare refuses to make a quick tunnel for now (HTTP 429: too many asked from this
 * address lately), as it prints it before ending: "quick tunnel provisioning failed with status 429[: …]".
 */
export function isBusyLine(line: string): boolean {
  return /quick tunnel provisioning failed with status 429\b/i.test(line);
}

/**
 * The port of cloudflared's metrics server, from its line "Starting metrics server on 127.0.0.1:<port>/metrics";
 * null for any other line, and for any address but 127.0.0.1 (only this PC's own loopback is ever asked).
 */
export function parseMetricsPort(line: string): number | null {
  const m = /Starting metrics server on 127\.0\.0\.1:(\d{1,5})\/metrics/.exec(line);
  const port = m ? Number(m[1]) : 0;
  return port >= 1 && port <= 65535 ? port : null;
}

/**
 * Whether `pid` is still running as the tunnel program at `program` (its full path), so a cloudflared the owner runs
 * themselves from anywhere else, under a process id reused since, is never taken for it: on Windows by the path
 * Windows gives for the process's program (asked without waiting on the main thread), elsewhere by its command line.
 * Any doubt (no answer, no access, another path) is a no.
 */
export async function isTunnelProcess(pid: number, program: string, o: { platform?: NodeJS.Platform; imagePath?: (pid: number) => Promise<string | null> } = {}): Promise<boolean> {
  if ((o.platform ?? process.platform) === 'win32') {
    const path = await (o.imagePath ?? windowsImagePath)(pid);
    return path !== null && win32.normalize(path).toLowerCase() === win32.normalize(program).toLowerCase();
  }
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').includes(program);
  } catch {
    return false;
  }
}

/** The full path of the program process `pid` runs, as Windows gives it (PowerShell, answering in UTF-8), or null. */
function windowsImagePath(pid: number): Promise<string | null> {
  return new Promise((resolve) => {
    const command = `[Console]::OutputEncoding = [Text.Encoding]::UTF8; (Get-Process -Id ${pid} -ErrorAction SilentlyContinue).Path`;
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { windowsHide: true, timeout: 10000, encoding: 'utf8' }, (err, stdout) => {
      const path = err ? '' : stdout.trim();
      resolve(path === '' ? null : path);
    });
  });
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * At start: a process named in `pidFile` that is still running as the tunnel program at `program` (its full path)
 * is ended; the file is removed either way. Resolves true when one was ended.
 */
export async function cleanUpLeftoverTunnel(pidFile: string, program: string, deps: { isTunnel?: (pid: number, program: string) => Promise<boolean>; kill?: (pid: number) => void } = {}): Promise<boolean> {
  let text: string;
  try {
    text = readFileSync(pidFile, 'utf8');
  } catch {
    return false;
  }
  try {
    rmSync(pidFile, { force: true });
  } catch {
    // Written over by the next start.
  }
  const pid = Number(text.trim());
  if (!Number.isInteger(pid) || pid <= 0 || !alive(pid)) return false;
  if (!(await (deps.isTunnel ?? isTunnelProcess)(pid, program))) return false;
  try {
    (deps.kill ?? ((p: number) => process.kill(p)))(pid);
    return true;
  } catch {
    return false;
  }
}

/**
 * Emits 'exit' (code: number | null) when a ready tunnel's program ends by itself (never after stop()), and, while
 * a ready tunnel's program runs, 'connection' (connected: boolean) whenever its connection to Cloudflare goes or
 * comes back (it starts connected).
 */
export class Tunnel extends EventEmitter {
  private child: ChildProcess | null = null;
  /** The end of a program being stopped, while it is under way. */
  private ending: Promise<void> | null = null;
  private lines: string[] = [];
  /** Children being ended on purpose: their end is not news. */
  private readonly stopping = new WeakSet<ChildProcess>();
  /** The watch on the ready program's connection to Cloudflare (see watchConnection). */
  private watch: { child: ChildProcess; timer: ReturnType<typeof setInterval>; asking: ClientRequest | null; connected: boolean } | null = null;

  constructor(private readonly o: TunnelOptions) {
    super();
  }

  get running(): boolean {
    return this.child !== null;
  }

  get lastLines(): readonly string[] {
    return [...this.lines];
  }

  /** Starts the program for `localUrl` (a running one is stopped first) and resolves once it has a link that works, or why not. */
  async start(localUrl: string): Promise<TunnelStart> {
    if (this.o.waitFor) await this.o.waitFor.catch(() => {});
    await this.stop();
    const program = this.o.program;
    if (program === null || !existsSync(program)) return { ok: false, problem: 'tunnel-missing', detail: null };
    try {
      rmSync(this.o.homeDir, { recursive: true, force: true });
      mkdirSync(this.o.homeDir, { recursive: true });
    } catch (e) {
      return { ok: false, problem: 'tunnel-failed', detail: `its folder could not be made (${(e as NodeJS.ErrnoException).code ?? 'error'})` };
    }
    const env: NodeJS.ProcessEnv = {};
    for (const [k, v] of Object.entries(this.o.env ?? process.env)) if (!/^TUNNEL_/i.test(k)) env[k] = v;
    env.HOME = this.o.homeDir;
    env.USERPROFILE = this.o.homeDir;
    const args = ['tunnel', '--no-autoupdate', '--metrics', METRICS_AT, '--url', localUrl];
    // Through the launcher (R-s7's fallback) the program runs in a Windows job of its own that ends it when MiniDJ,
    // the launcher's parent, ends; the launcher gives it this environment, its arguments and its own output as they are.
    const launcher = this.o.launcher ?? null;
    const [file, fileArgs] = launcher === null ? [program, args] : [launcher, ['tunnel', 'run', '--parent', String(process.pid), '--program', program, '--', ...args]];
    const isScript = (p: string) => p.toLowerCase().endsWith('.mjs');
    if (isScript(program) || isScript(file)) env.ELECTRON_RUN_AS_NODE = '1';
    this.lines = [];
    const t0 = performance.now();

    return new Promise<TunnelStart>((resolve) => {
      let settled = false;
      let timedOut = false;
      let url: string | null = null;
      let registered = false;
      let ready = false;
      let metricsPort: number | null = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (r: TunnelStart) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(r);
      };
      let child: ChildProcess;
      try {
        child = spawn(isScript(file) ? process.execPath : file, isScript(file) ? [file, ...fileArgs] : fileArgs, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (e) {
        finish(spawnProblem(e));
        return;
      }
      child.once('error', (e) => {
        // An error before the program ever ran means it could not be started.
        if (child.pid === undefined) finish(spawnProblem(e));
      });
      if (child.pid === undefined) return;
      runningChildren.add(child);
      this.child = child;
      // The pid file holds the program's own process id: started directly, the child's; through the launcher, the
      // one it reports first.
      if (launcher === null) this.writePidFile(child.pid);
      const onLine = (line: string) => {
        this.lines.push(line);
        if (this.lines.length > TUNNEL_LINES_KEPT) this.lines.splice(0, this.lines.length - TUNNEL_LINES_KEPT);
        url ??= parseTunnelUrl(line);
        metricsPort ??= parseMetricsPort(line);
        if (isRegisteredLine(line)) registered = true;
        // Ready only while the program still runs and its time has not run out: Node may report its end before its
        // last lines are read, and a line read after the time limit ended it is not a link that works either. Its
        // close then answers why it ended.
        if (!settled && url !== null && registered && child.exitCode === null && child.signalCode === null && !timedOut) {
          ready = true;
          finish({ ok: true, url, ms: Math.round(performance.now() - t0) });
        }
        // Once its link is up (and its metrics port known), its connection to Cloudflare is watched.
        if (ready && metricsPort !== null) this.watchConnection(child, metricsPort);
      };
      // Through the launcher, its own first line comes before anything of the program's: the program's process id, or
      // why the program could not start (missing, or blocked).
      let reported = launcher === null;
      createInterface({ input: child.stdout! }).on('line', (line) => {
        if (reported) {
          onLine(line);
          return;
        }
        reported = true;
        const report = parseLaunchReport(line);
        if (report === null) onLine(line);
        // Read after the launcher has already ended (a program that failed at once): no pid file is left behind.
        else if ('pid' in report) { if (this.child === child) this.writePidFile(report.pid); }
        else finish({ ok: false, problem: report.missing ? 'tunnel-missing' : 'tunnel-blocked', detail: scrubTunnelLine(report.error) });
      });
      createInterface({ input: child.stderr! }).on('line', onLine);
      child.once('exit', (code) => {
        runningChildren.delete(child);
        this.unwatch(child);
        if (this.child === child) {
          this.child = null;
          this.removePidFile();
        }
        if (settled && !timedOut && !this.stopping.has(child)) this.emit('exit', code);
      });
      // A program that ended before its link was up is answered for once everything it printed has been read (its
      // last line says why). If that never comes, the time limit still answers.
      child.once('close', (code: number | null) => {
        if (timedOut) finish({ ok: false, problem: 'tunnel-timeout', detail: this.errorLine() });
        else if (!settled) finish(this.failure(code, this.stopping.has(child)));
      });
      // Not ready in time: ended, and the answer given once it has gone (or STOP_WAIT_MS later, killed outright).
      timer = setTimeout(() => {
        if (settled) return;
        timedOut = true;
        this.stopping.add(child);
        child.kill();
        setTimeout(() => {
          if (settled) return;
          try {
            child.kill('SIGKILL');
          } catch {
            // Gone.
          }
          finish({ ok: false, problem: 'tunnel-timeout', detail: this.errorLine() });
        }, STOP_WAIT_MS);
      }, this.o.readyMs ?? READY_MS);
    });
  }

  /**
   * Ends the program, if it runs, waiting for its end (at most 2 s), and removes the pid file. While a stop is
   * under way, a second call (and so every start) waits for it: two programs never overlap, and the old one's
   * end never removes the pid file of a newer one.
   */
  stop(): Promise<void> {
    const child = this.child;
    if (child === null) return this.ending ?? Promise.resolve();
    this.child = null;
    this.stopping.add(child);
    this.unwatch(child);
    const ending = (async () => {
      if (child.exitCode === null && child.signalCode === null) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            try {
              child.kill('SIGKILL');
            } catch {
              // Gone.
            }
            resolve();
          }, STOP_WAIT_MS);
          child.once('exit', () => {
            clearTimeout(timer);
            resolve();
          });
          try {
            child.kill();
          } catch {
            clearTimeout(timer);
            resolve();
          }
        });
      }
      if (this.child === null) this.removePidFile();
    })();
    this.ending = ending;
    void ending.finally(() => {
      if (this.ending === ending) this.ending = null;
    });
    return ending;
  }

  /**
   * While `child`'s link is up: asks its readiness answer (GET /ready on its metrics port: 200 while it has a
   * connection to Cloudflare, 503 while it has none) every second, and emits 'connection' whenever that changes. A
   * question not answered within 2 s counts as no connection. Nothing of it is kept or written anywhere.
   */
  private watchConnection(child: ChildProcess, port: number): void {
    if (this.watch?.child === child || this.child !== child) return;
    this.unwatch();
    const w = { child, timer: setInterval(() => ask(), CONNECTION_ASK_EVERY_MS), asking: null as ClientRequest | null, connected: true };
    w.timer.unref?.();
    this.watch = w;
    const ask = () => {
      if (w.asking !== null || this.watch !== w) return;
      let answered = false;
      const answer = (connected: boolean) => {
        if (answered) return;
        answered = true;
        w.asking = null;
        if (this.watch !== w || connected === w.connected) return;
        w.connected = connected;
        this.emit('connection', connected);
      };
      const req = httpGet({ host: '127.0.0.1', port, path: '/ready', agent: false, timeout: CONNECTION_ASK_MS }, (res) => {
        res.resume();
        answer(res.statusCode === 200);
      });
      req.on('timeout', () => {
        req.destroy();
        answer(false);
      });
      req.on('error', () => answer(false));
      w.asking = req;
    };
  }

  /** Ends the connection watch (only `child`'s, when given). */
  private unwatch(child?: ChildProcess): void {
    const w = this.watch;
    if (w === null || (child !== undefined && w.child !== child)) return;
    this.watch = null;
    clearInterval(w.timer);
    w.asking?.destroy();
  }

  /**
   * Why a program ended before its link was up, saying whose failure it is: Cloudflare refusing new quick tunnels
   * for now (tunnel-busy), else a failure to make the link (tunnel-failed), with its scrubbed line as the detail.
   */
  private failure(code: number | null, stopped: boolean): TunnelStart {
    const busy = this.lines.findLast(isBusyLine);
    if (busy !== undefined) return { ok: false, problem: 'tunnel-busy', detail: scrubTunnelLine(busy.trim()) };
    return { ok: false, problem: 'tunnel-failed', detail: this.errorLine() ?? (stopped ? 'stopped' : `exit code ${code ?? 'none'}`) };
  }

  /** The program's last error line, scrubbed of links and addresses, or null. */
  private errorLine(): string | null {
    for (let i = this.lines.length - 1; i >= 0; i--) {
      const line = this.lines[i]!;
      if (/\bERR\b|error=/i.test(line)) return scrubTunnelLine(line.trim());
    }
    return null;
  }

  private writePidFile(pid: number): void {
    try {
      writeFileSync(this.o.pidFile, String(pid));
    } catch {
      // The app's own end still ends it.
    }
  }

  private removePidFile(): void {
    try {
      rmSync(this.o.pidFile, { force: true });
    } catch {
      // The next start's clean-up finds a process that is no longer there.
    }
  }
}

function spawnProblem(e: unknown): TunnelStart {
  const code = (e as NodeJS.ErrnoException).code ?? null;
  return { ok: false, problem: code === 'ENOENT' ? 'tunnel-missing' : 'tunnel-blocked', detail: code };
}
