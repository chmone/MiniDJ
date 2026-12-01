#!/usr/bin/env node
// Runs the Windows proofs (P1 to P24) against a built helper:
//
//   node tests/windows/proofs.mjs [--this-machine-is-throwaway] <path-to-minidj-helper.exe>
//
// The proofs change the machine: they create and remove a local user and grant it a logon right,
// switch sound devices and defaults, and inject key presses. They therefore refuse to run (exit 2)
// unless GITHUB_ACTIONS is "true" or --this-machine-is-throwaway is given.
//
// Expects the runner set up by tests/windows/setup-audio.ps1: VB-CABLE installed and switched on, and
// a second playback device named Scream that is the default. Writes windows-proofs.json and
// windows-proofs.log to the current directory, appends a table to $GITHUB_STEP_SUMMARY, prints one
// line per proof at the very end of its output and exits 1 if any required proof failed.
//
// Every proof sets up its own preconditions and ends every process it started, whether it passes,
// fails or runs out of time. One proof failing never stops the others.
//
// The helper's test commands (`test tone`, `test listen`, `test witness`, `test sendkeys`,
// `test muted-capture`) run only in a test run: each helper started with one of them gets
// MINIDJ_TEST=1 (helperEnv), and no other helper does.

import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ---------------------------------------------------------------------------------------------
// Constants

const HEARD_DB = -45; // "hears it": toneDb > -45
const SILENT_DB = -70; // "does not hear it": toneDb < -70
const CABLE = 'VB-Audio Virtual Cable';
const CABLE_OUT = 'CABLE Output';
const SPEAKER = 'Scream';
const LISTEN_SECONDS = 2;
const DEADLINE_MS = 15 * 60 * 1000;
const OUT_JSON = 'windows-proofs.json';
const OUT_LOG = 'windows-proofs.log';
const SETUP_JSON = process.env.MINIDJ_SETUP_JSON || 'windows-setup.json';
const WIN = process.platform === 'win32';

const THROWAWAY_FLAG = '--this-machine-is-throwaway';
const cliArgs = process.argv.slice(2);
// This must stay ahead of everything else: nothing may be started or written before it.
if (process.env.GITHUB_ACTIONS !== 'true' && !cliArgs.includes(THROWAWAY_FLAG)) {
  console.error(
    'proofs: refusing to run. The proofs create and remove a local user and grant it a logon right, ' +
      'switch sound devices and defaults, and inject key presses. They are for a throwaway GitHub Actions ' +
      `runner. To run them on another machine you are prepared to discard, pass ${THROWAWAY_FLAG}.`,
  );
  process.exit(2);
}
const positional = cliArgs.filter((a) => a !== THROWAWAY_FLAG);
const helperArg = positional[0];
if (!helperArg || positional.length > 1) {
  console.error(`usage: node tests/windows/proofs.mjs [${THROWAWAY_FLAG}] <path-to-helper>`);
  process.exit(1);
}
const helperPath = path.resolve(helperArg);
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minidj-proofs-'));
const t00 = Date.now();
const now = () => Date.now();

fs.writeFileSync(OUT_LOG, '');
function log(text) {
  const line = `[${((now() - t00) / 1000).toFixed(1).padStart(6)}s] ${text}\n`;
  try {
    fs.appendFileSync(OUT_LOG, line);
  } catch {
    // The log is a convenience; the proofs go on without it.
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clip = (text, n = 600) => (text.length > n ? `${text.slice(0, n)}…` : text);
const db = (v) => (typeof v === 'number' ? `${v.toFixed(1)} dB` : 'no reading');
const heard = (v) => typeof v === 'number' && v > HEARD_DB;
const silent = (v) => typeof v === 'number' && v < SILENT_DB;

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** A failed precondition: the proof could not get the machine into the state it needs. */
class Precondition extends Error {}
/** The key proofs cannot run on this machine at all. */
class CannotRun extends Error {}
/** The proof was stopped (time limit or deadline); its remaining steps must not run. */
class Aborted extends Error {}

// ---------------------------------------------------------------------------------------------
// Processes

/**
 * The environment the helper runs `args` with. Its `test` commands run only in a test run, so a helper given one of
 * them, and only such a helper, gets MINIDJ_TEST=1; every other command runs without it.
 */
function helperEnv(args) {
  const env = { ...process.env };
  delete env.MINIDJ_TEST;
  if (String(args[0]) === 'test') env.MINIDJ_TEST = '1';
  return env;
}

/** A started process with its standard output split into lines (each parsed as JSON when it is). `env` is its environment (this process's when not given). */
class Proc {
  constructor(label, file, args, env) {
    this.label = label;
    this.lines = [];
    this.stderr = '';
    this.exit = null;
    this.listeners = new Set();
    this.startedAt = now();
    let child;
    try {
      child = spawn(file, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, ...(env ? { env } : {}) });
    } catch (e) {
      this.exit = { code: null, error: e.message };
      this.done = Promise.resolve(this.exit);
      return;
    }
    this.child = child;
    this.pid = child.pid;
    let buf = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        this.addLine(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      this.stderr += chunk;
    });
    child.stdin.on('error', () => {});
    this.done = new Promise((resolve) => {
      let settled = false;
      const finish = (exit) => {
        if (settled) return;
        settled = true;
        if (buf.trim()) this.addLine(buf);
        buf = '';
        this.exit = exit;
        this.notify();
        resolve(exit);
      };
      child.on('error', (e) => finish({ code: null, error: e.message }));
      child.on('close', (code, signal) => finish({ code, signal }));
      // A grandchild holding the pipes open must not keep the process looking alive.
      child.on('exit', (code, signal) => setTimeout(() => finish({ code, signal }), 1000));
    });
  }

  addLine(raw) {
    const text = raw.replace(/\r$/, '');
    if (!text.trim()) return;
    const line = { t: now() - this.startedAt, text, json: parseJson(text) };
    this.lines.push(line);
    log(`  ${this.label} [${this.pid}] > ${clip(text, 300)}`);
    this.notify();
  }

  notify() {
    for (const listener of [...this.listeners]) listener();
  }

  /** The first line from index `from` on that satisfies `pred`, or null on timeout or exit. */
  waitFor(pred, ms, from = 0) {
    return new Promise((resolve) => {
      let timer;
      const stop = (value) => {
        clearTimeout(timer);
        this.listeners.delete(check);
        resolve(value);
      };
      const check = () => {
        for (let i = from; i < this.lines.length; i++) {
          if (pred(this.lines[i])) {
            stop(this.lines[i]);
            return true;
          }
        }
        if (this.exit) {
          stop(null);
          return true;
        }
        return false;
      };
      timer = setTimeout(() => stop(null), ms);
      if (!check()) this.listeners.add(check);
    });
  }

  write(text) {
    if (this.child && !this.exit) this.child.stdin.write(text);
  }

  endInput() {
    if (this.child && !this.exit) this.child.stdin.end();
  }

  kill() {
    if (!this.child || this.exit) return;
    killTree(this.pid);
  }

  summary() {
    const out = this.lines.map((l) => l.text).join(' | ');
    const exit = this.exit ? exitText(this.exit) : 'still running';
    return `${exit}; output: ${clip(out || '(none)')}${this.stderr.trim() ? `; stderr: ${clip(this.stderr.trim(), 300)}` : ''}`;
  }
}

function exitText(exit) {
  if (exit.error) return `could not run (${exit.error})`;
  if (exit.code === null) return `ended by ${exit.signal ?? 'a signal'}`;
  return `exit ${exit.code}`;
}

/** Ends a process and everything it started. */
function killTree(pid) {
  if (!pid) return null;
  if (WIN) {
    const r = spawnSync('taskkill', ['/F', '/T', '/PID', String(pid)], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim(), error: r.error?.message };
  }
  try {
    process.kill(pid, 'SIGKILL');
    return { code: 0, out: '' };
  } catch (e) {
    return { code: 1, out: e.message };
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

async function finish(proc, timeoutMs) {
  const timer = { id: null };
  const outcome = await Promise.race([
    proc.done.then(() => 'done'),
    new Promise((resolve) => {
      timer.id = setTimeout(() => resolve('timeout'), timeoutMs);
    }),
  ]);
  clearTimeout(timer.id);
  if (outcome === 'timeout') {
    proc.kill();
    await Promise.race([proc.done, sleep(5000)]);
  }
  const jsonLines = proc.lines.filter((l) => l.json !== null);
  return {
    code: proc.exit?.code ?? null,
    error: proc.exit?.error,
    timedOut: outcome === 'timeout',
    lines: proc.lines.map((l) => l.text),
    json: jsonLines.length ? jsonLines[jsonLines.length - 1].json : null,
    stderr: proc.stderr,
    endMs: now(),
  };
}

function resultText(r) {
  const head = r.timedOut ? 'timed out' : r.error ? `could not run (${r.error})` : `exit ${r.code}`;
  const out = r.lines.join(' | ');
  return `${head}: ${clip(out || '(no output)')}${r.stderr.trim() ? ` stderr: ${clip(r.stderr.trim(), 300)}` : ''}`;
}

// ---------------------------------------------------------------------------------------------
// Proof context: what a proof started, what it must undo, and what it measured

function makeCtx(id, transcript = []) {
  const ctx = {
    id,
    transcript,
    procs: [],
    cleanups: [],
    aborted: false,
    data: {},
    step: '',
  };
  ctx.check = () => {
    if (ctx.aborted) throw new Aborted('stopped');
  };
  ctx.note = (text) => {
    ctx.transcript.push(text);
    log(`[${id}] ${text}`);
  };
  ctx.spawn = (label, file, args, { long = true, env } = {}) => {
    ctx.check();
    const p = new Proc(label, file, args, env);
    p.long = long;
    ctx.procs.push(p);
    if (long) ctx.note(`started ${label} (pid ${p.pid ?? 'none'})`);
    return p;
  };
  ctx.start = (args) => ctx.spawn(`helper ${args.join(' ')}`, helperPath, args.map(String), { env: helperEnv(args) });
  ctx.exec = async (file, args, { timeoutMs = 30000, label, env } = {}) => {
    const name = label ?? [file, ...args].join(' ');
    const p = ctx.spawn(name, file, args.map(String), { long: false, env });
    const r = await finish(p, timeoutMs);
    ctx.note(`$ ${name} -> ${resultText(r)}`);
    ctx.check();
    return r;
  };
  ctx.helper = (args, opts = {}) => ctx.exec(helperPath, args, { ...opts, label: `helper ${args.join(' ')}`, env: helperEnv(args) });
  ctx.sleep = async (ms) => {
    ctx.check();
    await sleep(ms);
    ctx.check();
  };
  ctx.onCleanup = (fn) => ctx.cleanups.push(fn);
  ctx.at = (step) => {
    ctx.step = step;
    ctx.note(`-- ${step}`);
  };
  return ctx;
}

async function cleanUp(ctx) {
  ctx.aborted = true;
  const c = makeCtx(`${ctx.id} cleanup`, ctx.transcript);
  for (const fn of [...ctx.cleanups].reverse()) {
    try {
      await Promise.race([Promise.resolve().then(() => fn(c)), sleep(20000)]);
    } catch (e) {
      c.note(`cleanup step failed: ${e.message}`);
    }
  }
  for (const p of [...ctx.procs, ...c.procs]) {
    if (p.long) ctx.transcript.push(`output of ${p.label} (pid ${p.pid ?? 'none'}): ${p.summary()}`);
    p.kill();
  }
  await Promise.race([Promise.all([...ctx.procs, ...c.procs].map((p) => p.done)), sleep(10000)]);
}

// ---------------------------------------------------------------------------------------------
// Sound helpers

async function devices(ctx) {
  const r = await ctx.helper(['audio', 'devices']);
  if (r.code !== 0 || !Array.isArray(r.json?.render)) throw new Precondition(`audio devices failed: ${resultText(r)}`);
  return r.json;
}

const defaultRender = (d) => d.render.find((e) => e.default) ?? null;
const screamIsDefault = (d) => Boolean(defaultRender(d)?.name.includes(SPEAKER));

async function cableState(ctx) {
  const r = await ctx.helper(['audio', 'cable', 'status']);
  const extra = Array.isArray(r.json?.extra) ? r.json.extra.map((e) => `${e.name}: ${e.state}`) : [];
  const extraStates = Array.isArray(r.json?.extra) ? r.json.extra.map((e) => e.state) : [];
  return { code: r.code, render: r.json?.render?.state ?? null, capture: r.json?.capture?.state ?? null, extra, extraStates };
}

/** Polls `audio cable status` until both sides are in `state` or `ms` pass. */
async function waitCable(ctx, state, ms, t0 = now()) {
  let last;
  for (;;) {
    last = await cableState(ctx);
    // Every endpoint with the cable's name must follow, not only the two sides.
    if (last.render === state && last.capture === state && last.extraStates.every((e) => e === state)) return { ok: true, ms: now() - t0, last };
    if (now() - t0 >= ms) return { ok: false, ms: null, last };
    await ctx.sleep(250);
  }
}

/** `audio cable on|off`, then waits up to `waitMs` for the status to agree. */
async function cableSwitch(ctx, on, waitMs = 5000) {
  const t0 = now();
  const r = await ctx.helper(['audio', 'cable', on ? 'on' : 'off']);
  const immediate = { render: r.json?.render?.state ?? null, capture: r.json?.capture?.state ?? null };
  const w = await waitCable(ctx, on ? 'active' : 'disabled', waitMs, t0);
  return { code: r.code, immediate, ok: r.code === 0 && w.ok, ms: w.ms, last: w.last, error: r.json?.error };
}

const stateText = (s) => `render ${s?.render ?? '?'}, capture ${s?.capture ?? '?'}${s?.extra?.length ? `, also ${s.extra.join(', ')}` : ''}`;

/** The preconditions of every sound proof: cable on, Scream the default playback device. */
async function audioBase(ctx) {
  const c = await cableSwitch(ctx, true);
  if (!c.ok) throw new Precondition(`the cable could not be switched on (exit ${c.code}, ${stateText(c.last)})`);
  await ctx.helper(['audio', 'default-set', '--match', SPEAKER]);
  const d = await devices(ctx);
  if (!screamIsDefault(d)) throw new Precondition(`Scream could not be made the default (default: ${defaultRender(d)?.name ?? 'none'})`);
}

/** Starts `test tone`, waits for its pid line and, unless told not to, clears any route it inherited. */
async function startTone(ctx, hz, { clear = true } = {}) {
  const p = ctx.start(['test', 'tone', '--hz', hz, '--seconds', 120]);
  const line = await p.waitFor((l) => typeof l.json?.pid === 'number', 10000);
  ctx.check();
  if (!line) throw new Precondition(`test tone at ${hz} Hz did not start: ${p.summary()}`);
  const tone = { proc: p, pid: line.json.pid, hz };
  ctx.onCleanup(async (c) => {
    if (!p.exit) await c.helper(['audio', 'route', 'clear', '--pid', tone.pid], { timeoutMs: 10000 });
    p.kill();
  });
  if (clear) await ctx.helper(['audio', 'route', 'clear', '--pid', tone.pid]);
  return tone;
}

async function listen(ctx, where, hz) {
  const args =
    where === 'cable'
      ? ['test', 'listen', '--capture', CABLE_OUT, '--hz', hz, '--seconds', LISTEN_SECONDS]
      : ['test', 'listen', '--loopback', SPEAKER, '--hz', hz, '--seconds', LISTEN_SECONDS];
  const startedAt = now();
  const r = await ctx.helper(args, { timeoutMs: 20000 });
  // A reading counts only when the helper says it recorded: exit 0 with a number.
  const db = r.code === 0 && typeof r.json?.toneDb === 'number' ? r.json.toneDb : null;
  return { db, code: r.code, startedAt, endMs: r.endMs };
}

/** How far apart overlapping listening attempts are started. */
const STAGGER_MS = 500;

/**
 * "Within `limitS` seconds of `t0`": starts an `attempt` every half second, overlapping, until one
 * passes or no new attempt could still end inside the limit. An attempt's time is when its recording
 * ended: a tone that comes back part-way through the measured half can already lift its level over
 * the "heard" line, so only the end of the recording is a time by which the tone was certainly heard.
 */
async function within(ctx, t0, limitS, attempt) {
  const limitMs = limitS * 1000;
  const attempts = [];
  const running = new Set();
  let best = null;
  const launch = () => {
    const startedMs = now() - t0;
    const p = attempt()
      .then(
        (a) => {
          const ms = Math.max(0, a.endMs - t0);
          attempts.push({ ms, startedMs, ...a.values });
          if (a.ok && (best === null || ms < best.ms)) best = { ms, values: a.values };
        },
        (e) => attempts.push({ error: e.message }),
      )
      .finally(() => running.delete(p));
    running.add(p);
  };
  do {
    launch();
    await sleep(STAGGER_MS);
  } while (!ctx.aborted && !(best && best.ms <= limitMs) && now() - t0 < limitMs - LISTEN_SECONDS * 1000);
  await Promise.all(running);
  ctx.check();
  attempts.sort((a, b) => (a.ms ?? 0) - (b.ms ?? 0));
  const last = attempts.filter((a) => a.ms !== undefined).at(-1);
  const values = (a) => (a ? Object.fromEntries(Object.entries(a).filter(([k]) => k !== 'ms' && k !== 'startedMs')) : {});
  if (best && best.ms <= limitMs) return { ok: true, ms: best.ms, attempts, last: best.values };
  if (best) return { ok: false, ms: null, lateMs: best.ms, attempts, last: best.values };
  return { ok: false, ms: null, attempts, last: values(last) };
}

const heardOn = (ctx, where, hz = 440) => async () => {
  const l = await listen(ctx, where, hz);
  return { ok: heard(l.db), endMs: l.endMs, values: { [where]: l.db } };
};

/** Heard on one side and not heard on the other, in recordings made at the same time. */
const onlyOn = (ctx, where, hz = 440) => async () => {
  const other = where === 'cable' ? 'scream' : 'cable';
  const [a, b] = await Promise.all([listen(ctx, where, hz), listen(ctx, other, hz)]);
  return { ok: heard(a.db) && silent(b.db), endMs: Math.max(a.endMs, b.endMs), values: { [where]: a.db, [other]: b.db } };
};

function withinText(w, what, limitS) {
  if (w.ok) return `${what} after ${w.ms} ms`;
  if (w.lateMs !== undefined) return `${what} only after ${w.lateMs} ms (limit ${limitS} s)`;
  return `not ${what} within ${limitS} s`;
}

/** "Full level": the -12 dBFS tone, allowing for some loss on the way. */
const FULL_DB = -20;
/** A level is a number only when the recording worked; `null > FULL_DB` would be true in JavaScript. */
const fullLevel = (v) => typeof v === 'number' && v > FULL_DB;

/**
 * Fail-open means the tone comes back and stays back. After the first detection (`w`), a further
 * recording, started only now and so measuring a stretch that begins after the reported time, must
 * hear the tone at full level. Also reports when the first full-level recording ended, counting only
 * recordings whose measured half began at or after the first detection (a recording's measured half
 * begins at least LISTEN_SECONDS / 2 after it was started).
 */
async function staysBack(ctx, t0, w, where, hz) {
  if (!w.ok) return { ok: false, text: '' };
  const confirm = await listen(ctx, where, hz);
  const confirmMs = confirm.endMs - t0;
  const half = (LISTEN_SECONDS * 1000) / 2;
  const later = w.attempts.filter((a) => typeof a.startedMs === 'number' && a.startedMs + half >= w.ms && fullLevel(a[where]));
  const ends = later.map((a) => a.ms);
  if (fullLevel(confirm.db)) ends.push(confirmMs);
  const firstFullMs = ends.length ? Math.min(...ends) : null;
  const ok = fullLevel(confirm.db);
  ctx.data.staysBack = { confirmDb: confirm.db, confirmMs, firstFullMs, fullDb: FULL_DB };
  const text = ok
    ? `; stays back: ${db(confirm.db)} in a later recording ending at ${confirmMs} ms; first full-level recording ended at ${firstFullMs} ms`
    : `; did NOT stay back: a later recording ending at ${confirmMs} ms read ${db(confirm.db)} (full level is above ${FULL_DB} dB)`;
  return { ok, text };
}

const levels = (values) =>
  Object.entries(values ?? {})
    .map(([k, v]) => `${k === 'scream' ? 'Scream' : k} ${db(v)}`)
    .join(', ');

/** Routes the tone to the cable and waits until it is heard there (a precondition). */
async function routeToCable(ctx, tone, limitS = 5) {
  const t0 = now();
  const r = await ctx.helper(['audio', 'route', 'set', '--pid', tone.pid]);
  if (r.code !== 0) throw new Precondition(`audio route set --pid ${tone.pid} failed: ${resultText(r)}`);
  // Routed means it has left Scream too, or a fail-open proof could pass without anything moving back.
  const w = await within(ctx, t0, limitS, onlyOn(ctx, 'cable', tone.hz));
  ctx.data.routedOnCable = { ms: w.ms, last: w.last };
  if (!w.ok) throw new Precondition(`after routing, the tone was not on the cable alone within ${limitS} s (${levels(w.last)})`);
}

// ---------------------------------------------------------------------------------------------
// Guard helpers

/** Rewrites a beat file with `ok <n>` twice a second until stopped. */
class Beater {
  constructor(file) {
    this.file = file;
    this.n = 0;
    this.last = null;
    this.beat();
    this.timer = setInterval(() => this.beat(), 500);
  }

  beat() {
    this.n += 1;
    try {
      fs.writeFileSync(this.file, `ok ${this.n}`);
      this.last = now();
    } catch {
      // A missed beat is what the guard is there to notice.
    }
  }

  stop() {
    clearInterval(this.timer);
  }
}

function beatFile(ctx, tag) {
  const file = path.join(workDir, `${ctx.id}-${tag}.beat`);
  fs.rmSync(file, { force: true });
  fs.rmSync(`${file}.log`, { force: true });
  return file;
}

function startBeating(ctx, file) {
  const beater = new Beater(file);
  ctx.onCleanup(() => beater.stop());
  return beater;
}

/** Starts `guard watch` (which detaches a copy of itself) and makes sure the copy is ended afterwards. */
async function launchGuard(ctx, parentPid, beater) {
  const r = await ctx.helper(['guard', 'watch', '--parent', parentPid, '--beat-file', beater.file]);
  const pid = r.json?.pid;
  if (r.code !== 0 || typeof pid !== 'number') throw new Precondition(`guard watch did not start: ${resultText(r)}`);
  registerGuard(ctx, pid, beater);
  return pid;
}

function registerGuard(ctx, pid, beater) {
  ctx.onCleanup(async (c) => {
    beater.stop();
    if (!isAlive(pid)) return;
    try {
      fs.writeFileSync(beater.file, 'stop');
    } catch {
      // Ended below either way.
    }
    await sleep(800);
    if (isAlive(pid)) c.note(`guard ${pid} still running after stop: ${JSON.stringify(killTree(pid))}`);
  });
}

function guardLog(file) {
  try {
    return fs
      .readFileSync(`${file}.log`, 'utf8')
      .split(/\r?\n/)
      .filter((l) => l.trim())
      .map((l) => parseJson(l) ?? { raw: l });
  } catch {
    return [];
  }
}

async function waitGuardLog(ctx, file, pred, ms) {
  const t0 = now();
  for (;;) {
    const entries = guardLog(file);
    if (entries.some(pred)) return entries;
    if (now() - t0 >= ms) return entries;
    await ctx.sleep(250);
  }
}

/** A stand-in for MiniDJ: `cmd /c pause`, kept waiting by an open standard input. */
function startDummy(ctx) {
  const d = ctx.spawn('cmd /c pause', 'cmd', ['/c', 'pause']);
  if (!d.pid) throw new Precondition(`could not start cmd /c pause: ${d.summary()}`);
  return d;
}

function treeKill(ctx, pid) {
  const r = killTree(pid);
  ctx.note(`taskkill /F /T /PID ${pid} -> ${JSON.stringify(r)}`);
  return r;
}

/** Shared by P9 and P10: cable on, Scream default, a tone routed to the cable, a dummy and a guard. */
async function guardScene(ctx) {
  await audioBase(ctx);
  const tone = await startTone(ctx, 440);
  await routeToCable(ctx, tone);
  const dummy = startDummy(ctx);
  const beater = startBeating(ctx, beatFile(ctx, 'guard'));
  const guardPid = await launchGuard(ctx, dummy.pid, beater);
  ctx.data.guardPid = guardPid;
  await ctx.sleep(1500);
  const before = await cableState(ctx);
  if (before.render !== 'active') throw new Precondition(`the cable went off before the test began (${stateText(before)})`);
  return { tone, dummy, beater, guardPid };
}

// ---------------------------------------------------------------------------------------------
// Key helpers

const NUMLOCK_READ = '[console]::NumberLock';
const NUMLOCK_TOGGLE = "(New-Object -ComObject WScript.Shell).SendKeys('{NUMLOCK}')";
/** Holds the Corner HUD's single-instance mutex, as the Corner HUD does while it runs, until it is ended. */
const HOLD_CORNER_HUD = "$m = [System.Threading.Mutex]::new($true, 'Local\\VoicemeeterCornerHUD_OneInstance'); 'held'; Start-Sleep -Seconds 60";

/** Num Lock as PowerShell sees it, in a fresh process: the source the helper is checked against. */
async function readNumLock(ctx) {
  const r = await ctx.exec('pwsh', ['-NoProfile', '-NonInteractive', '-Command', NUMLOCK_READ], {
    timeoutMs: 30000,
    label: `pwsh ${NUMLOCK_READ}`,
  });
  const text = r.lines.join('').trim();
  if (text === 'True') return true;
  if (text === 'False') return false;
  throw new Precondition(`PowerShell could not read Num Lock: ${resultText(r)}`);
}

/** Puts Num Lock into the wanted state with PowerShell, not with the helper. */
async function setNumLock(ctx, on) {
  for (let i = 0; i < 3; i++) {
    if ((await readNumLock(ctx)) === on) return;
    await ctx.exec('pwsh', ['-NoProfile', '-NonInteractive', '-Command', NUMLOCK_TOGGLE], { timeoutMs: 30000, label: 'pwsh SendKeys {NUMLOCK}' });
    await ctx.sleep(300);
  }
  if ((await readNumLock(ctx)) !== on) throw new Precondition(`PowerShell could not turn Num Lock ${on ? 'on' : 'off'}`);
}

const KEY_EVENTS = {
  kp8: (e) => e.scan === 0x48 && (e.flags & 1) === 0,
  kp9: (e) => e.scan === 0x49 && (e.flags & 1) === 0,
  a: (e) => e.vk === 0x41,
  kpmul: (e) => e.scan === 0x37 && (e.flags & 1) === 0,
  kpenter: (e) => e.vk === 0x0d && (e.flags & 1) === 1,
  home: (e) => e.vk === 0x24 && (e.flags & 1) === 1,
  f13: (e) => e.vk === 0x7c,
  f14: (e) => e.vk === 0x7d,
  q: (e) => e.vk === 0x51,
  g: (e) => e.vk === 0x47,
  f12: (e) => e.vk === 0x7b,
};
const sawKey = (events, name) => events.some((e) => typeof e.vk === 'number' && KEY_EVENTS[name](e));
const witnessText = (events) =>
  events
    .filter((e) => typeof e.vk === 'number')
    .map((e) => `vk ${e.vk} scan ${e.scan}${e.flags & 0x80 ? ' up' : ' down'}${e.flags & 1 ? ' ext' : ''}`)
    .join(', ') || 'nothing';
const keyLines = (lines) => lines.filter((l) => typeof l.k === 'string').map((l) => ({ k: l.k, m: l.m, d: l.d }));
const keysText = (lines) => keyLines(lines).map((l) => `${l.k} ${l.d ? 'down' : 'up'} m${l.m}`).join(', ') || 'no keys';
const sameKeys = (got, want) => JSON.stringify(keyLines(got)) === JSON.stringify(want);

let keysUnavailable; // undefined: not checked yet; null: fine; string: why the key proofs cannot run

/** Whether keys can be injected and hooked here at all: the witness must see an `a` nothing swallows. */
async function keysPreflight() {
  const ctx = makeCtx('key check');
  try {
    const w = ctx.start(['test', 'witness', '--seconds', 30]);
    if (!(await w.waitFor((l) => l.json?.ready === true, 10000))) return `test witness did not install its hook: ${w.summary()}`;
    const from = w.lines.length;
    const r = await ctx.helper(['test', 'sendkeys', 'a'], { timeoutMs: 20000 });
    await ctx.sleep(500);
    const events = w.lines.slice(from).map((l) => l.json).filter(Boolean);
    if (!sawKey(events, 'a')) return `the witness saw nothing for a key nothing swallows (test sendkeys a: ${resultText(r)}; witness: ${witnessText(events)})`;
    return null;
  } catch (e) {
    return `the key check itself failed: ${e.message}`;
  } finally {
    await cleanUp(ctx);
  }
}

/** Num Lock set, a witness, then `keys` with `entries`, the switch on and any `extra` fields of the configuration. */
async function keySession(ctx, numLockOn, entries, extra = {}) {
  if (keysUnavailable === undefined) keysUnavailable = await keysPreflight();
  if (keysUnavailable) throw new CannotRun(keysUnavailable);
  await setNumLock(ctx, numLockOn);
  const W = ctx.start(['test', 'witness', '--seconds', 90]);
  if (!(await W.waitFor((l) => l.json?.ready === true, 10000))) throw new Precondition(`test witness did not report ready: ${W.summary()}`);
  ctx.check();
  const K = ctx.start(['keys']);
  ctx.onCleanup(() => K.endInput());
  const ready = await K.waitFor((l) => l.json?.ready === true, 10000);
  ctx.check();
  if (!ready) throw new Precondition(`keys did not report ready: ${K.summary()}`);
  const independent = await readNumLock(ctx);
  ctx.data.ready = ready.json;
  ctx.data.powershellNumLock = independent;
  K.write(`${JSON.stringify({ switchOn: true, entries, ...extra })}\n`);
  await ctx.sleep(400);
  return { W, K, ready: ready.json, independent };
}

async function sendKeys(ctx, s, tokens) {
  const wFrom = s.W.lines.length;
  const kFrom = s.K.lines.length;
  const r = await ctx.helper(['test', 'sendkeys', ...tokens], { timeoutMs: 20000 });
  await ctx.sleep(500);
  const out = {
    code: r.code,
    witness: s.W.lines.slice(wFrom).map((l) => l.json).filter(Boolean),
    keys: s.K.lines.slice(kFrom).map((l) => l.json).filter(Boolean),
  };
  ctx.data.sendkeysExit = r.code;
  ctx.data.keysPrinted = out.keys;
  ctx.data.witnessSaw = witnessText(out.witness);
  return out;
}

const NUMLOCK_OFF_TABLE = [
  { k: 'kp:8', m: 0, nl: true },
  { k: 'kp:enter', m: 0, nl: true },
];
const STAR_TABLE = [{ k: 'kp:*', m: 0, nl: true }];

// ---------------------------------------------------------------------------------------------
// The proofs

const PROOFS = [
  {
    id: 'P1',
    name: 'audio devices lists the cable and Scream as default',
    required: true,
    limitS: 30,
    async run(ctx) {
      const d = await devices(ctx);
      const cableR = d.render.find((e) => e.name.includes(CABLE));
      const cableC = d.capture.find((e) => e.name.includes(CABLE));
      const scream = d.render.find((e) => e.name.includes(SPEAKER));
      ctx.data.render = d.render.map(({ name, state, default: def }) => ({ name, state, default: def }));
      ctx.data.capture = d.capture.map(({ name, state, default: def }) => ({ name, state, default: def }));
      const pass = Boolean(cableR && cableC && scream?.default);
      const parts = [
        `cable playback ${cableR ? `"${cableR.name}" ${cableR.state}` : 'missing'}`,
        `cable recording ${cableC ? `"${cableC.name}" ${cableC.state}` : 'missing'}`,
        `Scream ${scream ? `"${scream.name}" ${scream.default ? 'default' : 'not default'}` : 'missing'}`,
      ];
      return { pass, detail: parts.join(', ') };
    },
  },
  {
    id: 'P2',
    name: 'audio cable off then on',
    required: true,
    limitS: 40,
    async run(ctx) {
      const on0 = await cableSwitch(ctx, true);
      if (!on0.ok) throw new Precondition(`the cable could not be switched on first (${stateText(on0.last)})`);
      ctx.at('off');
      const off = await cableSwitch(ctx, false);
      ctx.at('on');
      const on = await cableSwitch(ctx, true);
      ctx.data.off = { exit: off.code, printed: off.immediate, ms: off.ms };
      ctx.data.on = { exit: on.code, printed: on.immediate, ms: on.ms };
      const pass = off.ok && on.ok;
      const detail =
        `off: exit ${off.code}, printed ${stateText(off.immediate)}, ${off.ok ? `both disabled after ${off.ms} ms` : `status ${stateText(off.last)}`}; ` +
        `on: exit ${on.code}, printed ${stateText(on.immediate)}, ${on.ok ? `both active after ${on.ms} ms` : `status ${stateText(on.last)}`}`;
      return { pass, detail };
    },
  },
  {
    id: 'P3',
    name: 'routing a tone to the cable',
    required: true,
    limitS: 60,
    async run(ctx) {
      await audioBase(ctx);
      const tone = await startTone(ctx, 440);
      ctx.at('before routing');
      const before = await within(ctx, now(), 10, heardOn(ctx, 'scream'));
      ctx.data.before = { ms: before.ms, last: before.last };
      if (!before.ok) return { pass: false, detail: `before routing, not heard on Scream (${levels(before.last)})` };
      ctx.at('route set');
      const t0 = now();
      const r = await ctx.helper(['audio', 'route', 'set', '--pid', tone.pid]);
      ctx.data.routeExit = r.code;
      const after = await within(ctx, t0, 3, onlyOn(ctx, 'cable'));
      ctx.data.after = { ms: after.ms, lateMs: after.lateMs, attempts: after.attempts };
      ctx.at('sessions');
      let sessions = [];
      const s0 = now();
      for (;;) {
        const s = await ctx.helper(['audio', 'sessions']);
        sessions = (s.json?.sessions ?? []).filter((x) => x.pid === tone.pid);
        if (sessions.some((x) => x.device.includes(CABLE)) || now() - s0 > 3000) break;
        await ctx.sleep(300);
      }
      ctx.data.sessions = sessions;
      const onCable = sessions.some((x) => x.device.includes(CABLE));
      const pass = r.code === 0 && after.ok && onCable;
      const detail =
        `before: Scream ${db(before.last.scream)}; route set exit ${r.code}; ` +
        `${withinText(after, 'on the cable alone', 3)} (${levels(after.last)}); ` +
        `sessions of T: ${sessions.map((x) => `${x.device}${x.active ? ' (active)' : ''}`).join('; ') || 'none'}`;
      return { pass, detail };
    },
  },
  {
    id: 'P4',
    name: 'a routed tone comes back to Scream when the cable is switched off',
    required: true,
    limitS: 60,
    async run(ctx) {
      await audioBase(ctx);
      const tone = await startTone(ctx, 440);
      await routeToCable(ctx, tone);
      ctx.at('cable off');
      const t0 = now();
      const off = await ctx.helper(['audio', 'cable', 'off']);
      const w = await within(ctx, t0, 5, heardOn(ctx, 'scream'));
      const back = await staysBack(ctx, t0, w, 'scream', 440);
      ctx.data.offExit = off.code;
      ctx.data.attempts = w.attempts;
      return { pass: off.code === 0 && w.ok && back.ok, detail: `cable off exit ${off.code}; ${withinText(w, 'heard on Scream', 5)} (${levels(w.last)})${back.text}` };
    },
  },
  {
    id: 'P5',
    name: 'switching the cable back on and routing again',
    required: true,
    limitS: 70,
    async run(ctx) {
      await audioBase(ctx);
      const tone = await startTone(ctx, 440);
      await routeToCable(ctx, tone);
      ctx.at('cable off');
      const off = await cableSwitch(ctx, false);
      if (!off.ok) throw new Precondition(`the cable could not be switched off (${stateText(off.last)})`);
      ctx.at('cable on, route set');
      const t0 = now();
      const on = await ctx.helper(['audio', 'cable', 'on']);
      const r = await ctx.helper(['audio', 'route', 'set', '--pid', tone.pid]);
      const w = await within(ctx, t0, 5, heardOn(ctx, 'cable'));
      ctx.data.onExit = on.code;
      ctx.data.routeExit = r.code;
      ctx.data.attempts = w.attempts;
      const pass = on.code === 0 && r.code === 0 && w.ok;
      return { pass, detail: `cable on exit ${on.code}, route set exit ${r.code}; ${withinText(w, 'heard on the cable', 5)} (${levels(w.last)})` };
    },
  },
  {
    id: 'P6',
    name: 'an app with a remembered route that starts while the cable is off is heard on Scream',
    required: true,
    limitS: 90,
    async run(ctx) {
      // 1. The remembered route: tone A is routed to the cable and heard there. A and the late tone
      //    are the same program, so Windows should remember the route for both.
      await audioBase(ctx);
      const a = await startTone(ctx, 440);
      await routeToCable(ctx, a);
      // 2. A ends with its route left in place, then the cable goes off (MiniDJ is gone).
      ctx.at('end A, cable off');
      a.proc.kill();
      await Promise.race([a.proc.done, ctx.sleep(5000)]);
      ctx.check();
      if (!a.proc.exit) throw new Precondition(`tone A (pid ${a.pid}) did not end`);
      const off = await cableSwitch(ctx, false);
      if (!off.ok) throw new Precondition(`the cable could not be switched off (${stateText(off.last)})`);
      // 3. Tone B starts late, with no routing call at all: it must be heard on Scream within 3 s.
      ctx.at('start B');
      const t0 = now();
      const late = await startTone(ctx, 660, { clear: false });
      const w = await within(ctx, t0, 3, heardOn(ctx, 'scream', 660));
      const back = await staysBack(ctx, t0, w, 'scream', 660);
      ctx.data.lateStart = { ms: w.ms, lateMs: w.lateMs, attempts: w.attempts };
      // 4. Observations only: where B's session is, and whether B follows the remembered route by
      //    itself when the cable returns.
      ctx.at('observe B');
      const s = await ctx.helper(['audio', 'sessions']);
      const bSessions = (s.json?.sessions ?? []).filter((x) => x.pid === late.pid);
      ctx.data.sessionsWithCableOff = bSessions;
      const t1 = now();
      const on = await ctx.helper(['audio', 'cable', 'on']);
      const follows = await within(ctx, t1, 5, onlyOn(ctx, 'cable', 660));
      ctx.data.cableBack = { onExit: on.code, followsRoute: follows.ok, ms: follows.ms, attempts: follows.attempts };
      const s2 = await ctx.helper(['audio', 'sessions']);
      ctx.data.sessionsWithCableOn = (s2.json?.sessions ?? []).filter((x) => x.pid === late.pid);
      // 5. Clear the program's route while B runs and the cable is on, end B, and check that a fresh
      //    tone plays on Scream: a route left behind would poison the proofs that follow.
      ctx.at('clear the route');
      const clear = await ctx.helper(['audio', 'route', 'clear', '--pid', late.pid]);
      late.proc.kill();
      await Promise.race([late.proc.done, ctx.sleep(5000)]);
      ctx.check();
      const fresh = await startTone(ctx, 440, { clear: false });
      const clean = await within(ctx, now(), 5, onlyOn(ctx, 'scream', fresh.hz));
      ctx.data.cleared = { clearExit: clear.code, freshOnScream: clean.ok, ms: clean.ms, last: clean.last };
      const where = bSessions.map((x) => x.device).join('; ') || 'none listed';
      const detail =
        `B started with the cable off: ${withinText(w, 'heard on Scream', 3)} (${levels(w.last)})${back.text}; B's session: ${where}; ` +
        `a late-started app follows its remembered route when the cable returns: ${follows.ok ? `yes (on the cable alone after ${follows.ms} ms)` : `no (${levels(follows.last)})`}; ` +
        `route clear exit ${clear.code}, a fresh tone ${clean.ok ? 'plays on Scream only' : `is not on Scream only (${levels(clean.last)}): a route was left behind`}`;
      // Required: B audible on Scream. The clean-up check counts too: a route left behind breaks later proofs.
      return { pass: w.ok && back.ok && clean.ok, detail };
    },
  },
  {
    id: 'P7',
    name: 'audio defaults avoid-cable',
    required: true,
    limitS: 40,
    async run(ctx) {
      await audioBase(ctx);
      const set = await ctx.helper(['audio', 'default-set', '--match', CABLE]);
      const mid = await devices(ctx);
      const midDefault = defaultRender(mid)?.name ?? 'none';
      if (!midDefault.includes(CABLE)) throw new Precondition(`default-set did not make the cable the default (exit ${set.code}, default ${midDefault})`);
      const avoid = await ctx.helper(['audio', 'defaults', 'avoid-cable']);
      const d = await devices(ctx);
      const changed = Array.isArray(avoid.json?.changed) ? avoid.json.changed : [];
      ctx.data.avoid = avoid.json;
      const pass = avoid.code === 0 && changed.length > 0 && screamIsDefault(d);
      return {
        pass,
        detail: `avoid-cable exit ${avoid.code}, changed [${changed.join(', ')}], fallback ${avoid.json?.fallback ?? 'null'}; default now ${defaultRender(d)?.name ?? 'none'}`,
      };
    },
  },
  {
    id: 'P8',
    name: 'audio defaults snapshot and restore',
    required: true,
    limitS: 40,
    async run(ctx) {
      await audioBase(ctx);
      const file = path.join(workDir, 'defaults.json');
      const snap = await ctx.helper(['audio', 'defaults', 'snapshot', '--file', file]);
      if (snap.code !== 0) return { pass: false, detail: `snapshot failed: ${resultText(snap)}` };
      await ctx.helper(['audio', 'default-set', '--match', CABLE]);
      const mid = await devices(ctx);
      const midDefault = defaultRender(mid)?.name ?? 'none';
      if (!midDefault.includes(CABLE)) throw new Precondition(`default-set did not make the cable the default (default ${midDefault})`);
      const restore = await ctx.helper(['audio', 'defaults', 'restore', '--file', file]);
      const d = await devices(ctx);
      ctx.data.restore = restore.json;
      return {
        pass: restore.code === 0 && screamIsDefault(d),
        detail: `restore exit ${restore.code}, restored [${(restore.json?.restored ?? []).join(', ')}]; default now ${defaultRender(d)?.name ?? 'none'}`,
      };
    },
  },
  {
    id: 'P9',
    name: 'the guard switches the cable off when MiniDJ is killed',
    required: true,
    limitS: 60,
    async run(ctx) {
      const scene = await guardScene(ctx);
      ctx.at('kill the dummy');
      const t0 = now();
      treeKill(ctx, scene.dummy.pid);
      const w = await within(ctx, t0, 5, heardOn(ctx, 'scream'));
      const back = await staysBack(ctx, t0, w, 'scream', 440);
      const entries = await waitGuardLog(ctx, scene.beater.file, (e) => e.event === 'cable-off', 5000);
      ctx.data.log = entries;
      ctx.data.attempts = w.attempts;
      const off = entries.find((e) => e.event === 'cable-off');
      const pass = off?.reason === 'parent' && w.ok && back.ok;
      return { pass, detail: `guard log: ${JSON.stringify(entries)}; ${withinText(w, 'heard on Scream', 5)} after the kill (${levels(w.last)})${back.text}` };
    },
  },
  {
    id: 'P10',
    name: 'the guard switches the cable off when MiniDJ freezes',
    required: true,
    limitS: 60,
    async run(ctx) {
      const scene = await guardScene(ctx);
      ctx.at('stop beating');
      scene.beater.stop();
      const t0 = scene.beater.last ?? now();
      const w = await within(ctx, t0, 5, heardOn(ctx, 'scream'));
      const back = await staysBack(ctx, t0, w, 'scream', 440);
      const entries = await waitGuardLog(ctx, scene.beater.file, (e) => e.event === 'cable-off', 5000);
      ctx.data.log = entries;
      ctx.data.attempts = w.attempts;
      const off = entries.find((e) => e.event === 'cable-off');
      const pass = off?.reason === 'heartbeat' && w.ok && back.ok;
      return { pass, detail: `guard log: ${JSON.stringify(entries)}; ${withinText(w, 'heard on Scream', 5)} after the last beat (${levels(w.last)})${back.text}` };
    },
  },
  {
    id: 'P11',
    name: 'the guard outlives a tree kill and obeys stop',
    required: true,
    limitS: 90,
    async run(ctx) {
      // Part 1: the dummy starts the guard itself, then the dummy's whole tree is killed.
      await audioBase(ctx);
      const beater = startBeating(ctx, beatFile(ctx, 'tree'));
      const script =
        "const { spawnSync } = require('child_process');" +
        "const r = spawnSync(process.argv[1], ['guard', 'watch', '--parent', String(process.pid), '--beat-file', process.argv[2]], { encoding: 'utf8' });" +
        "process.stdout.write(((r.stdout || '').trim() || JSON.stringify({ error: String(r.error) })) + '\\n');" +
        'process.stdin.resume();';
      const dummy = ctx.spawn('node dummy that starts the guard', process.execPath, ['-e', script, helperPath, beater.file]);
      const line = await dummy.waitFor((l) => l.json !== null, 15000);
      ctx.check();
      const guardPid = line?.json?.pid;
      if (typeof guardPid !== 'number') throw new Precondition(`the dummy could not start the guard: ${dummy.summary()}`);
      registerGuard(ctx, guardPid, beater);
      await ctx.sleep(1500);
      const before = await cableState(ctx);
      if (before.render !== 'active') throw new Precondition(`the cable went off before the kill (${stateText(before)})`);
      ctx.at('tree kill');
      const t0 = now();
      treeKill(ctx, dummy.pid);
      const off = await waitCable(ctx, 'disabled', 10000, t0);
      const entries = await waitGuardLog(ctx, beater.file, (e) => e.event === 'cable-off', 3000);
      beater.stop();
      ctx.data.treeKill = { ms: off.ms, status: off.last, log: entries };
      const part1 = off.ok && entries.some((e) => e.event === 'cable-off');

      // Part 2: `stop` in the beat file ends the guard and leaves the cable on.
      ctx.at('stop');
      const on = await cableSwitch(ctx, true);
      if (!on.ok) throw new Precondition(`the cable could not be switched back on (${stateText(on.last)})`);
      const d2 = startDummy(ctx);
      const beater2 = startBeating(ctx, beatFile(ctx, 'stop'));
      const guard2 = await launchGuard(ctx, d2.pid, beater2);
      await ctx.sleep(1500);
      beater2.stop();
      fs.writeFileSync(beater2.file, 'stop');
      const s0 = now();
      while (isAlive(guard2) && now() - s0 < 5000) await ctx.sleep(200);
      const exited = !isAlive(guard2);
      const exitMs = exited ? now() - s0 : null;
      // Wait past the guard's heartbeat timeout: a guard that ignored `stop` would fire by now.
      await ctx.sleep(4000);
      const after = await cableState(ctx);
      ctx.data.stop = { exited, exitMs, status: after, log: guardLog(beater2.file) };
      const part2 = exited && after.render === 'active' && after.capture === 'active' && after.extraStates.every((e) => e === 'active');
      return {
        pass: part1 && part2,
        detail:
          `tree kill: ${off.ok ? `cable disabled after ${off.ms} ms` : `cable ${stateText(off.last)}`}, log ${JSON.stringify(entries)}; ` +
          `stop: guard ${exited ? `exited after ${exitMs} ms` : 'still running after 5 s'}, cable ${stateText(after)}`,
      };
    },
  },
  {
    id: 'P12',
    name: 'guard check switches the cable off when MiniDJ is not running',
    required: true,
    limitS: 40,
    async run(ctx) {
      await audioBase(ctx);
      const t0 = now();
      const r = await ctx.helper(['guard', 'check', '--app-exe', 'NoSuchApp.exe']);
      const w = await waitCable(ctx, 'disabled', 5000, t0);
      ctx.data.check = r.json;
      return { pass: r.code === 0 && w.ok, detail: `guard check exit ${r.code} ${JSON.stringify(r.json)}; cable ${stateText(w.last)}` };
    },
  },
  {
    id: 'P13',
    name: 'keys swallows a bound keypad key and nothing else',
    required: true,
    limitS: 60,
    async run(ctx) {
      const s = await keySession(ctx, false, NUMLOCK_OFF_TABLE);
      const agree = s.ready.numLockOff === !s.independent;
      const out = await sendKeys(ctx, s, ['kp8', 'kp9', 'a']);
      const want = [
        { k: 'kp:8', m: 0, d: true },
        { k: 'kp:8', m: 0, d: false },
      ];
      const keysOk = sameKeys(out.keys, want);
      const witnessOk = sawKey(out.witness, 'kp9') && sawKey(out.witness, 'a') && !sawKey(out.witness, 'kp8');
      return {
        pass: agree && out.code === 0 && keysOk && witnessOk,
        detail:
          `ready numLockOff ${s.ready.numLockOff}, PowerShell Num Lock ${s.independent ? 'on' : 'off'} (${agree ? 'agree' : 'DISAGREE'}); ` +
          `keys printed: ${keysText(out.keys)}; witness saw: ${witnessText(out.witness)}`,
      };
    },
  },
  {
    id: 'P14',
    name: 'Num Lock on lets the keypad through',
    required: true,
    limitS: 60,
    async run(ctx) {
      const s = await keySession(ctx, false, NUMLOCK_OFF_TABLE);
      const out = await sendKeys(ctx, s, ['numlock', 'kp8', 'numlock']);
      const nl = out.keys.filter((l) => typeof l.numLockOff === 'boolean').map((l) => l.numLockOff);
      const nlOk = JSON.stringify(nl) === JSON.stringify([false, true]);
      const keysOk = keyLines(out.keys).length === 0;
      const witnessOk = sawKey(out.witness, 'kp8');
      ctx.data.numLockLines = nl;
      return {
        pass: out.code === 0 && nlOk && keysOk && witnessOk,
        detail: `keys printed numLockOff [${nl.join(', ')}] and ${keysText(out.keys)}; witness saw: ${witnessText(out.witness)}`,
      };
    },
  },
  {
    id: 'P15',
    name: 'keypad keys under a held keypad Enter',
    required: true,
    limitS: 60,
    async run(ctx) {
      const s = await keySession(ctx, false, NUMLOCK_OFF_TABLE);
      const out = await sendKeys(ctx, s, ['kpenter:down', 'kp9', 'kpenter:up']);
      const want = [
        { k: 'kp:enter', m: 0, d: true },
        { k: 'kp:9', m: 16, d: true },
        { k: 'kp:9', m: 16, d: false },
        { k: 'kp:enter', m: 0, d: false },
      ];
      const keysOk = sameKeys(out.keys, want);
      const witnessOk = !sawKey(out.witness, 'kpenter') && !sawKey(out.witness, 'kp9');
      return {
        pass: out.code === 0 && keysOk && witnessOk,
        detail: `keys printed: ${keysText(out.keys)}; witness saw: ${witnessText(out.witness)}`,
      };
    },
  },
  {
    id: 'P20',
    name: 'keypad keys under a held keypad *',
    required: true,
    limitS: 60,
    async run(ctx) {
      const s = await keySession(ctx, false, STAR_TABLE);
      const out = await sendKeys(ctx, s, ['kpmul:down', 'kp9', 'kpmul:up']);
      const want = [
        { k: 'kp:*', m: 0, d: true },
        { k: 'kp:9', m: 32, d: true },
        { k: 'kp:9', m: 32, d: false },
        { k: 'kp:*', m: 0, d: false },
      ];
      const keysOk = sameKeys(out.keys, want);
      const witnessOk = !sawKey(out.witness, 'kpmul') && !sawKey(out.witness, 'kp9');
      return {
        pass: out.code === 0 && keysOk && witnessOk,
        detail: `keys printed: ${keysText(out.keys)}; witness saw: ${witnessText(out.witness)}`,
      };
    },
  },
  {
    id: 'P21',
    name: 'macro keys: Ctrl+Home and F13 through the real hook with Num Lock on, and nothing else',
    required: true,
    limitS: 60,
    async run(ctx) {
      const s = await keySession(ctx, true, [{ k: 'home', m: 1, nl: false }, { k: 'f13', m: 0, nl: false }]);
      const out = await sendKeys(ctx, s, ['ctrl+home', 'f13', 'f14', 'ctrl+f13']);
      const want = [{ k: 'home', m: 1, d: true }, { k: 'home', m: 1, d: false }, { k: 'f13', m: 0, d: true }, { k: 'f13', m: 0, d: false }];
      const keysOk = sameKeys(out.keys, want);
      // Ctrl+Home and F13 never reach the window behind the hook; F14 (not in the table) and Ctrl+F13 (other modifiers) do.
      const witnessOk = !sawKey(out.witness, 'home') && out.witness.filter((e) => typeof e.vk === 'number' && KEY_EVENTS.f13(e)).length === 2 && sawKey(out.witness, 'f14');
      const numLockOn = s.independent === true && s.ready.numLockOff === false;
      return {
        pass: numLockOn && out.code === 0 && keysOk && witnessOk,
        detail: `ready numLockOff ${s.ready.numLockOff} (PowerShell: Num Lock ${s.independent ? 'on' : 'off'}); keys printed: ${keysText(out.keys)}; witness saw: ${witnessText(out.witness)}`,
      };
    },
  },
  {
    id: 'P22',
    name: "corner-hud sees the Corner HUD's single-instance mutex, and only while it is held",
    required: true,
    limitS: 60,
    async run(ctx) {
      const before = await ctx.helper(['corner-hud']);
      const holder = ctx.spawn('pwsh holding the mutex', 'pwsh', ['-NoProfile', '-NonInteractive', '-Command', HOLD_CORNER_HUD]);
      if (!(await holder.waitFor((l) => l.text.trim() === 'held', 15000))) throw new Precondition(`PowerShell did not take the mutex: ${holder.summary()}`);
      const during = await ctx.helper(['corner-hud']);
      holder.kill(); await Promise.race([holder.done, ctx.sleep(5000)]);
      const after = await ctx.helper(['corner-hud']);
      const says = (r, running) => r.code === 0 && r.json?.running === running;
      return {
        pass: says(before, false) && says(during, true) && says(after, false),
        detail: `before: ${resultText(before)}; while PowerShell held it: ${resultText(during)}; after: ${resultText(after)}`,
      };
    },
  },
  {
    id: 'P23',
    name: 'the armed keypad with Shift, or Ctrl and Alt, held; Win lets the key through; two keypad keys at once',
    required: true,
    limitS: 60,
    async run(ctx) {
      const s = await keySession(ctx, false, [{ k: 'kp:8', m: 0, nl: true }, { k: 'kp:9', m: 0, nl: true }]);
      const out = await sendKeys(ctx, s, ['shift+kp9', 'ctrl+alt+kp9', 'win+kp9', 'kp8:down', 'kp9:down', 'kp8:up', 'kp9:up']);
      // Shift's mark is 4, Ctrl and Alt's 1 and 2; keypad 9 with Win is not reported.
      const want = [
        { k: 'kp:9', m: 4, d: true },
        { k: 'kp:9', m: 4, d: false },
        { k: 'kp:9', m: 3, d: true },
        { k: 'kp:9', m: 3, d: false },
        { k: 'kp:8', m: 0, d: true },
        { k: 'kp:9', m: 0, d: true },
        { k: 'kp:8', m: 0, d: false },
        { k: 'kp:9', m: 0, d: false },
      ];
      const keysOk = sameKeys(out.keys, want);
      // Only keypad 9 with Win reaches the window behind the hook, down and up; keypad 8 never does.
      const nines = out.witness.filter((e) => typeof e.vk === 'number' && KEY_EVENTS.kp9(e)).map((e) => (e.flags & 0x80 ? 'up' : 'down'));
      const witnessOk = JSON.stringify(nines) === JSON.stringify(['down', 'up']) && !sawKey(out.witness, 'kp8');
      const numLockOff = s.independent === false && s.ready.numLockOff === true;
      return {
        pass: numLockOff && out.code === 0 && keysOk && witnessOk,
        detail: `ready numLockOff ${s.ready.numLockOff} (PowerShell: Num Lock ${s.independent ? 'on' : 'off'}); keys printed: ${keysText(out.keys)}; witness saw: ${witnessText(out.witness)}`,
      };
    },
  },
  {
    id: 'P24',
    name: 'letter chords act as keypad keys once Ctrl+Alt+F12 arms them, and only then',
    required: true,
    limitS: 60,
    async run(ctx) {
      const s = await keySession(ctx, true, [{ k: 'kp:9', m: 0, nl: true }], { letters: true });
      const before = await sendKeys(ctx, s, ['ctrl+alt+q']);
      const arm = await sendKeys(ctx, s, ['ctrl+alt+f12']);
      const chords = await sendKeys(ctx, s, ['ctrl+alt+q', 'ctrl+alt+g:down', 'ctrl+alt+q', 'ctrl+alt+g:up', 'ctrl+alt+q:down', 'q:up']);
      const want = [{ k: 'kp:9', m: 64, d: true }, { k: 'kp:9', m: 64, d: false }, { k: 'kp:*', m: 64, d: true }, { k: 'kp:9', m: 64, d: true }, { k: 'kp:9', m: 64, d: false }, { k: 'kp:*', m: 64, d: false }, { k: 'kp:9', m: 64, d: true }, { k: 'kp:9', m: 64, d: false }];
      const ok = before.code === 0 && keyLines(before.keys).length === 0 && sawKey(before.witness, 'q') && arm.keys.some((l) => l.lettersArmed === true) && !sawKey(arm.witness, 'f12')
        && sameKeys(chords.keys, want) && !sawKey(chords.witness, 'q') && !sawKey(chords.witness, 'g');
      return { pass: ok, detail: `unarmed: ${keysText(before.keys)}, witness ${witnessText(before.witness)}; arming printed ${JSON.stringify(arm.keys)}; armed: ${keysText(chords.keys)}, witness ${witnessText(chords.witness)}` };
    },
  },
  {
    id: 'P16',
    name: 'keys ends when its standard input closes',
    required: true,
    limitS: 60,
    async run(ctx) {
      const s = await keySession(ctx, false, NUMLOCK_OFF_TABLE);
      const t0 = now();
      s.K.endInput();
      await Promise.race([s.K.done, ctx.sleep(5000)]);
      const exited = Boolean(s.K.exit);
      const exitMs = exited ? now() - t0 : null;
      const out = await sendKeys(ctx, s, ['kp8']);
      ctx.data.exitMs = exitMs;
      return {
        pass: exited && out.code === 0 && sawKey(out.witness, 'kp8'),
        detail: `keys ${exited ? `exited (${exitText(s.K.exit)}) after ${exitMs} ms` : 'still running 5 s after its input closed'}; witness saw: ${witnessText(out.witness)}`,
      };
    },
  },
  {
    id: 'P19',
    name: 'a Ctrl entry that ignores Num Lock works with Num Lock on',
    required: true,
    limitS: 60,
    async run(ctx) {
      const s = await keySession(ctx, true, [{ k: 'kp:8', m: 1, nl: false }]);
      const out = await sendKeys(ctx, s, ['ctrl+kp8']);
      const want = [
        { k: 'kp:8', m: 1, d: true },
        { k: 'kp:8', m: 1, d: false },
      ];
      const keysOk = sameKeys(out.keys, want);
      const witnessOk = !sawKey(out.witness, 'kp8');
      // The point of P19 is Num Lock on: both the independent source and the ready line must say so.
      const numLockOn = s.independent === true && s.ready.numLockOff === false;
      return {
        pass: numLockOn && out.code === 0 && keysOk && witnessOk,
        detail: `ready numLockOff ${s.ready.numLockOff} (PowerShell: Num Lock ${s.independent ? 'on' : 'off'}${numLockOn ? '' : '; NOT both on'}); keys printed: ${keysText(out.keys)}; witness saw: ${witnessText(out.witness)}`,
      };
    },
  },
  {
    id: 'P17',
    name: 'switching the cable as a standard user',
    required: false,
    limitS: 150,
    async run(ctx) {
      await audioBase(ctx);
      ctx.onCleanup(async (c) => {
        await c.helper(['audio', 'cable', 'on']);
      });
      const script = path.join(workDir, 'p17.ps1');
      fs.writeFileSync(script, P17_SCRIPT);
      const password = `Md7!${randomBytes(12).toString('base64url')}`;
      const p = ctx.spawn('pwsh p17.ps1', 'pwsh', ['-NoProfile', '-NonInteractive', '-File', script], { long: false });
      // The password goes to PowerShell through its standard input, never on a command line.
      p.write(`${password}\n`);
      p.endInput();
      const r = await finish(p, 120000);
      ctx.note(`$ pwsh p17.ps1 -> ${resultText(r)}`);
      const out = r.json ?? {};
      ctx.data.result = out;
      const code = out.exit;
      const meaning = code === 0 ? 'switching needs no admin rights' : code === 5 ? 'switching needs admin rights' : 'no answer';
      return {
        pass: code === 0 || code === 5,
        detail: `scheduled task as a standard user: exit ${code ?? 'none'} (${meaning})${out.output ? `, output ${clip(out.output, 200)}` : ''}${out.error ? `, error ${out.error}` : ''}`,
      };
    },
  },
  {
    id: 'P18',
    name: 'capturing an app while its session is muted',
    required: false,
    limitS: 90,
    async run(ctx) {
      await audioBase(ctx);
      const r = await ctx.helper(['test', 'muted-capture', '--seconds', 2], { timeoutMs: 60000 });
      const unmuted = r.json?.unmutedDb;
      const muted = r.json?.mutedDb;
      ctx.data.mutedCapture = { exit: r.code, unmutedDb: unmuted, mutedDb: muted };
      // A mute left behind would silence every later tone of this program: check a fresh one.
      ctx.at('fresh tone');
      await startTone(ctx, 440);
      const w = await within(ctx, now(), 10, heardOn(ctx, 'scream'));
      ctx.data.freshTone = { ms: w.ms, last: w.last };
      const close = typeof unmuted === 'number' && typeof muted === 'number' && Math.abs(unmuted - muted) < 6;
      return {
        pass: r.code === 0 && w.ok,
        detail:
          `muted-capture exit ${r.code}: unmuted ${db(unmuted)}, muted ${db(muted)} (${close ? 'an app can be captured while muted' : 'muting changes the capture'}); ` +
          `fresh tone afterwards: ${withinText(w, 'heard on Scream', 10)} (${levels(w.last)})`,
      };
    },
  },
];

// Runs `audio cable off` as a new standard user through a scheduled task and prints
// {"exit":<task result>,"output":"…"} as one JSON line. Reads the user's password from standard input.
const P17_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$password = [Console]::In.ReadLine()
$dir = 'C:\Users\Public\minidj-p17'
$user = 'minidjp17'
$task = 'MiniDJ-P17'
$result = [ordered]@{}
try {
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  Copy-Item -LiteralPath $env:MINIDJ_HELPER -Destination "$dir\minidj-helper.exe" -Force
  & icacls $dir /grant '*S-1-5-32-545:(OI)(CI)M' | Out-Null
  if (Get-LocalUser -Name $user -ErrorAction SilentlyContinue) { Remove-LocalUser -Name $user }
  $secure = ConvertTo-SecureString $password -AsPlainText -Force
  New-LocalUser -Name $user -Password $secure -AccountNeverExpires -PasswordNeverExpires | Out-Null
  Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $user -ErrorAction SilentlyContinue
  $result.admin = [bool](Get-LocalGroupMember -SID 'S-1-5-32-544' | Where-Object { $_.Name -like "*\$user" })
  # A scheduled task with a stored password logs the user on as a batch job, a right that the
  # Users group does not have on Windows Server: grant it to this user alone.
  $sid = (Get-LocalUser -Name $user).SID.Value
  $cfg = "$dir\rights.inf"
  & secedit /export /cfg $cfg /areas USER_RIGHTS | Out-Null
  $lines = @(Get-Content -LiteralPath $cfg)
  $done = $false
  $out = foreach ($l in $lines) { if ($l -like 'SeBatchLogonRight*') { "$l,*$sid"; $done = $true } else { $l } }
  if (-not $done) { $out = foreach ($l in $lines) { $l; if ($l -eq '[Privilege Rights]') { "SeBatchLogonRight = *$sid" } } }
  Set-Content -LiteralPath $cfg -Value $out -Encoding Unicode
  & secedit /configure /db "$dir\rights.sdb" /cfg $cfg /areas USER_RIGHTS | Out-Null
  $result.batchRight = $LASTEXITCODE
  $action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c $dir\minidj-helper.exe audio cable off > $dir\out.json 2>&1"
  Register-ScheduledTask -TaskName $task -Action $action -User $user -Password $password -RunLevel Limited -Force | Out-Null
  Start-ScheduledTask -TaskName $task
  $deadline = (Get-Date).AddSeconds(60)
  do {
    Start-Sleep -Milliseconds 500
    $info = Get-ScheduledTaskInfo -TaskName $task
    $state = (Get-ScheduledTask -TaskName $task).State
  } while (($state -eq 'Running' -or $info.LastTaskResult -eq 267011 -or $info.LastTaskResult -eq 267009) -and (Get-Date) -lt $deadline)
  $result.state = "$state"
  $result.exit = [int]$info.LastTaskResult
  $result.lastRun = "$($info.LastRunTime)"
  if (Test-Path "$dir\out.json") { $result.output = (Get-Content -Raw "$dir\out.json").Trim() }
} catch {
  $result.error = "$_"
} finally {
  Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue
  Remove-LocalUser -Name $user -ErrorAction SilentlyContinue
  Remove-Item -Recurse -Force -LiteralPath $dir -ErrorAction SilentlyContinue
}
$result | ConvertTo-Json -Compress
`;

// ---------------------------------------------------------------------------------------------
// Running and reporting

async function runProof(def, limitMs) {
  const ctx = makeCtx(def.id);
  log(`==== ${def.id} ${def.name}`);
  const started = now();
  let timer;
  const limit = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ timedOut: true }), limitMs);
  });
  const outcome = await Promise.race([
    Promise.resolve()
      .then(() => def.run(ctx))
      .then(
        (r) => ({ r }),
        (e) => ({ e }),
      ),
    limit,
  ]);
  clearTimeout(timer);
  let pass = false;
  let detail;
  if (outcome.timedOut) {
    detail = `timed out after ${Math.round(limitMs / 1000)} s${ctx.step ? ` (during: ${ctx.step})` : ''}`;
  } else if (outcome.e instanceof CannotRun) {
    detail = `cannot run on this machine: ${outcome.e.message}`;
  } else if (outcome.e instanceof Precondition) {
    detail = `precondition failed: ${outcome.e.message}`;
  } else if (outcome.e) {
    detail = `error: ${outcome.e.stack ?? outcome.e}`;
  } else {
    ({ pass, detail } = outcome.r);
    // Proofs that route a tone first show the routing readings, so the log has the starting state.
    const routed = ctx.data.routedOnCable;
    if (routed?.last) detail = `routed first: ${levels(routed.last)} after ${routed.ms} ms; ${detail}`;
  }
  await cleanUp(ctx);
  ctx.data.ms = now() - started;
  log(`==== ${def.id} ${pass ? 'PASS' : 'FAIL'}: ${detail}`);
  return { id: def.id, name: def.name, required: def.required, pass, detail, data: ctx.data, transcript: ctx.transcript };
}

async function describeMachine() {
  const ctx = makeCtx('env');
  const data = {
    imageOS: process.env.ImageOS ?? null,
    imageVersion: process.env.ImageVersion ?? null,
    runnerName: process.env.RUNNER_NAME ?? null,
    platform: process.platform,
    osRelease: os.release(),
    helper: helperPath,
  };
  try {
    const r = await ctx.exec(
      'pwsh',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "$o = Get-CimInstance Win32_OperatingSystem; $v = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'; " +
          "[ordered]@{ caption = $o.Caption; version = $o.Version; build = $o.BuildNumber; ubr = $v.UBR; displayVersion = $v.DisplayVersion } | ConvertTo-Json -Compress",
      ],
      { timeoutMs: 60000, label: 'pwsh Win32_OperatingSystem' },
    );
    data.windows = r.json ?? { error: resultText(r) };
  } catch (e) {
    data.windows = { error: e.message };
  }
  try {
    data.setup = JSON.parse(fs.readFileSync(SETUP_JSON, 'utf8'));
  } catch (e) {
    data.setup = { error: `${SETUP_JSON}: ${e.message}` };
  }
  try {
    const v = await ctx.helper(['version'], { timeoutMs: 20000 });
    data.helperVersion = v.json?.version ?? null;
    data.helperRuns = v.code === 0 && typeof v.json?.version === 'string';
    if (!data.helperRuns) data.helperError = resultText(v);
  } catch (e) {
    data.helperRuns = false;
    data.helperError = e.message;
  }
  await cleanUp(ctx);
  const w = data.windows;
  const detail =
    `image ${data.imageOS ?? '?'} ${data.imageVersion ?? '?'}; ` +
    `${w?.caption ?? 'Windows ?'} ${w?.version ?? data.osRelease} build ${w?.build ?? '?'}${w?.ubr !== undefined ? `.${w.ubr}` : ''}; ` +
    `cable installed by ${data.setup?.cableInstall ?? 'unknown'}; helper ${data.helperRuns ? `v${data.helperVersion}` : 'does not run'}`;
  return { id: 'env', name: 'the machine the proofs ran on', required: false, pass: Boolean(data.helperRuns), detail, data };
}

let reported = false;
/** Set when the result file could not be written: the run then fails, whatever the proofs said. */
let writeFailed = false;
function report(results, env, note) {
  if (reported) return;
  reported = true;
  const forJson = [...results.map(({ transcript, ...rest }) => rest), env].filter(Boolean);
  try {
    fs.writeFileSync(OUT_JSON, `${JSON.stringify(forJson, null, 2)}\n`);
  } catch (e) {
    writeFailed = true;
    console.log(`could not write ${OUT_JSON}: ${e.message}`);
  }
  for (const r of results) {
    if (r.pass || !r.transcript) continue;
    console.log(`\n---- ${r.id} failed: what the helper printed (last steps; the full record is in ${OUT_LOG})`);
    for (const line of r.transcript.slice(-40)) console.log(`  ${line}`);
  }
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    const cell = (t) => String(t).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
    const rows = results.map((r) => `| ${r.id} | ${r.pass ? 'PASS' : '**FAIL**'} | ${r.required ? 'required' : 'optional'} | ${cell(r.name)} | ${cell(r.detail)} |`);
    const text = [
      '## Windows proofs',
      '',
      env ? `Machine: ${cell(env.detail)}` : '',
      note ? `\n**${cell(note)}**` : '',
      '',
      '| Id | Result | | Proof | Detail |',
      '| --- | --- | --- | --- | --- |',
      ...rows,
      '',
    ].join('\n');
    try {
      fs.appendFileSync(summary, text);
    } catch (e) {
      console.log(`could not write the step summary: ${e.message}`);
    }
  }
  console.log('');
  if (note) console.log(note);
  if (env) console.log(`env   ${env.detail}`);
  console.log('---- results');
  for (const r of results) {
    console.log(`${r.id.padEnd(4)}  ${r.pass ? 'PASS' : 'FAIL'}  ${r.required ? 'required' : 'optional'}  ${r.detail.replace(/\r?\n/g, ' ')}`);
  }
}

function notRun(def, why) {
  return { id: def.id, name: def.name, required: def.required, pass: false, detail: why, data: {}, transcript: null };
}

async function main() {
  const results = [];
  let env = null;
  const deadlineAt = t00 + DEADLINE_MS;
  // A last resort: if cleaning up ever hangs past the deadline, report what there is and stop.
  const backstop = setTimeout(() => {
    const done = new Set(results.map((r) => r.id));
    const rest = PROOFS.filter((d) => !done.has(d.id)).map((d) => notRun(d, 'not run: the 15-minute deadline passed'));
    report([...results, ...rest], env, 'The proofs ran past their deadline.');
    process.exit(1);
  }, DEADLINE_MS + 90000);
  backstop.unref();

  env = await describeMachine();
  let deadlineNote = null;
  for (const def of PROOFS) {
    const left = deadlineAt - now();
    if (!env.data.helperRuns) {
      results.push(notRun(def, `the helper could not run: ${env.data.helperError}`));
    } else if (left <= 0) {
      deadlineNote = 'The 15-minute deadline passed; the proofs not run are marked failed.';
      results.push(notRun(def, 'not run: the 15-minute deadline passed'));
    } else {
      results.push(await runProof(def, Math.min(def.limitS * 1000, left)));
    }
  }
  if (keysUnavailable) {
    deadlineNote = `${deadlineNote ? `${deadlineNote} ` : ''}The key proofs cannot run on this machine: ${keysUnavailable}`;
  }
  clearTimeout(backstop);
  report(results, env, deadlineNote);
  try {
    fs.rmSync(workDir, { recursive: true, force: true });
  } catch {
    // Temporary files only.
  }
  const failed = results.some((r) => r.required && !r.pass) || Boolean(deadlineNote?.includes('deadline')) || writeFailed;
  process.exit(failed ? 1 : 0);
}

process.env.MINIDJ_HELPER = helperPath;
main().catch((e) => {
  console.log(`proofs: ${e.stack ?? e}`);
  process.exit(1);
});
