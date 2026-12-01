// Streaming: the Go Live group the tray and the HUD's menu share. No Electron import.
import type { LiveState } from '../../shared/stream';
import type { AppCommand } from '../bus';

/** Go Live (or Stop the stream while starting or live), Copy the link while there is one, and the panel. */
export function liveMenuItems(live: LiveState | undefined): { label: string; command: AppCommand }[] {
  const on = live?.status === 'starting' || live?.status === 'live';
  const items: { label: string; command: AppCommand }[] = [on ? { label: 'Stop the stream', command: { cmd: 'stopLive' } } : { label: 'Go Live', command: { cmd: 'goLive' } }];
  if (live?.url || live?.lanUrl) items.push({ label: 'Copy the link', command: { cmd: 'copyLiveLink' } });
  items.push({ label: 'Go Live panel…', command: { cmd: 'showLivePanel' } });
  return items;
}
