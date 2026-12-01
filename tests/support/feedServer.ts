import { createReadStream, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

/** One request the feed received; `path` has no query string and is percent-decoded once, header names are lower case. */
export interface FeedRequest { method: string; path: string; headers: Record<string, string> }
export interface Feed { url: string; requests: FeedRequest[]; close(): Promise<void> }

/**
 * Serves the files directly in `dir` (their names are read once, at start) from 127.0.0.1 at a free port, as a
 * generic update feed: `latest.yml` and the installer beside it. A path is served only when it is `/` followed by
 * exactly one of those names; any other path is 404, any other method than GET and HEAD is 405. Every request is
 * recorded before it is answered.
 */
export async function serveFolder(dir: string): Promise<Feed> {
  const names = new Set(readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name));
  const requests: FeedRequest[] = [];
  const server = createServer((req, res) => {
    const method = req.method ?? 'GET';
    const raw = (req.url ?? '/').split('?')[0]!;
    let path: string;
    try { path = decodeURIComponent(raw); } catch { path = raw; }
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : v;
    requests.push({ method, path, headers });
    if (method !== 'GET' && method !== 'HEAD') { res.writeHead(405, { 'Content-Length': 0 }); res.end(); return; }
    const name = path.startsWith('/') ? path.slice(1) : null;
    if (name === null || !names.has(name)) { res.writeHead(404, { 'Content-Length': 0 }); res.end(); return; }
    const file = join(dir, name);
    res.writeHead(200, { 'Content-Length': statSync(file).size, 'Content-Type': 'application/octet-stream' });
    if (method === 'HEAD') { res.end(); return; }
    const stream = createReadStream(file);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    requests,
    close: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
  };
}

/** The value of the first `version:` line of a latest.yml, quotes and spaces removed; null without one. */
export function latestVersion(yml: string): string | null {
  const m = /^version:(.*)$/m.exec(yml);
  if (!m) return null;
  const v = m[1]!.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  return v === '' ? null : v;
}
