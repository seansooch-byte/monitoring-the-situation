// The paper's edition: one Eastern day of the record, ranked by the numbers (contract/PAPER.md).
// Pure: it reads only what it is handed and returns plain data, so the same record always gives the
// same edition, byte for byte. tools/edition.mjs gathers the record from the repo and calls this.
//
// Expected behaviour (tests/edition.test.mjs holds it to this):
//   - A post counts only if the ledger has it as ok, it carries no never-shown flag, and its desk
//     (the editor's where the pulse described it, else the grabber's, else that of a story citing it)
//     is a desk in desks.json.
//   - A post's views on the day are what it gained between the day's start and end; readings after
//     the end are ignored, and a post whose last reading is unavailable gained nothing and is dropped.
//   - The day is measured from the post's last reading before it began only when that reading was taken in the
//     `base_hours` (contract/paper.json, 24) before midnight. A post last read days ago is measured from its first
//     reading of the day instead, so the views it gained while nobody read it are never credited to one day.
//   - Stories begun by the day's end with views on the day, or begun that day, ranked by reach (the sum of their posts'
//     views on the day). The first leads; the first five are the briefing. Each story says the Eastern day it
//     began (`began_day`), so a page can tell a story of the day from one still moving from an earlier day.
//   - Each story also says when in the day it moved (`hours`): the views its posts gained in each Eastern hour,
//     a gain between two readings spread evenly over the time between them. They add up to its reach.
//   - Posts the editor described that no story cites are split into unreported (news sections) and
//     watched (the rest), largest first, one per account. Each carries the time it was written (`created_at`).
//   - `coverage` says how well the day was read: the runs that read X during it, and every stretch of
//     `gap_hours` (contract/paper.json, 3) or more with none. A day the instrument missed says so.
//   - No text from a post is ever copied into an edition.
//   - The day's letter (the Newsletter, contract/NEWSLETTER.md) must pass checkLetter against this edition, or
//     the edition is refused with every reason. It rides in the edition whole; the Paper prints its read.
import { dayBounds, dayKey, hourET } from './clock.mjs';
import { checkLetter } from './letter.mjs';

export const EDITION_SCHEMA = 'mts.edition/3';
const HOUR = 3600000, DAY = 24 * HOUR;
const DAYNAME = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

// The readings, indexed two ways: `byPost`, every reading of a post, oldest first, under its id; and `byDay`, the
// ids read on each UTC day, so an edition looks only at the posts that were read on its day and not at every
// post the record has ever held. The build makes an edition for each day of the record; it indexes once here and
// hands the index to every one. (Each edition used to scan every reading, then every post: fifty-five editions
// took thirty seconds of a thirty-eight second build, and the cost grew with the square of the record's length.)
export function indexReadings(observations) {
  const byPost = new Map(), byDay = new Map();
  for (const o of observations) {
    const t = Date.parse(o.at);
    if (Number.isNaN(t)) continue;
    let list = byPost.get(o.id);
    if (!list) byPost.set(o.id, list = []);
    list.push({ t, views: o.views, state: o.state });
    const d = Math.floor(t / DAY);
    let ids = byDay.get(d);
    if (!ids) byDay.set(d, ids = new Set());
    ids.add(o.id);
  }
  for (const list of byPost.values()) list.sort((a, b) => a.t - b.t);
  return { byPost, byDay };
}
// Posts by id, made once for a list of posts however many editions are built from it.
const ID_MAPS = new WeakMap();
function idMap(posts) {
  let m = ID_MAPS.get(posts);
  if (!m || m.size !== posts.length) ID_MAPS.set(posts, m = new Map(posts.map((p) => [p.id, p])));
  return m;
}
// Whole numbers that add up to `total`: each value rounded down, and what is left handed out one at a time to the
// values that lost most by it (the earliest first when they tie). So a story's hours add up to its reach exactly.
function wholeTo(values, total) {
  const sum = values.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) return values.map(() => 0);
  const scaled = values.map((v) => (v * total) / sum);
  const out = scaled.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = scaled.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0 && k < order.length; k++, left--) out[order[k][1]] += 1;
  return out;
}
// How many of a post's readings, sorted by time, were taken before `t`.
function countBefore(list, t) {
  let lo = 0, hi = list.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].t < t) lo = mid + 1; else hi = mid; }
  return lo;
}

// `readings` is indexReadings(observations) when the caller already has it; otherwise it is made here.
// `runs` is the record's runs as { at, status }: when each finished and how. Without it the edition says nothing
// about how well the day was read.
export function buildEdition({ day, desks, paper, posts, observations = [], readings = null, runs = null, ledger, moments, lines = {}, letter = null }) {
  const [start, end] = dayBounds(day);
  const groupOf = Object.fromEntries(desks.desks.map((d) => [d.id, d.group]));
  const never = new Set(paper.never_shown);
  const byId = idMap(posts);
  const { byPost: index, byDay } = readings ?? indexReadings(observations);
  // The posts read during the day. Only these can have gained anything on it, so they are the only ones the day's
  // counts and sections are added up from (sums and counts, so their order does not matter); a story's own posts
  // are looked up by id.
  const readToday = new Set();
  for (let d = Math.floor(start / DAY); d <= Math.floor((end - 1) / DAY); d++) for (const id of byDay.get(d) ?? []) if (byId.has(id)) readToday.add(id);
  const read = [...readToday].map((id) => byId.get(id));

  // A post's desk: the editor's, else the grabber's, else the first desk of a story that cites it.
  const storyDesk = new Map();
  for (const m of moments) for (const p of m.posts ?? []) if (!storyDesk.has(p.id) && m.desks?.length) storyDesk.set(p.id, m.desks[0]);
  const deskOf = (id) => lines[id]?.desk || byId.get(id)?.desk || storyDesk.get(id);
  function counts(id) {
    const p = byId.get(id);
    if (!p || ledger[id]?.result !== 'ok') return false;
    if ((p.flags ?? []).some((f) => never.has(f))) return false;
    return Boolean(groupOf[deskOf(id)]);
  }
  // Views gained on the day, or null when the post did not count or had vanished by the day's end.
  //
  // A post written before the day is measured from a reading, and which reading matters. The last one before
  // midnight stands for midnight only if it was taken shortly before: a post read on the 27th and next on the
  // 3rd gained its views across six days, and crediting them all to the 3rd once put a story from the 25th
  // second on that day's front page. So a reading older than `base_hours` before the day began is no base, and
  // the post is measured from its first reading of the day, which undercounts and never overcounts.
  const baseWindow = (paper.base_hours ?? 24) * HOUR;
  const measured = (r) => r.state === 'live' && typeof r.views === 'number';
  const gained = new Map();
  const tracks = new Map();
  function viewsOnDay(id) {
    if (gained.has(id)) return gained.get(id);
    let out = null;
    // The post's readings up to the day's end: a reading after it never changes the edition.
    const list = index.get(id) ?? [];
    const n = countBefore(list, end);
    const last = n ? list[n - 1] : null;
    if (last && measured(last) && counts(id)) {
      const created = Date.parse(byId.get(id).created_at);
      const inDay = countBefore(list, start + 1); // readings at or before the day's first instant
      // Where the day's count starts: at zero when the post was written, or at a reading.
      let from = { t: Math.max(created, start), views: 0 };
      if (created < start) {
        let before = null, first = null;
        for (let i = inDay - 1; i >= 0 && !before; i--) if (measured(list[i])) before = list[i];
        for (let i = inDay; i < n && !first; i++) if (measured(list[i])) first = list[i];
        const fresh = before && start - before.t <= baseWindow;
        from = fresh ? { t: start, views: before.views } : first ?? last;
      }
      out = Math.max(0, last.views - from.views);
      if (out > 0) tracks.set(id, { from, list, lo: inDay, hi: n, total: out });
    }
    gained.set(id, out);
    return out;
  }
  // When in the day those views came: 24 figures, one for each Eastern hour. A gain between two readings is
  // spread evenly over the time between them (as the desks' bars are, tools/lib/metrics.mjs); a reading that
  // goes backwards, which X's recounts cause, is passed over; and the hours are scaled to add up to the
  // post's views on the day, so the drawing and the number never disagree.
  function addHours(id, into) {
    const k = tracks.get(id);
    if (!k) return;
    const mine = Array(24).fill(0);
    let prev = k.from, sum = 0;
    for (let i = k.lo; i < k.hi; i++) {
      const r = k.list[i];
      if (!measured(r) || r.t <= prev.t || r.views <= prev.views) continue;
      const gain = r.views - prev.views, span = r.t - prev.t;
      for (let h = Math.floor((prev.t - start) / HOUR) * HOUR + start; h < r.t; h += HOUR) {
        const part = Math.min(r.t, h + HOUR) - Math.max(prev.t, h);
        if (part > 0) { const v = gain * (part / span); mine[hourET(h)] += v; sum += v; }
      }
      prev = r;
    }
    if (sum > 0) for (let h = 0; h < 24; h++) into[h] += mine[h] * (k.total / sum);
    // No span to spread over (a reading taken the instant the post was written): the gain is its last reading's hour's.
    else into[hourET(Math.max(start, Math.min(end - 1, k.list[k.hi - 1].t)))] += k.total;
  }

  // Stories: ranked by reach on the day.
  const cited = new Set(moments.flatMap((m) => (m.posts ?? []).map((p) => p.id)));
  const stories = [];
  for (const m of moments) {
    const began = Date.parse(m.started_at);
    const ps = (m.posts ?? []).map((p) => ({ id: p.id, role: p.role, views: viewsOnDay(p.id) }))
      .filter((p) => p.views !== null)
      .map((p) => ({ ...p, handle: byId.get(p.id).author?.handle ?? null }))
      .sort((a, b) => b.views - a.views || a.id.localeCompare(b.id));
    const reach = ps.reduce((n, p) => n + p.views, 0);
    const hours = Array(24).fill(0);
    for (const p of ps) addHours(p.id, hours);
    // A story is in the editions from the day it began: a front page never carries a headline from a later day,
    // whatever the story's earlier posts gained.
    if (!(began < end) || !(reach > 0 || began >= start)) continue;
    const sections = [...new Set((m.desks ?? []).map((d) => groupOf[d]).filter(Boolean))];
    stories.push({ id: m.id, title: m.title, dek: m.dek, standing: m.standing, desks: m.desks ?? [], sections, started_at: m.started_at, began_day: dayKey(began), reach, hours: wholeTo(hours, reach), posts: ps });
  }
  stories.sort((a, b) => b.reach - a.reach || a.started_at.localeCompare(b.started_at) || a.id.localeCompare(b.id));
  stories.forEach((s, i) => { s.rank = i + 1; });

  // Described, uncited posts: one place per account, largest first.
  const described = [];
  const held = new Set();
  const candidates = Object.keys(lines).filter((id) => !cited.has(id))
    .map((id) => ({ id, views: viewsOnDay(id) })).filter((p) => p.views)
    .sort((a, b) => b.views - a.views || a.id.localeCompare(b.id));
  for (const { id, views } of candidates) {
    const handle = byId.get(id).author?.handle ?? null;
    if (handle && held.has(handle)) continue;
    if (handle) held.add(handle);
    const desk = deskOf(id);
    described.push({ id, handle, desk, section: groupOf[desk], views, created_at: byId.get(id).created_at, line: lines[id].line });
  }
  const news = new Set(paper.news_sections);
  const unreported = described.filter((p) => news.has(p.section)).slice(0, paper.unreported);
  const watched = described.filter((p) => !news.has(p.section)).slice(0, paper.watched);

  // The day's posts, the sections and the counts.
  const dayPosts = read.filter((p) => { const t = Date.parse(p.created_at); return t >= start && t < end && viewsOnDay(p.id) !== null; });
  const all = read.filter((p) => viewsOnDay(p.id) !== null);
  const total = all.reduce((n, p) => n + viewsOnDay(p.id), 0);
  const sections = desks.groups.map((g) => {
    const mine = (p) => groupOf[deskOf(p.id)] === g.id;
    const hours = Array(24).fill(0);
    for (const p of dayPosts.filter(mine)) hours[hourET(Date.parse(p.created_at))] += 1;
    const views = all.filter(mine).reduce((n, p) => n + viewsOnDay(p.id), 0);
    return {
      id: g.id, name: g.name, posts: dayPosts.filter(mine).length, views, share: total ? views / total : 0, hours,
      stories: stories.filter((s) => s.sections.includes(g.id)).map((s) => s.id),
      items: described.filter((p) => p.section === g.id).slice(0, paper.section_items),
    };
  });

  // How well the day was read: the runs that read X during it, and each stretch of `gap_hours` or more inside
  // it with no reading. The record's last run closes the window, so a day still in progress is judged on the
  // hours it has had. A gap gives the stretch inside the day (`from`, `to`) and the reading before it
  // (`last_read`, which may be on an earlier day; null when the record has none).
  let coverage = null;
  if (runs) {
    const iso = (t) => new Date(t).toISOString();
    const read = runs.filter((r) => r.status !== 'down').map((r) => (typeof r.at === 'number' ? r.at : Date.parse(r.at))).filter(Number.isFinite).sort((x, y) => x - y);
    const inDay = read.filter((t) => t >= start && t < end);
    const earlier = read.filter((t) => t < start).at(-1) ?? null;
    const to = Math.min(end, Math.max(read.at(-1) ?? start, start));
    const least = (paper.gap_hours ?? 3) * HOUR;
    const gaps = [];
    let prev = earlier;
    for (const t of [...inDay, to]) {
      const from = Math.max(prev ?? start, start);
      if (t - from >= least) gaps.push({ from: iso(from), to: iso(t), last_read: prev == null ? null : iso(prev) });
      prev = Math.max(prev ?? t, t);
    }
    coverage = { runs: inDay.length, to: iso(to), gaps };
  }

  // The letter, if there is one, must stand on this edition: it may cite only what the edition holds.
  if (letter) {
    // A story must be in this edition; a post must be one X confirmed that the record may show (it counts), which
    // takes in a post the editor described the morning after, as a letter written then will cite.
    const inEdition = new Set(stories.map((s) => s.id));
    const known = { story: (id) => inEdition.has(id), post: (id) => counts(id) };
    const bad = checkLetter(letter, day, new Set(desks.desks.map((d) => d.id)), known);
    if (bad.length) throw new Error(`newsletter/${day}.json does not meet contract/NEWSLETTER.md: ${bad.join('; ')}`);
  }

  return {
    schema: EDITION_SCHEMA,
    edition: { kind: 'day', day, label: DAYNAME.format(new Date(`${day}T12:00:00Z`)), from: new Date(start).toISOString(), to: new Date(end).toISOString() },
    counts: { posts: dayPosts.length, accounts: new Set(dayPosts.map((p) => p.author?.handle)).size, desks: desks.desks.length, stories: stories.length, views: total },
    lead: stories[0]?.id ?? null,
    briefing: stories.slice(0, paper.briefing).map((s) => s.id),
    stories,
    unreported,
    watched,
    sections,
    coverage,
    letter: letter ?? null,
  };
}

export { dayKey };
