// Go Live: the state machine that ties the encoder, the segment store, the stream server, the Wi-Fi link and the
// tunnel together (design 6.7). Only the DJ starts it. Every method catches its own faults: nothing here can stop
// the app's other work, and nothing it does waits on the engine's audio. It never logs a link, an address, a port
// or a session. No Electron import: src/main/stream/wiring.ts gives it the real parts.
import type { EventEmitter } from 'node:events';
import { LIVE_OFF, type LiveProblem, type LiveState, type StreamKbps, type StreamSettings } from '../../shared/stream';
import type { SegmentStore } from '../../stream/hls';
import { parseSegment } from '../../stream/segment';
import { scrubTunnelLine } from './scrub';
import type { TunnelProblem, TunnelStart } from './tunnel';

/** After Stop, the sockets answer this long (so players read the end), then the tunnel and the sockets end (R-s15). */
export const STOP_TAIL_MS = 3000;
/** At quit, ending the tunnel and the sockets waits at most this long. */
export const QUIT_WAIT_MS = 500;
/** This long without a segment says no sound reaches the stream. */
export const NO_SOUND_MS = 5000;
/** The public link's program this long without a connection to Cloudflare says the link has dropped (it may come back). */
export const LINK_DOWN_MS = 5000;
/** How often the Wi-Fi address is looked at while the Wi-Fi link is wanted. */
export const LAN_CHECK_MS = 10000;
/** Before the first, second and third try to make a new link after one dropped, each after the last one failed (R-p10). */
export const RESTART_WAITS_MS = [0, 5000, 15000] as const;
const TICK_MS = 1000;

/** The stream server as Go Live uses it (StreamServer fits); it emits 'listeners' (count). */
export interface GoLiveServer extends EventEmitter {
  startLoopback(): Promise<number>;
  setLan(address: string | null): Promise<number | null>;
  setInfo(info: { dj: string; cap: number }): void;
  close(): Promise<void>;
}

/**
 * The tunnel as Go Live uses it (Tunnel fits); it emits 'exit' when a ready tunnel's program ends by itself, and
 * 'connection' (connected: boolean) while it runs, whenever its connection to Cloudflare goes or comes back.
 */
export interface GoLiveTunnel extends EventEmitter {
  start(localUrl: string): Promise<TunnelStart>;
  stop(): Promise<void>;
  readonly lastLines: readonly string[];
}

export interface GoLiveDeps {
  makeStore(): SegmentStore;
  makeServer(store: SegmentStore): GoLiveServer;
  tunnel: GoLiveTunnel;
  /** Asks the engine to stream at this quality, or to stop (null). */
  engineStream(kbps: StreamKbps | null): void;
  /** This PC's address for the Wi-Fi link now, or null. */
  lanAddress(): string | null;
  copy(text: string): void;
  showPanel(): void;
  settings(): StreamSettings;
  publish(state: LiveState): void;
  log(text: string): void;
  /** Milliseconds on a clock that cannot jump. */
  now?(): number;
}

/** "12 s", "2 min 5 s", "1 h 2 min". */
export function formatLiveDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${s % 60} s`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}

type TunnelPhase = 'idle' | 'starting' | 'up' | 'restarting' | 'failed';

/** One Go Live, from Go Live to Stop. */
interface Run {
  store: SegmentStore;
  server: GoLiveServer;
  status: 'starting' | 'live';
  startedAt: number;
  wifiOnly: boolean;
  port: number | null;
  lanWanted: boolean;
  lanAddress: string | null;
  lanPort: number | null;
  noNetwork: boolean;
  lanCheckedAt: number;
  url: string | null;
  tunnel: TunnelPhase;
  tunnelTry: number;
  tunnelProblem: TunnelProblem | null;
  dropped: boolean;
  /** Since when the public link's program has had no connection to Cloudflare (while up), and whether that says so yet. */
  linkDownSince: number | null;
  linkDown: boolean;
  restartTry: number;
  restartTimer: ReturnType<typeof setTimeout> | null;
  linkChanged: boolean;
  copiedFirst: boolean;
  copyNextPublic: boolean;
  lastSegmentAt: number;
  noSound: boolean;
  lastEpoch: number | null;
  expectNewEpoch: boolean;
  toldEncoder: boolean;
  toldBehind: boolean;
  listeners: number;
  maxListeners: number;
  ticker: ReturnType<typeof setInterval> | null;
}

export class GoLive {
  private readonly deps: GoLiveDeps;
  private readonly now: () => number;
  private live: LiveState = { ...LIVE_OFF };
  private run: Run | null = null;
  /** A Go Live's parts during the 3 s after Stop, or while quitting. */
  private ending: Run | null = null;
  private tailTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingStart: { wifiOnly: boolean } | null = null;

  constructor(deps: GoLiveDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => performance.now());
    deps.tunnel.on('exit', () => this.guard(() => this.tunnelEnded()));
    deps.tunnel.on('connection', (connected: boolean) => this.guard(() => this.tunnelConnection(connected)));
  }

  get state(): LiveState {
    return { ...this.live };
  }

  /** The loopback address while the server runs (for the test bridge only, never in the app state). */
  get loopbackUrl(): string | null {
    return this.run?.port ? `http://127.0.0.1:${this.run.port}/` : null;
  }

  /** The tunnel program's last lines (for the test bridge only). */
  get tunnelLines(): readonly string[] {
    return this.deps.tunnel.lastLines;
  }

  /** Go Live (R-s10): opens the panel and starts everything; while live without a public link, tries only the tunnel. */
  start(o: { wifiOnly?: boolean } = {}): void {
    this.guard(() => {
      const wifiOnly = o.wifiOnly === true;
      this.deps.showPanel();
      if (this.tailTimer !== null) {
        // The last stream is still ending: this one starts once it has, and the DJ sees it starting at once.
        this.pendingStart = { wifiOnly };
        if (this.live.status !== 'starting') {
          this.live = { ...LIVE_OFF, status: 'starting' };
          this.publish();
        }
        return;
      }
      const r = this.run;
      if (r) {
        if (r.status === 'live' && r.url === null && !wifiOnly && (r.tunnel === 'idle' || r.tunnel === 'failed')) {
          r.copyNextPublic = true;
          // The last try's fault is not shown while the new one runs: its answer says what is so.
          r.tunnelProblem = null;
          this.startTunnel(r);
          this.publish();
        }
        return;
      }
      this.begin(wifiOnly);
    });
  }

  /** Stop (R-s15): the end into the playlist at once and the DJ sees off; the sockets answer 3 s more, then all ends. */
  stop(): void {
    this.guard(() => {
      const r = this.run;
      if (!r) {
        // A failed Go Live, or one waiting for the last stream to end (which then never starts): off at once.
        this.pendingStart = null;
        if (this.live.status !== 'off') this.setOff();
        return;
      }
      this.run = null;
      this.stopTimers(r);
      r.store.end();
      this.deps.engineStream(null);
      if (r.lanPort !== null) this.deps.log('Go Live: stopped sharing on the Wi-Fi');
      this.deps.log(`Go Live: stopped after ${formatLiveDuration(this.now() - r.startedAt)}; at most ${r.maxListeners} listeners at once`);
      this.setOff();
      this.ending = r;
      this.tailTimer = setTimeout(() => this.guard(() => {
        this.tailTimer = null;
        this.ending = null;
        this.endParts(r);
        const next = this.pendingStart;
        this.pendingStart = null;
        if (next) this.begin(next.wifiOnly);
      }), STOP_TAIL_MS);
    });
  }

  /** Copies the public link, the Wi-Fi link, or (none asked) whichever there is; copying the public link clears link-changed. */
  copyLink(which?: 'public' | 'lan'): void {
    this.guard(() => {
      const target = which === 'public' ? this.live.url : which === 'lan' ? this.live.lanUrl : (this.live.url ?? this.live.lanUrl);
      if (!target) return;
      this.copy(target);
      const r = this.run;
      if (r && target === r.url && r.linkChanged) {
        r.linkChanged = false;
        this.publish();
      }
    });
  }

  /** A segment from the engine: checked, then stored while Go Live is on. */
  onSegment(raw: unknown): void {
    this.guard(() => {
      const r = this.run;
      if (!r) return;
      const seg = parseSegment(raw);
      if (!seg) return;
      if (r.lastEpoch !== null && seg.epoch !== r.lastEpoch) {
        if (r.expectNewEpoch) r.expectNewEpoch = false;
        else if (!r.toldEncoder) {
          r.toldEncoder = true;
          this.deps.log('Go Live: the encoder started again; listeners heard a short gap');
        }
      }
      r.lastEpoch = seg.epoch;
      if ((seg.tapDropped > 0 || seg.gap) && !r.toldBehind) {
        r.toldBehind = true;
        this.deps.log('Go Live: the stream fell behind the music; listeners heard a gap');
      }
      r.store.add(seg);
      r.lastSegmentAt = this.now();
      if (r.noSound) {
        r.noSound = false;
        this.publish();
      }
    });
  }

  /** The stream settings changed: quality restarts the encoder, room and name apply at once, the Wi-Fi switch opens or closes its link. */
  onSettings(next: StreamSettings, prev: StreamSettings): void {
    this.guard(() => {
      const r = this.run;
      if (!r) return;
      if (next.kbps !== prev.kbps) {
        r.expectNewEpoch = true;
        this.deps.engineStream(next.kbps);
      }
      if (next.cap !== prev.cap || next.dj !== prev.dj) r.server.setInfo({ dj: next.dj, cap: next.cap });
      if (next.lan === prev.lan) return;
      if (next.lan) {
        r.lanWanted = true;
        void this.openLan(r).catch((e: unknown) => this.oops(e));
        return;
      }
      r.lanWanted = false;
      const had = r.lanPort !== null;
      r.lanAddress = null;
      r.lanPort = null;
      r.noNetwork = false;
      void r.server.setLan(null).catch((e: unknown) => this.oops(e));
      if (had) this.deps.log('Go Live: stopped sharing on the Wi-Fi');
      // The Wi-Fi link was the only link, and no public one is working or coming: the stream stops.
      if (r.url === null && r.tunnel !== 'starting' && r.tunnel !== 'restarting') this.stop();
      else this.publish();
    });
  }

  /** What a new engine window starts with: the quality while starting or live, else nothing. */
  engineConfig(): { kbps: StreamKbps } | null {
    return this.run ? { kbps: this.deps.settings().kbps } : null;
  }

  /** As quitting begins: the end into the playlist, the DJ sees off, nothing waits. */
  quitBegins(): void {
    this.guard(() => {
      const r = this.run;
      if (r) {
        this.run = null;
        this.stopTimers(r);
        r.store.end();
        this.deps.engineStream(null);
        this.ending = r;
      }
      this.pendingStart = null;
      if (this.live.status !== 'off') this.setOff();
    });
  }

  /** After the music is given back: ends the tunnel and the sockets, waiting at most QUIT_WAIT_MS. */
  async endForQuit(): Promise<void> {
    if (this.tailTimer !== null) clearTimeout(this.tailTimer);
    this.tailTimer = null;
    const parts = [this.ending, this.run].filter((r): r is Run => r !== null);
    this.ending = null;
    this.run = null;
    const work = Promise.allSettled([this.deps.tunnel.stop(), ...parts.map((r) => r.server.close())]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([work, new Promise<void>((resolve) => { timer = setTimeout(resolve, QUIT_WAIT_MS); })]);
    clearTimeout(timer);
  }

  // ---- the parts of one Go Live ----

  private begin(wifiOnly: boolean): void {
    const s = this.deps.settings();
    this.deps.log('Go Live: starting');
    const store = this.deps.makeStore();
    const server = this.deps.makeServer(store);
    const now = this.now();
    const r: Run = {
      store, server, status: 'starting', startedAt: now, wifiOnly, port: null,
      lanWanted: wifiOnly || s.lan, lanAddress: null, lanPort: null, noNetwork: false, lanCheckedAt: now,
      url: null, tunnel: 'idle', tunnelTry: 0, tunnelProblem: null, dropped: false, linkDownSince: null, linkDown: false, restartTry: 0, restartTimer: null, linkChanged: false,
      copiedFirst: false, copyNextPublic: false, lastSegmentAt: now, noSound: false, lastEpoch: null, expectNewEpoch: false,
      toldEncoder: false, toldBehind: false, listeners: 0, maxListeners: 0, ticker: null,
    };
    this.run = r;
    server.on('listeners', (n: number) => this.guard(() => {
      if (this.run !== r) return;
      r.listeners = n;
      r.maxListeners = Math.max(r.maxListeners, n);
      this.publish();
    }));
    server.setInfo({ dj: s.dj, cap: s.cap });
    this.deps.engineStream(s.kbps);
    r.ticker = setInterval(() => this.guard(() => this.tick(r)), TICK_MS);
    this.publish();
    void (async () => {
      const port = await server.startLoopback();
      if (this.run !== r) return;
      r.port = port;
      if (r.lanWanted) await this.openLan(r);
      if (this.run !== r) return;
      if (!wifiOnly) this.startTunnel(r);
      else if (r.lanPort !== null) this.goLive(r);
      else this.fail(r, 'no-network');
    })().catch((e: unknown) => {
      // A Go Live that has ended meanwhile closed its server itself: nothing went wrong.
      if (this.run !== r) return;
      this.oops(e);
      // MiniDJ's own stream server could not start: said as MiniDJ's failure, not Cloudflare's.
      this.fail(r, 'stream-failed');
    });
  }

  /** Opens (or moves) the Wi-Fi socket on this PC's address; none says no-network. */
  private async openLan(r: Run): Promise<void> {
    const address = this.deps.lanAddress();
    r.lanCheckedAt = this.now();
    if (address === null) {
      r.noNetwork = true;
      this.publish();
      return;
    }
    const port = await r.server.setLan(address);
    if (this.run !== r || !r.lanWanted) return;
    if (port === null) {
      r.lanAddress = null;
      r.lanPort = null;
      r.noNetwork = true;
    } else {
      const was = r.lanPort !== null;
      r.lanAddress = address;
      r.lanPort = port;
      r.noNetwork = false;
      if (!was) this.deps.log('Go Live: sharing on the Wi-Fi');
    }
    this.publish();
  }

  private startTunnel(r: Run): void {
    r.tunnel = r.dropped ? 'restarting' : 'starting';
    const attempt = ++r.tunnelTry;
    this.deps.tunnel.start(`http://127.0.0.1:${r.port}`).then(
      (answer) => this.guard(() => this.tunnelAnswered(r, attempt, answer)),
      () => this.guard(() => this.tunnelAnswered(r, attempt, { ok: false, problem: 'tunnel-failed', detail: null })),
    );
  }

  private tunnelAnswered(r: Run, attempt: number, answer: TunnelStart): void {
    if (this.run !== r || r.tunnelTry !== attempt) {
      // A Go Live that has stopped: the tunnel it was making is ended (when no other Go Live has taken over).
      if (answer.ok && this.run === null) void this.deps.tunnel.stop().catch(() => {});
      return;
    }
    if (answer.ok) {
      const restarted = r.dropped;
      r.url = answer.url;
      r.tunnel = 'up';
      r.tunnelProblem = null;
      r.dropped = false;
      r.linkDownSince = null;
      r.linkDown = false;
      r.restartTry = 0;
      this.deps.log(`Go Live: the public link is up (${answer.ms} ms)`);
      // A link made by the restart rule is shown, not copied (R-s8); one Go Live was pressed for is (R-p21).
      if (restarted && !r.copyNextPublic) r.linkChanged = true;
      else if (!r.copiedFirst || r.copyNextPublic) {
        this.copy(answer.url);
        r.copiedFirst = true;
        r.linkChanged = false;
      }
      r.copyNextPublic = false;
      this.goLive(r);
      return;
    }
    this.deps.log(`Go Live: the public link could not be made: ${answer.problem}${answer.detail ? ` (${answer.detail})` : ''}`);
    if (r.dropped && r.restartTry < RESTART_WAITS_MS.length - 1) {
      r.restartTry++;
      r.restartTimer = setTimeout(() => this.guard(() => {
        r.restartTimer = null;
        if (this.run === r) this.startTunnel(r);
      }), RESTART_WAITS_MS[r.restartTry]);
      return;
    }
    r.dropped = false;
    r.tunnel = 'failed';
    r.tunnelProblem = answer.problem;
    r.url = null;
    r.copyNextPublic = false;
    if (r.lanPort !== null) this.goLive(r);
    else this.fail(r, answer.problem);
  }

  /** The tunnel's program ended by itself while live: the link is gone; try again by the restart rule. */
  private tunnelEnded(): void {
    const r = this.run;
    if (!r || r.tunnel !== 'up') return;
    r.url = null;
    r.tunnel = 'restarting';
    r.dropped = true;
    r.linkDownSince = null;
    r.linkDown = false;
    r.linkChanged = false;
    r.restartTry = 0;
    this.deps.log('Go Live: the public link dropped; making a new one');
    this.publish();
    r.restartTimer = setTimeout(() => this.guard(() => {
      r.restartTimer = null;
      if (this.run === r) this.startTunnel(r);
    }), RESTART_WAITS_MS[0]);
  }

  /**
   * The public link's program lost or found its connection to Cloudflare (it reconnects by itself, keeping the link):
   * LINK_DOWN_MS without one says link-dropped (see tick), and the connection coming back clears it at once. Only
   * while the link is up; nothing of it is logged.
   */
  private tunnelConnection(connected: boolean): void {
    const r = this.run;
    if (!r || r.tunnel !== 'up') return;
    if (!connected) {
      r.linkDownSince ??= this.now();
      return;
    }
    r.linkDownSince = null;
    if (r.linkDown) {
      r.linkDown = false;
      this.publish();
    }
  }

  /** Live: the first working link of this Go Live is copied (the public one, or the Wi-Fi one when it is the only one). */
  private goLive(r: Run): void {
    r.status = 'live';
    if (!r.copiedFirst) {
      const link = r.url ?? this.lanUrlOf(r);
      if (link) {
        this.copy(link);
        r.copiedFirst = true;
      }
    }
    this.publish();
  }

  /** Go Live failed: everything ends, and the panel says why. */
  private fail(r: Run, problem: LiveProblem): void {
    this.run = null;
    this.stopTimers(r);
    this.deps.engineStream(null);
    this.endParts(r);
    this.live = { status: 'failed', url: null, lanUrl: null, listeners: 0, problem };
    this.deps.publish({ ...this.live });
  }

  private endParts(r: Run): void {
    void this.deps.tunnel.stop().catch(() => {});
    void r.server.close().catch(() => {});
  }

  private tick(r: Run): void {
    if (this.run !== r) return;
    const now = this.now();
    const quiet = now - r.lastSegmentAt >= NO_SOUND_MS;
    const down = r.tunnel === 'up' && r.linkDownSince !== null && now - r.linkDownSince >= LINK_DOWN_MS;
    if (quiet !== r.noSound || down !== r.linkDown) {
      r.noSound = quiet;
      r.linkDown = down;
      this.publish();
    }
    if (r.lanWanted && now - r.lanCheckedAt >= LAN_CHECK_MS) {
      r.lanCheckedAt = now;
      void this.recheckLan(r).catch((e: unknown) => this.oops(e));
    }
  }

  /** The Wi-Fi address now: a change moves the socket; none closes it and says no-network; one again opens it. */
  private async recheckLan(r: Run): Promise<void> {
    const address = this.deps.lanAddress();
    if (address === r.lanAddress && (address !== null || r.noNetwork)) return;
    if (address === null) {
      const had = r.lanPort !== null;
      r.lanAddress = null;
      r.lanPort = null;
      r.noNetwork = true;
      await r.server.setLan(null);
      if (had) this.deps.log('Go Live: stopped sharing on the Wi-Fi');
      this.publish();
      return;
    }
    await this.openLan(r);
  }

  private stopTimers(r: Run): void {
    if (r.ticker !== null) clearInterval(r.ticker);
    r.ticker = null;
    if (r.restartTimer !== null) clearTimeout(r.restartTimer);
    r.restartTimer = null;
  }

  private lanUrlOf(r: Run): string | null {
    return r.lanAddress !== null && r.lanPort !== null ? `http://${r.lanAddress}:${r.lanPort}/` : null;
  }

  /**
   * One problem at a time (R-p11): the tunnel faults, then link-dropped (the program ended, or has had no connection
   * for a few seconds), no-sound, link-changed, no-network.
   */
  private problemOf(r: Run): LiveProblem | null {
    if (r.status === 'live' && r.tunnelProblem !== null) return r.tunnelProblem;
    if (r.dropped || r.linkDown) return 'link-dropped';
    if (r.noSound) return 'no-sound';
    if (r.linkChanged) return 'link-changed';
    if (r.lanWanted && r.noNetwork) return 'no-network';
    return null;
  }

  private publish(): void {
    const r = this.run;
    if (r) this.live = { status: r.status, url: r.url, lanUrl: this.lanUrlOf(r), listeners: r.listeners, problem: this.problemOf(r) };
    try {
      this.deps.publish({ ...this.live });
    } catch (e) {
      this.oops(e);
    }
  }

  private setOff(): void {
    this.live = { ...LIVE_OFF };
    this.publish();
  }

  private copy(text: string): void {
    try {
      this.deps.copy(text);
    } catch (e) {
      this.oops(e);
    }
  }

  private guard(fn: () => void): void {
    try {
      fn();
    } catch (e) {
      this.oops(e);
    }
  }

  /** A fault of the stream, told without links or addresses. */
  private oops(e: unknown): void {
    try {
      this.deps.log(`Go Live: something went wrong: ${scrubTunnelLine(e instanceof Error ? e.message : String(e))}`);
    } catch {
      // Nothing more to do.
    }
  }
}
