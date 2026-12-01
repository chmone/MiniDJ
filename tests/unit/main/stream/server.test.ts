import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, request, type ClientRequest, type IncomingHttpHeaders, type IncomingMessage } from 'node:http';
import { connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { LAN_PORT, LAN_PORT_LAST, MAX_CONNECTIONS, PAGE_CSP, SESSION_SEGMENT_LIMIT, StreamServer, TOTAL_SEGMENT_LIMIT, type SegmentSource } from '../../../../src/main/stream/server';

/** A source of `n` segments of `size` bytes (byte i of segment s is (s + i) & 255). */
function source(n: number, size = 1000): SegmentSource & { ended: boolean; count: number } {
  const segs = Array.from({ length: n }, (_, s) => Uint8Array.from({ length: size }, (_, i) => (s + i) & 255));
  return { streamId: 'abc', ended: false, count: n, writer: { extension: 'mp3', contentType: 'audio/mpeg' },
    get: (seq) => (segs[seq] ? { bytes: segs[seq]! } : undefined), playlist: (session) => `#EXTM3U\n#S ${session}\n` };
}
/** One big segment, made once: too big for the sockets' buffers, so an unread answer stays in flight. */
let bigSource: ReturnType<typeof source> | null = null;
const big = () => (bigSource ??= source(1, 16 * 1024 * 1024));
function page(): string {
  const d = mkdtempSync(join(tmpdir(), 'minidj-page-')); mkdirSync(join(d, 'assets'));
  writeFileSync(join(d, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  writeFileSync(join(d, 'assets', 'app-1.js'), 'console.log(1)'); writeFileSync(join(d, 'assets', 'app-1.js.map'), '{}'); writeFileSync(join(d, 'assets', 'listen-2.css'), 'a{}');
  writeFileSync(join(d, 'assets', 'index-D4Mv7wP3.js'), 'console.log(2)');
  return d;
}
type Res = { status: number; headers: IncomingHttpHeaders; body: Buffer };
function call(port: number, path: string, o: { method?: string; headers?: Record<string, string>; host?: string } = {}): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = request({ host: o.host ?? '127.0.0.1', port, path, method: o.method ?? 'GET', headers: o.headers, agent: false }, (res) => {
      const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject); req.end();
  });
}
/** A request whose answer is not read: it stays in flight until destroyed. */
function hold(port: number, path: string): Promise<{ status: number; req: ClientRequest; res: IncomingMessage }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, agent: false }, (res) => { res.pause(); resolve({ status: res.statusCode!, req, res }); });
    req.on('error', reject); req.end();
  });
}
const refused = (port: number, host = '127.0.0.1') => new Promise<boolean>((resolve) => {
  const s = connect({ host, port }); s.once('connect', () => { s.destroy(); resolve(false); }); s.once('error', () => resolve(true));
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const servers: StreamServer[] = []; const held: ClientRequest[] = []; const others: { close(): void }[] = [];
afterEach(async () => {
  for (const r of held.splice(0)) r.destroy();
  for (const s of servers.splice(0)) await s.close();
  for (const o of others.splice(0)) o.close();
});
async function serve(o: Partial<ConstructorParameters<typeof StreamServer>[0]> = {}) {
  const s = new StreamServer({ pageDir: page(), source: source(5), ...o }); servers.push(s); const port = await s.startLoopback(); s.setInfo({ dj: 'MiniDJ', cap: 25 }); return { s, port };
}
const join_ = async (port: number) => JSON.parse((await call(port, '/join', { method: 'POST' })).body.toString()) as { id?: string; full?: true; wait?: true; ended?: true };

test('the limits are 2 segment answers per session and 150 in all; the Wi-Fi port is 47474 to 47483', () => {
  expect([SESSION_SEGMENT_LIMIT, TOTAL_SEGMENT_LIMIT, LAN_PORT, LAN_PORT_LAST]).toEqual([2, 150, 47474, 47483]);
});

test('the page, its files and nothing else', async () => {
  const { port } = await serve();
  const root = await call(port, '/');
  expect(root.status).toBe(200);
  expect(root.headers).toMatchObject({ 'content-type': 'text/html; charset=utf-8', 'content-security-policy': PAGE_CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex', 'cache-control': 'no-store' });
  expect(root.body.toString()).not.toContain('minidj-test');
  expect((await call(port, '/assets/app-1.js')).headers['content-type']).toBe('text/javascript; charset=utf-8');
  expect((await call(port, '/assets/listen-2.css')).headers['content-type']).toBe('text/css; charset=utf-8');
  for (const path of ['/assets/app-1.js.map', '/assets/nope.js', '/assets/../index.html', '/index.html', '/x']) {
    const r = await call(port, path); expect([path, r.status, r.body.length]).toEqual([path, 404, 0]);
  }
  expect((await call(port, '/', { method: 'PUT' })).status).toBe(405);
  expect((await call(port, '/join')).status).toBe(405);
  const head = await call(port, '/', { method: 'HEAD' });
  expect([head.status, head.body.length, head.headers['content-type']]).toEqual([200, 0, 'text/html; charset=utf-8']);
  const { port: testPort } = await serve({ testMode: true });
  expect((await call(testPort, '/')).body.toString()).toContain('<head><meta name="minidj-test" content="1">');
});

test('the page is never kept, its files named by their content are kept for good, and any other file is not', async () => {
  const { port } = await serve();
  expect((await call(port, '/')).headers['cache-control']).toBe('no-store');
  const hashed = await call(port, '/assets/index-D4Mv7wP3.js');
  expect([hashed.status, hashed.headers['cache-control'], hashed.headers['x-content-type-options'], hashed.body.toString()]).toEqual([200, 'public, max-age=31536000, immutable', 'nosniff', 'console.log(2)']);
  expect((await call(port, '/assets/app-1.js')).headers['cache-control']).toBe('no-store');
  expect((await call(port, '/info')).headers['cache-control']).toBe('no-store');
});

test('join: an id, full, wait and ended', async () => {
  const a = await serve();
  expect((await join_(a.port)).id).toMatch(/^[A-Za-z0-9_-]{22}$/);
  a.s.setInfo({ dj: 'x', cap: 1 }); expect(await join_(a.port)).toEqual({ full: true });
  const b = await serve({ source: source(2) }); expect(await join_(b.port)).toEqual({ wait: true });
  const ended = source(5); ended.ended = true; const c = await serve({ source: ended }); expect(await join_(c.port)).toEqual({ ended: true });
});

test('the playlist renews its session and is refused to strangers when the room is full', async () => {
  const { s, port } = await serve(); const { id } = await join_(port);
  const r = await call(port, `/live.m3u8?l=${id}`);
  expect([r.status, r.headers['content-type'], r.headers['cache-control'], r.body.toString()]).toEqual([200, 'application/vnd.apple.mpegurl', 'no-store', `#EXTM3U\n#S ${id}\n`]);
  expect((await call(port, '/live.m3u8?l=bad!')).status).toBe(400);
  expect((await call(port, '/live.m3u8')).status).toBe(400);
  expect((await call(port, '/live.m3u8?l=stranger')).status).toBe(200); expect(s.listenersNow).toBe(2);
  s.setInfo({ dj: 'MiniDJ', cap: 2 }); expect((await call(port, '/live.m3u8?l=another')).status).toBe(503);
  expect((await call(port, `/live.m3u8?l=${id}`)).status).toBe(200);
});

test('segments: whole, ranges, and refusals', async () => {
  const { port } = await serve(); const seg3 = Buffer.from(source(5).get(3)!.bytes);
  const whole = await call(port, '/s/abc/3.mp3?l=x');
  expect([whole.status, whole.headers['content-type'], whole.headers['cache-control'], whole.headers['accept-ranges']]).toEqual([200, 'audio/mpeg', 'public, max-age=60, immutable', 'bytes']);
  expect(whole.body).toEqual(seg3);
  const part = await call(port, '/s/abc/3.mp3', { headers: { Range: 'bytes=0-99' } });
  expect([part.status, part.headers['content-range'], part.body]).toEqual([206, 'bytes 0-99/1000', seg3.subarray(0, 100)]);
  expect((await call(port, '/s/abc/3.mp3', { headers: { Range: 'bytes=990-' } })).body).toEqual(seg3.subarray(990));
  expect((await call(port, '/s/abc/3.mp3', { headers: { Range: 'bytes=-10' } })).body).toEqual(seg3.subarray(990));
  const beyond = await call(port, '/s/abc/3.mp3', { headers: { Range: 'bytes=5000-' } });
  expect([beyond.status, beyond.headers['content-range']]).toEqual([416, 'bytes */1000']);
  for (const range of ['bytes=0-1,5-6', 'bytes=x']) { const r = await call(port, '/s/abc/3.mp3', { headers: { Range: range } }); expect([r.status, r.body.length]).toEqual([200, 1000]); }
  for (const path of ['/s/zzz/3.mp3', '/s/abc/9.mp3', '/s/abc/3.ts', '/s/abc/x.mp3']) expect((await call(port, path)).status).toBe(404);
});

test('info', async () => {
  const { s, port } = await serve();
  const info = async () => { const r = await call(port, '/info'); expect(r.headers['content-type']).toBe('application/json; charset=utf-8'); return JSON.parse(r.body.toString()) as unknown; };
  expect(await info()).toEqual({ dj: 'MiniDJ', listeners: 0, live: true });
  await join_(port); expect(await info()).toEqual({ dj: 'MiniDJ', listeners: 1, live: true });
  s.setInfo({ dj: '<b>x</b>', cap: 25 }); expect(await info()).toEqual({ dj: '<b>x</b>', listeners: 1, live: true });
  const ended = source(5); ended.ended = true; const b = await serve({ source: ended });
  expect(JSON.parse((await call(b.port, '/info')).body.toString())).toMatchObject({ live: false });
});

test('the count falls once a session has been quiet for 10 s', async () => {
  let t = 0; const { s, port } = await serve({ now: () => t, sweepMs: 20 }); const counts: number[] = []; s.on('listeners', (n: number) => counts.push(n));
  const a = await join_(port); await join_(port);
  expect(s.listenersNow).toBe(2); expect(counts).toEqual([1, 2]);
  t += 9000; await call(port, `/live.m3u8?l=${a.id}`); await sleep(100); expect(s.listenersNow).toBe(2);
  t += 1500; await sleep(200); expect(s.listenersNow).toBe(1);
  t += 10500; await sleep(200); expect(s.listenersNow).toBe(0); expect(counts).toEqual([1, 2, 1, 0]);
});

test('both sockets share one count', async () => {
  const { s, port } = await serve();
  const lan = (await s.setLan('127.0.0.1'))!; expect(lan).toBeGreaterThan(0); expect(s.lanPort).toBe(lan);
  await join_(port); await join_(lan); expect(s.listenersNow).toBe(2);
  expect((await call(lan, '/')).status).toBe(200);
});

test('the Wi-Fi socket takes the next port when 47474 is taken, moves, and closes', async () => {
  const blocker = createServer(); await new Promise<void>((r) => blocker.listen(LAN_PORT, '127.0.0.1', r)); others.push(blocker);
  const { s, port } = await serve();
  expect(await s.setLan('127.0.0.1')).toBe(LAN_PORT + 1);
  expect(await s.setLan(null)).toBeNull(); expect(s.lanPort).toBeNull(); expect(await refused(LAN_PORT + 1)).toBe(true);
  expect(typeof (await s.setLan('127.0.0.1'))).toBe('number');
  const lan = s.lanPort!; await s.close(); expect(await refused(port)).toBe(true); expect(await refused(lan)).toBe(true);
});

test('a Wi-Fi socket still opening when the server closes, or when the link is switched off or moved, closes again', async () => {
  const a = await serve();
  const opening = a.s.setLan('127.0.0.1'); await a.s.close();
  expect(await opening).toBeNull(); expect(a.s.lanPort).toBeNull(); expect(await refused(LAN_PORT)).toBe(true);
  expect(await a.s.setLan('127.0.0.1')).toBeNull(); expect(await refused(LAN_PORT)).toBe(true);
  const b = await serve();
  const second = b.s.setLan('127.0.0.1'); expect(await b.s.setLan(null)).toBeNull();
  expect(await second).toBeNull(); expect(b.s.lanPort).toBeNull(); expect(await refused(LAN_PORT)).toBe(true);
  const older = b.s.setLan('127.0.0.1'); const newer = b.s.setLan('127.0.0.2');
  expect(await older).toBeNull(); expect(await newer).toBe(LAN_PORT); expect(b.s.lanPort).toBe(LAN_PORT);
  expect(await refused(LAN_PORT, '127.0.0.1')).toBe(true); expect(await refused(LAN_PORT, '127.0.0.2')).toBe(false);
  // The loopback socket too: a server closed while it was opening listens nowhere.
  const c = new StreamServer({ pageDir: page(), source: source(5) }); servers.push(c);
  const starting = c.startLoopback(); await c.close();
  await expect(starting).rejects.toThrow('closed'); expect(c.loopbackPort).toBeNull();
  await expect(c.startLoopback()).rejects.toThrow('closed');
});

test('at most 2 segment answers at a time per session and 150 in all', async () => {
  const a = await serve({ source: big() });
  const a1 = await hold(a.port, '/s/abc/0.mp3?l=A'); const a2 = await hold(a.port, '/s/abc/0.mp3?l=A'); held.push(a1.req, a2.req);
  expect([a1.status, a2.status]).toEqual([200, 200]);
  const a3 = await call(a.port, '/s/abc/0.mp3?l=A'); expect([a3.status, a3.headers['retry-after']]).toEqual([503, '1']);
  const b1 = await hold(a.port, '/s/abc/0.mp3?l=B'); held.push(b1.req); expect(b1.status).toBe(200);
  a1.req.destroy(); a2.req.destroy();
  await expect.poll(async () => { const r = await hold(a.port, '/s/abc/0.mp3?l=A'); held.push(r.req); return r.status; }, { timeout: 1000 }).toBe(200);
  const t = await serve({ source: big(), totalLimit: 3 });
  for (const k of ['A', 'B', 'C']) { const r = await hold(t.port, `/s/abc/0.mp3?l=${k}`); held.push(r.req); expect(r.status).toBe(200); }
  expect((await call(t.port, '/s/abc/0.mp3?l=D')).status).toBe(503);
});

/** A raw connection to the loopback socket, closed after the test; `closed` says when the server has closed it. */
function rawConnection(port: number): Promise<{ socket: Socket; closed: Promise<void> }> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1');
    const closed = new Promise<void>((r) => socket.once('close', () => r()));
    socket.on('error', () => {}); socket.once('connect', () => resolve({ socket, closed })); socket.once('error', reject);
    others.push({ close: () => socket.destroy() });
  });
}
const within = (p: Promise<void>, ms: number) => Promise.race([p.then(() => true), sleep(ms).then(() => false)]);

test('each socket keeps at most its connections: one more is closed at once, and those kept are answered', async () => {
  expect(MAX_CONNECTIONS).toBe(256);
  const { port } = await serve({ maxConnections: 2 });
  const a = await rawConnection(port); await rawConnection(port); await sleep(100);
  const c = await rawConnection(port);
  expect(await within(c.closed, 2000)).toBe(true);
  a.socket.write('GET /info HTTP/1.1\r\nHost: x\r\n\r\n');
  expect(await new Promise<string>((r) => a.socket.once('data', (d: Buffer) => r(d.toString())))).toMatch(/^HTTP\/1\.1 200/);
});

test('a request whose headers never finish is closed within about 15 s', async () => {
  const { port } = await serve();
  const slow = await rawConnection(port); slow.socket.write('GET /info HTTP/1.1\r\nHost: x\r\n');
  expect(await within(slow.closed, 8000)).toBe(false);
  expect(await within(slow.closed, 12000)).toBe(true);
});

test("nothing the server emits, logs or answers carries a listener's address", async () => {
  const logged: string[] = []; const { s, port } = await serve({ log: (m) => logged.push(m), testMode: true }); const emitted: unknown[] = [];
  s.on('listeners', (n: unknown) => emitted.push(n));
  const headers = { 'X-Forwarded-For': '203.0.113.77', 'CF-Connecting-IP': '203.0.113.78', 'True-Client-IP': '203.0.113.79', Forwarded: 'for=203.0.113.80', 'X-Real-IP': '203.0.113.81', 'CF-IPCountry': 'ZZ-MARKER' };
  const answers: Res[] = [];
  answers.push(await call(port, '/', { headers }), await call(port, '/assets/app-1.js', { headers }));
  const joined = await call(port, '/join', { method: 'POST', headers }); answers.push(joined);
  const { id } = JSON.parse(joined.body.toString()) as { id: string };
  for (const path of [`/live.m3u8?l=${id}`, '/s/abc/1.mp3?l=' + id, '/info', '/nope', '/live.m3u8?l=bad!']) answers.push(await call(port, path, { headers }));
  answers.push(await call(port, '/s/abc/1.mp3', { headers: { ...headers, Range: 'bytes=0-9' } }));
  const all = JSON.stringify({ emitted, logged, answers: answers.map((r) => ({ status: r.status, headers: r.headers, body: r.body.toString('latin1') })) });
  expect(all).not.toContain('203.0.113.'); expect(all).not.toContain('ZZ-MARKER');
});
