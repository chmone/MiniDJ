import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { latestVersion, serveFolder } from '../../support/feedServer';

/** The status of a request whose path is sent exactly as given (fetch would normalise it). */
const rawStatus = (url: string, path: string, method = 'GET') => new Promise<number>((resolve, reject) => {
  const u = new URL(url);
  const req = request({ host: u.hostname, port: Number(u.port), path, method }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
  req.on('error', reject); req.end();
});

test('the feed serves the files directly in its folder, by name, whatever the query string, and nothing else', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-feed-'));
  const yml = 'version: 0.1.1-e2e\npath: MiniDJ-Setup-0.1.1-e2e.exe\n';
  writeFileSync(join(dir, 'latest.yml'), yml); writeFileSync(join(dir, 'MiniDJ-Setup-0.1.1-e2e.exe'), Buffer.alloc(70000, 7));
  mkdirSync(join(dir, 'sub')); writeFileSync(join(dir, 'sub', 'x.txt'), 'no');
  const feed = await serveFolder(dir);
  try {
    expect(feed.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    const a = await fetch(`${feed.url}latest.yml?noCache=1jq5k2`); expect(a.status).toBe(200); expect(await a.text()).toBe(yml);
    const b = await fetch(`${feed.url}MiniDJ-Setup-0.1.1-e2e.exe`, { headers: { 'X-User-Staging-Id': '00000000-0000-0000-0000-000000000000' } });
    expect(b.status).toBe(200); expect(b.headers.get('content-length')).toBe('70000');
    expect(Buffer.from(await b.arrayBuffer()).equals(Buffer.alloc(70000, 7))).toBe(true);
    expect(await rawStatus(feed.url, '/latest.yml', 'HEAD')).toBe(200);
    for (const path of ['/', '/sub', '/sub/x.txt', '/../latest.yml', '/%2e%2e/latest.yml', '/missing.yml', '/LATEST.YML', '/latest.yml/']) expect(await rawStatus(feed.url, path), path).toBe(404);
    expect(await rawStatus(feed.url, '/latest.yml', 'POST')).toBe(405);
    expect(feed.requests.slice(0, 2).map((r) => [r.method, r.path])).toEqual([['GET', '/latest.yml'], ['GET', '/MiniDJ-Setup-0.1.1-e2e.exe']]);
    expect(feed.requests[1]!.headers['x-user-staging-id']).toBe('00000000-0000-0000-0000-000000000000');
  } finally {
    await feed.close();
  }
});

test('the version is read from the first version line of a latest.yml', () => {
  expect(latestVersion('version: 0.1.1-e2e\nfiles:\n  - url: MiniDJ-Setup-0.1.1-e2e.exe\n')).toBe('0.1.1-e2e');
  expect(latestVersion("files: []\nversion: '0.2.1-e2e'\nversion: 9.9.9\n")).toBe('0.2.1-e2e');
  expect(latestVersion('no version here')).toBeNull();
});
