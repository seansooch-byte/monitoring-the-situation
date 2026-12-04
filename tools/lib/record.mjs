// The record as every tool reads it: the capture files under a folder, in the order they were made, with
// each post once and every reading. The build and tools/edition.mjs both read it here, so a day's edition is
// the same whichever of them makes it (contract/PAPER.md: same record, same bytes).
//
// Expected behaviour (tests/record.test.mjs holds it to this):
//   - Only run files are read: capture/YYYY/MM/DD/HHMMZ.json, in name order, which is time order. The
//     grabber's notes and scratch beside them are never opened.
//   - A file that is not JSON costs its own place and nothing else: it is left out, named in `unread`, and
//     the caller says so. One broken file must not stop the site (DECISIONS.md, 2026-11-03 and 2026-12-04).
//   - A post is captured again and again; a later capture may carry it with no desk (as a reference), so
//     a field is filled once and a blank never overwrites it.
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { walk } from './files.mjs';

const RUN_FILE = /^\d{4}Z\.json$/;

// Pure: the captures, already parsed, to { posts, observations }.
export function mergeRecord(captures) {
  const merged = new Map();
  const observations = [];
  for (const c of captures) {
    for (const p of c.posts ?? []) {
      const had = merged.get(p.id);
      if (!had) { merged.set(p.id, { ...p }); continue; }
      for (const [k, v] of Object.entries(p)) if (had[k] == null || (Array.isArray(had[k]) && !had[k].length && Array.isArray(v) && v.length)) had[k] = v;
    }
    for (const o of c.observations ?? []) observations.push(o);
  }
  return { posts: [...merged.values()], observations };
}

// Every capture under <dir>/capture, parsed. `unread` lists the files that were not JSON, relative to <dir>.
export function loadRecord(dir) {
  const captures = [];
  const unread = [];
  for (const file of walk(join(dir, 'capture'), (n) => RUN_FILE.test(n))) {
    let doc;
    try { doc = JSON.parse(readFileSync(file, 'utf8')); } catch { doc = null; }
    if (doc && typeof doc === 'object' && !Array.isArray(doc) && doc.run && typeof doc.run === 'object') captures.push(doc);
    else unread.push(relative(dir, file));
  }
  return { captures, unread, ...mergeRecord(captures) };
}
