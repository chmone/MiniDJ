import { app, BrowserWindow, powerMonitor, session, shell, systemPreferences } from 'electron';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir, release } from 'node:os';
import { dirname, join } from 'node:path';
import { handleAppProtocol, registerAppScheme } from './appProtocol';
import { listensToCable, type Settings } from '../shared/settings';
import type { EngineState } from '../shared/state';
import type { AppCommand } from './bus';
import { Bus } from './bus';
import { CABLE_SETUP_HELP, engineInputMatch, mayUseCable } from './cableConsent';
import { HelperAudioCtl, NullAudioCtl, switchCableOffNow, type AudioCtl } from './helper/audioCtl';
import { AudioClock, beatHealthy, GUARD_BEAT_MS, GuardClient, helperGuardDeps } from './helper/guardClient';
import { foundHelper, resolveHelper, type HelperCommand } from './helper/helperPath';
import { endRunsForExit, makeSpawner } from './helper/jsonProcess';
import { FocusedKeySource } from './keys/focusedKeySource';
import { HelperKeySource } from './keys/helperKeySource';
import { KeyService } from './keys/keyService';
import { captureConsole, LogFile } from './logFile';
import { allowPermissionCheck, allowPermissionRequest } from './permissions';
import { QuitState } from './quitState';
import { asksToQuit } from './secondLaunch';
import { SessionEndCable } from './sessionEndCable';
import { attachRouting, giveBackForQuit, RoutingManager, type MicAccess } from './routing';
import { SettingsStore } from './settingsStore';
import { ShutdownSteps } from './shutdown';
import { attachSleep } from './sleep';
import { helperLookupEnv, recordDialogs, testMusicDir, testUserData } from './testHooks';
import { createTray } from './tray';
import { musicSettingsOf, type MusicSettings } from '../engine/protocol';
import { EngineKeeper } from './engineKeeper';
import { keptEngineWindow } from './windows/engineWindow';
import { HudWindow } from './windows/hudWindow';
import { attachLookAhead } from './lookAhead';
import { LiveWindow } from './windows/liveWindow';
// Streaming (Go Live).
import type { StreamKbps } from '../shared/stream';
import { endTunnelsForExit } from './stream/tunnel';
import { attachStreaming } from './stream/wiring';
import { guardWebContents, UiLink } from './windows/uiLink';
// Updates from GitHub Releases (none of these imports electron-updater: loadUpdater loads it, or the stand-in, by a dynamic import).
import { loadUpdater } from './update/loadUpdater';
import { UpdateService } from './update/updateService';
import { updaterKind } from './update/updaterKind';
// The settings window, and the Corner HUD: its settings copied, and a warning while it runs.
import { screen } from 'electron';
import { askCornerHudRunning, CORNER_HUD_RUNNING, cornerHudMessage, importCornerHud, readCornerHud, watchForCornerHud, type CornerHudImport } from './cornerHud';
import { HELPER_CALL_LIMIT_MS } from './helper/audioCtl';
import { runJson } from './helper/jsonProcess';
import { SettingsInfoFeed } from './settingsInfoFeed';
import { listSoundApps } from './soundApps';
import { cornerHudChecks, cornerHudFile } from './testHooks';
import { SettingsWindow } from './windows/settingsWindow';
// Recording, the engine's step sizes and output device, Start with Windows, and the test seams.
import type { MessageBoxOptions } from 'electron';
import { syncLoginItem } from './loginItem';
import { attachRecording } from './record/attach';
import { Recorder } from './record/recorder';

const testMode = process.env.MINIDJ_TEST === '1';
const onWindows = process.platform === 'win32';

/** How often the routing manager decides. */
const ROUTING_TICK_MS = 500;

/** Whether Windows lets desktop programs use the microphone, which recording from the cable needs. */
function microphoneAccess(): MicAccess {
  if (!onWindows) return 'granted';
  const status = systemPreferences.getMediaAccessStatus('microphone');
  if (status === 'granted') return 'granted';
  return status === 'denied' || status === 'restricted' ? 'denied' : 'unknown';
}

/**
 * The user's Music folder, which recordings go under. Electron throws when it cannot find it; then
 * `Music` in the home folder stands in, so that MiniDJ still starts (and a recording there that cannot
 * be made says so as any other).
 */
function musicFolder(): string {
  try {
    return app.getPath('music');
  } catch {
    return join(homedir(), 'Music');
  }
}

/**
 * Sends the chosen apps' sound through the cable into MiniDJ while MiniDJ can process it. Beside the
 * app runs a guard, which switches the cable off if MiniDJ dies or freezes; without a helper there is
 * no guard, and no routing either. Returns the shutdown step that gives the music back to the
 * speakers, and whether the cable may be on at this moment (for the end of the Windows session).
 */
function routeThroughCable(bus: Bus, helper: HelperCommand | null, o: { routedApps: () => string[]; enabled: () => boolean; cableInput: () => boolean; beatFile: string; events: (text: string) => void }): { giveBack: () => Promise<void>; cableMayBeOn: () => boolean } {
  const ctl: AudioCtl = helper ? new HelperAudioCtl(helper) : new NullAudioCtl();
  // The guard is fed beats that are bad only while the cable may be on and no audio has flowed for a while.
  let guard: GuardClient | null = null;
  const routing = new RoutingManager(ctl, { routedApps: o.routedApps, enabled: o.enabled, cableInput: o.cableInput, guarded: () => guard?.guarded ?? true, micAccess: microphoneAccess, events: o.events });
  const audio = new AudioClock();
  bus.on('engine', (s: EngineState | null, stale: boolean) => audio.onEngine(!!s?.audioFlowing && !stale));
  let guardTimer: ReturnType<typeof setInterval> | null = null;
  let guardLaunched: Promise<void> = Promise.resolve();
  if (helper) {
    try {
      mkdirSync(dirname(o.beatFile), { recursive: true });
    } catch (e) {
      console.warn('Guard: could not make the folder for the beat file:', e);
    }
    const g = new GuardClient(helperGuardDeps(helper, o.beatFile), {
      pid: process.pid,
      beatFile: o.beatFile,
      healthy: () => beatHealthy(routing.state.cable, audio.sinceAudioMs()),
      // A guard that has gone may have switched the cable off: the routing manager looks again.
      onGone: () => routing.recheckCable(),
      onGuarded: () => void routing.tick(),
    });
    guard = g;
    // The beats run from the moment the launch starts, so a guard that has just come up hears one in time.
    guardTimer = setInterval(() => void g.beat(), GUARD_BEAT_MS);
    guardLaunched = g.start();
  }
  // A cable left on is switched off from launch; routing starts once a guard watches (or could
  // not be launched) and the engine's audio flows, so the cable is never switched on for an
  // engine that is not running yet. Without a guard it is not switched on at all.
  void attachRouting(routing, bus, { startAfter: guardLaunched });
  // Windows going to sleep: MiniDJ lets go of the cable, and takes hold again once it has woken and
  // its audio flows. The guard keeps watching; its clock leaves out the time asleep.
  attachSleep(powerMonitor, routing, o.events);
  const routingTimer = setInterval(() => void routing.tick(), ROUTING_TICK_MS);
  bus.on('command', (c: AppCommand) => { if (c.cmd === 'setRouting') void routing.tick(); });
  const giveBack = async () => {
    clearInterval(routingTimer);
    // The guard stands down only once the cable is known not to be on. Otherwise (the helper could
    // not be run, say) the beats end with the app, and the guard switches the cable off once
    // MiniDJ's process has gone.
    if (await giveBackForQuit(routing, guard) && guardTimer !== null) clearInterval(guardTimer);
  };
  return { giveBack, cableMayBeOn: () => routing.cableMayBeOn };
}

// A helper still switching the cable on or routing an app when the app ends is stopped; one that
// is switching it off or clearing a route is left to finish.
app.once('quit', () => endRunsForExit());
process.once('exit', () => endRunsForExit());
// Streaming: a tunnel program still running when the app ends is ended with it.
app.once('quit', () => endTunnelsForExit());
process.once('exit', () => endTunnelsForExit());

// A test run's own data folder (only in a test run).
const userDataForTest = testUserData(process.env);
if (userDataForTest) app.setPath('userData', userDataForTest);

// One copy only, decided before anything is read or created. A second copy exits at once and
// leaves the settings alone; the first one hears of it and shows its HUD, or, when the second was
// started with --quit (MiniDJ Setup and its uninstaller do that before they end anything), quits
// cleanly. A copy started with --quit while none runs ends at once and does nothing at all.
const quitAsked = asksToQuit(process.argv);
const gotLock = app.requestSingleInstanceLock({ quit: quitAsked });
if (!gotLock || quitAsked) app.exit(0);

let showHud = (): void => {};
/** A quit asked for by a second launch, kept until the app can run its shutdown steps. */
let quitAskedEarly = false;
let quitAsSecondLaunchAsks = (): void => { quitAskedEarly = true; };
app.on('second-instance', (_e, argv, _cwd, data) => {
  if (asksToQuit(argv, data)) quitAsSecondLaunchAsks();
  else showHud();
});

/**
 * Resolves once a test driver may watch the app start. With MINIDJ_TEST_HOLD=1 (test mode only) the
 * app creates nothing until Playwright, having attached, calls `__playwright_run()`. Every test launch
 * sets it, of the built app and of an installed one (see tests/support/launch.ts): given an
 * `executablePath`, Playwright does not put in its own start-up loader, which would hold the app the
 * same way. Otherwise at once. Defined as the app loads, so that it is there before Playwright calls it.
 */
const attached: Promise<void> = testMode && process.env.MINIDJ_TEST_HOLD === '1'
  ? new Promise((resolve) => { (globalThis as Record<string, unknown>).__playwright_run = () => resolve(); })
  : Promise.resolve();

function start(): void {
  // The log testers send: minidj.log in the app's data folder (%APPDATA%\MiniDJ on Windows). The main
  // process's warnings and errors go there (the engine's reach the console here too), with a line at
  // start and one for each take-hold and let-go of the cable. Written in the background, never in the
  // way of the audio or the keys; what is still waiting at the very end is written then.
  const log = new LogFile({ dir: app.getPath('userData') });
  captureConsole(log);
  process.once('exit', () => log.flushSync());
  log.write('info', `MiniDJ ${app.getVersion()} started on ${process.platform} ${release()} ${process.arch}, Electron ${process.versions.electron}${testMode ? ', in test mode' : ''}`);

  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  // Tests use Chromium's fake microphone, except with MINIDJ_REAL_DEVICES=1: the installed app on the
  // Windows build machine must record from the real cable.
  if (testMode && process.env.MINIDJ_REAL_DEVICES !== '1') {
    app.commandLine.appendSwitch('use-fake-device-for-media-stream');
    app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
    if (process.env.MINIDJ_FAKE_CAPTURE) {
      app.commandLine.appendSwitch('use-file-for-fake-audio-capture', process.env.MINIDJ_FAKE_CAPTURE);
    }
  }

  registerAppScheme();

  // Whether the app is ending, for every window that would otherwise turn a close into a hide.
  const quit = new QuitState();
  quit.watchApp(app);

  // No window of the app may leave its own page or open another window.
  app.on('web-contents-created', (_e, wc) => guardWebContents(wc));

  void app.whenReady().then(() => attached).then(async () => {
    const settings = new SettingsStore(app.getPath('userData'));
    let current = settings.load();
    // ---- The Corner HUD's settings, copied on the first run. ----
    // On the first run (no settings file of MiniDJ's own before it loaded) its keys and layout are
    // taken when its file is there, before anything is made from the settings, and saved at once, so
    // the next start is not a first run. What was copied is said once the HUD is there (below). A file
    // that cannot be read gives one log line and nothing else. In a test run the file is only the one
    // in MINIDJ_CORNER_HUD_DIR.
    const CORNER_HUD_COPIED = "Copied the Corner HUD's keys and layout";
    const CORNER_HUD_UNREADABLE = "The Corner HUD's settings could not be read; nothing was copied";
    const cornerFile = cornerHudFile(process.env, app.getPath('appData'));
    let cornerHudCopied: CornerHudImport | null = null;
    if (settings.firstRun && cornerFile !== null) {
      const raw = readCornerHud(cornerFile);
      if (raw === 'unreadable') log.write('info', CORNER_HUD_UNREADABLE);
      else if (raw !== 'missing') {
        cornerHudCopied = importCornerHud(raw, current);
        current = settings.put(cornerHudCopied.settings);
        log.write('info', CORNER_HUD_COPIED);
      }
    }
    const bus = new Bus(settings);
    // Whether Setup said MiniDJ may use the cable, read once: Setup closes MiniDJ before it changes its
    // answer. Without a yes nothing that concerns the cable runs, and the routing state says so throughout.
    const cableAllowed = mayUseCable({ env: process.env, packaged: app.isPackaged, resourcesPath: process.resourcesPath, exists: existsSync });
    if (!cableAllowed) bus.setRouting({ cable: 'unavailable', holding: false, apps: [], problem: 'not-set-up' });
    handleAppProtocol(join(import.meta.dirname, '../renderer'));
    // Only the engine page gets a permission: to record the music from the cable (audio only).
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
      callback(allowPermissionRequest(permission, { requestingUrl: details.requestingUrl || wc.getURL(), mediaTypes: 'mediaTypes' in details ? details.mediaTypes : [] }));
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission, _origin, details) => allowPermissionCheck(permission, { requestingUrl: details.requestingUrl ?? wc?.getURL(), mediaType: details.mediaType }));
    if (testMode) {
      (globalThis as Record<string, unknown>).BrowserWindow = BrowserWindow;
      (await import('./testBridge')).installTestBridge(bus, settings, app.getPath('userData'));
    }
    // The input that carries the music: from the settings, or in tests from MINIDJ_INPUT_MATCH (the fake
    // device, or the cable on the build machine); without a yes from Setup, never the cable by default.
    const inputMatch = () => engineInputMatch(testMode ? (process.env.MINIDJ_INPUT_MATCH ?? '') : current.musicInputMatch, cableAllowed);
    // Set once the app has begun to quit (see quitAfterSteps below).
    let quitting = false;
    // A helper that is not there now was never found; one that is there but cannot be started later is tried again.
    // A stand-in helper (MINIDJ_HELPER) is taken only in a test run.
    const helper = foundHelper(resolveHelper(helperLookupEnv(process.env), process.resourcesPath, app.getAppPath(), process.platform));
    // ---- Updates from GitHub Releases: only in a packaged MiniDJ on Windows, or in a test run that asks for them
    // (MINIDJ_UPDATE_URL, MINIDJ_FAKE_UPDATER). Nothing of the updater loads before the first check. Restart to
    // update quits as any quit does (quitAfterSteps, below): the music goes back to the speakers first. ----
    const kind = updaterKind({ packaged: app.isPackaged, platform: process.platform, env: process.env });
    const updates = new UpdateService({
      load: kind.kind === 'off' ? null : (warn) => loadUpdater(kind, app, warn),
      log: (line) => log.write('info', line),
      requestQuit: () => quitAfterSteps('restart'),
    });
    // When Windows ends the session (shutdown, restart, sign-out) no shutdown step runs, and the app is
    // ended soon after: a cable MiniDJ may use and that may be on is switched off, waiting at most
    // SESSION_END_LIMIT_MS for the helper; then a recording under way ends with everything recorded in its
    // header. The cable is switched off already at the shutdown request, while Windows still lets the
    // helper start, and once more at the end of the session (see SessionEndCable). Every window hears
    // each event; once per request, and once at the end, is enough.
    const sessionEndCable = new SessionEndCable();
    // Set once routing runs (only when MiniDJ may use the cable).
    let cableMayBeOn = (): boolean => false;
    // Set once the recorder is made (below).
    let endRecording = (): void => {};
    const cableOffForSessionEnd = (why: string): void => {
      if (!helper || !cableMayBeOn()) return;
      const r = switchCableOffNow(helper);
      log.write('info', `${why}: the cable was switched off (helper exit ${r.code ?? 'none'}, ${Math.round(r.ms)} ms)`);
    };
    app.on('browser-window-created', (_e, win) => {
      win.on('query-session-end', () => {
        if (!sessionEndCable.atRequest()) return;
        cableOffForSessionEnd('Windows asked to end the session');
        log.flushSync();
      });
      win.on('session-end', () => {
        if (!sessionEndCable.atEnd()) return;
        // Updates: the end of the session never installs one. This only turns installing at quit off, and may log
        // a line: written with the lines below.
        updates.beforeQuit('session-end');
        cableOffForSessionEnd('The session is ending');
        endRecording();
        log.flushSync();
      });
    });
    // ---- Recording, and the test seams for message boxes and for what MiniDJ opens. ----
    // The recorder is made before the engine keeper: each new engine window starts with the session it
    // goes on recording into. A recording that cannot start gives its reason (shown in the settings
    // window); one that fails part-way (a full disk, a folder gone) stops, keeps what was written, and
    // says so once in a message box. Neither touches the music: only the engine's copy of it stops.
    /**
     * A message box, over the HUD while it is there (the HUD is made below; nothing asks for a box
     * before). With MINIDJ_TEST_DIALOGS=record (test mode only) it is kept in `__minidj.messages`
     * instead, since the box at a first start comes before a test could replace the dialog. A box that
     * cannot be shown rejects; this never throws.
     */
    const showMessage = async (o: MessageBoxOptions): Promise<void> => {
      if (recordDialogs(process.env)) {
        (globalThis.__minidj!.messages ??= []).push(o);
        return;
      }
      await hud.showMessage(o);
    };
    /** Opens a web address in the browser; in test mode it is kept in `__minidj.opened` instead. */
    const openExternal = async (url: string): Promise<void> => {
      if (testMode) {
        (globalThis.__minidj!.opened ??= []).push(url);
        return;
      }
      await shell.openExternal(url);
    };
    /** Opens a folder in Explorer; in test mode it is kept in `__minidj.opened` instead. */
    const openFolder = async (dir: string): Promise<void> => {
      if (testMode) {
        (globalThis.__minidj!.opened ??= []).push(dir);
        return;
      }
      // Electron answers with what went wrong, or '' once the folder is open.
      if ((await shell.openPath(dir)) !== '') throw new Error('the folder could not be opened');
    };
    // Recordings go to Music\MiniDJ\Recordings (in test mode, under MINIDJ_MUSIC_DIR when set); the log
    // names a recording by its file name only, and a failure by its error code.
    const recordLog = (line: string) => log.write('info', line);
    const recorder = new Recorder({
      musicDir: testMusicDir(process.env) ?? musicFolder(),
      engine: (id) => bus.engineCommand({ cmd: 'record', id }),
      log: recordLog,
    });
    attachRecording(bus, recorder, { showMessage, openFolder, log: recordLog });
    endRecording = () => recorder.endNow();
    if (testMode) globalThis.__minidj!.recorder = recorder;
    // VB-CABLE's own address (About's link), on every platform: nothing a page sends chooses it.
    bus.on('command', (c: AppCommand) => {
      if (c.cmd === 'openVbCable') void openExternal('https://www.vb-cable.com').catch((e: unknown) => console.warn('Could not open the VB-CABLE address:', e));
    });
    // The engine window, made again after a growing wait whenever its page process dies or the
    // window is destroyed, other than while the app is ending. Its configuration is the one of the
    // moment. Routing takes the apps back by its own rules once audio flows again.
    let keptMusic: MusicSettings | null = null;
    // Streaming: a new engine window goes on streaming while Go Live is on (set below, once streaming is attached).
    let streamConfig = (): { kbps: StreamKbps } | null => null;
    const keeper = new EngineKeeper({
      make: () => keptEngineWindow({
        inputMatch: inputMatch(), feel: current.feel, music: keptMusic, tape: { loopEnd: current.loopEnd, holdLatch: current.holdLatch, lookAheadBars: current.lookAhead.bars }, steps: current.steps, output: current.outputDevice, record: recorder.session,
        testMode, stream: streamConfig(),
      }, (wc) => bus.attachEngine(wc)),
      quitting: () => quitting || quit.ending,
      setStopped: (stopped) => bus.setEngineStopped(stopped),
    });
    bus.on('engine', (s: EngineState | null) => {
      if (s?.music) keptMusic = musicSettingsOf(s.music);
      if (s?.audioFlowing) keeper.flowing();
    });
    keeper.start();
    attachLookAhead(bus, (line) => log.write('info', line));
    const link = new UiLink(bus);
    const hud = new HudWindow(bus, link, current, quit, updates);
    showHud = () => { if (!hud.visible) bus.command({ cmd: 'toggleHud' }); };
    createTray(bus, join(app.getAppPath(), 'resources/icon.png'), hud, updates);
    // Streaming: the Go Live panel, one window at a time, opened by "Go Live panel…" (and by Go Live).
    const livePanel = new LiveWindow(link, quit);
    bus.on('command', (c: AppCommand) => { if (c.cmd === 'showLivePanel') livePanel.show(); });
    // Streaming: Go Live, Stop and the links, the tunnel program, the stream server and the encoder in the engine.
    const streaming = attachStreaming({
      bus, settings, userData: app.getPath('userData'), appPath: app.getAppPath(), resourcesPath: process.resourcesPath,
      packaged: app.isPackaged, env: process.env, testMode, showPanel: () => livePanel.show(), log: (t) => log.write('info', t),
    });
    streamConfig = () => streaming.engineStream();
    // ---- The settings window, and the Corner HUD: its settings copied on request, and a warning while it runs. ----
    // What the first run copied from the Corner HUD (above) is said now that the HUD is there.
    if (cornerHudCopied) void showMessage(cornerHudMessage(cornerHudCopied)).catch((e: unknown) => console.warn('Could not say what was copied from the Corner HUD:', e));
    // "Copy from the Corner HUD…" in the settings window: the file is read again (without one nothing
    // happens), and what it gives goes in as one patch of the settings, as every change from the window does.
    bus.on('command', (c: AppCommand) => {
      if (c.cmd !== 'importCornerHud' || cornerFile === null) return;
      const raw = readCornerHud(cornerFile);
      if (raw === 'unreadable') log.write('info', CORNER_HUD_UNREADABLE);
      if (raw === 'missing' || raw === 'unreadable') return;
      const copied = importCornerHud(raw, bus.currentSettings);
      const { version: _version, ...patch } = copied.settings;
      bus.command({ cmd: 'patchSettings', patch });
      log.write('info', CORNER_HUD_COPIED);
      void showMessage(cornerHudMessage(copied)).catch((e: unknown) => console.warn('Could not say what was copied from the Corner HUD:', e));
    });
    // The Corner HUD running beside MiniDJ (the helper opens its mutex), looked for 5 s and 60 s after
    // start while there is a helper, and said once ever: `cornerHudWarned` is kept in the settings.
    watchForCornerHud({
      checksMs: cornerHudChecks(process.env),
      warned: () => current.cornerHudWarned,
      ask: helper ? () => askCornerHudRunning((args) => runJson(helper, args, HELPER_CALL_LIMIT_MS)) : null,
      onRunning: () => {
        log.write('info', 'The Corner HUD is running');
        void showMessage({ ...CORNER_HUD_RUNNING, buttons: [...CORNER_HUD_RUNNING.buttons] }).catch((e: unknown) => console.warn('Could not say that the Corner HUD is running:', e));
        bus.command({ cmd: 'patchSettings', patch: { cornerHudWarned: true } });
      },
    });
    // The settings window: one at a time, made by "Settings…" (the tray, the HUD's menu), brought to the
    // front when it is open, and destroyed when closed. Beside the settings it is told the devices, the
    // apps making sound (asked of the helper every 3 s while the window is open), the displays, and
    // whether the Corner HUD's file is there.
    const appsCtl: AudioCtl = helper ? new HelperAudioCtl(helper) : new NullAudioCtl();
    const settingsInfo = new SettingsInfoFeed({
      version: app.getVersion(),
      windows: onWindows,
      devices: () => bus.devices,
      listApps: () => listSoundApps(appsCtl),
      appsListable: () => appsCtl.available,
      displays: () => screen.getAllDisplays().map((d) => d.bounds),
      cornerHudFile: () => cornerFile !== null && existsSync(cornerFile),
    });
    bus.on('devices', () => settingsInfo.refresh());
    screen.on('display-added', () => settingsInfo.refresh());
    screen.on('display-removed', () => settingsInfo.refresh());
    screen.on('display-metrics-changed', () => settingsInfo.refresh());
    const settingsWindow = new SettingsWindow(bus, link, settingsInfo);
    bus.on('command', (c: AppCommand) => { if (c.cmd === 'showSettings') settingsWindow.show(); });
    // Keys: on Windows from the helper's keyboard hook, so the keypad works whatever program is in
    // front (MINIDJ_FORCE_HELPER_KEYS=1 asks for it on any platform, in tests); elsewhere from
    // MiniDJ's own windows. One source at a time: while the hook is used, the windows' keys are not
    // listened to. Without a helper the windows' keys are used as before, and where the hook was
    // asked for, the HUD says keys are unavailable.
    const wantHook = onWindows || (testMode && process.env.MINIDJ_FORCE_HELPER_KEYS === '1');
    const keySource = wantHook && helper ? new HelperKeySource(makeSpawner(helper)) : new FocusedKeySource(link.keyChannel);
    const keys = new KeyService(keySource, bus, settings, { hookMissing: wantHook && !helper });
    keys.start();
    // The chosen apps' sound goes through the cable into MiniDJ while MiniDJ can process it, when
    // MiniDJ may use the cable. Setup is the only thing that installs the cable.
    const testApps = testMode ? process.env.MINIDJ_ROUTED_APPS : undefined;
    const routedApps = () => (testApps !== undefined ? testApps.split(',').map((a) => a.trim()).filter((a) => a !== '') : current.routedApps);
    // Only while the input setting is the cable are apps sent into it: with another input chosen, Spotify plays
    // straight to the speakers (in a test run the engine hears MINIDJ_INPUT_MATCH, standing in for the cable).
    const routed = cableAllowed
      ? routeThroughCable(bus, helper, { routedApps, enabled: () => current.routingOn, cableInput: () => listensToCable(current.musicInputMatch), beatFile: join(app.getPath('userData'), 'guard.beat'), events: (text) => log.write('info', `Routing: ${text}`) })
      : null;
    if (routed) cableMayBeOn = routed.cableMayBeOn;
    bus.on('command', (c: AppCommand) => {
      // Running Setup again is how MiniDJ comes to a cable it may use. Said on every platform.
      if (c.cmd === 'cableSetupHelp') void hud.showMessage(CABLE_SETUP_HELP).catch((e: unknown) => console.warn('Could not say how to set up the cable:', e));
      if (!onWindows) return;
      const open = (page: string) => openExternal(page).catch((e: unknown) => console.warn(`Could not open ${page}:`, e));
      if (c.cmd === 'openVolumeMixer') void open('ms-settings:apps-volume');
      if (c.cmd === 'openMicPrivacy') void open('ms-settings:privacy-microphone');
    });

    // What happens before the app quits, however it was asked to. Later work adds its steps here
    // with one call each.
    const shutdown = new ShutdownSteps();
    // First, however the app was asked to quit: the keys stop (the hook's helper ends as its input
    // closes), and whatever a held key was turning is let go.
    shutdown.add('stop the keys', () => keys.stop());
    // Then a recording under way ends, its file closed whole (header and all).
    shutdown.add('stop the recording', () => recorder.stop());
    if (routed) shutdown.add('give the music back to the speakers', routed.giveBack);
    // Streaming: the tunnel and the stream's sockets end (Go Live itself went off as quitting began).
    shutdown.add('end the stream', () => streaming.endForQuit());
    // Last: what the steps above told the log is in the file before the app ends.
    shutdown.add('write the log', () => log.flush());
    let stepsDone = false;
    // A second launch's --quit that came while another quit's steps ran (Updates, below).
    let secondLaunchDuringSteps = false;
    // Set at the app's quit event, when electron-updater starts the Setup of an update that installs at an ordinary quit.
    let appQuitCame = false;
    app.once('quit', () => { appQuitCame = true; });
    // The kind of quit says what happens to a downloaded update (Updates): an ordinary quit installs it as MiniDJ
    // quits, a second launch's --quit never does, Restart to update starts its Setup. False while MiniDJ is
    // already quitting: a later ask starts no second quit (a --quit is still heard, below).
    const quitAfterSteps = (kind: 'ordinary' | 'second-launch' | 'restart' = 'ordinary'): boolean => {
      if (quitting) return false;
      quitting = true;
      // Streaming: the end into the playlist and off at once, before anything waits.
      streaming.quitBegins();
      // Updates: no check starts from now on, from the schedule or the menu.
      updates.quitBegins();
      void shutdown.run().finally(() => {
        stepsDone = true;
        // Updates: decided once the steps have given the music back (or their 3 s limit passed), before the app quits;
        // a --quit that came meanwhile decides it as a --quit. The decision is written to the log at once: an update's
        // Setup may start before the log's last flush, and the runner's tests read it.
        updates.beforeQuit(secondLaunchDuringSteps ? 'second-launch' : kind);
        log.flushSync();
        app.quit();
      });
      return true;
    };
    bus.on('command', (c: AppCommand) => { if (c.cmd === 'quit') quitAfterSteps(); });
    // A second launch with --quit (MiniDJ Setup or its uninstaller): the shutdown steps, as for any quit.
    quitAsSecondLaunchAsks = () => {
      log.write('info', 'A second launch asked MiniDJ to quit (--quit)');
      if (quitAfterSteps('second-launch')) return;
      // Another quit is under way. MiniDJ's own update starts its Setup only once that quit's steps are done (Restart
      // to update), or at the app's quit event (an ordinary quit), so a --quit before then is Setup run by hand or the
      // uninstaller: the update must not install at this quit either, or the two would race (R-u4). During the steps
      // it decides this quit's kind; after them it can still turn installing at quit off, until the quit event.
      if (!stepsDone) secondLaunchDuringSteps = true;
      else if (!appQuitCame) {
        updates.beforeQuit('second-launch');
        log.flushSync();
      }
    };
    if (quitAskedEarly) quitAsSecondLaunchAsks();
    // A quit from anywhere else (a signal, the last window, app.quit()) is held once for the steps.
    app.on('before-quit', (e) => {
      if (stepsDone) return;
      e.preventDefault();
      quitAfterSteps();
    });
    if (testMode) globalThis.__minidj!.hud = hud;
    if (testMode) globalThis.__minidj!.goLive = streaming.goLive;
    // ---- Updates: the update item's two commands (the tray and the HUD's menu), the test bridge's handle, and the
    // schedule (the first check a minute from now, then every six hours), started once everything above is set up. ----
    bus.on('command', (c: AppCommand) => {
      if (c.cmd === 'checkForUpdates') void updates.checkNow();
      if (c.cmd === 'restartToUpdate') updates.restartToUpdate();
    });
    if (testMode) globalThis.__minidj!.updates = updates;
    updates.start();
    // Start with Windows: Electron's login item agrees with the setting, in a packaged app on Windows
    // only (outside one nothing is written). Put right at each start, and whenever the setting changes.
    const loginItem = { packaged: app.isPackaged, platform: process.platform, exePath: process.execPath };
    syncLoginItem(app, current.startWithWindows, loginItem);
    bus.on('settings', (next: Settings) => {
      const prev = current;
      current = next;
      if (JSON.stringify(next.feel) !== JSON.stringify(prev.feel)) bus.engineCommand({ cmd: 'feel', feel: next.feel });
      // As at start: in a test run the engine goes on hearing MINIDJ_INPUT_MATCH (the stand-in for the cable).
      if (next.musicInputMatch !== prev.musicInputMatch) bus.engineCommand({ cmd: 'inputMatch', match: inputMatch() });
      // The tape's choices reach the engine at once (and each new engine starts with them, above).
      if (next.loopEnd !== prev.loopEnd || next.holdLatch !== prev.holdLatch || next.lookAhead.bars !== prev.lookAhead.bars) bus.engineCommand({ cmd: 'tape', loopEnd: next.loopEnd, holdLatch: next.holdLatch, lookAheadBars: next.lookAhead.bars });
      // The step sizes and the output device reach the engine at once (and each new engine starts with them, above).
      if (JSON.stringify(next.steps) !== JSON.stringify(prev.steps)) bus.engineCommand({ cmd: 'steps', steps: next.steps });
      if (next.outputDevice !== prev.outputDevice) bus.engineCommand({ cmd: 'output', label: next.outputDevice });
      if (next.startWithWindows !== prev.startWithWindows) syncLoginItem(app, next.startWithWindows, loginItem);
    });
  });
}

if (gotLock && !quitAsked) start();
