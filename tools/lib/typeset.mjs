// The paper's words, set in type. moments/, pulse/ and newsletter/ are typed on a keyboard, and so is the build:
// straight quotes, and scores and sums that a line can break in the middle. A newspaper sets them. This is one pass
// over a finished page, so nobody has to remember it, and it changes no word.
//
// Expected behaviour (tests/typeset.test.mjs holds it to this):
//   - A quote opens at the start of a line of type, after a space, and after an opening bracket or quote; anywhere
//     else it closes. An apostrophe is a closing quote, and so is the one that opens a decade ('90s).
//   - A score (33-32), a designation (F-16) and a sum ($6.4 million) are not broken by the end of a line,
//     nor is a day from its month (5 September).
//   - The name of an account (`accounts`, a Set, exactly as each is spelled) is never divided. A justified column set
//     thewakeninq as "the-" and "wakeninq", which reads as another account's name.
//   - A post's own words (every <blockquote>) and every attribute are left exactly as they were written.
//   - `plain` undoes it, for a test or a search that has the words as they were typed.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const JOIN = [
  [/(\d) (?=(?:million|billion|trillion|percent|per cent)\b)/g, '$1\u00a0'],
  [/\b(\d{1,2}) (?=(?:January|February|March|April|May|June|July|August|September|October|November|December)\b)/g, '$1\u00a0'],
  // two figures, or a letter and a figure, held by a hyphen
  [/(?<![\w/-])((?:[A-Z]{1,3}|\d[\d,.]*)-\d[\d,.]*\d|(?:[A-Z]{1,3}|\d+)-\d)(?![\w/-])/g, '<span class="nb">$1</span>'],
];
const opens = (before) => /[\s([{“‘\u2013\u2014-]/.test(before);

// One run of text, given the character that stands before it: [the text set, its last character].
function turn(text, before) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    let c = text[i];
    if (c === '"') c = opens(before) ? '“' : '”';
    else if (c === '\'') c = opens(before) && !/^\d0s\b/.test(text.slice(i + 1, i + 5)) ? '‘' : '’';
    out += c; before = c;
  }
  return [out, before];
}
export const curl = (text) => turn(String(text ?? ''), ' ')[0];

// These run on inside a line; any other tag begins a line of its own, or a cell of one.
const INLINE = /^<\/?(?:a|b|i|em|strong|time)\b|^<\/span/;
// A run of letters, figures and underscores that is as long as a name a line would be broken in, and stands alone.
const NAME = /(?<![\w/.-])[A-Za-z0-9_]{6,15}(?![\w-])/g;
export function setPage(html, { accounts = null } = {}) {
  let before = ' ', post = 0;
  return html.replace(/<[^>]*>|[^<]+/g, (part) => {
    if (part[0] === '<') {
      if (/^<blockquote\b/.test(part)) post++; else if (/^<\/blockquote/.test(part)) post--;
      if (!INLINE.test(part)) before = ' ';
      return part;
    }
    if (post) { before = part.at(-1); return part; }
    let text;
    [text, before] = turn(part.replace(/&#39;/g, '\'').replace(/&quot;/g, '"'), before);
    if (accounts) text = text.replace(NAME, (w) => (accounts.has(w) ? `<span class="ac">${w}</span>` : w));
    return JOIN.reduce((s, [from, to]) => s.replace(from, to), text);
  });
}
// A few words on their own, escaped and set.
export const setType = (text) => setPage(esc(text));

// What was typed, from what was set (quotes straight, one kind of space, the joining marks out).
export const plain = (html) => String(html ?? '').replace(/<span class="(?:nb|ac)">([^<]*)<\/span>/g, '$1').replace(/[“”]|&quot;/g, '"').replace(/[‘’]|&#39;/g, '\'').replace(/\u00a0/g, ' ');
