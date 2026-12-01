// Which of this PC's addresses the Wi-Fi link uses: a private IPv4 address on an adapter that is up and not
// internal, the home network's kind first, adapters that are plainly virtual last. No Electron import.
import type { NetworkInterfaceInfo } from 'node:os';

/** Adapter names that show an adapter to be virtual (Hyper-V, WSL, VirtualBox, VMware, containers, VPNs). */
export const VIRTUAL_ADAPTER = /hyper-v|vethernet|\bwsl\b|virtualbox|vbox|vmware|vmnet|docker|\bvpn\b|\btap\b|tap-|\btun\d*\b|wireguard|tailscale|zerotier|hamachi|npcap|loopback|bluetooth/i;

/** 1 for 192.168/16, 2 for 10/8, 3 for 172.16/12, 0 for anything else (link-local 169.254 included). */
export function privateRank(address: string): 0 | 1 | 2 | 3 {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (!m) return 0;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 192 && b === 168) return 1;
  if (a === 10) return 2;
  if (a === 172 && b >= 16 && b <= 31) return 3;
  return 0;
}

/**
 * This PC's private IPv4 address for the Wi-Fi link, or null if it has none: by kind (192.168, then 10,
 * then 172.16–31), real adapters before virtual ones, then in the system's order.
 */
export function chooseLanAddress(ifaces: NodeJS.Dict<NetworkInterfaceInfo[]>): string | null {
  const found: { address: string; virtual: number; rank: number; n: number }[] = [];
  for (const [name, list] of Object.entries(ifaces)) {
    const virtual = VIRTUAL_ADAPTER.test(name) ? 1 : 0;
    for (const i of list ?? []) {
      const ipv4 = i.family === 'IPv4' || (i.family as unknown) === 4;
      const rank = ipv4 && !i.internal ? privateRank(i.address) : 0;
      if (rank !== 0) found.push({ address: i.address, virtual, rank, n: found.length });
    }
  }
  found.sort((x, y) => x.virtual - y.virtual || x.rank - y.rank || x.n - y.n);
  return found[0]?.address ?? null;
}
