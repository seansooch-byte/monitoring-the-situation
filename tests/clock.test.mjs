// The site's clock: every time a reader sees is Eastern time. These are fixed instants with the
// answer written out by hand, so the test cannot agree with the code by sharing its arithmetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ZONE_LABEL, clockTime, dateOf, dayOf, daysBetween, shortDayOf, stamp } from '../tools/lib/clock.mjs';

const at = (iso) => Date.parse(iso);

test('the label is ET, which is right in summer and in winter', () => {
  assert.equal(ZONE_LABEL, 'ET');
});

test('in October the clock is four hours behind UTC', () => {
  assert.equal(clockTime(at('2026-10-09T08:12:00Z')), '04:12');
  assert.equal(dayOf(at('2026-10-09T08:12:00Z')), 'Fri 9 Oct 2026');
});

test('in December it is five hours behind, and an early UTC hour is still the evening before', () => {
  assert.equal(clockTime(at('2026-12-01T03:30:00Z')), '22:30');
  assert.equal(dayOf(at('2026-12-01T03:30:00Z')), 'Mon 30 Nov 2026');
  assert.equal(dateOf(at('2026-12-01T03:30:00Z')), '30 Nov 2026');
});

test('midnight is 00:00, never 24:00, and the date turns over with it', () => {
  assert.equal(clockTime(at('2026-10-09T04:00:00Z')), '00:00');
  assert.equal(dayOf(at('2026-10-09T03:59:00Z')), 'Thu 8 Oct 2026');
  assert.equal(dayOf(at('2026-10-09T04:00:00Z')), 'Fri 9 Oct 2026');
});

test('the hour that repeats when the clocks go back reads the same both times', () => {
  // 1 November 2026: 01:30 happens twice in New York, an hour apart.
  assert.equal(clockTime(at('2026-11-01T05:30:00Z')), '01:30');
  assert.equal(clockTime(at('2026-11-01T06:30:00Z')), '01:30');
  assert.equal(clockTime(at('2026-11-01T07:30:00Z')), '02:30');
});

test('the pinned post keeps its date', () => {
  assert.equal(dateOf(at('2026-02-20T18:41:56Z')), '20 Feb 2026');
});

// ---- the dateline: a time a reader sees names its day (DECISIONS.md, 2026-12-04)

test('a stamp is the day and then the time, so yesterday\'s 01:17 never reads as this morning\'s', () => {
  assert.equal(stamp(at('2026-12-03T06:17:00Z')), 'Thu 3 Dec, 01:17 ET');
  assert.equal(stamp(at('2026-12-04T06:17:00Z')), 'Fri 4 Dec, 01:17 ET');
  assert.equal(shortDayOf(at('2026-12-03T06:17:00Z')), 'Thu 3 Dec');
  // The day is the Eastern one: 03:30 UTC on the 1st is still the evening of 30 November.
  assert.equal(stamp(at('2026-12-01T03:30:00Z')), 'Mon 30 Nov, 22:30 ET');
});

test('a stamp writes the year when asked, and whenever it is not the year the page is read in', () => {
  const now = at('2026-12-04T17:16:56Z');
  assert.equal(stamp(at('2026-12-03T06:17:00Z'), { ref: now }), 'Thu 3 Dec, 01:17 ET');
  assert.equal(stamp(at('2025-03-12T18:00:00Z'), { ref: now }), 'Wed 12 Mar 2025, 14:00 ET', 'a post from another year never passes for this one');
  assert.equal(stamp(at('2026-12-03T06:17:00Z'), { year: true }), 'Thu 3 Dec 2026, 01:17 ET', 'a story page is kept, so its dates carry the year');
  // The year is the Eastern one too: 02:00 UTC on 1 January is still 31 December in New York.
  assert.equal(stamp(at('2027-01-01T02:00:00Z'), { ref: at('2027-01-01T12:00:00Z') }), 'Thu 31 Dec 2026, 21:00 ET');
});

test('days between two days are calendar days, whatever the clocks did', () => {
  assert.equal(daysBetween('2026-12-03', '2026-12-03'), 0);
  assert.equal(daysBetween('2026-11-25', '2026-12-03'), 8);
  assert.equal(daysBetween('2026-10-31', '2026-11-02'), 2, 'across the night the clocks go back');
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
  assert.equal(daysBetween('2026-12-04', '2026-12-03'), -1);
});
