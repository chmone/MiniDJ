#!/usr/bin/env node
// Puts the unmodified VB-CABLE package (a VB-Audio product, www.vb-cable.com) in vendor/vbcable/, then the
// single files listed under "files" (cloudflared and its licence) in vendor/.
//
//   node scripts/fetch-vendor.mjs [--allow-unpinned]
//
// Tries the URLs in vendor/vendor.lock.json in order. A download is accepted only when its SHA-256 is
// the one recorded for that URL under "sha256", or, with --allow-unpinned, when no hash is recorded
// for it. A recorded hash that does not match is always refused, as is a download that is not a zip
// file; the next URL is then tried. A package that is accepted but cannot be unpacked ends the script
// with exit 1 (no further URL is tried). On success it prints {"name":"vbcable","url":"…","sha256":"…"}.
// Then each entry of "files" is fetched with scripts/pinned-file.mjs: accepted only when its SHA-256 is
// exactly the pinned one (--allow-unpinned never applies to them: no first-use trust), and printed the same
// way. Any refusal exits 1; otherwise it exits 0.
// Node built-ins only. Nothing fetched is ever committed: vendor/vbcable/ and vendor/bin/ are git-ignored.

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchPinned } from './pinned-file.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const lockPath = join(root, 'vendor', 'vendor.lock.json');
const outDir = join(root, 'vendor', 'vbcable');
const expected = 'VBCABLE_Setup_x64.exe';
const DOWNLOAD_TIMEOUT_MS = 120_000;
const UNPACK_TIMEOUT_MS = 120_000;

function fail(message) {
  console.error(`fetch-vendor: ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const allowUnpinned = args.includes('--allow-unpinned');
const unknown = args.filter((a) => a !== '--allow-unpinned');
if (unknown.length > 0) fail(`unexpected argument ${unknown[0]}`);

let lock;
try {
  lock = JSON.parse(readFileSync(lockPath, 'utf8'));
} catch (e) {
  fail(`cannot read ${lockPath}: ${e.message}`);
}
const entry = lock?.vbcable;
if (!entry || !Array.isArray(entry.urls) || entry.urls.length === 0) fail(`${lockPath}: vbcable.urls is missing`);
const pinned = entry.sha256 ?? {};
const files = lock?.files ?? [];
if (!Array.isArray(files)) fail(`${lockPath}: files is not a list`);

/** The single files (cloudflared and its licence), each refused unless its SHA-256 is the pinned one. */
async function fetchFiles() {
  for (const file of files) {
    try {
      const r = await fetchPinned(file, join(root, 'vendor'));
      console.log(JSON.stringify({ name: r.name, url: r.url, sha256: r.sha256 }));
    } catch (e) {
      fail(e.message);
    }
  }
}

/** Runs a program: `ok` only when it ran and exited 0; `note` describes what went wrong or what it printed. */
function tryRun(file, argv, env = process.env) {
  const r = spawnSync(file, argv, { encoding: 'utf8', timeout: UNPACK_TIMEOUT_MS, env });
  const output = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  if (r.error) return { ok: false, note: `${file}: ${r.error.message}` };
  if (r.status !== 0) return { ok: false, note: `${file} exited ${r.status}${output ? `: ${output}` : ''}` };
  return { ok: true, note: output ? `${file} printed: ${output}` : null };
}

/**
 * Unpacks `zip` into `dir` with a tool the platform has. An attempt has failed when its tool did not
 * exit 0 (even if it left files behind) or when it left `dir` empty; the next tool is then tried.
 */
function unpack(zip, dir) {
  const attempts = [];
  if (process.platform === 'win32') {
    const system32 = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
    // Windows' own tar (bsdtar) reads zip files; Git's GNU tar, which may come first on PATH, does not.
    attempts.push([join(system32, 'tar.exe'), ['-xf', zip, '-C', dir], process.env]);
    // Windows PowerShell started from PowerShell 7 inherits its module path and then fails to load
    // Expand-Archive, so it gets a clean one.
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (key.toLowerCase() === 'psmodulepath') delete env[key];
    const quote = (p) => `'${p.replace(/'/g, "''")}'`;
    attempts.push([
      join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; Expand-Archive -LiteralPath ${quote(zip)} -DestinationPath ${quote(dir)} -Force`],
      env,
    ]);
  } else {
    attempts.push(['unzip', ['-q', '-o', zip, '-d', dir], process.env]);
  }
  const errors = [];
  for (const [file, argv, env] of attempts) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const { ok, note } = tryRun(file, argv, env);
    if (ok && readdirSync(dir).length > 0) return;
    errors.push(ok ? `${file} exited 0 but unpacked nothing${note ? ` (${note})` : ''}` : note);
  }
  throw new Error(`could not unpack: ${errors.join('; ')}`);
}

const refusals = [];
for (const url of entry.urls) {
  let body;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS), redirect: 'follow' });
    if (!res.ok) {
      refusals.push(`${url}: HTTP ${res.status}`);
      continue;
    }
    body = Buffer.from(await res.arrayBuffer());
  } catch (e) {
    refusals.push(`${url}: ${e.cause?.message ?? e.message}`);
    continue;
  }
  const sha256 = createHash('sha256').update(body).digest('hex');
  if (body.length < 4 || body.readUInt32LE(0) !== 0x04034b50) {
    refusals.push(`${url}: not a zip file (${body.length} bytes, starting ${JSON.stringify(body.subarray(0, 64).toString('latin1'))})`);
    continue;
  }
  const recorded = pinned[url];
  if (recorded !== undefined && recorded.toLowerCase() !== sha256) {
    refusals.push(`${url}: SHA-256 ${sha256} does not match the recorded ${recorded}`);
    continue;
  }
  if (recorded === undefined && !allowUnpinned) {
    refusals.push(`${url}: SHA-256 ${sha256} is not recorded in vendor/vendor.lock.json (pass --allow-unpinned to accept it)`);
    continue;
  }
  const work = mkdtempSync(join(tmpdir(), 'minidj-vendor-'));
  try {
    const zip = join(work, 'vbcable.zip');
    writeFileSync(zip, body);
    unpack(zip, outDir);
  } catch (e) {
    fail(`${url}: ${e.message}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  if (!existsSync(join(outDir, expected))) {
    fail(`${url}: the package has no ${expected} at its top level (found: ${readdirSync(outDir).join(', ')})`);
  }
  console.log(JSON.stringify({ name: 'vbcable', url, sha256 }));
  await fetchFiles();
  process.exit(0);
}
fail(`no usable download:\n  ${refusals.join('\n  ')}`);
