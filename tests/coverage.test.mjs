// The days X was not read, and what the paper says about them (coverage in tools/lib/edition.mjs and period.mjs,
// the sentences in tools/lib/say.mjs, the pages in tools/build.mjs).
//
// Found on 23 December 2026: October was headed "23 of 23 days read" over two days with no reading at all, their
// front pages gave a story "0 views on the day" that nobody had measured, and every day that lost its evening said
// the views gained in it "count toward the next day", which on 11, 12 and 13 October and 17 November they did not.
//
// Expected behaviour:
//   - A day is read when X was read on it at least once. A period counts those days, and names the others.
//   - A figure nobody took is said to be missing. It is never printed as nought, ranked, or drawn as empty bars.
//   - What was gained in a stretch with no reading is said to count toward the next day only where it does: X was
//     read again on that day, and that day has an edition. Otherwise it is in no edition, and the page says that.
//   - A post measured from a reading more than a day old is not counted across it. Where what that left out comes to a
//     twentieth of the views the day prints, or more, its page says how much, whether or not there was a gap. (Until the
//     fourth review it was said only after a gap, and the front page for 20 December left out 68.5M beside a printed 653.6M
//     and said nothing.)
//   - A place in the paper is a place by views. A story whose views were not measured on a day has none on that day.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayBounds } from '../tools/lib/clock.mjs';
import { buildEdition, wasRead } from '../tools/lib/edition.mjs';
import { buildPeriod } from '../tools/lib/period.mjs';
import * as say from '../tools/lib/say.mjs';
import { plain } from '../tools/lib/typeset.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const T = (iso) => Date.parse(iso);
const num = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : String(n));
const none = { counted: { posts: 0, views: 0 }, uncounted: { posts: 0, views: 0 } };
const day = (d, o) => { const [start, end] = dayBounds(d); return say.dayRead({ start, end, last: null, next: null, onward: false, partial: false, ...o }); };

// ---- the sentences

test('a day with no reading says so once, with the readings either side, and that its views are in no edition', () => {
  const coverage = { runs: 0, to: '2026-10-13T04:00:00.000Z', gaps: [{ from: '2026-10-12T04:00:00.000Z', to: '2026-10-13T04:00:00.000Z', last_read: '2026-10-11T12:12:00.000Z' }], opening: none };
  assert.equal(day('2026-10-12', { coverage, last: T('2026-10-11T12:12:00Z'), next: T('2026-10-14T12:16:00Z') }),
    'X was not read on this day, so the views gained on it are in no edition. It was read last on Sun 11 Oct, 08:12 ET and next on Wed 14 Oct, 08:16 ET.');
  assert.equal(day('2026-10-12', { coverage, last: T('2026-10-11T12:12:00Z') }),
    'X was not read on this day, so the views gained on it are in no edition. It was last read on Sun 11 Oct, 08:12 ET.', 'and not again yet');
  assert.equal(day('2026-10-12', { coverage, last: T('2026-10-11T12:12:00Z'), partial: true }), 'X has not been read since midnight. It was last read on Sun 11 Oct, 08:12 ET.');
  assert.equal(day('2026-10-12', { coverage: { ...coverage, gaps: [] }, partial: true }), 'X has not been read since midnight.', 'the first day of a record that opens with a run that was down');
});

test('a day that lost its evening sends its views to the next day only where they are counted there', () => {
  const coverage = (at) => ({ runs: 9, gaps: [{ from: at, to: '2026-10-12T04:00:00.000Z', last_read: at }], opening: none });
  const c = coverage('2026-10-11T12:12:00.000Z');
  const onward = day('2026-10-11', { coverage: c, next: T('2026-10-12T12:00:00Z'), onward: true });
  assert.equal(onward, 'X was not read from 08:12 ET to midnight. What a post gained between its last reading on this day and its first on the next counts toward the next day. A post written in between counts from when it was first read.');
  const lost = day('2026-10-11', { coverage: c, next: T('2026-10-14T12:16:00Z') });
  assert.equal(lost, 'X was not read from 08:12 ET to midnight, nor again until Wed 14 Oct, 08:16 ET. The views gained in the rest of this day are in no edition.');
  assert.ok(!/next day/.test(lost));
  assert.equal(day('2026-10-11', { coverage: c }), 'X was not read from 08:12 ET to midnight, nor since. The views gained in the rest of this day are in no edition yet.');
});

test('a day that opens unread says when X was last read before it, and what was counted from there', () => {
  const said = (last_read) => day('2026-11-20', { coverage: { runs: 9, gaps: [{ from: '2026-11-20T05:00:00.000Z', to: '2026-11-20T20:03:00.000Z', last_read }], opening: none } });
  assert.equal(said('2026-11-20T00:07:00.000Z'),
    'X was not read from midnight to 15:03 ET (the reading before was Thu 19 Nov, 19:07 ET). What posts gained from that reading to their first on this day is in the day\'s figures, drawn evenly across those hours.');
  assert.equal(said('2026-11-18T00:18:00.000Z'), 'X was not read from midnight to 15:03 ET (the reading before was Tue 17 Nov, 19:18 ET, more than a day earlier).');
  assert.equal(said(null), 'X was not read from midnight to 15:03 ET, where the record begins.');
});

test('a day says what its count left out once that is a twentieth of it, gap or no gap', () => {
  const left = (posts, views, of = 653.6e6) => say.leftOut({ coverage: { runs: 24, gaps: [], opening: { counted: { posts: 900, views: 108e6 }, uncounted: { posts, views } } }, views: of }, num);
  assert.equal(left(31, 68.5e6), '31 of the posts counted on this day had last been read more than a day before it began. The 68.5M views they gained from then to their first reading on the day are in no edition.');
  assert.equal(left(1, 60e6), 'One of the posts counted on this day had last been read more than a day before it began. The 60.0M views it gained from then to its first reading on the day are in no edition.');
  assert.equal(left(31, 32.6e6), '', 'under a twentieth it is not worth a line');
  assert.notEqual(left(31, 32.7e6), '');
  assert.equal(left(0, 0, 0), '', 'a day with nothing on it left nothing out');
  assert.equal(say.leftOut({ coverage: null, views: 1 }, num), '', 'and an edition that was not told about the readings claims nothing');
});

test('a stretch inside the day is counted in it, and a day read through says nothing', () => {
  assert.equal(day('2026-12-11', { coverage: { runs: 19, gaps: [{ from: '2026-12-11T11:11:47.000Z', to: '2026-12-11T17:09:00.000Z', last_read: '2026-12-11T11:11:47.000Z' }], opening: none } }),
    'X was not read from 06:11 ET to 12:09 ET. Views gained in that time are in the day\'s figures, drawn evenly across those hours.');
  assert.equal(day('2026-12-11', { coverage: { runs: 24, gaps: [], opening: none } }), '');
  assert.equal(day('2026-12-11', { coverage: null }), '', 'an edition that was not told about the readings claims nothing');
});

test('a period names the days that add nothing to it, with an edition or without one', () => {
  assert.equal(say.periodUnread([], { ref: T('2026-12-23T12:00:00Z') }), '');
  assert.equal(say.periodUnread(['2026-10-12', '2026-10-13'], { ref: T('2026-12-23T12:00:00Z') }), 'Mon 12 to Tue 13 Oct add nothing to these figures: X was read too little on those days, or not at all.');
  assert.equal(say.periodUnread(['2026-12-17', '2026-10-13', '2026-10-12', '2026-11-18', '2026-11-19'], { ref: T('2026-12-23T12:00:00Z') }), 'Mon 12 to Tue 13 Oct, Wed 18 to Thu 19 Nov and Thu 17 Dec add nothing to these figures: X was read too little on those days, or not at all.');
  assert.equal(say.periodUnread(['2026-12-17'], { ref: T('2026-12-23T12:00:00Z') }), 'Thu 17 Dec adds nothing to these figures: X was read too little on that day, or not at all.');
});

test('nothing is called the largest on a day nobody measured', () => {
  assert.equal(say.leadStanding({ passes: 0, last: null }, { read: false, stories: 4 }), 'The first written story to begin on this day');
  assert.equal(say.leadStanding(null, { read: false, stories: 1 }), 'The one written story that began on this day');
  assert.equal(say.leadStanding({ passes: 0, last: null }), 'The day\'s largest written story');
  assert.equal(say.quietSection({ posts: 0, views: 0, read: false }), '', 'nor is a section called quiet');
});

// ---- the figures

const M = 1e6;
const desks = { groups: [{ id: 'news', name: 'News' }], desks: [{ id: 'us', name: 'US', group: 'news' }] };
const paper = { news_sections: ['news'], briefing: 5, unreported: 5, watched: 8, section_items: 3, base_hours: 24, gap_hours: 3 };
const post = (id, created_at) => ({ id, created_at, desk: 'us', author: { handle: `h${id}` }, flags: [] });
const obs = (id, at, views) => ({ id, at, views, state: 'live' });
const edition = (d, o) => buildEdition({ day: d, desks, paper, moments: [], lines: {}, ledger: Object.fromEntries(o.posts.map((p) => [p.id, { result: 'ok' }])), ...o });

test('an edition says how much its posts gained before their first reading of the day, counted and not', () => {
  const posts = [post('1', '2026-11-10T12:00:00Z'), post('2', '2026-11-10T12:00:00Z'), post('3', '2026-11-12T23:00:00Z'), post('4', '2026-11-13T08:00:00Z')];
  const e = edition('2026-11-13', { posts,
    observations: [
      obs('1', '2026-11-12T22:00:00Z', 1 * M), obs('1', '2026-11-13T20:00:00Z', 3 * M), obs('1', '2026-11-13T21:00:00Z', 4 * M), // last read within the day before
      obs('2', '2026-11-11T22:00:00Z', 1 * M), obs('2', '2026-11-13T20:00:00Z', 8 * M), obs('2', '2026-11-13T21:00:00Z', 9 * M), // last read too long before
      obs('3', '2026-11-13T20:00:00Z', 5 * M), // never read before the day: nothing is known about it
      obs('4', '2026-11-13T20:00:00Z', 2 * M), // written on the day: counted from nought
    ],
    runs: ['2026-11-11T22:00:00Z', '2026-11-12T22:00:00Z', '2026-11-13T20:00:00Z', '2026-11-13T21:00:00Z'].map((at) => ({ at, status: 'ok' })) });
  assert.deepEqual(e.coverage.opening, { counted: { posts: 1, views: 2 * M }, uncounted: { posts: 1, views: 7 * M } });
  assert.equal(e.counts.views, 3 * M + 1 * M + 2 * M, 'and the day\'s count is what it was');
  assert.equal(wasRead(e), true);
  const down = edition('2026-11-13', { posts, observations: [], runs: [{ at: '2026-11-12T22:00:00Z', status: 'ok' }, { at: '2026-11-13T20:00:00Z', status: 'down' }] });
  assert.equal(wasRead(down), false, 'a run that was down read nothing');
  assert.equal(wasRead(edition('2026-11-13', { posts, observations: [] })), true, 'and with no runs handed in nothing is claimed');
});

test('a story none of whose posts could be measured says so, and is not one that gained nothing', () => {
  const posts = [post('1', '2026-11-12T23:00:00Z'), post('2', '2026-11-13T08:00:00Z'), post('3', '2026-11-12T23:00:00Z')];
  const story = (id, p, started_at) => ({ id, title: id, dek: '', standing: 'established', desks: ['us'], started_at, posts: [{ id: p, role: 'voice' }] });
  const e = edition('2026-11-13', { posts,
    moments: [story('once', '1', '2026-11-13T06:00:00Z'), story('written', '2', '2026-11-13T08:00:00Z'), story('still', '3', '2026-11-13T09:00:00Z'), story('unread', '4', '2026-11-13T10:00:00Z')],
    observations: [obs('1', '2026-11-13T20:00:00Z', 5 * M), obs('2', '2026-11-13T20:00:00Z', 2 * M), obs('3', '2026-11-13T20:00:00Z', 9), obs('3', '2026-11-13T21:00:00Z', 9)],
    runs: ['2026-11-13T20:00:00Z', '2026-11-13T21:00:00Z'].map((at) => ({ at, status: 'ok' })) });
  assert.deepEqual(Object.fromEntries(e.stories.map((s) => [s.id, [s.reach, s.measured]])), { once: [0, false], written: [2 * M, true], still: [0, true], unread: [0, false] });
  // a place is a place by views: the measured stand first, the one that gained nothing among them, and the rest have none
  assert.deepEqual(e.stories.map((s) => [s.id, s.rank]), [['written', 1], ['still', 2], ['once', null], ['unread', null]]);
});

test('a day that ended in an outage says so while the outage lasts, and a day in progress says where its figures stop', () => {
  const posts = [post('1', '2026-11-13T08:00:00Z')], observations = [obs('1', '2026-11-13T20:00:00Z', M)];
  const cover = (...downs) => edition('2026-11-13', { posts, observations, runs: [{ at: '2026-11-13T05:05:00Z', status: 'ok' }, { at: '2026-11-13T20:00:00Z', status: 'ok' }, ...downs.map((at) => ({ at, status: 'down' }))] }).coverage;
  assert.deepEqual(cover('2026-11-14T09:00:00Z').gaps.at(-1), { from: '2026-11-13T20:00:00.000Z', to: '2026-11-14T05:00:00.000Z', last_read: '2026-11-13T20:00:00.000Z' });
  const going = cover('2026-11-14T00:00:00Z');
  assert.match(day('2026-11-13', { coverage: going, by: T('2026-11-13T20:00:00Z'), partial: true }), / X has not been read since 15:00 ET, so the figures below stop there\.$/);
  assert.equal(cover().gaps.length, 1, 'CONTROL: with no later run nothing is known of the hours since');
});

test('a period counts the days X was read on, and no story leads or ranks on the others', () => {
  const ed = (d, runs, stories) => ({
    edition: { kind: 'day', day: d, label: d }, coverage: { runs, gaps: [] }, letter: null, sections: [],
    counts: { posts: 10, accounts: 1, desks: 1, stories: stories.length, views: runs ? 100 : 0 },
    stories: stories.map(([id, reach], i) => ({ id, title: id, dek: '', standing: 'established', desks: ['us'], sections: ['news'], began_day: d, started_at: `${d}T15:00:00Z`, reach, measured: runs > 0 && reach > 0, hours: Array(24).fill(0), posts: reach ? [{ id: '1' }] : [], rank: runs && reach ? i + 1 : null })),
  });
  const p = buildPeriod({ id: '2026-W42', first: '2026-10-09', last: '2026-12-20', editions: [ed('2026-10-12', 0, [['a', 0], ['b', 0]]), ed('2026-10-14', 16, [['b', 90], ['c', 10]]), ed('2026-10-15', 20, [['b', 5], ['d', 0]])] });
  assert.deepEqual([p.coverage.days, p.coverage.of], [2, 7]);
  assert.deepEqual(p.coverage.missing, ['2026-10-13', '2026-10-16', '2026-10-17', '2026-10-18'], 'no edition');
  assert.deepEqual(p.coverage.unread, ['2026-10-12'], 'an edition, and no reading');
  assert.deepEqual(p.days.map((d) => d.read), [false, true, true]);
  const a = p.stories.find((s) => s.id === 'a'), b = p.stories.find((s) => s.id === 'b');
  assert.deepEqual([a.led, a.best, a.days], [0, null, 1], 'first on a day nobody measured is not a lead');
  assert.deepEqual([b.led, b.best, b.days], [2, 1, 3]);
  const d = p.stories.find((s) => s.id === 'd');
  assert.deepEqual([d.led, d.best, d.days], [0, null, 1], 'nor is a place given on a day that was read and the story was not');
});

// ---- the pages of the real record

// A count that ends in 1, 2 or 3 takes st, nd or rd, unless it ends in 11, 12 or 13: 21st, and 111th.
const misordered = (t) => /(?<!1)[123]th\b/.test(t);

test('the check on ordinals passes every right one, past a hundred too, and stops every wrong one', () => {
  for (const t of ['1st', '4th', '11th', '12th', '13th', '101st', '110th', '111th', '112th', '113th', '1011th']) assert.ok(!misordered(`${t} in the paper`), t);
  for (const t of ['1th', '2th', '3th', '21th', '22th', '23th', '101th', '121th']) assert.ok(misordered(`${t} in the paper`), `CONTROL: ${t}`);
});

test('the real record: the unread days of October and November, on every page that speaks of them', () => {
  const out = mkdtempSync(join(tmpdir(), 'mts-coverage-'));
  try {
    execFileSync('node', ['tools/build.mjs', '--out', out], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] });
    const html = (f) => plain(readFileSync(join(out, f, 'index.html'), 'utf8'));
    const text = (f) => html(f).replace(/<head>[\s\S]*?<\/head>/, ' ').replace(/<[^>]*>/g, ' ').replace(/&#39;/g, '\'').replace(/\s+/g, ' ');
    const json = (f) => JSON.parse(readFileSync(join(out, 'data', f), 'utf8'));

    assert.match(text('month/2026-10'), /21 of 23 days read/);
    assert.match(text('week/2026-W42'), /5 of 7 days read/);
    for (const f of ['month/2026-10', 'week/2026-W42', 'year/2026']) assert.match(text(f), /Mon 12 to Tue 13 Oct\b[^.]* adds? nothing to these figures/, f);
    for (const id of readdirSync(join(out, 'data', 'period')).map((f) => f.replace('.json', ''))) {
      const p = json(`period/${id}.json`), days = readdirSync(join(out, 'data', 'edition')).map((f) => json(`edition/${f}`)).filter((e) => e.edition.day >= p.period.start && e.edition.day <= p.period.through);
      const read = days.filter((e) => e.coverage.runs > 0).length;
      assert.equal(p.coverage.days, read, id);
      assert.ok(text(`${p.period.kind}/${id}`).includes(`${read} of ${p.coverage.of} day`), `${id} is headed with the days that were read`);
      assert.equal(p.coverage.of, days.length + p.coverage.missing.length, id);
    }

    for (const d of ['2026-10-12', '2026-10-13']) {
      const t = text(`edition/${d}`), main = t.slice(t.indexOf('by Eastern time'), t.indexOf('A week of front pages'));
      assert.equal((main.match(/X was not read/g) ?? []).length, 1, `${d} says it once`);
      assert.match(main, /are in no edition/);
      assert.match(main, /not measured/);
      assert.ok(!/\b0 (views|posts|times)|\b0%|largest|next day|ranked/i.test(main), `${d}: ${main.match(/.{30}(\b0 (views|posts|times)|\b0%|largest|next day|ranked).{20}/i)?.[0]}`);
      assert.ok(!html(`edition/${d}`).includes('class="hbars"'), `${d} draws no bars nobody measured`);
    }
    // what each gap did, day by day
    const note = (d) => text(`edition/${d}`).match(/X was not read [\s\S]*?(?= The editor| [A-Z][a-z]+ · )/)?.[0] ?? '';
    for (const d of ['2026-10-11', '2026-11-17']) { assert.match(note(d), /nor again until .*The views gained in the rest of this day are in no edition\./, d); assert.ok(!/next day/.test(note(d)), d); }
    for (const d of ['2026-11-05', '2026-11-26']) assert.match(note(d), /counts toward the next day/, d);
    for (const d of ['2026-10-14', '2026-11-20', '2026-12-18']) assert.match(note(d), /^X was not read from midnight to .* more than a day earlier|^X was not read from midnight to .*What posts gained from that reading/, d);

    // what a day's count left out is said under that count, on every day it is a twentieth of it and on no other
    const loud = [];
    for (const f of readdirSync(join(out, 'data', 'edition'))) {
      const e = json(`edition/${f}`), d = e.edition.day, left = e.coverage.opening.uncounted.views, t = text(`edition/${d}`);
      const says = /gained them .{0,260} had last been read more than a day before it began\. The [\d.]+M views (they|it) gained from then to (their|its) first reading on the day are in no edition\./.test(t);
      assert.equal(says, left > 0 && left >= e.counts.views / 20, `${d}: ${left} of ${e.counts.views}`);
      if (says && !e.coverage.gaps.length) loud.push(d);
    }
    for (const d of ['2026-10-16', '2026-11-10', '2026-12-13', '2026-12-19', '2026-12-20']) assert.ok(loud.includes(d), `${d} was read all day and says what it left out`);
    const front = html('').match(/class="dl-day"><time datetime="([\d-]+)"/)[1], said = (t) => t.match(/The [\d.]+M views (?:they|it) gained from then/)?.[0];
    assert.equal(said(text('')), said(text(`edition/${front}`)), 'and the front page says what its day does');

    // Nowhere is a figure nobody took printed as nought: not on a story's page, in a list of days or in the search.
    // Nor is a place by views given to it.
    for (const f of readdirSync(join(out, 'data', 'edition'))) {
      const e = json(`edition/${f}`);
      for (const s of e.stories.filter((x) => !x.measured)) {
        const line = html(`story/${s.id}`).match(new RegExp(`<li><a href="/edition/${e.edition.day}/">[\\s\\S]*?</li>`))[0];
        assert.match(line, e.coverage.runs ? /<\/a>: views not measured</ : /<\/a>: X was not read</, `${s.id} on ${e.edition.day}: ${line}`);
        assert.equal(s.rank, null);
      }
    }
    // a week's hours: a day nobody measured has the words in place of its row, and no hour with nothing in it is shaded
    const rows = (id) => html(`week/${id}`).match(/class="wk-grid"[\s\S]*?<\/div>/)[0].split('class="wk-day"').slice(1).map((r) => r.match(/class="wk-none">([^<]*)/)?.[1] ?? (r.match(/<i/g) ?? []).length);
    assert.deepEqual(rows('2026-W42'), ['Not measured', 'Not measured', 24, 24, 24, 24, 24]);
    assert.deepEqual(rows('2026-W47'), [24, 24, 'Not measured', 'Not measured', 24, 24, 24]);
    assert.deepEqual(rows('2026-W41').slice(0, 5), [...Array(4).fill('Before the record began'), 24]);
    // The days X was not read at all, from the record itself: a story filed later under such a day gives it an edition.
    const unread = readdirSync(join(out, 'data', 'edition')).map((f) => json(`edition/${f}`)).filter((e) => e.coverage.runs === 0).map((e) => e.edition.day);
    for (const d of ['2026-10-12', '2026-10-13']) assert.ok(unread.includes(d), d);
    const unmeasured = html('archive').split('<tr').filter((r) => />not measured</.test(r)).map((r) => r.match(/\/edition\/([\d-]+)\//)?.[1]);
    assert.deepEqual(unmeasured.sort(), unread.sort(), 'the archive says so of those days and of no other');
    assert.ok(json('find.json').days.filter((d) => ['2026-10-12', '2026-10-13'].includes(d.day)).every((d) => !('views' in d)));
    assert.ok(existsSync(join(out, 'edition', '2026-10-12', 'index.html')), 'no address has gone');
    for (const f of readdirSync(out, { recursive: true }).filter((x) => x.endsWith('index.html'))) assert.ok(!misordered(readFileSync(join(out, f), 'utf8')), `${f} counts 21st, 22nd, 23rd`);
  } finally { rmSync(out, { recursive: true, force: true }); }
});
