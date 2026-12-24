// The sentences the site writes about itself: whether the editor is here, why a page is empty, how a day was
// covered. They are kept in one place and tested in every state (tests/editor.test.mjs), because a sentence typed
// into a page for the state its author was looking at is false in the others: "The first pulse is being read."
// stood for six days over a pulse that had been read 1,330 times.
//
// Expected behaviour:
//   - Each function takes plain figures and gives a sentence, or '' when there is nothing to say. None of them
//     reads a file or a clock.
//   - A sentence is true of the state it is given, and stays true while the page stands: it dates things and
//     never says "now" or "ago". What only the editor could know (what a post is) is never guessed at.
//   - Text, not markup: the build escapes and places it.
import { ZONE_LABEL, clockTime, dayBounds, dayKey, shortDayOf, stamp } from './clock.mjs';

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const inWords = (n) => WORDS[n] ?? n.toLocaleString('en-US');
const cap = (s) => s.replace(/^./, (c) => c.toUpperCase());
const n_ = (n) => n.toLocaleString('en-US');
const times = (n) => (n === 1 ? 'once' : `${n_(n)} times`);
const DAY = 86400000;
const noonOf = (day) => dayBounds(day)[0] + 12 * 3600000;

// ---------- the editor

// The one notice, over the pages the editor's words lead. `runs`: how often X was read after the last pass.
// `lead`: the front page's lead, when there is one, as { started, day, partial }: when the story began, the day the page
// covers, and whether that day is still going. It leads for what it gained on that day, which is all that is claimed
// for it: it is seldom the largest story written (on 20 December it was the 41st of 332).
export function awayNotice(editor, { runs, now, lead = null }) {
  if (!editor.away) return '';
  const last = `The editor was last here on ${stamp(editor.last, { ref: now })}.`;
  if (!runs) return `${last} X has not been read since either.`;
  const since = ` X has been read ${times(runs)} since, so the counts go on, but no story and no line about a post has been written.`;
  const old = lead && lead.started <= editor.last ? ` This front page leads with the written story that gained the most views on ${shortDayOf(noonOf(lead.day))}${lead.partial ? ' so far' : ''}. It began ${dayKey(lead.started) === lead.day ? 'that day' : `on ${shortDayOf(lead.started)}`}.` : '';
  return last + since + old;
}

// What a row of 24 bars on a desk card is. The last `early` hours are drawn lighter and this says why: they go on
// changing, up or down, until their posts have been found and read again. `gap`: whether midnight shows in the row.
export const deskBars = (early, { gap = true } = {}) => `Each bar is one hour of views gained, drawn against the desk's own busiest hour${gap ? '; the gap is midnight' : ''}. The last ${inWords(early)} are lighter: they are early figures, and change as posts are found and read again.`;

// A finished day the editor missed. `began`: the stories in its edition that began on it. `ref`: the day itself.
export function dayEditor(presence, { began, ref }) {
  if (!presence || presence.passes > 0) return '';
  const last = presence.last ? `, and was last here on ${stamp(Date.parse(presence.last), { ref })}` : '';
  return `The editor was not here on this day${last}. ${began
    ? `${cap(inWords(began))} ${began === 1 ? 'story' : 'stories'} that began on it ${began === 1 ? 'was' : 'were'} written later.`
    : 'No story that began on it has been written.'}`;
}
export const editorCount = (presence) => (!presence ? '' : presence.passes ? `Editor here ${times(presence.passes)}` : 'No editor that day');

// Days as spans, in order: Wed 16 to Fri 18 Dec and Sun 20 Dec.
function daysInWords(days, ref) {
  const noon = noonOf;
  const spans = [];
  for (const d of [...days].sort()) {
    const s = spans.at(-1);
    if (s && Math.round((noon(d) - noon(s[1])) / 86400000) === 1) s[1] = d; else spans.push([d, d]);
  }
  const year = (d) => (d.slice(0, 4) === new Date(ref).toISOString().slice(0, 4) ? '' : ` ${d.slice(0, 4)}`);
  const said = spans.map(([a, b]) => {
    const [x, y] = [shortDayOf(noon(a)), shortDayOf(noon(b))];
    if (a === b) return x + year(a);
    return `${a.slice(0, 7) === b.slice(0, 7) ? x.replace(/ [A-Z][a-z]{2}$/, '') : x + (year(a) === year(b) ? '' : year(a))} to ${y}${year(b)}`;
  });
  return said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said.at(-1)}` : said[0];
}

// A week, a month or a year: the finished days in it that the editor missed, as spans.
export function periodEditor(days, { began, ref }) {
  if (!days.length) return '';
  const those = days.length === 1 ? 'that day' : 'those days';
  return `The editor was not here on ${daysInWords(days, ref)}. ${began
    ? `${cap(inWords(began))} ${began === 1 ? 'story' : 'stories'} that began on ${those} ${began === 1 ? 'was' : 'were'} written later.`
    : `No story that began on ${those} has been written.`}`;
}

// ---------- the days X was read, and the days it was not

// What a day's gaps did to its figures. `coverage` is the edition's; `start` and `end` bound the day; `last` and
// `next` are the readings either side of it, where there are any; `onward` is whether what was gained after the day's
// last reading counts toward the next day, which takes a reading on that day and an edition of it; `num` sets a
// figure as the page does. It follows from the rule for views on the day (contract/PAPER.md): a post is counted from
// its last reading before midnight when that was within a day of it, and from its first after it when it was not.
// `by` is the latest reading before the day's end: a stretch that runs past it is still open.
export function dayRead({ coverage, start, end, last = null, by = null, next = null, onward = false, partial = false }) {
  if (!coverage) return '';
  const at = (t) => stamp(t, { ref: start });
  if (!coverage.runs) {
    if (partial) return `X has not been read since midnight.${last == null ? '' : ` It was last read on ${at(last)}.`}`;
    const either = last != null && next != null ? ` It was read last on ${at(last)} and next on ${at(next)}.` : last != null ? ` It was last read on ${at(last)}.` : next != null ? ` It was first read on ${at(next)}.` : '';
    return `X was not read on this day, so the views gained on it are ${onward ? 'counted toward the next day' : 'in no edition'}.${either}`;
  }
  const edge = (t) => (t <= start || t >= end ? 'midnight' : `${clockTime(t)} ${ZONE_LABEL}`);
  return coverage.gaps.map((g) => {
    const from = Date.parse(g.from), to = Date.parse(g.to), before = g.last_read == null ? null : Date.parse(g.last_read);
    const span = `X was not read from ${edge(from)} to ${edge(to)}`;
    // the evening
    if (to >= end) {
      return onward
        ? `${span}. What a post gained between its last reading on this day and its first on the next counts toward the next day. A post written in between counts from when it was first read.`
        : `${span}, nor ${next == null ? 'since' : `again until ${at(next)}`}. The views gained in the rest of this day are in no edition${next == null ? ' yet' : ''}.`;
    }
    if (partial && by != null && to > by) return `X has not been read since ${clockTime(from)} ${ZONE_LABEL}, so the figures below stop there.`;
    // between two readings of the day
    if (from > start) return `${span}. Views gained in that time are in the day's figures, drawn evenly across those hours.`;
    // the morning
    if (before == null) return `${span}, where the record begins.`;
    const near = start - before <= DAY;
    const said = [`${span} (the reading before was ${at(before)}${near ? '' : ', more than a day earlier'}).`];
    if (near) said.push('What posts gained from that reading to their first on this day is in the day\'s figures, drawn evenly across those hours.');
    return said.join(' ');
  }).join(' ');
}
// What a day's count of views left out, for the line under that count: the posts last read too long before the day to be
// counted from there. It is said once it comes to LEFT_OUT of the views the day prints, and it does not take a gap: X can
// be read every hour and a post that had dropped off the re-read list be picked up again. (From 9 October to 21 December
// 2026 that was 17 days of 71, three of them after a gap.)
const LEFT_OUT = 1 / 20;
export function leftOut({ coverage, views }, num) {
  const { posts, views: left } = coverage?.opening?.uncounted ?? { posts: 0, views: 0 }, one = posts === 1;
  if (!left || left < LEFT_OUT * views) return '';
  return `${cap(inWords(posts))} of the posts counted on this day had last been read more than a day before it began. The ${num(left)} views ${one ? 'it' : 'they'} gained from then to ${one ? 'its' : 'their'} first reading on the day are in no edition.`;
}
// A week, a month or a year: the days in it that no view was counted on, whether or not they have an edition.
export const periodUnread = (days, { ref }) => (!days.length ? '' : `${daysInWords(days, ref)} ${days.length === 1 ? 'adds' : 'add'} nothing to these figures: X was read too little on ${days.length === 1 ? 'that day' : 'those days'}, or not at all.`);
export const NOT_MEASURED = 'not measured';

// ---------- the stories of a day

// With nobody here to write the day, its first story is only the largest of those that have been written, before
// it or since. Where nobody measured the first one's views (`read` is false) none of the day's has a size: they stand in
// the order they began.
export function leadStanding(presence, { read = true, stories = 1 } = {}) {
  if (!read) return stories === 1 ? 'The one written story that began on this day' : 'The first written story to begin on this day';
  return presence && presence.passes === 0 ? 'The day\'s largest written story' : 'The day\'s largest story';
}

// New stories apart from old ones still drawing views. (The line once gave one figure for both: "94 stories" on
// a day when none had begun.) A week, a month or a year says what its old ones came before.
export function storyCounts({ began, stories }, before = 'earlier days') {
  const old = stories - began;
  return [began ? `${n_(began)} new ${began === 1 ? 'story' : 'stories'}` : 'No new story', ...(old > 0 ? [`${n_(old)} from ${before}`] : [])];
}
export const storySentence = (c) => storyCounts(c).join(' and ');

// How much of a day has no words: from the edition's `scale`. `num` sets a figure as the page does.
export function unworded({ large, worded, views }, num) {
  if (!large.posts) return '';
  const blank = large.posts - worded.posts;
  const head = `${n_(large.posts)} ${large.posts === 1 ? 'post' : 'posts'} gained a million views or more on this day: ${num(large.views)} views, ${Math.round((100 * large.views) / views)}% of the day.`;
  // Words that came after the day are printed in it, each with its date, and the note says how many they are.
  const late = worded.later ? ` ${cap(inWords(worded.later))} ${worded.later === 1 ? 'was' : 'were'} written about after the day was over, and ${worded.later === 1 ? 'says' : 'each says'} when.` : '';
  if (!blank) return `${head} Every one has a story or a line from the editor.${late}`;
  if (!worded.posts) return `${head} None has a story or a line from the editor, so each is drawn blank.`;
  return `${head} ${n_(blank)} of them ${blank === 1 ? 'has' : 'have'} no story and no line from the editor, so ${blank === 1 ? 'it is' : 'they are'} drawn blank.${late}`;
}

// ---------- pages with nothing on them

const ONCE = 'A post appears here once the editor has read it and written the line above it.';
// `aged`: posts the editor passed that are now older than the pulse's window. `large`: posts written inside the
// window that drew a million views or more and are in no story.
export function emptyPulse({ editor, stories, active, desks, hours, aged, large }) {
  if (editor.never && !stories) return { title: 'The first pulse is being read.', text: `The instrument is recording on ${active} of ${desks} desks. Posts appear here once each has been confirmed with X and passed by the editor.` };
  const out = [ONCE];
  if (aged) out.push(`Every post the editor has passed is now older than ${hours} hours.`);
  if (large) out.push(`In ${aged ? 'those' : 'the last'} ${hours} hours ${inWords(large)} ${large === 1 ? 'post' : 'posts'} with no line and no story drew a million views or more. ${large === 1 ? 'It is' : 'They are'} counted and not shown.`);
  return { title: 'No post is on the pulse.', text: out.join(' ') };
}
export function emptyStories({ stories, hours, newest = null, now = null }) {
  if (!stories) return { title: 'No story has been written yet.', text: '' };
  return { title: `No story from the last ${hours} hours has been written.`, text: newest ? `The newest began on ${stamp(newest.started, { ref: now })}.` : '' };
}
export function emptyDesk({ posts }) {
  return { title: 'Nothing from this desk is on the pulse right now.', text: posts
    ? `${cap(inWords(posts))} ${posts === 1 ? 'post' : 'posts'} on it ${posts === 1 ? 'was' : 'were'} counted in the last 24 hours. None is on the pulse, which shows only posts the editor has written a line for.`
    : 'No post on it was counted in the last 24 hours. A quiet desk is reported as quiet.' };
}
export const quietSection = ({ posts, views, read = true }) => (!read && !posts ? '' : posts || views ? 'No story and no described post. The posts are counted, not shown.' : 'Quiet: no post from this section was counted.');

// Today's box, where no post on the pulse was written since midnight. `pulse`: how many are on it. `top`: the
// largest post written since midnight that has no line and no story, as { views, desk }, already set as words (1.9M
// views, Sports).
export function largestToday({ pulse, top }) {
  const on = pulse ? 'Every post on the pulse was written before midnight.' : 'No post is on the pulse.';
  if (!top) return on;
  return `${on} The largest written since midnight with no line and no story has drawn ${top.views}, on the ${top.desk} desk. It is counted and not shown.`;
}

// The Newsletter, where finished days stand after the latest letter's. `days`: how many. `since`: the letter's day.
export function letterGap(days, since) {
  if (!days) return '';
  const day = shortDayOf(dayBounds(since)[0] + 12 * 3600000);
  return days === 1 ? `This is the latest letter, on ${day}. The next has not been written yet.` : `This is the latest letter, on ${day}. None has been written on the ${inWords(days)} days of the paper since.`;
}

// ---------- how often X was read

// A run can start a few minutes late, so an hourly record holds 22 to 24 runs in any 24 hours.
export const readRate = (runs) => (runs >= 22 ? 'Read from X every hour' : `Read from X ${times(runs)} in the last 24 hours`);
