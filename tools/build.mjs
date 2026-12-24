#!/usr/bin/env node
// Builds the site into dist/.
//
//   node tools/build.mjs            from this repository's capture/ and moments/
//   node tools/build.mjs --demo     from fixtures/demo (invented data, marked on every page)
//   ... --out DIR                   into DIR, which must be empty, new or an earlier build, in place of dist/
//   ... --as-of 2026-12-15T23:00Z   as the record stood then: later captures, stories, passes and letters are
//                                   left out. For looking at the site in another state (the editor here, the
//                                   editor gone); it needs --out, so it can never be what ships. A story shows
//                                   its latest wording, which is the only one kept.
//
// Words come from moments/ (the editor) and newsletter/ (Soochiebot). Numbers come from capture/ (the
// grabber). The build only joins them: it never writes a sentence about a story and never makes up a
// figure. The front page is an edition (contract/PAPER.md): one Eastern day, ranked by the record.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deskTrace, magnitude, placesPerAccount, seriesByPost, storyNumbers } from './lib/metrics.mjs';
import { ZONE_LABEL, clockTime, dateOf, dayOf, dayBounds, dayKey, daysBetween, hourET, shortDayOf, stamp } from './lib/clock.mjs';
import { buildEdition, wasRead, indexReadings } from './lib/edition.mjs';
import { KINDS, buildPeriod, periodOf, shiftPeriod } from './lib/period.mjs';
import { linesBetween, linesEver, pulseHistory } from './lib/pulse-history.mjs';
import { loadRecord, mergeRecord } from './lib/record.mjs';
import { walk } from './lib/files.mjs';
import { AWAY_HOURS, editorState, loadPasses } from './lib/editor.mjs';
import { PAPER_CORRECTIONS, correctionLog } from './lib/corrections.mjs';
import { findIndex } from './lib/find.mjs';
import * as say from './lib/say.mjs';
import { hasWords, layoutDay, miniature } from './lib/scale.mjs';
import { LEAD, fit, lines } from './lib/fit.mjs';
import { curl, setPage } from './lib/typeset.mjs';
import { num, viewsOf } from './lib/figures.mjs';
import { fontLinks, fontPolicy, ownFonts } from './lib/fonts.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEMO = process.argv.includes('--demo');
const DATA = DEMO ? join(REPO, 'fixtures', 'demo') : REPO;
const DIST = join(REPO, 'dist');
const option = (name) => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1] ?? ''; };
const OUT = option('--out') == null ? DIST : resolve(option('--out') || '.');
// The folder is emptied before it is written, so it must be one that is ours to empty.
if (OUT !== DIST && existsSync(OUT)) {
  const held = readdirSync(OUT);
  if (held.length && !(held.includes('_headers') && held.includes('index.html') && held.includes('404.html'))) throw new Error(`--out ${OUT} is not empty and is not an earlier build`);
}
const AS_OF = option('--as-of') == null ? null : Date.parse(option('--as-of'));
if (Number.isNaN(AS_OF)) throw new Error('--as-of takes a time: 2026-12-15T23:00Z');
if (AS_OF != null && OUT === DIST) throw new Error('--as-of needs --out: dist/ is what ships, and it is the record as it is');
const by = (t) => AS_OF == null || (typeof t === 'number' ? t : Date.parse(t)) <= AS_OF;
const HOUR = 3600000;
const BINS = 24; // one for each of the last 24 hours
// The newest of those hours are early figures, drawn lighter: some of their posts have not been found yet, and some are
// carried on at the pace they were last read at. Over 187 hourly runs, 13 to 22 December 2026, these eight stood at 73
// to 88 percent of what later readings gave them, and every older hour at 83 or more. DECISIONS.md, 2026-12-23.
const EARLY = 8;
// One account holds at most this many places on the pulse, however many of its posts are large.
const PULSE_PER_ACCOUNT = 1;
// The pulse is the posts of the last 36 hours (contract/EDITOR.md). The editor drops an older one at each pass;
// the build holds the line between passes, so the page never shows a post older than its own heading says.
const PULSE_HOURS = 36;

const readJSON = (p) => JSON.parse(readFileSync(p, 'utf8'));
// The site draws the desks watched now. A retired desk has no card, no page and no total.
const DESKS = readJSON(join(REPO, 'contract', 'desks.json'));
const deskById = new Map(DESKS.desks.map((d) => [d.id, d]));
// Every recent post is read again within this many hours, or it has left the re-read list (contract/budget.json).
const REREAD = readJSON(join(REPO, 'contract', 'budget.json')).rereads.rest_every_hours;
// A count in a sentence is written as a word, and is read from the data, never typed.
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const inWords = (n) => WORDS[n] ?? String(n);
const DESK_COUNT = inWords(DESKS.desks.length);
// site.json holds the site's own words. Where they give the number of desks they say {desks}.
const SITE = JSON.parse(readFileSync(join(REPO, 'site.json'), 'utf8').replaceAll('{desks}', DESK_COUNT));

// ---------- load

// The record is read once, here, the same way tools/edition.mjs reads it (tools/lib/record.mjs). A capture file
// that is not JSON costs its own place: it is left out with a warning and the rest of the site is built.
const WHOLE = loadRecord(DATA);
const RECORD = AS_OF == null ? WHOLE : ((c) => ({ captures: c, unread: WHOLE.unread, ...mergeRecord(c) }))(WHOLE.captures.filter((c) => by(c.run.finished_at)));
const captures = RECORD.captures;
for (const f of RECORD.unread) console.warn(`warning: ${f} is not a capture the build can read: left out, the rest of the site is built`);
const records = new Map();
for (const c of captures) for (const p of c.posts ?? []) records.set(p.id, p);
const moments = walk(join(DATA, 'moments'), (n) => n.endsWith('.json')).map(readJSON).filter((m) => by(m.started_at))
  // As of an earlier time, a story cites the posts the record had by then.
  .map((m) => (AS_OF == null ? m : { ...m, posts: m.posts.filter((p) => records.has(p.id)) }));
const series = seriesByPost(captures);
// The page's clock is the record's, not the builder's: "now" is when the newest capture finished, so a build
// made twice from one record is the same site, and every "ago" on a page is measured from the as-of time it prints.
const RUN_ENDS = captures.map((c) => Date.parse(c.run.finished_at)).filter(Number.isFinite);
const NOW = RUN_ENDS.length ? Math.max(...RUN_ENDS) : Date.now();
const FROM = NOW - 24 * HOUR;

// Gate 2's ledger: what X answered about each captured post. MTS_LEDGER points the build at another
// copy of it (a test, a dry run); given with --demo it makes the demo build check its posts too.
const LEDGER_FILE = process.env.MTS_LEDGER || join(REPO, 'verified', 'posts.json');
const CHECKED = !DEMO || Boolean(process.env.MTS_LEDGER);
if (process.env.MTS_LEDGER && !existsSync(LEDGER_FILE)) throw new Error(`MTS_LEDGER names ${LEDGER_FILE}, which does not exist`);
const LEDGER = CHECKED && existsSync(LEDGER_FILE) ? readJSON(LEDGER_FILE) : {};

// What X said about a post decides what the build does with it. ok: it is shown. mismatch: X shows
// other words or another author than the record, so the record is wrong and the build stops.
// withheld, missing, or not yet asked: it is not shown and counts for nothing, the build says so
// in its log, and the rest of the site is built.
function withX(id) {
  if (!CHECKED) return 'ok';
  const r = LEDGER[id]?.result;
  return ['ok', 'mismatch', 'withheld', 'missing'].includes(r) ? r : 'unverified';
}
const WHY_UNSHOWN = { withheld: 'withheld by X (no embed without a login)', missing: 'missing on X (no post with this id)', unverified: 'not confirmed by X yet' };
let unshown = 0;
const warn = (s) => { unshown++; console.warn(`warning: ${s}`); };

// ---------- small helpers

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// X sends a few entities already encoded; decode those, then escape everything for the page.
const fromX = (s) => String(s ?? '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
function postText(p) {
  let t = fromX(p.text);
  // X appends a t.co link for attached media and for a quoted post; they are not part of the words.
  if ((p.media ?? []).length || p.quotes) t = t.replace(/(\s*https:\/\/t\.co\/\w+)+\s*$/, '');
  return esc(t).replace(/\n/g, '<br>');
}
const mag = (m) => (m == null ? 'n/a' : m.toFixed(1));
// Times on the page are Eastern time (tools/lib/clock.mjs). Stored timestamps stay in UTC.
const hhmm = clockTime;
const day = dayOf;
// The dateline: a time a reader sees names its day, "Thu 3 Dec, 10:59 ET", because a page holds posts and
// stories from more than one day and a clock time alone passes for today's. The year is written on a page that
// is kept (a story) and wherever it is not the year the page was read in.
const when = (ms, opts = {}) => `<time datetime="${new Date(ms).toISOString()}">${stamp(ms, { ref: NOW, ...opts })}</time>`;
function ago(ms) {
  const m = Math.max(0, Math.round((NOW - ms) / 60000));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
const STANDING = { established: 'Established', developing: 'Developing', disputed: 'Disputed', false: 'False', satire: 'Satire' };
const ROLE = { origin: 'Origin', voice: 'Voice', reply: 'Reply', quote: 'Quote post', official: 'Official', correction: 'Correction' };
const TREND = { rising: 'rising', fading: 'fading', steady: 'steady', new: 'new', still: 'still' };

// ---------- stories: the editor's words joined to the grabber's numbers

// A post X does not confirm comes back as { id, role, unavailable } and carries nothing from the
// record: no words, no author, no numbers.
function resolvePost(ref, who = 'story') {
  const rec = records.get(ref.id);
  if (!rec) throw new Error(`${who} cites post ${ref.id}, which no capture has recorded`);
  const x = withX(ref.id);
  if (x === 'mismatch') throw new Error(`${who} cites post ${ref.id}, which X shows differently from the record (${LEDGER[ref.id].detail ?? 'mismatch'}); change it, do not work around it`);
  if (x !== 'ok') return { id: ref.id, role: ref.role, unavailable: x };
  const list = series.get(ref.id) ?? [];
  const live = [...list].reverse().find((o) => Number.isFinite(o.views)) ?? list[list.length - 1] ?? null;
  return { ...rec, role: ref.role, now: live, readings: list, created: Date.parse(rec.created_at) };
}

const stories = moments.map((m) => {
  // `cited` is every post the story names, in its order; `posts` only those X confirms, which are
  // the ones shown in full and counted.
  const cited = m.posts.map((ref) => resolvePost(ref, `story ${m.id}`));
  for (const p of cited) if (p.unavailable) warn(`story ${m.id} cites post ${p.id}, ${WHY_UNSHOWN[p.unavailable]}: shown as unavailable, counted for nothing`);
  const posts = cited.filter((p) => !p.unavailable);
  const n = storyNumbers(posts.map((p) => p.id), series, NOW);
  const byId = new Map(cited.map((p) => [p.id, p]));
  return {
    ...m, posts, cited, n,
    started: Date.parse(m.started_at),
    origin: posts.find((p) => p.role === 'origin') ?? posts[0] ?? null,
    worlds: (m.worlds ?? []).map((w) => ({ ...w, post: byId.get(w.post) ?? null })),
    home: deskById.get(m.desks[0]),
  };
}).sort((a, b) => (b.n.magnitude ?? 0) - (a.n.magnitude ?? 0) || b.started - a.started);

// A story's id begins with the Eastern day it began (contract/EDITOR.md, since 2026-12-04; before that the UTC
// date, and those stories keep their ids). A story is never renamed once published, so this only warns: the
// page prints the day the story began whatever its address says.
const ID_DAY_SINCE = Date.parse('2026-12-05T05:00:00Z');
for (const s of stories) {
  if (s.started >= ID_DAY_SINCE && s.id.slice(0, 10) !== dayKey(s.started)) console.warn(`warning: story ${s.id} began on ${dayKey(s.started)} (Eastern) but its id says ${s.id.slice(0, 10)}: a new story is filed under the day it began`);
}

// The bulletin holds what began in the last 48 hours. An older story keeps its page and moves to the archive.
const LIVE_FOR = 48 * HOUR;
const live = stories.filter((s) => s.started >= NOW - LIVE_FOR);
const past = stories.filter((s) => s.started < NOW - LIVE_FOR).sort((a, b) => b.started - a.started);

// ---------- the pulse: single posts the editor has passed, each with the editor's line

const NEVER_SHOWN = ['private_individual', 'minor', 'nsfw', 'graphic'];
const pulseFile = join(DATA, 'pulse', 'current.json');
// Every version of the pulse the repository has committed: what the editor had written by any given time.
const HISTORY = DEMO ? [] : pulseHistory(REPO).filter((v) => by(v.t));
const PULSE = (() => {
  const now = existsSync(pulseFile) ? readJSON(pulseFile) : { items: [] };
  if (AS_OF == null || !now.updated_at || by(now.updated_at)) return now;
  // The fixture has no history, so as of an earlier time its pulse is the posts the record had by then.
  const then = HISTORY.at(-1) ?? { items: DEMO ? now.items : [], t: DEMO ? NOW : null };
  const items = then.items.filter((it) => records.has(it.id)).map((it) => ({ ...it, also: (it.also ?? []).filter((id) => records.has(id)) }));
  return { items, updated_at: then.t == null ? null : new Date(then.t).toISOString() };
})();
const storyOf = new Map();
for (const s of stories) for (const p of s.posts) if (!storyOf.has(p.id)) storyOf.set(p.id, s);

// A post on the pulse: an item, or a related post of the item `parent`.
function pulsePost(id, parent = null) {
  const what = parent ? `related post ${id} of pulse item ${parent}` : `pulse item ${id}`;
  const rec = records.get(id);
  if (!rec) throw new Error(`${what} is not in any capture`);
  const bad = (rec.flags ?? []).filter((f) => NEVER_SHOWN.includes(f));
  // A hard stop in code: whatever the editor wrote, a flagged post is never rendered.
  if (bad.length) throw new Error(`${what} is flagged ${bad.join(', ')} by the grabber and cannot be shown`);
  // A mismatch stops the build in resolvePost; a post X does not confirm is left out (null).
  const post = resolvePost({ id, role: null }, parent ? `pulse item ${parent}` : 'the pulse');
  if (!post.unavailable) return post;
  warn(`${what} is ${WHY_UNSHOWN[post.unavailable]}: left off the pulse`);
  return null;
}

const listed = (PULSE.items ?? []).map((it) => {
  const post = pulsePost(it.id);
  // The related posts are checked even when the item is left out, so a flag or a mismatch still stops the build.
  const also = (it.also ?? []).map((id) => pulsePost(id, it.id)).filter(Boolean);
  if (!post) return null;
  const n = storyNumbers([it.id], series, NOW);
  const ageH = Math.max((NOW - post.created) / HOUR, 0.05);
  return {
    ...it, post, n, ageH,
    pace: n.perHour ?? (n.views != null ? Math.round(n.views / ageH) : null), measured: n.perHour != null,
    also,
    story: storyOf.get(it.id) ?? null,
    deskInfo: deskById.get(it.desk) ?? deskById.get(post.desk),
  };
}).filter((it) => it && it.n.views != null).sort((a, b) => b.n.views - a.n.views);
// A post older than the pulse's window is left off whatever the file says, and the build says which. The age
// is measured to the newest capture, so a record that has stopped keeps the pulse it had: the page then says
// how old the record is, which is the truth about it.
const aged = listed.filter((it) => it.ageH > PULSE_HOURS);
const passed = listed.filter((it) => it.ageH <= PULSE_HOURS);

// The pulse is every corner of the internet, so no one account may fill it. Of the posts the
// editor passed, an account keeps its largest; the build says which others it held back.
// The rule is applied to each list a reader is shown: the front page here, and each desk's
// own list below, so a post held off the front still stands on its desk.
const onePlace = (list) => placesPerAccount(list, PULSE_PER_ACCOUNT, (it) => it.post.author.handle);
const { kept: pulse, held } = onePlace(passed);

// ---------- the editor: here, away, or not yet begun (tools/lib/editor.mjs)
//
// The numbers refresh with no model running, so a site whose editor has stopped looks alive. The build knows when
// it was last here and every page says so to a machine (<meta name="mts:editor">, which the alarm in
// tools/check-stale.mjs reads); the pages its words lead say it to a reader too, once it has been away six hours.
const PASSES = loadPasses(DATA)?.filter((t) => by(t)) ?? null;
const EDITOR = editorState({ passes: PASSES, pulseAt: PULSE.updated_at, storyTimes: moments.map((m) => m.updated_at).filter((t) => by(t)), now: NOW });
const readRuns = captures.filter((c) => c.run.status !== 'down').map((c) => Date.parse(c.run.finished_at)).filter(Number.isFinite);
const RUNS_SINCE = EDITOR.last == null ? 0 : readRuns.filter((t) => t > EDITOR.last).length;
const READ_RATE = say.readRate(readRuns.filter((t) => t > FROM && t <= NOW).length);
const awayNotice = (lead = null) => { const t = say.awayNotice(EDITOR, { runs: RUNS_SINCE, now: NOW, lead }); return t ? `<p class="stale" id="editor-away" role="note">${esc(t)}</p>` : ''; };

// ---------- the desks: 24 hourly figures per desk, from every post the grabber labelled with that desk

// Only posts X has confirmed feed a trace or a total. A post Gate 2 could not confirm counts for nothing.
const confirmed = (id) => withX(id) === 'ok';

const desks = DESKS.desks.map((d) => {
  const own = [...records.values()].filter((p) => p.desk === d.id && confirmed(p.id)).map((p) => ({ id: p.id, created: Date.parse(p.created_at) }));
  // Half an hour is allowed for a run that comes late.
  const bins = deskTrace(own, series, { from: FROM, to: NOW, bins: BINS, carry: (REREAD + 0.5) * HOUR });
  const mine = live.filter((s) => s.home?.id === d.id);
  // The desk's figure for the day counts posts written in the last 24 hours. An old post that a
  // reference led back to still feeds the trace by what it gained, but not the day's total.
  const fresh = own.filter((p) => p.created >= FROM);
  const total = fresh.reduce((sum, p) => { const l = (series.get(p.id) ?? []).filter((o) => Number.isFinite(o.views)).pop(); return sum + (l ? l.views : 0); }, 0);
  return { ...d, pulse: onePlace(passed.filter((it) => it.deskInfo?.id === d.id)).kept, bins, posts: fresh.length, views: total, mag: magnitude(total), stories: mine, also: live.filter((s) => s.home?.id !== d.id && s.desks.includes(d.id)), past: past.filter((s) => s.desks.includes(d.id)) };
});


// ---------- the paper: an edition for each Eastern day (contract/PAPER.md)
//
// A newspaper since Edition 3, "The Broadsheet". The front page is the latest complete day, ranked by the views its
// stories' posts gained that day; every day keeps its own front page under /edition/. The pulse is
// still the record's live instrument, and it is now Internet Pulse, at /pulse/, the middle of the switch under the nameplate.

const PAPER = readJSON(join(REPO, 'contract', 'paper.json'));
// Each post once (a field filled once, a blank never overwriting it) and every reading, indexed once for
// every edition below.
const allPosts = RECORD.posts;
const merged = new Map(allPosts.map((p) => [p.id, p]));
const READINGS = indexReadings(RECORD.observations);
const RUNS = captures.map((c) => ({ at: c.run.finished_at, status: c.run.status }));
const READ_AT = RUNS.filter((r) => r.status !== 'down').map((r) => Date.parse(r.at)).filter(Number.isFinite).sort((a, b) => a - b);
// The demo checks nothing against X unless it is given a ledger, so there every post counts.
const EDITION_LEDGER = CHECKED ? LEDGER : Object.fromEntries(allPosts.map((p) => [p.id, { result: 'ok' }]));
const linesFor = (start, end) => (DEMO
  ? Object.fromEntries((PULSE.items ?? []).map((it) => [it.id, { desk: it.desk, line: it.line }]))
  : linesBetween(HISTORY, start, end));
// And every line it ever wrote, so nothing here calls a post undescribed that somebody has described.
const EVER = linesEver(HISTORY);
const nextDay = (d) => { const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd + 1)).toISOString().slice(0, 10); };
const TODAY = dayKey(NOW);
const FIRST_DAY = RUN_ENDS.length ? dayKey(Math.min(...RUN_ENDS)) : TODAY;

const editions = [];
for (let d = FIRST_DAY; d <= TODAY; d = nextDay(d)) {
  const [s, e] = dayBounds(d);
  const letterFile = join(DATA, 'newsletter', `${d}.json`);
  const written = existsSync(letterFile) ? readJSON(letterFile) : null;
  const letter = written && (AS_OF == null || written.published <= dayKey(AS_OF)) ? written : null;
  const ed = buildEdition({ day: d, desks: DESKS, paper: PAPER, posts: allPosts, readings: READINGS, runs: RUNS, editor: PASSES, ledger: EDITION_LEDGER, moments, lines: linesFor(s, e), written: EVER, letter });
  // A day on which nothing was measured and no story began has no front page: the record did not read X enough.
  if (!ed.stories.length && !ed.counts.views) continue;
  ed.partial = d === TODAY;
  editions.push(ed);
}
const complete = editions.filter((e) => !e.partial);
const todayEd = editions.find((e) => e.partial) ?? null;
// The front page is the latest complete day with a story. On the record's first day, or after a day
// with none, it is today so far.
const frontEd = [...complete].reverse().find((e) => e.stories.length) ?? todayEd ?? complete.at(-1) ?? null;
const storyById = new Map(stories.map((s) => [s.id, s]));
const inEditions = new Map();
for (const e of editions) for (const s of e.stories) {
  if (!inEditions.has(s.id)) inEditions.set(s.id, []);
  inEditions.get(s.id).push({ day: e.edition.day, label: e.edition.label, rank: s.rank, reach: s.reach, measured: s.measured, read: wasRead(e), partial: e.partial });
}

// ---------- weeks, months and years: the sum of their days' editions (contract/PAPER.md, "Periods")
//
// Each is built from the full editions of its days, never today's partial one, so a period under way is "so far"
// through yesterday. Built in time order so each knows the one before it, for the change in each section's share.
const prevDay = (d) => { const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd - 1)).toISOString().slice(0, 10); };
const periods = Object.fromEntries(KINDS.map((kind) => [kind, []]));
const periodById = new Map();
for (const kind of KINDS) {
  for (const id of new Set(complete.map((e) => periodOf(kind, e.edition.day)))) {
    const before = periodById.get(shiftPeriod(id, -1)) ?? null;
    const p = buildPeriod({ id, editions: complete, previous: before, first: FIRST_DAY, last: prevDay(TODAY), editor: PASSES });
    periods[kind].push(p);
    periodById.set(id, p);
  }
}

// ---------- the largest posts nobody has described
//
// A post that has never had a line and is in no story is counted and never shown: its desk and its number are all a
// page may give.
// (Flagged posts are left out of these as they are of an edition.)
const onPulse = new Set((PULSE.items ?? []).map((it) => it.id));
const viewsNow = (id) => (series.get(id) ?? []).filter((o) => Number.isFinite(o.views)).at(-1)?.views ?? 0;
function undescribed(since) {
  return allPosts.filter((p) => Date.parse(p.created_at) >= since && deskById.has(p.desk) && confirmed(p.id) && !(p.flags ?? []).some((f) => NEVER_SHOWN.includes(f)))
    .map((p) => ({ desk: p.desk, views: viewsNow(p.id), worded: storyOf.has(p.id) || onPulse.has(p.id) || Object.hasOwn(EVER, p.id) }))
    .sort((a, b) => b.views - a.views);
}

// ---------- words and small parts

const groupById = new Map(DESKS.groups.map((g) => [g.id, g]));
const sectionName = (id) => groupById.get(id)?.name ?? id;
const deskName = (id) => deskById.get(id)?.name ?? id;
const groupName = (d) => sectionName(d.group);
const LONG = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const SHORT = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const longDay = (d) => LONG.format(new Date(`${d}T12:00:00Z`)).replace(',', '');
const shortDay = (d) => SHORT.format(new Date(`${d}T12:00:00Z`)).replace(',', '');
// A place in the ranking by views, or '' for a story that has none that day because its views were not measured.
const ordinal = (n) => (n == null ? '' : n === 1 ? 'Lead' : `${n}${(n % 100 > 10 && n % 100 < 14 ? '' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10]) || 'th'}`);
// A story's views on a day. Where its posts were read too little to measure any gain nobody knows them, and the page says
// that and never "0 views"; on a day X was not read at all the page has said so once, under its date, and this is ''.
const viewsIn = (e, ed, when = 'on the day') => (e.measured ? `${viewsOf(e.reach)} ${when}` : wasRead(ed) ? `views ${say.NOT_MEASURED}` : '');
// How a story in a list of a day's stories is placed: its rank, or why it has none. The figure stands at the end of the
// line and only where there is one, so a headline is not set narrow to make room for the words.
const placed = (e, ed, after = '') => (e.rank ? `${ordinal(e.rank)}${after}` : viewsIn(e, ed).replace(/^v/, 'V'));
const figureOf = (e) => (e.measured ? `<span class="num">${num(e.reach)}</span>` : '');
const dayViews = (e) => (e.read ? num(e.views) : say.NOT_MEASURED);
const dotted = (...parts) => parts.filter(Boolean).join(' · ');
// A link to a post on X, made from its id (digits only) and, where it is a plain account name, its handle.
// Nothing recorded about the post becomes part of the address.
const xUrl = (id) => {
  if (!/^\d{1,25}$/.test(String(id))) return 'https://x.com/';
  const h = merged.get(id)?.author?.handle;
  return /^[A-Za-z0-9_]{1,15}$/.test(h ?? '') ? `https://x.com/${h}/status/${id}` : `https://x.com/i/status/${id}`;
};
const deskLink = (d) => (d ? `<a class="desk" href="/desk/${d.id}/">${esc(d.name)}</a>` : '');
const xLink = (p, text, cls) => `<a${cls ? ` class="${cls}"` : ''} href="${esc(p.url)}" rel="noopener noreferrer" target="_blank">${text}</a>`;
const clock = (p) => `<time datetime="${esc(p.created_at)}">${stamp(p.created, { ref: NOW })}</time>`;
const who = (p) => `<b>${esc(fromX(p.author.name))}</b>`;
// The grabber marks a post that is much older than the copy which led to it (old_content, contract/GRABBER.md).
// The page says so beside the post's date, so an old origin is never taken for a post of the day.
const older = (p) => ((p.flags ?? []).includes('old_content') ? '<span class="role">Older post</span>' : '');
const quoted = (p) => `“${postText(p)}”`;
const numeral = (m, cls = 'num') => `<span class="${cls}"><span class="vh">Magnitude </span>${mag(m)}</span>`;
const standingTag = (s) => `<span class="stand stand-${esc(s.standing)}">${STANDING[s.standing] ?? esc(s.standing)}</span>`;
const OUTSIDE = 'Outside your worlds';
const ageOf = (h) => (h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`);
// A day key as a reader says it, with the year only when it is not the year of `ref`: Wed 2 Dec, Wed 2 Dec 2025.
const dayWords = (d, ref) => `${shortDay(d)}${d.slice(0, 4) === ref.slice(0, 4) ? '' : ` ${d.slice(0, 4)}`}`;
// When a story in an edition began, as a reader of that edition needs it. One that began that day gives its
// hour. One that began before gives its day, and how many days earlier once that is two or more, and is
// marked (began-earlier) so the page sets it apart: a story still moving from an earlier day must never pass
// for one of the day's own.
function beganIn(e, ed, { full = false } = {}) {
  const t = Date.parse(e.started_at);
  const back = daysBetween(e.began_day, ed.edition.day);
  const at = `<time datetime="${new Date(t).toISOString()}">`;
  if (back <= 0) return `<span class="began">Began ${at}${hhmm(t)} ${ZONE_LABEL}</time></span>`;
  const words = dayWords(e.began_day, ed.edition.day);
  if (back === 1) return `<span class="began began-earlier">Began ${at}${full ? `${words}, ${hhmm(t)} ${ZONE_LABEL}` : words}</time></span>`;
  return `<span class="began began-earlier">Began ${at}${words}</time>${full ? `, ${back} days earlier` : ''}</span>`;
}
const counts = (o, keys) => (o ? keys.filter((k) => o[k] != null).map((k) => `<span>${num(o[k])} ${k}</span>`).join('') : '');
const kicker = (s) => [STANDING[s.standing] ?? s.standing, ...s.desks.map(deskName)].filter(Boolean).map(esc).join(' · ');
const n_ = (n) => n.toLocaleString('en-US');
const plural = (n, one, many) => `${n_(n)} ${n === 1 ? one : many}`;

function mediaLine(p) {
  const m = (p.media ?? [])[0];
  if (!m) return '';
  const kind = { photo: 'Photo', video: 'Video', gif: 'GIF', link: 'Link', poll: 'Poll' }[m.type] ?? 'Media';
  const len = m.duration_s ? `, ${Math.floor(m.duration_s / 60)}:${String(Math.round(m.duration_s % 60)).padStart(2, '0')}` : '';
  const what = m.description ? esc(m.description) : m.link_title ? esc(m.link_title) : '';
  return `<p class="post-media"><span>${kind}${len}</span>${what}</p>`;
}

// A post on a story page: the words first, then who said them and what they have reached.
function postFigure(p, { compact = false } = {}) {
  return `<figure class="post${compact ? ' post-compact' : ''}">
  <blockquote class="post-q">${quoted(p)}</blockquote>
  ${mediaLine(p)}
  <figcaption class="by">${p.role && !compact ? `<span class="role">${ROLE[p.role] ?? esc(p.role)}</span>` : ''}${older(p)}${who(p)}<span>@${esc(p.author.handle)} · ${clock(p)}</span>${counts(p.now, ['views', 'likes', 'reposts', 'replies'])}${xLink(p, 'Open on X', 'open')}</figcaption>
</figure>`;
}

// A cited post X does not confirm, in its place: the note and the id, and nothing from the record.
// A post X has no answer for gets no link, since there is nothing at the other end.
const UNAVAILABLE = {
  withheld: 'X will not show this post without a login, so it is not shown here and its numbers are not counted.',
  missing: 'X has no post with this id now, so it is not shown here and its numbers are not counted.',
  unverified: 'This post has not been confirmed with X yet, so it is not shown here and its numbers are not counted.',
};
function unavailableFigure(p, { compact = false } = {}) {
  const link = p.unavailable === 'missing' ? `<span>Post ${esc(p.id)}</span>` : `<a class="open" href="https://x.com/i/status/${esc(p.id)}" rel="noopener noreferrer" target="_blank">Post ${esc(p.id)} on X</a>`;
  return `<figure class="post post-gone${compact ? ' post-compact' : ''}" data-unavailable="${esc(p.unavailable)}">
  <p class="post-note"><span class="lab">Unavailable on X</span> ${UNAVAILABLE[p.unavailable]}</p>
  <figcaption class="by">${p.role && !compact ? `<span class="role">${ROLE[p.role] ?? esc(p.role)}</span>` : ''}${link}</figcaption>
</figure>`;
}
const citedFigure = (p, opts) => (p.unavailable ? unavailableFigure(p, opts) : postFigure(p, opts));

// How a related post stands to the one it is shown under, read from the grabber's own links.
function relation(main, p) {
  if (p.reply_to && p.reply_to === main.id) return 'A reply';
  if (main.quotes && main.quotes === p.id) return 'The post it quotes';
  if (p.quotes && p.quotes === main.id) return 'A quote post';
  if (main.reply_to && main.reply_to === p.id) return 'The post it answers';
  return 'Related';
}
function relatedPost(main, p) {
  const views = p.now?.views;
  return `<figure class="rel-it">
  <figcaption class="lab">${relation(main, p)}</figcaption>
  <blockquote class="rel-q">${quoted(p)}</blockquote>
  <p class="rel-by">${older(p)} ${who(p)} ${xLink(p, `@${esc(p.author.handle)}`)} · ${clock(p)}${views != null ? ` · ${viewsOf(views)}` : ''}</p>
</figure>`;
}
const storyLink = (it) => (it.story ? `<a class="story-link" href="/story/${esc(it.story.id)}/">The researched story</a>` : '');

// ---------- Internet Pulse (/pulse/): the largest posts right now

function leadBlock(it) {
  const d = it.deskInfo, p = it.post;
  const facts = [['Views', num(it.n.views)]];
  if (it.pace != null) facts.push([it.measured ? 'Views an hour' : 'Views an hour, average', num(it.pace)]);
  facts.push(['Age', ageOf(it.ageH)]);
  return `<section class="lead" id="p-${esc(it.id)}" aria-label="The largest post on the pulse" data-views="${it.n.views}" data-desks="${esc(d?.id ?? '')}">
  <div class="lead-fig">
    <p class="lead-top"><span class="lab">The largest post on the pulse</span>${deskLink(d)}<span class="out">${OUTSIDE}</span></p>
    <p>${numeral(it.n.magnitude, 'big')}</p>
    <p class="lab lab-quiet">Magnitude: the base ten log of views</p>
    <dl class="facts">${facts.map(([k, v]) => `<div><dt class="lab">${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
  </div>
  <div>
    <p class="lead-line">${esc(it.line)}</p>
    <blockquote class="lead-q">${quoted(p)}</blockquote>
    <p class="by">${who(p)}<span>@${esc(p.author.handle)} · ${clock(p)}</span>${counts(p.now, ['likes', 'reposts', 'replies'])}${storyLink(it)}${xLink(p, 'Open on X', 'open')}</p>
    ${it.also.length ? `<div class="rel">${it.also.map((x) => relatedPost(p, x)).join('')}</div>` : ''}
  </div>
</section>`;
}

function pulseItem(it) {
  const d = it.deskInfo, p = it.post;
  const pace = it.pace == null ? '' : ` · ${it.measured ? 'gaining' : 'averaging'} ${num(it.pace)} an hour`;
  const more = it.also.length ? `<details class="more"><summary>+${it.also.length} related ${it.also.length === 1 ? 'post' : 'posts'}</summary><div class="more-list">${it.also.map((x) => relatedPost(p, x)).join('')}</div></details>` : '';
  return `<li class="it" id="p-${esc(it.id)}" data-views="${it.n.views}" data-pace="${Math.round(it.pace ?? 0)}" data-start="${p.created}" data-desks="${esc(d?.id ?? '')}">
  <div class="hd">
    ${numeral(it.n.magnitude)}
    <div class="hd-side"><p class="hd-row">${deskLink(d)}<span class="out">${OUTSIDE}</span></p><p class="meta">${viewsOf(it.n.views)}${pace} · ${ageOf(it.ageH)} old</p></div>
  </div>
  <p class="line">${esc(it.line)}</p>
  <blockquote class="q">${quoted(p)}</blockquote>
  <div class="by">${xLink(p, `${who(p)} <span>@${esc(p.author.handle)} · ${clock(p)}</span>`)}${more}${storyLink(it)}${xLink(p, 'Open on X', 'open')}</div>
</li>`;
}
const pulseList = (list, id) => `<ol class="pg"${id ? ` id="${id}"` : ''}>${list.map(pulseItem).join('')}</ol>`;

// A desk's last 24 hours as 24 bars: the views gained in each hour, drawn against that desk's own busiest hour
// of the 24, so the bars show when the desk moved. How large the desk is, against the others, is the magnitude
// beside its name. (Until 2026-12-04 every desk shared one log scale from a thousand views an hour to ten
// million. By December most desks gained over a million every hour, the scale had nowhere left to go, and
// nineteen cards drew the same black block.) An hour with nothing is a faint tick, the first bar of today stands
// apart, so a reader can see where yesterday stops, and the early figures are lighter.
//
// The bars end when the last run did, so midnight falls inside one, and the gap stands at the nearer end of it. When
// that is an end of the row there is no gap to show, and the words do not speak of one.
const FIRST_TODAY = ((i) => (i > 0 && i < BINS ? i : null))(Math.round((dayBounds(TODAY)[0] - FROM) / ((NOW - FROM) / BINS)));
const DESK_BARS = say.deskBars(EARLY, { gap: FIRST_TODAY != null });
function bars(d, max = 40) {
  const top = Math.max(...d.bins, 1);
  return d.bins.map((v, i) => {
    const said = i === BINS - 1 ? 'the last hour' : `${BINS - i} h ago`;
    const early = i >= BINS - EARLY;
    const cls = [v > 0 ? '' : 'off', early ? 'early' : '', i === FIRST_TODAY ? 'mid' : ''].filter(Boolean).join(' ');
    return `<i style="height:${v > 0 ? Math.max(2, Math.round((max * v) / top)) : 1}px"${cls ? ` class="${cls}"` : ''} title="${esc(d.name)}, ${said}: ${viewsOf(Math.round(v))} an hour${early ? ', an early figure' : ''}"></i>`;
  }).join('');
}
// On the wire a card is a switch (this is one of my worlds); everywhere else it is a link.
function deskCard(d, { link = false } = {}) {
  const quiet = d.posts === 0;
  const inner = `<span class="dk-top"><span class="dk-name">${esc(d.name)}</span><span class="dk-mag${quiet ? ' is-quiet' : ''}">${quiet ? 'quiet' : mag(d.mag)}</span></span>
  <span class="dk-bars" aria-hidden="true">${bars(d)}</span>
  <span class="dk-meta"><span>${d.code} · ${esc(groupName(d))}</span><span>${quiet ? 'no posts' : `${viewsOf(d.views)}`}</span></span>`;
  if (!link) return `<button type="button" class="dk" data-desk="${d.id}" aria-pressed="false">${inner}</button>`;
  const top = d.pulse[0]?.line ?? d.stories[0]?.title ?? d.scope.split(':')[0];
  return `<a class="dk" id="desk-${d.id}" href="/desk/${d.id}/">${inner}<span class="dk-line">${esc(top)}</span></a>`;
}

function spark(s, w = 200, h = 44) {
  if (!s.posts.length) return `<p class="spark-wait">No reading yet.</p>`;
  const pts = [];
  for (const p of s.posts) for (const o of p.readings) if (Number.isFinite(o.views)) pts.push(o.at);
  const born = Math.min(...s.posts.map((p) => p.created));
  const times = [...new Set([born, ...pts])].sort((a, b) => a - b);
  if (times.length < 2) return `<p class="spark-wait">No reading yet.</p>`;
  const total = (t) => s.posts.reduce((sum, p) => { const r = p.readings.filter((o) => o.at <= t && Number.isFinite(o.views)).pop(); return sum + (r ? r.views : 0); }, 0);
  const ys = times.map(total), max = Math.max(...ys, 1), t0 = times[0], span = times[times.length - 1] - t0 || 1;
  const d = times.map((t, i) => `${i ? 'L' : 'M'}${(((t - t0) / span) * w).toFixed(1)} ${(h - 2 - (ys[i] / max) * (h - 6)).toFixed(1)}`).join('');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Views over time, from ${num(ys[0])} to ${num(ys[ys.length - 1])}"><path d="${d}"/></svg>`;
}

function worldsBlock(s, open) {
  if (!s.worlds.length) return '';
  const count = ['', 'one world', 'two worlds', 'three worlds', 'four worlds'][s.worlds.length] ?? `${s.worlds.length} worlds`;
  return `<details class="worlds"${open ? ' open' : ''}>
  <summary>Seen from ${count}</summary>
  <div class="worlds-grid">${s.worlds.map((w) => `<div class="world"><h4>${esc(w.name)}</h4><p>${esc(w.sees)}</p>${w.post ? citedFigure(w.post, { compact: true }) : ''}</div>`).join('')}</div>
  ${s.common ? `<div class="common"><h4>On the record</h4><p>${esc(s.common)}</p></div>` : ''}
</details>`;
}

function storyMeta(s) {
  return `<p class="hd-row">${s.desks.map((id) => deskLink(deskById.get(id))).join('')}<span class="meta">Began ${when(s.started)} · ${ago(s.started)}</span>${standingTag(s)}<span class="out">${OUTSIDE}</span></p>`;
}
// When a story's numbers were last read from X: the newest reading of any of its posts, or null.
function lastReadAt(s) {
  let t = null;
  for (const p of s.posts) for (const o of p.readings) if (Number.isFinite(o.views) && (t == null || o.at > t)) t = o.at;
  return t;
}
// A story is being read while its newest reading is no older than this. After that its hourly figure is not
// "0 views an hour", it is unknown: its posts have left the re-read list, and the page says when they were last read.
const READ_LATELY = 3 * HOUR;
const readLately = (s) => { const t = lastReadAt(s); return t != null && NOW - t <= READ_LATELY; };
const lastRead = (s) => { const t = lastReadAt(s); return t == null ? 'n/a' : when(t); };
function magBlock(s) {
  const live = readLately(s);
  const rate = live && s.n.perHour != null ? `<span class="rate">${viewsOf(s.n.perHour)} an hour</span>` : '';
  const trend = live ? `<span class="trend">${TREND[s.n.trend]}</span>` : lastReadAt(s) != null ? `<span class="trend">as last read, ${stamp(lastReadAt(s), { ref: NOW })}</span>` : '';
  return `<div class="story-fig">${numeral(s.n.magnitude)}<span class="lab">magnitude</span>${trend}${rate}</div>`;
}
function storyRow(s, i) {
  return `<li class="story" id="s-${esc(s.id)}" data-mag="${s.n.magnitude ?? 0}" data-rate="${s.n.perHour ?? 0}" data-start="${s.started}" data-desks="${esc(s.desks.join(' '))}">
  ${magBlock(s)}
  <div class="story-body">
    ${storyMeta(s)}
    <h3><a href="/story/${esc(s.id)}/">${esc(s.title)}</a></h3>
    <p class="dek">${esc(s.dek)}</p>
    ${s.origin ? postFigure(s.origin) : ''}
    ${worldsBlock(s, i < 4)}
  </div>
  <aside class="story-side">
    ${spark(s)}
    <dl class="facts"><div><dt class="lab">Views</dt><dd>${num(s.n.views)}</dd></div><div><dt class="lab">Posts tracked</dt><dd>${s.posts.length}</dd></div></dl>
    <a href="/story/${esc(s.id)}/">Full story</a>
  </aside>
</li>`;
}
// A story as one ruled line: its magnitude, its title, where it sits and how it stands.
// `date` is left off where the list already stands under its day (the back issues).
function storyLine(s, { dek = false, date = true } = {}) {
  const where = s.desks.map((id) => deskById.get(id)?.name).filter(Boolean).map(esc).join(' · ');
  const began = date ? `<span class="st-when">${when(s.started)}</span>` : '';
  return `<li><a class="st" href="/story/${esc(s.id)}/"><span class="st-mag">${mag(s.n.magnitude)}</span><span class="st-title">${esc(s.title)}${dek ? `<span class="st-dek">${esc(s.dek)}</span>` : ''}</span><span class="st-side">${began}<span class="lab lab-quiet">${where}</span>${standingTag(s)}</span></a></li>`;
}
const empty = (title, text = '', h = 'h3') => `<div class="empty"><${h}>${title}</${h}>${text ? `<p>${text}</p>` : ''}</div>`;
// No story from the last 48 hours: why, and the way to the newest there is.
const NEWEST = [...stories].sort((a, b) => b.started - a.started)[0] ?? null;
function noStories({ link = true } = {}) {
  const e = say.emptyStories({ stories: stories.length, hours: LIVE_FOR / HOUR, newest: NEWEST, now: NOW });
  return empty(esc(e.title), NEWEST && !link ? esc(e.text) : NEWEST ? `${esc(e.text)} <a href="/story/${esc(NEWEST.id)}/">${esc(NEWEST.title)}</a>` : '');
}
const sortBar = (keys) => `<div class="sort" role="group" aria-label="Order">${keys.map(([key, label], i) => `<button type="button" data-sort="${key}" aria-pressed="${i ? 'false' : 'true'}">${label}</button>`).join('')}</div>`;

// ---------- the page shell: ears, nameplate, dateline, sections

// The bar under the nameplate, in two halves: the news by section, then the ways into the record.
const SECTIONS = DESKS.groups.map((g) => [`/section/${g.id}/`, g.name]);
const RECORD_PAGES = [['/stories/', 'Stories'], ['/worlds/', 'Worlds'], ['/desks/', 'Desks'], ['/archive/', 'Back issues'], ['/find/', 'Find'], ['/about/', 'About']];
const FONTS = ownFonts(join(REPO, 'site', 'fonts'));
// The accounts the paper writes about: the authors of every post a story cites or the editor has described.
const ACCOUNTS = new Set([...stories.flatMap((x) => x.posts.map((p) => p.id)), ...Object.keys(EVER), ...(PULSE.items ?? []).map((it) => it.id)].map((id) => merged.get(id)?.author?.handle).filter(Boolean));

// `article` is a story's own dates, for whatever reads the page for a person: a link preview, a reader app.
// `notice` is the editor's absence, on the pages its words lead (awayNotice above); '' everywhere else.
function page({ title, description, path, body, current, edition = null, front = false, mode = 'paper', article = null, notice = '' }) {
  const modes = [['paper', '/', 'The Paper'], ['pulse', '/pulse/', 'Internet Pulse'], ['newsletter', '/newsletter/', 'The Newsletter']]
    .map(([key, href, label]) => `<a href="${href}"${key === mode ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  const nav = (list) => list.map(([href, label]) => `<a href="${href}"${current === href ? ' aria-current="page"' : ''}>${esc(label)}</a>`).join('');
  const asof = `<time id="asof" datetime="${new Date(NOW).toISOString()}">${hhmm(NOW)} ${ZONE_LABEL} · ${day(NOW)}</time>`;
  const left = mode === 'newsletter' ? 'The Newsletter<br>A letter a day by Soochiebot' : mode === 'pulse' ? `Internet Pulse<br>The largest posts on X${READ_RATE.endsWith('every hour') ? ', read hourly' : ''}` : edition ? `${edition.partial ? 'Today, so far' : 'Morning edition'}<br>${edition.partial ? longDay(edition.edition.day) : `Published ${longDay(nextDay(edition.edition.day))}`}` : `Monitoring the Situation<br>${esc(SITE.line)}`;
  const plate = front
    ? `<h1 class="plate"><a href="/"><span class="plate-name">Monitoring the Situation</span></a></h1>`
    : `<p class="plate plate-s"><a href="/"><span class="plate-name">Monitoring the Situation</span></a></p>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${DEMO ? '<meta name="robots" content="noindex">' : ''}
${SITE.url ? `<link rel="canonical" href="${esc(SITE.url + path)}">\n<meta property="og:url" content="${esc(SITE.url + path)}">\n<meta property="og:image" content="${esc(SITE.url)}/og.png">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta property="og:image:alt" content="${esc(SITE.name)}: ${esc(SITE.line)}">` : ''}
<meta property="og:site_name" content="${esc(SITE.name)}">
<meta property="og:type" content="${article ? 'article' : 'website'}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
${article ? `<meta property="article:published_time" content="${esc(article.published)}">\n<meta property="article:modified_time" content="${esc(article.modified)}">` : ''}
<meta name="twitter:card" content="summary_large_image">
<meta name="mts:editor" content="${EDITOR.last == null ? 'never' : new Date(EDITOR.last).toISOString()}">
<meta name="color-scheme" content="light">
<meta name="theme-color" content="#f2eee4">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
${fontLinks(FONTS)}
<link rel="stylesheet" href="/styles.css">
<script src="/app.js" defer></script>
</head>
<body>
${setPage(`<a class="skip" href="#main">Skip to the paper</a>
${DEMO ? '<p class="demo">Design test. Every story and post below is invented. Only the pinned post is real.</p>' : ''}
<div class="paper">
<header>
  <div class="ears">
    <p class="ear">${left}</p>
    <p class="ear-c">“${esc(SITE.pinned.text)}” <a href="/about/">${esc(SITE.pinned.name)}, pinned: why this paper exists</a></p>
    <p class="ear ear-r">As of ${asof}<span class="ear-rate">${READ_RATE}</span></p>
  </div>
  ${plate}
  <nav class="mode" aria-label="Read it as">${modes}</nav>
  <div class="bar"><nav class="secnav" aria-label="Sections">${nav(SECTIONS)}</nav><nav class="secnav secnav-record" aria-label="The record">${nav(RECORD_PAGES)}</nav></div>
</header>
<p class="stale" id="stale" role="status" hidden></p>
${notice}
<main id="main">
${body}
</main>
<footer class="foot">
  <div class="foot-method"><p class="lab">How this paper is made</p>${SITE.method.map((m) => `<p>${esc(m)}</p>`).join('')}<p>Soochiebot, a program set to sound like Sean Sooch, writes the Newsletter: one letter a day, from this record and nothing else, labelled where it appears.</p></div>
  <p class="foot-links"><a href="/about/">About the paper</a><a href="/archive/">Back issues</a><a href="/find/">Find a story</a><a href="/corrections/">Corrections</a>${periods.year.length ? `<a href="/year/${periods.year.at(-1).period.id}/">The year ${periods.year.at(-1).period.id}</a>` : ''}<a href="https://seansooch.dev/">seansooch.dev</a></p>
  <p class="foot-made">Edition 4, Claude Opus 5.6, December 2026.</p>
</footer>
</div>`, { accounts: ACCOUNTS })}
</body>
</html>
`;
}

const head = ({ label, title, dek = '', extra = '', fig = '' }) => `<section class="head">
  <div><p class="lab">${label}</p><h1>${title}</h1>${dek ? `<p class="dek">${dek}</p>` : ''}${extra}</div>
  ${fig ? `<div class="head-fig">${fig}</div>` : ''}
</section>`;

// ---------- an edition: the front page of one day

// The day an edition covers, set where nobody can miss it: the day itself as a heading, what kind of day it is
// (the last full one, or today so far), the days either side, and any long stretch in which the record was not
// read, or the whole of it with no editor. The front page of a morning is yesterday's edition; this
// is what says so.
function readNote(ed) {
  const d = ed.edition.day, [start, end] = dayBounds(d);
  const next = READ_AT.find((t) => t >= end) ?? null, by = READ_AT.findLast((t) => t < end) ?? null;
  // What is gained after a day's last reading counts toward the next day only where that day was read and has an
  // edition: a day that was not, or that came to nothing, passes nothing on.
  const onward = next != null && by != null && next < dayBounds(nextDay(d))[1] && editionOf.has(nextDay(d)) && end - by <= (PAPER.base_hours ?? 24) * HOUR;
  return say.dayRead({ coverage: ed.coverage, start, end, last: READ_AT.findLast((t) => t < start) ?? null, by, next, onward, partial: ed.partial });
}
function gapNotes(ed, { front = false } = {}) {
  const read = readNote(ed);
  // While the editor is away the front page has the notice over it, and does not say the same twice.
  const editor = ed.partial || (front && EDITOR.away) ? '' : say.dayEditor(ed.editor, { began: ed.counts.began, ref: dayBounds(ed.edition.day)[0] });
  return read || editor ? `<p class="gap" role="note">${esc([read, editor].filter(Boolean).join(' '))}</p>` : '';
}
// The week, month and year a day belongs to, where they have a page.
function periodLinks(d) {
  const names = { week: (p) => `The week of ${p.period.label}`, month: (p) => p.period.label, year: (p) => `The year ${p.period.label}` };
  const links = KINDS.map((kind) => periodById.get(periodOf(kind, d))).filter(Boolean)
    .map((p) => `<a href="/${p.period.kind}/${p.period.id}/">${esc(names[p.period.kind](p))}${p.period.so_far ? ', so far' : ''}</a>`);
  return links.length ? `<p class="dl-periods">${links.join('')}</p>` : '';
}
function dateline(ed, { front = false } = {}) {
  const d = ed.edition.day;
  const i = editions.indexOf(ed);
  const prev = editions[i - 1], next = editions[i + 1];
  const turn = [prev ? `<a href="/edition/${prev.edition.day}/" rel="prev">‹ <span>${esc(shortDay(prev.edition.day))}</span></a>` : '',
    next ? `<a href="/edition/${next.edition.day}/" rel="next"><span>${esc(shortDay(next.edition.day))}${next.partial ? ', so far' : ''}</span> ›</a>` : ''].filter(Boolean).join('');
  const kind = ed.partial
    ? `Today so far, from midnight to ${hhmm(NOW)} ${ZONE_LABEL}. The day is still being read.`
    : `${front ? 'The last full day' : 'The full day'}, by Eastern time.`;
  // The day names its own page. On the front page the nameplate does, and the day is a part of it.
  const h = front ? 'h2' : 'h1';
  return `<section class="dateline" aria-label="${ed.partial ? 'Today so far' : 'The edition'}">
  <${h} class="dl-day"><time datetime="${d}">${esc(longDay(d))}</time></${h}>
  <p class="dl-kind">${kind}</p>
  ${turn ? `<nav class="dl-turn" aria-label="Other days">${turn}</nav>` : ''}
  ${gapNotes(ed, { front })}
</section>`;
}
// What the day came to, over the drawing of it: the posts that gained its views, which are the ones drawn, then the
// posts written on it, which are fewer. (One figure called "confirmed" stood here for the second and was read as the
// first: 1,117 over a drawing of 3,007.)
// Of a day X was not read on it gives only what has been found since: its views are not known, and are not nought.
function dayCounts(ed) {
  const c = ed.counts, known = wasRead(ed);
  const read = ed.coverage && known ? `<span>Read ${plural(ed.coverage.runs, 'time', 'times')}</span>` : '';
  const edited = ed.editor && !(ed.partial && !ed.editor.passes) ? `<span>${say.editorCount(ed.editor)}</span>` : '';
  const views = known ? `<span>${viewsOf(c.views)} on the day</span><span>${plural(c.gained, 'post', 'posts')} gained them</span>` : '';
  return `<p class="folio">${views}<span>${plural(c.posts, 'post', 'posts')} written that day${known ? '' : ' and found later'}, by ${plural(c.accounts, 'account', 'accounts')}</span>${say.storyCounts(c).map((t) => `<span>${t}</span>`).join('')}${read}${edited}</p>`;
}

// ---------- today so far: what has begun since midnight, kept apart from the edition printed under it
//
// A reader who opens the paper at noon wants the hours since midnight too, and must never take them for
// yesterday's edition or the edition for them. This box is the paper's stop press: it is dated, says where its
// day stops, and lists the stories that began today apart from those still moving from an earlier day. (Until
// 2026-12-04 this was one list ranked by the day's views, and at noon every story on it had begun the day
// before: yesterday's stories have had all morning, today's an hour or two.)
function todayBox() {
  const ed = todayEd;
  if (!ed || ed === frontEd) return '';
  const d = ed.edition.day;
  const [start] = dayBounds(d);
  const title = (e) => esc(storyById.get(e.id).title);
  const fresh = ed.stories.filter((e) => e.began_day === d);
  const moving = ed.stories.filter((e) => e.began_day !== d && e.reach > 0);
  const row = (e, meta) => `<li><a href="/story/${esc(e.id)}/">${title(e)}</a><span class="meta">${meta}</span></li>`;
  const began = fresh.length
    ? `<ol class="today-list">${fresh.slice(0, 4).map((e) => row(e, `${dotted(beganIn(e, ed), viewsIn(e, ed, 'so far'))}`)).join('')}</ol>${fresh.length > 4 ? `<p class="meta">and ${plural(fresh.length - 4, 'more', 'more')} on <a href="/edition/${d}/">today's page</a></p>` : ''}`
    : `<p class="today-none">No story that began today has been written.</p>`;
  const still = moving.length
    ? `<ol class="today-list">${moving.slice(0, 3).map((e) => row(e, `${beganIn(e, ed)} · ${viewsOf(e.reach)} today`)).join('')}</ol>`
    : `<p class="today-none">${wasRead(ed) ? 'No story from an earlier day has gained views since midnight.' : esc(readNote(ed))}</p>`;
  // The pulse is ranked by views, so the first post written since midnight is the largest of them. With none there,
  // the largest that has no words is given as a desk and a number.
  const post = pulse.find((it) => it.post.created >= start);
  const top = post ? null : undescribed(start).find((p) => !p.worded && p.views) ?? null;
  const largest = `<div class="today-col"${post ? ` data-desks="${esc(post.deskInfo?.id ?? '')}"` : ''}><h3 class="lab">Largest post written today</h3>${post
    ? `<p class="today-line">${esc(post.line)}</p><p class="meta">${xLink(post.post, `@${esc(post.post.author.handle)}`)} · ${clock(post.post)} · ${viewsOf(post.n.views)}</p>`
    : `<p class="today-none">${esc(say.largestToday({ pulse: pulse.length, top: top && { views: viewsOf(top.views), desk: deskName(top.desk) } }))}</p>`}</div>`;
  // Closed, the box is one line: its day, and the largest story that began in it. An older one is never put here.
  return `<section class="today" aria-labelledby="today-h">
  <details>
  <summary><h2 id="today-h">Today so far</h2><span class="today-when"><time datetime="${d}">${esc(shortDay(d))}</time>, midnight to <time datetime="${new Date(NOW).toISOString()}">${hhmm(NOW)} ${ZONE_LABEL}</time></span><span class="today-first">${fresh.length ? `<b>${title(fresh[0])}</b>${fresh.length > 1 ? ` <span class="meta">and ${n_(fresh.length - 1)} more</span>` : ''}` : 'No story that began today has been written.'}</span></summary>
  <div class="today-cols">
    <div class="today-col"><h3 class="lab">Began today</h3>${began}</div>
    <div class="today-col"><h3 class="lab">Still moving from earlier</h3>${still}</div>
    ${largest}
  </div>
  <p class="today-more"><a href="/edition/${d}/">Today as a front page</a><a href="/pulse/">Internet Pulse: the posts of the last ${PULSE_HOURS} hours</a></p>
  </details>
</section>`;
}

// A described post in an edition. It says when it was written: the list is ranked by the day's views, and a
// post written the evening before can lead it.
function itemBlock(p, { big = true } = {}) {
  const written = p.created_at ? ` · ${when(Date.parse(p.created_at))}` : '';
  return `<div class="item" data-desks="${esc(p.desk)}">
    ${big ? `<span class="big">${num(p.views)}</span>` : ''}
    <p class="line">${esc(p.line)}</p>
    <p class="who">${big ? '' : `${viewsOf(p.views)} · `}<a href="${esc(xUrl(p.id))}" rel="noopener noreferrer" target="_blank">@${esc(p.handle ?? 'post')}</a> · ${esc(deskName(p.desk))}${written}</p>
  </div>`;
}

function leadArticle(ed) {
  const e = ed.stories[0];
  const s = storyById.get(e.id);
  const what = s.what.slice(0, 3);
  // A day keeps its numbers, and a story keeps only its latest wording: on the page of an earlier day, the lead
  // says when the words under it were written.
  const updated = Date.parse(s.updated_at);
  const later = dayKey(updated) > ed.edition.day ? `<span>As written up on ${shortDayOf(updated)}</span>` : '';
  const worlds = s.worlds.length ? `<div class="box"><span class="lab">Seen from ${s.worlds.length === 1 ? 'one world' : `${inWords(s.worlds.length)} worlds`}</span><ul>${s.worlds.map((w) => `<li><b>${esc(w.name)}.</b> ${esc(w.sees)}</li>`).join('')}</ul></div>` : '';
  const common = s.common ? `<div class="box"><span class="lab">On the record</span><p>${esc(s.common)}</p></div>` : '';
  return `<article id="lead" data-desks="${esc(s.desks.join(' '))}">
    <p class="kicker">${kicker(s)}</p>
    <h2 class="lead-h"><a href="/story/${esc(s.id)}/">${esc(s.title)}</a></h2>
    <p class="dek">${esc(s.dek)}</p>
    <p class="byline">${beganIn(e, ed, { full: true })}<span>${esc(say.leadStanding(ed.editor, { read: e.measured, stories: ed.stories.length }))}</span><span>${e.measured ? `${viewsOf(e.reach)} on the day across ${plural(e.posts.length, 'post', 'posts')}` : `Views ${say.NOT_MEASURED}`}</span><span>${plural((s.sources ?? []).length, 'source', 'sources')}</span>${later}</p>
    <div class="cols">
      ${what.map((t, i) => `<p${i ? '' : ' class="drop"'}>${esc(t)}</p>`).join('')}
      ${worlds}${common}
      ${s.next ? `<p><b>What to watch.</b> ${esc(s.next)}</p>` : ''}
    </div>
    <p class="more-link"><a href="/story/${esc(s.id)}/">${s.what.length > what.length ? 'The full story, its posts and its sources' : 'Its posts and its sources'}</a></p>
  </article>`;
}

// The day in sixty seconds, drawn against the clock: each of the five largest stories with the views it gained
// in each Eastern hour. A story that began that day starts where it began; one still moving from an earlier day
// runs in from midnight and says the day it began. Each row is drawn against its own busiest hour, as a desk's
// bars are: the bars say when a story moved, and the figure beside them says how far. (On one shared scale the
// lead's peak flattened the other four to a line.) On a day still in progress the hours not yet reached are
// left open. On a day X was not read on there is nothing to draw and nothing to rank: the stories that began on it
// are listed in that order, and the key says so.
function briefing(ed) {
  const brief = ed.stories.slice(0, PAPER.briefing);
  if (!brief.length) return '';
  const reached = ed.partial ? hourET(NOW) : 23;
  const bars = (e) => { const top = Math.max(1, ...e.hours); return e.hours.map((v, h) => `<i${h > reached ? ' class="ahead"' : v > 0 ? '' : ' class="off"'}${v > 0 ? ` style="height:${Math.max(3, Math.round((100 * v) / top))}%"` : ''}></i>`).join(''); };
  const known = brief[0].measured, one = brief.length === 1;
  const key = known
    ? `The ${one ? 'largest story' : `${inWords(brief.length)} largest stories`}${ed.partial ? ' so far' : ''}, hour by hour, each against its own busiest hour.`
    : `${one ? 'The story that began on this day. Its' : `${ed.stories.length > brief.length ? `The first ${inWords(brief.length)}` : `The ${inWords(brief.length)}`} stories that began on this day, in the order they began. Their`} views were ${say.NOT_MEASURED}.`;
  const busiest = (e) => { const m = Math.max(...e.hours); return m > 0 ? `<span class="vh">, busiest in the hour from ${String(e.hours.indexOf(m)).padStart(2, '0')}:00 ${ZONE_LABEL}</span>` : ''; };
  return `<section class="brief" aria-labelledby="brief-h">
  <h2 id="brief-h">The day in sixty seconds</h2>
  <p class="brief-key">${key}</p>
  <ol>${brief.map((e, i) => `<li><a href="${i ? `/story/${esc(e.id)}/` : '#lead'}"><span class="rank-n">${known ? e.rank ?? '' : i + 1}</span><span class="brief-t">${esc(storyById.get(e.id).title)}</span>${beganIn(e, ed, { full: true })}${e.measured ? `<span class="hbars" aria-hidden="true">${bars(e)}</span><span class="num">${viewsOf(e.reach)}${busiest(e)}</span>` : known ? `<span class="num num-un">${viewsIn(e, ed)}</span>` : ''}</a></li>`).join('')}</ol>
  ${known ? '<p class="haxis" aria-hidden="true"><span class="haxis-in"><span>midnight</span><span class="six">6 a.m.</span><span>noon</span><span class="six">6 p.m.</span><span>midnight</span></span></p>' : ''}
</section>`;
}

// ---------- the day to scale: one page on which area is views (tools/lib/scale.mjs)
//
// Six columns as wide as each section's share of the day, each box as large as the views it gained. Where the
// paper has words they are set in the box, as large as they fit (tools/lib/fit.mjs); where nobody has written
// anything the box stays blank, with its number and its desk. It is a front page with holes in it. On a phone the
// columns become bands. Both settings are in the one set of boxes: `x y w h` on a wide page, `a b c d` on a
// narrow one, as shares of the section they stand in, so stretching the page keeps every area in proportion.
const SHEET = { wide: { width: 1280, height: 1180, by: 'columns' }, narrow: { width: 343, height: 1500, by: 'rows' } };
const PAD = 7, NUMBER = 19; // what the sheet leaves round the words, and for the number under them (.bx)
// The sheet is set three times, for a wide window, a narrower one, and one so narrow the columns become bands
// (.sc-b in site/styles.css). `shapes` are the sizes it takes in each, at its narrowest and less its rules: as it
// loses width it gains height. The boxes are the same; what changes is how large the words are, and which boxes have room for any.
const SETTINGS = [
  { id: 'a', sheet: SHEET.wide, shapes: [[1140, 1180]], story: 58, line: 21 },
  { id: 'b', sheet: SHEET.wide, shapes: [[988, 1340], [914, 1500]], story: 58, line: 21 },
  { id: 'c', sheet: SHEET.narrow, shapes: [[324, 1500]], story: 32, line: 17 },
];
// A side of a box, as a share of the section it stands in, in hundredths of a per cent. Two boxes that meet share the
// side, so it is rounded once, and a box's width and height are what is left between its sides. (Each figure used to
// be rounded on its own. A box could then start above the end of the one over it and paint out the rule between
// them, and two posts read as one box with two numbers: 120 places in 71 editions.)
const side = (at, from, whole) => Math.round((1e4 * (at - from)) / whole + 1e-6);
const pc = (hundredths) => `${hundredths / 100}%`;
function sides(box, within, [x, y, w, h]) {
  const [l, t, r, b] = [side(box.x, within.x, within.w), side(box.y, within.y, within.h), side(box.x + box.w, within.x, within.w), side(box.y + box.h, within.y, within.h)];
  return `--${x}:${pc(l)};--${y}:${pc(t)};--${w}:${pc(r - l)};--${h}:${pc(b - t)}`;
}

// The size of a box's words, given the shapes the box takes: { size, dek }; { size, cut } when they fit only in part,
// at the smallest size there is, and end in an ellipsis after `cut` lines; { size, spine } when they are set up the
// side of a tall thin box, as a spine is; null when there is no room to begin.
function copyfit(words, dek, boxes, { face, most }) {
  const rooms = boxes.map(({ w, h }) => ({ w: w - 2 * PAD, h: h - 2 * PAD - NUMBER }));
  const every = (size) => { const sizes = rooms.map(size); return sizes.every(Boolean) ? Math.min(...sizes) : null; };
  const size = every((r) => fit(words, r.w, r.h, { face, most }));
  const spine = every((r) => r.h > 1.9 * r.w && fit(words, r.h, r.w, { face, most: Math.min(most, 34) }));
  if (spine && spine > (size ?? 0) * 1.25) return { size: spine, spine: true };
  if (!size) { const cut = every((r) => r.w >= 60 && r.h >= 3 * 12 * LEAD[face] && lines(words, r.w, 12, face) < Infinity && Math.floor(r.h / (12 * LEAD[face]))); return cut && { size: 12, cut }; }
  // A story with room to spare gives some of it to its summary, so long as its headline still leads.
  if (dek && rooms.every((r) => r.w >= 176 && r.h >= 137)) for (let s = size; s >= 22; s--) if (rooms.every((r) => lines(words, r.w, s, face) * s * LEAD.head + 8 + lines(dek, r.w, 14.5, 'text') * 14.5 * 1.42 <= r.h)) return { size: s, dek: true };
  return { size };
}
function scaleBox(b, ed, wide, narrow, cw, cn) {
  const at = `${sides(wide, cw, 'xywh')};${sides(narrow, cn, 'abcd')}`;
  // The number, and the desk where its whole name fits, which the sheet decides (.bx i in site/styles.css).
  const foot = `<b>${num(b.views)}</b> <i><span>${esc(deskName(b.desk))}</span></i>`;
  if (!hasWords(b)) return `<span class="bx" style="${at}">${foot}</span>`;
  const story = b.story ? storyById.get(b.story) : null;
  // Words from after the day say so, in the box and wherever it is read out.
  const day = b.day ? dayWords(b.day, ed.edition.day) : '';
  const said = story ? story.title : b.told ? `Told in a story that began on ${day}.` : b.line;
  const mark = day && !b.told ? `Written on ${day}.` : '';
  const words = mark ? `${said} ${mark}` : said;
  const dek = story?.dek;
  // A story's second box (its posts on another section's desks) keeps its place and does not repeat its words.
  const second = story && !b.first;
  const cls = ['bx', 'bx-said', story ? '' : 'bx-line'];
  let sizes = '', deks = false;
  for (const { id, sheet, shapes, story: big, line } of SETTINGS) {
    const box = sheet === SHEET.wide ? wide : narrow;
    const set = second ? null : copyfit(words, dek, shapes.map(([w, h]) => ({ w: (box.w * w) / sheet.width, h: (box.h * h) / sheet.height })), { face: story ? 'head' : 'text', most: story ? big : line });
    if (!set) { cls.push(`tiny-${id}`); continue; }
    sizes += `;--t${id}:${set.size}px${set.cut ? `;--k${id}:${set.cut}` : ''}`;
    for (const kind of ['cut', 'spine', 'dek']) if (set[kind]) cls.push(`${kind}-${id}`);
    deks ||= set.dek;
  }
  const to = story || b.told ? `href="/story/${esc(story?.id ?? b.told)}/"` : `href="${esc(xUrl(b.post))}" rel="noopener noreferrer" target="_blank"`;
  return `<a class="${cls.filter(Boolean).join(' ')}" ${to} style="${at}${sizes}"${second ? ' tabindex="-1" aria-hidden="true"' : ''}><span class="bx-t">${esc(said)}${mark ? ` <span class="bx-w">${esc(mark)}</span>` : ''}</span>${deks ? `<span class="bx-d">${esc(dek)}</span>` : ''}${foot}</a>`;
}
function scaleSection(ed) {
  const sc = ed.scale, left = say.leftOut({ coverage: ed.coverage, views: ed.counts.views }, num);
  const head = (p) => `<div class="part-h"><h2 id="scale-h">The day to scale</h2><p>${p}</p></div>${dayCounts(ed)}${left ? `<p class="note">${esc(left)}</p>` : ''}`;
  if (!sc.views) return `<section class="part" id="to-scale" aria-labelledby="scale-h">${head('No views were counted on this day, so there is nothing to draw.')}</section>`;
  const wide = layoutDay(sc, SHEET.wide).columns, narrow = layoutDay(sc, SHEET.narrow).columns;
  const cols = sc.sections.map((sec, i) => {
    if (!sec.views) return '';
    const cw = wide[i], cn = narrow[i];
    const boxes = sec.boxes.map((b, k) => [b, scaleBox(b, ed, cw.boxes[k], cn.boxes[k], cw, cn)]);
    const said = boxes.filter(([b]) => hasWords(b)).map(([, h]) => h).join('');
    const blank = boxes.filter(([b]) => !hasWords(b)).map(([, h]) => h).join('');
    // The smaller posts, in one block ruled into as many cells as there are posts, so each is drawn at their average size.
    const cell = (sheet) => Math.max(4, Math.sqrt((sec.rest.views / sec.rest.posts / sc.views) * sheet.width * sheet.height)).toFixed(1);
    const rest = cw.rest ? `<span class="bx-rest" style="${sides(cw.rest, cw, 'xywh')};${sides(cn.rest, cn, 'abcd')};--m:${cell(SHEET.wide)}px;--n:${cell(SHEET.narrow)}px"><span><b>${num(sec.rest.views)}</b> ${plural(sec.rest.posts, 'post', 'posts')} under a million each</span></span>` : '';
    return `<div class="sc${sec.share < 0.065 ? ' sc-slim' : ''}" style="--s:${+(100 * sec.share).toFixed(3)}"><h3 class="sc-h"><a href="/section/${sec.id}/">${esc(sec.name)}</a> <span>${sec.share < 0.005 ? 'under 1' : Math.round(100 * sec.share)}%</span></h3><div class="sc-b"><div aria-hidden="true">${blank}${rest}</div>${said}</div></div>`;
  }).join('');
  return `<section class="part" id="to-scale" aria-labelledby="scale-h">
  ${head('Each box is as large as its views. A blank one is a post that drew a million or more, and nobody here has written a word about it.')}
  <div class="sheet">${cols}</div>
  <p class="scale-say" id="scale-say" role="status" hidden></p>
  ${sc.large.posts ? `<p class="note">${esc(say.unworded(sc, num))}</p>` : ''}
</section>`;
}

// ---------- front pages at the size of a stamp: the same drawing with its words taken out (`miniature`)

const MINI = { width: 160, height: 200 };
const minis = new Map();
function mini(ed) {
  const d = ed.edition.day;
  if (!minis.has(d)) {
    const m = miniature(ed.scale, MINI);
    minis.set(d, `<svg class="mini${ed.scale.views ? '' : ' mini-none'}" viewBox="0 0 ${MINI.width} ${MINI.height}" aria-hidden="true">${m.rest ? `<path class="mini-r" d="${m.rest}"/>` : ''}${m.blank ? `<path class="mini-b" d="${m.blank}"/>` : ''}${m.ink ? `<path class="mini-i" d="${m.ink}"/>` : ''}</svg>`);
  }
  return minis.get(d);
}
const editionOf = new Map(editions.map((e) => [e.edition.day, e]));
const weekdayOf = (d) => (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7; // Monday first
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// One day on a calendar of front pages: its number, its page, and the story it led with. A day of the record with
// no edition keeps its place and says so; a day the record does not reach is left out.
function dayCell(d, { current = null, first = false, named = false } = {}) {
  const ed = editionOf.get(d);
  const place = first && weekdayOf(d) ? ` style="grid-column:${weekdayOf(d) + 1}"` : '';
  const n = `<span class="cal-n">${named ? esc(shortDay(d)) : `<span class="vh">${esc(shortDay(d).replace(/ \d+ /, ' '))} </span>${Number(d.slice(8))}`}</span>`;
  if (!ed) return `<li class="cal-none"${place}>${n}<span class="cal-t">No edition</span></li>`;
  const lead = ed.stories[0] ? storyById.get(ed.stories[0].id).title : 'No researched story';
  const state = [wasRead(ed) ? '' : 'X was not read', ed.partial ? 'So far' : ''].filter(Boolean).join(', ');
  return `<li${place}><a href="/edition/${d}/"${d === current ? ' aria-current="page"' : ''}>${n}${mini(ed)}<span class="cal-t">${esc(lead)}${state ? `<i> ${state}</i>` : ''}</span></a></li>`;
}
const daysFrom = (a, b) => { const out = []; for (let d = a; d <= b; d = nextDay(d)) out.push(d); return out; };
function calendar(from, to, { current = null, small = false } = {}) {
  const days = daysFrom(from < FIRST_DAY ? FIRST_DAY : from, to > TODAY ? TODAY : to);
  return `<div class="cal${small ? ' cal-small' : ''}"><p class="cal-wd" aria-hidden="true">${WEEKDAYS.map((w) => `<span>${w}</span>`).join('')}</p><ol>${days.map((d, i) => dayCell(d, { current, first: i === 0 })).join('')}</ol></div>`;
}
const monthEnd = (m) => { const [y, mm] = m.split('-').map(Number); return new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10); };
const MINI_KEY = 'Black has a story or a line here. White drew a million views or more and has neither. Grey is everything smaller.';
// Seven front pages with the edition among them, at the foot of it: the three days after it where the record has
// them, and the days before.
function weekStrip(ed) {
  const d = ed.edition.day;
  let to = d; for (let i = 0; i < 3 && to < TODAY; i++) to = nextDay(to);
  let from = to; for (let i = 0; i < 6 && from > FIRST_DAY; i++) from = prevDay(from);
  return `<section class="part" aria-labelledby="week-h"><div class="part-h"><h2 id="week-h">A week of front pages</h2><p>${MINI_KEY}</p></div><div class="cal cal-run"><ol>${daysFrom(from, to).map((x) => dayCell(x, { current: d, named: true })).join('')}</ol></div>${periodLinks(d)}</section>`;
}

// ---------- the front page of a day, in order: its lead beside the five largest, the whole day to scale, then the rest

function editionBody(ed, { front = false } = {}) {
  const ranked = ed.stories;
  const story = (e) => storyById.get(e.id);
  const unreported = ed.unreported.length ? `<section class="part" aria-labelledby="unrep-h">
      <div class="part-h"><h2 id="unrep-h">Big on X, not yet a story</h2><p>The largest posts in the news sections that the editor described by the end of the day and no story covers.</p></div>
      <div class="five">${ed.unreported.map((p) => itemBlock(p)).join('')}</div>
    </section>` : '';
  const further = ranked.slice(4, 12);
  const rest = further.length ? `<section class="part-1" aria-labelledby="rest-h"><h2 class="lab" id="rest-h">Further down the record</h2><ol class="rank-list rank-cols">${further.map((e) => `<li><a href="/story/${esc(e.id)}/"><span class="t">${esc(story(e).title)}</span>${figureOf(e)}<span class="meta">${dotted(placed(e, ed), esc(STANDING[e.standing] ?? e.standing), esc(e.sections.map(sectionName).join(', ')))}</span>${beganIn(e, ed, { full: true })}</a></li>`).join('')}</ol></section>` : '';
  const three = ranked.slice(1, 4);
  const row = three.length ? `<section class="part" aria-label="The next stories"><div class="row3">${three.map((e) => `<article data-desks="${esc(story(e).desks.join(' '))}"><p class="kicker">${dotted(ordinal(e.rank), kicker(story(e)))}</p><h3><a href="/story/${esc(e.id)}/">${esc(story(e).title)}</a></h3><p class="body">${esc(story(e).dek)}</p><p class="who">${dotted(beganIn(e, ed, { full: true }), viewsIn(e, ed), e.measured && plural(e.posts.length, 'post', 'posts'))}</p></article>`).join('')}</div></section>` : '';
  const L = ed.letter;
  const opinion = `<section class="opinion" id="newsletter" aria-labelledby="newsletter-h">
    <div><h2 class="lab" id="newsletter-h">From the Newsletter</h2><p class="opinion-name">The read</p><p class="opinion-about">Soochiebot's letter on the day ends with one call on what it adds up to. A program, labelled as one, and kept apart from the news.</p></div>
    <div class="opinion-body">${L
    ? `<h3 class="opinion-h"><a href="/newsletter/${ed.edition.day}/">${esc(L.subject)}</a></h3>${L.read.text.map((t) => `<p class="op">${letterText(t, L)}</p>`).join('')}<p class="who">Soochiebot (${esc(L.model)}) · <a href="/newsletter/${ed.edition.day}/">Read the whole letter, with its references</a></p>`
    : `<p class="opinion-none">${ed.partial ? 'The letter for this day is written once the day is over.' : 'No letter for this day. Soochiebot writes one each morning from the edition; on a day it does not, this space stays empty rather than filled.'}</p>`}</div>
  </section>`;
  const watched = ed.watched.length ? `<section class="part" aria-labelledby="watched-h"><div class="part-h"><h2 id="watched-h">What the internet watched</h2><p>The largest posts outside the news sections that the editor described by the end of the day and no story covers.</p></div><div class="items">${ed.watched.slice(0, 6).map((p) => itemBlock(p)).join('')}</div></section>` : '';
  const strip = `<section class="part" id="sections" aria-labelledby="sections-h"><div class="part-h"><h2 id="sections-h">The six sections</h2><p>${wasRead(ed) ? "The posts that gained views on the day, the views they gained and each section's share of them. The bars are the posts written that day, by Eastern hour." : 'The posts written on the day that have been found since, by the Eastern hour they were written.'}</p></div><div class="strip">${ed.sections.map((sec) => {
    const peak = Math.max(...sec.hours, 1);
    // With no story, the largest post with a line: one it had by the day's end, or, in the drawing, one it was given later.
    const described = sec.items[0]?.line ?? ed.scale.sections.find((x) => x.id === sec.id)?.boxes.find((b) => b.line)?.line;
    const top = sec.stories[0] ? `<a href="/story/${esc(sec.stories[0])}/">${esc(storyById.get(sec.stories[0]).title)}</a>` : described ? esc(described) : esc(say.quietSection({ ...sec, read: wasRead(ed) }));
    return `<div><h3><a href="/section/${sec.id}/">${esc(sec.name)}</a></h3><p class="meta">${wasRead(ed) ? `${plural(sec.gained, 'post', 'posts')} · ${num(sec.views)} · ${Math.round(sec.share * 100)}%` : sec.posts ? `${plural(sec.posts, 'post', 'posts')} written` : 'No posts found'}</p><span class="minibars" aria-hidden="true">${sec.hours.map((h) => `<i style="height:${h ? Math.max(8, Math.round((100 * h) / peak)) : 4}%"${h ? '' : ' class="off"'}></i>`).join('')}</span><p>${top}</p></div>`;
  }).join('')}</div></section>`;
  const leadPart = ranked.length
    ? `<div class="front">${leadArticle(ed)}<aside class="rail">${briefing(ed)}</aside></div>`
    : `<div class="front front-solo"><div>${empty('No researched story on this day.', 'A day without a story is shown as one, not filled.')}</div></div>`;
  // Where the latest edition is not yesterday's, the front page says which day is missing and why it leads with an older one.
  const late = front && !ed.partial && daysBetween(ed.edition.day, TODAY) > 1
    ? `<p class="gap" role="note">This is the latest edition with a story in it. The record has none for ${daysBetween(ed.edition.day, TODAY) === 2 ? esc(shortDay(nextDay(ed.edition.day))) : `${esc(shortDay(nextDay(ed.edition.day)))} to ${esc(shortDayOf(NOW - 24 * HOUR))}`}, so this front page is older than usual.</p>` : '';
  return `${front ? todayBox() : ''}${dateline(ed, { front })}${late}${leadPart}${scaleSection(ed)}${row}${rest}${unreported}${opinion}${watched}${strip}${weekStrip(ed)}`;
}

function editionPage(ed, { front = false } = {}) {
  const title = front ? `${SITE.name}: ${SITE.line}` : `${ed.edition.label} · ${SITE.name}`;
  const lead = ed.stories[0] ? storyById.get(ed.stories[0].id) : null;
  const description = lead ? `${ed.edition.label}: ${lead.title}. ${say.storySentence(ed.counts)}${wasRead(ed) ? `, ranked by the views they gained that day, from ${plural(ed.counts.gained, 'post that gained them, confirmed with X', 'posts that gained them, each confirmed with X')}` : '. X was not read on this day, so no views were counted'}.` : `${ed.edition.label} on the record of what the internet paid attention to.`;
  return page({ title, description, path: front ? '/' : `/edition/${ed.edition.day}/`, body: editionBody(ed, { front }), current: front ? '/' : null, edition: ed, front, notice: front ? awayNotice(lead && ed.stories[0].reach > 0 ? { started: lead.started, day: ed.edition.day, partial: ed.partial } : null) : ed.partial ? awayNotice() : '' });
}

// ---------- the other pages

function pulsePage() {
  const active = desks.filter((d) => d.posts > 0).length;
  const [lead, ...rest] = pulse;
  const early = captures.length < 4 ? ` <strong>Early days: ${captures.length === 1 ? 'one reading' : captures.length + ' readings'} so far, so each desk's bars show only when its posts began. They sharpen with every hourly reading.</strong>` : '';
  const shown = live.slice(0, 8);
  // Which days the posts here were written on, said in so many words: a post from yesterday afternoon and one
  // from this morning stand in the same list, and the list is ranked by size, not by time.
  const byDay = new Map();
  for (const it of pulse) byDay.set(dayKey(it.post.created), (byDay.get(dayKey(it.post.created)) ?? 0) + 1);
  const days = [...byDay].sort((a, b) => b[0].localeCompare(a[0])).map(([d, n]) => `${n} on ${esc(dayWords(d, TODAY))}`);
  const spread = pulse.length ? `<p class="spread">${plural(pulse.length, 'post', 'posts')} here: ${days.join(', ')}. Each carries the day and time it was written.</p>` : '';
  // With nothing on it, the page says so once, in its heading, and why; the desks under it are still counted.
  const none = pulse.length ? null : say.emptyPulse({ editor: EDITOR, stories: stories.length, active, desks: desks.length, hours: PULSE_HOURS, aged: aged.length, large: undescribed(NOW - PULSE_HOURS * HOUR).filter((p) => !p.worded && p.views >= 1e6).length });
  const body = `${none
    ? head({ label: 'Internet Pulse', title: esc(none.title), dek: esc(none.text) })
    : head({ label: `Internet Pulse${READ_RATE.endsWith('every hour') ? ' · read every hour' : ''}`, title: `The largest posts of the last ${PULSE_HOURS} hours`, dek: `What every corner of the internet is passing around, read from X across all ${desks.length} desks. The sentence above each post is the editor's and says what it is, not whether it is right.`, extra: spread })}
${lead ? leadBlock(lead) : ''}
<section class="part-1" id="desks" aria-labelledby="desks-h">
  <div class="part-h"><h2 id="desks-h">Which worlds do you live in?</h2>
    <p>The last 24 hours on all ${desks.length} desks, to ${hhmm(NOW)} ${ZONE_LABEL}. ${DESK_BARS} Select the desks you already follow, and the page marks what you are not seeing.${early}</p>
  </div>
  <div class="sec-tools" id="mine-tools" hidden><span class="lab" id="mine-count">None selected</span><button type="button" class="btn" id="mine-clear">Clear</button></div>
  <div class="dk-grid" role="group" aria-label="Desks you follow">${desks.map((d) => deskCard(d)).join('')}</div>
</section>
${rest.length ? `<section class="part" id="pulse" aria-labelledby="pulse-h">
  <div class="part-h"><h2 id="pulse-h">Every desk, largest first</h2>
    <p>The number is magnitude: 6.0 is a million views, 7.0 is ten million.</p>
    ${sortBar([['views', 'Largest'], ['pace', 'Fastest'], ['start', 'Newest']])}
  </div>
  ${pulseList(rest, 'pulse-list')}
</section>` : ''}
<section class="part" id="stories" aria-labelledby="stories-h">
  <div class="part-h"><h2 id="stories-h">Researched stories</h2><p>Slower and deeper: what happened, how each world is describing it, and what is on the record, with sources.</p></div>
  ${shown.length ? `<ul class="st-list">${shown.map((s) => storyLine(s)).join('')}</ul>${live.length > shown.length ? `<p class="note"><a href="/stories/">All ${live.length} current stories</a></p>` : ''}` : noStories()}
</section>`;
  return page({ title: `Internet Pulse · ${SITE.name}`, description: `The largest posts on X of the last ${PULSE_HOURS} hours, across ${DESK_COUNT} desks, measured hourly and described by the editor.`, path: '/pulse/', body, mode: 'pulse', notice: awayNotice() });
}

function storiesPage() {
  // With none from the last 48 hours the page is not a dead end: the last ones written follow, each under its date.
  const recent = live.length ? [] : past.slice(0, 12);
  const body = `${head({ label: live.length ? `${live.length} current` : 'None current', title: 'Researched stories', dek: 'For the things worth more than a line: what happened, why it is spreading, how each world is describing it, and what is on the record. Each claim has a source, and each post was confirmed with X.' })}
<section class="part-1" id="bulletin">
  <div class="part-h"><h2>The last 48 hours</h2>${live.length > 1 ? sortBar([['mag', 'Largest'], ['rate', 'Fastest'], ['start', 'Newest']]) : ''}</div>
  ${live.length ? `<ol class="stories">${live.map(storyRow).join('')}</ol>` : noStories({ link: recent.length < 2 })}
  ${recent.length > 1 ? `<h3 class="lab">The last ${inWords(recent.length)} written</h3><ul class="st-list">${recent.map((s) => storyLine(s)).join('')}</ul>` : ''}
  ${past.length ? `<p class="note"><a href="/archive/#past">${past.length} earlier ${past.length === 1 ? 'story' : 'stories'} in the back issues</a></p>` : ''}
</section>`;
  return page({ title: `Stories · ${SITE.name}`, description: 'Researched write-ups of what the internet is passing around: what happened, how each world sees it, and what is established.', path: '/stories/', body, current: '/stories/', notice: awayNotice() });
}

function storyPage(s) {
  const seen = inEditions.get(s.id) ?? [];
  const inPaper = seen.length ? `<section aria-labelledby="inp-h"><h2 class="lab" id="inp-h">In the paper</h2><ol class="in-paper">${seen.map((x) => `<li><a href="/edition/${x.day}/">${esc(shortDay(x.day))}${x.partial ? ', so far' : ''}</a>: ${!x.read ? 'X was not read' : x.measured ? `${ordinal(x.rank)}, ${viewsOf(x.reach)} on the day` : `views ${say.NOT_MEASURED}`}</li>`).join('')}</ol></section>` : '';
  // A story page is kept for good, so its dates carry their year. Once a story has left the current list
  // (48 hours after it began) the page says so above its headline: an old story read as news is the
  // commonest way a record misleads, and it has stopped being updated.
  const updated = Date.parse(s.updated_at);
  const stale = NOW - s.started >= LIVE_FOR;
  const aged = stale ? `<p class="aged" role="note">This story began ${ago(s.started)}, on ${dayOf(s.started)}. It reads as it was last written up, on ${dayOf(updated)}. What has happened since is not in it.</p>` : '';
  const body = `<article class="full" data-desks="${esc(s.desks.join(' '))}">
  <header class="full-head">
    ${aged}
    <p class="hd-row">${s.desks.map((id) => deskLink(deskById.get(id))).join('')}${standingTag(s)}<span class="out">${OUTSIDE}</span></p>
    <h1>${esc(s.title)}</h1>
    <p class="dek">${esc(s.dek)}</p>
    <p class="story-dates"><span>Began ${when(s.started, { year: true })}</span><span>Last updated ${when(updated, { year: true })}</span></p>
  </header>
  <div class="full-main">
    <h2>What happened</h2>${s.what.map((t) => `<p>${esc(t)}</p>`).join('')}
    <h2>Why it is spreading</h2><p>${esc(s.why)}</p>
    ${worldsBlock(s, true)}
    ${s.next ? `<h2>What to watch</h2><p>${esc(s.next)}</p>` : ''}
    <h2>The posts</h2>${s.cited.map((p) => citedFigure(p)).join('')}
    ${(s.corrections ?? []).length ? `<h2>Corrections</h2><ul class="sources">${s.corrections.map((c) => `<li>${when(Date.parse(c.at), { year: true })} ${esc(c.text)}</li>`).join('')}</ul>` : ''}
    ${(s.sources ?? []).length ? `<h2>Sources</h2><ul class="sources">${s.sources.map((x) => `<li><a href="${esc(x.url)}" rel="noopener noreferrer" target="_blank">${esc(x.label)}</a></li>`).join('')}</ul>` : ''}
  </div>
  <aside class="full-side">
    ${magBlock(s)}
    ${spark(s, 280, 80)}
    <dl class="facts"><div><dt class="lab">Views</dt><dd>${num(s.n.views)}</dd></div><div><dt class="lab">Last hour</dt><dd>${s.n.perHour == null || !readLately(s) ? 'n/a' : num(s.n.perHour)}</dd></div><div><dt class="lab">Posts tracked</dt><dd>${s.posts.length}</dd></div><div class="facts-wide"><dt class="lab">Numbers last read</dt><dd>${lastRead(s)}</dd></div></dl>
    ${inPaper}
  </aside>
</article>`;
  return page({ title: `${s.title} · ${SITE.name}`, description: s.dek, path: `/story/${s.id}/`, body, article: { published: new Date(s.started).toISOString(), modified: new Date(updated).toISOString() } });
}

function sectionPage(g) {
  const ed = frontEd;
  const sec = ed?.sections.find((x) => x.id === g.id);
  const mine = desks.filter((d) => d.group === g.id);
  const recent = stories.filter((s) => s.desks.some((d) => deskById.get(d)?.group === g.id)).sort((a, b) => b.started - a.started).slice(0, 12);
  const peak = sec ? Math.max(...sec.hours, 1) : 1;
  const fig = sec && wasRead(ed) ? `<dl class="facts"><div><dt class="lab">Posts that gained views</dt><dd>${n_(sec.gained)}</dd></div><div><dt class="lab">Views on the day</dt><dd>${num(sec.views)}</dd></div><div><dt class="lab">Share of the day</dt><dd>${Math.round(sec.share * 100)}%</dd></div></dl>` : '';
  const body = `${head({ label: `Section · ${ed ? esc(ed.edition.label) : 'no edition yet'}`, title: esc(g.name), dek: `${inWords(mine.length).replace(/^./, (c) => c.toUpperCase())} desks: ${mine.map((d) => `<a href="/desk/${d.id}/">${esc(d.name)}</a>`).join(', ')}.`, fig })}
${sec ? `<section class="part-1" aria-labelledby="hours-h"><div class="part-h"><h2 id="hours-h">When it was posting</h2><p>${plural(sec.posts, 'post', 'posts')} written on ${esc(ed.edition.label)}, by the Eastern hour. Some are found hours after they are written, so the latest hours fill last.</p></div><span class="dk-bars dk-bars-wide" aria-hidden="true">${sec.hours.map((h) => `<i style="height:${h ? Math.max(4, Math.round((96 * h) / peak)) : 1}px"${h ? '' : ' class="off"'}></i>`).join('')}</span><p class="axis" aria-hidden="true"><span>midnight</span><span>6 a.m.</span><span>noon</span><span>6 p.m.</span><span>11 p.m.</span></p></section>` : ''}
${sec ? `<section class="part" aria-labelledby="ined-h"><div class="part-h"><h2 id="ined-h">In the edition</h2><p>This section's stories on ${esc(ed.edition.label)}, in the order of the whole paper.</p></div>${sec.stories.length ? `<ol class="rank-list">${sec.stories.map((id) => ed.stories.find((e) => e.id === id)).map((e) => `<li><a href="/story/${esc(e.id)}/"><span class="t">${esc(storyById.get(e.id).title)}</span>${figureOf(e)}<span class="meta">${dotted(placed(e, ed, ' in the paper'), esc(STANDING[e.standing] ?? e.standing))}</span>${beganIn(e, ed, { full: true })}</a></li>`).join('')}</ol>` : empty('No researched story in this section that day.')}
${sec.items.length ? `<div class="items">${sec.items.map((p) => itemBlock(p)).join('')}</div>` : ''}</section>` : ''}
<section class="part" aria-labelledby="desks-h"><div class="part-h"><h2 id="desks-h">The desks, last 24 hours</h2><p>${DESK_BARS}</p></div><div class="dk-grid">${mine.map((d) => deskCard(d, { link: true })).join('')}</div></section>
<section class="part" aria-labelledby="recent-h"><div class="part-h"><h2 id="recent-h">Recent stories</h2></div>${recent.length ? `<ul class="st-list">${recent.map((s) => storyLine(s, { dek: true })).join('')}</ul>` : empty('None yet.')}</section>`;
  return page({ title: `${g.name} · ${SITE.name}`, description: `${g.name}: the desks, the day's stories and the posts the record read in this section.`, path: `/section/${g.id}/`, body, current: `/section/${g.id}/`, notice: awayNotice() });
}

function deskPage(d) {
  const all = [...d.stories, ...d.also];
  const none = say.emptyDesk({ posts: d.posts });
  const fig = `<p>${d.posts ? numeral(d.mag, 'big') : '<span class="big is-quiet">quiet</span>'}</p><p class="lab lab-quiet">${d.posts ? 'magnitude, last 24 hours' : 'nothing cleared the floor'}</p>`;
  const body = `${head({ label: `<a href="/section/${d.group}/">${esc(groupName(d))}</a> · ${d.code}`, title: esc(d.name), dek: esc(d.scope), extra: `<p class="beats">${d.beats.map((b) => `<span>${esc(b)}</span>`).join('')}</p>`, fig })}
<section class="part-1">
  <span class="dk-bars dk-bars-wide" role="img" aria-label="Views gained on this desk in each of the last 24 hours, the last ${inWords(EARLY)} of them early figures">${bars(d, 96)}</span>
  <p class="axis" aria-hidden="true"><span>24 h ago</span><span>18 h ago</span><span>12 h ago</span><span>6 h ago</span><span>last read</span></p>
  <p class="note">${d.posts ? `${d.posts} posts written in the 24 hours to ${esc(stamp(NOW, { ref: NOW }))} are on record for this desk, with ${viewsOf(d.views)} between them. ${DESK_BARS}` : `Nothing on this desk cleared its floor in the last 24 hours.${d.bins.some((v) => v > 0) ? ` ${DESK_BARS}` : ''}`}</p>
</section>
<section class="part">
  <div class="part-h"><h2>On this desk now</h2></div>
  ${d.pulse.length ? pulseList(d.pulse) : empty(esc(none.title), esc(none.text))}
</section>
<section class="part">
  <div class="part-h"><h2>Researched stories on this desk</h2></div>
  ${all.length ? `<ol class="stories">${all.map(storyRow).join('')}</ol>` : `<p class="note">None in the last 48 hours.</p>`}
  ${d.past.length ? `<p class="note"><a href="/archive/#past">${d.past.length} earlier ${d.past.length === 1 ? 'story' : 'stories'} on this desk in the back issues</a></p>` : ''}
</section>`;
  return page({ title: `${d.name} · ${SITE.name}`, description: d.scope, path: `/desk/${d.id}/`, body, current: '/desks/', notice: awayNotice() });
}

function desksPage() {
  const body = `${head({ label: `${desks.length} desks`, title: 'The desks', dek: `Every part of the internet's attention this paper watches, in ${inWords(DESKS.groups.length)} sections. Each desk is swept on a schedule, and a quiet desk is reported as quiet.` })}
<p class="note">The last 24 hours, to ${hhmm(NOW)} ${ZONE_LABEL}. ${DESK_BARS}</p>
${DESKS.groups.map((g) => `<section class="part-1"><div class="part-h"><h2><a href="/section/${g.id}/">${esc(g.name)}</a></h2></div><div class="dk-grid">${desks.filter((d) => d.group === g.id).map((d) => deskCard(d, { link: true })).join('')}</div></section>`).join('\n')}`;
  return page({ title: `The desks · ${SITE.name}`, description: `The ${DESK_COUNT} desks this paper watches, in ${inWords(DESKS.groups.length)} sections.`, path: '/desks/', body, current: '/desks/', notice: awayNotice() });
}

// ---------- a week, a month, a year
//
// The period's own dateline, then its stories ranked by the views they gained across it, the days (or months)
// that made it, the stories that ran longest, the sections' shares against the period before, when in the week
// its stories moved, and its letters. Every number is a sum over the editions (tools/lib/period.mjs).
const NO_LEAD = 'A day X was not read on has no lead: the first story to begin on it stands there.';
const KIND_NAME = { week: 'The week', month: 'The month', year: 'The year' };
const TOP = { week: 10, month: 20, year: 25 };
const dayLink = (d) => `<a href="/edition/${d}/"><time datetime="${d}">${esc(dayWords(d, TODAY))}</time></a>`;
const points = (x) => (x == null ? '' : `${x >= 0 ? '+' : '-'}${Math.abs(x * 100).toFixed(1)} pts`);
function periodLine(s, { measure = 'reach' } = {}) {
  const facts = [plural(s.days, 'day', 'days') + ' in the paper', s.led ? `the lead on ${plural(s.led, 'day', 'days')}` : s.best && `at best ${ordinal(s.best).toLowerCase()}`, ...s.sections.map(sectionName)];
  const figure = measure === 'days' ? plural(s.days, 'day', 'days') : num(s.reach);
  return `<li><a href="/story/${esc(s.id)}/"><span class="t">${esc(storyById.get(s.id)?.title ?? s.title)}</span><span class="num">${figure}</span><span class="meta">${esc(dotted(...facts))}${measure === 'days' ? ` · ${viewsOf(s.reach)}` : ''}</span><span class="began${s.began_day < s.first_day ? ' began-earlier' : ''}">Began <time datetime="${s.began_day}">${esc(dayWords(s.began_day, TODAY))}</time></span></a></li>`;
}
function periodPage(p) {
  const { kind, id, label, start, through, so_far: soFar } = p.period;
  const list = periods[kind], i = list.indexOf(p);
  const prev = list[i - 1], next = list[i + 1];
  const turn = [prev ? `<a href="/${kind}/${prev.period.id}/" rel="prev">‹ <span>${esc(prev.period.label)}</span></a>` : '', next ? `<a href="/${kind}/${next.period.id}/" rel="next"><span>${esc(next.period.label)}${next.period.so_far ? ', so far' : ''}</span> ›</a>` : ''].filter(Boolean).join('');
  const c = p.counts, cov = p.coverage;
  const span = `${esc(shortDay(start))}${start.slice(0, 4) === through.slice(0, 4) ? '' : ` ${start.slice(0, 4)}`} to ${esc(shortDay(through))} ${through.slice(0, 4)}`;
  const what = soFar
    ? `${KIND_NAME[kind]} so far, ${span}. It is not over: the days still to come are not in these figures.`
    : `${KIND_NAME[kind]}, ${span}${start > p.period.from ? `, from the record's first day` : ''}. Each figure is the sum of the days' editions.`;
  // The days that add nothing: the ones with no edition, and the ones that have one though X was not read on them.
  const unread = esc(say.periodUnread([...cov.missing, ...cov.unread], { ref: NOW }));
  const absent = esc(say.periodEditor(cov.no_editor, { began: stories.filter((s) => cov.no_editor.includes(dayKey(s.started))).length, ref: NOW }));
  const dateline = `<section class="dateline" aria-label="${esc(KIND_NAME[kind])}">
  <h1 class="dl-day">${esc(label)}</h1>
  <p class="dl-kind">${what}</p>
  ${turn ? `<nav class="dl-turn" aria-label="Other ${kind}s">${turn}</nav>` : ''}
  <p class="folio"><span>${cov.days} of ${plural(cov.of, 'day', 'days')} read</span>${say.storyCounts(c, `before the ${kind}`).map((t) => `<span>${t}</span>`).join('')}<span>${viewsOf(c.views)} gained</span><span>${plural(c.posts, 'post', 'posts')} written, ${n_(c.posts_per_day)} a day</span></p>
  ${unread || absent ? `<p class="gap" role="note">${[unread, absent].filter(Boolean).join(' ')}</p>` : ''}
</section>`;
  const top = p.stories.slice(0, TOP[kind]);
  // The period as its front pages: a week or a month as one calendar, a year as its months side by side.
  const pages = `<section class="part-1" aria-labelledby="pcal-h"><div class="part-h"><h2 id="pcal-h">${{ week: 'The week', month: 'The month', year: 'The year' }[kind]} in front pages</h2><p>${MINI_KEY}</p></div>${kind === 'year'
    ? `<div class="cals">${periods.month.filter((m) => m.period.id.startsWith(id)).map((m) => `<div><h3 class="cal-h"><a href="/month/${m.period.id}/">${esc(m.period.label.replace(/ \d{4}$/, ''))}</a></h3>${calendar(m.period.start, m.period.through, { small: true })}</div>`).join('')}</div>`
    : calendar(start, through)}</section>`;
  const biggest = `<section class="part" aria-labelledby="pbig-h"><div class="part-h"><h2 id="pbig-h">The biggest stories</h2><p>Ranked by the views their posts gained across the ${kind}, the sum of each day's figure in the paper.</p></div>${top.length ? `<ol class="rank-list">${top.map((s) => periodLine(s)).join('')}</ol>` : empty('No researched story in this period.')}</section>`;
  // The parts of the period: its days, or for a year its months.
  let parts;
  if (kind === 'year') {
    const months = periods.month.filter((m) => m.period.id.startsWith(id)).reverse();
    parts = `<section class="part" aria-labelledby="pparts-h"><div class="part-h"><h2 id="pparts-h">Month by month</h2><p>Newest first.</p></div><div class="table-wrap"><table class="issues"><thead><tr><th scope="col">Month</th><th scope="col">The biggest story</th><th scope="col">Days read</th><th scope="col">Views</th></tr></thead><tbody>${months.map((m) => `<tr><td class="n"><a href="/month/${m.period.id}/">${esc(m.period.label)}${m.period.so_far ? ', so far' : ''}</a></td><td class="t">${m.stories[0] ? esc(storyById.get(m.stories[0].id)?.title ?? m.stories[0].title) : 'No researched story'}</td><td class="n" data-of="days read">${m.coverage.days} of ${m.coverage.of}</td><td class="n" data-of="views">${num(m.counts.views)}</td></tr>`).join('')}</tbody></table></div></section>`;
  } else {
    parts = `<section class="part" aria-labelledby="pparts-h"><div class="part-h"><h2 id="pparts-h">Day by day</h2><p>Each day's lead and the views gained that day.${cov.unread.length ? ` ${NO_LEAD}` : ''}</p></div><div class="table-wrap"><table class="issues"><thead><tr><th scope="col">Day</th><th scope="col">The lead</th><th scope="col">New stories</th><th scope="col">Views on the day</th></tr></thead><tbody>${[...p.days].reverse().map((d) => `<tr><td class="n">${dayLink(d.day)}</td><td class="t">${d.lead ? esc(storyById.get(d.lead.id)?.title ?? d.lead.title) : 'No researched story'}</td><td class="n" data-of="new">${d.began}</td><td class="n"${d.read ? ' data-of="views"' : ' data-of="" data-un="views"'}>${dayViews(d)}</td></tr>`).join('')}</tbody></table></div>${kind === 'month' ? weeksOf(p) : ''}</section>`;
  }
  const runners = p.stories.filter((s) => s.days >= 3).sort((a, b) => b.days - a.days || b.reach - a.reach).slice(0, 5);
  const long = runners.length ? `<section class="part" aria-labelledby="plong-h"><div class="part-h"><h2 id="plong-h">The long runners</h2><p>The stories that stayed in the paper the most days.</p></div><ol class="rank-list">${runners.map((s) => periodLine(s, { measure: 'days' })).join('')}</ol></section>` : '';
  const before = p.sections.some((s) => s.change != null);
  const secs = `<section class="part" aria-labelledby="psec-h"><div class="part-h"><h2 id="psec-h">The six sections</h2><p>Each section's share of the views gained${before ? `, and the change from ${esc(periodById.get(p.period.previous)?.period.label ?? 'the period before')}` : ''}. Totals grow with how many posts the record reads, so compare periods by share.</p></div><div class="table-wrap"><table class="issues"><thead><tr><th scope="col">Section</th><th scope="col">Share</th>${before ? '<th scope="col">Change</th>' : ''}<th scope="col">Views</th><th scope="col">Its biggest story</th></tr></thead><tbody>${[...p.sections].sort((a, b) => b.views - a.views).map((s) => `<tr><td class="n"><a href="/section/${s.id}/">${esc(s.name)}</a></td><td class="n" data-of="of the views">${Math.round(s.share * 100)}%</td>${before ? `<td class="n">${points(s.change)}</td>` : ''}<td class="n" data-of="views">${num(s.views)}</td><td class="t">${s.stories[0] ? `<a href="/story/${esc(s.stories[0])}/">${esc(storyById.get(s.stories[0])?.title ?? s.stories[0])}</a>` : 'No researched story'}</td></tr>`).join('')}</tbody></table></div></section>`;
  const peak = Math.max(1, ...p.week_hours.flat());
  // In a week each row is one day, and a day with no figures says why in place of its hours.
  const without = (w) => {
    if (kind !== 'week') return '';
    const d = daysFrom(p.period.from, p.period.to)[w];
    return p.days.some((x) => x.day === d && x.read) ? '' : d < start ? 'Before the record began' : d > through ? 'Still to come' : 'Not measured';
  };
  const grid = `<section class="part" aria-labelledby="pwhen-h"><div class="part-h"><h2 id="pwhen-h">When its stories moved</h2><p>The views the ${kind}'s stories gained, by day of the week and Eastern hour. Darker is more.</p></div><div class="wk-grid" role="img" aria-label="Views gained by weekday and hour${WEEKDAYS.map((x, w) => (without(w) ? `. ${x}: ${without(w).toLowerCase()}` : '')).join('')}">${p.week_hours.map((row, w) => `<span class="wk-day">${WEEKDAYS[w]}</span>${without(w) ? `<span class="wk-none">${without(w)}</span>` : row.map((v) => `<i${v ? ` style="opacity:${Math.max(0.06, v / peak).toFixed(2)}"` : ' class="off"'}></i>`).join('')}`).join('')}</div><p class="wk-axis" aria-hidden="true"><span>midnight</span><span>6 a.m.</span><span>noon</span><span>6 p.m.</span><span>midnight</span></p></section>`;
  const letters = p.letters.length ? `<section class="part" aria-labelledby="plet-h"><div class="part-h"><h2 id="plet-h">The letters</h2><p>Soochiebot's Newsletter, one a day, labelled as a program's.</p></div><ol class="rank-list">${p.letters.map((l) => `<li><a href="/newsletter/${l.day}/"><span class="t">${esc(l.subject)}</span><span class="meta"><time datetime="${l.day}">${esc(dayWords(l.day, TODAY))}</time></span></a></li>`).join('')}</ol></section>` : '';
  const lead = p.stories[0] ? storyById.get(p.stories[0].id) : null;
  const description = `${KIND_NAME[kind]} on the record, ${label}${soFar ? ', so far' : ''}: ${lead ? `${lead.title}, and ` : ''}${plural(c.stories, 'story', 'stories')} ranked by the views they gained.`;
  return page({ title: `${label} · ${SITE.name}`, description, path: `/${kind}/${id}/`, body: `${dateline}${pages}${biggest}${parts}${long}${secs}${grid}${letters}`, current: null });
}
// The weeks that touch a month, linked under its days.
function weeksOf(m) {
  const ids = [...new Set(m.days.map((d) => periodOf('week', d.day)))].map((w) => periodById.get(w)).filter(Boolean);
  return ids.length ? `<p class="note">Its weeks: ${ids.map((w) => `<a href="/week/${w.period.id}/">${esc(w.period.label)}</a>`).join(', ')}.</p>` : '';
}

// Back issues: every edition, newest first, and every story that has left the current list. The stories
// stand under the day they began, a month to a fold with the newest month open: after eight weeks one flat
// list ran to twenty-eight thousand pixels, and a reader looking for a day had to scroll past every other.
const MONTH = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const hasEdition = (d) => editions.some((e) => e.edition.day === d); // a story can begin on a day the record has none for
function archivePage() {
  const issues = [...editions].reverse();
  const months = new Map();
  for (const s of past) {
    const d = dayKey(s.started), m = d.slice(0, 7);
    if (!months.has(m)) months.set(m, new Map());
    if (!months.get(m).has(d)) months.get(m).set(d, []);
    months.get(m).get(d).push(s);
  }
  const list = [...months].map(([m, days]) => `<details class="month">
  <summary><span class="month-name">${esc(MONTH.format(new Date(`${m}-15T12:00:00Z`)))}</span><span class="lab lab-quiet">${plural([...days.values()].reduce((n, l) => n + l.length, 0), 'story', 'stories')}</span></summary>
  ${[...days].map(([d, l]) => `<section class="month-day"><h3>${hasEdition(d) ? `<a href="/edition/${d}/">${esc(longDay(d))}</a>` : esc(longDay(d))}</h3><ul class="st-list">${l.sort((x, y) => (y.n.magnitude ?? 0) - (x.n.magnitude ?? 0)).map((s) => storyLine(s, { date: false })).join('')}</ul></section>`).join('\n  ')}
</details>`).join('\n');
  const weeks = [...periods.week].reverse();
  const byPeriod = weeks.length ? `<section class="part" id="weeks" aria-labelledby="weeks-h"><div class="part-h"><h2 id="weeks-h">Weeks, months and years</h2><p>Each the sum of its days, Monday to Sunday for a week. ${[...periods.year].reverse().map((y) => `<a href="/year/${y.period.id}/">${esc(y.period.label)}</a>`).join(', ')}. Months: ${[...periods.month].reverse().map((m) => `<a href="/month/${m.period.id}/">${esc(m.period.label)}</a>`).join(', ')}.</p></div>
<div class="table-wrap"><table class="issues"><thead><tr><th scope="col">Week</th><th scope="col">The biggest story</th><th scope="col">Days read</th><th scope="col">Views</th></tr></thead><tbody>${weeks.map((w) => `<tr><td class="n"><a href="/week/${w.period.id}/">${esc(w.period.label)}${w.period.so_far ? ', so far' : ''}</a></td><td class="t">${w.stories[0] ? esc(storyById.get(w.stories[0].id)?.title ?? w.stories[0].title) : 'No researched story'}</td><td class="n" data-of="days read">${w.coverage.days} of ${w.coverage.of}</td><td class="n" data-of="views">${num(w.counts.views)}</td></tr>`).join('')}</tbody></table></div>
</section>` : '';
  const calendars = [...periods.month].reverse().map((m) => { const [from, to] = [`${m.period.id}-01`, monthEnd(m.period.id)]; return `<section class="cal-month"><h3 class="cal-h"><a href="/month/${m.period.id}/">${esc(m.period.label)}</a></h3>${calendar(from, to)}</section>`; }).join('');
  const table = `<details class="month"><summary><span class="month-name">The same days as a list</span><span class="lab lab-quiet">with their counts</span></summary><div class="table-wrap"><table class="issues"><thead><tr><th scope="col">Day</th><th scope="col">The lead</th><th scope="col">New stories</th><th scope="col">Views on the day</th></tr></thead><tbody>${issues.map((e) => `<tr><td class="n"><a href="/edition/${e.edition.day}/">${esc(dayWords(e.edition.day, TODAY))}${e.partial ? ', so far' : ''}</a></td><td class="t">${e.stories[0] ? esc(storyById.get(e.stories[0].id).title) : 'No researched story'}</td><td class="n" data-of="new">${e.counts.began}</td><td class="n"${wasRead(e) ? ' data-of="views"' : ' data-of="" data-un="views"'}>${dayViews({ read: wasRead(e), views: e.counts.views })}</td></tr>`).join('')}</tbody></table></div>${issues.every(wasRead) ? '' : `<p class="note">${NO_LEAD}</p>`}</details>`;
  const body = `${head({ label: `${plural(issues.length, 'edition', 'editions')}`, title: 'Back issues', dek: 'Each day of the record has a front page of its own, drawn here with its words taken out. A day with too few readings to make one says so.', extra: '<p class="spread"><a href="/find/">Find a story</a> by a word, a name or a day.</p>' })}
<section class="part-1" id="issues" aria-labelledby="issues-h"><div class="part-h"><h2 id="issues-h">Front pages</h2><p>${MINI_KEY}</p></div>
${issues.length ? `${calendars || `<section class="cal-month">${calendar(FIRST_DAY, TODAY)}</section>`}${table}` : empty('No edition yet.')}
</section>
${byPeriod}
<section class="part" id="past" aria-labelledby="past-h"><div class="part-h"><h2 id="past-h">Past stories</h2><p>A story leaves the current list 48 hours after it began and is kept here under the day it began, as it was last written up, with the numbers its posts had reached.</p></div>
${list || empty('Nothing here yet.', 'The record began on 9 October 2026. Stories arrive here two days after they start.')}
</section>`;
  return page({ title: `Back issues · ${SITE.name}`, description: 'Every day of the record as a front page, and every past story, by day.', path: '/archive/', body, current: '/archive/' });
}

// ---------- the Newsletter: Soochiebot's letter for a day, set as a letter, referenced in the Harvard style
//
// A letter names its sources by id (contract/NEWSLETTER.md); everything a reference says is looked up here: a
// story's title and the day it began, a post's author and the day it was written. Cite Them Right's Harvard
// forms: Author (Year) Title. Available at: URL (Accessed: date). One author in one year more than once takes a,
// b, c in the order of the list, which is alphabetical by author, then year, then title.

const letters = editions.filter((e) => e.letter);
const MONTH_DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' });
const FULL = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
const ofDay = (d, f = FULL) => f.format(new Date(`${d}T12:00:00Z`));

// A sentence of a letter on a page: escaped, **bold** as the one mark it may carry, each figure in its place.
function letterText(t, L) {
  return esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\{([a-z][a-z0-9_]*)\}/g, (_, k) => `<b class="fig">${esc(L.figures[k]?.value ?? '')}</b>`);
}

function references(L) {
  const refs = Object.entries(L.sources).map(([key, src]) => {
    if (src.story) {
      const st = storyById.get(src.story);
      return { key, author: SITE.name, year: st.started_at.slice(0, 4), title: st.title, href: `${SITE.url}/story/${st.id}/`, local: `/story/${st.id}/`, kind: 'story' };
    }
    const p = merged.get(src.post);
    const created = p?.created_at ? dayKey(Date.parse(p.created_at)) : null;
    const name = p?.author?.name ? fromX(p.author.name) : `@${src.handle}`;
    return { key, author: name, handle: src.handle, year: created ? created.slice(0, 4) : 'n.d.', title: `Post on X${created ? `, ${ofDay(created, MONTH_DAY)}` : ''}`, href: xUrl(src.post), kind: 'post' };
  });
  refs.sort((a, b) => a.author.localeCompare(b.author, 'en', { sensitivity: 'base' }) || a.year.localeCompare(b.year) || a.title.localeCompare(b.title));
  const many = new Map();
  for (const r of refs) many.set(`${r.author}|${r.year}`, (many.get(`${r.author}|${r.year}`) ?? 0) + 1);
  const next = new Map();
  for (const r of refs) {
    const k = `${r.author}|${r.year}`;
    r.suffix = many.get(k) > 1 ? 'abcdefghijklmnopqrstuvwxyz'[(next.set(k, (next.get(k) ?? -1) + 1), next.get(k))] : '';
    r.cite = `${r.author}, ${r.year}${r.suffix}`;
  }
  return refs;
}

function letterArticle(ed, { full = true } = {}) {
  const L = ed.letter;
  const refs = references(L);
  const byKey = new Map(refs.map((r) => [r.key, r]));
  const n = letters.indexOf(ed) + 1;
  const cite = (keys) => {
    const list = [...new Set(keys)].map((k) => byKey.get(k)).filter(Boolean);
    return list.length ? ` <span class="cite">(${list.map((r) => `<a href="#ref-${esc(r.key)}">${esc(r.cite)}</a>`).join('; ')})</span>` : '';
  };
  const paras = (text, keys) => text.map((t, i) => `<p>${letterText(t, L)}${i === text.length - 1 ? cite(keys) : ''}</p>`).join('');
  const published = ofDay(L.published);
  const i = letters.indexOf(ed);
  const turn = [letters[i - 1] ? `<a href="/newsletter/${letters[i - 1].edition.day}/">Earlier: ${esc(shortDay(letters[i - 1].edition.day))}</a>` : '',
    letters[i + 1] ? `<a href="/newsletter/${letters[i + 1].edition.day}/">Later: ${esc(shortDay(letters[i + 1].edition.day))}</a>` : ''].filter(Boolean).join('');
  return `<article class="letter" aria-labelledby="re-${ed.edition.day}">
  <header class="letterhead">
    <p class="lh-name">Monitoring the Situation</p>
    <p class="lab lh-sub">The Newsletter · No. ${n}</p>
  </header>
  <p class="l-date"><time datetime="${esc(L.published)}">${esc(longDay(L.published))}</time></p>
  <h1 class="l-re" id="re-${ed.edition.day}"><span class="lab">Re:</span> ${esc(L.subject)}</h1>
  <p class="l-dear">Dear reader,</p>
  <p class="l-summary">${esc(L.summary)}</p>
  <section class="l-part"><h2>${esc(L.lead.head)}</h2>${paras(L.lead.text, L.lead.cites)}</section>
  ${L.notes.map((nt) => `<section class="l-part"><p class="lab">${esc(deskName(nt.desk))}</p><h2>${esc(nt.head)}</h2>${paras([nt.text], nt.cites)}</section>`).join('\n  ')}
  <section class="l-part l-read"><h2>The read</h2>${paras(L.read.text, L.read.cites)}</section>
  <div class="l-sign">
    <p>Yours,</p>
    <p class="l-sig">Soochiebot</p>
    <p class="l-sig-note">A program writing in Sean Sooch's voice, from the record of ${esc(SITE.name)} and nothing else (${esc(L.model)}). Written for ${esc(ed.edition.label)}; published ${esc(published)}. The numbers in this letter are the record's, and each is cited to its source.</p>
  </div>
  ${full ? `<section class="refs" aria-labelledby="refs-${ed.edition.day}">
    <h2 id="refs-${ed.edition.day}">References</h2>
    <ol class="ref-list">${refs.map((r) => `<li id="ref-${esc(r.key)}">${esc(r.author)}${r.handle ? ` [@${esc(r.handle)}]` : ''} (${esc(r.year)}${r.suffix}) ${r.kind === 'story' ? `<i>${esc(r.title)}</i>` : esc(r.title)}. Available at: <a href="${esc(r.href)}"${r.kind === 'post' ? ' rel="noopener noreferrer" target="_blank"' : ''}>${esc(r.href)}</a> (Accessed: ${esc(published)}).</li>`).join('')}</ol>
  </section>
  ${Object.keys(L.figures).length ? `<section class="refs" aria-labelledby="figs-${ed.edition.day}"><h2 id="figs-${ed.edition.day}">Figures</h2><dl class="fig-list">${Object.values(L.figures).map((f) => `<div><dt>${esc(f.value)}</dt><dd>${esc(f.of)} <span class="cite">(<a href="#ref-${esc(f.source)}">${esc(byKey.get(f.source)?.cite ?? '')}</a>)</span></dd></div>`).join('')}</dl></section>` : ''}
  <p class="l-paper"><a href="/edition/${ed.edition.day}/">The Paper for ${esc(ed.edition.label)}</a></p>
  ${turn ? `<nav class="l-turn" aria-label="Other letters">${turn}</nav>` : ''}` : ''}
</article>`;
}

function letterPage(ed) {
  const L = ed.letter;
  return page({ title: `${L.subject} · The Newsletter · ${SITE.name}`, description: L.summary, path: `/newsletter/${ed.edition.day}/`, body: letterArticle(ed), mode: 'newsletter' });
}

function newsletterPage() {
  const latest = letters.at(-1);
  const earlier = [...letters].reverse().slice(1);
  const behind = latest ? say.letterGap(complete.filter((e) => e.edition.day > latest.edition.day).length, latest.edition.day) : '';
  const body = latest
    ? `${behind ? `<p class="note">${esc(behind)}</p>` : ''}${letterArticle(latest)}
${earlier.length ? `<section class="part letters" aria-labelledby="earlier-h"><div class="part-h"><h2 id="earlier-h">Earlier letters</h2></div><ol class="st-list">${earlier.map((e) => `<li><a class="st" href="/newsletter/${e.edition.day}/"><span class="st-mag">${esc(shortDay(e.edition.day))}</span><span class="st-title">${esc(e.letter.subject)}<span class="st-dek">${esc(e.letter.summary)}</span></span><span class="st-side"><span class="lab lab-quiet">No. ${letters.indexOf(e) + 1}</span></span></a></li>`).join('')}</ol></section>` : ''}`
    : `<article class="letter"><header class="letterhead"><p class="lh-name">Monitoring the Situation</p><p class="lab lh-sub">The Newsletter</p></header>${empty('The first letter has not been written.', 'Soochiebot writes one each morning from the day before. Until it does, this page says so rather than filling it.', 'h1')}</article>`;
  return page({ title: `The Newsletter · ${SITE.name}`, description: 'A letter a day by Soochiebot on what the internet paid attention to, from the record of Monitoring the Situation, with its references.', path: '/newsletter/', body, mode: 'newsletter' });
}

// ---------- the worlds: every story that groups of people described differently, side by side
//
// What the site is for ("People live in different worlds"), gathered from the stories that carry it: each world's
// own account of one event in a column, and across the foot of them what is on the record. All of it is the
// story's; nothing is written for this page.
const divided = [...stories].filter((s) => s.worlds.length).sort((a, b) => b.started - a.started);
function worldsPage() {
  const spread = (s) => `<article class="split" id="w-${esc(s.id)}" data-desks="${esc(s.desks.join(' '))}">
  <header class="split-h"><h3><a href="/story/${esc(s.id)}/">${esc(s.title)}</a></h3><p class="who">Began ${when(s.started)} · ${s.desks.map(deskName).map(esc).join(', ')} · ${viewsOf(s.n.views)}</p></header>
  <div class="split-cols">${s.worlds.map((w) => `<div class="split-w"><h4>${esc(w.name)}</h4><p>${esc(w.sees)}</p>${w.post && !w.post.unavailable ? `<p class="who">${xLink(w.post, `The post, by @${esc(w.post.author.handle)}`)}</p>` : ''}</div>`).join('')}</div>
  ${s.common ? `<div class="split-common"><h4 class="lab">On the record</h4><p>${esc(s.common)}</p></div>` : ''}
</article>`;
  const months = new Map();
  for (const s of divided) { const m = dayKey(s.started).slice(0, 7); if (!months.has(m)) months.set(m, []); months.get(m).push(s); }
  const body = `${head({ label: `${plural(divided.length, 'story', 'stories')} of ${n_(stories.length)}`, title: 'One story, different worlds', dek: 'Stories that groups of people described differently. Each group\'s account stands in its own column, and what is on the record runs underneath.' })}
${divided.length ? [...months].map(([m, list]) => `<section class="${m === [...months.keys()][0] ? 'part-1' : 'part'}" aria-labelledby="w-${m}"><h2 class="lab" id="w-${m}">${esc(MONTH.format(new Date(`${m}-15T12:00:00Z`)))}</h2>${list.map(spread).join('')}</section>`).join('\n') : empty('No story has been set out this way yet.')}`;
  return page({ title: `One story, different worlds · ${SITE.name}`, description: 'The stories that different groups of people described differently, side by side, with what is on the record under each.', path: '/worlds/', body, current: '/worlds/' });
}

// ---------- corrections: what the editor changed in a story, and what the paper got wrong

function correctionsPage() {
  const log = correctionLog(stories);
  // The paper's own corrections name days of the real record; a build without one of them (the fixture, or an
  // earlier time) prints the words and leaves out the link.
  const there = ({ href }) => { const [, kind, d] = href.match(/^\/(edition|newsletter)\/([\d-]+)\/$/) ?? []; return !kind || (kind === 'edition' ? hasEdition(d) : letters.some((e) => e.edition.day === d)); };
  const own = PAPER_CORRECTIONS.map((c) => `<li><p><b>${esc(ofDay(c.day))}.</b> ${esc(c.text)}${(c.links ?? []).filter(there).map((l) => ` <a href="${esc(l.href)}">${esc(l.text)}</a>.`).join('')}</p></li>`).join('');
  const count = `${inWords(log.entries).replace(/^./, (x) => x.toUpperCase())} ${log.entries === 1 ? 'correction' : 'corrections'} on ${inWords(log.stories)} ${log.stories === 1 ? 'story' : 'stories'}`;
  const months = new Map();
  for (const d of log.days) { const m = d.day.slice(0, 7); if (!months.has(m)) months.set(m, []); months.get(m).push(d); }
  const folds = [...months].map(([m, days], i) => `<details class="month"${i ? '' : ' open'}>
  <summary><span class="month-name">${esc(MONTH.format(new Date(`${m}-15T12:00:00Z`)))}</span><span class="lab lab-quiet">${plural(days.reduce((n, d) => n + d.entries.length, 0), 'correction', 'corrections')}</span></summary>
  ${days.map((d) => `<section class="month-day"><h3>${esc(longDay(d.day))}</h3><ul class="sources">${d.entries.map((e) => `<li><a href="/story/${esc(e.story)}/">${esc(e.title)}</a><p>${esc(e.text)}</p><p class="meta">${when(e.at, { year: true })}</p></li>`).join('')}</ul></section>`).join('\n  ')}
</details>`).join('\n');
  const body = `${head({ label: 'The record of changes', title: 'Corrections', dek: 'What was changed after a reader may have relied on it, with the time it was changed.' })}
<section class="part-1" id="paper" aria-labelledby="own-h"><div class="part-h"><h2 id="own-h">The paper</h2><p>Faults in how the numbers were drawn or the pages worded. Newest first.</p></div><ul class="sources">${own}</ul></section>
<section class="part" id="corrections" aria-labelledby="cor-h"><div class="part-h"><h2 id="cor-h">The stories</h2><p>${log.entries ? `${count}, newest first, in the editor's words. Each stands on its story's page too. Some correct what was written and some add what came later.` : 'No story has been corrected.'}</p></div>
${folds}
</section>`;
  return page({ title: `Corrections · ${SITE.name}`, description: 'Every correction made to a story, and what the paper itself got wrong.', path: '/corrections/', body, current: null });
}

// ---------- find a story
//
// The index is one file (/data/find.json) and the matching another (/find.js, tools/lib/find.mjs as it was tested);
// the page script brings both in when this page asks. Until it does the form stays hidden and the page says where
// every story is without it.
function findPage() {
  const months = [...periods.month].reverse();
  const body = `${head({ label: `${plural(stories.length, 'story', 'stories')}, ${plural(editions.length, 'day', 'days')}, ${plural(letters.length, 'letter', 'letters')}`, title: 'Find a story' })}
<section class="part-1" aria-label="Search">
  <form id="find" class="find" role="search" hidden><label for="find-q">A word, a name, a desk or a day</label> <input id="find-q" name="q" type="search" autocomplete="off" spellcheck="false" enterkeyhint="search" placeholder="hormuz, or 30 november"></form>
  <p id="find-said" class="find-said" role="status"></p>
  <ol class="st-list" id="find-out"></ol>
  <p class="note">Every story is also in <a href="/archive/#past">the back issues, under the day it began</a>.${months.length ? ` By month: ${months.map((m) => `<a href="/month/${m.period.id}/">${esc(m.period.label)}</a>`).join(', ')}.` : ''}</p>
</section>`;
  return page({ title: `Find a story · ${SITE.name}`, description: 'Search every story, day and letter on the record.', path: '/find/', body, current: '/find/' });
}
const findData = () => findIndex({
  stories: stories.map((s) => ({ ...s, title: curl(s.title), dek: curl(s.dek), day: dayKey(s.started), views: s.n.views, said: s.n.views == null ? null : viewsOf(s.n.views) })),
  days: editions.map((e) => ({ day: e.edition.day, lead: e.stories[0] ? curl(storyById.get(e.stories[0].id).title) : null, ...(wasRead(e) ? { views: e.counts.views, said: viewsOf(e.counts.views) } : {}) })),
  letters: letters.map((e) => ({ day: e.edition.day, subject: curl(e.letter.subject), summary: curl(e.letter.summary) })),
  desks: Object.fromEntries(DESKS.desks.map((d) => [d.id, d.name])),
  record: { from: FIRST_DAY, to: TODAY, gaps: daysFrom(FIRST_DAY, TODAY).filter((d) => !editionOf.has(d)).map((d) => { const [a, b] = dayBounds(d); return { day: d, read: READ_AT.some((t) => t >= a && t < b) }; }) },
});

const pinDate = (p) => when(Date.parse(p.created_at), { year: true });
function aboutPage() {
  const p = SITE.pinned;
  const body = `<section class="about">
  <p class="lab">Pinned</p>
  <blockquote class="pin-big">“${esc(p.text)}”</blockquote>
  <p class="by"><b>${esc(p.name)}</b><span>@${esc(p.handle)} · ${pinDate(p)}</span><a class="open" href="${esc(p.url)}" rel="noopener noreferrer" target="_blank">Open on X</a></p>
  ${p.quotes ? `<p class="pin-quoted">Quoting @${esc(p.quotes.handle)}: “${esc(p.quotes.text)}”</p>` : ''}
  <h1>${esc(SITE.line)}</h1>
  ${SITE.purpose.map((t) => `<p>${esc(t)}</p>`).join('')}
  <h2>How the paper is made</h2>
  <ol class="steps">
    <li><h3>Grok reads X.</h3><p>Every hour it records what is spreading on each of ${DESK_COUNT} desks: the posts exactly as written, and their numbers. It re-reads the posts it is tracking so that speed can be measured. It writes no words of its own.</p></li>
    <li><h3>Each post is checked.</h3><p>A post's id carries the moment it was created, so a record whose date does not match its id is rejected. Before a post appears here, X is asked directly whether it exists and whether its author and text match.</p></li>
    <li><h3>Claude writes the news.</h3><p>It reads each post before it is shown, leaves out what should not be shown, and writes the sentence above it. For the larger things it reads the reporting and writes a story: what happened, why it is spreading, how each world is seeing it, and what is on the record. It supplies no numbers.</p></li>
    <li><h3>The record sets the front page.</h3><p>Each morning the day before becomes an edition. Its stories are ranked by the views their posts gained that day, so the lead is the written story with the most views, and nobody chooses the order. Much of what was seen has no story, and each edition says how much.</p></li>
    <li><h3>Soochiebot writes the Newsletter.</h3><p>One letter a day on the day before, from that edition and nothing else, labelled as a program's and set apart from the news. Every number in it is one of the record's, cited in the Harvard style to the story or post it came from.</p></li>
  </ol>
  <h2>How to read it</h2>
  <dl class="glossary">
    <div><dt>The Paper and the Newsletter</dt><dd>Two ways to read the same record, switched under the nameplate, with Internet Pulse between them. The Paper is the day as a front page, ranked by the numbers. The Newsletter is Soochiebot's letter on the same day: what moved, what it means, and one call at the end, with its references.</dd></div>
    <div><dt>Views on the day</dt><dd>What a post gained between midnight and midnight, Eastern: its last reading that day less its last reading before the day began. A story's reach is the sum over its posts. A story that began earlier counts only what it gained that day, so a story that moves again rises again. A post nobody read for more than a day is measured from its first reading of the day instead, so the views it gained in between are never counted as one day's. They are in no edition. Where they come to a twentieth of the views a day prints, or more, the day says how many they were.</dd></div>
    <div><dt>Dates and times</dt><dd>Every time is Eastern time, marked ET, and names its day: Thu 3 Dec, 14:05 ET. The front page each morning is the last full day, with its date over it; what has happened since midnight is in the line marked Today so far, which opens. In an edition, a story that began that day gives the hour it began. A story still moving from an earlier day gives the day it began and is set in bold, so an old story never passes for the day's news. A story page that is more than two days old says so above its headline.</dd></div>
    <div><dt>The day in sixty seconds</dt><dd>The five largest stories of the day, each drawn against the clock: one bar for each Eastern hour, as tall as the views the story gained in it, drawn against its own busiest hour. So the bars say when a story moved, and the figure beside them says how far. A post is read about once an hour, so views between two readings are spread evenly across them, and the last hour is drawn at the pace it was last read at. Where X was not read for three hours or more, the edition says so under its date.</dd></div>
    <div><dt>Days read</dt><dd>The days on which X was read. On the others no views were counted, and a week, a month or a year names them. A day X was not read on still has a front page if a story began on it, with its stories in the order they began and no figures.</dd></div>
    <div><dt>The day to scale</dt><dd>Every view counted on the day, on one page. A section is as wide as its share of the day, or as deep on a phone, and each box in it is one post or one story, as large as the views it gained. A box with words is a story, in bold, or a post the editor described. Words that came after the day carry the day they were written. A blank box is a post that gained a million views or more and that nobody here has written about, then or since: it is counted, with its desk, and never shown. The ruled ground under the boxes is every smaller post, ruled into as many squares as there are posts.</dd></div>
    <div><dt>Front pages in small</dt><dd>The back issues are the same drawing at the size of a stamp: black where the paper had words, white where a post of a million views or more had none, grey for the rest.</dd></div>
    <div><dt>Big on X, not yet a story</dt><dd>The largest posts in the news sections that the editor described and no story covers.</dd></div>
    <div><dt>New stories, and stories from earlier days</dt><dd>The line over the day to scale counts the stories that began that day apart from older ones still drawing views.</dd></div>
    <div><dt>Posts that gained views, and posts written that day</dt><dd>Two counts of different things. A post goes on gaining views for days, so on most days more posts gain views than are written. A post is found some minutes or hours after it is written, so the count of posts written on a day, and the bars of when each section was posting, go on filling for a few days.</dd></div>
    <div><dt>When the editor is away</dt><dd>The numbers refresh every hour with nobody writing. If the editor has not been here for ${inWords(AWAY_HOURS)} hours, the pages its words lead say when it was last here, and the edition of a day it missed says so under its date.</dd></div>
    <div><dt>What the internet watched</dt><dd>The largest posts outside the news sections that no story covers: what people were passing around.</dd></div>
    <div><dt>Internet Pulse</dt><dd>The record's live instrument: single posts from every desk, written in the last ${PULSE_HOURS} hours and refreshed each hour. The largest leads, and the larger a post is, the larger it is set. It is ranked by size, not by time, so each post carries the day and time it was written. No account holds more than ${inWords(PULSE_PER_ACCOUNT)} ${PULSE_PER_ACCOUNT === 1 ? 'place' : 'places'}, however many of its posts are large: this is every corner of the internet, not the loudest one.</dd></div>
    <div><dt>Magnitude</dt><dd>The base ten log of views. 6.0 is a million views, 7.0 is ten million, 8.0 is a hundred million. Each whole step is ten times larger.</dd></div>
    <div><dt>Sections and desks</dt><dd>Six sections, from News to Life online, made of ${DESK_COUNT} desks. Each desk card has a bar for each of the last 24 hours: the views gained in that hour, drawn against the desk's own busiest hour, with a gap at midnight. The bars show when a desk moved; the magnitude beside its name says how large it is. The last ${inWords(EARLY)} are drawn lighter because they are early figures. A post last read within ${inWords(REREAD)} hours is carried on at the pace it had then, and a post nobody has found yet is not counted, so these bars go on changing for some hours. In the small hours about half as many posts are read again as by day, and many are not picked up afterwards, which accounts for part of the step down after midnight.</dd></div>
    <div><dt>Worlds</dt><dd>When groups of people are describing the same story differently, each description is set out beside the post that carries it, followed by what is on the record. <a href="/worlds/">Every story set out that way</a> is on one page.</dd></div>
    <div><dt>Standing</dt><dd>Established, developing, disputed, false or satire: the editor's reading of the story as a whole, with sources on its page.</dd></div>
    <div><dt>Quiet</dt><dd>Nothing on that desk cleared its floor. Quiet desks are shown, not filled.</dd></div>
  </dl>
  <h2>What is left out</h2>
  <p>Posts that show people who are not public figures, anything involving minors, pornography and gore, and private information of any kind. When one of these is at the centre of something large, the story is told without it.</p>
</section>`;
  return page({ title: `About · ${SITE.name}`, description: 'Why this paper exists and how it is made: Grok reads X, Claude writes the news, the record sets the front page, Soochiebot writes the Newsletter.', path: '/about/', body, current: '/about/' });
}

// ---------- write

rmSync(OUT, { recursive: true, force: true });
const put = (rel, text) => { const p = join(OUT, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
put('index.html', frontEd ? editionPage(frontEd, { front: true }) : page({ title: `${SITE.name}: ${SITE.line}`, description: SITE.line, path: '/', body: empty('The first edition is being read.', 'The record has no day yet.'), current: '/', front: true }));
for (const ed of editions) { put(`edition/${ed.edition.day}/index.html`, editionPage(ed)); put(`data/edition/${ed.edition.day}.json`, JSON.stringify({ ...ed, partial: undefined }, null, 1) + '\n'); }
put('pulse/index.html', pulsePage());
put('desks/index.html', desksPage());
put('stories/index.html', storiesPage());
put('newsletter/index.html', newsletterPage());
for (const ed of letters) put(`newsletter/${ed.edition.day}/index.html`, letterPage(ed));
put('about/index.html', aboutPage());
put('archive/index.html', archivePage());
put('corrections/index.html', correctionsPage());
put('worlds/index.html', worldsPage());
put('find/index.html', findPage());
put('data/find.json', JSON.stringify(findData()));
cpSync(join(REPO, 'tools', 'lib', 'find.mjs'), join(OUT, 'find.js'));
for (const kind of KINDS) for (const p of periods[kind]) { put(`${kind}/${p.period.id}/index.html`, periodPage(p)); put(`data/period/${p.period.id}.json`, JSON.stringify(p, null, 1) + '\n'); }
for (const g of DESKS.groups) put(`section/${g.id}/index.html`, sectionPage(g));
for (const d of desks) put(`desk/${d.id}/index.html`, deskPage(d));
for (const s of stories) put(`story/${s.id}/index.html`, storyPage(s));
put('404.html', page({ title: `Not found · ${SITE.name}`, description: 'No such page.', path: '/404', body: head({ label: '404', title: 'Nothing recorded here.', dek: '<a href="/">Back to the front page.</a>' }) }));
// The sheet, the script, the icon, and the two pictures a phone or a link preview asks for.
for (const f of ['styles.css', 'app.js', 'favicon.svg', 'apple-touch-icon.png', 'og.png']) cpSync(join(REPO, 'site', f), join(OUT, f));
if (FONTS) for (const f of FONTS.files) cpSync(join(REPO, 'site', 'fonts', f), join(OUT, 'fonts', f));
// Cloudflare adds its analytics beacon to every page on this zone; it is allowed by name. It also
// adds an inline bot-check script, which stays blocked: no inline script runs here, Cloudflare's included.
const CSP = `default-src 'none'; script-src 'self' https://static.cloudflareinsights.com; ${fontPolicy(FONTS)}; img-src 'self' data:; connect-src 'self' https://cloudflareinsights.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
put('_headers', `/*\n  Content-Security-Policy: ${CSP}\n  Strict-Transport-Security: max-age=31536000\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: strict-origin-when-cross-origin\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n  X-Robots-Tag: noindex\n`);
put('robots.txt', 'User-agent: *\nDisallow: /\n');
put('data/pulse.json', JSON.stringify({ as_of: new Date(NOW).toISOString(), demo: DEMO, desks: desks.map((d) => ({ id: d.id, code: d.code, posts: d.posts, views: d.views, magnitude: d.mag })), pulse: pulse.map((it) => ({ id: it.id, url: it.post.url, desk: it.deskInfo?.id ?? null, line: it.line, created_at: it.post.created_at, views: it.n.views, magnitude: it.n.magnitude, views_per_hour: it.pace })), stories: live.map((s) => ({ id: s.id, title: s.title, desks: s.desks, standing: s.standing, started_at: s.started_at, updated_at: s.updated_at, ...s.n })) }, null, 1));
if (DEMO) put('DEMO', 'Built from invented data. Never deploy this folder.\n');
if (aged.length) console.log(`pulse: left off ${aged.length} ${aged.length === 1 ? 'post' : 'posts'} older than ${PULSE_HOURS} hours (${aged.map((it) => `${it.id} at ${Math.round(it.ageH)} h`).join(', ')})`);
if (held.length) {
  const by = new Map();
  for (const it of held) by.set(it.post.author.handle.toLowerCase(), (by.get(it.post.author.handle.toLowerCase()) ?? 0) + 1);
  console.log(`pulse: held back ${held.length} ${held.length === 1 ? 'post' : 'posts'} over ${inWords(PULSE_PER_ACCOUNT)} to an account (${[...by].map(([h, n]) => `${h} ${n}`).join(', ')})`);
}
if (unshown) console.warn(`warning: ${unshown} ${unshown === 1 ? 'post' : 'posts'} not shown because X has not confirmed ${unshown === 1 ? 'it' : 'them'} (listed above); the rest of the site is built`);
console.log(`built ${DEMO ? 'DEMO ' : ''}site: ${pulse.length} on the pulse, ${stories.length} stories (${live.length} current), ${desks.filter((d) => d.posts).length}/${desks.length} desks active, ${records.size} posts, as of ${new Date(NOW).toISOString()}`);
console.log(`built periods: ${KINDS.map((k) => `${periods[k].length} ${k}${periods[k].length === 1 ? '' : 's'}`).join(', ')}`);
console.log(`editor: ${EDITOR.never ? 'not yet begun' : `last here ${new Date(EDITOR.last).toISOString()}, ${EDITOR.hours.toFixed(1)} h before the newest capture${EDITOR.away ? ': AWAY, and the pages say so' : ''}`}`);
console.log(`built paper: ${editions.length} editions, front page ${frontEd ? `${frontEd.edition.day}${frontEd.partial ? ' (so far)' : ''}, lead ${frontEd.stories[0]?.id ?? 'none'}` : 'none'}, ${letters.length} with a letter`);
