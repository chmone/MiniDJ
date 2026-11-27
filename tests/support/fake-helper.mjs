// A stand-in for minidj-helper.exe for tests on any platform. It speaks the real helper's command
// line, prints the same JSON and exits with the same codes, against a state file named by
// MINIDJ_FAKE_HELPER_STATE:
//   { "cable": "on" | "off" | "absent", "sessions": [{ pid, exe, device, deviceId, active }],
//     "calls": [[...args]], "defaultIsCable": false, "fallback"?: string | null }
// Every run appends its arguments to `calls`. Like Windows, it remembers a routed app's route: a
// routed session plays on the cable while the cable is on, and on the speakers while it is off.
// Several runs at once are safe: each reads, changes and writes the file under a lock.
import { closeSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';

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

/** Runs `change` on the state with the file locked; a lock older than five seconds is a leftover. */
function withState(change) {
  const lock = `${file}.lock`;
  const deadline = Date.now() + 10000;
  for (;;) {
    try {
      closeSync(openSync(lock, 'wx'));
      break;
    } catch (e) {
      if (e.code !== 'EEXIST' || Date.now() > deadline) throw e;
      try { if (Date.now() - statSync(lock).mtimeMs > 5000) rmSync(lock, { force: true }); } catch { /* gone already */ }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
  try {
    const state = JSON.parse(readFileSync(file, 'utf8'));
    state.calls ??= [];
    state.sessions ??= [];
    state.calls.push(args);
    const result = change(state);
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(state, null, 2));
    renameSync(tmp, file);
    return result;
  } finally {
    rmSync(lock, { force: true });
  }
}

/** The value after `name` in the arguments, if any. */
function option(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

const endpointState = (state) => (state.cable === 'on' ? 'active' : 'disabled');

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

function targetPids(state) {
  const pid = option('--pid');
  const exe = option('--exe');
  const pids = state.sessions
    .filter((s) => (pid !== undefined ? String(s.pid) === pid : exe !== undefined && s.exe.toLowerCase() === exe.toLowerCase()))
    .map((s) => s.pid);
  return [...new Set(pids)].sort((a, b) => a - b);
}

/** One handler per `group sub`; later tasks add `guard …` and `keys`. Each returns [exit code, JSON]. */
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
    const pids = targetPids(state);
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
  'audio defaults': (state) => {
    if (args[2] !== 'avoid-cable') return [EXIT_FAILED, { error: 'not implemented' }];
    const fallback = state.fallback === undefined ? SPEAKERS.device : state.fallback;
    const changed = state.defaultIsCable && fallback !== null ? ['render.console', 'render.multimedia', 'render.communications'] : [];
    if (changed.length > 0) state.defaultIsCable = false;
    return [EXIT_OK, { changed, fallback }];
  },
};

function main() {
  if (!file) {
    print({ error: 'MINIDJ_FAKE_HELPER_STATE is not set' });
    return EXIT_FAILED;
  }
  const handler = commands[`${args[0]} ${args[1]}`];
  const [code, json] = withState((state) => (handler ? handler(state) : [EXIT_FAILED, { error: 'not implemented' }]));
  print(json);
  return code;
}

process.exitCode = main();
