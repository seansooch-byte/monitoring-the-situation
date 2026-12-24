// The corrections page (/corrections/): what the editor changed in a story after a reader may have relied on it,
// and what the paper itself got wrong.
//
// Expected behaviour (tests/corrections.test.mjs holds it to this):
//   - A story's corrections are the editor's (`corrections` in moments/, contract/EDITOR.md) and are printed in
//     its words, every one, newest first, under the Eastern day it was made. One with no time or no words stops
//     the build: a correction nobody can date or read is not one.
//   - The paper's own are kept here, newest first. They are written by whoever mends the fault, in the same
//     change, and say what was wrong, since when, and what is right.
import { dayKey } from './clock.mjs';

export const PAPER_CORRECTIONS = [
  {
    day: '2026-12-23',
    text: 'The paper said that it had read days it never read. X was not read on 12 or 13 October. Since 12 December the page for October has been headed "23 of 23 days read", the week of 12 October "7 of 7", and the year has counted two days too many. The right figures are 21 of 23, 5 of 7, and 68 of the 73 days to 20 December. Since 14 November the two front pages gave a story that began on the day as its largest, with 0 views. Nobody had measured its views. They now say so and rank nothing. The same 0 stood beside 39 stories on 27 other days, whose posts had not been read by the end of the day or had been read only once. Those now say "views not measured" and are given no place in that day\'s ranking. They stood last in it.',
    links: [{ href: '/month/2026-10/', text: 'October 2026' }, { href: '/edition/2026-10-12/', text: 'The edition of 12 October' }, { href: '/edition/2026-10-13/', text: 'The edition of 13 October' }],
  },
  {
    day: '2026-12-23',
    text: 'Since 4 December a day that lost its evening said that views gained after its last reading count toward the next day. On 11, 12 and 13 October and 17 November they did not. X was next read more than a day later, and the views gained in between are in no edition. The edition of 20 November said that views gained since the reading before it were in its figures. For 426 of its posts, nearly all of them last read on 17 November, they were not, and that left out 106.3M views. Each of these pages now says what was counted and what was not. No total has changed.',
    links: [{ href: '/edition/2026-10-11/', text: 'The edition of 11 October' }, { href: '/edition/2026-11-17/', text: 'The edition of 17 November' }, { href: '/edition/2026-11-20/', text: 'The edition of 20 November' }],
  },
  {
    day: '2026-12-23',
    text: 'On 16 days to 20 December the count of a day\'s views left out at least a twentieth of what it printed, and the page did not say so. These were views gained by posts that nobody had read for more than a day, up to the first time they were read again. The most was on 20 November, given above, and after that 79.2M on 16 October. The front page for 20 December printed 653.6M and left out 68.5M. Each of those days now says how much under its count. No count has changed.',
    links: [{ href: '/edition/2026-10-16/', text: 'The edition of 16 October' }, { href: '/edition/2026-12-20/', text: 'The edition of 20 December' }],
  },
  {
    day: '2026-12-23',
    text: 'Since 4 December the bars that show when a story moved were wrong at both ends of the day. Up to an hour of the evening\'s views was drawn after midnight, so midnight looked like the busiest hour of most stories carried over from the day before, and the hour from 11 p.m. looked almost empty. Views that came before midnight are no longer drawn after it, and the last hour is drawn at the pace it was last read at. This is mended in every edition, week, month and year. No story\'s total and no ranking has changed.',
  },
  {
    day: '2026-12-23',
    text: 'Two letters of the Newsletter took sentences from the bars described above, which gave the hour from midnight about twice the views that were read in it. The letter for 20 December says that the blast at a Serbian explosives plant "drew its largest hours just after midnight". Its largest hour that day was the one from 2 a.m. The letter for 21 December says that the same story\'s hourly views "fell steadily from the midnight hour onward". Its largest hour that day was the one from 1 a.m. It also says of GPT-6.3 Astra that "after the midnight hour, no hour of the day stood far above the rest". Nor did the midnight hour: the busiest was the one from 2 a.m.',
    links: [{ href: '/newsletter/2026-12-20/', text: 'The letter for 20 December' }, { href: '/newsletter/2026-12-21/', text: 'The letter for 21 December' }],
  },
  {
    day: '2026-12-23',
    text: 'Since October the bars on the desk cards have fallen away at their newest end, for the reason the hour from 11 p.m. did. A post that had not been read again yet added nothing to the hours since its last reading, so nearly every desk seemed to be losing its readers, and the page did not say why. From 13 to 22 December the last bar held about half of the views that later readings gave that hour. A post read in the last four hours is now carried on at the pace it was last read at. The last eight bars are drawn lighter and called early figures, because posts from those hours are still being found. No desk\'s total and no magnitude has changed.',
    links: [{ href: '/pulse/', text: 'Internet Pulse' }, { href: '/desks/', text: 'The desks' }],
  },
  {
    day: '2026-12-23',
    text: 'From 18 December Internet Pulse said that the first pulse was still being read and that no stories had been written. Neither was true. The editor had last been here on 15 December, and everything it had passed was by then too old to show. A page with nothing on it now says why.',
    links: [{ href: '/pulse/', text: 'Internet Pulse' }],
  },
  {
    day: '2026-12-23',
    text: 'The bars that show when each section was posting left out every post that was first read after its day had ended. The day\'s last reading is a few minutes past 11 p.m., so that hour was drawn with no posts, or three at most, in every section, every day. The count of posts under a date left out the same posts, and called what it did count "confirmed", which said nothing of the posts written earlier that were still gaining views. The bars and the count now take in every post on the record that was written that day, and the posts that gained views are counted apart. No count of views has changed.',
  },
  {
    day: '2026-12-23',
    text: 'The line under each date gave one figure for all the stories in an edition, new and old together: 95 on 20 December, a day on which no story in it had begun. It now gives the two apart.',
    links: [{ href: '/edition/2026-12-20/', text: 'The edition of 20 December' }],
  },
  {
    day: '2026-12-23',
    text: 'Since 4 December the About page said that the five stories in The day in sixty seconds share one scale. They do not. Each is drawn against its own busiest hour, and the figure beside it says how large it was.',
    links: [{ href: '/about/', text: 'About' }],
  },
];

// Every correction logged on a story, by the day it was made: { entries, stories, days: [{ day, entries: [{ at,
// story, title, text }] }] }.
export function correctionLog(stories) {
  const all = [];
  for (const s of stories) {
    for (const c of s.corrections ?? []) {
      const at = Date.parse(c.at ?? '');
      if (!Number.isFinite(at) || !String(c.text ?? '').trim()) throw new Error(`story ${s.id} has a correction with no ${Number.isFinite(at) ? 'words' : 'time'}`);
      all.push({ at, story: s.id, title: s.title, text: c.text });
    }
  }
  all.sort((a, b) => b.at - a.at || (a.story < b.story ? -1 : 1));
  const days = [];
  for (const e of all) {
    const day = dayKey(e.at);
    if (days.at(-1)?.day !== day) days.push({ day, entries: [] });
    days.at(-1).entries.push(e);
  }
  return { entries: all.length, stories: new Set(all.map((e) => e.story)).size, days };
}
