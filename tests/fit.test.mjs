// Copyfitting (tools/lib/fit.mjs): the size at which words fill a box and do not run out of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEAD, fit, lines, width } from '../tools/lib/fit.mjs';

const HEAD = 'The FAA stopped departures at every US airport, citing a communications problem';

test('a line is as wide as its letters, and a letter the table does not know is given a wide one\'s room', () => {
  assert.ok(width('M', 'head') > width('i', 'head') * 2);
  assert.equal(width('ab', 'text'), width('a', 'text') + width('b', 'text'));
  assert.ok(width('漢', 'head') >= width('M', 'head'));
  assert.equal(width('é', 'head'), width('e', 'head'), 'an accent does not widen a letter');
});

test('words are set in whole words, and a word wider than the box does not fit it', () => {
  assert.equal(lines('one', 1000, 20, 'head'), 1);
  assert.ok(lines(HEAD, 200, 20, 'head') > lines(HEAD, 400, 20, 'head'));
  assert.equal(lines('communications', 30, 20, 'head'), Infinity);
});

test('the size is the largest that fits, never over the most asked for and null under the least', () => {
  const o = { face: 'head', most: 60, least: 12 };
  const big = fit(HEAD, 400, 300, o), small = fit(HEAD, 160, 120, o);
  assert.ok(big > small && small >= 12, `${big} ${small}`);
  for (const [w, h, f] of [[400, 300, big], [160, 120, small]]) {
    assert.ok(lines(HEAD, w, f, 'head') * f * LEAD.head <= h, 'it fits');
    assert.ok(lines(HEAD, w, f + 1, 'head') * (f + 1) * LEAD.head > h, 'and the next size up does not');
  }
  assert.equal(fit('Short', 2000, 900, o), 60);
  assert.equal(fit(HEAD, 60, 40, o), null, 'too small to read is not set at all');
  assert.equal(fit('', 100, 100, o), null);
});
