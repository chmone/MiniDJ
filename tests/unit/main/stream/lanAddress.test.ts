import { expect, test } from 'vitest';
import { chooseLanAddress, privateRank } from '../../../../src/main/stream/lanAddress';
const v4 = (address: string, internal = false) => ({ address, family: 'IPv4' as const, internal, netmask: '255.255.255.0', mac: '00:00:00:00:00:00', cidr: null });
const v6 = (address: string) => ({ address, family: 'IPv6' as const, internal: false, netmask: 'ffff::', mac: '00:00:00:00:00:00', scopeid: 0, cidr: null });

test('private ranks: 192.168 first, then 10, then 172.16 to 172.31', () => {
  expect(['192.168.1.23', '10.0.0.5', '172.16.0.1', '172.31.255.254', '172.32.0.1', '172.15.0.1', '169.254.1.2', '8.8.8.8', '127.0.0.1'].map(privateRank)).toEqual([1, 2, 3, 3, 0, 0, 0, 0, 0]);
});
test('the home network wins over other private addresses, and real adapters over virtual ones', () => {
  expect(chooseLanAddress({ Ethernet: [v4('10.0.0.5')], 'Wi-Fi': [v4('192.168.1.23')] })).toBe('192.168.1.23');
  expect(chooseLanAddress({ 'vEthernet (WSL)': [v4('192.168.80.1')], Ethernet: [v4('10.1.2.3')] })).toBe('10.1.2.3');
  expect(chooseLanAddress({ 'VirtualBox Host-Only Network': [v4('192.168.56.1')], 'Wi-Fi': [v4('172.20.10.4')] })).toBe('172.20.10.4');
  expect(chooseLanAddress({ 'vEthernet (Default Switch)': [v4('172.17.0.1')], 'VMware Network Adapter VMnet8': [v4('192.168.5.1')] })).toBe('192.168.5.1');
});
test('only private IPv4 on adapters that are not internal count; none gives null', () => {
  expect(chooseLanAddress({ lo: [v4('127.0.0.1', true)], eth0: [v6('fe80::1'), v4('169.254.3.4'), v4('8.8.8.8')] })).toBeNull();
  expect(chooseLanAddress({ eth0: [{ ...v4('192.168.0.9'), family: 4 as unknown as 'IPv4' }] })).toBe('192.168.0.9');
  expect(chooseLanAddress({ a: [v4('10.0.0.1')], b: [v4('10.0.0.2')] })).toBe('10.0.0.1');
  expect(chooseLanAddress({})).toBeNull();
});
