import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { HelperCommand } from './helperPath';

/** The helper could not be started at all (missing, not executable). */
export class SpawnError extends Error {}
/** The helper did not finish within its time and was killed. */
export class TimeoutError extends Error {}

export interface JsonResult { code: number; json: unknown }

/** More output than any helper command prints; beyond it the run is a failure. */
const MAX_OUTPUT = 1 << 20;

/** Helper runs not finished yet, with their arguments. */
const running = new Map<ChildProcess, string[]>();

/** The runs that give the music back to the speakers: these may finish after the app is gone. */
function letsGo(args: readonly string[]): boolean {
  const [group, sub, op] = args;
  return group === 'audio' && ((sub === 'cable' && op === 'off') || (sub === 'route' && op === 'clear'));
}

/** Long-running helpers started through a spawner and not ended yet. */
const longRunning = new Set<ChildProcess>();

/**
 * For the app's last moments: kills every helper run still going, except those that switch the
 * cable off or clear a route, and every long-running helper. A switch-on or a route that finished
 * after MiniDJ is gone would put the music on a cable nobody hears.
 */
export function endRunsForExit(): void {
  for (const [child, args] of running) {
    if (letsGo(args)) continue;
    running.delete(child);
    child.kill();
  }
  for (const child of longRunning) child.kill();
  longRunning.clear();
}

/** A long-running helper: lines to its input, lines from its output, and its end. */
export interface ChildLike { stdin: { write(s: string): boolean; end(): void }; onLine(cb: (line: string) => void): void; onExit(cb: (code: number | null) => void): void; kill(): void }
export type Spawner = (args: string[]) => ChildLike;

/**
 * Starts long-running helpers with line input and output. A child that cannot be started ends at
 * once with code null; `onExit` comes after its last line. Writing to a child that has ended is
 * ignored (false). Every child still running when the app ends is killed (see `endRunsForExit`).
 */
export function makeSpawner(helper: HelperCommand): Spawner {
  return (args) => {
    const child = spawn(helper.command, [...helper.prefix, ...args], {
      env: { ...process.env, ...helper.env },
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });
    longRunning.add(child);
    const lineListeners: ((line: string) => void)[] = [];
    const exitListeners: ((code: number | null) => void)[] = [];
    let ended = false;
    let exitCode: number | null = null;
    const end = (code: number | null) => {
      if (ended) return;
      ended = true;
      exitCode = code;
      longRunning.delete(child);
      for (const cb of exitListeners.splice(0)) cb(code);
    };
    // A child that has gone may still be written to before its end is seen.
    child.stdin!.on('error', () => {});
    createInterface({ input: child.stdout! }).on('line', (line) => {
      for (const cb of lineListeners) cb(line);
    });
    child.once('error', () => {
      // An error before the process ever ran means it could not be started: no 'close' follows.
      if (child.pid === undefined) end(null);
    });
    child.once('close', (code) => end(code));
    return {
      stdin: {
        write: (s) => (!ended && child.stdin!.writable ? child.stdin!.write(s) : false),
        end: () => { child.stdin!.end(); },
      },
      onLine: (cb) => { lineListeners.push(cb); },
      onExit: (cb) => { if (ended) cb(exitCode); else exitListeners.push(cb); },
      kill: () => { child.kill(); },
    };
  };
}

/**
 * Runs the helper once with `args` and resolves with its exit code and the JSON on the last line
 * it printed (null if it printed none that parses). Rejects with SpawnError when it cannot be
 * started, TimeoutError when it has not ended within `timeoutMs` (it is killed), and Error for
 * anything else. No console window is shown. When the app ends, see `endRunsForExit`.
 */
export function runJson(helper: HelperCommand, args: string[], timeoutMs: number): Promise<JsonResult> {
  return new Promise((resolve, reject) => {
    let out = '';
    let settled = false;
    const finish = (f: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      f();
    };
    const child = spawn(helper.command, [...helper.prefix, ...args], {
      env: { ...process.env, ...helper.env },
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    running.set(child, args);
    const timer = setTimeout(() => {
      finish(() => reject(new TimeoutError(`helper ${args.join(' ')} did not answer within ${timeoutMs} ms`)));
      child.kill();
    }, timeoutMs);
    child.stdout!.setEncoding('utf8');
    child.stdout!.on('data', (chunk: string) => {
      out += chunk;
      if (out.length > MAX_OUTPUT) {
        finish(() => reject(new Error(`helper ${args.join(' ')} printed too much`)));
        child.kill();
      }
    });
    child.once('error', (e: NodeJS.ErrnoException) => {
      // An error before the process ever ran means it could not be started.
      if (child.pid === undefined) {
        running.delete(child);
        finish(() => reject(new SpawnError(`helper could not be started: ${e.message}`)));
      } else {
        finish(() => reject(e));
      }
    });
    child.once('close', (code, signal) => {
      running.delete(child);
      finish(() => resolve({ code: code ?? (signal ? -1 : 0), json: lastJsonLine(out) }));
    });
  });
}

function lastJsonLine(text: string): unknown {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');
  const last = lines.at(-1);
  if (last === undefined) return null;
  try {
    return JSON.parse(last) as unknown;
  } catch {
    return null;
  }
}
