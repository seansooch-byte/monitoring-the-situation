#!/usr/bin/env node
// Build one edition of the paper from this repo's record (contract/PAPER.md).
//
//   node tools/edition.mjs [--day 2026-11-13] [--out dist/data/edition]
//
// Expected behaviour:
//   - The day defaults to yesterday, Eastern. The edition is written to <out>/<day>.json and a one-line
//     summary is printed. Nothing else is written.
//   - The record is read from files, the same ones and the same way as the build (tools/lib/record.mjs):
//     every capture, verified/posts.json, moments/, editor/LOG.md, contract/desks.json, contract/paper.json, and
//     newsletter/<day>.json when there is one. So this file and the site's /data/edition/<day>.json are
//     the same edition, byte for byte, and a letter written from one stands on the other. (Until
//     2026-12-04 this tool read only the captures of the days around the day, which left out a post whose
//     record was older than that, and the two disagreed.)
//   - The editor's lines come from the history of pulse/current.json: every version committed from 36
//     hours before the day to its end, the latest line for each post winning. Commits are history, so
//     a past day's stories, ranks and views do not change when the pulse moves on. Only the drawing of the day
//     (`scale`) takes in a line written later, and gives its date.
//   - All the rules are in tools/lib/edition.mjs. A broken letter stops the build: exit 1, with the
//     reasons, and no file written.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk } from './lib/files.mjs';
import { dayBounds, dayKey } from './lib/clock.mjs';
import { buildEdition } from './lib/edition.mjs';
import { loadPasses } from './lib/editor.mjs';
import { linesBetween, linesEver, pulseHistory } from './lib/pulse-history.mjs';
import { loadRecord } from './lib/record.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOUR = 3600000;
const readJSON = (p) => JSON.parse(readFileSync(p, 'utf8'));

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const day = arg('--day', dayKey(Date.now() - 24 * HOUR));
const out = arg('--out', join(REPO, 'dist', 'data', 'edition'));
const [start, end] = dayBounds(day);

const record = loadRecord(REPO);
for (const f of record.unread) console.warn(`warning: ${f} is not a capture this tool can read: left out`);

// The editor's lines, from the pulse's history.
const history = pulseHistory(REPO);
const lines = linesBetween(history, start, end);

const moments = walk(join(REPO, 'moments'), (n) => n.endsWith('.json')).map(readJSON);
const letterFile = join(REPO, 'newsletter', `${day}.json`);

let edition;
try {
  edition = buildEdition({
    day,
    desks: readJSON(join(REPO, 'contract', 'desks.json')),
    paper: readJSON(join(REPO, 'contract', 'paper.json')),
    posts: record.posts,
    observations: record.observations,
    runs: record.captures.map((c) => ({ at: c.run.finished_at, status: c.run.status })),
    editor: loadPasses(REPO),
    ledger: readJSON(join(REPO, 'verified', 'posts.json')),
    moments,
    lines,
    written: linesEver(history),
    letter: existsSync(letterFile) ? readJSON(letterFile) : null,
  });
} catch (err) {
  console.error(`edition ${day}: refused. ${err.message}`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, `${day}.json`), JSON.stringify(edition, null, 1) + '\n');
const lead = edition.stories[0];
const m = (n) => `${(n / 1e6).toFixed(1)}M`;
console.log(`edition ${day}: ${lead ? `lead ${lead.id} (${m(lead.reach)})` : 'no story'}, ${edition.counts.stories} stories (${edition.counts.began} began that day), ` +
  `${edition.unreported.length} not yet a story, ${edition.watched.length} watched, ${edition.counts.posts} posts, ${m(edition.counts.views)} views on the day` +
  `${edition.letter ? ', with the letter' : ', no letter'}`);
