// The record as every tool reads it (tools/lib/record.mjs): run files only, in time order, each post once,
// and a file that cannot be read costs its own place and nothing else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRecord, mergeRecord } from '../tools/lib/record.mjs';

const run = (at) => ({ id: at, started_at: at, finished_at: at, status: 'ok' });

function withRecord(files, check) {
  const dir = mkdtempSync(join(tmpdir(), 'mts-record-'));
  try {
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(join(dir, rel, '..'), { recursive: true });
      writeFileSync(join(dir, rel), typeof body === 'string' ? body : JSON.stringify(body));
    }
    check(loadRecord(dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('only run files are read, in the order they were made', () => {
  withRecord({
    'capture/2026/12/02/0105Z.json': { run: run('2026-12-02T01:05:00Z'), posts: [], observations: [{ id: '1', at: '2026-12-02T01:05:00Z', views: 20 }] },
    'capture/2026/12/01/2305Z.json': { run: run('2026-12-01T23:05:00Z'), posts: [], observations: [{ id: '1', at: '2026-12-01T23:05:00Z', views: 10 }] },
    'capture/NOTES.md': 'not a capture',
    'capture/TALLY.json': { not: 'a run' },
    'capture/work/2026-12-01T2305Z/saved.json': { run: run('2026-12-01T23:05:00Z'), observations: [{ id: '9', at: '2026-12-01T23:05:00Z', views: 1 }] },
  }, (r) => {
    assert.deepEqual(r.captures.map((c) => c.run.id), ['2026-12-01T23:05:00Z', '2026-12-02T01:05:00Z']);
    assert.deepEqual(r.observations.map((o) => o.views), [10, 20]);
    assert.deepEqual(r.unread, []);
  });
});

test('a file that is not a capture costs its own place and nothing else', () => {
  withRecord({
    'capture/2026/12/01/2305Z.json': { run: run('2026-12-01T23:05:00Z'), posts: [{ id: '1', desk: 'tech' }], observations: [] },
    'capture/2026/12/02/0005Z.json': '{ "run": { "id": "cut off in the mid',
    'capture/2026/12/02/0105Z.json': '[]',
    'capture/2026/12/02/0205Z.json': { posts: [{ id: '2' }] },
    'capture/2026/12/02/0305Z.json': { run: run('2026-12-02T03:05:00Z'), posts: [{ id: '3', desk: 'ai' }], observations: [] },
  }, (r) => {
    assert.deepEqual(r.posts.map((p) => p.id), ['1', '3'], 'the captures either side of the broken ones are read');
    assert.deepEqual(r.unread, ['capture/2026/12/02/0005Z.json', 'capture/2026/12/02/0105Z.json', 'capture/2026/12/02/0205Z.json'], 'and each one left out is named');
  });
});

test('a post is held once: a field is filled once and a blank never overwrites it', () => {
  const { posts, observations } = mergeRecord([
    { posts: [{ id: '1', desk: 'tech', flags: [], text: 'first' }], observations: [{ id: '1', at: 'a', views: 1 }] },
    { posts: [{ id: '1', desk: null, flags: ['old_content'], text: 'second', topic: 't' }], observations: [{ id: '1', at: 'b', views: 2 }] },
    { observations: [{ id: '1', at: 'c', views: 3 }] },
  ]);
  assert.deepEqual(posts, [{ id: '1', desk: 'tech', flags: ['old_content'], text: 'first', topic: 't' }]);
  assert.equal(observations.length, 3);
});

test('a folder with no captures is an empty record, not an error', () => {
  withRecord({ 'moments/x.json': {} }, (r) => {
    assert.deepEqual([r.captures, r.posts, r.observations, r.unread], [[], [], [], []]);
  });
});
