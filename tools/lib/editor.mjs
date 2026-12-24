// When the editor was here. The numbers on the site refresh themselves every hour with no model running, so a
// site whose editor has stopped looks alive: the as-of time is fresh and the counts move. Between 15 and 22
// December 2026 it had stopped, and nothing said so. This is the one place that knows.
//
// Expected behaviour (tests/editor.test.mjs holds it to this):
//   - A pass is a dated heading of editor/LOG.md ("## 2026-12-15T22:42Z", contract/EDITOR.md: one entry per
//     pass, append only). A record with no log (the demo) claims nothing about which days the editor was here.
//   - The editor's last mark on the record is the newest of its log, the pulse it stamped and the stories it
//     wrote, so a story mended by hand counts as somebody having been here.
//   - It is away once that mark is AWAY_HOURS old, measured to the newest capture, as every "ago" on a page is.
//     Six hours: the passes run hourly, and from 1 November to 15 December 2026 every gap of six hours or more
//     in the log was a real stop (19.8 hours at the least), and the longest that was not one was 5.9.
//   - A day's own figure (`presence`) reads only the passes up to the day's end, so a past edition never changes.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const AWAY_HOURS = 6;
const HOUR = 3600000;

// The passes in a log, in time order, as milliseconds.
export function passTimes(text) {
  return [...String(text ?? '').matchAll(/^## (\d{4}-\d\d-\d\dT\d\d:\d\dZ)\s*$/gm)]
    .map((m) => Date.parse(m[1])).filter(Number.isFinite).sort((a, b) => a - b);
}

// The passes logged under <dir>/editor/LOG.md, or null when there is no log.
export function loadPasses(dir) {
  const file = join(dir, 'editor', 'LOG.md');
  return existsSync(file) ? passTimes(readFileSync(file, 'utf8')) : null;
}

// One day (or any stretch): the passes inside it and the last one by its end.
export function presence(passes, start, end) {
  if (!passes) return null;
  const by = passes.filter((t) => t < end);
  return { passes: by.filter((t) => t >= start).length, last: by.length ? new Date(by.at(-1)).toISOString() : null };
}

// Here, away or never. `now` is the record's clock: when the newest capture finished.
export function editorState({ passes = null, pulseAt = null, storyTimes = [], now }) {
  const marks = [...(passes ?? []), ...[pulseAt, ...storyTimes].map((t) => (typeof t === 'number' ? t : Date.parse(t ?? '')))].filter(Number.isFinite);
  if (!marks.length) return { last: null, hours: null, away: false, never: true };
  const last = marks.reduce((a, b) => Math.max(a, b));
  const hours = Math.max(0, (now - last) / HOUR);
  return { last, hours, away: hours >= AWAY_HOURS, never: false };
}
