// Syntax check for every piece of the app's JavaScript.
// Pulls each inline <script> block out of index.html and runs it through `node --check`,
// then does the same for entry.js and sw.js. Exits with 1 and names the block if any fails.
// Usage: node scripts/check-js.mjs [path/to/index.html]   (no dependencies)
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join, dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = process.argv[2] ? resolve(process.argv[2]) : join(ROOT, 'index.html');
const FILES = ['entry.js', 'sw.js'].map((f) => join(ROOT, f));

// Only classic scripts are JavaScript; a type like application/json or text/template is skipped.
const JS_TYPES = new Set(['', 'text/javascript', 'application/javascript', 'module']);

/** Inline script blocks of an HTML text: [{n, type, code, line}] where line is the HTML line the code starts on. */
export function inlineScripts(text) {
  const out = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let m, n = 0;
  while ((m = re.exec(text))) {
    const attrs = m[1];
    if (/\bsrc\s*=/i.test(attrs)) continue;            // external file: nothing inline to check
    n += 1;
    const type = ((attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i) || [])[1] || '').toLowerCase();
    const start = m.index + m[0].indexOf('>') + 1;     // first character of the code
    const line = text.slice(0, start).split('\n').length;
    out.push({n, type, code: m[2], line});
  }
  return out;
}

// Runs `node --check` on a file; returns null when fine, otherwise node's message.
function check(file) {
  const r = spawnSync(process.execPath, ['--check', file], {encoding: 'utf8'});
  return r.status === 0 ? null : (r.stderr || r.stdout || 'node --check failed').trim();
}

function main() {
  const tmp = mkdtempSync(join(tmpdir(), 'check-js-'));
  let failures = 0, checked = 0;
  try {
    const blocks = inlineScripts(readFileSync(html, 'utf8'));
    for (const b of blocks) {
      if (!JS_TYPES.has(b.type)) continue;
      const lines = b.code.split('\n').length;
      const where = `index.html · block ${b.n} (lines ${b.line}–${b.line + lines - 1})`;
      // Pad with blank lines so node's line numbers match index.html's.
      const file = join(tmp, `block-${b.n}.${b.type === 'module' ? 'mjs' : 'js'}`);
      writeFileSync(file, '\n'.repeat(b.line - 1) + b.code);
      checked += 1;
      const err = check(file);
      if (err) { failures += 1; console.error(`✗ ${where}\n${err.replaceAll(file, 'index.html')}\n`); }
      else console.log(`✓ ${where}`);
    }
    for (const f of FILES) {
      checked += 1;
      const err = check(f);
      const name = f.slice(ROOT.length + 1);
      if (err) { failures += 1; console.error(`✗ ${name}\n${err}\n`); }
      else console.log(`✓ ${name}`);
    }
  } finally {
    rmSync(tmp, {recursive: true, force: true});
  }
  console.log(`\n${checked - failures}/${checked} OK`);
  if (failures) process.exit(1);
}

// Run only when called directly (the tests import inlineScripts)
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
