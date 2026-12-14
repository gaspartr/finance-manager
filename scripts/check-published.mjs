// Checks that GitHub Pages really serves what was just published.
// On 13/12/2026 Pages answered "200" with 0 bytes to every browser: only its compressed (gzip)
// copies were empty, so the deploy looked fine and the app was a blank page.
// Asks for each of the app's files the way a browser does (gzip) and also uncompressed, and compares
// every answer with the file in the repo. Retries for a while, because the CDN can keep the previous
// version for up to 10 minutes. Exits with 1 and names the files that are still wrong.
// Usage: node scripts/check-published.mjs https://user.github.io/app/   (no dependencies)
import {readFileSync} from 'node:fs';
import {join, dirname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENCODINGS = ['gzip', 'identity'];
const REQUEST_TIMEOUT_MS = 20_000;

/** The app's own files: the list sw.js keeps for offline use, plus sw.js itself. */
export function appFiles(swText) {
  const list = (swText.match(/const ARCHIVOS = \[([^\]]*)\]/) || [])[1] || '';
  const files = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  if (!files.length) throw new Error('ARCHIVOS not found in sw.js');
  return [...files, './sw.js'];
}

/** On Windows, Git checks text files out with CRLF; the published copy has LF. latin1 keeps every byte as is. */
const withLf = (buf) => Buffer.from(buf.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');

/** null if the published file matches the local one, or a text saying what is wrong. */
async function problem(base, file, encoding, root) {
  const local = readFileSync(join(root, file === './' ? 'index.html' : file));
  try {
    const r = await fetch(new URL(file, base), {
      headers: {'accept-encoding': encoding},
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const body = Buffer.from(await r.arrayBuffer());   // fetch already decompresses it
    if (!r.ok) return `HTTP ${r.status}`;
    if (!body.length) return 'empty';
    return body.equals(local) || body.equals(withLf(local)) ? null : `different from the repo (${body.length} bytes, expected ${local.length})`;
  } catch (e) {
    return `request failed (${e.name})`;
  }
}

/** Retries only what is still wrong. Returns the problems left: [] when everything is fine. */
export async function checkPublished(base, {root = ROOT, tries = 24, waitMs = 30_000, log = console.log} = {}) {
  const files = appFiles(readFileSync(join(root, 'sw.js'), 'utf8'));
  let pending = files.flatMap((file) => ENCODINGS.map((encoding) => ({file, encoding})));
  for (let i = 1; i <= tries; i++) {
    const results = await Promise.all(pending.map(async (p) => ({...p, why: await problem(base, p.file, p.encoding, root)})));
    pending = results.filter((p) => p.why);
    if (!pending.length) return [];
    log(`Try ${i}/${tries}: ${pending.length} answers still wrong`);
    if (i < tries) await new Promise((ok) => setTimeout(ok, waitMs));
  }
  return pending;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = process.argv[2];
  if (!base) { console.error('Usage: node scripts/check-published.mjs <url>'); process.exit(1); }
  const bad = await checkPublished(base.endsWith('/') ? base : base + '/');
  for (const p of bad) console.error(`✗ ${p.file} [${p.encoding}]: ${p.why}`);
  if (bad.length) { console.error('The published app is broken. Publish again: Actions > Publish > Run workflow.'); process.exit(1); }
  console.log('✓ The published app matches the repo, compressed and uncompressed.');
}
