// Setting the editor's words in type (tools/lib/typeset.mjs): quotes turned the right way, and figures that are one
// thing kept on one line. A post's own words never pass through here: they are printed as they were written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk } from '../tools/lib/files.mjs';
import { curl, plain, setPage, setType } from '../tools/lib/typeset.mjs';

test('quotes turn towards the words they hold, and an apostrophe is a closing quote', () => {
  for (const [typed, set] of [
    ['Officials follow "illegal orders"', 'Officials follow “illegal orders”'],
    ['He says the city\'s \'own work\' is done', 'He says the city’s ‘own work’ is done'],
    ['"that ship has sailed"', '“that ship has sailed”'],
    ['the report ("a start") is out', 'the report (“a start”) is out'],
    ['CBS News\' Face the Nation', 'CBS News’ Face the Nation'],
    ['the \'90s and the 1980s', 'the ’90s and the 1980s'],
    ['\'9 To 5\', \'Stand By Me\'', '‘9 To 5’, ‘Stand By Me’'],
    ['He said \'do it,\'" about the suit', 'He said ‘do it,’” about the suit'],
    ['She said "\'no\' is an answer"', 'She said “‘no’ is an answer”'],
    ['Formula 1\'s report', 'Formula 1’s report'],
  ]) assert.equal(curl(typed), set);
  assert.equal(curl('Already “set” and it’s right'), 'Already “set” and it’s right');
  assert.equal(curl(null), '');
});

test('what is one figure stays on one line, and the text underneath is unchanged', () => {
  assert.equal(setType('Texas beat Ohio State 33-32 on Friday'), 'Texas beat Ohio State <span class="nb">33-32</span> on Friday');
  assert.equal(setType('An F-16 and a 7-Eleven'), 'An <span class="nb">F-16</span> and a 7-Eleven');
  assert.equal(setType('worth $6.4 million, or 12 percent'), 'worth $6.4\u00a0million, or 12\u00a0percent');
  assert.equal(setType('on 5 September 2018, in May'), 'on 5\u00a0September 2018, in May');
  assert.equal(setType('a <b> & "c"'), 'a &lt;b&gt; &amp; “c”', 'escaped, like everything on a page');
  assert.equal(plain(setType('the \'90s: "33-32", $6 billion more')), 'the \'90s: "33-32", $6 billion more', 'plain() gives back what was typed');
  assert.equal(setType('https://example.org/2026-12-14-x and 2026-12-14'), 'https://example.org/2026-12-14-x and 2026-12-14', 'an address and a date by numbers are not scores');
});

test('the name of an account is never divided, and nothing that only looks like one is touched', () => {
  const accounts = new Set(['thewakeninq', 'RT_com', 'unusual_whales', 'the']);
  const set = (t) => setPage(t, { accounts });
  assert.equal(set('<p>the account thewakeninq posted</p>'), '<p>the account <span class="ac">thewakeninq</span> posted</p>');
  assert.equal(set('<p>RT_com\'s post, by @unusual_whales.</p>'), '<p><span class="ac">RT_com</span>’s post, by @<span class="ac">unusual_whales</span>.</p>');
  assert.equal(set('<p>TheWakeninq, thewakeninqs, x.com/thewakeninq/1</p>'), '<p>TheWakeninq, thewakeninqs, x.com/thewakeninq/1</p>');
  assert.equal(set('<a href="/thewakeninq">x</a><blockquote>thewakeninq</blockquote>'), '<a href="/thewakeninq">x</a><blockquote>thewakeninq</blockquote>', 'an address and a post are left alone');
  assert.equal(plain(set('<p>thewakeninq 33-32</p>')), '<p>thewakeninq 33-32</p>', 'plain() undoes it');
});

test('a whole page is set in one pass, and a post on it is left as it was written', () => {
  assert.equal(setPage('<p title="a \'b\'">He said &quot;<b>no</b>&quot;, it&#39;s over.</p>'), '<p title="a \'b\'">He said “<b>no</b>”, it’s over.</p>');
  assert.equal(setPage('<h3>1</h3><p>\'A\'</p><span>2</span><span>"Two"</span>'), '<h3>1</h3><p>‘A’</p><span>2</span><span>“Two”</span>', 'a cell begins a line');
  const post = '<blockquote class="q">“&quot;it&#39;s&quot; 33-32, 6 million<br>ok”</blockquote>';
  assert.equal(setPage(`<p>It's</p>${post}<p>it's</p>`), `<p>It’s</p>${post}<p>it’s</p>`);
});

test('on every story in the record: nothing but the quotes and the spaces changes, and no quote faces the wrong way', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  let n = 0;
  for (const f of walk(join(root, 'moments'), (x) => x.endsWith('.json'))) {
    const m = JSON.parse(readFileSync(f, 'utf8'));
    for (const t of [m.title, m.dek, m.why, m.common, m.next, ...m.what, ...(m.worlds ?? []).flatMap((w) => [w.name, w.sees])].filter(Boolean)) {
      n++;
      assert.equal(plain(setType(t)), plain(t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')), m.id);
      const set = curl(t);
      assert.ok(!/["']/.test(set), `${m.id}: a straight quote is left in "${set.slice(0, 80)}"`);
      assert.ok(!/[“‘](\s|$)|(^|\s)”/.test(set), `${m.id}: a quote faces the wrong way in "${set}"`);
    }
  }
  assert.ok(n > 1000, `the record has many (${n})`);
});
