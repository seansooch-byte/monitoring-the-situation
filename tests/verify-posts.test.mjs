// Gate 2: X itself is asked whether a post exists and what it says. These tests pin how
// X's answer is read and compared; the network call is one thin function around them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textFromEmbed, compareToX, askX, WITHHELD, checkPosts, AT_ONCE } from '../tools/verify-posts.mjs';
import { ASK_TIMEOUT_MS } from '../tools/lib/gate2.mjs';

// A real answer from publish.x.com/oembed, fetched 2026-10-09 for post 2108047268167274883.
const REUTERS = {
  url: 'https://x.com/Reuters/status/2108047268167274883', author_name: 'Reuters', author_url: 'https://x.com/Reuters',
  html: '<blockquote class="twitter-tweet" data-dnt="true"><p lang="en" dir="ltr">Wall Street ends lower, off record highs, as Treasury yields climb <a href="https://t.co/cTEVSB1BgE">https://t.co/cTEVSB1BgE</a> <a href="https://t.co/cTEVSB1BgE">https://t.co/cTEVSB1BgE</a></p>&mdash; Reuters (@Reuters) <a href="https://x.com/Reuters/status/2108047268167274883?ref_src=twsrc%5Etfw">October 8, 2026</a></blockquote>\n\n',
};
const record = (over = {}) => ({ id: '2108047268167274883', url: 'https://x.com/Reuters/status/2108047268167274883', text: 'Wall Street ends lower, off record highs, as Treasury yields climb https://t.co/cTEVSB1BgE https://t.co/cTEVSB1BgE', author: { handle: 'Reuters', name: 'Reuters' }, ...over });

test('the post text is read out of X\'s embed markup, links and entities included', () => {
  assert.equal(textFromEmbed(REUTERS.html), 'Wall Street ends lower, off record highs, as Treasury yields climb https://t.co/cTEVSB1BgE https://t.co/cTEVSB1BgE');
  assert.equal(textFromEmbed('<blockquote><p lang="en">a &amp; b<br>c &lt;3 &quot;d&quot; &#39;e&#39;</p>&mdash; X</blockquote>'), 'a & b\nc <3 "d" \'e\'');
  assert.equal(textFromEmbed('<div>no post here</div>'), null);
});

test('a record that matches X is confirmed', () => {
  assert.deepEqual(compareToX(record(), REUTERS), { result: 'ok', detail: null });
});

test('entities in the record, as the API sends them, do not cause a false mismatch', () => {
  const embed = { ...REUTERS, html: '<blockquote><p>An employee inside AT&amp;T Stadium said “embarrassing”</p>&mdash; x</blockquote>' };
  assert.equal(compareToX(record({ text: 'An employee inside AT&amp;T Stadium said “embarrassing”' }), embed).result, 'ok');
});

test('a long post that X shortens in the embed still matches on its opening', () => {
  const long = 'First sentence of a long post that runs well past what the embed shows. '.repeat(8);
  const embed = { ...REUTERS, html: `<blockquote><p>${long.slice(0, 260)}…</p>&mdash; x</blockquote>` };
  assert.equal(compareToX(record({ text: long }), embed).result, 'ok');
});

test('different words are a mismatch, and so is a different author', () => {
  assert.equal(compareToX(record({ text: 'Wall Street ends sharply higher on rate hopes' }), REUTERS).result, 'mismatch');
  const other = compareToX(record({ url: 'https://x.com/SomeoneElse/status/2108047268167274883', author: { handle: 'SomeoneElse', name: 'x' } }), REUTERS);
  assert.equal(other.result, 'mismatch');
  assert.match(other.detail, /author/);
});

// Seen 2026-12-24: @HerryNews had become @WorldNewsMinute, and a story written on 7 December stopped every build.
test('an account that took a new name since X confirmed the post is not a mismatch; the same words under a name X never confirmed are', () => {
  const old = record({ url: 'https://x.com/OldName/status/2108047268167274883', author: { handle: 'OldName', name: 'x' } });
  const confirmed = { result: 'ok', detail: null, handle: 'OldName' };
  const renamed = compareToX(old, REUTERS, confirmed);
  assert.deepEqual(renamed, { result: 'ok', detail: 'the account is now @Reuters' });
  assert.deepEqual(compareToX(old, REUTERS, { ...confirmed, ...renamed }), renamed, 'and it stays so when asked again');
  assert.equal(compareToX(old, REUTERS).result, 'mismatch', 'never asked before');
  for (const result of ['mismatch', 'missing', 'withheld']) assert.equal(compareToX(old, REUTERS, { ...confirmed, result }).result, 'mismatch', result);
  assert.equal(compareToX(old, REUTERS, { ...confirmed, handle: 'ThirdName' }).result, 'mismatch', 'confirmed under another name than the record has');
  const words = compareToX({ ...old, text: 'Wall Street ends sharply higher on rate hopes' }, REUTERS, confirmed);
  assert.equal(words.result, 'mismatch', 'a new name does not excuse other words');
  assert.match(words.detail, /text/);
  assert.equal(compareToX(old, null, confirmed).result, 'missing');
});

test('a post with no text matches an embed with no text', () => {
  const embed = { ...REUTERS, html: '<blockquote><p lang="zxx"><a href="https://t.co/abc">https://t.co/abc</a></p>&mdash; x</blockquote>' };
  assert.equal(compareToX(record({ text: 'https://t.co/abc' }), embed).result, 'ok');
});

test('no answer from X is "missing", never a pass', () => {
  assert.equal(compareToX(record(), null).result, 'missing');
});

// ---- what the first full pass over two real captures showed (2026-10-09): 24 false mismatches

test('a reply matches although the API keeps the leading @mentions and the embed drops them', () => {
  const embed = { ...REUTERS, html: '<blockquote><p lang="en" dir="ltr">are they finding all the mormon planets?</p>&mdash; x</blockquote>' };
  assert.equal(compareToX(record({ text: '@somewheresy are they finding all the mormon planets?' }), embed).result, 'ok');
  assert.equal(compareToX(record({ text: '@a_b @c2 are they finding all the mormon planets?' }), embed).result, 'ok');
});

test('spacing before a hashtag and the embed\'s own media link do not make a mismatch', () => {
  const embed = { ...REUTERS, html: '<blockquote><p lang="en" dir="ltr">Lily : The ultimate cure!!!!<a href="https://x.com/hashtag/Wuwafanart">#Wuwafanart</a> <a href="https://t.co/Ct0xuT9UTn">pic.twitter.com/Ct0xuT9UTn</a></p>&mdash; x</blockquote>' };
  assert.equal(compareToX(record({ text: 'Lily : The ultimate cure!!!!\n#Wuwafanart https://t.co/Ct0xuT9UTn' }), embed).result, 'ok');
});

test('a post that is only media matches an embed that shows only its media link', () => {
  const embed = { ...REUTERS, html: '<blockquote><p lang="zxx" dir="ltr"><a href="https://t.co/SBf83gzkaZ">pic.twitter.com/SBf83gzkaZ</a></p>&mdash; x</blockquote>' };
  assert.equal(compareToX(record({ text: 'https://t.co/SBf83gzkaZ https://t.co/09cZAeeIwn' }), embed).result, 'ok');
  assert.equal(compareToX(record({ text: '' }), embed).result, 'ok');
});

// ---- the question to X is bounded in time: a hang is an error, never a stall (2026-11-03)

test('a question X does not answer in time fails with a clear error, so the pass records nothing and moves on', async () => {
  // A fetch that never answers, and only gives up when it is aborted.
  const hang = (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  // The abort timer does not hold the process open (a real fetch's socket does), so this one does.
  const alive = setTimeout(() => {}, 5000);
  const started = Date.now();
  await assert.rejects(askX('https://x.com/a/status/1', { timeoutMs: 50, fetchImpl: hang }), /X did not answer within 0\.05 s/);
  clearTimeout(alive);
  assert.ok(Date.now() - started < 2000, 'it gives up at the limit');
  assert.equal(ASK_TIMEOUT_MS, 15000);
});

test('X\'s answers are still read as before: 404 is no post, 403 is withheld, another status is an error', async () => {
  const answer = (status, body = {}) => async () => new Response(JSON.stringify(body), { status });
  assert.equal(await askX('u', { fetchImpl: answer(404) }), null);
  assert.equal(await askX('u', { fetchImpl: answer(403) }), WITHHELD);
  await assert.rejects(askX('u', { fetchImpl: answer(500) }), /X answered 500/);
  assert.deepEqual(await askX('u', { fetchImpl: answer(200, { html: 'x' }) }), { html: 'x' });
});

test('the looser comparison still catches a record whose words are not what X shows', () => {
  const embed = { ...REUTERS, html: '<blockquote><p>are they finding all the mormon planets?</p>&mdash; x</blockquote>' };
  assert.equal(compareToX(record({ text: '@somewheresy they have found every planet already' }), embed).result, 'mismatch');
  assert.equal(compareToX(record({ text: '' }), embed).result, 'mismatch');
});

// ---- several posts are asked about at once (2026-12-24): one at a time, 854 cited posts took five
// minutes of the editor's fifteen, and passes were cut off or left the check out

const many = (n) => Array.from({ length: n }, (_, i) => String(1000 + i));
const recordsOf = (ids) => new Map(ids.map((id) => [id, record({ id, url: `https://x.com/Reuters/status/${id}` })]));
const quiet = { pauseMs: 0, log: () => {} };

test('X is asked about several posts at once, never more than the limit, and about each post once', async () => {
  const ids = many(AT_ONCE * 5 + 3), asked = [];
  let open = 0, most = 0;
  const ask = async (url) => { asked.push(url.split('/').pop()); most = Math.max(most, ++open); await new Promise((r) => setTimeout(r, 2)); open--; return REUTERS; };
  const ledger = {};
  assert.equal(await checkPosts(ids, { ...quiet, records: recordsOf(ids), ledger, ask }), 0);
  assert.ok(AT_ONCE > 1);
  assert.equal(most, AT_ONCE);
  assert.deepEqual(asked.toSorted(), ids);
  assert.deepEqual(Object.keys(ledger).sort(), ids);
});

test('each answer lands on its own post, whatever order the answers come back in', async () => {
  const ids = many(AT_ONCE * 2), records = recordsOf(ids);
  records.delete(ids[5]);
  const says = { [ids[0]]: () => null, [ids[1]]: () => WITHHELD, [ids[2]]: () => { throw new Error('X answered 500'); }, [ids[3]]: () => ({ ...REUTERS, author_url: 'https://x.com/Other' }) };
  // The first asked are the last to be answered.
  const ask = async (url) => { const id = url.split('/').pop(); await new Promise((r) => setTimeout(r, 2 * (ids.length - ids.indexOf(id)))); return (says[id] ?? (() => REUTERS))(); };
  const before = { result: 'ok', detail: null, checked_at: '2026-12-01T00:00:00Z', handle: 'Reuters', run: 'r0' };
  const ledger = { [ids[2]]: before }, lines = [];
  const bad = await checkPosts(ids, { ...quiet, log: (l) => lines.push(l), records, firstRun: new Map([[ids[4], 'r1']]), ledger, ask });
  assert.equal(bad, 5, 'missing, withheld, no answer, another author, and a post no capture holds');
  assert.deepEqual(ids.slice(0, 5).map((id) => ledger[id].result), ['missing', 'withheld', 'ok', 'mismatch', 'ok']);
  assert.equal(ledger[ids[2]], before, 'an error is not recorded: what X said before stands');
  assert.equal(ledger[ids[4]].run, 'r1');
  assert.equal(ledger[ids[5]], undefined);
  assert.equal(lines.length, ids.length, 'one line for each post');
});

test('what X said before is taken into account: an account renamed since stays confirmed, one never confirmed does not', async () => {
  const [known, fresh] = many(2), ids = [known, fresh];
  const ledger = { [known]: { result: 'ok', detail: null, checked_at: '2026-12-01T00:00:00Z', handle: 'Reuters', run: 'r0' } };
  const ask = async () => ({ ...REUTERS, author_url: 'https://x.com/NewName' });
  assert.equal(await checkPosts(ids, { ...quiet, records: recordsOf(ids), ledger, ask }), 1);
  assert.equal(ledger[known].result, 'ok');
  assert.equal(ledger[known].detail, 'the account is now @NewName');
  assert.equal(ledger[known].handle, 'Reuters', 'the name the record has, so the next check knows it too');
  assert.ok(ledger[known].checked_at > '2026-12-01T00:00:00Z');
  assert.equal(ledger[fresh].result, 'mismatch');
});
