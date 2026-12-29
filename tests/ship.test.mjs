// Shipping: what goes live is the build ship.sh made and checked, whatever else happens in the clone.
// The real script runs here in a small repository of its own, with stand-ins for the tests, the build,
// wrangler and the live audit, so nothing is built, sent or read from the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

const BUILD = `
import { mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
const i = process.argv.indexOf('--out');
const out = i < 0 ? 'dist' : process.argv[i + 1];
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
writeFileSync(out + '/index.html', '<time id="asof" datetime="2026-12-29T16:15:20.000Z">the record</time>');
if (process.env.BUILD_DEMO) writeFileSync(out + '/DEMO', 'x');
`;
// Another session runs npm test while wrangler starts: dist/ now holds the invented site.
const NPX = `#!/bin/sh
rm -rf dist; mkdir dist; echo invented > dist/index.html; echo x > dist/DEMO
dir=dist
while [ $# -gt 0 ]; do [ "$1" = --assets ] && dir="$2"; shift; done
cp -R "$dir" sent
`;
const AUDIT = `
import { existsSync, readFileSync } from 'node:fs';
const i = process.argv.indexOf('--dir');
const dir = i < 0 ? 'dist' : process.argv[i + 1];
if (existsSync(dir + '/DEMO')) { console.error('not compared: a demo build'); process.exit(2); }
if (process.env.LIVE_DIFFERS) { console.log('1 problems'); process.exit(1); }
console.log(readFileSync(dir + '/index.html', 'utf8') === readFileSync('sent/index.html', 'utf8') ? 'all match' : 'DIFF');
`;

function ship(env = {}, ...args) {
  const dir = mkdtempSync(join(tmpdir(), 'mts-ship-test-'));
  const temp = join(dir, 'temp');
  const repo = join(dir, 'repo');
  const put = (rel, text, mode) => { const p = join(repo, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); if (mode) chmodSync(p, mode); };
  // One folder left by a ship killed three days ago, and one belonging to a ship that is running now.
  for (const name of ['mts-ship.killed', 'mts-ship.inuse1']) mkdirSync(join(temp, name), { recursive: true });
  const old = new Date(Date.now() - 3 * 86400e3);
  utimesSync(join(temp, 'mts-ship.killed'), old, old);
  const script = readFileSync(root + 'tools/ship.sh', 'utf8');
  const path = 'export PATH="/usr/local/bin:$PATH"';
  assert.ok(script.includes(path), 'the script sets its own PATH, and the stand-ins go in front of it');
  put('tools/ship.sh', script.replace(path, `${path}\nexport PATH="$PWD/bin:$PATH"`), 0o755);
  put('tools/build.mjs', BUILD);
  put('tools/audit-live.mjs', AUDIT);
  put('tools/verify-posts.mjs', '');
  put('bin/npx', NPX, 0o755);
  for (const quiet of ['npm', 'sleep']) put(`bin/${quiet}`, '#!/bin/sh\n', 0o755);
  put('.gitignore', 'dist/\nsent/\n');
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { cwd: repo });
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'x');
  const r = spawnSync('sh', ['tools/ship.sh', ...args], { cwd: repo, encoding: 'utf8', env: { ...process.env, TMPDIR: temp, ...env } });
  const sent = existsSync(join(repo, 'sent')) ? readdirSync(join(repo, 'sent')) : null;
  const page = sent && readFileSync(join(repo, 'sent/index.html'), 'utf8');
  const left = readdirSync(temp);
  rmSync(dir, { recursive: true, force: true });
  return { ...r, sent, page, left };
}

// Found on 29 December 2026: an editor pass ended NOT VERIFIED because dist/ had become a demo build while it
// shipped. npm test builds the invented site into dist/, and the script sent and audited dist/.
test('a test run that starts during a ship cannot change what is sent or what is audited', () => {
  const r = ship();
  assert.deepEqual(r.sent, ['index.html'], 'the invented site was not sent');
  assert.match(r.page, /the record/);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /all match\nlive: /);
  assert.deepEqual(r.left, ['mts-ship.inuse1'], 'nothing is left behind, and another ship\'s folder is not touched');
});

test('CONTROL: a demo build, a check and a live site that differs still stop where they did', () => {
  const demo = ship({ BUILD_DEMO: '1' });
  assert.equal(demo.status, 1);
  assert.match(demo.stdout, /refusing: .*invented data/);
  assert.equal(demo.sent, null);
  const check = ship({}, '--check');
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.match(check.stdout, /check only: not deployed/);
  assert.equal(check.sent, null);
  const differs = ship({ LIVE_DIFFERS: '1' });
  assert.equal(differs.status, 1);
  assert.match(differs.stdout, /NOT VERIFIED/);
});
