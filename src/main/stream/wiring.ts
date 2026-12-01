// Go Live in the app: gives the state machine (goLive.ts) its real parts — the tunnel program, the stream server,
// the segment store, the engine, the Wi-Fi address, the clipboard and the panel — and connects it to the bus.
// Every listener catches its own faults: a streaming fault never reaches the music, the keys or quitting.
import { clipboard } from 'electron';
import { join } from 'node:path';
import type { Settings } from '../../shared/settings';
import type { EngineState } from '../../shared/state';
import type { StreamKbps, StreamSettings } from '../../shared/stream';
import { SegmentStore } from '../../stream/hls';
import type { AppCommand, Bus } from '../bus';
import type { SettingsStore } from '../settingsStore';
import { GoLive } from './goLive';
import { lanAddressNow, tunnelLauncher, tunnelProgram, tunnelReadyMs } from './hooks';
import { StreamServer } from './server';
import { cleanUpLeftoverTunnel, Tunnel } from './tunnel';

export interface StreamingOptions {
  bus: Bus;
  settings: SettingsStore;
  userData: string;
  appPath: string;
  resourcesPath: string;
  packaged: boolean;
  env: NodeJS.ProcessEnv;
  testMode: boolean;
  showPanel: () => void;
  log: (text: string) => void;
}

export interface Streaming {
  goLive: GoLive;
  /** What a new engine window starts with: the quality while Go Live is on, else null. */
  engineStream(): { kbps: StreamKbps } | null;
  /** As quitting begins: the end into the playlist, the DJ sees off, nothing waits. */
  quitBegins(): void;
  /** After the music is given back: the tunnel and the sockets end, waiting at most half a second. */
  endForQuit(): Promise<void>;
}

export function attachStreaming(o: StreamingOptions): Streaming {
  const warn = (what: string, e: unknown) => console.warn(`Go Live: ${what} failed:`, e);
  const program = tunnelProgram({ env: o.env, resourcesPath: o.resourcesPath, packaged: o.packaged, platform: process.platform });
  const pidFile = join(o.userData, 'tunnel.pid');
  // A tunnel program a crashed or killed MiniDJ left running (the same program, by its full path) is ended. It is
  // looked for once start-up's own work is done (routing first), never holding up the main process meanwhile; the
  // first tunnel waits for it.
  const leftover = program === null ? Promise.resolve() : new Promise<void>((resolve) => setTimeout(resolve, 0))
    .then(() => cleanUpLeftoverTunnel(pidFile, program))
    .then((ended) => { if (ended) o.log('Go Live: ended a link program left from an earlier run'); })
    .catch((e: unknown) => warn('ending a link program left from an earlier run', e));
  // R-s7's fallback: a packaged MiniDJ on Windows starts cloudflared through the helper, in a Windows job that ends it
  // with MiniDJ however MiniDJ ends; elsewhere it starts directly.
  const launcher = tunnelLauncher({ program, resourcesPath: o.resourcesPath, packaged: o.packaged, platform: process.platform });
  const tunnel = new Tunnel({ program, homeDir: join(o.userData, 'tunnel-home'), pidFile, readyMs: tunnelReadyMs(o.env), env: o.env, waitFor: leftover, launcher });
  const pageDir = join(o.appPath, 'out', 'listen');
  const goLive = new GoLive({
    makeStore: () => new SegmentStore(),
    makeServer: (store) => new StreamServer({ pageDir, source: store, testMode: o.testMode, log: o.log }),
    tunnel,
    engineStream: (kbps) => o.bus.engineCommand({ cmd: 'stream', kbps }),
    lanAddress: () => lanAddressNow(o.env),
    copy: (text) => clipboard.writeText(text),
    showPanel: o.showPanel,
    settings: () => o.settings.get().stream,
    publish: (state) => o.bus.setLive(state),
    log: o.log,
  });

  o.bus.on('segment', (seg: unknown) => {
    try {
      goLive.onSegment(seg);
    } catch (e) {
      warn('taking a segment', e);
    }
  });
  o.bus.on('command', (c: AppCommand) => {
    try {
      if (c.cmd === 'goLive') goLive.start({ wifiOnly: c.wifiOnly });
      else if (c.cmd === 'stopLive') goLive.stop();
      else if (c.cmd === 'copyLiveLink') goLive.copyLink(c.which);
    } catch (e) {
      warn(`the command ${c.cmd}`, e);
    }
  });
  // An engine page still starting when Go Live asked it to stream did not hear the command: each new engine page's
  // first report (seq 1) is asked again while Go Live is on. Asking again at the same quality changes nothing.
  o.bus.on('engine', (s: EngineState | null) => {
    try {
      const want = s?.seq === 1 ? goLive.engineConfig() : null;
      if (want) o.bus.engineCommand({ cmd: 'stream', kbps: want.kbps });
    } catch (e) {
      warn('asking a new engine to stream', e);
    }
  });
  let previous: StreamSettings = o.settings.get().stream;
  o.bus.on('settings', (next: Settings) => {
    try {
      const prev = previous;
      previous = next.stream;
      goLive.onSettings(next.stream, prev);
    } catch (e) {
      warn('applying the stream settings', e);
    }
  });

  return {
    goLive,
    engineStream: () => goLive.engineConfig(),
    quitBegins: () => goLive.quitBegins(),
    endForQuit: () => goLive.endForQuit(),
  };
}
