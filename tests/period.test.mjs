// A week, a month, a year: the sum of the days' editions (tools/lib/period.mjs, contract/PAPER.md "Periods").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPeriod, kindOf, periodDays, periodLabel, periodOf, shiftPeriod } from '../tools/lib/period.mjs';

// A small edition: only the fields a period reads.
const hours = (v, at = 12) => Array.from({ length: 24 }, (_, h) => (h === at ? v : 0));
function edition(day, stories, sections = [['news', 'News', 10, 600], ['culture', 'Culture', 5, 400]], extra = {}) {
  const views = sections.reduce((n, s) => n + s[3], 0);
  return {
    edition: { kind: 'day', day, label: day },
    counts: { posts: sections.reduce((n, s) => n + s[2], 0), accounts: 1, desks: 19, stories: stories.length, views },
    stories: stories.map(([id, reach], i) => ({ id, title: `Title ${id}`, dek: '', standing: 'established', desks: ['us'], sections: ['news'], began_day: day, started_at: `${day}T15:00:00Z`, reach, hours: hours(reach), posts: [], rank: i + 1 })),
    sections: sections.map(([id, name, posts, v]) => ({ id, name, posts, views: v, share: v / views, hours: [], stories: [], items: [] })),
    coverage: { runs: 24, gaps: [] },
    letter: null,
    ...extra,
  };
}

test('weeks run Monday to Sunday and are named by ISO week, across the turn of the year', () => {
  assert.equal(periodOf('week', '2026-12-07'), '2026-W50');
  assert.equal(periodOf('week', '2026-12-13'), '2026-W50');
  assert.deepEqual(periodDays('2026-W50'), ['2026-12-07', '2026-12-13']);
  // 2026 has 53 weeks: Friday 1 January 2027 belongs to its last
  assert.equal(periodOf('week', '2027-01-01'), '2026-W53');
  assert.equal(periodOf('week', '2027-01-04'), '2027-W01');
  assert.equal(shiftPeriod('2026-W53', 1), '2027-W01');
  assert.equal(shiftPeriod('2026-01', -1), '2025-12');
  assert.deepEqual(periodDays('2028-02'), ['2028-02-01', '2028-02-29']);
  assert.equal(periodLabel('2026-W50'), '7 to 13 December 2026');
  assert.equal(periodLabel('2026-W53'), '28 December 2026 to 3 January 2027');
  assert.equal(periodLabel('2026-11'), 'November 2026');
  assert.equal(kindOf('2026'), 'year');
  assert.throws(() => periodDays('2025-W53'), /not a week/);
});

test('a story\'s reach over a week is the sum of its reach on each day, and the stories rank by it', () => {
  const eds = [
    edition('2026-12-07', [['a', 100], ['b', 60]]),
    edition('2026-12-08', [['b', 90], ['a', 20]]),
    edition('2026-12-09', [['c', 300]]),
    edition('2026-12-14', [['a', 999]]), // next week: not counted
  ];
  const p = buildPeriod({ id: '2026-W50', editions: eds });
  assert.deepEqual(p.stories.map((s) => [s.id, s.reach, s.days, s.led, s.best, s.rank]), [['c', 300, 1, 1, 1, 1], ['b', 150, 2, 1, 1, 2], ['a', 120, 2, 1, 1, 3]]);
  assert.equal(p.counts.views, 3000);
  assert.equal(p.counts.posts, 45);
  assert.equal(p.coverage.days, 3);
  // the weekday-by-hour grid holds every view the stories gained, Monday first
  assert.equal(p.week_hours.flat().reduce((n, v) => n + v, 0), 570);
  assert.equal(p.week_hours[0][12], 160);
  assert.equal(p.days[0].lead.id, 'a');
});

test('a day of the record with no edition is named, a day before the record or still to come is not', () => {
  const eds = [edition('2026-12-08', [['a', 1]]), edition('2026-12-10', [['a', 1]])];
  const p = buildPeriod({ id: '2026-W50', editions: eds, first: '2026-12-08', last: '2026-12-10' });
  assert.deepEqual(p.coverage.missing, ['2026-12-09']);
  assert.equal(p.coverage.of, 3);
  assert.equal(p.period.so_far, true);
  assert.equal(p.period.through, '2026-12-10');
  const done = buildPeriod({ id: '2026-W50', editions: eds, first: '2026-12-08', last: '2026-12-20' });
  assert.equal(done.period.so_far, false);
  assert.deepEqual(done.coverage.missing, ['2026-12-09', '2026-12-11', '2026-12-12', '2026-12-13']);
});

test('a partial edition is never part of a period', () => {
  const eds = [edition('2026-12-08', [['a', 1]], undefined, { partial: true })];
  assert.throws(() => buildPeriod({ id: '2026-W50', editions: eds }), /not a full day/);
});

test('each section gives its share and the change in points from the period before', () => {
  const before = buildPeriod({ id: '2026-W49', editions: [edition('2026-12-01', [['a', 1]], [['news', 'News', 1, 500], ['culture', 'Culture', 1, 500]])] });
  const p = buildPeriod({ id: '2026-W50', editions: [edition('2026-12-08', [['a', 1]], [['news', 'News', 1, 250], ['culture', 'Culture', 1, 750]])], previous: before });
  const news = p.sections.find((s) => s.id === 'news');
  assert.equal(news.share, 0.25);
  assert.equal(news.change, -0.25);
  assert.deepEqual(news.stories, ['a']);
  assert.equal(buildPeriod({ id: '2026-W50', editions: [edition('2026-12-08', [])] }).sections[0].change, null);
});

test('the same editions give the same period, byte for byte, whatever order they come in', () => {
  const eds = [edition('2026-12-07', [['a', 5]]), edition('2026-12-09', [['b', 7]])];
  assert.equal(JSON.stringify(buildPeriod({ id: '2026-12', editions: eds })), JSON.stringify(buildPeriod({ id: '2026-12', editions: [...eds].reverse() })));
});

test('a period tells the stories that began in it from the ones already moving, and names the days the editor missed', () => {
  const eds = [
    edition('2026-12-07', [['a', 100]]),
    edition('2026-12-08', [['b', 90]]),
    edition('2026-12-10', []),
  ];
  eds[0].stories[0].began_day = '2026-12-04';
  const editor = ['2026-12-07T15:00Z', '2026-12-08T15:00Z', '2026-12-09T03:00Z', '2026-12-12T15:00Z'].map((t) => Date.parse(t));
  const p = buildPeriod({ id: '2026-W50', editions: eds, first: '2026-12-07', last: '2026-12-12', editor });
  assert.deepEqual([p.counts.stories, p.counts.began], [2, 1]);
  assert.deepEqual(p.days.map((d) => d.began), [0, 1, 0]);
  // The 9th has no edition and is named all the same (a pass at 22:00 on the 8th, Eastern, is the 8th's); the 13th is still to come.
  assert.deepEqual(p.coverage.no_editor, ['2026-12-09', '2026-12-10', '2026-12-11']);
  assert.deepEqual(buildPeriod({ id: '2026-W50', editions: eds }).coverage.no_editor, [], 'and a period that was not told about the editor claims nothing');
});
