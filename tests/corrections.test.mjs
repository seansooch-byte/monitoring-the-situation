// The corrections page: every correction the editor logged on a story, in one place, and the paper's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAPER_CORRECTIONS, correctionLog } from '../tools/lib/corrections.mjs';

const stories = [
  { id: 'b', title: 'Beta', corrections: [{ at: '2026-12-01T16:45:00Z', text: 'Second.' }, { at: '2026-11-25T16:40:00Z', text: 'First.' }] },
  { id: 'a', title: 'Alpha' },
  { id: 'c', title: 'Gamma', corrections: [{ at: '2026-12-02T04:30:00Z', text: 'Late in the evening, Eastern.' }] },
];

test('every correction is listed once, newest first, under the Eastern day it was made', () => {
  const log = correctionLog(stories);
  assert.deepEqual(log.days.map((d) => [d.day, d.entries.map((e) => [e.story, e.text])]), [
    ['2026-12-01', [['c', 'Late in the evening, Eastern.'], ['b', 'Second.']]],
    ['2026-11-25', [['b', 'First.']]],
  ]);
  assert.equal(log.entries, 3);
  assert.equal(log.stories, 2);
});

test('a correction with no time or no words stops the build and names its story', () => {
  assert.throws(() => correctionLog([{ id: 'x', title: 'X', corrections: [{ at: 'soon', text: 'y' }] }]), /story x/);
  assert.throws(() => correctionLog([{ id: 'x', title: 'X', corrections: [{ at: '2026-12-01T16:45:00Z', text: ' ' }] }]), /story x/);
});

test('the paper\'s own corrections are dated, plain and say what was wrong and what is right', () => {
  assert.ok(PAPER_CORRECTIONS.length >= 3);
  for (const c of PAPER_CORRECTIONS) {
    assert.match(c.day, /^\d{4}-\d\d-\d\d$/);
    assert.ok(c.text.length > 80, c.text);
    assert.ok(!/[\u2013\u2014]/.test(c.text), 'no dash');
    for (const l of c.links ?? []) assert.match(l.href, /^\/[a-z]+\/([\w-]+\/)?$/);
  }
  assert.deepEqual(PAPER_CORRECTIONS.map((c) => c.day), PAPER_CORRECTIONS.map((c) => c.day).sort().reverse(), 'newest first');
});
