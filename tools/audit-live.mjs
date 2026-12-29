#!/usr/bin/env node
// Compare what is live with what was built, file by file. A status code proves nothing.
//
//   node tools/audit-live.mjs [https://situation.seansooch.dev] [--dir DIR]
//
// It compares dist/, or the build in DIR (tools/ship.sh ships from a folder of its own).
//
// Cloudflare adds two scripts to every HTML page on this zone (its bot check and its analytics
// beacon). They are removed before comparing; anything else that differs is a real difference.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const at = args.indexOf('--dir');
const [, dir] = at < 0 ? [] : args.splice(at, 2);
if (at >= 0 && !dir) throw new Error('--dir needs a folder');
const DIST = dir ? resolve(dir) : join(REPO, 'dist');
const HOST = (args[0] ?? JSON.parse(readFileSync(join(REPO, 'site.json'), 'utf8')).url).replace(/\/$/, '');

export const stripEdge = (html) => html.replace(/<script\b[^>]*>(?:(?!<\/script>)[\s\S])*?<\/script>/g, (tag) => (/cdn-cgi\/challenge-platform|static\.cloudflareinsights\.com/.test(tag) ? '' : tag));

function files(dir, base = '') {
  return readdirSync(dir).flatMap((name) => {
    const rel = base ? `${base}/${name}` : name;
    return statSync(join(dir, name)).isDirectory() ? files(join(dir, name), rel) : [rel];
  });
}

if (process.argv[1] && process.argv[1].endsWith('audit-live.mjs')) {
  // npm test leaves dist/ holding the invented site. Comparing that with what is live says nothing about what is live.
  if (existsSync(join(DIST, 'DEMO'))) {
    console.error(`not compared: ${DIST} holds a demo build (npm test leaves one in dist/). Run node tools/build.mjs, then this again.`);
    process.exit(2);
  }
  let diff = 0, n = 0;
  for (const rel of files(DIST).filter((f) => f !== '_headers')) {
    const url = `${HOST}/${rel.replace(/(^|\/)index\.html$/, '$1')}?audit=${Date.now()}`;
    // A page is compared as text, after what Cloudflare adds to it is taken out. Everything else (the sheet, the
    // script, the data, the pictures) is compared byte for byte: a picture read as text would not be the picture.
    const page = rel.endsWith('.html');
    const built = page ? readFileSync(join(DIST, rel), 'utf8') : readFileSync(join(DIST, rel));
    let live;
    try {
      const r = await fetch(url, { redirect: 'follow' });
      if (!(r.ok || rel === '404.html')) live = `HTTP ${r.status}`;
      else live = page ? stripEdge(await r.text()) : Buffer.from(await r.arrayBuffer());
    } catch (e) { live = `no answer: ${e.message}`; }
    n++;
    const same = page ? live === built : Buffer.isBuffer(live) && live.equals(built);
    if (!same) { diff++; console.log(`DIFF ${rel}${typeof live === 'string' && !page ? ` (${live})` : ''}`); }
  }
  const head = await fetch(`${HOST}/`, { method: 'HEAD' });
  for (const h of ['content-security-policy', 'x-robots-tag', 'strict-transport-security']) if (!head.headers.get(h)) { diff++; console.log(`MISSING header ${h}`); }
  const lost = await fetch(`${HOST}/no-such-page-${Date.now()}`);
  if (lost.status !== 404) { diff++; console.log(`an unknown path answered ${lost.status}, not 404`); }
  console.log(`${n} files compared with ${HOST}: ${diff ? diff + ' problems' : 'all match, headers present, unknown paths answer 404'}`);
  process.exit(diff ? 1 : 0);
}
