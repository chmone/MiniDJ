// What the music is doing, in words: shared by the HUD and the tray tooltip.
import type { AppState } from './state';

export type StatusText = 'PLAYING' | 'CLUTCH' | 'MUTED' | 'NO SOUND' | 'NO INPUT' | 'STARTING' | 'CHECK OUTPUT' | 'NO CABLE' | 'NO SPEAKERS' | 'MIC BLOCKED' | 'NO GUARD' | 'NOT SET UP' | 'HELPER LOST'
  | typeof ENGINE_STOPPED_TEXT;

/** What the HUD says when the audio engine has stopped and could not be started again (it is still tried). */
export const ENGINE_STOPPED_TEXT = 'AUDIO STOPPED · RESTART MINIDJ';

/**
 * The routing problems the HUD names. A missing helper is not one: machines without it simply do not
 * route. A helper that is there but could not be started is (`HELPER LOST`).
 */
const ROUTING_TEXT: Partial<Record<NonNullable<AppState['routing']['problem']>, StatusText>> = {
  'not-following': 'CHECK OUTPUT', 'no-cable': 'NO CABLE', 'no-speakers': 'NO SPEAKERS', 'mic-blocked': 'MIC BLOCKED', 'no-guard': 'NO GUARD', 'not-set-up': 'NOT SET UP', 'helper-blocked': 'HELPER LOST',
};

/**
 * What the music is doing, most important first: an engine that stopped for good comes before all
 * else, then STARTING (also from Windows going to sleep until MiniDJ has taken hold again after the
 * wake, or 30 s have passed since it; a blocked helper is named even then), and a routing problem,
 * which explains a missing input, comes right after STARTING.
 */
export function statusText(s: AppState): StatusText {
  if (s.engineStopped) return ENGINE_STOPPED_TEXT;
  if (s.routing?.waking && s.routing.problem !== 'helper-blocked') return 'STARTING';
  const e = s.engine;
  if (!e || !e.audioFlowing || e.input.status === 'starting') return 'STARTING';
  const routing = s.routing?.problem ? ROUTING_TEXT[s.routing.problem] : undefined;
  if (routing) return routing;
  if (e.input.status === 'missing') return 'NO INPUT';
  if (e.music.muted) return 'MUTED';
  if (e.music.clutched) return 'CLUTCH';
  if (e.input.status === 'silent') return 'NO SOUND';
  return 'PLAYING';
}

/** A recording's time: m:ss under an hour, h:mm:ss from an hour. */
export function recordTime(seconds: number): string {
  const t = Math.max(0, Math.floor(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
