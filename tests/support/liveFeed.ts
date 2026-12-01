// A live stream for the listener page's tests: a real StreamServer (test mode, the built page in out/listen) and
// SegmentStore, fed in real time with real MP3 of the test signal (tests/support/mp3Fixture.ts).
import { resolve } from 'node:path';
import { StreamServer } from '../../src/main/stream/server';
import { SegmentStore } from '../../src/stream/hls';
import { SEGMENT_SECONDS } from '../../src/stream/segment';
import type { StreamKbps } from '../../src/shared/stream';
import { toneSegments } from './mp3Fixture';

const PAGE = resolve(import.meta.dirname, '../../out/listen');

export interface LiveFeed {
  /** The page's address: http://127.0.0.1:<port>/ */
  url: string;
  store: SegmentStore;
  server: StreamServer;
  /** A new encoder, as when the engine starts one again: a new epoch, a discontinuity. */
  newEpoch(): Promise<void>;
  /** The end, as Stop puts it in. */
  end(): void;
  /** Closes the server, waits 1 s, and serves a new stream (prefilled) at the same address. */
  restart(): Promise<void>;
  setInfo(i: { dj: string; cap: number }): void;
  close(): Promise<void>;
}

/** `prefill` segments at once (3), then one every 1008 ms. */
export async function startLiveFeed(o: { kbps: StreamKbps; cap?: number; prefill?: number; dj?: string }): Promise<LiveFeed> {
  let info = { dj: o.dj ?? 'MiniDJ', cap: o.cap ?? 25 };
  let epoch = 1;
  let tones = await toneSegments(o.kbps);
  let store = new SegmentStore();
  let server = new StreamServer({ pageDir: PAGE, source: store, testMode: true, log: () => {} });
  const port = await server.startLoopback();
  server.setInfo(info);
  const add = () => { store.add({ epoch, gap: false, bytes: tones.next() }); };
  const prefill = () => { for (let i = 0; i < (o.prefill ?? 3); i++) add(); };
  prefill();
  let timer: ReturnType<typeof setInterval> | null = setInterval(add, SEGMENT_SECONDS * 1000);
  const feed: LiveFeed = {
    url: `http://127.0.0.1:${port}/`,
    get store() { return store; },
    get server() { return server; },
    async newEpoch() {
      tones = await toneSegments(o.kbps);
      epoch++;
    },
    end() { store.end(); },
    async restart() {
      if (timer) clearInterval(timer);
      timer = null;
      await server.close();
      await new Promise((r) => setTimeout(r, 1000));
      store = new SegmentStore();
      server = new StreamServer({ pageDir: PAGE, source: store, testMode: true, log: () => {} });
      await server.startLoopback(port);
      server.setInfo(info);
      prefill();
      timer = setInterval(add, SEGMENT_SECONDS * 1000);
    },
    setInfo(i) {
      info = { ...i };
      server.setInfo(info);
    },
    async close() {
      if (timer) clearInterval(timer);
      timer = null;
      await server.close();
    },
  };
  return feed;
}
