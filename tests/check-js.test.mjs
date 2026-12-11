// The syntax check itself: it must catch a broken inline <script> and say which block it is.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inlineScripts} from '../scripts/check-js.mjs';

const SCRIPT = fileURLToPath(new URL('../scripts/check-js.mjs', import.meta.url));
const run = (html) => {
  const dir = mkdtempSync(join(tmpdir(), 'check-js-test-'));
  try {
    const file = join(dir, 'index.html');
    writeFileSync(file, html);
    return spawnSync(process.execPath, [SCRIPT, file], {encoding: 'utf8'});
  } finally { rmSync(dir, {recursive: true, force: true}); }
};

const page = (second) => [
  '<!DOCTYPE html><html><head>',
  '<script src="https://cdn.example.test/lib.js"></script>',
  '<script>',
  'window.a = 1;',
  '</script>',
  '<script type="application/json">{"not": "javascript"</script>',
  '<script>',
  second,
  '</script>',
  '</head><body></body></html>'
].join('\n');

test('finds inline blocks, skips external ones, and knows each block\'s first line', () => {
  const blocks = inlineScripts(page('window.b = 2;'));
  assert.deepEqual(blocks.map((b) => [b.n, b.type, b.line]), [[1, '', 3], [2, 'application/json', 6], [3, '', 7]]);
});

test('a clean page passes', () => {
  const r = run(page('window.b = function () {\n  return 2;\n};'));
  assert.equal(r.status, 0, r.stderr);
});

test('a // dropped in the middle of a line (as on 07/12) fails and names the block', () => {
  const r = run(page('window.b = // function () {\n  return 2;\n};'));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /index\.html · block 3 \(lines 7–11\)/);
  assert.match(r.stderr, /index\.html:9/, 'node\'s line number is index.html\'s line');
  assert.match(r.stderr, /SyntaxError/);
});

test('the real index.html, entry.js and sw.js pass', () => {
  const r = spawnSync(process.execPath, [SCRIPT], {encoding: 'utf8'});
  assert.equal(r.status, 0, r.stderr);
});
