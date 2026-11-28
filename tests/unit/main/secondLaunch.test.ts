import { expect, test } from 'vitest';
import { asksToQuit, QUIT_ARG } from '../../../src/main/secondLaunch';

// The final review, I3: MiniDJ Setup and its uninstaller ask a running MiniDJ to quit with a second
// launch, `MiniDJ.exe --quit`. The running copy hears of it with the second launch's arguments, and
// with the data the second launch sent it.

test('a launch asks MiniDJ to quit with --quit, in its arguments or in the data it sends', () => {
  expect(QUIT_ARG).toBe('--quit');
  expect(asksToQuit(['C:\\MiniDJ\\MiniDJ.exe', '--quit'])).toBe(true);
  expect(asksToQuit(['C:\\MiniDJ\\MiniDJ.exe', '--allow-file-access', '--quit', '--original-process-start-time=1'])).toBe(true);
  expect(asksToQuit(['C:\\MiniDJ\\MiniDJ.exe'], { quit: true })).toBe(true);
  expect(asksToQuit(['C:\\MiniDJ\\MiniDJ.exe'])).toBe(false);
  expect(asksToQuit(['C:\\MiniDJ\\MiniDJ.exe'], { quit: false })).toBe(false);
  expect(asksToQuit(['C:\\MiniDJ\\MiniDJ.exe', '--quiet', 'quit'], null)).toBe(false);
  expect(asksToQuit([], 'quit')).toBe(false);
});
