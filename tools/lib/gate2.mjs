// Gate 2 as pure functions: how a post's record is compared with what X says about it. No file,
// no ledger, so it runs the same at the command line (tools/verify-posts.mjs) and inside the
// Worker's deletion sweep. X's public embed endpoint needs no account and answers 404 for a post
// that does not exist, 403 for one it will not show without a login.
const ENDPOINT = 'https://publish.x.com/oembed?omit_script=1&dnt=1&url=';

const decode = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

// The post's text as X renders it in an embed: the first paragraph of the blockquote.
export function textFromEmbed(html) {
  const m = /<blockquote[^>]*>\s*<p[^>]*>([\s\S]*?)<\/p>/.exec(html ?? '');
  if (!m) return null;
  return decode(m[1].replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, ''));
}

// Compare on the characters of the words only. X's API and its embed differ in ways that are not
// differences in what was said: links (t.co in one, pic.twitter.com in the other), the leading
// @mentions of a reply (kept by the API, dropped by the embed), entities, case, and spacing.
const words = (s) => decode(String(s ?? ''))
  .replace(/https?:\/\/\S+/g, ' ').replace(/pic\.twitter\.com\/\S+/g, ' ')
  .replace(/^(\s*@[A-Za-z0-9_]{1,15})+/, ' ')
  .replace(/[\u2026]/g, ' ').toLowerCase().replace(/\s+/g, '');

// `before` is what the ledger already says of this post. An id never changes hands on X, so a post X has
// confirmed under the record's name, and now shows with the same words under another, is the same account
// with a new name. Without that earlier answer another name is a mismatch: the record may be wrong.
export function compareToX(record, embed, before = null) {
  if (!embed) return { result: 'missing', detail: 'X returned no post for this id' };
  const handle = (/x\.com\/([A-Za-z0-9_]+)/.exec(embed.author_url ?? '') ?? [])[1] ?? '';
  const same = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();
  const renamed = !same(handle, record.author?.handle);
  if (renamed && !(handle && before?.result === 'ok' && same(before.handle, record.author?.handle))) {
    return { result: 'mismatch', detail: `author: the record says @${record.author?.handle}, X says @${handle}` };
  }
  const theirs = words(textFromEmbed(embed.html)), ours = words(record.text);
  // X shortens long posts in an embed, so a match on the opening is a match.
  const n = Math.min(theirs.length, ours.length, 200);
  if (theirs.slice(0, n) !== ours.slice(0, n) || (n === 0 && theirs.length !== ours.length)) {
    return { result: 'mismatch', detail: `text: the record begins "${ours.slice(0, 70)}", X begins "${theirs.slice(0, 70)}"` };
  }
  return { result: 'ok', detail: renamed ? `the account is now @${handle}` : null };
}

// null: X has no such post. WITHHELD: X has it but will not show it without a login (sensitive
// media, mostly). Anything else is an error and is not recorded. X is given ASK_TIMEOUT_MS to
// answer, the body included; a question that hangs is an error, so one stalled answer cannot hold
// up a whole pass and the ship after it.
export const WITHHELD = Symbol('withheld');
export const ASK_TIMEOUT_MS = 15000;
export async function askX(url, { timeoutMs = ASK_TIMEOUT_MS, fetchImpl = (...a) => fetch(...a) } = {}) {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    return await ask(url, signal, fetchImpl);
  } catch (e) {
    if (signal.aborted) throw new Error(`X did not answer within ${timeoutMs / 1000} s`);
    throw e;
  }
}
async function ask(url, signal, fetchImpl) {
  const r = await fetchImpl(ENDPOINT + encodeURIComponent(url), { redirect: 'follow', signal });
  if (r.status === 404) return null;
  if (r.status === 403) return WITHHELD;
  if (!r.ok) throw new Error(`X answered ${r.status}`);
  return r.json();
}

