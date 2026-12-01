/** Start with Windows: Electron's login item, named MiniDJ, written only in a packaged app on Windows. */
export const LOGIN_ITEM_NAME = 'MiniDJ';

/** Electron's `app` satisfies this. */
export interface LoginItems {
  getLoginItemSettings(o: { path: string }): { launchItems?: { name: string }[] };
  setLoginItemSettings(s: { openAtLogin: boolean; path: string; name: string }): void;
}

/**
 * Makes the login item agree with `on`. Whether an entry named MiniDJ exists is what counts, whatever Task
 * Manager says of it. Returns true when it wrote; false when nothing differed, outside a packaged app on
 * Windows, or when a call failed (logged, never thrown).
 */
export function syncLoginItem(items: LoginItems, on: boolean, o: { packaged: boolean; platform: NodeJS.Platform; exePath: string }): boolean {
  if (!o.packaged || o.platform !== 'win32') return false;
  try {
    const present = (items.getLoginItemSettings({ path: o.exePath }).launchItems ?? []).some((i) => i.name === LOGIN_ITEM_NAME);
    if (present === on) return false;
    items.setLoginItemSettings({ openAtLogin: on, path: o.exePath, name: LOGIN_ITEM_NAME });
    return true;
  } catch (e) {
    console.warn(`Start with Windows: ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
}
