// Small conveniences. The page reads fine without this file.
(function () {
  'use strict';
  var all = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };

  // ---- Which worlds do you live in? Kept in this browser only.
  var KEY = 'mts.worlds';
  var picks = [];
  try { picks = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { picks = []; }
  if (!Array.isArray(picks)) picks = [];

  // A desk card on the front page is the switch for that desk.
  var cards = all('.dk[data-desk]');
  // Everything on the page that belongs to a desk: the lead, the pulse items, the researched stories.
  var items = all('[data-desks]');
  var tools = document.getElementById('mine-tools');
  var count = document.getElementById('mine-count');
  var clear = document.getElementById('mine-clear');
  var mine = function (desk) { return picks.indexOf(desk) >= 0; };

  function apply() {
    var on = 0;
    cards.forEach(function (b) {
      var picked = mine(b.dataset.desk);
      if (picked) on++;
      b.setAttribute('aria-pressed', picked ? 'true' : 'false');
    });
    // An item is outside your worlds when you have picked some desks and none of them is its own.
    items.forEach(function (el) {
      el.classList.toggle('is-outside', picks.length > 0 && !el.dataset.desks.split(' ').some(mine));
    });
    if (count) count.textContent = on ? on + ' of ' + cards.length + ' selected' : 'None selected';
    if (clear) clear.disabled = !picks.length;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(picks)); } catch (e) { /* private window: still works for this visit */ }
    apply();
  }

  cards.forEach(function (b) {
    b.addEventListener('click', function () {
      var i = picks.indexOf(b.dataset.desk);
      if (i >= 0) picks.splice(i, 1); else picks.push(b.dataset.desk);
      save();
    });
  });
  if (clear) clear.addEventListener('click', function () { picks = []; save(); });
  if (tools) tools.hidden = false;
  apply();

  // ---- Say so when the record is old. The page is static; the reader's clock is the only one that knows.
  var asof = document.getElementById('asof');
  var stale = document.getElementById('stale');
  if (asof && stale) {
    var hours = (Date.now() - Date.parse(asof.getAttribute('datetime'))) / 3600000;
    if (hours >= 3) {
      stale.textContent = 'This record was last updated ' + (hours < 48 ? Math.round(hours) + ' hours' : Math.round(hours / 24) + ' days') + ' ago. Anything still developing has moved on since.';
      stale.hidden = false;
    }
  }

  // ---- Order of a list: each set of sort buttons orders the list in its own section. On the pulse
  // the stylesheet sizes an item by its place in the list, so moving the items is all there is to do.
  all('.sort').forEach(function (group) {
    var section = group.closest('section');
    var list = section && section.querySelector('.pg, .stories');
    var sorts = Array.prototype.slice.call(group.querySelectorAll('button'));
    sorts.forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!list) return;
        var key = btn.dataset.sort;
        sorts.forEach(function (o) { o.setAttribute('aria-pressed', o === btn ? 'true' : 'false'); });
        Array.prototype.slice.call(list.children)
          .sort(function (a, b) { return Number(b.dataset[key]) - Number(a.dataset[key]); })
          .forEach(function (li) { list.appendChild(li); });
      });
    });
  });

  // ---- The bar under the nameplate, where it is wider than the screen: open it at the page you are on, and
  // take the fade off its edge once there is nothing more to the right.
  var bar = document.querySelector('.bar');
  if (bar) {
    var here = bar.querySelector('[aria-current]');
    var edge = function () { bar.classList.toggle('at-end', bar.scrollLeft + bar.clientWidth >= bar.scrollWidth - 4); };
    // The links are wider once the paper's own type has arrived, and the window can change, so the place is found
    // again each time, until a reader has moved the bar: then it is theirs.
    var moved = false;
    var place = function () {
      if (!moved && here && here.offsetLeft + here.offsetWidth > bar.clientWidth - 44) bar.scrollLeft = here.offsetLeft - (bar.clientWidth - here.offsetWidth) / 2;
      edge();
    };
    ['pointerdown', 'wheel', 'touchstart', 'keydown'].forEach(function (e) { bar.addEventListener(e, function () { moved = true; }, { passive: true }); });
    bar.addEventListener('scroll', edge, { passive: true });
    window.addEventListener('resize', place);
    place();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
  }

  // ---- The day to scale: point at a box, or reach it with the keyboard, and it is marked and read out under the
  // page, since most boxes are too small to hold their words, or their desk where they have none. On a touch screen
  // the first touch of a small box reads it and the line that appears is the link; a box large enough to press goes
  // straight to its story.
  var sheet = document.querySelector('.sheet');
  var line = document.getElementById('scale-say');
  if (sheet && line && sheet.querySelector('.bx')) {
    var part = function (box, sel) { var el = box.querySelector(sel); return el ? el.textContent : ''; };
    var marked = null;
    var mark = function (box) {
      if (marked) marked.classList.remove('is-read');
      marked = box;
      if (box) box.classList.add('is-read');
    };
    var read = function (box, link) {
      mark(box);
      var said = box.classList.contains('bx-said');
      var views = part(box, 'b') + ' views, ' + part(box, 'i') + '. ';
      line.textContent = '';
      line.appendChild(document.createTextNode(said ? views : views + 'Nobody here has written about it.'));
      if (!said) return;
      var words = document.createElement(link ? 'a' : 'span');
      words.textContent = part(box, '.bx-t');
      if (link) { words.href = box.href; if (box.target) { words.target = box.target; words.rel = 'noopener noreferrer'; } }
      line.appendChild(words);
    };
    // Where no box has words there is nothing to read in one but how large it was and its desk.
    var hint = (window.matchMedia('(hover: hover)').matches ? 'Point at a box' : 'Touch a box') + (sheet.querySelector('.bx-said') ? ' to read it.' : ' for its views and its desk.');
    var rest = function () { mark(null); line.textContent = hint; };
    rest();
    line.hidden = false;
    var touched = false;
    sheet.addEventListener('pointerdown', function (e) { touched = e.pointerType !== 'mouse'; });
    sheet.addEventListener('pointerover', function (e) { var box = e.target.closest('.bx'); if (box && e.pointerType === 'mouse') read(box, false); });
    sheet.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') rest(); });
    sheet.addEventListener('focusin', function (e) { var box = e.target.closest('.bx'); if (touched) return; if (box) read(box, false); else rest(); });
    sheet.addEventListener('focusout', function (e) { if (!touched && !sheet.contains(e.relatedTarget)) rest(); });
    sheet.addEventListener('click', function (e) {
      var box = e.target.closest('.bx');
      if (!box || !touched) return;
      var small = box.offsetWidth < 88 || box.offsetHeight < 64;
      if (small || !box.href) { e.preventDefault(); read(box, true); }
    });
  }

  // ---- Find a story: the index and the matching come in on this page only (tools/lib/find.mjs).
  var form = document.getElementById('find');
  if (form) Promise.all([import('/find.js'), fetch('/data/find.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })]).then(function (got) {
    var field = document.getElementById('find-q'), told = document.getElementById('find-said'), out = document.getElementById('find-out');
    var LIMIT = 50, KIND = { day: 'Front page', letter: 'Letter' };
    var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var day = function (d) { var p = d.split('-').map(Number); return p[2] + ' ' + MONTHS[p[1] - 1] + ' ' + p[0]; };
    var put = function (tag, cls, text, into) { var el = document.createElement(tag); if (cls) el.className = cls; if (text) el.textContent = text; into.appendChild(el); return el; };
    var ask = function () {
      var asked = field.value.trim(), rows = asked ? got[0].find(got[1], asked, { limit: LIMIT }) : [];
      out.textContent = '';
      // A day with no front page is an answer too: why there is none, and the stories that name the date.
      var none = got[0].noEdition(got[1], asked);
      told.textContent = !asked ? '' : !got[0].asks(asked) ? 'Type a longer word, a name or a day.'
        : none ? none + (!rows.length ? ' No story mentions that date.' : rows.length === 1 ? ' One story mentions that date.' : ' ' + rows.length + ' stories mention that date.')
        : !rows.length ? 'Nothing on the record matches \u201c' + asked + '\u201d.' : rows.length === LIMIT ? 'The best ' + LIMIT + ' matches.' : rows.length + (rows.length === 1 ? ' match.' : ' matches.');
      rows.forEach(function (r) {
        var a = put('a', 'st', '', put('li', '', '', out));
        a.href = r.href;
        put('span', 'st-when', day(r.day), a);
        var title = put('span', 'st-title', r.title || 'No researched story', a);
        if (r.dek) put('span', 'st-dek', r.dek, title);
        var side = put('span', 'st-side', '', a);
        put('span', 'lab lab-quiet', KIND[r.kind] || r.desk, side);
        if (r.said) put('span', 'st-when', r.said, side);
      });
      try { history.replaceState(null, '', asked ? '?q=' + encodeURIComponent(asked) : location.pathname); } catch (e) { /* the address is a convenience */ }
    };
    form.hidden = false;
    form.addEventListener('submit', function (e) { e.preventDefault(); });
    field.addEventListener('input', ask);
    field.value = new URLSearchParams(location.search).get('q') || '';
    if (field.value) ask();
    if (window.matchMedia('(hover: hover)').matches) field.focus();
  }).catch(function () { document.getElementById('find-said').textContent = 'The search could not be loaded. The back issues below hold every story.'; });
})();
