// The front page as a page: what comes first, "The day to scale", the back issues as small front pages, the worlds
// page and the search. Built from the invented fixture. What the figures are is tests/scale.test.mjs's business;
// this holds the page to drawing them, and to saying in words everything it draws.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { plain } from '../tools/lib/typeset.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(`${root}dist/${p}`, 'utf8');
const days = () => readdirSync(`${root}dist/edition`).sort();
const editionOf = (d) => JSON.parse(read(`data/edition/${d}.json`));
const boxes = (html) => [...html.matchAll(/<(a|span) class="bx( [^"]*)?"[^>]*style="([^"]*)"[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ said: (m[2] ?? '').includes('bx-said'), at: Object.fromEntries(m[3].split(';').map((x) => x.split(':'))), all: m[0] }));

before(() => {
  execFileSync('node', ['tools/make-demo.mjs'], { cwd: root });
  // Every large post of the fixture is in a story. Take two stories away: the posts of one keep the editor's line on
  // the pulse, and nobody has written a word about the other's, so the sheet has all three kinds of box.
  const demo = `${root}fixtures/demo/`, json = (f) => JSON.parse(readFileSync(demo + f, 'utf8'));
  const pulse = json('pulse/current.json'), on = new Set(pulse.items.map((it) => it.id));
  const [lined, bare] = readdirSync(`${demo}moments`).sort().map((f) => [f, json(`moments/${f}`).posts.map((p) => p.id)]).filter(([, ids]) => ids.some((id) => on.has(id)));
  for (const [f] of [lined, bare]) rmSync(`${demo}moments/${f}`);
  writeFileSync(`${demo}pulse/current.json`, JSON.stringify({ ...pulse, items: pulse.items.filter((it) => !bare[1].includes(it.id)) }));
  execFileSync('node', ['tools/build.mjs', '--demo'], { cwd: root, stdio: 'ignore' });
});
after(() => execFileSync('node', ['tools/make-demo.mjs'], { cwd: root }));

test('an edition leads with its story: nothing is counted or drawn above the headline', () => {
  for (const f of ['index.html', ...days().map((d) => `edition/${d}/index.html`)]) {
    const page = read(f), at = (s) => page.indexOf(s);
    assert.ok(at('id="lead"') > 0 && at('id="lead"') < at('id="brief-h"') && at('id="brief-h"') < at('id="to-scale"') && at('id="to-scale"') < at('id="week-h"'), `${f}: the lead, the five largest, the day to scale, and the week last`);
    assert.ok(at('class="folio"') > at('id="to-scale"'), `${f}: the day's counts stand with its drawing`);
  }
});

test('the day to scale has a box for every large post, and an area is a number of views', () => {
  let said = 0, blank = 0;
  for (const d of days()) {
    const sc = editionOf(d).scale, page = read(`edition/${d}/index.html`);
    const drawn = page.split('<div class="sheet">')[1]?.split('id="scale-say"')[0];
    if (!sc.views) { assert.ok(!drawn, `${d} has nothing to draw`); continue; }
    const sections = [...drawn.matchAll(/<div class="sc[^"]*" style="--s:([\d.]+)">([\s\S]*?)(?=<div class="sc[ "]|$)/g)];
    const seen = sc.sections.filter((s) => s.views);
    assert.equal(sections.length, seen.length, `${d}: a column for each section that drew anything`);
    sections.forEach(([, share, html], i) => {
      const sec = seen[i], b = boxes(html);
      assert.ok(Math.abs(Number(share) - 100 * sec.share) < 0.01, `${d} ${sec.id}: as wide as its share`);
      assert.equal(b.length, sec.boxes.length, `${d} ${sec.id}: every box drawn`);
      const area = (x, w, h) => (parseFloat(x[w]) * parseFloat(x[h])) / 100;
      for (const [w, h] of [['--w', '--h'], ['--c', '--d']]) {
        const total = b.reduce((n, x) => n + area(x.at, w, h), 0), part = (100 * sec.boxes.reduce((n, x) => n + x.views, 0)) / sec.views;
        assert.ok(Math.abs(total - part) < 0.6, `${d} ${sec.id}: the boxes cover ${total.toFixed(1)}% and hold ${part.toFixed(1)}% of the views`);
      }
    });
    for (const b of boxes(drawn)) {
      if (b.said) { said++; assert.match(b.all, /<span class="bx-t">[^<]*\S[^<]*</, `${d}: a box with words has them in the page, whatever size it is`); }
      else { blank++; assert.ok(!/href|bx-t/.test(b.all), `${d}: a blank box names no post and links to none`); }
    }
    // A blank box is a number and a desk; it is drawn, and the sentence under the sheet says it.
    assert.ok(!/<a /.test([...drawn.matchAll(/<div aria-hidden="true">([\s\S]*?)<\/div>/g)].map((m) => m[1]).join('')), `${d}: nothing a keyboard can reach is hidden from a screen reader`);
  }
  assert.ok(said > 0 && blank > 0, 'CONTROL: the fixture has boxes with words and boxes without');
});

// Two boxes that meet share a side. Rounded apart, the lower one could start above the end of the upper and paint out
// the rule between them, so two posts read as one box with two numbers (at 1440 pixels, 120 places in the 71 editions of 21 December).
test('no box starts inside another: the rules between them are all there, wide and narrow', () => {
  let met = 0;
  for (const d of days()) {
    const drawn = read(`edition/${d}/index.html`).split('<div class="sheet">')[1]?.split('id="scale-say"')[0];
    for (const html of (drawn ?? '').split('<div class="sc-b">').slice(1)) {
      const all = [...html.matchAll(/class="bx[^"]*"[^>]*style="([^"]*)"/g)].map((m) => Object.fromEntries(m[1].split(';').map((x) => x.split(':')).map(([k, v]) => [k, Math.round(100 * parseFloat(v))])));
      for (const [x, y, w, h] of [['--x', '--y', '--w', '--h'], ['--a', '--b', '--c', '--d']]) for (const [i, a] of all.entries()) {
        assert.ok(a[w] > 0 && a[h] > 0 && a[x] >= 0 && a[y] >= 0 && a[x] + a[w] <= 10000 && a[y] + a[h] <= 10000, `${d}: box ${i} is inside its section`);
        for (const b of all.slice(i + 1)) {
          assert.ok(a[x] + a[w] <= b[x] || b[x] + b[w] <= a[x] || a[y] + a[h] <= b[y] || b[y] + b[h] <= a[y], `${d}: two boxes overlap by a hundredth of a per cent`);
          if (a[y] + a[h] === b[y] || b[y] + b[h] === a[y]) met++;
        }
      }
    }
  }
  assert.ok(met > 20, `CONTROL: boxes stand on one another (${met})`);
});

test('the figure answers on a day with no words, and marks the box it is speaking of', () => {
  const script = readFileSync(`${root}site/app.js`, 'utf8'), css = readFileSync(`${root}site/styles.css`, 'utf8');
  assert.ok(script.includes("sheet.querySelector('.bx'))"), 'any box is enough for the bar to show');
  assert.ok(script.includes("classList.add('is-read')") && css.includes('.bx.is-read { outline: 2px solid'), 'the box in the bar is outlined');
  for (const d of days()) if (editionOf(d).scale.views) assert.match(read(`edition/${d}/index.html`), /<p class="scale-say" id="scale-say"/, d);
});

test('the posts counted over the drawing are the posts drawn, and each section says its own', () => {
  for (const d of days()) {
    const ed = editionOf(d), page = read(`edition/${d}/index.html`), n = (x) => `${x.toLocaleString('en-US')} ${x === 1 ? 'post' : 'posts'}`;
    if (!ed.scale.views) continue;
    const drawn = ed.scale.sections.map((s) => s.boxes.reduce((t, b) => t + b.posts, 0) + s.rest.posts);
    assert.ok(page.includes(`<span>${n(drawn.reduce((a, b) => a + b, 0))} gained them</span><span>${n(ed.counts.posts)} written that day, by `), d);
    const strip = page.split('id="sections-h"')[1];
    ed.sections.forEach((s, i) => assert.ok(strip.includes(`<p class="meta">${n(drawn[i])} · `), `${d} ${s.id}`));
  }
});

test('every day of the record is on the back issues once, as its own front page, and the days without one say so', () => {
  const page = read('archive/index.html'), cals = page.split('id="past"')[0];
  for (const d of days()) assert.ok(cals.includes(`<a href="/edition/${d}/"`), `${d} is on the calendar`);
  const cells = [...cals.matchAll(/<li(?: class="cal-none")?(?: style="[^"]*")?>[\s\S]*?<\/li>/g)].map((m) => m[0]).filter((c) => c.includes('cal-n'));
  assert.equal(cells.filter((c) => c.includes('class="mini')).length, days().length);
  for (const c of cells) assert.ok(c.includes('class="mini') !== c.includes('No edition'), 'a page, or the words');
  for (const d of days()) assert.match(read(`edition/${d}/index.html`), new RegExp(`<a href="/edition/${d}/" aria-current="page">`), `${d} knows its place in the week`);
});

test('the worlds page holds every story with worlds, each account in its own column, and the record under it', () => {
  const page = plain(read('worlds/index.html'));
  const all = readdirSync(`${root}fixtures/demo/moments`).map((f) => JSON.parse(readFileSync(`${root}fixtures/demo/moments/${f}`, 'utf8')));
  const divided = all.filter((s) => (s.worlds ?? []).length);
  assert.ok(divided.length > 0, 'CONTROL: the fixture has one');
  assert.equal((page.match(/<article class="split"/g) ?? []).length, divided.length);
  const esc = (s) => plain(s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
  for (const s of divided) {
    const part = page.split(`id="w-${s.id}"`)[1].split('</article>')[0];
    assert.equal((part.match(/class="split-w"/g) ?? []).length, s.worlds.length, s.id);
    for (const w of s.worlds) assert.ok(part.includes(esc(w.sees)) && part.includes(esc(w.name)), `${s.id}: ${w.name}`);
    if (s.common) assert.ok(part.includes(esc(s.common)), `${s.id}: what is on the record`);
  }
  assert.match(read('about/index.html'), /href="\/worlds\/"/);
});

test('the search has the matching, the index and a form the script can use, and builds its results from text', () => {
  const script = readFileSync(`${root}site/app.js`, 'utf8');
  for (const f of ['find.js', 'data/find.json']) { assert.ok(existsSync(`${root}dist/${f}`), f); assert.ok(script.includes(`'/${f}'`), `the script asks for ${f}`); }
  assert.match(read('find/index.html'), /<form[^>]*id="find"[^>]*hidden/, 'hidden until the script is there to answer it');
  assert.match(read('find/index.html'), /<p class="note">[^\n]*href="\/archive\/#past"/, 'and the page says where else to look, script or none');
  assert.ok(!/innerHTML|insertAdjacentHTML|document\.write/.test(script), 'no page writes markup from data');
});

test('the hours under the day in sixty seconds stand on the columns of the bars over them, on one line', () => {
  // On a window of about 1000 to 1190 pixels the row had a margin of its own in place of the figure's column, and the five
  // hours ran together and past the end of the bars.
  const css = readFileSync(`${root}site/styles.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]*\.haxis[^{}]*)\{([^}]*)\}/g)].map((m) => [m[1].trim(), m[2]]);
  assert.deepEqual(rules.filter(([, b]) => b.includes('grid-template-columns')).map(([s]) => s), ['.brief a, .haxis'], 'one set of columns for both');
  assert.ok(!/margin-right/.test(rules.map(([, b]) => b).join()), 'and no margin standing in for one');
  assert.match(css, /\.haxis-in \{[^}]*white-space: nowrap/);
  assert.match(css, /@container \(max-width: \d+px\) \{ \.haxis \.six \{ display: none; \} \}/, 'a narrow row gives three hours');
  assert.match(read(`edition/${days().at(-1)}/index.html`), /class="haxis"[^\n]*<span>midnight<\/span><span class="six">6 a\.m\.<\/span><span>noon<\/span><span class="six">6 p\.m\.<\/span><span>midnight<\/span>/);
});

test('nothing is set under 12 px', () => {
  const css = readFileSync(`${root}site/styles.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [rule, px] of css.matchAll(/font(?:-size)?:[^;}]*?\b(\d+(?:\.\d+)?)px/g)) assert.ok(Number(px) >= 12 || Number(px) === 0, rule);
  for (const d of days()) for (const [, px] of read(`edition/${d}/index.html`).matchAll(/--t[abc]:(\d+)px/g)) assert.ok(Number(px) >= 12, `${d}: words in a box at ${px}px`);
});
