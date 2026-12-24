// The staleness alarm: the live page's as-of time and the time the editor was last here, against the clock. The
// verdict is a pure function; the command line is tested against a local server, never the real site.
//
// Until 23 December 2026 it read the as-of time alone. The editor stopped on the 15th, the numbers went on being
// refreshed with no model running, and for eight days the alarm said FRESH.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MAX_EDITOR_MINUTES, asOfFrom, editorFrom, staleness } from '../tools/check-stale.mjs';
import { AWAY_HOURS } from '../tools/lib/editor.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const MIN = 60000;
const page = (iso, editor = iso) => `<head><meta name="mts:editor" content="${editor}"></head><p class="lab asof">As of <time id="asof" datetime="${iso}">14:15 ET · Tue 3 Nov 2026</time></p>`;
const AT = Date.parse('2026-11-03T18:15:20.000Z');

test('the as-of time is read from the page as the build writes it', () => {
  assert.equal(asOfFrom(page('2026-11-03T18:15:20.000Z')), AT);
  assert.equal(asOfFrom('<time datetime="2026-11-03T18:15:20.000Z" id="asof">x</time>'), AT);
});

test('a page read within the limit is fresh, with its age in minutes', () => {
  const v = staleness(page('2026-11-03T18:15:20.000Z'), AT + 42 * MIN);
  assert.equal(v.code, 0);
  assert.equal(v.line, 'FRESH: as of 2026-11-03T18:15:20Z (42 min old), editor here 2026-11-03T18:15:20Z (42 min ago)');
  assert.equal(staleness(page('2026-11-03T18:15:20.000Z'), AT + 180 * MIN).code, 0, 'the limit itself is still fresh');
  assert.equal(staleness(page('2026-11-03T18:15:20.000Z'), AT - 5 * MIN).age, 0, 'a clock behind the page is not a negative age');
});

test('a page older than the limit is stale, on one line that says how old', () => {
  const v = staleness(page('2026-11-03T18:15:20.000Z', new Date(AT + 35 * 60 * MIN).toISOString()), AT + 35 * 60 * MIN);
  assert.equal(v.code, 1);
  assert.match(v.line, /^STALE: as of 2026-11-03T18:15:20Z, 2100 min old \(35\.0 h\), over the 180 min limit$/);
  assert.equal(staleness(page('2026-11-03T18:15:20.000Z'), AT + 61 * MIN, 60).code, 1, 'the limit can be set');
});

test('a page with no as-of time, or a malformed one, is NOASOF and never fresh', () => {
  for (const html of ['', '<html><body>Bad gateway</body></html>', page('yesterday'), page('2026-13-45T99:99:99Z'), page('2026-11-03 18:15'), '<time id="asof">14:15 ET</time>']) {
    const v = staleness(html, AT);
    assert.equal(v.code, 2, html);
    assert.match(v.line, /^NOASOF:/);
  }
});

// ---- the editor

test('the time the editor was last here is read from the page as the build writes it', () => {
  assert.equal(editorFrom(page('2026-11-03T18:15:20.000Z', '2026-11-03T17:42:00.000Z')), Date.parse('2026-11-03T17:42:00Z'));
  for (const bad of ['never', '', 'yesterday', '2026-11-03']) assert.equal(editorFrom(page('2026-11-03T18:15:20.000Z', bad)), null, bad);
  assert.equal(editorFrom('<time id="asof" datetime="2026-11-03T18:15:20.000Z">x</time>'), null);
});

test('a page whose numbers are fresh and whose editor is gone is an alarm, on one line that says both', () => {
  // The site as it stood on 22 December: read at 04:04Z, the editor last here on the 15th at 22:42Z.
  const html = page('2026-12-22T04:04:43.000Z', '2026-12-15T22:42:00.000Z');
  const v = staleness(html, Date.parse('2026-12-22T04:47:00Z'));
  assert.equal(v.code, 1);
  assert.equal(v.line, 'NO EDITOR: last here 2026-12-15T22:42:00Z, 9005 min ago (150.1 h), over the 360 min limit; the numbers are fresh, as of 2026-12-22T04:04:43Z (42 min old)');
});

test('six hours is the limit, it can be set, and a page that is stale as well says so first', () => {
  assert.equal(DEFAULT_MAX_EDITOR_MINUTES, 60 * AWAY_HOURS, 'the alarm goes off when the pages start saying the editor is away');
  const at = (m) => page(new Date(AT).toISOString(), new Date(AT - m * MIN).toISOString());
  assert.equal(staleness(at(360), AT).code, 0, 'the limit itself is still here');
  assert.equal(staleness(at(361), AT).code, 1);
  assert.equal(staleness(at(361), AT, 180, 720).code, 0);
  const both = staleness(at(10), AT + 500 * MIN);
  assert.equal(both.code, 1);
  assert.match(both.line, /^STALE: .*over the 180 min limit; NO EDITOR: last here /);
});

test('a page that does not say when the editor was here, or says a time to come, never passes', () => {
  for (const bad of ['never', 'soon']) {
    const v = staleness(page('2026-11-03T18:15:20.000Z', bad), AT);
    assert.equal(v.code, 2, bad);
    assert.match(v.line, /^NOEDITOR: .*as of 2026-11-03T18:15:20Z/);
  }
  assert.equal(staleness('<time id="asof" datetime="2026-11-03T18:15:20.000Z">x</time>', AT).code, 2, 'a redesign that drops the mark is found the same hour');
  assert.equal(staleness(page('2026-11-03T18:15:20.000Z', '2027-11-03T18:15:20.000Z'), AT).code, 2, 'a mistyped year must not silence it for a year');
  assert.equal(staleness(page('2026-11-03T18:15:20.000Z', new Date(AT + 20 * MIN).toISOString()), AT).code, 0, 'CONTROL: twenty minutes is two clocks');
});

// An editor is away until a person signs it back in. Asked about every hour, that was up to twenty-four mails a day.
test('the schedule asks about the numbers every hour and about the editor twice a day', () => {
  const yml = readFileSync(`${root}.github/workflows/stale.yml`, 'utf8').replace(/^\s*#.*$/gm, '');
  assert.deepEqual([...yml.matchAll(/- cron: '([^']+)'/g)].map((m) => m[1]), ['47 * * * *', '17 1,13 * * *']);
  assert.ok(yml.includes("github.event.schedule == '47 * * * *' && '--numbers-only' || ''"), 'the hourly run, and only it, leaves the editor out of its verdict');
});

// Cloudflare answers GitHub's runners on the seansooch.dev zone with a bot challenge. From the day the schedule was
// added, 4 December 2026, all 56 of its runs were refused that way and not one saw the page.
test('the schedule asks at the address outside the zone, and the Worker is served there', () => {
  const yml = readFileSync(`${root}.github/workflows/stale.yml`, 'utf8').replace(/^\s*#.*$/gm, '');
  const config = readFileSync(`${root}wrangler.jsonc`, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const name = /"name":\s*"([^"]+)"/.exec(config)[1];
  const asked = /node tools\/check-stale\.mjs (https:\/\/\S+)/.exec(yml)?.[1];
  assert.equal(asked, `https://${name}.seansooch.workers.dev/`);
  assert.match(config, /"workers_dev":\s*true/, 'or that address answers 404 and the alarm is blind again');
});

const cli = (...args) => new Promise((done) => execFile('node', ['tools/check-stale.mjs', ...args], { cwd: root, encoding: 'utf8' }, (e, stdout) => done({ code: e ? e.code : 0, out: stdout.trim() })));

test('the command line exits 0, 1 or 2 with one line, and gives up on a page that will not load', async () => {
  const now = new Date(Date.now() - 10 * MIN).toISOString();
  const old = new Date(Date.now() - 10 * 60 * MIN).toISOString();
  const server = createServer((req, res) => {
    if (req.url === '/fresh') return res.end(page(now));
    if (req.url === '/old') return res.end(page(old));
    if (req.url === '/none') return res.end('<html></html>');
    if (req.url === '/gone') return res.end(page(now, old));
    if (req.url === '/challenge') { res.writeHead(403, { 'cf-mitigated': 'challenge' }); return res.end('Just a moment...'); }
    if (req.url === '/refused') { res.statusCode = 403; return res.end('no'); }
    res.statusCode = 503; res.end('down');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    let r = await cli(`${base}/fresh`);
    assert.equal(r.code, 0); assert.match(r.out, /^FRESH: as of \S+ \(10 min old\), editor here \S+ \(10 min ago\)$/);
    r = await cli(`${base}/old`);
    assert.equal(r.code, 1); assert.match(r.out, /^STALE: /);
    r = await cli(`${base}/old`, '--max-minutes', '900');
    assert.equal(r.code, 1, 'the editor is as old');
    r = await cli(`${base}/old`, '--max-minutes', '900', '--max-editor-minutes', '900');
    assert.equal(r.code, 0, 'the limits are taken from the command line');
    r = await cli(`${base}/gone`);
    assert.equal(r.code, 1); assert.match(r.out, /^NO EDITOR: last here [^\n]*over the 360 min limit; the numbers are fresh, as of \S+ \(10 min old\)$/);
    r = await cli(`${base}/gone`, '--max-editor-minutes', '900');
    assert.equal(r.code, 0, 'the limit is taken from --max-editor-minutes');
    r = await cli(`${base}/gone`, '--numbers-only');
    assert.equal(r.code, 0, 'an hourly look is about the numbers'); assert.match(r.out, /^NO EDITOR: /, 'and still says the editor is gone');
    r = await cli('--numbers-only', `${base}/old`);
    assert.equal(r.code, 1, 'old numbers fail it all the same');
    r = await cli(`${base}/none`, '--numbers-only');
    assert.equal(r.code, 2);
    r = await cli('--max-editor-minutes', '900', '--max-minutes', '5', `${base}/gone`);
    assert.equal(r.code, 1, 'and the address is found wherever it stands');
    r = await cli(`${base}/none`);
    assert.equal(r.code, 2); assert.match(r.out, /^NOASOF: /);
    r = await cli(`${base}/down`);
    assert.equal(r.code, 2); assert.match(r.out, /^UNREACHABLE: .* answered 503$/);
    r = await cli(`${base}/challenge`);
    assert.equal(r.code, 2, 'an alarm that cannot see is never a pass');
    assert.match(r.out, /^BLOCKED: \S+ answered 403 with a Cloudflare challenge[^\n]*says nothing about the site/, 'and never reads as a site that is down');
    r = await cli(`${base}/challenge`, '--numbers-only');
    assert.equal(r.code, 2, 'the hourly look is as blind');
    r = await cli(`${base}/refused`);
    assert.match(r.out, /^UNREACHABLE: .* answered 403$/, 'CONTROL: a 403 of the site\'s own is the site\'s');
  } finally {
    server.close();
  }
  const r = await cli('http://127.0.0.1:1/');
  assert.equal(r.code, 2); assert.match(r.out, /^UNREACHABLE: /);
});
