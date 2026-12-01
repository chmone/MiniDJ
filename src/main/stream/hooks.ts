// Where streaming finds its tunnel program (and what starts it), this PC's Wi-Fi address, and how long the tunnel
// may take. Like every MINIDJ_* test setting, the stand-ins count only in a test run (MINIDJ_TEST=1): an installed
// MiniDJ never takes them from whatever happens to be in its environment. No Electron import.
import { existsSync } from 'node:fs';
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';
import { join } from 'node:path';
import { chooseLanAddress } from './lanAddress';

/** How long cloudflared has from its start to a link that works (R-s8). */
export const TUNNEL_READY_MS = 30000;

const testRun = (env: NodeJS.ProcessEnv): boolean => env.MINIDJ_TEST === '1';

/**
 * The tunnel program: in a test run MINIDJ_TUNNEL_PROGRAM if it is set; then, in the installed app on
 * Windows, <resources>/bin/cloudflared.exe; else none (Go Live then says the program is missing).
 */
export function tunnelProgram(o: { env: NodeJS.ProcessEnv; resourcesPath: string; packaged: boolean; platform: NodeJS.Platform }): string | null {
  if (testRun(o.env) && o.env.MINIDJ_TUNNEL_PROGRAM) return o.env.MINIDJ_TUNNEL_PROGRAM;
  if (o.platform === 'win32' && o.packaged) return join(o.resourcesPath, 'bin', 'cloudflared.exe');
  return null;
}

/**
 * R-s7's fallback: the helper that starts the tunnel program in a Windows job of its own, so that Windows ends it with
 * MiniDJ however MiniDJ ends (`minidj-helper tunnel run`). Only a packaged MiniDJ on Windows uses it, when it is there
 * (<resources>/bin/minidj-helper.exe), and only for a real program (a test's stand-in script starts directly);
 * elsewhere the program starts directly. A product feature, not a test setting.
 */
export function tunnelLauncher(o: { program: string | null; resourcesPath: string; packaged: boolean; platform: NodeJS.Platform; exists?: (path: string) => boolean }): string | null {
  if (o.program === null || o.program.toLowerCase().endsWith('.mjs') || o.platform !== 'win32' || !o.packaged) return null;
  const helper = join(o.resourcesPath, 'bin', 'minidj-helper.exe');
  return (o.exists ?? existsSync)(helper) ? helper : null;
}

/** The tunnel's time limit: TUNNEL_READY_MS, or in a test run MINIDJ_TUNNEL_READY_MS when it is a whole number from 500 to 30000. */
export function tunnelReadyMs(env: NodeJS.ProcessEnv): number {
  const v = env.MINIDJ_TUNNEL_READY_MS;
  if (!testRun(env) || v === undefined || !/^\d+$/.test(v)) return TUNNEL_READY_MS;
  const ms = Number(v);
  return ms >= 500 && ms <= TUNNEL_READY_MS ? ms : TUNNEL_READY_MS;
}

const DOTTED_IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

/** The address for the Wi-Fi link: in a test run MINIDJ_LAN_ADDRESS when it is a dotted IPv4 address, else this PC's own. */
export function lanAddressNow(env: NodeJS.ProcessEnv, ifaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces()): string | null {
  const forced = env.MINIDJ_LAN_ADDRESS;
  if (testRun(env) && forced !== undefined && DOTTED_IPV4.test(forced)) return forced;
  return chooseLanAddress(ifaces);
}
