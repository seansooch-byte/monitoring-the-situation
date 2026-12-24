// How the paper sets a count (tools/lib/figures.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { num, viewsOf } from '../tools/lib/figures.mjs';

test('a figure is rounded first and given its unit after, so none is a thousand of the unit below', () => {
  for (const [n, said] of [[0, '0'], [1, '1'], [999, '999'], [1000, '1K'], [1049, '1K'], [9949, '9.9K'], [9999, '10K'], [14500, '15K'], [999499, '999K'], [999500, '1M'], [999999, '1M'],
    [1e6, '1M'], [1.25e6, '1.3M'], [653.6e6, '653.6M'], [999.94e6, '999.9M'], [999.95e6, '1B'], [1.13e9, '1.1B'], [null, 'n/a'], [undefined, 'n/a']]) assert.equal(num(n), said, String(n));
  for (let n = 1; n < 2e9; n = Math.ceil(n * 1.0007)) assert.ok(!/^\d{4}/.test(num(n)), `${n} prints as ${num(n)}`);
});

test('one view is a view', () => {
  for (const [n, said] of [[1, '1 view'], [0, '0 views'], [2, '2 views'], [999700, '1M views']]) assert.equal(viewsOf(n), said);
});
