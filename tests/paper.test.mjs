// The paper: the front page is an edition (contract/PAPER.md), every day
// keeps its own, and every page wears the same head. Built from the demo fixture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { plain } from '../tools/lib/typeset.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const run = (...args) => execFileSync('node', args, { cwd: root, encoding: 'utf8' });
const read = (rel) => readFileSync(root + 'dist/' + rel, 'utf8');
const groups = JSON.parse(readFileSync(root + 'contract/desks.json', 'utf8')).groups;
const html = () => readdirSync(root + 'dist', { recursive: true }).filter((f) => f.endsWith('.html'));

function fresh() {
  run('tools/make-demo.mjs');
  return run('tools/build.mjs', '--demo');
}
function frontDay() {
  const m = read('index.html').match(/<section class="dateline"[^>]*>\s*<h2 class="dl-day"><time datetime="(\d{4}-\d\d-\d\d)">([^<]+)<\/time><\/h2>/);
  assert.ok(m, 'the front page says, as a heading, which day it covers');
  const days = readdirSync(root + 'dist/data/edition').map((f) => f.replace('.json', ''));
  assert.ok(days.includes(m[1]), `${m[1]} is one of the editions`);
  return m[1];
}

test('the front page is an edition: its lead, its briefing and its order are the edition\'s', () => {
  const out = fresh();
  assert.match(out, /built paper: \d+ editions, front page \d{4}-\d\d-\d\d/);
  const day = frontDay();
  assert.ok(day, 'the front page is one of the editions');
  const ed = JSON.parse(read(`data/edition/${day}.json`));
  const home = read('index.html');
  assert.ok(ed.lead, 'CONTROL: the demo edition has a lead');
  assert.match(home, new RegExp(`<h2 class="lead-h"><a href="/story/${ed.lead}/">`), 'the lead is the edition\'s');
  const brief = [...home.split('id="brief-h"')[1].split('</section>')[0].matchAll(/<li><a href="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(brief, ed.briefing.map((id, i) => (i ? `/story/${id}/` : '#lead')), 'the day in sixty seconds is the briefing, in order');
  assert.equal((home.match(/<h1[\s>]/g) ?? []).length, 1, 'one h1: the nameplate');
  assert.match(home, /<h1 class="plate">/);
  assert.equal(read(`edition/${day}/index.html`).includes(`href="/story/${ed.lead}/"`), true, 'the day keeps its own front page');
  for (const e of readdirSync(root + 'dist/data/edition')) assert.ok(existsSync(`${root}dist/edition/${e.replace('.json', '')}/index.html`), `${e} has a page`);
});

// Found on 4 December 2026: "Today so far" was the day's ranking cut to three, and at noon all three had begun
// the day before. Yesterday's stories have had all morning to gain views; today's have had an hour or two.
test('today so far is a dated box of its own: what began today apart from what is still moving', () => {
  fresh();
  const home = read('index.html');
  const days = readdirSync(root + 'dist/data/edition').map((f) => f.replace('.json', '')).sort();
  const today = days.at(-1);
  assert.notEqual(today, frontDay(), 'CONTROL: the front page is an earlier, complete day');
  const ed = JSON.parse(read(`data/edition/${today}.json`));
  const box = home.match(/<section class="today"[\s\S]*?<\/section>/);
  assert.ok(box, 'the front page has the box');
  assert.ok(home.indexOf('class="today"') < home.indexOf('class="dateline"'), 'above the edition and its date, not inside it');
  assert.match(box[0], new RegExp(`<h2 id="today-h">Today so far</h2><span class="today-when"><time datetime="${today}">[^<]+</time>, midnight to <time datetime="[^"]+Z">\\d\\d:\\d\\d ET</time>`), 'it names its day and the hour it runs to');
  assert.ok(box[0].indexOf('</summary>') < box[0].indexOf('Began today'), 'one line until it is opened');
  assert.ok(!/began-earlier/.test(box[0].split('</summary>')[0]), 'and that line never carries a story from an earlier day');
  const [, began, still] = box[0].match(/<h3 class="lab">Began today<\/h3>([\s\S]*?)<h3 class="lab">Still moving from earlier<\/h3>([\s\S]*?)<h3 class="lab">Largest post written today<\/h3>/);
  const ids = (html) => [...html.matchAll(/href="\/story\/([^/]+)\/"/g)].map((m) => m[1]);
  const fresh_ = ed.stories.filter((s) => s.began_day === today).map((s) => s.id);
  const moving = ed.stories.filter((s) => s.began_day !== today && s.reach > 0).map((s) => s.id);
  assert.ok(fresh_.length > 0 && moving.length > 0, 'CONTROL: the fixture has both kinds');
  assert.deepEqual(ids(began), fresh_.slice(0, 4), 'began today: only stories that began today, largest first');
  assert.deepEqual(ids(still), moving.slice(0, 3), 'still moving: only stories from an earlier day');
  assert.ok(!began.includes('began-earlier') && (still.match(/began-earlier/g) ?? []).length === ids(still).length, 'and each of those says, marked, the day it began');
  assert.ok(!read(`edition/${today}/index.html`).includes('class="today"') && !read(`edition/${frontDay()}/index.html`).includes('class="today"'), 'a day\'s own page carries no such box');
});

test('every page wears the same head: the nameplate, the motto, the sections, the as-of time', () => {
  fresh();
  const pinned = JSON.parse(readFileSync(root + 'site.json', 'utf8')).pinned.text;
  for (const f of html()) {
    const page = read(f);
    assert.match(page, /class="plate-name">Monitoring the Situation</, `${f} has the nameplate`);
    assert.ok(page.includes(pinned), `${f} carries the pinned post as its motto`);
    for (const g of groups) assert.ok(page.includes(`href="/section/${g.id}/"`), `${f} links the ${g.name} section`);
    for (const href of ['/', '/newsletter/', '/pulse/', '/archive/', '/about/']) assert.ok(page.includes(`href="${href}"`), `${f} links ${href}`);
    assert.match(page, /<nav class="mode" aria-label="Read it as"><a href="\/"[^>]*>The Paper<\/a><a href="\/pulse\/"[^>]*>Internet Pulse<\/a><a href="\/newsletter\/"[^>]*>The Newsletter<\/a><\/nav>/, `${f} has the switch: the Paper, Internet Pulse, the Newsletter`);
    assert.ok(!/>The Wire</.test(page), `${f} no longer names the old wire`);
    assert.match(page, /<time id="asof" datetime="[^"]+Z">/, `${f} says when the record was read`);
    assert.ok(!page.includes(String.fromCharCode(0x2014)), `${f} has no em dash`);
    assert.ok(!/<script(?![^>]*src="\/app\.js")/.test(page), `${f}: the only script is the page script`);
  }
  assert.match(read('section/news/index.html'), /<a href="\/section\/news\/" aria-current="page">/, 'a section page marks itself in the bar');
});

test('six section pages, each with its desks and its share of the day', () => {
  fresh();
  const desks = JSON.parse(readFileSync(root + 'contract/desks.json', 'utf8')).desks;
  for (const g of groups) {
    const page = read(`section/${g.id}/index.html`);
    for (const d of desks.filter((x) => x.group === g.id)) assert.ok(page.includes(`href="/desk/${d.id}/"`), `${g.id} links its desk ${d.id}`);
    assert.match(page, /Share of the day/);
  }
});

// contract/PAPER.md, "The data": a row for each field, or a field named in the row of the one that holds it. Whoever
// writes from an edition reads that and not the code, so a field that is published and not described is a fault.
test('the contract describes every field of an edition and of a period', () => {
  fresh();
  const contract = readFileSync(root + 'contract/PAPER.md', 'utf8'), names = (t) => [...t.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  for (const [kind, title] of [['edition', 'An edition'], ['period', 'A period']]) {
    const part = contract.split(`### ${title}: `)[1]?.split('\n#')[0] ?? '';
    const rows = new Map([...part.matchAll(/^\| (.+?) \| (.+) \|$/gm)].flatMap((m) => names(m[1]).map((n) => [n, new Set(names(m[2]))])));
    const missing = new Set();
    const walk = (value, path) => {
      if (Array.isArray(value)) { for (const x of value) walk(x, path); return; }
      if (value === null || typeof value !== 'object' || path === 'letter') return;
      for (const [key, x] of Object.entries(value)) {
        const at = path ? `${path}.${key}` : key;
        if (!rows.has(at) && !rows.get(path)?.has(key)) missing.add(at);
        walk(x, at);
      }
    };
    for (const file of readdirSync(root + 'dist/data/' + kind)) walk(JSON.parse(read(`data/${kind}/${file}`)), '');
    assert.deepEqual([...missing], [], `fields of ${kind === 'edition' ? 'an' : 'a'} ${kind} that contract/PAPER.md does not describe`);
  }
});

const pad = (t, n) => t + ' More words in the same plain voice.'.repeat(n);
// A letter for the demo's front day, citing its two largest stories (contract/NEWSLETTER.md).
function writeLetter(day, change = () => {}) {
  const ed = JSON.parse(read(`data/edition/${day}.json`));
  const [a, b] = ed.stories;
  assert.ok(a && b, 'CONTROL: the demo edition has two stories to cite');
  const letter = {
    schema: 'mts.letter/1', date: day, published: '2026-10-08', model: 'Demo Model',
    subject: 'What the invented day adds up to', summary: 'A test of the page, written by the test; nothing in it is true of any real day.',
    lead: { desk: a.desks[0], head: 'The lead', text: [pad('The largest story drew {reach} views on the day.', 20)], cites: ['first'] },
    notes: [
      { desk: 'tech', head: 'A note', text: pad('The second story moved too.', 6), cites: ['second'] },
      { desk: 'music', head: 'Another note', text: pad('And the first again, from elsewhere.', 6), cites: ['first'] },
    ],
    read: { text: [pad('What the day adds up to, in one call.', 8)], cites: ['first'] },
    sources: { first: { story: a.id }, second: { story: b.id } },
    figures: { reach: { value: '1.2M', of: 'views on the day', source: 'first' } },
  };
  if (letter.lead.desk === 'tech' || letter.lead.desk === 'music') letter.lead.desk = 'politics';
  change(letter);
  mkdirSync(root + 'fixtures/demo/newsletter', { recursive: true });
  writeFileSync(`${root}fixtures/demo/newsletter/${day}.json`, JSON.stringify(letter));
  return { ed, a, b };
}

test('the day\'s letter is a page of the Newsletter, with Harvard references, and the Paper prints its read', () => {
  fresh();
  const day = frontDay();
  const { a, b } = writeLetter(day);
  const out = run('tools/build.mjs', '--demo');
  assert.match(out, /1 with a letter/);
  const letter = read(`newsletter/${day}/index.html`);
  assert.match(letter, /<p class="l-dear">Dear reader,<\/p>/);
  assert.match(letter, /<p class="l-sig">Soochiebot<\/p>/, 'it is signed');
  assert.match(letter, /<a href="\/newsletter\/"[^>]*aria-current="page">The Newsletter<\/a>/, 'the switch shows where the reader is');
  // Harvard: one author twice in one year takes a and b, in the order of the list; the text cites by them.
  const refs = [...letter.matchAll(/<li id="ref-(\w+)">Monitoring the Situation \(\d{4}([ab])\) <i>([^<]+)<\/i>\. Available at: <a href="https:\/\/situation\.seansooch\.dev\/story\/([^/]+)\/">/g)];
  assert.equal(refs.length, 2, 'both stories are in the reference list');
  assert.deepEqual(refs.map((m) => m[2]), ['a', 'b']);
  assert.deepEqual(refs.map((m) => m[4]).sort(), [a.id, b.id].sort());
  assert.match(plain(letter), /\(Accessed: 8 October 2026\)/, 'accessed on the day it was published');
  assert.match(letter, /<span class="cite">\(<a href="#ref-first">Monitoring the Situation, \d{4}[ab]<\/a>\)<\/span>/, 'the text cites by author and year');
  assert.match(letter, /<b class="fig">1\.2M<\/b>/, 'a figure is set in its place');
  const band = read(`edition/${day}/index.html`).split('id="newsletter"')[1].split('</section>')[0];
  assert.ok(band.includes('What the invented day adds up to') && band.includes(`href="/newsletter/${day}/"`), 'the Paper prints the read and links the letter');
  assert.ok(read('newsletter/index.html').includes('What the invented day adds up to'), 'the Newsletter opens on the latest letter');
  run('tools/make-demo.mjs');
});

// Found on 23 December 2026: the pages of a day and of a letter had no main heading, so a reader who moves by
// headings met a page with no name. The parts under it are one step down, never two.
test('every page has one main heading: the day on an edition, the subject on a letter', () => {
  fresh();
  const text = (t) => plain(t.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  const heads = (rel) => [...read(rel).matchAll(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/g)].map((m) => ({ level: Number(m[1]), text: text(m[2]) }));
  const main = (rel) => heads(rel).filter((h) => h.level === 1).map((h) => h.text);
  assert.deepEqual(main('newsletter/index.html'), ['The first letter has not been written.'], 'a Newsletter with no letter yet has one too');
  const day = frontDay();
  writeLetter(day);
  run('tools/build.mjs', '--demo');
  for (const f of html()) assert.equal(main(f).length, 1, `${f} has ${main(f).length} main headings`);
  assert.deepEqual(main(`edition/${day}/index.html`), [JSON.parse(read(`data/edition/${day}.json`)).edition.label.replace(',', '')], 'an edition is named by its day');
  for (const f of ['newsletter/index.html', `newsletter/${day}/index.html`]) {
    assert.deepEqual(main(f), ['Re: What the invented day adds up to'], `${f} is named by its letter`);
    const hs = heads(f);
    hs.forEach((h, i) => assert.ok(!i || h.level <= hs[i - 1].level + 1, `${f}: "${h.text}" skips a level`));
  }
  run('tools/make-demo.mjs');
});

test('a letter that breaks a rule stops the build and says why', () => {
  fresh();
  const day = frontDay();
  writeLetter(day, (l) => l.read.text.push('It drew 22.6M views.'));
  const r = spawnSync('node', ['tools/build.mjs', '--demo'], { cwd: root, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, new RegExp(`newsletter/${day}\\.json does not meet contract/NEWSLETTER\\.md: .*22\\.6M`));
  run('tools/make-demo.mjs');
});

test('a day without a letter says so, and the Newsletter says when there is none yet', () => {
  fresh();
  assert.match(read('index.html'), /No letter for this day\./);
  assert.match(read('newsletter/index.html'), /The first letter has not been written\./);
  assert.ok(!existsSync(root + 'dist/opinion/index.html'), 'the opinion page is gone');
});
