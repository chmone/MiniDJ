import { EventEmitter } from 'node:events';
import { isDeepStrictEqual } from 'node:util';
import { initialRouting, type EngineState, type InputStatus, type RoutingProblem, type RoutingState } from '../shared/state';
import type { AudioCtl, CableStatus, SessionInfo } from './helper/audioCtl';

export type { RoutingProblem, RoutingState } from '../shared/state';

/** How often, while holding, the default devices are checked and the routed apps' sessions are listed. */
export const ROUTE_POLL_MS = 2000;
/** The engine not flowing for this long lets go of the cable. */
export const RELEASE_AFTER_MS = 3000;
/**
 * The input not heard for this long while holding (missing, or still starting: an app whose route
 * Windows remembers is on the cable as soon as it is on, heard or not) lets go of the cable.
 */
export const INPUT_MISSING_AFTER_MS = 5000;
/** After letting go for the engine, it flowing again for this long takes hold again. */
export const RETAKE_AFTER_MS = 1000;
/** After letting go for any other reason, or failing to take hold, how long until the next try. */
export const RETRY_INPUT_MS = 30000;
/** After a wake, a refused take-hold is tried again every WAKE_RETRY_MS for this long. */
export const WAKE_WINDOW_MS = 30000;
export const WAKE_RETRY_MS = 2000;
/** Asleep, an engine that has passed audio this long since the sleep notice counts as a wake. */
export const AWAKE_BY_FLOW_MS = 30000;
/**
 * Asleep, the AWAKE_BY_FLOW_MS count runs only on engine reports that keep coming: a gap of more than
 * this between two starts it again, and the last must be no older than this. The clock may count on
 * through a real sleep, so a report sent just before it must not stand for the whole sleep.
 */
export const REPORT_GAP_MS = 2000;
/** A routed app still elsewhere this long after it was first routed is reported. */
export const NOT_FOLLOWING_AFTER_MS = 6000;

/** Whether Windows lets desktop programs use the microphone (which recording from the cable needs). */
export type MicAccess = 'granted' | 'denied' | 'unknown';

export interface RoutingOptions {
  routedApps: () => string[];
  enabled: () => boolean;
  /**
   * Whether the engine listens to the cable (true when not given). While it listens to another input nothing is
   * sent into the cable: a hold is let go (routes cleared, then the cable off) and none is taken, so Spotify plays
   * straight to the speakers. Back on the cable, the cable is taken again once the engine flows.
   */
  cableInput?: () => boolean;
  /** Whether a guard is watching, ready to switch the cable off if MiniDJ goes. Without one the cable is not held. */
  guarded?: () => boolean;
  /** Milliseconds on a clock that cannot jump; `performance.now()` unless a test gives its own. */
  now?: () => number;
  micAccess?: () => MicAccess;
  log?: (message: string) => void;
  /**
   * Told what routing does, in a line for the log: each take-hold and let-go with its reason, a
   * take-hold refused (once while the reason stays the same), and a default moved back from the cable.
   */
  events?: (text: string) => void;
}

/**
 * Why the cable is not held: the engine stopped (retake when it flows again), routing is off, the
 * engine listens to another input than the cable, no guard is watching (retake once one is), MiniDJ
 * is ending, Windows is going to sleep or asleep (nothing is taken until it wakes), or wait for the
 * next try.
 */
type Released = 'engine' | 'disabled' | 'input' | 'unguarded' | 'stopped' | 'asleep' | 'retry';

/** At most this many distinct messages are remembered as already logged. */
const MAX_LOGGED = 50;

/**
 * Sends the chosen apps' sound through the virtual cable into MiniDJ while MiniDJ can process it,
 * and gives it back to the speakers whenever it cannot. Holding means: the cable is on, and the
 * chosen apps are routed to it once MiniDJ hears the cable. The engine plays on the default playback
 * device, which must never be the cable (MiniDJ would play into it): Windows makes a cable it
 * remembers as the default the default again when it is switched on, and may make it the default
 * when another device goes away. So the defaults are put right once the cable is on, before anything
 * is routed, and again every ROUTE_POLL_MS while holding. It lets go (clears the routes, then
 * switches the cable off) when the engine stops flowing, Windows stops letting MiniDJ record (the
 * microphone is blocked), the input goes missing, no playback device but the cable is left, routing
 * is switched off, the engine listens to another input than the cable (`cableInput`), no guard is
 * watching, the cable is found switched off by someone else (see
 * `recheckCable()`), Windows goes to sleep (`suspend()`, until the wake: `resume()`, or AWAKE_BY_FLOW_MS
 * of flowing engine reports that kept coming while asleep), or `stop()` is called. All decisions happen
 * in `tick()`; `onEngine()` only records.
 * Neither throws: helper failures are logged once per distinct message. A helper call that fails
 * while the cable may be on leaves the manager switching it off on every tick until that succeeds.
 * Emits 'state' with each new RoutingState.
 */
export class RoutingManager extends EventEmitter {
  private readonly now: () => number;
  private readonly guarded: () => boolean;
  private readonly cableInput: () => boolean;
  private readonly micAccess: () => MicAccess;
  private readonly log: (message: string) => void;

  private current: RoutingState = initialRouting();
  private holding = false;
  private released: Released = 'retry';
  private retryAt = Infinity;
  /** After letting go of a cable found switched off by someone else, or after a wake (RETAKE_AFTER_MS), no retake before this. */
  private retakeNotBefore = -Infinity;
  /** Asked to look at the cable again: while holding, find out whether it is still on. */
  private recheck = false;
  /** The cable may be on although it is not held: switch it off on the next tick. */
  private needOff = false;
  /**
   * From `suspend()` until a take-hold succeeds after the wake, or WAKE_WINDOW_MS have passed since
   * it (or routing goes off, there is no guard or helper, or `stop()`): published as `waking`.
   */
  private waking = false;
  /** When the last wake happened (`resume()` or an engine that ran on); null before any. */
  private wokeAt: number | null = null;
  private cable: 'on' | 'off' | 'absent' = 'off';
  private renderId: string | null = null;
  private problem: RoutingProblem = null;
  private apps: string[] = [];

  private flowing = false;
  /** The engine stopped answering (its state was forced stale) or is gone: let go without waiting. */
  private engineLost = false;
  private flowSince: number;
  /** When the engine's last live report came, and since when its live reports have come with no gap over REPORT_GAP_MS. */
  private lastReportAt = -Infinity;
  private reportsSince = -Infinity;
  private input: InputStatus = 'starting';
  /** Whether the engine hears the input (`ok` or `silent`), and since when that has been so. */
  private heard = false;
  private heardSince: number;
  private holdSince = 0;
  private lastPoll = -Infinity;
  /** When the default devices were last checked while holding. */
  private lastDefaults = -Infinity;
  /** Routed apps' processes not yet on the cable, with when they were first routed. */
  private readonly routedAt = new Map<number, number>();
  /** The apps (file names in lower case) chosen while MiniDJ held the cable, and so sent into it. */
  private readonly sentThrough = new Set<string>();
  /** Processes of apps not chosen whose route MiniDJ cleared while holding: each is cleared once. */
  private readonly sentBack = new Set<number>();
  private lastSessions: SessionInfo[] = [];

  private busy: Promise<void> | null = null;
  private prepared = false;
  private started = false;
  private stopped = false;
  private readonly logged = new Set<string>();
  /** The last line told to `events`, so that a refusal is not told again while it stays the same. */
  private lastEvent = '';

  constructor(private readonly ctl: AudioCtl, private readonly o: RoutingOptions) {
    super();
    // A clock that cannot jump: the system time moves when it is set, which would hold or cut short
    // every wait here (the let-go, the retake, the thirty-second retry).
    this.now = o.now ?? (() => performance.now());
    this.guarded = o.guarded ?? (() => true);
    this.cableInput = o.cableInput ?? (() => true);
    this.micAccess = o.micAccess ?? (() => 'granted');
    this.log = o.log ?? ((m) => console.warn(m));
    this.flowSince = this.now();
    this.heardSince = this.now();
  }

  get state(): RoutingState {
    return structuredClone(this.current);
  }

  /**
   * Whether the cable may be on at this moment: known to be on, or to be switched off (which covers a
   * cable being switched on now, before `state` says so). For the end of the Windows session.
   */
  get cableMayBeOn(): boolean {
    return this.cable === 'on' || this.needOff;
  }

  /**
   * For the app's launch, before audio flows and whether or not `start()` ever comes: finds out
   * whether the cable is on and, as it is not held, switches it off. Until `start()`, ticks do
   * nothing but retry a switch-off that failed. A missing helper is not named before `start()`.
   */
  async prepare(): Promise<void> {
    if (this.started || this.stopped) return;
    this.prepared = true;
    await this.exclusive(async () => {
      if (!this.started) await this.offIfOn();
    });
  }

  /**
   * Takes hold of the cable now (unless it is held already, routing is off, the engine listens to
   * another input, MiniDJ is ending, or Windows is asleep: then it is only marked started, and the
   * wake takes hold).
   */
  async start(): Promise<void> {
    if (this.stopped) return;
    this.started = true;
    await this.exclusive(async () => {
      if (this.holding || this.released === 'asleep') return;
      if (!this.o.enabled() || !this.cableInput()) {
        this.released = this.o.enabled() ? 'input' : 'disabled';
        this.waking = false;
        await this.offIfOn();
        return;
      }
      if (!this.guarded()) {
        this.released = 'unguarded';
        this.problem = 'no-guard';
        this.waking = false;
        await this.offIfOn();
        return;
      }
      await this.takeHold('MiniDJ started');
    });
  }

  /**
   * Windows is going to sleep: lets go (routes cleared, then the cable off), or switches off a cable
   * that is or may be on, and takes nothing until the wake: `resume()`, or AWAKE_BY_FLOW_MS of flowing
   * engine reports that kept coming. Ticks meanwhile try again a switch-off that failed and check for
   * that flow, and name no problem. Asleep already, or without a helper, it does nothing.
   */
  async suspend(): Promise<void> {
    if (this.stopped) return;
    await this.exclusive(async () => {
      if (this.released === 'asleep' || this.noHelper()) return;
      if (this.holding) await this.letGo('asleep', 'Windows is going to sleep');
      else if (this.needOff || this.cable === 'on') await this.switchOff();
      this.released = 'asleep';
      this.problem = null;
      this.waking = true;
      // Flow from before the sleep does not count: measure from the first report after the notice.
      this.flowing = false;
      this.flowSince = this.now();
    });
  }

  /**
   * Windows has woken up: after a `suspend()`, the cable is taken again RETAKE_AFTER_MS from now at the
   * earliest, once the engine has passed audio for as long (as after letting go for the engine).
   * Without a sleep before it, it does nothing.
   */
  async resume(): Promise<void> {
    if (this.stopped) return;
    await this.exclusive(async () => {
      if (this.released !== 'asleep') return;
      this.wake();
    });
  }

  /**
   * The wake, by `resume()` or by AWAKE_BY_FLOW_MS of flowing engine reports that kept coming while
   * asleep: the flow count starts again at the engine's next report, the cable is taken again once the
   * engine has passed audio for RETAKE_AFTER_MS (and RETAKE_AFTER_MS from now at the earliest), and for
   * WAKE_WINDOW_MS a refused take-hold is tried again every WAKE_RETRY_MS.
   */
  private wake(): void {
    const now = this.now();
    this.released = 'engine';
    this.retakeNotBefore = now + RETAKE_AFTER_MS;
    this.wokeAt = now;
    this.flowing = false;
    this.flowSince = now;
  }

  /**
   * Asks the manager to look at the cable again (the guard may have switched it off): if it is no
   * longer on while held, the next tick lets go properly and takes hold again RETAKE_AFTER_MS later.
   */
  recheckCable(): void {
    if (this.holding) this.recheck = true;
  }

  /**
   * Records the engine's latest state; call it with every one (null when the engine is gone), with
   * `stale` true when the state is one forced because the engine stopped answering. A stale or null
   * state lets go on the next tick; a live engine that reports no flow gets RELEASE_AFTER_MS.
   */
  onEngine(s: EngineState | null, stale = false): void {
    const now = this.now();
    this.engineLost = s === null || stale;
    if (s !== null && !stale) {
      if (now - this.lastReportAt > REPORT_GAP_MS) this.reportsSince = now;
      this.lastReportAt = now;
    }
    const flowing = !!s && s.audioFlowing === true;
    if (flowing !== this.flowing) {
      this.flowing = flowing;
      this.flowSince = now;
    }
    this.input = s?.input?.status ?? 'starting';
    const heard = this.input === 'ok' || this.input === 'silent';
    if (heard !== this.heard) {
      this.heard = heard;
      this.heardSince = now;
    }
  }

  /** One decision step. A tick that comes while the previous one's helper calls still run is skipped. */
  tick(): Promise<void> {
    if (this.busy || this.stopped) return Promise.resolve();
    if (!this.started) {
      if (!this.prepared || !this.needOff) return Promise.resolve();
      return this.exclusive(async () => {
        if (!this.started && this.needOff) await this.switchOff();
      });
    }
    return this.exclusive(() => this.step());
  }

  /**
   * Lets go for good: clears the running routed apps' routes and switches the cable off. With a
   * helper that cannot be started, the cable stays as it may be (see `state`).
   */
  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    await this.exclusive(async () => {
      this.waking = false;
      if (this.noHelper()) return;
      if (this.holding) await this.letGo('stopped', 'MiniDJ is quitting');
      else if (this.needOff || this.cable === 'on') await this.switchOff();
      this.released = 'stopped';
    });
  }

  /** Runs `fn` once no other step runs, catching what it throws, and publishes the state after. */
  private async exclusive(fn: () => Promise<void>): Promise<void> {
    while (this.busy) await this.busy;
    const run = (async () => {
      try {
        await fn();
      } catch (e) {
        this.report(e);
      }
      this.publish();
    })();
    this.busy = run;
    try {
      await run;
    } finally {
      if (this.busy === run) this.busy = null;
    }
  }

  private async step(): Promise<void> {
    const now = this.now();
    // A helper that cannot be started is no missing one: everything goes on, every call fails (at
    // once until it is time to try the helper again), and what may be on is still taken as on.
    if (this.noHelper()) return this.unavailable();
    // Asleep: nothing is taken before the wake, and no problem is named.
    if (this.released === 'asleep') {
      if (this.needOff) await this.switchOff();
      // Only reports that kept coming count (see REPORT_GAP_MS).
      if (this.flowing && now - this.lastReportAt <= REPORT_GAP_MS && now - Math.max(this.flowSince, this.reportsSince) >= AWAKE_BY_FLOW_MS) {
        this.event(`Windows said it was going to sleep, but the engine has passed audio for ${AWAKE_BY_FLOW_MS / 1000} s since: taken as awake`, true);
        this.wake();
      }
      return;
    }
    if (this.waking && this.wokeAt !== null && now - this.wokeAt >= WAKE_WINDOW_MS) this.waking = false;
    if (!this.o.enabled()) {
      if (this.holding) await this.letGo('disabled', 'routing was switched off');
      else if (this.needOff) await this.switchOff();
      this.released = 'disabled';
      this.problem = null;
      this.waking = false;
      return;
    }
    // Another input than the cable: nothing is sent into a cable that MiniDJ does not listen to.
    if (!this.cableInput()) {
      if (this.holding) await this.letGo('input', 'MiniDJ listens to another input than the cable');
      else if (this.needOff) await this.switchOff();
      this.released = 'input';
      this.problem = null;
      this.waking = false;
      return;
    }
    // No guard, no hold: if MiniDJ died now, nothing would give the music back to the speakers.
    if (!this.guarded()) {
      if (this.holding) await this.letGo('unguarded', 'no guard is watching');
      else if (this.needOff) await this.switchOff();
      this.released = 'unguarded';
      this.problem = 'no-guard';
      this.waking = false;
      return;
    }
    if (this.problem === 'no-guard') this.problem = null;
    if (this.holding) {
      if (this.engineLost) return this.letGo('engine', 'the engine is gone or stopped answering');
      if (!this.flowing && now - this.flowSince >= RELEASE_AFTER_MS) return this.letGo('engine', `the engine has passed no audio for ${RELEASE_AFTER_MS / 1000} s`);
      // Windows may go on delivering silence once it stops letting MiniDJ record, and silence alone
      // is a paused app: only asking tells. Taking hold again then waits for the answer to change.
      if (this.micAccess() === 'denied') {
        await this.letGo('retry', 'Windows no longer lets MiniDJ record (microphone access)');
        this.problem = 'mic-blocked';
        return;
      }
      if (this.recheck) {
        this.noteCable(await this.ctl.cableStatus());
        this.recheck = false;
        if (this.cable !== 'on') {
          await this.letGo('engine', 'the cable was found switched off');
          this.retakeNotBefore = now + RETAKE_AFTER_MS;
          return;
        }
      }
      // Missing and starting count alike: either way nothing is heard. Silence is heard (a paused app).
      if (!this.heard && now - Math.max(this.heardSince, this.holdSince) >= INPUT_MISSING_AFTER_MS) {
        return this.letGo('retry', `nothing heard from the cable for ${INPUT_MISSING_AFTER_MS / 1000} s (input ${this.input})`);
      }
      if (now - this.lastDefaults >= ROUTE_POLL_MS) {
        this.lastDefaults = now;
        if (!(await this.defaultsWhileHolding())) return;
      }
      // Music is moved only onto a cable that MiniDJ can hear.
      if (this.heard && now - this.lastPoll >= ROUTE_POLL_MS) await this.poll(now);
      return;
    }
    if (this.needOff) {
      await this.switchOff();
      if (this.needOff) return;
    }
    // Every take-hold here waits for the engine to flow. A blocked microphone is asked again on every
    // tick. After a wake, `retakeNotBefore` holds the take-hold back for RETAKE_AFTER_MS (see `resume()`).
    const due = this.flowing && (
      this.released === 'disabled'
      || this.released === 'input'
      || this.released === 'unguarded'
      || (this.released === 'engine' && now - this.flowSince >= RETAKE_AFTER_MS && now >= this.retakeNotBefore)
      || (this.released === 'retry' && now >= this.retryAt)
      || (this.released === 'retry' && this.problem === 'mic-blocked' && this.micAccess() !== 'denied'));
    if (!due) return;
    const why = this.released === 'disabled' ? 'routing was switched on'
      : this.released === 'input' ? 'MiniDJ listens to the cable again'
      : this.released === 'unguarded' ? 'a guard is watching again'
      : this.released === 'engine' ? (this.waking ? 'Windows has woken up' : 'the engine passes audio again')
      : this.problem === 'mic-blocked' ? 'the microphone may be used again'
      : this.waking ? 'Windows has woken up'
      : 'trying again';
    await this.takeHold(why);
  }

  /**
   * Switches the cable on (when the microphone, the cable and the speakers allow it) and holds it.
   * `why` is told with the take-hold; a take-hold refused is told with its own reason. A take-hold
   * that works ends `waking`; a refusal within WAKE_WINDOW_MS of a wake is tried again after WAKE_RETRY_MS.
   */
  private async takeHold(why: string): Promise<void> {
    if (this.noHelper()) {
      this.waking = false;
      return this.unavailable();
    }
    const now = this.now();
    this.released = 'retry';
    this.retryAt = now + (this.wokeAt !== null && now - this.wokeAt < WAKE_WINDOW_MS ? WAKE_RETRY_MS : RETRY_INPUT_MS);
    const refused = (problem: RoutingProblem, reason: string) => {
      this.problem = problem;
      this.event(`did not take hold of the cable: ${reason}`, false);
    };
    if (this.micAccess() === 'denied') {
      refused('mic-blocked', 'the microphone is blocked');
      await this.offIfOn();
      return;
    }
    try {
      const status = this.noteCable(await this.ctl.cableStatus());
      if (!status.present) {
        refused('no-cable', 'there is no cable');
        return;
      }
      // A cable left on (by an earlier run, say) is switched off if it is not taken now.
      if (this.cable === 'on') this.needOff = true;
      // With no other playback device, the cable would be the default as soon as it is on.
      const before = await this.ctl.avoidCableDefaults();
      if (before.fallback === null) {
        refused('no-speakers', 'there is no playback device but the cable');
        return;
      }
      this.movedBack(before.changed, ' while it was left switched on');
      await this.clearRemembered();
      this.needOff = true;
      const on = this.noteCable(await this.ctl.cableOn());
      if (!on.present) {
        // `cable on` switched on every side there was before it found one missing: one may still be
        // on. `needOff` stays, and the next `off` (harmless if the cable is really gone) clears it.
        refused('no-cable', 'there is no cable');
        return;
      }
      // Switched on, the cable is the default again if Windows remembers it as one: the defaults are
      // put right before anything is routed. If the other device went meanwhile, it goes off again.
      const after = await this.ctl.avoidCableDefaults();
      if (after.fallback === null) {
        refused('no-speakers', 'there is no playback device but the cable');
        await this.switchOff();
        return;
      }
      this.movedBack(after.changed, ' as it was switched on');
      await this.ctl.cableVolumeFull();
    } catch (e) {
      // Whatever failed, the cable may be on: the next tick switches it off.
      this.needOff = true;
      this.cable = 'on';
      if (this.noHelper()) return this.unavailable();
      this.problem = null;
      this.event('did not take hold of the cable: a helper call failed', false);
      throw e;
    }
    this.event(`took hold of the cable: ${why}`);
    this.waking = false;
    this.holding = true;
    this.released = 'retry';
    this.retryAt = Infinity;
    this.holdSince = now;
    this.lastPoll = -Infinity;
    this.lastDefaults = now;
    this.routedAt.clear();
    this.sentThrough.clear();
    this.sentBack.clear();
    this.problem = null;
  }

  /**
   * While holding: moves a default that has become the cable back to another device. Resolves false
   * once it has let go because there is no other playback device (the cable would stay the default).
   * A check that fails is reported, and holding goes on: the next poll checks again.
   */
  private async defaultsWhileHolding(): Promise<boolean> {
    let defaults: { changed: string[]; fallback: string | null };
    try {
      defaults = await this.ctl.avoidCableDefaults();
    } catch (e) {
      this.report(e);
      return true;
    }
    if (defaults.fallback === null) {
      await this.letGo('retry', 'there is no playback device but the cable');
      this.problem = 'no-speakers';
      return false;
    }
    this.movedBack(defaults.changed);
    return true;
  }

  /** Tells the defaults moved back from the cable, if any; `when` says when, if it was while taking hold. */
  private movedBack(changed: string[], when = ''): void {
    if (changed.length > 0) this.event(`the cable had become a default device (${changed.join(', ')})${when}; it was moved back`);
  }

  /** Clears the routes of the running routed apps (best effort), then switches the cable off. `reason` is told. */
  private async letGo(why: Released, reason: string): Promise<void> {
    this.event(`let go of the cable: ${reason}`);
    this.holding = false;
    this.recheck = false;
    this.released = why;
    this.retryAt = this.now() + RETRY_INPUT_MS;
    this.problem = null;
    this.apps = [];
    this.routedAt.clear();
    this.needOff = true;
    let sessions = this.lastSessions;
    try {
      sessions = await this.ctl.sessions();
    } catch (e) {
      this.report(e);
    }
    // Also an app chosen earlier in this hold and no longer chosen, and any app playing into the cable.
    const gone = (s: SessionInfo) => this.isRouted(s) || this.sentThrough.has(s.exe.toLowerCase()) || this.onCable(s);
    this.sentThrough.clear();
    this.sentBack.clear();
    for (const pid of new Set(sessions.filter(gone).map((s) => s.pid))) {
      try {
        await this.ctl.routeClear(pid);
      } catch (e) {
        this.report(e);
      }
    }
    await this.switchOff();
  }

  /**
   * Windows remembers an app's output route across a crash, so switching the cable on would move a
   * routed app onto it before MiniDJ listens. The routed apps' routes are cleared first. Best effort.
   */
  private async clearRemembered(): Promise<void> {
    let sessions: SessionInfo[];
    try {
      sessions = await this.ctl.sessions();
    } catch (e) {
      this.report(e);
      return;
    }
    this.lastSessions = sessions;
    const routed = sessions.filter((s) => this.isRouted(s));
    const cleared = new Set<number>();
    const exes: string[] = [];
    for (const s of routed) {
      if (cleared.has(s.pid)) continue;
      cleared.add(s.pid);
      try {
        await this.ctl.routeClear(s.pid);
      } catch (e) {
        this.report(e);
        continue;
      }
      if (!exes.includes(s.exe)) exes.push(s.exe);
    }
    if (exes.length > 0) {
      // Told on every take-hold, but it must not stand in for the last refusal, which is told once.
      const last = this.lastEvent;
      this.event(`cleared the routes Windows remembers for ${exes.join(', ')} before switching the cable on`);
      this.lastEvent = last;
    }
  }

  /** Finds out whether the cable is on, and if it is (or that cannot be told), switches it off. */
  private async offIfOn(): Promise<void> {
    if (this.noHelper()) return this.lost();
    try {
      this.noteCable(await this.ctl.cableStatus());
    } catch (e) {
      // Not knowing is treated as on: the next tick tries to switch it off.
      this.needOff = true;
      this.cable = 'on';
      if (this.noHelper()) return this.lost();
      this.report(e);
      return;
    }
    if (this.cable === 'on') await this.switchOff();
  }

  /** Tries once to switch the cable off; until it succeeds (or the cable is gone) it stays to do. */
  private async switchOff(): Promise<void> {
    this.needOff = true;
    try {
      this.noteCable(await this.ctl.cableOff());
      this.needOff = false;
    } catch (e) {
      this.cable = 'on';
      if (this.noHelper()) return this.lost();
      this.report(e);
    }
  }

  /**
   * Lists the sessions and routes each chosen app that is not on the cable yet. A process is on the
   * cable when every one of its active sessions is; Windows keeps listing a process's old inactive
   * session on the cable after its sound has moved away, so inactive sessions do not count. A process
   * with no active session (a paused app) is on the cable when any of its sessions is.
   */
  private async poll(now: number): Promise<void> {
    this.lastPoll = now;
    const sessions = await this.ctl.sessions();
    this.lastSessions = sessions;
    const wanted = sessions.filter((s) => this.isRouted(s));
    const onCableSession = (s: SessionInfo): boolean => this.onCable(s);
    for (const s of wanted) {
      this.sentThrough.add(s.exe.toLowerCase());
      this.sentBack.delete(s.pid);
    }
    const elsewhere = new Set<number>();
    for (const pid of new Set(wanted.map((s) => s.pid))) {
      const own = wanted.filter((s) => s.pid === pid);
      const active = own.filter((s) => s.active);
      const onCable = active.length > 0 ? active.every(onCableSession) : own.some(onCableSession);
      if (!onCable) elsewhere.add(pid);
    }
    for (const pid of [...this.routedAt.keys()]) if (!elsewhere.has(pid)) this.routedAt.delete(pid);
    for (const pid of elsewhere) {
      if (!this.routedAt.has(pid)) this.routedAt.set(pid, now);
      try {
        await this.ctl.routeSet(pid);
      } catch (e) {
        this.report(e);
      }
    }
    // An app no longer chosen goes back to its own device: one sent into the cable earlier in this hold, or
    // any app found playing into it (a route Windows remembered from before it was unticked).
    await this.sendBack(sessions.filter((s) => !this.isRouted(s) && !this.sentBack.has(s.pid)
      && (this.sentThrough.has(s.exe.toLowerCase()) || this.onCable(s))));
    this.apps = [...new Set(wanted.map((s) => s.exe))];
    const stuck = [...this.routedAt.values()].some((t) => now - t >= NOT_FOLLOWING_AFTER_MS);
    this.problem = stuck ? 'not-following' : null;
  }

  /** Clears the routes of these sessions' processes, so that each plays on its own device again. Best effort. */
  private async sendBack(sessions: SessionInfo[]): Promise<void> {
    const exes: string[] = [];
    for (const pid of new Set(sessions.map((s) => s.pid))) {
      try {
        await this.ctl.routeClear(pid);
      } catch (e) {
        this.report(e);
        continue;
      }
      this.sentBack.add(pid);
      const exe = sessions.find((s) => s.pid === pid)!.exe;
      if (!exes.includes(exe)) exes.push(exe);
    }
    if (exes.length > 0) {
      // Like the remembered routes' line, it must not stand in for the last refusal, which is told once.
      const last = this.lastEvent;
      this.event(`sent ${exes.join(', ')} back to its own output: not among the apps sent through MiniDJ`);
      this.lastEvent = last;
    }
  }

  private onCable(s: SessionInfo): boolean {
    return this.renderId !== null && s.deviceId === this.renderId;
  }

  private isRouted(s: SessionInfo): boolean {
    const exe = s.exe.toLowerCase();
    return this.o.routedApps().some((a) => a.toLowerCase() === exe);
  }

  private noteCable(s: CableStatus): CableStatus {
    this.cable = !s.present ? 'absent' : s.renderState === 'active' || s.captureState === 'active' ? 'on' : 'off';
    if (s.renderId !== null || !s.present) this.renderId = s.renderId;
    return s;
  }

  /** Whether there is no helper at all (not one that could not be started, which is tried again). */
  private noHelper(): boolean {
    return !this.ctl.available && this.ctl.blocked !== true;
  }

  /** There is no helper: nothing can be switched. It is named a problem only once started. */
  private lost(): void {
    if (this.started) return this.unavailable();
    this.needOff = false;
  }

  private unavailable(): void {
    this.holding = false;
    this.needOff = false;
    this.apps = [];
    this.problem = 'helper-missing';
  }

  /**
   * The state as published. `cable` is what it is known or taken to be: a cable that was on, or may
   * have been, when the helper could no longer be started stays 'on' (the guard's beat and the quit
   * go by that); 'unavailable' only when there is no helper at all. A helper that cannot be started
   * is named before any other problem: nothing can be put right without it. `waking` is there only
   * while it is true.
   */
  private publish(): void {
    const next: RoutingState = {
      cable: this.noHelper() ? 'unavailable' : this.cable,
      holding: this.holding,
      apps: this.holding ? [...this.apps] : [],
      problem: this.ctl.blocked === true ? 'helper-blocked' : this.problem,
    };
    if (this.waking) next.waking = true;
    if (isDeepStrictEqual(next, this.current)) return;
    this.current = next;
    this.emit('state', this.state);
  }

  private report(e: unknown): void {
    if (!this.ctl.available) return;
    const message = `Routing: ${e instanceof Error ? e.message : String(e)}`;
    if (this.logged.has(message)) return;
    if (this.logged.size >= MAX_LOGGED) this.logged.clear();
    this.logged.add(message);
    this.log(message);
  }

  /** Tells `events` what routing did; with `again` false, not when it is the same as the last thing told. */
  private event(text: string, again = true): void {
    if (!again && text === this.lastEvent) return;
    this.lastEvent = text;
    try {
      this.o.events?.(text);
    } catch {
      // Telling must never stop routing.
    }
  }
}

/**
 * The quit's step that gives the music back: lets go of the cable (routes cleared, cable off), then
 * tells the guard to stand down, but only once the cable is known to be off or absent. A cable that
 * is, or may be, still on (the helper could not be run) is left to the guard, which switches it off
 * once MiniDJ has gone. Resolves with whether the guard was told to stand down.
 */
export async function giveBackForQuit(routing: { stop(): Promise<void>; readonly state: RoutingState }, guard: { stop(): void } | null): Promise<boolean> {
  await routing.stop();
  if (!guard || routing.state.cable === 'on') return false;
  guard.stop();
  return true;
}

/** What the routing manager needs of the bus: the engine's states, and somewhere to put its own. */
export interface RoutingBus {
  on(event: 'engine', listener: (s: EngineState | null, stale: boolean) => void): unknown;
  setRouting(r: RoutingState): void;
}

/**
 * Connects the manager to the app: its state goes to the bus, every engine state (with whether it
 * is a stale one) comes to it, it is prepared at once (so a cable left on is switched off from
 * launch) and started on the engine's first flowing state, not before `startAfter` has settled
 * (the guard's launch: a guard watches before the cable can go on). Resolves once preparing is done.
 */
export function attachRouting(routing: RoutingManager, bus: RoutingBus, o: { startAfter?: Promise<unknown> } = {}): Promise<void> {
  routing.on('state', (r: RoutingState) => bus.setRouting(r));
  let started = false;
  let ready = o.startAfter === undefined;
  let flowing = false;
  const maybeStart = () => {
    if (started || !ready || !flowing) return;
    started = true;
    void routing.start();
  };
  const settle = () => { ready = true; maybeStart(); };
  o.startAfter?.then(settle, settle);
  bus.on('engine', (s, stale) => {
    routing.onEngine(s, stale);
    flowing = !!s?.audioFlowing;
    maybeStart();
  });
  return routing.prepare();
}
