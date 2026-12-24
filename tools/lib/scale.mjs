// The day to scale: how much of a day has words, and the arithmetic that sets it out as one page where area is
// views. An edition carries the first (`scaleOf`, called by tools/lib/edition.mjs, so the numbers are the
// edition's own and the rules for what counts are applied before anything reaches here); a page of any size
// asks for the second (`layoutDay`).
//
// Expected behaviour (tests/scale.test.mjs holds it to this):
//   - Every view of the day is on the page once. A section's boxes and the block of its smaller posts add up to
//     the section's views, and the sections to the day's.
//   - A box is a story (all its posts on that section's desks, together), a post the editor described, or a post
//     with no words. A box is given to anything that gained LEAST views or more; the rest go in the block.
//   - Words written after the day are words. Such a box says the day they were written (`day`), and a story that began
//     after the day is named by its id and that day, not by its headline (contract/PAPER.md: a front page carries no
//     headline from a later day). So a box with no words is one nobody has written about, then or since.
//   - A story with posts on desks of two sections has a box in each. `first` marks the larger, where its headline
//     belongs, so a page need not set the same words twice.
//   - A post with no words is a number and a desk. Its id, its account and its text are not in the edition at all:
//     an id is a link, and nothing about a post is shown until the editor has passed it (contract/PAPER.md).
//   - The layout keeps every area exact and the boxes near square. It rounds nothing: the page does, in its units.
export const LEAST = 1e6;

const sum = (list) => list.reduce((n, x) => n + x.views, 0);

// `posts`: every post that counted on the day, as { id, views, desk, section, handle }. `stories`: the edition's
// stories, ranked. `lines`: the editor's line for each post it described. `later`: what was written about a post
// outside the edition, as { line, day? } or { story, day }. `groups`: the sections, in order.
export function scaleOf({ posts, stories, lines, later = {}, groups, least = LEAST }) {
  const total = sum(posts);
  const storyOf = new Map();
  for (const s of stories) for (const p of s.posts) if (!storyOf.has(p.id)) storyOf.set(p.id, s.id);
  // A post's words where it is in no story of the day: the line it had by the day's end, or whatever came later.
  const wordsFor = (p) => {
    if (lines[p.id]?.line) return { post: p.id, handle: p.handle, line: lines[p.id].line };
    const w = later[p.id];
    if (!w) return null;
    return w.line ? { post: p.id, handle: p.handle, line: w.line, ...(w.day ? { day: w.day } : {}) } : { told: w.story, day: w.day };
  };
  const worded = (p) => storyOf.has(p.id) || Boolean(wordsFor(p));

  const sections = groups.map((g) => {
    const mine = posts.filter((p) => p.section === g.id);
    const byStory = new Map();
    const alone = [];
    for (const p of mine) {
      const s = storyOf.get(p.id);
      if (!s) { alone.push(p); continue; }
      if (!byStory.has(s)) byStory.set(s, []);
      byStory.get(s).push(p);
    }
    const boxes = [], small = [];
    for (const [story, ps] of byStory) {
      if (sum(ps) < least) { small.push(...ps); continue; }
      const lead = [...ps].sort((a, b) => b.views - a.views || (a.id < b.id ? -1 : 1))[0];
      boxes.push({ key: story, views: sum(ps), posts: ps.length, desk: lead.desk, story });
    }
    for (const p of alone) {
      if (p.views < least) { small.push(p); continue; }
      boxes.push({ key: p.id, views: p.views, posts: 1, desk: p.desk, ...wordsFor(p) });
    }
    boxes.sort((a, b) => b.views - a.views || (a.key < b.key ? -1 : 1));
    const views = sum(mine);
    return { id: g.id, name: g.name, views, share: total ? views / total : 0, boxes, rest: { posts: small.length, views: sum(small) } };
  });

  // The place each story's words are set: its largest box.
  const largest = new Map();
  for (const s of sections) for (const b of s.boxes) if (b.story && !(largest.get(b.story)?.views >= b.views)) largest.set(b.story, b);
  for (const s of sections) for (const b of s.boxes) { delete b.key; if (b.story) b.first = largest.get(b.story) === b; }

  const large = posts.filter((p) => p.views >= least);
  const said = large.filter(worded);
  return {
    least,
    views: total,
    large: { posts: large.length, views: sum(large) },
    worded: { posts: said.length, views: sum(said), later: said.filter((p) => !storyOf.has(p.id) && wordsFor(p).day).length },
    worded_views: sum(posts.filter(worded)),
    sections,
  };
}

export const hasWords = (b) => Boolean(b.story || b.line || b.told);

// ---------- the page

// Boxes laid into a rectangle in the order given, each with an area in proportion to its views, a row at a time
// along the shorter side, a row ending when one more box would make its boxes longer and thinner (the squarified
// treemap of Bruls, Huizing and van Wijk, 2000).
function squarify(boxes, area) {
  const out = [];
  let { x, y, w, h } = area;
  let left = sum(boxes);
  const per = left > 0 ? (w * h) / left : 0;
  let i = 0;
  while (i < boxes.length && left > 0) {
    const side = Math.min(w, h);
    let row = 0, n = 0, worst = Infinity;
    while (i + n < boxes.length) {
      const next = row + boxes[i + n].views * per;
      const depth = next / side;
      let bad = 0;
      for (let k = 0; k <= n; k++) { const len = (boxes[i + k].views * per) / depth; bad = Math.max(bad, len / depth, depth / len); }
      if (n && bad > worst) break;
      worst = bad; row = next; n++;
    }
    const depth = i + n === boxes.length ? (w * h) / side : row / side;
    let along = 0;
    for (let k = 0; k < n; k++) {
      const len = (boxes[i + k].views * per) / (row / side);
      out.push(w >= h ? { ...boxes[i + k], x, y: y + along, w: depth, h: len } : { ...boxes[i + k], x: x + along, y, w: len, h: depth });
      along += len;
    }
    if (w >= h) { x += depth; w -= depth; } else { y += depth; h -= depth; }
    for (let k = 0; k < n; k++) left -= boxes[i + k].views;
    i += n;
  }
  return out;
}

// The day on a page of `width` by `height`. By columns, each section is a column as wide as its share, its smaller
// posts in one block at the foot; by rows (a phone), each is a band as deep as its share. Boxes come back with
// everything scaleOf gave them and x, y, w and h in the page's own units.
export function layoutDay(scale, { width, height, by = 'columns' }) {
  let at = 0;
  const columns = scale.sections.map((s) => {
    const part = scale.views ? s.views / scale.views : 0;
    const area = by === 'rows' ? { x: 0, y: at, w: width, h: height * part } : { x: at, y: 0, w: width * part, h: height };
    at += by === 'rows' ? area.h : area.w;
    const foot = s.views ? area.h * (s.rest.views / s.views) : 0;
    const top = area.h - foot;
    return {
      id: s.id, ...area,
      boxes: s.boxes.length ? squarify(s.boxes, { ...area, h: top }) : [],
      rest: s.rest.views > 0 ? { ...s.rest, x: area.x, y: area.y + top, w: area.w, h: foot } : null,
    };
  });
  return { width, height, by, columns };
}

// The same page at the size of a stamp, for the back issues: three paths in whole units. What has words is
// printed (`ink`), what has none is an outline (`blank`), and the smaller posts are a tone at the foot (`rest`).
// A box is never less than a unit each way, so a post that had words is still a mark on its day.
export function miniature(scale, { width, height }) {
  const rect = ({ x, y, w, h }) => {
    const l = Math.min(Math.round(x), width - 1), t = Math.min(Math.round(y), height - 1);
    const r = Math.max(l + 1, Math.min(Math.round(x + w), width)), b = Math.max(t + 1, Math.min(Math.round(y + h), height));
    return `M${l} ${t}h${r - l}v${b - t}h-${r - l}z`;
  };
  const out = { ink: '', blank: '', rest: '' };
  for (const c of layoutDay(scale, { width, height }).columns) {
    for (const b of c.boxes) out[hasWords(b) ? 'ink' : 'blank'] += rect(b);
    if (c.rest) out.rest += rect(c.rest);
  }
  return out;
}
