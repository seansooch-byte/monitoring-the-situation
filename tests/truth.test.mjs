// No page says something untrue, whoever is or is not at work. The site is built from the invented fixture in each
// state the record can be in (the editor here, away for hours, away for days, never yet; no story; no pulse) and
// every page is read as a reader would read it. The words themselves are tested in tests/editor.test.mjs; this
// holds the build to putting the right ones on the right page, once.
//
// These builds go to a folder of their own (--out), so they never touch dist/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAPER_CORRECTIONS } from '../tools/lib/corrections.mjs';
import { plain } from '../tools/lib/typeset.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const demo = join(root, 'fixtures', 'demo');
const NOW = Date.parse('2026-10-08T22:00:00Z'); // the fixture's last run: Thu 8 Oct, 18:00 ET
const HOUR = 3600000;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const readJSON = (p) => JSON.parse(readFileSync(p, 'utf8'));
// As a reader reads it, with the typesetting undone: these tests are about what the words say.
const visible = (html) => plain(html).replace(/<head>[\s\S]*?<\/head>/, ' ').replace(/<[^>]*>/g, ' ').replace(/&#39;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').replace(/ ([.,;:])/g, '$1');

// Build the fixture after `change`, hand the pages to `look`, and leave nothing behind.
function withSite(change, look, args = []) {
  const out = mkdtempSync(join(tmpdir(), 'mts-truth-'));
  try {
    execFileSync('node', ['tools/make-demo.mjs'], { cwd: root });
    change();
    const said = execFileSync('node', ['tools/build.mjs', '--demo', '--out', out, ...args], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const pages = readdirSync(out, { recursive: true }).filter((f) => f.endsWith('.html'));
    look({ out, said, pages, html: (f) => readFileSync(join(out, f), 'utf8'), text: (f) => visible(readFileSync(join(out, f), 'utf8')) });
  } finally {
    rmSync(out, { recursive: true, force: true });
    execFileSync('node', ['tools/make-demo.mjs'], { cwd: root });
  }
}
// The editor stops at `last`: it wrote nothing after it, and its log ends there.
function editorLeft(last, { log = [last] } = {}) {
  for (const f of readdirSync(join(demo, 'moments'))) {
    const file = join(demo, 'moments', f), m = readJSON(file);
    if (Date.parse(m.started_at) > last) { rmSync(file); continue; }
    writeFileSync(file, JSON.stringify({ ...m, updated_at: iso(Math.max(Date.parse(m.started_at), last - HOUR)) }));
  }
  const file = join(demo, 'pulse', 'current.json'), pulse = readJSON(file);
  const kept = new Set(readdirSync(join(demo, 'moments')).flatMap((f) => readJSON(join(demo, 'moments', f)).posts.map((p) => p.id)));
  writeFileSync(file, JSON.stringify({ ...pulse, updated_at: iso(last), items: pulse.items.filter((it) => kept.has(it.id)) }));
  mkdirSync(join(demo, 'editor'), { recursive: true });
  writeFileSync(join(demo, 'editor', 'LOG.md'), log.map((t) => `## ${iso(t).slice(0, 16)}Z\n- Captures read: none.\n`).join('\n'));
}
const onlyStories = (keep) => { for (const f of readdirSync(join(demo, 'moments'))) if (!keep(readJSON(join(demo, 'moments', f)))) rmSync(join(demo, 'moments', f)); };
const emptyPulse = (updated_at) => { const file = join(demo, 'pulse', 'current.json'); writeFileSync(file, JSON.stringify({ ...readJSON(file), ...(updated_at ? { updated_at } : {}), items: [] })); };

// Said once for a state, and false in some other: none of these may stand on any page of any state below.
const FALSE = [/No stories written up yet/, /The first stories are being written/, /Every post there now was written before midnight/, /nothing from this section cleared the record/, /All five share one scale/, /None on the pulse yet/, /what the most people saw/, /largest story already written/, /so none is shown/, /posts? confirmed\b/];
const BROKEN = /\b(undefined|NaN|null|\[object Object\]|Infinity)\b/;
function sound(site, state) {
  for (const f of site.pages) {
    const t = site.text(f);
    for (const s of FALSE) assert.ok(!s.test(t), `${state}: ${f} says ${s}`);
    assert.ok(!BROKEN.test(t), `${state}: ${f} prints ${t.match(BROKEN)?.[0]} (${t.slice(Math.max(0, t.search(BROKEN) - 40), t.search(BROKEN) + 40)})`);
    assert.ok(!/[\u2013\u2014]/.test(t), `${state}: ${f} has a dash`);
    assert.ok((site.html(f).match(/id="editor-away"/g) ?? []).length <= 1, `${state}: ${f} gives the notice once`);
    for (const [, to] of site.html(f).matchAll(/(?:href|src)="(\/[^"#?]*)/g)) assert.ok(existsSync(join(site.out, to.endsWith('/') ? `${to}index.html` : to)), `${state}: ${f} links to ${to}, which is not there`);
  }
}
const LED = ['index.html', 'pulse/index.html', 'stories/index.html', 'desks/index.html', 'desk/politics/index.html', 'section/news/index.html'];

test('with the editor here no page carries a notice, and every page tells a machine when it was last here', () => {
  withSite(() => {}, (site) => {
    sound(site, 'here');
    for (const f of site.pages) {
      assert.ok(!site.html(f).includes('id="editor-away"'), f);
      assert.match(site.html(f), /<meta name="mts:editor" content="2026-10-08T22:00:00\.000Z">/, f);
    }
    const day = site.html('index.html').match(/<h2 class="dl-day"><time datetime="([^"]+)"/)[1];
    const ed = readJSON(join(site.out, 'data', 'edition', `${day}.json`));
    assert.equal(ed.editor, null, 'the fixture has no log, so its editions claim nothing about the editor');
    assert.ok(!/Editor here|No editor that day/.test(site.text('index.html')));
    // new stories and old ones are counted apart
    const folio = site.html('index.html').match(/<p class="folio">([\s\S]*?)<\/p>/)[1];
    assert.ok(ed.counts.began > 0 && folio.includes(`<span>${ed.counts.began} new ${ed.counts.began === 1 ? 'story' : 'stories'}</span>`), folio);
    assert.ok(site.html('index.html').includes('<meta name="description" content="') && site.html('index.html').match(/name="description" content="([^"]+)"/)[1].includes(' new stor'), 'and in the description too');
  });
});

test('an editor ten hours gone: one notice on the pages its words lead, none where they do not, and the rest still true', () => {
  const last = NOW - 10 * HOUR; // Thu 8 Oct, 08:00 ET
  withSite(() => editorLeft(last, { log: [last - 24 * HOUR, last - 12 * HOUR, last] }), (site) => {
    sound(site, 'ten hours gone');
    for (const f of LED) assert.match(site.text(f), /The editor was last here on Thu 8 Oct, 08:00 ET\. X has been read 11 times since, so the counts go on, but no story and no line about a post has been written\./, f);
    assert.match(site.text('edition/2026-10-08/index.html'), /The editor was last here on Thu 8 Oct, 08:00 ET\./, 'the day in progress has it too');
    for (const f of site.pages.filter((x) => /^(story|about|archive|newsletter|corrections|find|edition|week|month|year)\//.test(x) && x !== 'edition/2026-10-08/index.html')) assert.ok(!site.html(f).includes('id="editor-away"'), `${f} does not need it`);
    const home = site.html('index.html');
    assert.ok(home.indexOf('id="asof"') < home.indexOf('id="editor-away"') && home.indexOf('id="editor-away"') < home.indexOf('<main'), 'under the head, above the paper');
    assert.match(site.text('index.html'), /This front page leads with the written story that gained the most views on Wed 7 Oct\. It began (that day|on [A-Z][a-z]{2} \d+ [A-Z][a-z]{2})\./);
    assert.ok(!/This front page leads/.test(site.text('desks/index.html')), 'the front page\'s sentence is the front page\'s');
    assert.match(site.text('index.html'), /Editor here 2 times|Editor here once/, 'the edition of the 7th says how often it was edited');
    assert.match(site.html('about/index.html'), new RegExp(`<meta name="mts:editor" content="${new Date(last).toISOString()}">`));
  });
});

test('an editor days gone: the pulse, the stories and the desks say why they are empty, and nothing calls it the first', () => {
  const last = NOW - 70 * HOUR; // Mon 5 Oct, 20:00 ET
  withSite(() => { editorLeft(last, { log: [last] }); onlyStories(() => false); writeStory(last - 2 * HOUR); emptyPulse(iso(last)); }, (site) => {
    sound(site, 'days gone');
    const wire = site.text('pulse/index.html');
    assert.ok(!/The first pulse/.test(wire));
    assert.match(wire, /No post is on the pulse\. A post appears here once the editor has read it/);
    assert.equal((wire.match(/No post is on the pulse/g) ?? []).length, 1, 'said once');
    assert.ok(!site.html('pulse/index.html').includes('class="sort"'), 'nothing to sort, so no buttons for it');
    for (const f of ['pulse/index.html', 'stories/index.html']) {
      assert.match(site.text(f), /No story from the last 48 hours has been written\. The newest began on Mon 5 Oct, 18:00 ET\./, f);
      assert.ok(site.html(f).includes('href="/story/2026-10-05-older/"'), `${f} leads to it`);
    }
    assert.match(site.text('desk/politics/index.html'), /Nothing from this desk is on the pulse right now\./);
    const busy = readJSON(join(site.out, 'data', 'pulse.json')).desks.find((d) => d.posts > 0);
    assert.match(site.text(`desk/${busy.id}/index.html`), /counted in the last 24 hours\. None is on the pulse, which shows only posts the editor has written a line for\./);
    assert.ok(!/A quiet desk is reported as quiet\. Nothing is added/.test(site.text(`desk/${busy.id}/index.html`)), 'a desk with posts is not called quiet');
    assert.equal((site.html('stories/index.html').match(/href="\/story\/2026-10-05-older\/"/g) ?? []).length, 1, 'and names it once');
    // today's box
    const box = site.html('index.html').match(/<section class="today"[\s\S]*?<\/section>/)[0];
    assert.match(visible(box), /No story that began today has been written\./);
    assert.match(visible(box), /No post is on the pulse\. The largest written since midnight with no line and no story has drawn [\d.]+[KM]? views, on the [A-Z][\w ]+ desk\. It is counted and not shown\./);
    // the edition of a day it missed
    const day = site.html('index.html').match(/<h2 class="dl-day"><time datetime="([^"]+)"/)[1];
    assert.equal(readJSON(join(site.out, 'data', 'edition', `${day}.json`)).editor.passes, 0);
    assert.match(site.text(`edition/${day}/index.html`), /The editor was not here on this day, and was last here on Mon 5 Oct, 20:00 ET\. No story that began on it has been written\./);
    assert.ok(!/was not here on this day/.test(site.text('index.html')), 'the front page has the notice and does not say it twice');
    assert.match(site.text(`edition/${day}/index.html`), /No editor that day/);
  });
});
// A story of the fixture's oldest post, begun at `started`.
function writeStory(started) {
  const m = { schema: 'mts.moment/1', id: '2026-10-05-older', title: 'An older story that nobody has followed since', dek: 'Invented, for the test.', desks: ['offbeat'], standing: 'established', started_at: iso(started), updated_at: iso(started + HOUR), what: ['One paragraph.'], why: 'A reason.', worlds: [], common: null, next: null, posts: [], sources: [] };
  const old = JSON.parse(readFileSync(join(demo, 'OLD_POST'), 'utf8')).id;
  m.posts = [{ id: old, role: 'origin' }];
  writeFileSync(join(demo, 'moments', `${m.id}.json`), JSON.stringify(m));
}

test('a day the editor missed and wrote up later says that, once it is back', () => {
  const back = NOW - HOUR;
  withSite(() => { editorLeft(NOW, { log: [NOW - 80 * HOUR, back] }); }, (site) => {
    sound(site, 'back again');
    assert.ok(!site.html('index.html').includes('id="editor-away"'), 'it is here now');
    const day = site.html('index.html').match(/<h2 class="dl-day"><time datetime="([^"]+)"/)[1];
    const ed = readJSON(join(site.out, 'data', 'edition', `${day}.json`));
    assert.ok(ed.editor.passes === 0 && ed.counts.began > 0, 'CONTROL: it missed the day, and stories of that day exist');
    assert.match(site.text('index.html'), /The editor was not here on this day, and was last here on Mon 5 Oct, 10:00 ET\. (One story|[A-Z][a-z]+ stories|\d+ stories) that began on it w(as|ere) written later\./, 'so the front page carries the day\'s own sentence');
    assert.match(site.text('index.html'), /The day's largest written story/, 'true of a story written before the day or after it');
    for (const k of ['week', 'month', 'year']) for (const p of readdirSync(join(site.out, k))) assert.match(site.text(`${k}/${p}/index.html`), /The editor was not here on Wed 7 Oct\./, `${k} ${p}`);
  });
});

test('a record with no editor yet has its own words, and is never said to have lost one', () => {
  withSite(() => { rmSync(join(demo, 'pulse'), { recursive: true }); onlyStories(() => false); }, (site) => {
    sound(site, 'never yet');
    assert.match(site.text('pulse/index.html'), /The first pulse is being read\. The instrument is recording on \d+ of 19 desks\./);
    assert.match(site.text('stories/index.html'), /No story has been written yet\./);
    for (const f of site.pages) assert.ok(!site.html(f).includes('id="editor-away"') && site.html(f).includes('<meta name="mts:editor" content="never">'), f);
  });
});

// X cannot be read from `from` on: every run after it is down and brings nothing. The stories still get written.
function xGone(from) {
  const files = readdirSync(join(demo, 'capture'), { recursive: true }).filter((f) => f.endsWith('Z.json')).sort().map((f) => join(demo, 'capture', f));
  const late = files.filter((f) => Date.parse(readJSON(f).run.finished_at) >= from), last = files[files.indexOf(late[0]) - 1];
  const doc = readJSON(last);
  for (const f of late) { const d = readJSON(f); doc.posts.push(...d.posts); writeFileSync(f, JSON.stringify({ ...d, run: { ...d.run, status: 'down', reason: 'no answer' }, sweeps: [], posts: [], observations: [] })); }
  writeFileSync(last, JSON.stringify(doc));
}

test('X unread since midnight: today says so, gives no figure as nought, and yesterday keeps its own', () => {
  withSite(() => xGone(Date.parse('2026-10-08T04:00:00Z')), (site) => {
    sound(site, 'X gone since midnight');
    const today = site.text('edition/2026-10-08/index.html').split('A week of front pages')[0];
    assert.match(today, /X has not been read since midnight\. It was last read on Wed 7 Oct, 23:04 ET\./);
    assert.match(today, /in the order they began\. Their views were not measured\./);
    assert.ok(!/\b0 (views|posts gained|times)|largest (written )?story|\b0%/.test(today), today.match(/.{40}(\b0 (views|posts gained|times)|largest (written )?story|\b0%).{20}/)?.[0]);
    assert.ok(!site.html('edition/2026-10-08/index.html').includes('class="hbars"'));
    const front = site.text('index.html');
    assert.match(front, /Wednesday 7 October 2026/);
    assert.match(front, /Still moving from earlier X has not been read since midnight\./, 'and not that nothing is moving');
    assert.ok(!/\b0 views/.test(front));
  });
});

test('X unread since the afternoon: today says where its figures stop', () => {
  withSite(() => xGone(Date.parse('2026-10-08T19:00:00Z')), (site) => {
    sound(site, 'X gone since three');
    assert.match(site.text('edition/2026-10-08/index.html'), /X has not been read since 14:04 ET, so the figures below stop there\./);
  });
});

test('one story in the paper is not called five', () => {
  withSite(() => onlyStories((m) => m.id.includes('dog-walks')), (site) => {
    sound(site, 'one story');
    const day = readdirSync(join(site.out, 'edition')).sort().at(-1);
    assert.match(site.text(`edition/${day}/index.html`), /The day in sixty seconds The largest story so far, hour by hour/);
  });
});

// ---- corrections, finding, and the largest posts with no words

test('every correction a story carries is on the corrections page, which every page links, with the paper\'s own', () => {
  const text = 'The first version said <four> minutes; the station says "three".';
  withSite(() => {
    const file = join(demo, 'moments', '2026-10-08-dog-walks-onto-forecast.json');
    writeFileSync(file, JSON.stringify({ ...readJSON(file), corrections: [{ at: '2026-10-08T20:30:00Z', text }] }));
  }, (site) => {
    sound(site, 'corrections');
    const page = site.html('corrections/index.html');
    assert.ok(site.text('corrections/index.html').includes('The first version said &lt;four&gt; minutes; the station says "three".'), 'its words, escaped');
    assert.ok(page.includes('href="/story/2026-10-08-dog-walks-onto-forecast/"'));
    assert.match(site.text('corrections/index.html'), /One correction on one story/);
    assert.equal((page.match(/<details class="month" open>/g) ?? []).length, 1, 'a month to a fold, the newest open');
    for (const c of PAPER_CORRECTIONS) assert.ok(site.text('corrections/index.html').includes(c.text), c.text.slice(0, 60));
    for (const f of site.pages) assert.ok(site.html(f).includes('<a href="/corrections/"'), `${f} links it`);
  });
});

test('the search index holds every story, day and letter, and the page is true with no script running', () => {
  withSite(() => {}, (site) => {
    const index = readJSON(join(site.out, 'data', 'find.json'));
    assert.equal(index.stories.length, readdirSync(join(site.out, 'story')).length);
    assert.equal(index.days.length, readdirSync(join(site.out, 'edition')).length);
    assert.equal(readFileSync(join(site.out, 'find.js'), 'utf8'), readFileSync(join(root, 'tools', 'lib', 'find.mjs'), 'utf8'), 'the matching ships as it was tested');
    for (const s of index.stories) assert.ok(existsSync(join(site.out, 'story', s.id, 'index.html')), s.id);
    const page = site.html('find/index.html');
    assert.match(page, /<form[^>]*id="find"[^>]*role="search"[^>]*\shidden>/, 'the form is hidden until the script can answer it');
    assert.match(site.text('find/index.html'), /Every story is also in the back issues, under the day it began\./);
    assert.ok(page.includes('href="/archive/#past"'));
  });
});

test('an edition says how much of its day has no words, and names none of it', () => {
  withSite(() => { onlyStories((m) => m.id.includes('dog-walks')); emptyPulse(); }, (site) => {
    sound(site, 'no words');
    const day = readdirSync(join(site.out, 'edition')).sort().at(-1);
    const ed = readJSON(join(site.out, 'data', 'edition', `${day}.json`));
    const blank = ed.scale.large.posts - ed.scale.worded.posts;
    assert.ok(blank > 3, `CONTROL: the fixture has large posts with no words (${blank})`);
    assert.match(site.text(`edition/${day}/index.html`), new RegExp(`${ed.scale.large.posts} posts gained a million views or more on this day: `));
    for (const b of ed.scale.sections.flatMap((s) => s.boxes).filter((x) => !x.story)) assert.deepEqual(Object.keys(b).sort(), ['desk', 'posts', 'views']);
  });
});

// ---- the two switches these tests and the designer use

test('--out builds into an empty folder or an earlier build and nowhere else', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mts-out-'));
  try {
    writeFileSync(join(dir, 'precious.txt'), 'not a site');
    const r = spawnSync('node', ['tools/build.mjs', '--demo', '--out', dir], { cwd: root, encoding: 'utf8' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /is not empty and is not an earlier build/);
    assert.equal(readFileSync(join(dir, 'precious.txt'), 'utf8'), 'not a site');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('--as-of builds the site as the record stood, and never into the folder that ships', () => {
  const at = '2026-10-08T12:30:00Z';
  const refused = spawnSync('node', ['tools/build.mjs', '--demo', '--as-of', at], { cwd: root, encoding: 'utf8' });
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /--as-of needs --out/);
  assert.notEqual(spawnSync('node', ['tools/build.mjs', '--demo', '--as-of', 'yesterday', '--out', join(tmpdir(), 'mts-never')], { cwd: root }).status, 0);
  withSite(() => {}, (site) => {
    sound(site, 'as of the morning');
    const asof = site.html('index.html').match(/id="asof" datetime="([^"]+)"/)[1];
    assert.ok(Date.parse(asof) <= Date.parse(at) && Date.parse(asof) > Date.parse(at) - HOUR, asof);
    for (const id of readdirSync(join(site.out, 'story'))) assert.ok(Date.parse(readJSON(join(demo, 'moments', `${id}.json`)).started_at) <= Date.parse(at), `${id} had begun`);
    assert.ok(readdirSync(join(site.out, 'story')).length < 17, 'CONTROL: some had not');
  }, ['--as-of', at]);
});
