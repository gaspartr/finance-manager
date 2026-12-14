// scripts/check-published.mjs against a local server that imitates GitHub Pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {join, dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {appFiles, checkPublished} from '../scripts/check-published.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Serves the repo; `spoil(path, gzip, n)` can return a replacement body for the n-th request. */
async function pages(t, spoil = () => undefined) {
  let n = 0;
  const server = createServer((req, res) => {
    const path = req.url.replace('/app/', '') || 'index.html';
    const gzip = req.headers['accept-encoding'] === 'gzip';
    const bad = spoil(path, gzip, ++n);
    if (bad === 404) { res.writeHead(404); return res.end('not found'); }
    if (bad !== undefined) { res.writeHead(200, {'content-length': bad.length}); return res.end(bad); }
    const body = readFileSync(join(ROOT, path));
    if (gzip) { res.writeHead(200, {'content-encoding': 'gzip'}); return res.end(gzipSync(body)); }
    res.writeHead(200); res.end(body);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}/app/`;
}
const FAST = {tries: 2, waitMs: 1, log: () => {}};

test('the list includes the page, the form and the service worker', () => {
  const files = appFiles(readFileSync(join(ROOT, 'sw.js'), 'utf8'));
  for (const f of ['./', './index.html', './entry.js', './sw.js', './vendor/d3-7.9.0.min.js']) assert.ok(files.includes(f), f);
  assert.throws(() => appFiles('nothing here'));
});

test('a good publication passes', async (t) => {
  assert.deepEqual(await checkPublished(await pages(t), FAST), []);
});

test('empty gzip copies with a 200 are caught (what happened on 13/12/2026)', async (t) => {
  const base = await pages(t, (path, gzip) => (gzip && path === 'entry.js' ? '' : undefined));
  assert.deepEqual(await checkPublished(base, FAST), [{file: './entry.js', encoding: 'gzip', why: 'empty'}]);
});

test('an old version and a 404 are caught', async (t) => {
  const base = await pages(t, (path) => ({'sw.js': 'old', 'manifest.webmanifest': 404})[path]);
  const bad = await checkPublished(base, FAST);
  assert.equal(bad.length, 4);
  assert.ok(bad.some((p) => p.file === './sw.js' && p.why.startsWith('different')));
  assert.ok(bad.some((p) => p.why === 'HTTP 404'));
});

test('it waits for the CDN: wrong on the first try, right on the second', async (t) => {
  const first = new Set();
  const base = await pages(t, (path, gzip) => {
    const k = path + gzip;
    if (path !== 'entry.js' || first.has(k)) return undefined;
    first.add(k); return 'old';
  });
  assert.deepEqual(await checkPublished(base, FAST), []);
});
