// Makes a cloudflared line fit for MiniDJ's log: nothing in it may say where anyone is. Only error lines are
// ever written to the log, and only through this. No Electron import.

const URL_ANY = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi;
const LOCATION = /\blocation=[^\s"',]+/gi;
const IPV6_BRACKETED = /\[[0-9a-f:.]*:[0-9a-f:.]*\](?::\d{1,5})?/gi;
const IPV4 = /(?<![\w.])(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}(?::\d{1,5})?(?![\w.])/g;
const IPV6_BARE = /(?<![\w:.])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?![\w:.])/gi;
const HOST = /(?<![\w.-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,24})(?![\w-])/gi;
/** Last labels that are file extensions in cloudflared's lines, not top-level domains. */
const NOT_DOMAINS = new Set(['yml', 'yaml', 'json', 'exe', 'log', 'txt', 'pem', 'md', 'go']);

/**
 * `line` with every URL as <link>, every location= value as <place>, and every IP address (with its port, if
 * any) and host name as <address>, in that order. A bare IPv6 address counts when it holds '::' or eight groups,
 * so times such as 10:00:01 stay as they are.
 */
export function scrubTunnelLine(line: string): string {
  return line
    .replace(URL_ANY, '<link>')
    .replace(LOCATION, 'location=<place>')
    .replace(IPV6_BRACKETED, '<address>')
    .replace(IPV4, '<address>')
    .replace(IPV6_BARE, (m) => (m.includes('::') || m.split(':').length === 8 ? '<address>' : m))
    .replace(HOST, (m, last: string) => (NOT_DOMAINS.has(last.toLowerCase()) ? m : '<address>'));
}
