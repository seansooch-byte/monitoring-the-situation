#!/usr/bin/env node
// Is the live site current, and is anybody writing it? Reads two times off the front page and says how old they
// are: the as-of time, which is the newest capture the build read, and the time the editor was last here
// (<meta name="mts:editor">, tools/lib/editor.mjs). So a site that stopped shipping shows here however healthy
// each part looks on its own, and so does one whose numbers go on refreshing with nobody writing: from 15
// December 2026 the editor was gone for eight days and the as-of time alone said FRESH.
//
//   node tools/check-stale.mjs [url] [--max-minutes N] [--max-editor-minutes N] [--numbers-only]
//
// With --numbers-only the line still says that the editor is gone, but only the numbers decide the exit. The
// numbers can be mended within the hour, so they are asked about every hour. An editor is away until somebody signs
// it back in, and a mail an hour about that is a mail nobody reads: the schedule asks about it twice a day.
// The url defaults to MTS_SITE_URL, then https://situation.seansooch.dev/; the limits to 180 and 360.
// Exit 0: FRESH. Exit 1: STALE, NO EDITOR, or both. Exit 2: UNREACHABLE (no page), BLOCKED (Cloudflare answered
// this machine with a challenge, so the page was never seen), NOASOF or NOEDITOR (the page does not carry the
// time): nothing can be said. One line is printed either way, so a scheduler can mail it as it is. This file stands alone: the scheduled check fetches it and nothing else (.github/workflows/stale.yml).
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_URL = 'https://situation.seansooch.dev/';
export const DEFAULT_MAX_MINUTES = 180;
// The same six hours after which the pages say the editor is away (AWAY_HOURS); a test holds the two together.
export const DEFAULT_MAX_EDITOR_MINUTES = 360;
const CLOCKS = 60; // minutes a pass may be stamped ahead of this clock before the stamp is taken for a mistake
const FETCH_TIMEOUT_MS = 20000;

const instant = (s) => {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z$/.test(s ?? '')) return null;
  const at = Date.parse(s);
  return Number.isFinite(at) ? at : null;
};
// The instant in the page's <time id="asof" datetime="...">, or null.
export function asOfFrom(html) {
  return instant((/<time\b[^>]*\bid="asof"[^>]*\bdatetime="([^"]+)"/.exec(html ?? '') ?? /<time\b[^>]*\bdatetime="([^"]+)"[^>]*\bid="asof"/.exec(html ?? ''))?.[1]);
}
// The instant in the page's <meta name="mts:editor" content="...">, or null ("never" is null too).
export function editorFrom(html) {
  return instant(/<meta\b[^>]*\bname="mts:editor"[^>]*\bcontent="([^"]*)"/.exec(html ?? '')?.[1]);
}

// The verdict on a page fetched at `now`: a pure function of the page, the clock and the limits. `numbers` is the
// verdict on the as-of time alone.
export function staleness(html, now, maxMinutes = DEFAULT_MAX_MINUTES, maxEditorMinutes = DEFAULT_MAX_EDITOR_MINUTES) {
  const at = asOfFrom(html);
  if (at == null) return { code: 2, numbers: 2, line: 'NOASOF: the page has no readable as-of time (id="asof" datetime="...")' };
  const iso = (t) => new Date(t).toISOString().replace(/\.000Z$/, 'Z');
  const old = (t) => Math.round((now - t) / 60000);
  const hours = (m) => `${(m / 60).toFixed(1)} h`;
  const age = Math.max(0, old(at));
  const stale = age > maxMinutes ? `STALE: as of ${iso(at)}, ${age} min old (${hours(age)}), over the ${maxMinutes} min limit` : null;
  const numbers = stale ? 1 : 0;
  const seen = editorFrom(html);
  if (seen == null || old(seen) < -CLOCKS) {
    const what = seen == null ? 'the page does not say when the editor was last here (<meta name="mts:editor">)' : `the page says the editor was here ${iso(seen)}, which has not come yet`;
    return { code: stale ? 1 : 2, numbers, age, line: stale ? `${stale}; NOEDITOR: ${what}` : `NOEDITOR: ${what}; the numbers are fresh, as of ${iso(at)} (${age} min old)` };
  }
  const away = Math.max(0, old(seen));
  const gone = away > maxEditorMinutes ? `NO EDITOR: last here ${iso(seen)}, ${away} min ago (${hours(away)}), over the ${maxEditorMinutes} min limit` : null;
  if (stale) return { code: 1, numbers, age, line: gone ? `${stale}; ${gone}` : stale };
  if (gone) return { code: 1, numbers, age, line: `${gone}; the numbers are fresh, as of ${iso(at)} (${age} min old)` };
  return { code: 0, numbers, age, line: `FRESH: as of ${iso(at)} (${age} min old), editor here ${iso(seen)} (${away} min ago)` };
}

async function main(argv) {
  const limits = { '--max-minutes': DEFAULT_MAX_MINUTES, '--max-editor-minutes': DEFAULT_MAX_EDITOR_MINUTES };
  const rest = [];
  let numbersOnly = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--numbers-only') { numbersOnly = true; continue; }
    if (!(argv[i] in limits)) { rest.push(argv[i]); continue; }
    limits[argv[i]] = Number(argv[++i]);
  }
  if (rest.some((a) => a.startsWith('--')) || !Object.values(limits).every((n) => Number.isFinite(n) && n > 0)) { console.log('usage: node tools/check-stale.mjs [url] [--max-minutes N] [--max-editor-minutes N] [--numbers-only]'); return 2; }
  const url = rest[0] ?? process.env.MTS_SITE_URL ?? DEFAULT_URL;
  let html;
  try {
    const r = await fetch(url, { redirect: 'follow', headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (r.headers.get('cf-mitigated') === 'challenge') {
      console.log(`BLOCKED: ${url} answered ${r.status} with a Cloudflare challenge to this machine, which says nothing about the site; ask from elsewhere, or at the Worker's workers.dev address`);
      return 2;
    }
    if (!r.ok) throw new Error(`answered ${r.status}`);
    html = await r.text();
  } catch (e) {
    console.log(`UNREACHABLE: ${url} ${e.name === 'TimeoutError' ? `did not answer within ${FETCH_TIMEOUT_MS / 1000} s` : e.message}`);
    return 2;
  }
  const v = staleness(html, Date.now(), limits['--max-minutes'], limits['--max-editor-minutes']);
  console.log(v.line);
  return numbersOnly ? v.numbers : v.code;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
