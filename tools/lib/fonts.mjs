// The paper's four faces, from wherever they are. With site/fonts/ filled (tools/fetch-fonts.mjs does it, once) the
// site serves its own and asks nobody else for anything; without it the pages ask Google Fonts, as they always have.
// A page is the same page either way: only who is told that somebody opened it changes.
//
// Expected behaviour (tests/fonts.test.mjs holds it to this):
//   - `ownFonts` gives null when there is no site/fonts/fonts.css, and stops the build when the sheet names a file
//     that is not there: a half-filled folder would ship pages in the wrong type.
//   - The links and the policy always agree: a page that serves its own fonts names no other host in either.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const GOOGLE = 'https://fonts.googleapis.com/css2?family=UnifrakturMaguntia&family=Playfair+Display:ital,wght@0,400..900;1,400..900&family=Libre+Caslon+Text:ital,wght@0,400;0,700;1,400&family=Libre+Franklin:wght@400..800&display=swap';
export const FACES = ['UnifrakturMaguntia', 'Playfair Display', 'Libre Caslon Text', 'Libre Franklin'];
// What the first screen of every page is set in.
const FIRST = ['unifrakturmaguntia-latin.woff2', 'playfair-display-latin.woff2', 'libre-caslon-text-latin.woff2', 'libre-franklin-latin.woff2'];

export function ownFonts(dir) {
  const sheet = join(dir, 'fonts.css');
  if (!existsSync(sheet)) return null;
  const css = readFileSync(sheet, 'utf8');
  const named = [...css.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
  for (const f of named) if (!/^[a-z0-9-]+\.woff2$/.test(f) || !existsSync(join(dir, f))) throw new Error(`site/fonts/fonts.css names ${f}, which is not in site/fonts/ (run node tools/fetch-fonts.mjs)`);
  for (const face of FACES) if (!css.includes(`'${face}'`)) throw new Error(`site/fonts/fonts.css has no ${face} (run node tools/fetch-fonts.mjs)`);
  return { files: ['fonts.css', ...new Set(named)], first: FIRST.filter((f) => named.includes(f)), others: readdirSync(dir).filter((f) => f !== 'fonts.css' && !named.includes(f)) };
}

export const fontLinks = (own) => (own
  ? `${own.first.map((f) => `<link rel="preload" href="/fonts/${f}" as="font" type="font/woff2" crossorigin>`).join('')}\n<link href="/fonts/fonts.css" rel="stylesheet">`
  : `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link href="${GOOGLE.replaceAll('&', '&amp;')}" rel="stylesheet">`);

// The two lines of the page's policy that name where type may come from.
export const fontPolicy = (own) => (own
  ? 'style-src \'self\'; style-src-attr \'unsafe-inline\'; font-src \'self\''
  : 'style-src \'self\' https://fonts.googleapis.com; style-src-attr \'unsafe-inline\'; font-src https://fonts.gstatic.com');
