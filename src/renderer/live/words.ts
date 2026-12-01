// What the Go Live panel says, in plain words. Pure functions, shared by the page and the tests.
import { isLiveFault, uploadMbps, type LiveProblem, type LiveState } from '../../shared/stream';

/** Each problem, as the panel's status line says it. */
export const PROBLEM_WORDS: Record<LiveProblem, string> = {
  'tunnel-missing': 'The program that makes the link is missing. Reinstalling MiniDJ puts it back (some antivirus programs remove it).',
  'tunnel-blocked': 'Windows would not start the program that makes the link. An antivirus program may be blocking it.',
  'tunnel-failed': 'Cloudflare could not make a link. Check the internet connection, then try again.',
  'tunnel-timeout': 'Cloudflare did not answer within 30 seconds. Check the internet connection, then try again.',
  'tunnel-busy': 'Cloudflare is busy making links right now. Try again in a minute.',
  'stream-failed': 'MiniDJ could not start the stream. Try again, or restart MiniDJ.',
  // True both when the link's program has lost its connection (the same link comes back) and when it ended (a new
  // link is made, and link-changed then says so).
  'link-dropped': 'The link stopped working. Trying to get it back…',
  'link-changed': 'The link has changed. Send your friends the new one.',
  'no-sound': 'No sound is reaching the stream.',
  'no-network': 'No home network found for a Wi-Fi link.',
};

/** Said under the Wi-Fi switch while it is on: Windows Firewall asks once. */
export const FIREWALL_LINE = 'If Windows asks, allow private networks.';

/** The status line: its words and their tone (ivory while all is well, amber for warnings, red for faults). */
export function panelStatus(live: LiveState): { text: string; tone: 'ivory' | 'amber' | 'red' } {
  if (live.status === 'failed') return { text: live.problem ? PROBLEM_WORDS[live.problem] : 'Go Live did not work. Try again.', tone: 'red' };
  if (live.status === 'live' && live.problem) return { text: PROBLEM_WORDS[live.problem], tone: isLiveFault(live.problem) ? 'red' : 'amber' };
  if (live.status === 'starting') return { text: 'Making the link…', tone: 'ivory' };
  if (live.status === 'live') return { text: live.url ? 'Live. Send your friends the link.' : 'Live on this Wi-Fi. Send your friends the Wi-Fi link.', tone: 'ivory' };
  return { text: 'Press Go Live to make a link for your friends.', tone: 'ivory' };
}

/** "3 OF 25 LISTENING". */
export function countLine(listeners: number, cap: number): string {
  return `${listeners} OF ${cap} LISTENING`;
}

/** "A full room uses about 7.0 Mbit/s of upload." */
export function uploadLine(kbps: number, cap: number): string {
  return `A full room uses about ${uploadMbps(kbps, cap)} Mbit/s of upload.`;
}
