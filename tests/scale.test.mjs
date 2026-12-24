// The day to scale: the edition's own account of how much of a day has words, and the arithmetic that sets it
// out as a page where area is views (tools/lib/scale.mjs). A box with words is a story or a post the editor
// described; a box without is a number and a desk, and carries nothing that would name the post.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEdition } from '../tools/lib/edition.mjs';
import { hasWords, layoutDay, miniature, scaleOf } from '../tools/lib/scale.mjs';
import { linesBetween, linesEver } from '../tools/lib/pulse-history.mjs';
import { dayBounds } from '../tools/lib/clock.mjs';

const M = 1e6;
const DAY = '2026-11-13';
const desks = {
  groups: [{ id: 'news', name: 'News' }, { id: 'money', name: 'Money' }, { id: 'online', name: 'Life online' }],
  desks: [{ id: 'politics', name: 'Politics', group: 'news' }, { id: 'markets', name: 'Markets', group: 'money' }, { id: 'internet', name: 'The internet', group: 'online' }],
};
const paper = { news_sections: ['news', 'money'], briefing: 5, unreported: 5, watched: 8, section_items: 3, never_shown: ['private_individual', 'minor', 'nsfw', 'graphic'] };
// id, desk, handle, views, flags
const POSTS = [
  ['a1', 'politics', 'ann', 6 * M], ['a2', 'politics', 'bob', 2 * M], ['a3', 'internet', 'cat', 1.5 * M], ['a4', 'politics', 'dan', 0.3 * M],
  ['b1', 'politics', 'eve', 5 * M], ['b2', 'politics', 'eve', 3 * M],
  ['c1', 'internet', 'SECRET_HANDLE', 9 * M], ['c2', 'internet', 'gus', 0.4 * M], ['c3', 'internet', 'hal', 0.6 * M],
  ['d1', 'markets', 'ivy', 0.2 * M],
  ['x1', 'internet', 'kid', 20 * M, ['minor']],
];
function record() {
  return {
    day: DAY, desks, paper,
    posts: POSTS.map(([id, desk, handle, , flags = []]) => ({ id, desk, created_at: '2026-11-13T15:00:00.000Z', author: { handle }, flags, text: 'THE WORDS OF THE POST' })),
    observations: POSTS.map(([id, , , views]) => ({ id, at: '2026-11-14T03:00:00Z', views, state: 'live' })),
    ledger: Object.fromEntries(POSTS.map(([id]) => [id, { result: 'ok' }])),
    moments: [{ id: '2026-11-13-alpha', title: 'Alpha', dek: 'x', standing: 'developing', desks: ['politics'], started_at: '2026-11-13T15:30:00Z', posts: ['a1', 'a2', 'a3', 'a4'].map((id) => ({ id, role: 'voice' })) }],
    lines: { b1: { desk: 'politics', line: 'A line about b1.' }, b2: { desk: 'politics', line: 'A line about b2.' } },
    letter: null,
  };
}
const sec = (s, id) => s.sections.find((x) => x.id === id);

test('every view of the day is on the page once: the boxes and the block under each section add up to it', () => {
  const e = buildEdition(record());
  const s = e.scale;
  assert.equal(s.least, 1 * M);
  assert.equal(s.views, e.counts.views);
  assert.deepEqual(s.sections.map((x) => x.id), e.sections.map((x) => x.id), 'the six sections, in the paper\'s order');
  for (const x of s.sections) {
    const mine = e.sections.find((y) => y.id === x.id);
    assert.equal(x.boxes.reduce((n, b) => n + b.views, 0) + x.rest.views, mine.views, `${x.id}: its boxes and its block are its views`);
    assert.equal(x.views, mine.views);
    assert.deepEqual(x.boxes.map((b) => b.views), x.boxes.map((b) => b.views).sort((a, b) => b - a), 'largest first');
  }
  assert.equal(s.sections.reduce((n, x) => n + x.views, 0), s.views);
});

test('a story is one box in a section, as large as all its posts there, and its words are set once', () => {
  const s = buildEdition(record()).scale;
  const alpha = sec(s, 'news').boxes.find((b) => b.story === '2026-11-13-alpha');
  assert.deepEqual(alpha, { views: 8300000, posts: 3, desk: 'politics', story: '2026-11-13-alpha', first: true }, 'six, two and a third of a million');
  const other = sec(s, 'online').boxes.find((b) => b.story === '2026-11-13-alpha');
  assert.deepEqual(other, { views: 1.5 * M, posts: 1, desk: 'internet', story: '2026-11-13-alpha', first: false }, 'its post on another section\'s desk stands there, marked as the second place');
});

test('a described post carries the editor\'s line, and each one is its own box, one account or not', () => {
  const boxes = sec(buildEdition(record()).scale, 'news').boxes;
  assert.deepEqual(boxes.filter((b) => b.line), [
    { views: 5 * M, posts: 1, desk: 'politics', post: 'b1', handle: 'eve', line: 'A line about b1.' },
    { views: 3 * M, posts: 1, desk: 'politics', post: 'b2', handle: 'eve', line: 'A line about b2.' },
  ]);
});

test('a post nobody described is a number and a desk, and nothing else about it is in the edition', () => {
  const e = buildEdition(record());
  assert.deepEqual(sec(e.scale, 'online').boxes[0], { views: 9 * M, posts: 1, desk: 'internet' });
  const text = JSON.stringify(e);
  for (const hidden of ['SECRET_HANDLE', '"c1"', 'THE WORDS OF THE POST']) assert.ok(!text.includes(hidden), hidden);
  assert.deepEqual(sec(e.scale, 'online').rest, { posts: 2, views: 1 * M }, 'two posts under a million');
  assert.deepEqual(sec(e.scale, 'money'), { id: 'money', name: 'Money', views: 200000, share: 200000 / (28 * M), boxes: [], rest: { posts: 1, views: 200000 } });
  assert.ok(!text.includes('"x1"') && e.scale.views === 28 * M, 'a flagged post is left out of the page and of its sum');
});

test('the day says how many posts gained a million, how many of them have words, and how much of everything has', () => {
  const s = buildEdition(record()).scale;
  assert.deepEqual(s.large, { posts: 6, views: 26.5 * M });
  assert.deepEqual(s.worded, { posts: 5, views: 17.5 * M, later: 0 });
  assert.equal(s.worded_views, 17.8 * M, 'with the small post of the story, which has words too');
});

// The page says of a blank box that nobody here has written a word about it. An edition's own words are the editor's
// lines from 36 hours before the day to its end, so that was false of 370 boxes in 71 editions: a post described the
// next morning, or longer before, was drawn blank.
test('no blank box is a post the editor has ever described or a story has ever told: the whole history, not the day\'s', () => {
  const [start, end] = dayBounds(DAY), HOUR = 3600000;
  const it = (id, line = `A line about ${id}.`, desk = 'politics') => ({ id, desk, line });
  const history = [
    { t: start - 90 * HOUR, items: [it('c1', 'Written days before.', 'internet')] },
    { t: start + 9 * HOUR, items: [it('b1')] },
    { t: end + 7 * HOUR, items: [it('b1', 'Changed the next day.'), it('b2', 'Written the next morning.', 'markets')] },
    { t: end + 9 * HOUR, items: [it('b2', 'Written the next morning, and mended.', 'markets')] },
  ];
  const r = { ...record(), lines: linesBetween(history, start, end), written: linesEver(history) };
  r.posts.push({ id: 'e1', desk: 'internet', created_at: '2026-11-13T15:00:00.000Z', author: { handle: 'fay' }, flags: [] }, { id: 'e2', desk: 'internet', created_at: '2026-11-13T15:00:00.000Z', author: { handle: 'gil' }, flags: [] });
  for (const id of ['e1', 'e2']) { r.observations.push({ id, at: '2026-11-14T03:00:00Z', views: 2 * M, state: 'live' }); r.ledger[id] = { result: 'ok' }; }
  r.moments.push({ id: '2026-11-15-later', title: 'A headline from a later day', dek: 'x', standing: 'developing', desks: ['internet'], started_at: '2026-11-15T15:30:00Z', posts: [{ id: 'e1', role: 'origin' }] });
  const e = buildEdition(r);
  const boxes = e.scale.sections.flatMap((s) => s.boxes);
  const box = (views, desk) => boxes.find((b) => b.views === views && b.desk === desk && !b.story);
  assert.deepEqual(box(5 * M, 'politics'), { views: 5 * M, posts: 1, desk: 'politics', post: 'b1', handle: 'eve', line: 'A line about b1.' }, 'a line the post had on the day stands as it was');
  assert.deepEqual(box(3 * M, 'politics'), { views: 3 * M, posts: 1, desk: 'politics', post: 'b2', handle: 'eve', line: 'Written the next morning, and mended.', day: '2026-11-14' }, 'one it was given later has the day it was given, and stays on its own desk');
  assert.deepEqual(box(9 * M, 'internet'), { views: 9 * M, posts: 1, desk: 'internet', post: 'c1', handle: 'SECRET_HANDLE', line: 'Written days before.' }, 'one from long before is simply a line');
  assert.deepEqual(boxes.find((b) => b.told), { views: 2 * M, posts: 1, desk: 'internet', told: '2026-11-15-later', day: '2026-11-15' }, 'a story that began later is a name and a day');
  assert.ok(!JSON.stringify(e).includes('A headline from a later day'), 'and its headline is not in the edition');
  assert.equal(boxes.filter((b) => !hasWords(b)).length, 1, 'CONTROL: the post nobody has written about is blank');
  assert.equal(e.scale.worded.later, 2);
  // Nothing the page ranks or counts has moved for it.
  const plain = buildEdition({ ...r, written: {} });
  for (const k of ['counts', 'stories', 'unreported', 'watched', 'sections', 'lead']) assert.deepEqual(e[k], plain[k], k);
});

test('a day with nothing on it is an empty page and not a failure', () => {
  const s = scaleOf({ posts: [], stories: [], lines: {}, groups: desks.groups });
  assert.equal(s.views, 0);
  assert.deepEqual(s.sections.map((x) => [x.share, x.boxes.length]), [[0, 0], [0, 0], [0, 0]]);
  assert.deepEqual(layoutDay(s, { width: 1280, height: 1400 }).columns.map((c) => c.boxes.length), [0, 0, 0]);
});

// ---- the arithmetic of the page

const area = (r) => r.w * r.h;
const inside = (r, W, H) => r.x >= -1e-6 && r.y >= -1e-6 && r.x + r.w <= W + 1e-6 && r.y + r.h <= H + 1e-6;
const apart = (a, b) => a.x + a.w <= b.x + 1e-6 || b.x + b.w <= a.x + 1e-6 || a.y + a.h <= b.y + 1e-6 || b.y + b.h <= a.y + 1e-6;

test('area is views: every box on the page is as large as its views, to the pixel, and none overlaps another', () => {
  const s = buildEdition(record()).scale;
  for (const [width, height, by] of [[1280, 1400, 'columns'], [343, 2400, 'rows'], [240, 260, 'columns']]) {
    const page = layoutDay(s, { width, height, by });
    const per = (width * height) / s.views;
    const all = [];
    for (const c of page.columns) {
      assert.ok(inside(c, width, height));
      const mine = sec(s, c.id);
      assert.ok(Math.abs(area(c) - mine.views * per) < 1e-3, `${c.id} is as wide as its share`);
      for (const b of c.boxes) {
        assert.ok(Math.abs(area(b) - b.views * per) < 1e-3, `${b.views} views at ${width}`);
        assert.ok(inside(b, width, height), 'inside the page');
        all.push(b);
      }
      if (c.rest) { assert.ok(Math.abs(area(c.rest) - mine.rest.views * per) < 1e-3); all.push(c.rest); }
      if (by === 'columns' && c.rest && c.boxes.length) assert.ok(c.rest.y >= Math.max(...c.boxes.map((b) => b.y + b.h)) - 1e-6, 'the small posts stand at the foot of the column');
    }
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) assert.ok(apart(all[i], all[j]), `boxes ${i} and ${j} overlap at ${width}`);
    assert.ok(Math.abs(all.reduce((n, b) => n + area(b), 0) - width * height) < 1e-2, 'and the page is full');
  }
});

test('boxes are kept near square, so a large one has room for its words', () => {
  const boxes = Array.from({ length: 40 }, (_, i) => ({ views: 12 * M / (i + 1), posts: 1, desk: 'politics' }));
  const views = boxes.reduce((n, b) => n + b.views, 0);
  const s = { least: M, views, sections: [{ id: 'news', name: 'News', views, share: 1, boxes, rest: { posts: 0, views: 0 } }] };
  const c = layoutDay(s, { width: 400, height: 1400 }).columns[0];
  const ratio = (b) => Math.max(b.w / b.h, b.h / b.w);
  assert.ok(c.boxes.filter((b) => ratio(b) < 2.5).length >= 36, `few long slivers (${c.boxes.filter((b) => ratio(b) >= 2.5).length} of 40)`);
  assert.equal(c.rest, null, 'no block when nothing is under a million');
  assert.deepEqual(c.boxes.map((b) => b.views), boxes.map((b) => b.views), 'in the order given');
});

test('a small front page is the same page: the same boxes in three shapes, whole units, none lost', () => {
  const s = buildEdition(record()).scale;
  const m = miniature(s, { width: 160, height: 200 });
  const rects = (d) => [...d.matchAll(/M(\d+) (\d+)h(\d+)v(\d+)h-(\d+)z/g)].map((r) => r.slice(1, 5).map(Number));
  const boxes = s.sections.flatMap((x) => x.boxes);
  assert.equal(rects(m.ink).length, boxes.filter((b) => b.story || b.line).length, 'a box with words is printed');
  assert.equal(rects(m.blank).length, boxes.filter((b) => !b.story && !b.line).length, 'a box without is an outline');
  assert.equal(rects(m.rest).length, s.sections.filter((x) => x.rest.views).length);
  for (const [x, y, w, h] of [...rects(m.ink), ...rects(m.blank), ...rects(m.rest)]) assert.ok(x >= 0 && y >= 0 && w >= 1 && h >= 1 && x + w <= 160 && y + h <= 200, `${x} ${y} ${w} ${h}`);
  const area = (d) => rects(d).reduce((n, [, , w, h]) => n + w * h, 0);
  const inkViews = boxes.filter((b) => b.story || b.line).reduce((n, b) => n + b.views, 0);
  assert.ok(Math.abs(area(m.ink) / (160 * 200) - inkViews / s.views) < 0.04, 'the black is the share with words');
  assert.deepEqual(miniature({ views: 0, sections: s.sections.map((x) => ({ ...x, views: 0, boxes: [], rest: { posts: 0, views: 0 } })) }, { width: 160, height: 200 }), { ink: '', blank: '', rest: '' }, 'a day nobody read is a blank sheet');
});
