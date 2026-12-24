// A week, a month or a year of the paper, from the editions of its days (contract/PAPER.md, "Periods").
//
// A period is the sum of its days and nothing else. A story's reach in an edition is the views its posts gained
// that Eastern day, and the days of a period partition it, so the reach of a story over a week is the sum of its
// reach on each day of the week: no new rule decides a number here. Pure: it touches no file and reads no clock.
// The same editions give the same period, byte for byte.
//
// A day counts as read when X was read on it. One with no reading can still have an edition, because stories began on
// it: it adds nothing to a figure, no story leads or ranks on it, and the period names it (`unread`) with the days
// that have no edition at all (`missing`). (Until 2026-12-23 `days` counted editions, and October 2026 was headed
// "23 of 23 days read" over two days on which X was not read once.)
//
// Weeks run Monday to Sunday, Eastern, named by ISO week: 2026-W50 is Monday 7 to Sunday 13 December 2026.
// A period still under way is built "so far", through the last full edition, and says so; today's partial
// edition is never part of one, as it is never part of the edition printed under today's box.

import { dayBounds } from './clock.mjs';
import { wasRead } from './edition.mjs';
import { presence } from './editor.mjs';

export const PERIOD_SCHEMA = 'mts.period/1';
export const KINDS = ['week', 'month', 'year'];

const DAY = 86400000;
const at = (day) => { const [y, m, d] = day.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const key = (ms) => new Date(ms).toISOString().slice(0, 10);
const MONTH = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const DAYMONTH = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' });

// Monday to Sunday: the weekday of a day key, Monday 0.
export const weekday = (day) => (new Date(at(day)).getUTCDay() + 6) % 7;

// The id of the period of `kind` that holds `day`: 2026-W50, 2026-12, 2026.
export function periodOf(kind, day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`${day} is not a day: write 2026-11-13`);
  if (kind === 'year') return day.slice(0, 4);
  if (kind === 'month') return day.slice(0, 7);
  if (kind !== 'week') throw new Error(`${kind} is not a period: week, month or year`);
  // ISO 8601: a week belongs to the year of its Thursday.
  const thursday = at(day) + (3 - weekday(day)) * DAY;
  const year = new Date(thursday).getUTCFullYear();
  const n = 1 + Math.floor((thursday - Date.UTC(year, 0, 1)) / (7 * DAY));
  return `${year}-W${String(n).padStart(2, '0')}`;
}

// The kind of a period id.
export function kindOf(id) {
  if (/^\d{4}-W\d{2}$/.test(id)) return 'week';
  if (/^\d{4}-\d{2}$/.test(id)) return 'month';
  if (/^\d{4}$/.test(id)) return 'year';
  throw new Error(`${id} is not a period: write 2026-W50, 2026-12 or 2026`);
}

// The first and last day of a period, as day keys.
export function periodDays(id) {
  const kind = kindOf(id);
  if (kind === 'year') return [`${id}-01-01`, `${id}-12-31`];
  if (kind === 'month') { const [y, m] = id.split('-').map(Number); return [`${id}-01`, key(Date.UTC(y, m, 0))]; }
  const [y, w] = id.split('-W').map(Number);
  const jan4 = `${y}-01-04`; // always in week 1
  const monday = at(jan4) - weekday(jan4) * DAY + (w - 1) * 7 * DAY;
  if (periodOf('week', key(monday)) !== id) throw new Error(`${id} is not a week of ${y}`);
  return [key(monday), key(monday + 6 * DAY)];
}

// The period before and after: 2026-W50 to 2026-W49, 2026-01 to 2025-12.
export function shiftPeriod(id, by) {
  const kind = kindOf(id);
  if (kind === 'year') return String(Number(id) + by);
  const [from] = periodDays(id);
  if (kind === 'week') return periodOf('week', key(at(from) + by * 7 * DAY));
  const [y, m] = id.split('-').map(Number);
  return key(Date.UTC(y, m - 1 + by, 1)).slice(0, 7);
}

// How a reader says it: "7 to 13 December 2026", "December 2026", "2026".
export function periodLabel(id) {
  const kind = kindOf(id);
  if (kind === 'year') return id;
  if (kind === 'month') return MONTH.format(new Date(`${id}-15T12:00:00Z`));
  const [from, to] = periodDays(id).map((d) => new Date(`${d}T12:00:00Z`));
  const sameMonth = from.getUTCMonth() === to.getUTCMonth(), sameYear = from.getUTCFullYear() === to.getUTCFullYear();
  const left = sameMonth ? String(from.getUTCDate()) : DAYMONTH.format(from) + (sameYear ? '' : ` ${from.getUTCFullYear()}`);
  return `${left} to ${DAYMONTH.format(to)} ${to.getUTCFullYear()}`;
}

function daysIn(from, to) {
  const out = [];
  for (let t = at(from); t <= at(to); t += DAY) out.push(key(t));
  return out;
}

// One period from the full editions of its days. `editions` may hold any days: only those inside the period
// count, and a partial edition (today, so far) is refused, since a period is made of whole days. `previous` is
// the period before, when the change in each section's share is wanted. `first` is the record's first day: a day
// before it was never read, so it is outside the record, not missing. `last` is the last day the record could
// have a full edition for (yesterday, Eastern): a day after it is still to come, not missing. `editor`
// is the editor's passes in time order (loadPasses), when the days it missed are to be named: they are read from its
// log and not from the editions, because a day with no edition can be a day with no editor too. (The week of 14 December
// 2026 named the 16th and the 18th to the 20th, and so said that the editor was here on the 17th.)
export function buildPeriod({ id, editions, previous = null, first = null, last = null, editor = null }) {
  const kind = kindOf(id);
  const [from, to] = periodDays(id);
  const mine = editions.filter((e) => e.edition.day >= from && e.edition.day <= to).sort((a, b) => (a.edition.day < b.edition.day ? -1 : 1));
  for (const e of mine) if (e.partial) throw new Error(`the edition of ${e.edition.day} is not a full day: a period is made of whole days`);
  const through = last && last < to ? last : to;
  const start = first && first > from ? first : from;
  const held = new Set(mine.map((e) => e.edition.day));
  // A day of the record inside the period that is over and has no edition: X was not read enough that day to
  // make one, and the page names it.
  const span = start <= through ? daysIn(start, through) : [];
  const missing = span.filter((d) => !held.has(d));

  const stories = new Map();
  const sections = new Map();
  const grid = Array.from({ length: 7 }, () => new Array(24).fill(0));
  let views = 0, posts = 0, runs = 0;
  const days = [];
  for (const e of mine) {
    const d = e.edition.day;
    views += e.counts.views;
    posts += e.counts.posts;
    runs += e.coverage?.runs ?? 0;
    for (const s of e.stories) {
      const x = stories.get(s.id) ?? { id: s.id, title: s.title, dek: s.dek, standing: s.standing, desks: s.desks, sections: s.sections, began_day: s.began_day, reach: 0, days: 0, led: 0, best: null, first_day: d, last_day: d };
      x.reach += s.reach;
      x.days += 1;
      // a story whose views were not measured on a day has no place on it
      if (s.rank != null) {
        if (s.rank === 1) x.led += 1;
        x.best = Math.min(x.best ?? s.rank, s.rank);
      }
      x.last_day = d;
      // the latest words the editor gave the story stand for it
      Object.assign(x, { title: s.title, dek: s.dek, standing: s.standing, desks: s.desks, sections: s.sections });
      stories.set(s.id, x);
      const w = weekday(d);
      s.hours.forEach((v, h) => { grid[w][h] += v; });
    }
    for (const sec of e.sections) {
      const x = sections.get(sec.id) ?? { id: sec.id, name: sec.name, posts: 0, views: 0 };
      x.posts += sec.posts;
      x.views += sec.views;
      sections.set(sec.id, x);
    }
    const lead = e.stories[0] ?? null;
    days.push({ day: d, label: e.edition.label, read: wasRead(e), views: e.counts.views, posts: e.counts.posts, stories: e.counts.stories, began: e.stories.filter((s) => s.began_day === d).length, lead: lead ? { id: lead.id, title: lead.title, reach: lead.reach } : null, gaps: e.coverage?.gaps ?? [] });
  }

  const ranked = [...stories.values()]
    .sort((a, b) => b.reach - a.reach || (a.best ?? Infinity) - (b.best ?? Infinity) || (a.id < b.id ? -1 : 1))
    .map((s, i) => ({ ...s, rank: i + 1 }));
  const before = new Map((previous?.sections ?? []).map((s) => [s.id, s.share]));
  const secs = [...sections.values()].map((s) => {
    const share = views ? s.views / views : 0;
    const own = ranked.filter((r) => r.sections.includes(s.id)).map((r) => r.id);
    return { ...s, share, change: before.has(s.id) && previous?.counts.views ? share - before.get(s.id) : null, stories: own };
  });

  return {
    schema: PERIOD_SCHEMA,
    period: { kind, id, label: periodLabel(id), from, to, start, through, so_far: through < to, previous: shiftPeriod(id, -1), next: shiftPeriod(id, 1) },
    // `days`: the days of it X was read on. `unread`: the ones it was not, that have an edition all the same.
    // `no_editor`: the days of it the editor missed, with an edition or without one (empty when no log was given)
    coverage: { days: mine.filter(wasRead).length, of: span.length, missing, unread: mine.filter((e) => !wasRead(e)).map((e) => e.edition.day), runs, no_editor: editor ? span.filter((d) => !presence(editor, ...dayBounds(d)).passes) : [] },
    // `began`: its stories that began inside it; the rest were already moving when it opened
    counts: { stories: ranked.length, began: ranked.filter((s) => s.began_day >= from && s.began_day <= to).length, posts, views, posts_per_day: mine.length ? Math.round(posts / mine.length) : 0 },
    days,
    stories: ranked,
    sections: secs,
    // the views the period's stories gained, by weekday (Monday first) and Eastern hour
    week_hours: grid,
    letters: mine.filter((e) => e.letter).map((e) => ({ day: e.edition.day, subject: e.letter.subject })),
  };
}
