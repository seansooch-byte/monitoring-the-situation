// The editor's presence, and the words the pages use about it (tools/lib/editor.mjs, tools/lib/say.mjs).
//
// Found on 22 December 2026: the editor had not run for six days, and the site said "The first pulse is being
// read." and "No stories written up yet." over a record of 332 stories. A page may be empty; it may not say
// something untrue about why. Every state a page can be in has its sentence here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AWAY_HOURS, editorState, loadPasses, passTimes, presence } from '../tools/lib/editor.mjs';
import * as say from '../tools/lib/say.mjs';

const T = (iso) => Date.parse(iso);
const HOUR = 3600000;
const LAST = T('2026-12-15T22:42:00Z'); // Tue 15 Dec, 17:42 ET
const NOW = T('2026-12-22T04:04:43Z');

// ---- reading the log

test('the editor\'s passes are the dated headings of its log, in time order, whatever else the log says', () => {
  const log = '# Log\n\n## 2026-12-15T21:58Z\n- Captures read: 2101Z.\n## 2026-12-15T20:16Z\n## Notes\n- see ## 2026-12-14T10:00Z inside a line\n## 2026-12-15T22:42Z\n## 2026-13-45T99:99Z\n';
  assert.deepEqual(passTimes(log), [T('2026-12-15T20:16:00Z'), T('2026-12-15T21:58:00Z'), LAST]);
  assert.deepEqual(passTimes(''), []);
});

test('a record with no log claims nothing about the editor\'s days', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mts-editor-'));
  try {
    assert.equal(loadPasses(dir), null, 'no log is not the same as a log with no pass in it');
    mkdirSync(join(dir, 'editor'));
    writeFileSync(join(dir, 'editor', 'LOG.md'), '## 2026-12-15T22:42Z\n');
    assert.deepEqual(loadPasses(dir), [LAST]);
    assert.equal(presence(null, 0, 1), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a day says how many times the editor was here in it, and when it was last here by the day\'s end', () => {
  const passes = [T('2026-12-15T05:10:00Z'), LAST];
  assert.deepEqual(presence(passes, T('2026-12-15T05:00:00Z'), T('2026-12-16T05:00:00Z')), { passes: 2, last: '2026-12-15T22:42:00.000Z' });
  assert.deepEqual(presence(passes, T('2026-12-18T05:00:00Z'), T('2026-12-19T05:00:00Z')), { passes: 0, last: '2026-12-15T22:42:00.000Z' });
  assert.deepEqual(presence(passes, T('2026-12-01T05:00:00Z'), T('2026-12-02T05:00:00Z')), { passes: 0, last: null }, 'a pass after the day never changes it');
});

// ---- here, away, or never

test('the editor is away once its last mark on the record is six hours old, and not before', () => {
  assert.equal(AWAY_HOURS, 6);
  const at = (h) => editorState({ passes: [LAST], now: LAST + h * HOUR });
  assert.equal(at(5.9).away, false);
  assert.equal(at(6).away, true);
  assert.equal(at(-0.5).away, false, 'a pass logged after the newest capture is not a negative absence');
  assert.equal(at(-0.5).hours, 0);
});

test('its last mark is the newest of its log, the pulse it stamped and the stories it wrote', () => {
  const s = (o) => editorState({ now: NOW, ...o }).last;
  assert.equal(s({ passes: [LAST], pulseAt: '2026-12-15T22:40:00Z', storyTimes: ['2026-12-15T21:50:00Z'] }), LAST);
  assert.equal(s({ passes: null, pulseAt: '2026-12-15T22:40:00Z', storyTimes: ['2026-12-15T21:50:00Z'] }), T('2026-12-15T22:40:00Z'));
  assert.equal(s({ passes: [LAST], pulseAt: '2026-12-15T22:40:00Z', storyTimes: ['2026-12-16T09:00:00Z'] }), T('2026-12-16T09:00:00Z'), 'a story mended by hand counts');
  const never = editorState({ passes: null, pulseAt: null, storyTimes: [], now: NOW });
  assert.deepEqual(never, { last: null, hours: null, away: false, never: true });
  assert.equal(editorState({ passes: [], pulseAt: 'soon', storyTimes: [null], now: NOW }).never, true, 'a stamp that is not a time is no mark');
});

// ---- the one notice

const away = editorState({ passes: [LAST], now: NOW });
const here = editorState({ passes: [NOW - HOUR], now: NOW });
const never = editorState({ passes: null, now: NOW });

test('the notice stands only while the editor is away, and every part of it stays true however late it is read', () => {
  assert.equal(say.awayNotice(here, { runs: 1, now: NOW }), '');
  assert.equal(say.awayNotice(never, { runs: 40, now: NOW }), '', 'a record with no editor yet has its own words');
  const n = say.awayNotice(away, { runs: 148, now: NOW });
  assert.equal(n, 'The editor was last here on Tue 15 Dec, 17:42 ET. X has been read 148 times since, so the counts go on, but no story and no line about a post has been written.');
  assert.ok(!/\bago\b|\bhours\b|\bdays\b|now|current/.test(n), 'nothing in it goes out of date while the page stands');
  assert.match(say.awayNotice(away, { runs: 1, now: NOW }), /X has been read once since, so the counts go on,/);
  assert.match(say.awayNotice(away, { runs: 0, now: NOW }), /X has not been read since either\.$/);
});

test('on the front page the notice says how old the lead is, when the lead is older than the absence', () => {
  const lead = (over) => say.awayNotice(away, { runs: 148, now: NOW, lead: { started: T('2026-12-12T15:00:00Z'), day: '2026-12-20', partial: false, ...over } });
  assert.match(lead({}), / This front page leads with the written story that gained the most views on Sun 20 Dec\. It began on Sat 12 Dec\.$/);
  assert.ok(!/largest/.test(lead({})), 'it leads for one day\'s views, and is seldom the largest story written');
  assert.match(lead({ day: '2026-12-12' }), /most views on Sat 12 Dec\. It began that day\.$/);
  assert.match(lead({ day: '2026-12-22', partial: true }), /most views on Tue 22 Dec so far\. It began on Sat 12 Dec\.$/);
  assert.ok(!lead({ started: LAST + HOUR }).includes('front page'), 'a story written up since is no sign of an old page');
});

test('a year other than the page\'s is written in the notice', () => {
  const jan = editorState({ passes: [LAST], now: T('2027-01-03T12:00:00Z') });
  assert.match(say.awayNotice(jan, { runs: 400, now: T('2027-01-03T12:00:00Z') }), /last here on Tue 15 Dec 2026, 17:42 ET\./);
});

// ---- a day's own sentence

test('an edition of a day the editor missed says so, and says whether anything that began on it was written later', () => {
  const missed = { passes: 0, last: '2026-12-15T22:42:00.000Z' };
  const ref = T('2026-12-18T05:00:00Z');
  assert.equal(say.dayEditor(missed, { began: 0, ref }), 'The editor was not here on this day, and was last here on Tue 15 Dec, 17:42 ET. No story that began on it has been written.');
  assert.equal(say.dayEditor(missed, { began: 1, ref }), 'The editor was not here on this day, and was last here on Tue 15 Dec, 17:42 ET. One story that began on it was written later.');
  assert.match(say.dayEditor(missed, { began: 3, ref }), /Three stories that began on it were written later\.$/);
  assert.match(say.dayEditor({ passes: 0, last: null }, { began: 0, ref }), /^The editor was not here on this day\. No story/);
  assert.equal(say.dayEditor({ passes: 22, last: missed.last }, { began: 0, ref }), '', 'a day it was here needs no notice, even with no new story');
  assert.equal(say.dayEditor(null, { began: 0, ref }), '', 'CONTROL: with no log handed in, nothing is claimed');
});

test('the lead is the day\'s largest story only when somebody was here to write the day', () => {
  assert.equal(say.leadStanding({ passes: 22 }), 'The day\'s largest story');
  assert.equal(say.leadStanding(null), 'The day\'s largest story');
  assert.equal(say.leadStanding({ passes: 0 }), 'The day\'s largest written story');
});

test('the counts line tells new stories from old ones still drawing views', () => {
  assert.deepEqual(say.storyCounts({ began: 7, stories: 95 }), ['7 new stories', '88 from earlier days']);
  assert.deepEqual(say.storyCounts({ began: 1, stories: 1 }), ['1 new story']);
  assert.deepEqual(say.storyCounts({ began: 0, stories: 94 }), ['No new story', '94 from earlier days']);
  assert.deepEqual(say.storyCounts({ began: 0, stories: 0 }), ['No new story']);
  assert.deepEqual(say.storyCounts({ began: 40, stories: 90 }, 'before the week'), ['40 new stories', '50 from before the week']);
  assert.equal(say.storySentence({ began: 7, stories: 95 }), '7 new stories and 88 from earlier days');
  assert.equal(say.storySentence({ began: 0, stories: 94 }), 'No new story and 94 from earlier days');
});

test('the editor\'s passes are counted beside the readings', () => {
  assert.equal(say.editorCount({ passes: 22 }), 'Editor here 22 times');
  assert.equal(say.editorCount({ passes: 1 }), 'Editor here once');
  assert.equal(say.editorCount({ passes: 0 }), 'No editor that day');
  assert.equal(say.editorCount(null), '');
});

// ---- the pulse with nothing on it

test('an empty pulse says why: never begun, gone stale, or nothing passed', () => {
  const first = say.emptyPulse({ editor: never, stories: 0, active: 12, desks: 19, hours: 36, aged: 0, large: 0 });
  assert.equal(first.title, 'The first pulse is being read.');
  assert.match(first.text, /recording on 12 of 19 desks/);

  const stale = say.emptyPulse({ editor: away, stories: 332, active: 19, desks: 19, hours: 36, aged: 45, large: 171 });
  assert.equal(stale.title, 'No post is on the pulse.');
  assert.equal(stale.text, 'A post appears here once the editor has read it and written the line above it. Every post the editor has passed is now older than 36 hours. In those 36 hours 171 posts with no line and no story drew a million views or more. They are counted and not shown.');

  const quiet = say.emptyPulse({ editor: here, stories: 332, active: 19, desks: 19, hours: 36, aged: 0, large: 0 });
  assert.equal(quiet.text, 'A post appears here once the editor has read it and written the line above it.');
  assert.match(say.emptyPulse({ editor: here, stories: 3, active: 1, desks: 19, hours: 36, aged: 0, large: 1 }).text, /In the last 36 hours one post with no line and no story drew a million views or more\. It is counted and not shown\.$/);
  for (const e of [stale, quiet]) assert.ok(!/first|yet/.test(e.title + e.text), 'a pulse that has run is never called the first');
});

test('a record with stories is never said to have none', () => {
  assert.equal(say.emptyStories({ stories: 0, hours: 48 }).title, 'No story has been written yet.');
  const e = say.emptyStories({ stories: 332, hours: 48, newest: { started: T('2026-12-15T17:00:00Z') }, now: NOW });
  assert.equal(e.title, 'No story from the last 48 hours has been written.');
  assert.equal(e.text, 'The newest began on Tue 15 Dec, 12:00 ET.');
});

// ---- a desk and a section with no words

test('a desk is called quiet only when it was quiet', () => {
  assert.deepEqual(say.emptyDesk({ posts: 0 }), { title: 'Nothing from this desk is on the pulse right now.', text: 'No post on it was counted in the last 24 hours. A quiet desk is reported as quiet.' });
  assert.deepEqual(say.emptyDesk({ posts: 214 }), { title: 'Nothing from this desk is on the pulse right now.', text: '214 posts on it were counted in the last 24 hours. None is on the pulse, which shows only posts the editor has written a line for.' });
  assert.match(say.emptyDesk({ posts: 1 }).text, /^One post on it was counted/);
  assert.equal(say.quietSection({ posts: 0, views: 0 }), 'Quiet: no post from this section was counted.');
  assert.equal(say.quietSection({ posts: 214, views: 9e6 }), 'No story and no described post. The posts are counted, not shown.');
  assert.equal(say.quietSection({ posts: 0, views: 9e6 }), 'No story and no described post. The posts are counted, not shown.', 'views from posts written earlier are not quiet');
});

// ---- today's box

test('today\'s largest post, with nothing of today\'s on the pulse, is a desk and a number', () => {
  assert.equal(say.largestToday({ pulse: 0, top: null }), 'No post is on the pulse.');
  assert.equal(say.largestToday({ pulse: 12, top: null }), 'Every post on the pulse was written before midnight.');
  assert.equal(say.largestToday({ pulse: 0, top: { views: '1.9M views', desk: 'Sports' } }), 'No post is on the pulse. The largest written since midnight with no line and no story has drawn 1.9M views, on the Sports desk. It is counted and not shown.');
});

// ---- what is large and has no words

test('a day says how much of it has no words', () => {
  const s = say.unworded({ large: { posts: 147, views: 376e6 }, worded: { posts: 0, views: 0 }, views: 648.5e6 }, (n) => `${Math.round(n / 1e6)}M`);
  assert.equal(s, '147 posts gained a million views or more on this day: 376M views, 58% of the day. None has a story or a line from the editor, so each is drawn blank.');
  const t = say.unworded({ large: { posts: 173, views: 463e6 }, worded: { posts: 43, views: 200e6 }, views: 784e6 }, (n) => `${Math.round(n / 1e6)}M`);
  assert.equal(t, '173 posts gained a million views or more on this day: 463M views, 59% of the day. 130 of them have no story and no line from the editor, so they are drawn blank.');
  assert.match(say.unworded({ large: { posts: 9, views: 4e6 }, worded: { posts: 8, views: 4e6, later: 2 }, views: 8e6 }, String), /1 of them has no story and no line from the editor, so it is drawn blank\. Two were written about after the day was over, and each says when\.$/);
  assert.match(say.unworded({ large: { posts: 2, views: 4e6 }, worded: { posts: 2, views: 4e6, later: 1 }, views: 8e6 }, String), /Every one has a story or a line from the editor\. One was written about after the day was over, and says when\.$/);
  assert.equal(say.unworded({ large: { posts: 0, views: 0 }, worded: { posts: 0, views: 0 }, views: 1 }, String), '');
  assert.match(say.unworded({ large: { posts: 2, views: 4e6 }, worded: { posts: 2, views: 4e6 }, views: 8e6 }, String), /Every one has a story or a line from the editor\.$/);
});

// ---- a Newsletter that has fallen behind the paper

test('the Newsletter says when finished days stand after its latest letter', () => {
  assert.equal(say.letterGap(0, '2026-12-20'), '');
  assert.equal(say.letterGap(1, '2026-12-19'), 'This is the latest letter, on Sat 19 Dec. The next has not been written yet.');
  assert.equal(say.letterGap(3, '2026-12-15'), 'This is the latest letter, on Tue 15 Dec. None has been written on the three days of the paper since.');
});

// ---- how often X was read

test('the head says "every hour" only when it was', () => {
  assert.equal(say.readRate(24), 'Read from X every hour');
  assert.equal(say.readRate(22), 'Read from X every hour');
  assert.equal(say.readRate(9), 'Read from X 9 times in the last 24 hours');
  assert.equal(say.readRate(1), 'Read from X once in the last 24 hours');
});

// ---- a run of days without the editor, for a week, a month or a year

test('a period names the days the editor missed, as spans, and says what that did to it', () => {
  const s = say.periodEditor(['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-20'], { began: 0, ref: NOW });
  assert.equal(s, 'The editor was not here on Wed 16 to Fri 18 Dec and Sun 20 Dec. No story that began on those days has been written.');
  assert.equal(say.periodEditor(['2026-11-30', '2026-12-01'], { began: 2, ref: NOW }), 'The editor was not here on Mon 30 Nov to Tue 1 Dec. Two stories that began on those days were written later.');
  assert.equal(say.periodEditor(['2026-12-16'], { began: 0, ref: NOW }), 'The editor was not here on Wed 16 Dec. No story that began on that day has been written.');
  assert.equal(say.periodEditor([], { began: 0, ref: NOW }), '');
});

test('no sentence carries an em dash or an en dash', () => {
  const out = [say.awayNotice(away, { runs: 3, now: NOW, lead: { started: 0, day: '2026-12-20' } }), ...Object.values(say.emptyPulse({ editor: away, stories: 1, active: 1, desks: 19, hours: 36, aged: 1, large: 3 })), say.periodEditor(['2026-12-16', '2026-12-17'], { began: 0, ref: NOW })];
  for (const s of out) assert.ok(!/[\u2013\u2014]/.test(s), s);
});
