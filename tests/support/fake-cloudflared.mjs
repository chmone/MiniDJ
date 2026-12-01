// A stand-in for cloudflared's quick tunnel, for tests on any platform. MiniDJ runs it (in a test run, as
// MINIDJ_TUNNEL_PROGRAM) the way it runs cloudflared: `fake-cloudflared.mjs tunnel --no-autoupdate --url <u>`,
// with Electron's own Node. Like cloudflared it writes its lines to standard error.
//
//   FAKE_CLOUDFLARED       unset: after 300 ms the quick-tunnel banner with https://test-<8>.trycloudflare.com,
//                          then a registered connection, then it waits to be killed;
//                          silent: prints nothing and waits; no-connection: the banner, never a connection;
//                          die: an error line holding a URL, an address and a location=, then exit 1;
//                          die-later: as unset, then (only if the log has no earlier death) dies after
//                          FAKE_CLOUDFLARED_DIE_MS (1500) with an error line and exit 1.
//   FAKE_CLOUDFLARED_LOG   a file: one JSON line per event ({ pid, event: 'start' | 'ready' | 'died', ... }).
//   FAKE_CLOUDFLARED_LINES first prints that many lines `INF line <i>`.
import { randomBytes } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';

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

if (mode === 'die') {
  exitWith(1, 'ERR', 'failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp 198.41.192.7:443: i/o timeout location=fra12');
} else if (mode !== 'silent') {
  setTimeout(() => {
    banner();
    if (mode === 'no-connection') return;
    say('INF', 'Registered tunnel connection connIndex=0 connection=0f6e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b event=0 ip=198.41.200.13 location=ams08 protocol=quic');
    log('ready', { url });
    if (mode === 'die-later' && !diedBefore()) {
      setTimeout(() => {
        log('died');
        exitWith(1, 'ERR', 'Connection terminated error="EOF" connIndex=0');
      }, Number(process.env.FAKE_CLOUDFLARED_DIE_MS ?? 1500));
    }
  }, 300);
}
