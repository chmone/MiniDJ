// The one menu item, the same in the tray and in the HUD's right-click menu, that follows the update
// state. No Electron import: the tray and the HUD turn it into their own items.
import type { UpdateState } from './updateService';

export type UpdateCommand = { cmd: 'checkForUpdates' } | { cmd: 'restartToUpdate' };
/** A greyed item (`enabled` false) has no command. */
export interface UpdateMenuItem { label: string; enabled: boolean; command: UpdateCommand | null }
/** What the tray and the HUD's menu need of the update service. */
export interface UpdateSource { readonly state: UpdateState; on(event: 'state', listener: (s: UpdateState) => void): unknown }
/** Ends the tray tooltip while an update is ready. */
export const UPDATE_READY_TIP = ' · update ready';

const CHECK: UpdateCommand = { cmd: 'checkForUpdates' };

/**
 * The item for the update state `s`, or null where updates are off. The service keeps the version to
 * at most 32 characters and the percentage whole; the percentage is left out until it is known.
 */
export function updateMenuItem(s: UpdateState): UpdateMenuItem | null {
  const version = s.version ?? '';
  switch (s.status) {
    case 'off': return null;
    case 'idle': return { label: 'Check for updates', enabled: true, command: CHECK };
    case 'checking': return { label: 'Checking for updates…', enabled: false, command: null };
    case 'current': return { label: 'No update available · check again', enabled: true, command: CHECK };
    case 'downloading': return { label: `Downloading update ${version}…${s.percent === null ? '' : ` ${s.percent}%`}`, enabled: false, command: null };
    case 'ready': return { label: `Restart to update to ${version}`, enabled: true, command: { cmd: 'restartToUpdate' } };
    case 'error': return { label: 'Update check failed · try again', enabled: true, command: CHECK };
  }
}

/** A copy of `items` with `item` just before the first item labelled 'Quit MiniDJ' (at the end if there is none), with `separator` before it unless the item before it already is one (`type === 'separator'`). */
export function insertBeforeQuit<T extends { label?: string; type?: string }>(items: readonly T[], item: T, separator: T): T[] {
  const out = [...items];
  const quit = out.findIndex((i) => i.label === 'Quit MiniDJ');
  const at = quit < 0 ? out.length : quit;
  out.splice(at, 0, ...(out[at - 1]?.type === 'separator' ? [item] : [separator, item]));
  return out;
}
