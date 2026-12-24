// Find a story. The build writes the index (`findIndex`, /data/find.json) and ships this file as /find.js; the page
// asks it (`find`). The same code runs in the tests and in the reader's browser, so it imports nothing.
//
// Expected behaviour (tests/find.test.mjs holds it to this):
//   - A word matches a word that begins with it, whatever the accents, case or punctuation: "sanchez resig" finds
//     "Sánchez resigns". Every word asked for must be there; the small ones (the, of, in) are passed over, and a
//     question made of nothing else has not been asked yet (`asks`), which is not the same as finding nothing.
//   - Where it is found decides the order: the title, then the summary, then the desk, the standing and the day,
//     then the names in the body of the story. Among equals the most viewed is first, then the newest.
//   - A date alone (30 november, 30 nov 2026, 2026-11-30) asks for that day: its front page, the stories that began
//     on it and its letter, and nothing that only has the number in it. Beside other words a day is words too.
//   - A day with no front page is answered too: `noEdition` says why there is none, and `find` gives the stories that
//     name the date, the ones that say it in their headline or summary first. (Until the fourth review of 2026-12-23
//     "19 november" said that nothing matched, with the date in five headlines.)
//   - A front page is found by the headline it led with, below the story itself.
//   - The index holds the editor's and the letter's words and no post's. A figure that is not known is left out, and one
//     that is comes with the words the paper prints for it (`said`), so the page shortens no number of its own.
const SMALL = new Set('a an and are as at be but by for from has have he her his in is it its not of on or she that the their they this to was were will with'.split(' '));
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

// Lower case, no accents, every run of anything else a space.
export function fold(text) {
  return String(text == null ? '' : text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
const words = (text) => fold(text).split(' ').filter(Boolean);
const dayWords = (day) => { const [y, m, d] = day.split('-'); return `${day} ${Number(d)} ${MONTHS[m - 1]} ${y}`; };
const partsOf = (day) => { const [y, m, d] = day.split('-').map(Number); return { y, m, d }; };

// The dates a text names, each once: 11-19, or 1977-11-19 where the year is written beside it.
const NAMED = MONTHS.map((n) => n[0].toUpperCase() + n.slice(1)).map((n) => (n.length > 3 ? `${n}|${n === 'September' ? 'Sept?' : n.slice(0, 3)}` : n)).join('|');
const DATES = new RegExp(`\\b(?:(\\d{1,2})(?:st|nd|rd|th)?\\s(${NAMED})\\b|(${NAMED})\\b\\.?\\s(\\d{1,2})(?:st|nd|rd|th)?\\b)(?:\\.?,?\\s(\\d{4})\\b)?`, 'g');
export function datesIn(text) {
  const two = (n) => String(n).padStart(2, '0');
  return [...new Set([...String(text == null ? '' : text).matchAll(DATES)].map(([, d1, m1, m2, d2, y]) => `${y ? `${y}-` : ''}${two(1 + MONTHS.findIndex((n) => n.startsWith((m1 || m2).slice(0, 3).toLowerCase())))}-${two(d1 || d2)}`))];
}

// `stories`: { id, title, dek, desks, standing, started, day?, views, said?, what, why, worlds?, common?, next? }.
// `days`: { day, lead, views, said? }. `letters`: { day, subject, summary }. `desks`: names by id.
// `record`: { from, to, gaps: [{ day, read }] }, the first and last day of the record and the days of it with no
// edition, `read` false where X was not read on one at all.
export function findIndex({ stories, days = [], letters = [], desks = {}, record = null }) {
  const some = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== ''));
  return {
    stories: stories.map((s) => {
      // From the body, the words written with a capital: the names, which are what a reader comes back for and
      // what a title leaves out. Every word of every body would be four times the file for a worse answer.
      const said = new Set(words(`${s.title} ${s.dek}`));
      const body = [...(s.what ?? []), s.why, s.common, s.next, ...(s.worlds ?? []).flatMap((w) => [w.name, w.sees])].filter(Boolean).join(' ');
      const more = [...new Set(words((body.match(/\p{Lu}[\p{L}\p{N}\p{M}'’-]*/gu) ?? []).join(' ')))].filter((w) => !said.has(w) && !SMALL.has(w) && w.length > 1);
      return some({ id: s.id, title: s.title, dek: s.dek, day: s.day ?? new Date(s.started).toISOString().slice(0, 10), desk: s.desks.map((d) => desks[d]).filter(Boolean).join(', '), standing: s.standing, views: s.views, said: s.said, more: more.join(' '), names: datesIn(body).join(' ') });
    }),
    days: days.map((d) => some({ day: d.day, title: d.lead, views: d.views, said: d.said })),
    letters: letters.map((l) => some({ day: l.day, title: l.subject, dek: l.summary })),
    ...(record ? { record } : {}),
  };
}

const LISTS = [['stories', 'story', (x) => `/story/${x.id}/`], ['days', 'day', (x) => `/edition/${x.day}/`], ['letters', 'letter', (x) => `/newsletter/${x.day}/`]];
const FIELDS = [[8, (x) => x.title], [4, (x) => x.dek], [3, (x) => `${x.desk || ''} ${x.standing || ''} ${dayWords(x.day)}`], [1, (x) => x.more]];
const LED = 2; // what a front page's headline weighs: it is the story's, borrowed
const prepared = new WeakMap();
function prepare(index) {
  if (!prepared.has(index)) prepared.set(index, LISTS.flatMap(([list, kind, href]) => (index[list] || []).map((x) => ({ x, kind, href: href(x), fields: FIELDS.map(([weight, of], i) => [kind === 'day' && i === 0 ? LED : weight, words(of(x))]) }))));
  return prepared.get(index);
}

// The day a query names, when it names one and nothing else: { m, d, y } with y null when no year was given.
const WEEKDAY = /^(mon|tues?|wed|wednes|thu|thur|thurs|fri|sat|satur|sun)(day)?$/;
// A day no calendar has (31 november) is two words and not a date.
const real = (date) => (date.m >= 1 && date.m <= 12 && date.d >= 1 && date.d <= new Date(Date.UTC(date.y == null ? 2024 : date.y, date.m, 0)).getUTCDate() ? date : null);
function dateIn(asked) {
  const w = asked.filter((x) => !WEEKDAY.test(x)).map((x) => x.replace(/^(\d{1,2})(st|nd|rd|th)$/, '$1'));
  const iso = /^(\d{4}) (\d\d) (\d\d)$/.exec(w.join(' '));
  if (iso) return real({ y: Number(iso[1]), m: Number(iso[2]), d: Number(iso[3]) });
  const month = w.filter((x) => x.length > 2 && MONTHS.some((n) => n.startsWith(x)));
  const day = w.filter((x) => /^\d{1,2}$/.test(x)), year = w.filter((x) => /^\d{4}$/.test(x));
  if (month.length !== 1 || day.length !== 1 || year.length > 1 || w.length !== 2 + year.length) return null;
  return real({ y: year.length ? Number(year[0]) : null, m: 1 + MONTHS.findIndex((n) => n.startsWith(month[0])), d: Number(day[0]) });
}
const same = (date, { y, m, d }) => m === date.m && d === date.d && (date.y == null || y === date.y);

const askedFor = (query) => words(query).filter((w) => !SMALL.has(w));
export const asks = (query) => askedFor(query).length > 0;

const sayDay = ({ y, m, d }) => `${d} ${MONTHS[m - 1][0].toUpperCase()}${MONTHS[m - 1].slice(1)}${y == null ? '' : ` ${y}`}`;
const paged = (index, date) => (index.days || []).some((x) => same(date, partsOf(x.day)));
// Why the day a query asks for has no front page, or '' where it has one or the query is not a day.
export function noEdition(index, query) {
  const date = dateIn(askedFor(query)), record = index.record;
  if (!date || !record || paged(index, date)) return '';
  const gap = record.gaps.find((g) => same(date, partsOf(g.day)));
  if (gap) return `There is no edition for ${sayDay(partsOf(gap.day))}: X was ${gap.read ? 'read too little' : 'not read'} that day.`;
  return `There is no edition for ${sayDay(date)}: the record runs from ${sayDay(partsOf(record.from))} to ${sayDay(partsOf(record.to))}.`;
}

// The matches, best first: { kind, id, href, title, dek, day, desk, standing, views }, what is not known left out.
export function find(index, query, { limit = 50 } = {}) {
  const asked = askedFor(query);
  if (!asked.length) return [];
  const out = [], date = dateIn(asked);
  const onDate = (x) => same(date, partsOf(x.day));
  // Where a day has no front page, a story that names it: a date written with no year is of the year the story began.
  const names = (x, dates) => dates.some((n) => { const [d, m, y] = n.split('-').map(Number).reverse(); return same(date, { d, m, y: y == null ? partsOf(x.day).y : y }); });
  const none = date && index.record && !paged(index, date);
  for (const row of prepare(index)) {
    if (date) {
      if (onDate(row.x)) out.push({ row, score: 2 + ['letter', 'story', 'day'].indexOf(row.kind) });
      else if (none && row.kind === 'story' && names(row.x, datesIn(`${row.x.title}. ${row.x.dek || ''}`))) out.push({ row, score: 1 });
      else if (none && row.kind === 'story' && names(row.x, (row.x.names || '').split(' ').filter(Boolean))) out.push({ row, score: 0 });
      continue;
    }
    let score = 0;
    const every = asked.every((q) => {
      let best = 0;
      for (const [weight, list] of row.fields) for (const w of list) if (w.startsWith(q)) best = Math.max(best, weight + (w === q ? 0.5 : 0));
      score += best;
      return best > 0;
    });
    if (every) out.push({ row, score: score / asked.length });
  }
  out.sort((a, b) => b.score - a.score || (b.row.x.views || 0) - (a.row.x.views || 0) || (a.row.x.day < b.row.x.day ? 1 : -1));
  return out.slice(0, limit).map(({ row: { x, kind, href } }) => {
    const { more, names: _, ...rest } = x;
    return { kind, id: x.id || x.day, href, ...rest };
  });
}
