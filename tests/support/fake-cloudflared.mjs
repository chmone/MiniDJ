// A stand-in for cloudflared's quick tunnel, for tests on any platform. MiniDJ runs it (in a test run, as
// MINIDJ_TUNNEL_PROGRAM) the way it runs cloudflared: `fake-cloudflared.mjs tunnel --no-autoupdate --metrics
// 127.0.0.1:0 --url <u>`, with Electron's own Node. Like cloudflared it writes its lines to standard error, and
// with --metrics it serves cloudflared's readiness answer (GET /ready: 200 with a connection, 503 without) and
// says where ("Starting metrics server on 127.0.0.1:<port>/metrics").
//
//   FAKE_CLOUDFLARED       unset: after 300 ms the quick-tunnel banner with https://test-<8>.trycloudflare.com,
//                          then a registered connection, then it waits to be killed;
//                          silent: prints nothing and waits; no-connection: the banner, never a connection;
//                          die: an error line holding a URL, an address and a location=, then exit 1;
//                          die-later: as unset, then (only if the log has no earlier death) dies after
//                          FAKE_CLOUDFLARED_DIE_MS (1500) with an error line and exit 1;
//                          busy: Cloudflare refusing new quick tunnels for now (HTTP 429): cloudflared's bare last
//                          line "quick tunnel provisioning failed with status 429", then exit 1;
//                          ended-before-lines: ends at once (exit 1), and its banner and a registered connection
//                          are read only after its end has been seen: a process it leaves behind holds its output
//                          open and writes them 500 ms later;
//                          registered-at-kill: the banner, then a registered connection only as it is ended.
//   FAKE_CLOUDFLARED_CONNECTION  a file: once connected, while it reads "down" the connection is lost (and stays
//                          lost, as when the internet drops), and when it no longer does the connection comes back.
//   FAKE_CLOUDFLARED_LOG   a file: one JSON line per event ({ pid, event: 'start' | 'ready' | 'died', ... }).
//   FAKE_CLOUDFLARED_LINES first prints that many lines `INF line <i>`.
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const mode = process.env.FAKE_CLOUDFLARED ?? '';
const logFile = process.env.FAKE_CLOUDFLARED_LOG;
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const say = (level, text) => process.stderr.write(`${now()} ${level} ${text}\n`);
const log = (event, extra = {}) => { if (logFile) appendFileSync(logFile, `${JSON.stringify({ pid: process.pid, event, ...extra })}\n`); };
const diedBefore = () => {
  if (!logFile) return false;
  try {
    return readFileSync(logFile, 'utf8').split('\n').some((l) => { try { return JSON.parse(l).event === 'died'; } catch { return false; } });
  } catch {
    return false;
  }
};

log('start', {
  args: process.argv.slice(2),
  home: { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE },
  tunnelVars: Object.keys(process.env).filter((k) => /^TUNNEL_/i.test(k)),
});
// Stays alive until it is killed or exits by itself.
setInterval(() => {}, 1 << 30);

for (let i = 0; i < Number(process.env.FAKE_CLOUDFLARED_LINES ?? 0); i++) say('INF', `line ${i}`);

const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
const url = `https://test-${[...randomBytes(8)].map((b) => alphabet[b % alphabet.length]).join('')}.trycloudflare.com`;
const rule = '+--------------------------------------------------------------------------------------------+';

function banner() {
  say('INF', 'Thank you for trying Cloudflare Tunnel. Doing so, without a Cloudflare account, is a quick way to experiment and try it out. However, be aware that these account-less Tunnels have no uptime guarantee, are subject to the Cloudflare Online Services Terms of Use (https://www.cloudflare.com/website-terms/), and Cloudflare reserves the right to investigate your use of Tunnels for violations of such terms. If you intend to use Tunnels in production you should use a pre-created named tunnel by following: https://developers.cloudflare.com/cloudflare-one/connections/connect-apps');
  say('INF', 'Requesting new quick Tunnel on trycloudflare.com...');
  say('INF', rule);
  say('INF', '|  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |');
  say('INF', `|  ${url.padEnd(90)}|`);
  say('INF', rule);
}

function exitWith(code, level, text) {
  say(level, text);
  process.stderr.write('', () => process.exit(code));
}

// cloudflared's metrics server, at --metrics (only its readiness answer is served here).
let connected = false;
const connectorId = randomUUID();
const metricsAt = process.argv.indexOf('--metrics') >= 0 ? process.argv[process.argv.indexOf('--metrics') + 1] : null;
function startMetrics(then) {
  if (!metricsAt) { then(); return; }
  const at = metricsAt.lastIndexOf(':');
  const server = createServer((req, res) => {
    if (req.url !== '/ready') { res.writeHead(404); res.end(); return; }
    const status = connected ? 200 : 503;
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status, readyConnections: connected ? 1 : 0, connectorId }));
  });
  server.listen(Number(metricsAt.slice(at + 1)), metricsAt.slice(0, at), () => {
    say('INF', `Starting metrics server on ${metricsAt.slice(0, at)}:${server.address().port}/metrics`);
    then();
  });
}
const registered = () => say('INF', 'Registered tunnel connection connIndex=0 connection=0f6e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b event=0 ip=198.41.200.13 location=ams08 protocol=quic');
/** Follows FAKE_CLOUDFLARED_CONNECTION: the connection lost while it reads "down", back when it does not. */
function followConnectionFile() {
  const file = process.env.FAKE_CLOUDFLARED_CONNECTION;
  if (!file) return;
  setInterval(() => {
    let down = false;
    try { down = readFileSync(file, 'utf8').trim() === 'down'; } catch { /* no file: connected */ }
    if (down === !connected) return;
    connected = !down;
    if (down) {
      say('ERR', 'Serve tunnel error error="timeout: no recent network activity" connIndex=0 event=0 ip=198.41.200.13');
      say('INF', 'Retrying connection in up to 2s connIndex=0 event=0 ip=198.41.200.13');
      log('disconnected');
    } else {
      registered();
      log('reconnected');
    }
  }, 200);
}

if (mode === 'die') {
  exitWith(1, 'ERR', 'failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp 198.41.192.7:443: i/o timeout location=fra12');
} else if (mode === 'busy') {
  // As cloudflared 2026.11.2 does: its error handler prints the request's error as a bare line, with no level.
  say('INF', 'Requesting new quick Tunnel on trycloudflare.com...');
  process.stderr.write('quick tunnel provisioning failed with status 429\n', () => process.exit(1));
} else if (mode === 'ended-before-lines') {
  // Its end is seen first; its last lines come after it, as Node allows. A process left behind (detached, so that no
  // job ends it with this one) holds its standard error open and writes them once this one has gone.
  const late = [
    'INF Requesting new quick Tunnel on trycloudflare.com...',
    `INF |  ${url.padEnd(90)}|`,
    'INF Registered tunnel connection connIndex=0 connection=0f6e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b event=0 ip=198.41.200.13 location=ams08 protocol=quic',
  ].map((line) => `${now()} ${line}\n`).join('');
  spawn(process.execPath, ['-e', 'setTimeout(() => process.stderr.write(process.env.FAKE_LATE_LINES), 500)'], { env: { ...process.env, FAKE_LATE_LINES: late }, stdio: ['ignore', 'ignore', 'inherit'], detached: true }).unref();
  process.exit(1);
} else if (mode === 'registered-at-kill') {
  // A connection registered just as it is ended: the line is printed as the program goes.
  setTimeout(() => {
    banner();
    process.on('SIGTERM', () => {
      registered();
      process.stderr.write('', () => process.exit(0));
    });
  }, 300);
} else if (mode !== 'silent') {
  setTimeout(() => {
    banner();
    startMetrics(() => {
      if (mode === 'no-connection') return;
      connected = true;
      registered();
      log('ready', { url });
      followConnectionFile();
      if (mode === 'die-later' && !diedBefore()) {
        setTimeout(() => {
          log('died');
          exitWith(1, 'ERR', 'Connection terminated error="EOF" connIndex=0');
        }, Number(process.env.FAKE_CLOUDFLARED_DIE_MS ?? 1500));
      }
    });
  }, 300);
}
