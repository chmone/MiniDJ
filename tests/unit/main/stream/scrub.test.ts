import { expect, test } from 'vitest';
import { scrubTunnelLine } from '../../../../src/main/stream/scrub';
test.each([
  ['2026-12-01T10:00:00Z ERR Failed to dial a quic connection error="failed to dial to edge with quic: timeout: no recent network activity" connIndex=0 event=0 ip=198.41.192.167',
   '2026-12-01T10:00:00Z ERR Failed to dial a quic connection error="failed to dial to edge with quic: timeout: no recent network activity" connIndex=0 event=0 ip=<address>'],
  ['2026-12-01T10:00:01Z ERR failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp: lookup api.trycloudflare.com on 127.0.0.53:53: server misbehaving',
   '2026-12-01T10:00:01Z ERR failed to request quick Tunnel: Post "<link>": dial tcp: lookup <address> on <address>: server misbehaving'],
  ['2026-12-01T10:00:02Z ERR Unable to establish connection with Cloudflare edge error="DialContext error: dial tcp 198.41.200.193:7844: i/o timeout" connIndex=1 event=0 ip=198.41.200.193',
   '2026-12-01T10:00:02Z ERR Unable to establish connection with Cloudflare edge error="DialContext error: dial tcp <address>: i/o timeout" connIndex=1 event=0 ip=<address>'],
  ['2026-12-01T10:00:03Z INF Registered tunnel connection connIndex=0 connection=8ee2a2b4-7c35-4d8e-9a1f-2b0e3f4c5d6e event=0 ip=198.41.200.13 location=ams08 protocol=quic',
   '2026-12-01T10:00:03Z INF Registered tunnel connection connIndex=0 connection=8ee2a2b4-7c35-4d8e-9a1f-2b0e3f4c5d6e event=0 ip=<address> location=<place> protocol=quic'],
  ['2026-12-01T10:00:04Z ERR Failed to dial a quic connection error="failed to dial to edge with quic: INTERNAL_ERROR" connIndex=0 event=0 ip=2606:4700:a0::1',
   '2026-12-01T10:00:04Z ERR Failed to dial a quic connection error="failed to dial to edge with quic: INTERNAL_ERROR" connIndex=0 event=0 ip=<address>'],
  ['2026-12-01T10:00:05Z ERR Serve tunnel error error="dial tcp [2606:4700:a8::3]:7844: connect: network is unreachable"',
   '2026-12-01T10:00:05Z ERR Serve tunnel error error="dial tcp <address>: connect: network is unreachable"'],
  ['2026-12-01T10:00:06Z ERR Cannot determine default origin certificate path. No file cert.pem in [~/.cloudflared ~/.cloudflare-warp ~/cloudflare-warp /etc/cloudflared /usr/local/etc/cloudflared]',
   '2026-12-01T10:00:06Z ERR Cannot determine default origin certificate path. No file cert.pem in [~/.cloudflared ~/.cloudflare-warp ~/cloudflare-warp /etc/cloudflared /usr/local/etc/cloudflared]'],
  ['2026-12-01T10:00:07Z INF |  https://lucky-fish-ab12.trycloudflare.com                                  |', '2026-12-01T10:00:07Z INF |  <link>                                  |'],
  ['2026-12-01T10:00:08Z ERR error="Unauthorized: Failed to get tunnel"', '2026-12-01T10:00:08Z ERR error="Unauthorized: Failed to get tunnel"'],
])('%s', (line, scrubbed) => expect(scrubTunnelLine(line)).toBe(scrubbed));
