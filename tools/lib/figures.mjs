// A count as the paper sets it: 653.6M, 20K, 9.4K, 312. The one place a figure is shortened, so a number reads the same
// on every page it stands on, the search included (the build sets the figures the search prints).
//
// Expected behaviour (tests/figures.test.mjs holds it to this):
//   - It is rounded first and given its unit after: 999,500 is 1M. (It printed "1000K" until 2026-12-23.)
//   - `viewsOf` names what is counted, and one is a view.
const to = (n, unit, digits) => Number((n / unit).toFixed(digits)); // 1.0 is said as 1

export function num(n) {
  if (n == null) return 'n/a';
  if (to(n, 1e6, 1) >= 1000) return `${to(n, 1e9, 1)}B`;
  if (to(n, 1e3, 0) >= 1000) return `${to(n, 1e6, 1)}M`;
  if (n >= 1e3) return `${to(n, 1e3, n >= 1e4 ? 0 : 1)}K`;
  return String(n);
}
export const viewsOf = (n) => `${num(n)} ${n === 1 ? 'view' : 'views'}`;
