// Numbers derived from captures. Nothing here writes a word or invents a figure:
// every value is arithmetic on readings the grabber recorded.

const HOUR = 3600000;

// Every reading of every post, joined across captures, oldest first.
export function seriesByPost(captures) {
  const out = new Map();
  for (const c of captures) {
    for (const o of c.observations ?? []) {
      const at = Date.parse(o.at);
      if (isNaN(at)) continue;
      if (!out.has(o.id)) out.set(o.id, []);
      out.get(o.id).push({ ...o, at });
    }
  }
  for (const list of out.values()) list.sort((a, b) => a.at - b.at);
  return out;
}

// Magnitude is the base ten log of views, to one decimal. 7.0 is ten million views.
export function magnitude(views) {
  if (!Number.isFinite(views) || views <= 0) return null;
  return Math.round(Math.log10(views) * 10) / 10;
}

// Readings that carry a view count, with any that go backwards dropped (X recounts now and then).
function climbing(list) {
  const pts = [];
  let top = -1;
  for (const o of list ?? []) {
    if (!Number.isFinite(o.views) || o.views < top) continue;
    top = o.views;
    pts.push({ at: o.at, views: o.views });
  }
  return pts;
}

// Views at time t, read off the line between the two nearest readings. Null outside the readings.
function viewsAt(pts, t) {
  if (!pts.length || t < pts[0].at) return null;
  const last = pts[pts.length - 1];
  if (t >= last.at) return last.views;
  for (let i = 1; i < pts.length; i++) {
    if (t <= pts[i].at) {
      const a = pts[i - 1], b = pts[i];
      return a.views + (b.views - a.views) * ((t - a.at) / (b.at - a.at));
    }
  }
  return last.views;
}

export function trend(lastHour, hourBefore) {
  if (lastHour == null || hourBefore == null) return 'new';
  if (lastHour === 0 && hourBefore === 0) return 'still';
  if (lastHour > hourBefore * 1.25) return 'rising';
  if (lastHour < hourBefore * 0.8) return 'fading';
  return 'steady';
}

// A story's numbers: the latest reading of each of its posts, added up.
export function storyNumbers(ids, series, now) {
  let views = 0, measured = 0, unmeasured = 0, gone = 0;
  let perHour = null, prevPerHour = null;
  for (const id of ids) {
    const list = series.get(id) ?? [];
    const pts = climbing(list);
    if (list.length && list[list.length - 1].state !== 'live') gone++;
    if (!pts.length) { unmeasured++; continue; }
    measured++;
    views += pts[pts.length - 1].views;
    const v0 = viewsAt(pts, now), v1 = viewsAt(pts, now - HOUR), v2 = viewsAt(pts, now - 2 * HOUR);
    if (v0 != null && v1 != null) perHour = (perHour ?? 0) + (v0 - v1);
    if (v1 != null && v2 != null) prevPerHour = (prevPerHour ?? 0) + (v1 - v2);
  }
  return {
    views: measured ? views : null,
    magnitude: measured ? magnitude(views) : null,
    unmeasured, gone,
    perHour: perHour == null ? null : Math.round(perHour),
    prevPerHour: prevPerHour == null ? null : Math.round(prevPerHour),
    trend: trend(perHour, prevPerHour),
  };
}

// Views gained per hour in each of `bins` equal slices of [from, to], for a set of posts.
// A gain between two readings is spread evenly over the time between them; before the first
// reading it is spread from the moment the post was created.
//
// After its last reading a post is still gaining views that nobody has read yet. It is carried on to `to` at the
// pace of the stretch that ended there, as an edition does with the last hour of a day (tools/lib/edition.mjs), but
// only when that reading was live, was a gain and was taken in the last `carry` milliseconds: a post read longer ago
// than the re-read list allows has left the list, and carrying it would draw views that no reading will ever bear
// out. Without this a row of bars falls away at its end whatever its posts did.
export function deskTrace(posts, series, { from, to, bins, carry = 0 }) {
  const out = new Array(bins).fill(0);
  const width = (to - from) / bins;
  const spread = (a, b, pace) => {
    const first = Math.max(0, Math.floor((a - from) / width));
    const last = Math.min(bins - 1, Math.floor((b - from) / width));
    for (let k = first; k <= last; k++) {
      const lo = Math.max(a, from + k * width), hi = Math.min(b, from + (k + 1) * width);
      if (hi > lo) out[k] += pace * (hi - lo);
    }
  };
  for (const p of posts) {
    const read = series.get(p.id) ?? [];
    let prev = { at: p.created, views: 0 }, pace = 0;
    for (const o of climbing(read)) {
      if (o.at <= prev.at) continue;
      pace = (o.views - prev.views) / (o.at - prev.at);
      if (pace > 0) spread(prev.at, o.at, pace);
      prev = o;
    }
    const last = read[read.length - 1];
    if (pace > 0 && last.state === 'live' && last.at === prev.at && to - prev.at <= carry) spread(prev.at, to, pace);
  }
  return out.map((g) => g / (width / HOUR));
}

// No account takes more than `limit` places in a list ranked largest first. Its largest posts
// stay where they are; the rest are handed back apart, so whoever cut the list can say what it
// left out. X handles ignore case, so the account is its handle in lower case.
export function placesPerAccount(ranked, limit, handleOf) {
  const taken = new Map(), kept = [], held = [];
  for (const it of ranked) {
    const account = handleOf(it).toLowerCase();
    const place = (taken.get(account) ?? 0) + 1;
    taken.set(account, place);
    (place <= limit ? kept : held).push(it);
  }
  return { kept, held };
}
