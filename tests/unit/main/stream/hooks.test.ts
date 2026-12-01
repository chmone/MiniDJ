import { expect, test } from 'vitest';
import { lanAddressNow, tunnelLauncher, tunnelProgram, tunnelReadyMs } from '../../../../src/main/stream/hooks';
const test1 = { MINIDJ_TEST: '1' };
test('R-s7’s fallback: a packaged MiniDJ on Windows starts cloudflared through the helper, when it is there; elsewhere, or a stand-in, directly', () => {
  const base = { program: 'C:\\MiniDJ\\resources\\bin\\cloudflared.exe', resourcesPath: 'C:\\MiniDJ\\resources', packaged: true, platform: 'win32' as const, exists: () => true };
  expect(tunnelLauncher(base)).toMatch(/resources[\\/]bin[\\/]minidj-helper\.exe$/);
  expect(tunnelLauncher({ ...base, exists: () => false })).toBeNull();
  expect(tunnelLauncher({ ...base, packaged: false })).toBeNull();
  expect(tunnelLauncher({ ...base, platform: 'linux' })).toBeNull();
  expect(tunnelLauncher({ ...base, program: 'C:\\x\\fake-cloudflared.mjs' })).toBeNull();
  expect(tunnelLauncher({ ...base, program: null })).toBeNull();
});
test('the tunnel program: the stand-in only in a test run, else the installed app’s own, else none', () => {
  const base = { resourcesPath: 'C:\\MiniDJ\\resources', packaged: true, platform: 'win32' as const };
  expect(tunnelProgram({ ...base, env: { ...test1, MINIDJ_TUNNEL_PROGRAM: '/x/fake.mjs' } })).toBe('/x/fake.mjs');
  expect(tunnelProgram({ ...base, env: { MINIDJ_TUNNEL_PROGRAM: '/x/fake.mjs' } })).toMatch(/resources[\\/]bin[\\/]cloudflared\.exe$/);
  expect(tunnelProgram({ ...base, env: test1 })).toMatch(/resources[\\/]bin[\\/]cloudflared\.exe$/);
  expect(tunnelProgram({ ...base, packaged: false, env: {} })).toBeNull();
  expect(tunnelProgram({ ...base, platform: 'linux', env: {} })).toBeNull();
});
test('the tunnel’s time limit is 30 s, shorter only in a test run', () => {
  expect(tunnelReadyMs({})).toBe(30000); expect(tunnelReadyMs({ MINIDJ_TUNNEL_READY_MS: '2500' })).toBe(30000);
  expect(tunnelReadyMs({ ...test1, MINIDJ_TUNNEL_READY_MS: '2500' })).toBe(2500);
  for (const v of ['0', '499', '30001', 'x', '1.5']) expect(tunnelReadyMs({ ...test1, MINIDJ_TUNNEL_READY_MS: v })).toBe(30000);
});
test('the Wi-Fi address: the stand-in only in a test run, else this PC’s own', () => {
  const ifaces = { 'Wi-Fi': [{ address: '192.168.1.23', family: 'IPv4' as const, internal: false, netmask: '255.255.255.0', mac: '00:00:00:00:00:00', cidr: null }] };
  expect(lanAddressNow({ ...test1, MINIDJ_LAN_ADDRESS: '127.0.0.2' }, ifaces)).toBe('127.0.0.2');
  expect(lanAddressNow({ MINIDJ_LAN_ADDRESS: '127.0.0.2' }, ifaces)).toBe('192.168.1.23');
  expect(lanAddressNow({ ...test1, MINIDJ_LAN_ADDRESS: 'nope' }, ifaces)).toBe('192.168.1.23');
});
