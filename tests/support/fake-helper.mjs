// A stand-in for minidj-helper.exe for tests on any platform. It speaks the real helper's command
// line, prints the same JSON and exits with the same codes, against a state file named by
// MINIDJ_FAKE_HELPER_STATE:
//   { "cable": "on" | "off" | "absent", "sessions": [{ pid, exe, device, deviceId, active }],
//     "calls": [[...args]], "defaultIsCable": false, "fallback"?: string | null,
//     "guardFails"?: boolean, "guardStuck"?: boolean, "guards"?: [pid], "guardEnds"?: ['stopped' | 'parent' | 'heartbeat'],
//     "keyPids"?: [pid], "keyConfigs"?: [{ switchOn, entries: [{ k, m, nl }], letters?: true }], "cornerHud"?: boolean }
// Every run appends its arguments to `calls`; each watching guard adds its process id to `guards`,
// and how it ended to `guardEnds`; each `keys` adds its process id to `keyPids`, and every
// configuration it accepts to `keyConfigs`. `keys` prints whatever is appended to the file named by
// MINIDJ_FAKE_KEYS. Like Windows, it remembers a routed app's route: a
// routed session plays on the cable while the cable is on, and on the speakers while it is off.
// The default playback device behaves as Windows has it: `defaultIsCable` says the cable is the default
// Windows remembers, and `fallback` names the other playback device (null: there is none; absent: the
// speakers). A switched-off cable is never the default; a cable that is on is the default when it is
// the remembered one, or the only device. A test can make it the default while the cable is on (a
// headset that was the default going away) by setting `defaultIsCable`, or `fallback` to null.
// Several runs at once are safe: each reads, changes and writes the file under a lock (see `lock`).
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, linkSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const CABLE_MATCH = 'VB-Audio Virtual Cable';
const RENDER_ID = '{0.0.0.00000000}.{cable-render}';
const CAPTURE_ID = '{0.0.1.00000000}.{cable-capture}';
const SPEAKERS = { device: 'Speakers', deviceId: 'spk' };

const EXIT_OK = 0, EXIT_FAILED = 1, EXIT_CABLE_MISSING = 3;

const file = process.env.MINIDJ_FAKE_HELPER_STATE;
const args = process.argv.slice(2);

function print(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Whether the process `pid` is still running. */
function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

function readOrNull(path) {
  try { return readFileSync(path, 'utf8'); } catch { return null; }
}

/**
 * Takes the lock file `path` and returns its token. The lock is made whole in one step (a hard link
 * to a file that already holds the token), so it always names its holder: "<pid> <unique id>".
 * A lock whose holder is no longer running is a leftover. Only one waiter may remove a given
 * leftover: the one that creates `<path>.takeover.<its id>` (which is never removed, so it cannot
 * be won twice), and that waiter removes the lock only if it still holds the same token. A live
 * holder's lock is never removed by anyone but its holder.
 */
function lock(path) {
  const token = `${process.pid} ${randomUUID()}`;
  const fresh = `${path}.${randomUUID()}.new`;
  writeFileSync(fresh, token);
  const deadline = Date.now() + 10000;
  try {
    for (;;) {
      try {
        linkSync(fresh, path);
        return token;
      } catch (e) {
        if (e.code !== 'EEXIST' || Date.now() > deadline) throw e;
      }
      const seen = readOrNull(path);
      if (seen !== null && !alive(Number.parseInt(seen, 10))) {
        try {
          closeSync(openSync(`${path}.takeover.${seen.replace(/[^\w-]/g, '_')}`, 'wx'));
          if (readOrNull(path) === seen) rmSync(path, { force: true });
          continue;
        } catch (e) {
          if (e.code !== 'EEXIST') throw e;
        }
      }
      sleep(5);
    }
  } finally {
    rmSync(fresh, { force: true });
  }
}

function unlock(path, token) {
  if (readOrNull(path) === token) rmSync(path, { force: true });
}

/** Runs `change` on the state with the file locked; unless `record` is false, this run's arguments go into `calls`. */
function withState(change, record = true) {
  const lockPath = `${file}.lock`;
  const token = lock(lockPath);
  try {
    const state = JSON.parse(readFileSync(file, 'utf8'));
    state.calls ??= [];
    state.sessions ??= [];
    if (record) state.calls.push(args);
    const result = change(state);
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(state, null, 2));
    renameSync(tmp, file);
    return result;
  } finally {
    unlock(lockPath, token);
  }
}

const endpointState = (state) => (state.cable === 'on' ? 'active' : 'disabled');

/** Whether the cable is the default playback device now: never while it is off (see the top of this file). */
const cableIsDefault = (state) => state.cable === 'on' && (state.defaultIsCable === true || state.fallback === null);

function cableJson(state) {
  if (state.cable === 'absent') return { present: false, render: null, capture: null, extra: [] };
  const s = endpointState(state);
  return {
    present: true,
    render: { id: RENDER_ID, name: `CABLE Input (${CABLE_MATCH})`, state: s },
    capture: { id: CAPTURE_ID, name: `CABLE Output (${CABLE_MATCH})`, state: s },
    extra: [],
  };
}

/** Where a session plays now: on the cable if it is routed there and the cable is on. */
function place(state) {
  for (const s of state.sessions) {
    if (s.deviceId === RENDER_ID) s.routed = true;
    const onCable = s.routed && state.cable === 'on';
    s.device = onCable ? `CABLE Input (${CABLE_MATCH})` : s.routed ? SPEAKERS.device : (s.device ?? SPEAKERS.device);
    s.deviceId = onCable ? RENDER_ID : s.routed ? SPEAKERS.deviceId : (s.deviceId ?? SPEAKERS.deviceId);
  }
}

const publicSession = ({ pid, exe, device, deviceId, active }) => ({ pid, exe, device, deviceId, active });

/**
 * The options after `audio route set|clear`, parsed as the real helper's `cli.rs` does: `--pid` or
 * `--exe` (not both), and `--match`; anything else is an error.
 */
function routeTarget(rest) {
  const values = {};
  for (let i = 0; i < rest.length; i += 2) {
    const name = rest[i];
    if (!['--pid', '--exe', '--match'].includes(name)) return { error: `unexpected argument ${name}` };
    if (rest[i + 1] === undefined) return { error: `${name} needs a value` };
    if (name in values) return { error: `${name} given twice` };
    values[name] = rest[i + 1];
  }
  const { '--pid': pid, '--exe': exe } = values;
  if (pid !== undefined && exe !== undefined) return { error: 'audio route: give --pid or --exe, not both' };
  if (pid !== undefined) {
    if (!/^\d+$/.test(pid) || Number(pid) > 0xffffffff) return { error: `--pid: not a number: ${pid}` };
    return { pid: Number(pid) };
  }
  if (exe !== undefined) return { exe };
  return { error: 'audio route: --pid or --exe is required' };
}

/**
 * The processes a route applies to, as the real helper's `pids_for`: a pid as given, without
 * looking at the sessions; an exe through the sessions.
 */
function targetPids(state, target) {
  if (target.pid !== undefined) return [target.pid];
  const pids = state.sessions.filter((s) => s.exe.toLowerCase() === target.exe.toLowerCase()).map((s) => s.pid);
  return [...new Set(pids)].sort((a, b) => a - b);
}

/** One handler per `group sub` (`guard watch` and `keys`, which run on, are `guardWatch` and `keys`). Each returns [exit code, JSON]. */
const commands = {
  'audio cable': (state) => {
    const op = args[2];
    if (!['status', 'on', 'off', 'volume-full'].includes(op)) return [EXIT_FAILED, { error: `audio cable: unknown operation ${op}` }];
    if (state.cable === 'absent') return [EXIT_CABLE_MISSING, cableJson(state)];
    if (op === 'on') state.cable = 'on';
    if (op === 'off') state.cable = 'off';
    place(state);
    return [EXIT_OK, cableJson(state)];
  },
  'audio sessions': (state) => {
    place(state);
    return [EXIT_OK, { sessions: state.sessions.map(publicSession) }];
  },
  'audio route': (state) => {
    const op = args[2];
    if (op !== 'set' && op !== 'clear') return [EXIT_FAILED, { error: `audio route: unknown operation ${op}` }];
    const target = routeTarget(args.slice(3));
    if (target.error) return [EXIT_FAILED, { error: target.error }];
    // Like the real helper: the processes first (nothing to route is no error, cable or no cable),
    // then, for `set` only, the cable.
    const pids = targetPids(state, target);
    if (pids.length === 0) return [EXIT_OK, { pids }];
    if (op === 'set' && state.cable === 'absent') return [EXIT_CABLE_MISSING, cableJson(state)];
    for (const s of state.sessions) {
      if (!pids.includes(s.pid)) continue;
      s.routed = op === 'set';
      if (!s.routed) Object.assign(s, SPEAKERS);
    }
    place(state);
    return [EXIT_OK, { pids }];
  },
  'corner-hud undefined': (state) => [EXIT_OK, { running: state.cornerHud === true }],
  'audio defaults': (state) => {
    if (args[2] !== 'avoid-cable') return [EXIT_FAILED, { error: 'not implemented' }];
    // As the real one: a default that is the cable moves to the fallback, which is reported either way.
    const fallback = state.fallback === undefined ? SPEAKERS.device : state.fallback;
    const changed = cableIsDefault(state) && fallback !== null ? ['render.console', 'render.multimedia', 'render.communications'] : [];
    if (changed.length > 0) state.defaultIsCable = false;
    return [EXIT_OK, { changed, fallback }];
  },
};

/**
 * The options after `guard watch`, parsed as the real helper's `cli.rs` does: `--parent` and
 * `--beat-file` are required, `--timeout-ms` defaults to 3000, `--match` is accepted, and
 * `--foreground` is a flag; anything else is an error.
 */
function guardOptions(rest) {
  const values = {};
  let foreground = false;
  for (let i = 0; i < rest.length; i++) {
    const name = rest[i];
    if (name === '--foreground') { foreground = true; continue; }
    if (!['--parent', '--beat-file', '--timeout-ms', '--match'].includes(name)) return { error: `unexpected argument ${name}` };
    if (rest[i + 1] === undefined) return { error: `${name} needs a value` };
    if (name in values) return { error: `${name} given twice` };
    values[name] = rest[++i];
  }
  const { '--parent': parent, '--beat-file': beatFile, '--timeout-ms': timeout = '3000' } = values;
  if (parent === undefined) return { error: '--parent is required' };
  if (beatFile === undefined) return { error: '--beat-file is required' };
  if (!/^\d+$/.test(parent)) return { error: `--parent: not a number: ${parent}` };
  if (!/^\d+$/.test(timeout)) return { error: `--timeout-ms: not a number: ${timeout}` };
  return { parent: Number(parent), beatFile, timeoutMs: Number(timeout), foreground };
}

/** How often the watching copy looks at the beat file and the parent. */
const GUARD_POLL_MS = 100;
/** How long a `guardStuck` copy lives on after its parent has gone. */
const STUCK_OUTLIVES_MS = 15000;

/** Whether `pid` is running; a process that has ended but not been reaped yet is not. */
function running(pid) {
  if (!alive(pid)) return false;
  const stat = readOrNull(`/proc/${pid}/stat`);
  return stat === null || stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z';
}

/**
 * `guard watch`, as the real one (`native/helper/src/win/guard.rs`): without `--foreground` it
 * starts a detached copy of itself with `--foreground` added, lists the copy's process id in the
 * state's `guards`, prints it and exits. The copy (which lists itself too, if it is not listed
 * yet, as when it is run directly) then polls the beat file and the parent
 * without holding the lock. Only a changed text starting `ok ` is news; `stop` ends it quietly. It
 * acts once, when the parent is gone or no news came for longer than the timeout (counted from its
 * start): it switches the cable off (through the same locked path), appends a line to
 * `<beat file>.log`, and exits. However it ends, it adds why to the state's `guardEnds` ('stopped',
 * 'parent' or 'heartbeat'). A state with `"guardFails": true` makes the launch fail; one with
 * `"guardStuck": true` makes the copy ignore `stop` and its parent's end, and live on for 15 s
 * after its parent has gone (to test the launcher).
 */
function guardWatch() {
  const o = guardOptions(args.slice(2));
  if (o.error) {
    withState(() => {});
    print({ error: o.error });
    return EXIT_FAILED;
  }
  if (!o.foreground) {
    // The copy is started and listed in `guards` in one locked step, before its id is printed: by
    // the time the app hears of a guard, anyone reading the state knows which process to wait for.
    const pid = withState((state) => {
      if (state.guardFails === true) return undefined;
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...args, '--foreground'], { detached: true, stdio: 'ignore', env: process.env });
      if (child.pid === undefined) return undefined;
      child.unref();
      (state.guards ??= []).push(child.pid);
      return child.pid;
    });
    if (pid === undefined) {
      print({ error: 'CreateProcessW: the guard could not be started' });
      return EXIT_FAILED;
    }
    print({ started: true, pid });
    return EXIT_OK;
  }
  const stuck = withState((state) => {
    const guards = (state.guards ??= []);
    if (!guards.includes(process.pid)) guards.push(process.pid);
    return state.guardStuck === true;
  });
  // For the launcher's own tests only: a guard that ignores `stop` and its parent's end, and so
  // outlives its app, but never by more than STUCK_OUTLIVES_MS (well beyond the launcher's
  // five-second wait), so that even a test that dies early cannot leave it running for good.
  if (stuck) {
    let goneAt = null;
    for (;;) {
      if (goneAt === null && !running(o.parent)) goneAt = performance.now();
      if (goneAt !== null && performance.now() - goneAt > STUCK_OUTLIVES_MS) return EXIT_OK;
      sleep(GUARD_POLL_MS);
    }
  }
  const start = performance.now();
  let lastAlive = 0;
  let lastText = null;
  for (;;) {
    const now = performance.now() - start;
    const raw = readOrNull(o.beatFile);
    if (raw !== null) {
      const text = raw.trim();
      const changed = text !== lastText;
      lastText = text;
      if (text === 'stop') {
        withState((state) => { (state.guardEnds ??= []).push('stopped'); }, false);
        print({ stopped: true });
        return EXIT_OK;
      }
      if (changed && text.startsWith('ok ')) lastAlive = now;
    }
    const reason = !running(o.parent) ? 'parent' : now - lastAlive > o.timeoutMs ? 'heartbeat' : null;
    if (reason) {
      withState((state) => {
        if (state.cable !== 'absent') state.cable = 'off';
        place(state);
        (state.guardEnds ??= []).push(reason);
      }, false);
      appendFileSync(`${o.beatFile}.log`, `${JSON.stringify({ event: 'cable-off', reason })}\n`);
      print({ event: 'cable-off', reason });
      return EXIT_OK;
    }
    sleep(GUARD_POLL_MS);
  }
}

/** The keys the real helper knows (`native/helper/src/keyid.rs`): the keypad's, then the macro keys. */
const KEY_NAMES = ['kp:0', 'kp:1', 'kp:2', 'kp:3', 'kp:4', 'kp:5', 'kp:6', 'kp:7', 'kp:8', 'kp:9', 'kp:.', 'kp:/', 'kp:*', 'kp:-', 'kp:+', 'kp:enter',
  'home', 'f13', 'f14', 'f15', 'f16', 'f17', 'f18', 'f19', 'f20', 'f21', 'f22', 'f23', 'f24'];

/**
 * One configuration line, read as the real helper's `parse_config` reads it: `switchOn`, `entries`
 * of `{ k, m, nl }` with `m` a byte, and the letter preset's `letters`, off when missing; other
 * fields are ignored. Returns `{ config }`, with `letters: true` only when the line has it, or
 * `{ error }` for a line that is not such a configuration or that names a key it does not know.
 */
function parseKeyConfig(line) {
  let v;
  try {
    v = JSON.parse(line);
  } catch (e) {
    return { error: e.message };
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return { error: 'expected a configuration object' };
  if (typeof v.switchOn !== 'boolean') return { error: 'switchOn: expected a boolean' };
  if (!Array.isArray(v.entries)) return { error: 'entries: expected a list' };
  if (v.letters !== undefined && typeof v.letters !== 'boolean') return { error: 'letters: expected a boolean' };
  const entries = [];
  for (const e of v.entries) {
    const shaped = typeof e === 'object' && e !== null && typeof e.k === 'string' && Number.isInteger(e.m) && e.m >= 0 && e.m <= 255 && typeof e.nl === 'boolean';
    if (!shaped) return { error: 'entries: expected {"k","m","nl"}' };
    entries.push({ k: e.k, m: e.m, nl: e.nl });
  }
  const unknown = entries.find((e) => !KEY_NAMES.includes(e.k));
  if (unknown) return { error: `unknown key ${unknown.k}` };
  return { config: { switchOn: v.switchOn, entries, ...(v.letters === true ? { letters: true } : {}) } };
}

/** How often `keys` looks at the MINIDJ_FAKE_KEYS file for what was appended. */
const KEYS_POLL_MS = 25;

/** The length of the file at `path`, or 0 when it cannot be read. */
function sizeOf(path) {
  try { return readFileSync(path).length; } catch { return 0; }
}

/**
 * `keys`, as the real one (`native/helper/src/win/hook.rs`) where the app can tell. It records its
 * call and its process id (in `keyPids`), prints `{"ready":true,"numLockOff":true}`, then reads one
 * configuration per line: each one it accepts goes into `keyConfigs`; a line it cannot read, or one
 * naming a key it does not know, is answered with an `error` line and changes nothing, so the last
 * one recorded stays in force. Whatever is appended to the MINIDJ_FAKE_KEYS file after it started
 * is printed as it is (key lines, Num Lock lines, anything, and in the pieces it finds). It ends as
 * soon as its input closes or a write to its output fails, and never holds the lock while it waits.
 */
function keys() {
  withState((state) => { (state.keyPids ??= []).push(process.pid); });
  process.stdout.on('error', () => process.exit(EXIT_FAILED));
  print({ ready: true, numLockOff: true });
  const feed = process.env.MINIDJ_FAKE_KEYS;
  let offset = feed ? sizeOf(feed) : 0;
  const poll = feed
    ? setInterval(() => {
      let data;
      try { data = readFileSync(feed); } catch { return; }
      if (data.length < offset) offset = 0;
      if (data.length === offset) return;
      process.stdout.write(data.subarray(offset));
      offset = data.length;
    }, KEYS_POLL_MS)
    : null;
  const input = createInterface({ input: process.stdin });
  input.on('line', (raw) => {
    const line = raw.trim();
    if (line === '') return;
    const r = parseKeyConfig(line);
    if (r.error) print({ error: r.error });
    else withState((state) => { (state.keyConfigs ??= []).push(r.config); }, false);
  });
  input.on('close', () => { if (poll) clearInterval(poll); });
  return EXIT_OK;
}

function main() {
  if (!file) {
    print({ error: 'MINIDJ_FAKE_HELPER_STATE is not set' });
    return EXIT_FAILED;
  }
  if (args[0] === 'guard' && args[1] === 'watch') return guardWatch();
  if (args[0] === 'keys' && args.length === 1) return keys();
  const handler = commands[`${args[0]} ${args[1]}`];
  const [code, json] = withState((state) => (handler ? handler(state) : [EXIT_FAILED, { error: 'not implemented' }]));
  print(json);
  return code;
}

process.exitCode = main();
