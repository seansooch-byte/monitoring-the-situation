// Copyfitting: the size at which a headline fills the space it is given. A newspaper's copy desk did it by counting
// letters; so does this, from the widths of the letters in the paper's own faces, so the build can set every box of
// "The day to scale" without a browser and the same record is always set the same way.
//
// Expected behaviour (tests/fit.test.mjs holds it to this):
//   - `fit` gives the largest whole size, from `most` down to `least`, at which the words fit in w by h, breaking
//     only between words; null when even `least` does not fit. Nothing under 12 px is ever asked for by a page.
//   - Widths are thousandths of an em, measured in the browser from Playfair Display 800 and Libre Caslon Text 400
//     for the 95 printing characters of ASCII. A curled quote is about as wide as a straight one; an accent is
//     dropped; anything else is given an M's room, so a guess can only leave space, never overrun.
const TABLE = {
  head: '228 297 393 615 591 724 918 215 326 326 477 569 275 475 276 367 660 388 538 500 539 474 576 472 574 567 298 300 600 631 600 524 886 680 688 711 793 642 600 745 815 389 377 734 618 946 727 810 659 810 706 598 683 691 680 989 710 633 604 331 367 331 526 613 300 524 593 500 603 504 358 562 615 323 307 597 320 910 619 570 606 593 474 467 351 614 514 792 541 524 473 343 264 343 675',
  text: '272 301 370 674 537 807 812 218 305 305 481 502 263 465 262 363 640 420 579 554 582 547 590 493 595 591 284 286 519 566 520 411 875 744 699 774 810 692 650 808 857 374 362 783 656 1012 828 836 663 836 733 599 754 774 721 1090 787 709 676 324 364 324 499 696 170 525 602 535 607 560 351 514 619 300 280 591 289 907 611 616 615 602 415 435 350 598 566 849 579 572 513 327 272 327 588',
};
const WIDTHS = Object.fromEntries(Object.entries(TABLE).map(([face, t]) => [face, t.split(' ').map(Number)]));
// Lining figures are wider than the old-style ones measured above; every figure gets the widest one's room.
for (const w of Object.values(WIDTHS)) { const most = Math.max(...w.slice(16, 26)); for (let i = 16; i < 26; i++) w[i] = most; }
// Line heights, as the sheet sets them (.bx-h and .bx-l in site/styles.css).
export const LEAD = { head: 1.08, text: 1.32 };

const flat = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[“”]/g, '"').replace(/[‘’]/g, '\'').replace(/\u00a0/g, ' ');
export function width(s, face) {
  const w = WIDTHS[face];
  let n = 0;
  for (const c of flat(s)) n += w[c.codePointAt(0) - 32] ?? w['M'.charCodeAt(0) - 32];
  return n;
}

// How many lines the words take at a size, in whole words; Infinity when one of them is wider than the line.
export function lines(text, w, size, face) {
  const room = (w * 1000) / size, space = WIDTHS[face][0];
  let n = 1, at = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const len = width(word, face);
    if (len > room) return Infinity;
    if (at && at + space + len > room) { n++; at = len; } else at += (at ? space : 0) + len;
  }
  return n;
}

export function fit(text, w, h, { face, most, least = 12 }) {
  if (!String(text ?? '').trim()) return null;
  for (let size = most; size >= least; size--) if (lines(text, w, size, face) * size * LEAD[face] <= h) return size;
  return null;
}
