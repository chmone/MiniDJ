// The stream server: the listener page, the live playlist and the segments, from memory, on 127.0.0.1 (the
// tunnel's target, never shown to anyone) and, while sharing at home, on this PC's private address. It reads a
// request's method, path, query and Range header and nothing else: never the socket's address, never any other
// header. It logs nothing per request. Node's http only; no Electron import.
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type OutgoingHttpHeaders, type Server, type ServerResponse } from 'node:http';
import { extname, join } from 'node:path';

/** The Wi-Fi link's port, and the last one tried before any free port (R-s9). */
export const LAN_PORT = 47474;
export const LAN_PORT_LAST = 47483;
/** A listener counts while their playlist was fetched (or they joined) within this time (R-s16). */
export const LISTENER_WINDOW_MS = 10000;
/** Segment answers in flight at most, per listener and in all (R-s24); beyond: 503 with Retry-After: 1. */
export const SESSION_SEGMENT_LIMIT = 2;
export const TOTAL_SEGMENT_LIMIT = 150;
/** /join says wait until the stream holds this many segments. */
export const JOIN_MIN_SEGMENTS = 3;
/**
 * Connections each socket keeps at most; one more is closed at once. Far above a full room (100 listeners, each with
 * a connection or two), it bounds what anyone holding a link can tie up. The limits above count only the answers
 * MiniDJ is still writing: a segment is handed to the system at once, so they bind only while a listener lags.
 */
export const MAX_CONNECTIONS = 256;
/** A request's headers must come within HEADERS_MS and the whole request within REQUEST_MS (looked at every CHECK_MS). */
const HEADERS_MS = 10000;
const REQUEST_MS = 15000;
const CHECK_MS = 5000;
/** The page's own origin only, plus blob: for media and hls.js' worker; no WebAssembly, nothing from elsewhere. */
export const PAGE_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** What the server serves the sound from: a SegmentStore (src/stream/hls.ts). */
export interface SegmentSource {
  readonly streamId: string;
  readonly ended: boolean;
  readonly count: number;
  readonly writer: { readonly extension: string; readonly contentType: string };
  get(seq: number): { bytes: Uint8Array } | undefined;
  playlist(session: string): string;
}

export interface StreamServerOptions {
  /** The built listener page: index.html and assets/ (read once, here; source maps left out). */
  pageDir: string;
  source: SegmentSource;
  /** Adds <meta name="minidj-test" content="1"> to the page (test mode only). */
  testMode?: boolean;
  /** Failures only, never a request's details or an address. */
  log?: (message: string) => void;
  /** Milliseconds on a clock that cannot jump. */
  now?: () => number;
  /** How often quiet listeners are counted out. */
  sweepMs?: number;
  sessionLimit?: number;
  totalLimit?: number;
  /** Connections each socket keeps at most (MAX_CONNECTIONS). */
  maxConnections?: number;
}

const BASE_HEADERS: OutgoingHttpHeaders = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' };
/**
 * A page file named by its content (the build's 8-character hash before the extension): its name changes whenever
 * it does, so browsers and Cloudflare may keep it, and the DJ's upload does not carry it again for every listener.
 */
const CONTENT_NAMED = /-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/;
const KEEP_FOR_GOOD = 'public, max-age=31536000, immutable';
const SESSION_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SEGMENT_PATH = /^\/s\/([0-9a-f]{1,64})\/(\d{1,15})\.([a-z0-9]{1,8})$/;
const ASSET_TYPES: Record<string, string> = { '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

type Range = { start: number; end: number } | 'unsatisfiable' | null;

/** One byte range (bytes=a-b, a-, -n) of a body of `size` bytes; null to ignore the header (absent, malformed, several ranges). */
function parseRange(header: string | undefined, size: number): Range {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    const n = Number(m[2]);
    return n === 0 ? 'unsatisfiable' : { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(m[1]);
  const end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (start >= size) return 'unsatisfiable';
  return start > end ? null : { start, end };
}

/** Emits 'listeners' (count: number) whenever the count changes. */
export class StreamServer extends EventEmitter {
  private readonly source: SegmentSource;
  private readonly log: (message: string) => void;
  private readonly now: () => number;
  private readonly sessionLimit: number;
  private readonly totalLimit: number;
  private readonly maxConnections: number;
  private readonly page: Buffer | null;
  private readonly assets = new Map<string, { body: Buffer; type: string }>();
  private info = { dj: 'MiniDJ', cap: 25 };
  /** Listener sessions: id → when they last fetched the playlist (or joined). */
  private readonly sessions = new Map<string, number>();
  private count = 0;
  /** Segment answers in flight: per session key, and in all. */
  private readonly inFlight = new Map<string, number>();
  private totalInFlight = 0;
  private loopback: Server | null = null;
  private lan: { server: Server; address: string; port: number } | null = null;
  /** Set by close(): nothing listens again afterwards. */
  private closed = false;
  /** Counts the Wi-Fi socket's changes: a socket still opening when a newer change (or close) comes is closed again. */
  private lanTurn = 0;
  private readonly sweep: ReturnType<typeof setInterval>;

  constructor(o: StreamServerOptions) {
    super();
    this.source = o.source;
    this.log = o.log ?? ((m) => console.warn(m));
    this.now = o.now ?? (() => performance.now());
    this.sessionLimit = o.sessionLimit ?? SESSION_SEGMENT_LIMIT;
    this.totalLimit = o.totalLimit ?? TOTAL_SEGMENT_LIMIT;
    this.maxConnections = o.maxConnections ?? MAX_CONNECTIONS;
    let page: Buffer | null = null;
    try {
      let html = readFileSync(join(o.pageDir, 'index.html'), 'utf8');
      if (o.testMode) html = html.replace(/<head>/i, '<head><meta name="minidj-test" content="1">');
      page = Buffer.from(html, 'utf8');
    } catch {
      this.log('Stream server: the listener page is missing');
    }
    this.page = page;
    try {
      const dir = join(o.pageDir, 'assets');
      for (const name of readdirSync(dir)) {
        if (name.endsWith('.map') || !statSync(join(dir, name)).isFile()) continue;
        this.assets.set(name, { body: readFileSync(join(dir, name)), type: ASSET_TYPES[extname(name).toLowerCase()] ?? 'application/octet-stream' });
      }
    } catch {
      this.log("Stream server: the listener page's files are missing");
    }
    this.sweep = setInterval(() => this.recount(), o.sweepMs ?? 1000);
    this.sweep.unref?.();
  }

  /** Listeners on both links together (EventEmitter already has a `listeners` method). */
  get listenersNow(): number {
    return this.count;
  }

  get loopbackPort(): number | null {
    const a = this.loopback?.address();
    return a && typeof a === 'object' ? a.port : null;
  }

  get lanPort(): number | null {
    return this.lan?.port ?? null;
  }

  setInfo(info: { dj: string; cap: number }): void {
    this.info = { dj: info.dj, cap: info.cap };
  }

  /**
   * Listens on 127.0.0.1, on a free port (or `port`, which the tests use to serve again where they were), and resolves
   * with it. Refused once the server is closed, even when close() came while the socket was opening (it closes again).
   */
  async startLoopback(port = 0): Promise<number> {
    if (this.closed) throw new Error('the stream server is closed');
    if (!this.loopback) {
      const server = this.makeServer();
      await this.listen(server, port, '127.0.0.1');
      if (this.closed) {
        await this.closeServer(server);
        throw new Error('the stream server is closed');
      }
      this.loopback = server;
    }
    return this.loopbackPort!;
  }

  /**
   * Opens, moves or closes the Wi-Fi socket: LAN_PORT…LAN_PORT_LAST, else a free port. Null when closed or it could
   * not listen. A socket still opening when the server closes, or when a newer call switches it off or moves it, is
   * closed again (and its call gives null): no Wi-Fi socket outlives Stop or the switch.
   */
  async setLan(address: string | null): Promise<number | null> {
    if (this.closed) return null;
    if (this.lan && this.lan.address === address) return this.lan.port;
    const turn = ++this.lanTurn;
    const outdated = () => this.closed || turn !== this.lanTurn;
    if (this.lan) {
      const old = this.lan.server;
      this.lan = null;
      await this.closeServer(old);
    }
    if (address === null || outdated()) return null;
    for (let port = LAN_PORT; port <= LAN_PORT_LAST + 1; port++) {
      const server = this.makeServer();
      try {
        await this.listen(server, port > LAN_PORT_LAST ? 0 : port, address);
      } catch (e) {
        if (outdated()) return null;
        if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE' && port <= LAN_PORT_LAST) continue;
        this.log('Stream server: could not share on the Wi-Fi');
        return null;
      }
      if (outdated()) {
        await this.closeServer(server);
        return null;
      }
      const a = server.address();
      const bound = a && typeof a === 'object' ? a.port : port;
      this.lan = { server, address, port: bound };
      return bound;
    }
    return null;
  }

  /** Closes both sockets and every open connection, and any socket still opening. */
  async close(): Promise<void> {
    this.closed = true;
    this.lanTurn++;
    clearInterval(this.sweep);
    const servers = [this.loopback, this.lan?.server].filter((s): s is Server => s !== null && s !== undefined);
    this.loopback = null;
    this.lan = null;
    await Promise.all(servers.map((s) => this.closeServer(s)));
  }

  private makeServer(): Server {
    const server = createServer({ headersTimeout: HEADERS_MS, requestTimeout: REQUEST_MS, connectionsCheckingInterval: CHECK_MS }, (req, res) => this.handle(req, res));
    server.maxConnections = this.maxConnections;
    server.on('clientError', (_e, socket) => socket.destroy());
    return server;
  }

  private listen(server: Server, port: number, host: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const fail = (e: Error) => reject(e);
      server.once('error', fail);
      server.listen(port, host, () => {
        server.off('error', fail);
        server.on('error', () => this.log('Stream server: a socket failed'));
        resolve();
      });
    });
  }

  private closeServer(server: Server): Promise<void> {
    return new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }

  /** Counts the sessions heard from within LISTENER_WINDOW_MS (forgetting the others) and says so when the count changed. */
  private recount(): void {
    const now = this.now();
    for (const [id, at] of this.sessions) if (now - at >= LISTENER_WINDOW_MS) this.sessions.delete(id);
    if (this.sessions.size === this.count) return;
    this.count = this.sessions.size;
    this.emit('listeners', this.count);
  }

  private touch(id: string): void {
    this.sessions.set(id, this.now());
    this.recount();
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    try {
      this.route(req, res);
    } catch {
      this.log('Stream server: a request failed');
      if (!res.headersSent) {
        res.writeHead(500, BASE_HEADERS);
        res.end();
      } else {
        res.destroy();
      }
    }
  }

  private route(req: IncomingMessage, res: ServerResponse): void {
    // Only the method, the path, the query and (for segments) the Range header are ever read.
    const method = req.method ?? 'GET';
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://stream.invalid');
    } catch {
      this.empty(res, 400);
      return;
    }
    const path = url.pathname;
    const readOnly = method === 'GET' || method === 'HEAD';
    if (path === '/join') {
      req.resume();
      if (method !== 'POST') this.empty(res, 405, { Allow: 'POST' });
      else this.join(res);
      return;
    }
    let serve: (() => void) | null = null;
    if (path === '/') serve = () => this.servePage(res);
    else if (path.startsWith('/assets/') && this.assets.has(path.slice('/assets/'.length))) serve = () => this.serveAsset(res, path.slice('/assets/'.length));
    else if (path === '/live.m3u8') serve = () => this.servePlaylist(res, url.searchParams.get('l'));
    else if (path === '/info') serve = () => this.json(res, { dj: this.info.dj, listeners: this.count, live: !this.source.ended });
    else {
      const m = SEGMENT_PATH.exec(path);
      if (m && m[1] === this.source.streamId && m[3] === this.source.writer.extension) serve = () => this.serveSegment(req, res, Number(m[2]), url.searchParams.get('l'));
    }
    if (serve === null) this.empty(res, 404);
    else if (!readOnly) this.empty(res, 405, { Allow: 'GET, HEAD' });
    else serve();
  }

  private servePage(res: ServerResponse): void {
    if (!this.page) {
      this.empty(res, 404);
      return;
    }
    res.writeHead(200, { ...BASE_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PAGE_CSP, 'Content-Length': this.page.length });
    res.end(this.page);
  }

  private serveAsset(res: ServerResponse, name: string): void {
    const asset = this.assets.get(name)!;
    const cache = CONTENT_NAMED.test(name) ? { 'Cache-Control': KEEP_FOR_GOOD } : {};
    res.writeHead(200, { ...BASE_HEADERS, ...cache, 'Content-Type': asset.type, 'Content-Length': asset.body.length });
    res.end(asset.body);
  }

  private join(res: ServerResponse): void {
    this.recount();
    if (this.source.ended) this.json(res, { ended: true });
    else if (this.count >= this.info.cap) this.json(res, { full: true });
    else if (this.source.count < JOIN_MIN_SEGMENTS) this.json(res, { wait: true });
    else {
      const id = randomBytes(16).toString('base64url');
      this.touch(id);
      this.json(res, { id });
    }
  }

  private servePlaylist(res: ServerResponse, id: string | null): void {
    if (id === null || !SESSION_ID.test(id)) {
      this.empty(res, 400);
      return;
    }
    this.recount();
    if (!this.sessions.has(id) && this.count >= this.info.cap) {
      this.empty(res, 503);
      return;
    }
    this.touch(id);
    const body = Buffer.from(this.source.playlist(id), 'utf8');
    res.writeHead(200, { ...BASE_HEADERS, 'Content-Type': 'application/vnd.apple.mpegurl', 'Content-Length': body.length });
    res.end(body);
  }

  private serveSegment(req: IncomingMessage, res: ServerResponse, seq: number, l: string | null): void {
    const held = this.source.get(seq);
    if (!held) {
      this.empty(res, 404);
      return;
    }
    const key = l !== null && SESSION_ID.test(l) ? l : '';
    const mine = this.inFlight.get(key) ?? 0;
    if (mine >= this.sessionLimit || this.totalInFlight >= this.totalLimit) {
      this.empty(res, 503, { 'Retry-After': '1' });
      return;
    }
    this.inFlight.set(key, mine + 1);
    this.totalInFlight++;
    res.once('close', () => {
      this.totalInFlight--;
      const n = (this.inFlight.get(key) ?? 1) - 1;
      if (n > 0) this.inFlight.set(key, n);
      else this.inFlight.delete(key);
    });
    const bytes = held.bytes;
    const size = bytes.length;
    const headers = { ...BASE_HEADERS, 'Content-Type': this.source.writer.contentType, 'Cache-Control': 'public, max-age=60, immutable', 'Accept-Ranges': 'bytes' };
    const range = parseRange(req.headers.range, size);
    if (range === 'unsatisfiable') {
      res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}`, 'Content-Length': 0 });
      res.end();
    } else if (range) {
      const body = bytes.subarray(range.start, range.end + 1);
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${range.start}-${range.end}/${size}`, 'Content-Length': body.length });
      res.end(body);
    } else {
      res.writeHead(200, { ...headers, 'Content-Length': size });
      res.end(bytes);
    }
  }

  private json(res: ServerResponse, value: unknown): void {
    const body = Buffer.from(JSON.stringify(value), 'utf8');
    res.writeHead(200, { ...BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length });
    res.end(body);
  }

  private empty(res: ServerResponse, status: number, extra: OutgoingHttpHeaders = {}): void {
    res.writeHead(status, { ...BASE_HEADERS, ...extra, 'Content-Length': 0 });
    res.end();
  }
}
