// The paper's type: its own files when it has them, Google's when it has not, and the page's policy to match.
// The fetching is tested against a sheet and files served from this machine; nothing here goes out to the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FACES, fontLinks, fontPolicy, ownFonts } from '../tools/lib/fonts.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const fetchFonts = (...args) => new Promise((done) => {
  const p = spawn('node', ['tools/fetch-fonts.mjs', ...args], { cwd: root });
  let said = '';
  p.stdout.on('data', (d) => { said += d; }); p.stderr.on('data', (d) => { said += d; });
  p.on('close', (code) => done({ code, said }));
});
async function withFonts(look, { bytes = 'wOF2 not really a font', faces = FACES } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mts-fonts-')), out = join(dir, 'fonts');
  const server = createServer((req, res) => {
    if (req.url !== '/sheet') { res.end(bytes); return; }
    const at = `http://127.0.0.1:${server.address().port}`;
    res.end(faces.flatMap((f) => ['cyrillic', 'latin-ext', 'latin'].flatMap((script) => (f === 'Libre Caslon Text' ? [['normal', '400'], ['italic', '400'], ['normal', '700']] : [['normal', '400 900']])
      .map(([style, weight]) => `/* ${script} */\n@font-face {\n  font-family: '${f}';\n  font-style: ${style};\n  font-weight: ${weight};\n  font-display: swap;\n  src: url(${at}/${script}.woff2) format('woff2');\n  unicode-range: U+0000-00FF;\n}\n`))).join(''));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try { await look({ out, from: `http://127.0.0.1:${server.address().port}/sheet` }); } finally { server.close(); rmSync(dir, { recursive: true, force: true }); }
}

test('with no folder the pages ask Google Fonts, and the policy lets them', () => {
  assert.equal(ownFonts(join(tmpdir(), 'mts-no-such-folder')), null);
  for (const f of FACES) assert.ok(fontLinks(null).includes(`family=${f.replace(/ /g, '+')}`), f);
  assert.match(fontPolicy(null), /style-src 'self' https:\/\/fonts\.googleapis\.com; .*font-src https:\/\/fonts\.gstatic\.com$/);
});

test('fetched, the four faces are the site\'s own, and nothing names another host', () => withFonts(async ({ out, from }) => {
  const r = await fetchFonts('--from', from, '--out', out);
  assert.equal(r.code, 0, r.said);
  const files = readdirSync(out).sort();
  assert.ok(files.includes('libre-caslon-text-italic-latin.woff2') && files.includes('libre-caslon-text-700-latin-ext.woff2') && files.includes('playfair-display-latin.woff2'), files.join(' '));
  assert.ok(!files.some((f) => f.includes('cyrillic')), 'only the scripts the pages are written in');
  const own = ownFonts(out);
  assert.deepEqual([...own.files].sort(), files, 'the build ships every file and no other');
  assert.equal(own.first.length, 4, 'one of each face is asked for early');
  assert.ok(!/https?:/.test(fontLinks(own) + fontPolicy(own) + readFileSync(join(out, 'fonts.css'), 'utf8')));
  rmSync(join(out, 'playfair-display-latin.woff2'));
  assert.throws(() => ownFonts(out), /names playfair-display-latin\.woff2, which is not in site\/fonts/);
}));

test('a fetch that goes wrong writes nothing and leaves what was there', () => withFonts(async ({ out, from }) => {
  const r = await fetchFonts('--from', from, '--out', out);
  assert.notEqual(r.code, 0);
  assert.match(r.said, /is not a woff2 file: nothing written/);
  assert.ok(!existsSync(out));
}, { bytes: '<html>no</html>' }));

test('a sheet without one of the four is refused', () => withFonts(async ({ out, from }) => {
  const r = await fetchFonts('--from', from, '--out', out);
  assert.match(r.said, /the sheet has no Libre Franklin: nothing written/);
  assert.ok(!existsSync(out));
}, { faces: FACES.slice(0, 3) }));

test('the pages of a build agree with its policy', () => {
  if (!existsSync(join(root, 'dist', '_headers'))) return;
  const html = readFileSync(join(root, 'dist', 'index.html'), 'utf8'), headers = readFileSync(join(root, 'dist', '_headers'), 'utf8');
  const own = existsSync(join(root, 'dist', 'fonts', 'fonts.css'));
  assert.equal(html.includes('fonts.googleapis.com'), !own);
  assert.equal(headers.includes('fonts.gstatic.com'), !own);
  if (own) for (const [, f] of readFileSync(join(root, 'dist', 'fonts', 'fonts.css'), 'utf8').matchAll(/url\(([^)]+)\)/g)) assert.ok(existsSync(join(root, 'dist', 'fonts', f)), f);
});
