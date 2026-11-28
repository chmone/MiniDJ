// What a second launch of MiniDJ asks of the copy that is running. No Electron import.

/**
 * The argument with which a second launch asks a running MiniDJ to quit cleanly, running its shutdown
 * steps (routes cleared, the cable off, the guard told to stand down). MiniDJ Setup and its
 * uninstaller launch `MiniDJ.exe --quit` before they end anything (see installer/minidj.nsh).
 */
export const QUIT_ARG = '--quit';

/** Whether a launch asks MiniDJ to quit: by its arguments, or by the data it sent the running copy. */
export function asksToQuit(argv: readonly string[], data?: unknown): boolean {
  const sent = typeof data === 'object' && data !== null && (data as { quit?: unknown }).quit === true;
  return sent || argv.includes(QUIT_ARG);
}
