// The repository itself: secrets stay out, and the app loads no code from other sites.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// --no-index: judge the rules alone, even for files git already tracks. Exit code 0 = ignored, 1 = not ignored.
const ignored = (path) => {
  const r = spawnSync('git', ['check-ignore', '--no-index', '-q', path], {cwd: ROOT});
  assert.ok(r.status === 0 || r.status === 1, `git check-ignore failed for ${path}: ${r.stderr}`);
  return r.status === 0;
};

for (const path of ['CLAUDE.local.md', 'credentials.json', '.env', '.env.local', '.impeccable/config.json',
  'key.json', 'miproyecto-123abc456def.json', 'analytics/miproyecto-123abc456def.json', 'key.pem', 'key.p12',
  '.claude/settings.local.json']) {
  test(`git ignores ${path}`, () => assert.equal(ignored(path), true));
}

for (const path of ['package.json', 'package-lock.json', 'manifest.webmanifest', 'CLAUDE.md']) {
  test(`git does not ignore ${path}`, () => assert.equal(ignored(path), false));
}

test('index.html loads no script from another site', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const srcs = [...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']?([^"'\s>]+)/gi)].map((m) => m[1]);
  assert.ok(srcs.includes('vendor/d3-7.9.0.min.js'), 'd3 comes from the repo');
  assert.deepEqual(srcs.filter((s) => /^(https?:)?\/\//i.test(s)), []);
});

test('vendor/d3-7.9.0.min.js is byte for byte the published d3 7.9.0', () => {
  const sha512 = createHash('sha512').update(readFileSync(new URL('../vendor/d3-7.9.0.min.js', import.meta.url))).digest('base64');
  assert.equal(sha512, 'vc58qvvBdrDR4etbxMdlTt4GBQk1qjvyORR2nrsPsFPyrs+/u5c3+1Ct6upOgdZoIl7eq6k3a1UPDSNAQi/32A==');
});
