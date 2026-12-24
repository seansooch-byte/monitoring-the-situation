#!/usr/bin/env node
// Fill site/fonts/ with the paper's four faces, so the site serves its own type (tools/lib/fonts.mjs).
//
//   node tools/fetch-fonts.mjs            write site/fonts/ (the latin and latin-ext files, about ten of them)
//   node tools/fetch-fonts.mjs --list     say what would be fetched, and its size, and write nothing
//   ... --from URL --out DIR              another copy of the sheet, another folder (the test uses both)
//
// Run it once and commit what it writes; run it again only to take a newer cut of a face. The faces are the ones
// the pages already load from Google Fonts, all under the SIL Open Font License 1.1, which allows this and asks
// that the notice stay with them: it is in each file's own name table. The next build finds the folder, links it,
// and drops fonts.googleapis.com and fonts.gstatic.com from the page's policy.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FACES, GOOGLE } from './lib/fonts.mjs';

const option = (name, or) => { const i = process.argv.indexOf(name); return i < 0 ? or : process.argv[i + 1]; };
const from = option('--from', GOOGLE);
const out = resolve(option('--out', join(dirname(fileURLToPath(import.meta.url)), '..', 'site', 'fonts')));
const list = process.argv.includes('--list');
const KEEP = ['latin', 'latin-ext']; // every page is in English; a name in another script falls to the reader's own fonts
// Google gives woff2 and one file to a script only to a browser it knows.
const AS_BROWSER = { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36' };
const get = async (url, method = 'GET') => { const r = await fetch(url, { method, headers: AS_BROWSER, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`${url} answered ${r.status}`); return r; };

const sheet = await (await get(from)).text();
const faces = [...sheet.matchAll(/\/\*\s*([\w-]+)\s*\*\/\s*@font-face\s*{([^}]*)}/g)].map(([, script, body]) => {
  const says = (k) => body.match(new RegExp(`${k}:\\s*([^;]+);`))?.[1].trim();
  return { script, family: says('font-family')?.replace(/["']/g, ''), style: says('font-style'), weight: says('font-weight'), range: says('unicode-range'), url: body.match(/url\(([^)]+)\)/)?.[1] };
}).filter((f) => KEEP.includes(f.script));
for (const name of FACES) if (!faces.some((f) => f.family === name && f.script === 'latin')) throw new Error(`the sheet has no ${name}: nothing written`);
for (const f of faces) {
  const weight = /^\d+$/.test(f.weight) && f.weight !== '400' ? `-${f.weight}` : '';
  f.file = `${f.family.toLowerCase().replace(/ /g, '-')}${f.style === 'italic' ? '-italic' : ''}${weight}-${f.script}.woff2`;
}

if (list) {
  let total = 0;
  for (const f of faces) { const n = Number((await get(f.url, 'HEAD')).headers.get('content-length')); total += n; console.log(`${f.file}  ${(n / 1024).toFixed(1)} KB  ${f.url}`); }
  console.log(`${faces.length} files, ${(total / 1024).toFixed(0)} KB`);
  process.exit(0);
}

// Everything is in hand before the folder is touched, so a fetch that fails half way leaves what was there.
for (const f of faces) {
  f.bytes = Buffer.from(await (await get(f.url)).arrayBuffer());
  if (f.bytes.subarray(0, 4).toString('latin1') !== 'wOF2') throw new Error(`${f.url} is not a woff2 file: nothing written`);
}
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of faces) writeFileSync(join(out, f.file), f.bytes);
writeFileSync(join(out, 'fonts.css'), `/* The paper's four faces, served from here. Written by tools/fetch-fonts.mjs; SIL Open Font License 1.1. */\n${faces.map((f) => `/* ${f.script} */\n@font-face { font-family: '${f.family}'; font-style: ${f.style}; font-weight: ${f.weight}; font-display: swap; src: url(${f.file}) format('woff2'); unicode-range: ${f.range}; }`).join('\n')}\n`);
console.log(`wrote ${faces.length} files, ${(faces.reduce((n, f) => n + f.bytes.length, 0) / 1024).toFixed(0)} KB, to ${out}`);
