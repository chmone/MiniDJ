// One file of vendor/vendor.lock.json's `files`, fetched only if its SHA-256 is exactly the pinned one.
// There is no first-use trust: an entry without a pin is refused. Node built-ins only.
import { createHash } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const DOWNLOAD_TIMEOUT_MS = 120_000;

/**
 * Downloads entry.url into <vendorDir>/<entry.to> only if its SHA-256 is exactly entry.sha256 (64 lowercase hex
 * digits). No pin, a wrong pin, an HTTP error, or a `to` outside vendorDir: throws an Error saying which, and
 * writes nothing. The file is written beside its place and renamed into it. Resolves with { name, url, sha256, path }.
 */
export async function fetchPinned(entry, vendorDir, fetchFn = fetch) {
  const { name, url, sha256, to } = entry ?? {};
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw new Error(`${name}: not pinned (a SHA-256 of 64 lowercase hex digits is required)`);
  if (typeof url !== 'string' || typeof to !== 'string') throw new Error(`${name}: the entry needs a url and a place (to)`);
  const root = resolve(vendorDir);
  const path = resolve(root, to);
  const rel = relative(root, path);
  if (rel === '' || rel.startsWith('..') || rel.split(sep).includes('..')) throw new Error(`${name}: ${to} is outside the vendor folder`);
  let res;
  try {
    res = await fetchFn(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS), redirect: 'follow' });
  } catch (e) {
    throw new Error(`${name}: ${url}: ${e.cause?.message ?? e.message}`);
  }
  if (!res.ok) throw new Error(`${name}: ${url}: HTTP ${res.status}`);
  const body = Buffer.from(await res.arrayBuffer());
  const got = createHash('sha256').update(body).digest('hex');
  if (got !== sha256) throw new Error(`${name}: ${url}: SHA-256 ${got} does not match the pinned ${sha256}`);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${Date.now()}-${process.pid}.part`);
  try {
    writeFileSync(tmp, body);
    renameSync(tmp, path);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw new Error(`${name}: could not write ${path}: ${e.message}`);
  }
  return { name, url, sha256, path };
}
