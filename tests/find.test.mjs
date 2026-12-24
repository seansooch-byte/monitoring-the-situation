// Find a story: the index the build writes and the matching the page runs (tools/lib/find.mjs). The matching is
// one file with no imports, tested here and shipped as it is to the reader's browser as /find.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { asks, find, findIndex, fold, noEdition } from '../tools/lib/find.mjs';

const story = (id, title, dek, o = {}) => ({ id, title, dek, desks: ['world'], standing: 'established', started: Date.parse(`${id.slice(0, 10)}T17:00:00Z`), views: 1e6, what: [], why: '', ...o });
const input = {
  stories: [
    story('2026-11-30-spain', 'Sánchez resigns as party leader', 'The Socialists lost the election the day before.', { views: 9e6, what: ['The count stands at 99.99%. Feijóo spoke in Madrid.'] }),
    story('2026-11-29-vote', 'Spain votes in a general election', 'Turnout was 79.52%.', { views: 4e6 }),
    story('2026-12-04-jet', 'A US F-16 goes down near Hormuz', 'Two accounts conflict.', { desks: ['defense'], what: ['CENTCOM said the jet was hit by another aircraft.'], why: 'Iran\'s claim came first.' }),
    story('2026-12-11-shooting', 'Shooting at a Milwaukee center', 'Police are investigating.', { desks: ['justice'], standing: 'developing', views: null }),
  ],
  days: [{ day: '2026-11-30', lead: 'Sánchez resigns as party leader', views: 7e8 }],
  letters: [{ day: '2026-11-30', subject: 'Spain counts to the last ballot', summary: 'A party leader goes.' }],
  desks: { world: 'World', defense: 'Defense', justice: 'Crime and courts' },
};
const index = () => JSON.parse(JSON.stringify(findIndex(input))); // as the browser gets it
const ids = (q, o) => find(index(), q, o).filter((r) => r.kind === 'story').map((r) => r.id);

test('words are matched whatever their accents, case and punctuation, and from their beginning', () => {
  assert.equal(fold('Sánchez’s  F-16, “now”'), 'sanchez s f 16 now');
  assert.deepEqual(ids('sanchez'), ['2026-11-30-spain']);
  assert.deepEqual(ids('SÁNCHEZ resig'), ['2026-11-30-spain'], 'a word half typed is found');
  assert.deepEqual(ids('f-16'), ['2026-12-04-jet']);
  assert.deepEqual(ids('rmuz'), [], 'the middle of a word is not a match');
});

test('every word asked for has to be there, small words excepted', () => {
  assert.deepEqual(ids('spain election'), ['2026-11-29-vote']);
  assert.deepEqual(ids('the shooting in milwaukee'), ['2026-12-11-shooting']);
  assert.deepEqual(ids('spain hormuz'), []);
  assert.deepEqual(ids(''), []);
  assert.deepEqual(ids('   the  '), [], 'only small words: nothing was asked');
  // and the page is told so, since "nothing on the record matches a" is not true
  for (const q of ['a', 'the', 'in the', ' ? ', '']) assert.equal(asks(q), false, q);
  for (const q of ['an', 'of'].map((w) => `${w} election`).concat('b', 'anthropic')) assert.equal(asks(q), true, q);
});

test('a story is found by its body too, below the ones whose title says it', () => {
  assert.deepEqual(ids('centcom'), ['2026-12-04-jet']);
  assert.deepEqual(ids('madrid'), ['2026-11-30-spain']);
  const more = { ...input, stories: [...input.stories, story('2026-12-01-other', 'Nothing much', 'A quiet day.', { views: 9e9, what: ['Spain is mentioned once.'] })] };
  assert.deepEqual(find(findIndex(more), 'spain').filter((r) => r.kind === 'story').map((r) => r.id), ['2026-11-29-vote', '2026-12-01-other'], 'the title counts for more than nine billion views');
});

test('a day, a desk and a standing are words like any other', () => {
  for (const q of ['30 november', '30 nov 2026', '2026-11-30', 'november 30']) assert.deepEqual(ids(q), ['2026-11-30-spain'], q);
  assert.deepEqual(ids('defense'), ['2026-12-04-jet']);
  assert.deepEqual(ids('crime developing'), ['2026-12-11-shooting']);
});

test('a date alone asks for that day: its front page first, and no story that only has the number in it', () => {
  const more = findIndex({ ...input, stories: [...input.stories, story('2026-11-29-list', 'A list of 30 names under 30', 'Printed in November.', { views: 9e9 })] });
  for (const q of ['30 november', 'November 30', '30 nov 2026', 'Monday 30 November 2026', '2026-11-30', '30th november']) assert.deepEqual(find(more, q).map((x) => x.href), ['/edition/2026-11-30/', '/story/2026-11-30-spain/', '/newsletter/2026-11-30/'], q);
  assert.deepEqual(find(more, '30 november 2025'), [], 'another year is another day');
  assert.deepEqual(find(more, '30 names').map((x) => x.id), ['2026-11-29-list'], 'CONTROL: a number is still a word');
  assert.deepEqual(find(more, '30 november names').map((x) => x.id), ['2026-11-29-list'], 'with another word beside it every word is matched as a word');
});

test('a day with no edition says why, and gives the stories that name the date', () => {
  const gta = story('2026-11-12-gta', 'The Grand Theft Auto VI trailer says the game arrives November 19', 'Shops open at midnight.', { views: 2e6 });
  const body = story('2026-11-14-vote', 'A vote is set', 'The chamber returns next week.', { views: 9e9, what: ['It meets on 19 Nov. at noon, and not on Nov. 20.'] });
  const old = story('2026-11-13-march', 'A march is remembered', 'It was held on November 19, 1977.', { views: 5e6 });
  const near = story('2026-11-15-list', '19 things for November', 'On November 1990 and 119 November.', { views: 9e9 });
  const more = findIndex({ ...input, stories: [...input.stories, gta, body, old, near], record: { from: '2026-10-09', to: '2026-12-21', gaps: [{ day: '2026-11-18', read: false }, { day: '2026-11-19', read: true }] } });
  for (const q of ['19 november', 'November 19', '19 nov', 'thursday 19th november']) {
    assert.equal(noEdition(more, q), 'There is no edition for 19 November 2026: X was read too little that day.', q);
    assert.deepEqual(find(more, q).map((x) => x.id), ['2026-11-13-march', '2026-11-12-gta', '2026-11-14-vote'], `${q}: a headline or a summary before a body, then the largest`);
  }
  for (const q of ['19 november 2026', '2026-11-19']) assert.deepEqual(find(more, q).map((x) => x.id), ['2026-11-12-gta', '2026-11-14-vote'], `${q}: not the one of 1977`);
  assert.equal(noEdition(more, '18 november'), 'There is no edition for 18 November 2026: X was not read that day.');
  assert.deepEqual(find(more, '18 november'), []);
  assert.equal(noEdition(more, '3 march'), 'There is no edition for 3 March: the record runs from 9 October 2026 to 21 December 2026.');
  assert.equal(noEdition(more, '30 november 2025'), 'There is no edition for 30 November 2025: the record runs from 9 October 2026 to 21 December 2026.');
  // and nothing is said of a day that has one, or of a question that is not a day
  for (const q of ['30 november', '2026-11-30', 'spain', '', '31 november', '19 november names']) assert.equal(noEdition(more, q), '', q);
  assert.equal(find(more, '30 november').some((x) => x.kind === 'day'), true);
  assert.equal(noEdition(index(), '19 november'), '', 'an index that was not told of the record claims nothing about it');
});

test('a story comes before the front pages it led', () => {
  const led = findIndex({ ...input, days: ['2026-11-30', '2026-12-01', '2026-12-02'].map((day) => ({ day, lead: 'Sánchez resigns as party leader', views: 9e8 })) });
  assert.deepEqual(find(led, 'sanchez leader').map((x) => x.kind), ['story', 'day', 'day', 'day', 'letter'].slice(0, 4));
});

test('days and letters are found beside the stories, each with where it leads', () => {
  const r = find(index(), 'spain');
  assert.deepEqual(r.map((x) => [x.kind, x.href]), [['story', '/story/2026-11-29-vote/'], ['letter', '/newsletter/2026-11-30/']]);
  assert.deepEqual(find(index(), '30 november').map((x) => x.kind).sort(), ['day', 'letter', 'story']);
  assert.deepEqual(find(index(), '30 november').find((x) => x.kind === 'day'), { kind: 'day', id: '2026-11-30', href: '/edition/2026-11-30/', title: 'Sánchez resigns as party leader', day: '2026-11-30', views: 7e8 });
});

test('results come best first, then largest, and no more than asked for', () => {
  const many = { ...input, days: [], letters: [], stories: Array.from({ length: 60 }, (_, i) => story(`2026-11-${String(1 + (i % 28)).padStart(2, '0')}-s${i}`, `Storm number ${i}`, 'x', { views: i * 1000 })) };
  const r = find(findIndex(many), 'storm', { limit: 25 });
  assert.equal(r.length, 25);
  assert.deepEqual(r.map((x) => x.views), r.map((x) => x.views).sort((a, b) => b - a));
  assert.equal(r[0].title, 'Storm number 59');
});

test('the index holds the editor\'s words and none of a post\'s, and the file stands on its own in a browser', () => {
  const text = JSON.stringify(index());
  assert.ok(!/"posts"|"url"|"handle"/.test(text));
  assert.ok(!/\bnull\b|undefined|NaN/.test(text), 'a story with no figure leaves it out');
  const src = readFileSync(fileURLToPath(new URL('../tools/lib/find.mjs', import.meta.url)), 'utf8');
  assert.ok(!/^\s*import\b|\brequire\(|process\.|Buffer/m.test(src), 'no import and nothing of node\'s');
});
