// Streaming: the Go Live group the tray and the HUD's menu share. No Electron import.
import type { LiveState } from '../../shared/stream';
import type { AppCommand } from '../bus';

/**
 * Go Live; Stop the stream while starting or live; after a failure, Try again and Stop the stream (which clears
 * the failure); then Copy the link while there is one, and the panel.
 */
export function liveMenuItems(live: LiveState | undefined): { label: string; command: AppCommand }[] {
  const status = live?.status ?? 'off';
  const stop = { label: 'Stop the stream', command: { cmd: 'stopLive' } } as const;
  const items: { label: string; command: AppCommand }[] =
    status === 'starting' || status === 'live' ? [stop]
      : status === 'failed' ? [{ label: 'Try again', command: { cmd: 'goLive' } }, stop]
        : [{ label: 'Go Live', command: { cmd: 'goLive' } }];
  if (live?.url || live?.lanUrl) items.push({ label: 'Copy the link', command: { cmd: 'copyLiveLink' } });
  items.push({ label: 'Go Live panel…', command: { cmd: 'showLivePanel' } });
  return items;
}
