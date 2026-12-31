/* Zustand, Verlauf, Eingabe und Mathe-Tastatur. */
(function () {
  'use strict';
  const CAS = window.CAS;
  const $ = s => document.querySelector(s);
  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : v);
    }
    node.append(...children.filter(c => c != null && c !== false));
    return node;
  };
  const tex = (latex, cls = 'math') => {
    const d = el('div', { class: cls });
    katex.render('\\displaystyle ' + latex, d, { throwOnError: false, strict: false });
    return d;
  };

  // ---------- Speicher ----------
  const KEY = 'lemma.v1';
  const defaults = () => ({
    history: [], vars: {}, funcs: {},
    settings: { design: 'calc', deg: false, approx: false, theme: 'auto', complex: false, native: false, keys: true },
    graph: { functions: [{ src: 'x^2-4', on: true }], view: null }
  });
  let state = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved) state = { ...state, ...saved, settings: { ...state.settings, ...saved.settings }, graph: { ...state.graph, ...saved.graph } };
  } catch { /* beschädigt oder nicht verfügbar: neu beginnen */ }
  let saveFailed = false;
  function save() {
    state.history = state.history.slice(-200);
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch {
      state.history = state.history.slice(-40);
      try { localStorage.setItem(KEY, JSON.stringify(state)); }
      catch { if (!saveFailed) { saveFailed = true; alert('Speichern ist nicht möglich (Speicher voll oder privater Modus). Der Verlauf geht beim Schließen verloren.'); } }
    }
  }

  // ---------- Rechnen ----------
  const client = new CAS.WorkerClient('js/worker.js', busy => {
    clearTimeout(client.busyTimer);
    if (busy) client.busyTimer = setTimeout(() => { $('#busy').hidden = false; }, 250);
    else $('#busy').hidden = true;
  });
  $('#btn-abort').addEventListener('click', () => client.cancel());

  const ansBefore = index => {
    for (let i = index - 1; i >= 0; i--) if (state.history[i].result.plain) return state.history[i].result.plain;
    return null;
  };
  async function compute(input, index = state.history.length) {
    const context = { deg: state.settings.deg, complex: state.settings.complex, vars: state.vars, funcs: state.funcs, ans: ansBefore(index) };
    const result = await client.call('run', { input, context });
    const d = result.define;
    if (d) {
      if (d.type === 'func') { delete state.vars[d.name]; state.funcs[d.name] = { params: d.params, body: d.body }; }
      else { delete state.funcs[d.name]; state.vars[d.name] = d.value; }
    }
    return { input, result, deg: context.deg };
  }

  // ---------- Ergebnisdarstellung ----------
  function resultBody(entry) {
    const r = entry.result;
    const box = el('div');
    if (!r.ok) { box.append(el('div', { class: 'error', role: 'alert' }, r.error)); return box; }
    (r.warnings || []).forEach(w => box.append(el('div', { class: 'warning', role: 'alert' }, '⚠️ ' + w)));
    const wantApprox = entry.approx ?? (state.settings.approx || r.approxFirst);
    const latex = (wantApprox ? r.approx : r.exact) ?? r.approx ?? r.exact;
    if (latex) box.append(tex(latex, 'math out'));
    (r.info || []).forEach(t => box.append(el('div', { class: 'info' }, t)));
    return box;
  }
  function resultMeta(entry, rerender, extra = []) {
    const r = entry.result;
    const meta = el('div', { class: 'meta' });
    if (!r.ok) { meta.append(...extra); return meta; }
    if (r.check === 'ok') meta.append(el('span', { class: 'badge', title: 'Numerische Gegenprobe bestanden' }, '✓ geprüft'));
    if (entry.deg) meta.append(el('span', { class: 'badge deg' }, 'GRD'));
    if (r.exact != null && r.approx != null) {
      const wantApprox = entry.approx ?? (state.settings.approx || r.approxFirst);
      meta.append(el('button', { onclick: () => { entry.approx = !wantApprox; save(); rerender(); } }, wantApprox ? 'exakt' : '≈ dezimal'));
    }
    if (r.plain) meta.append(el('button', { onclick: () => { show('calc'); insert(r.plain.length > 1 && /[+\-*/^=]/.test(r.plain) ? '(' + r.plain + ')' : r.plain, 0, $('#input')); } }, 'einfügen'));
    meta.append(...extra);
    return meta;
  }

  // ---------- Verlauf ----------
  let editing = null;
  function card(entry) {
    const li = el('li', { class: 'card' });
    const render = () => {
      li.textContent = '';
      const head = el('button', { class: 'in', 'aria-label': 'Eingabe bearbeiten: ' + entry.input, onclick: () => edit(entry) });
      if (entry.result.ok) head.append(tex(entry.result.inputTex));
      else head.append(el('div', { class: 'math' }, entry.input));
      const del = el('button', { 'aria-label': 'Eintrag löschen', onclick: () => {
        state.history.splice(state.history.indexOf(entry), 1); if (editing === entry) stopEdit(); save(); renderHistory();
      } }, '✕');
      li.append(head, resultBody(entry), resultMeta(entry, render, [del]));
    };
    render();
    return li;
  }
  function renderHistory(scrollTo) {
    const list = $('#history');
    list.textContent = '';
    if (!state.history.length) list.append(el('li', { class: 'empty' }, 'Noch keine Rechnungen. Tippe unten eine Eingabe, z. B. f(x):=x^2-4 und danach solve(f(x)=0).'));
    state.history.forEach(e => list.append(card(e)));
    const target = scrollTo === undefined ? list.lastElementChild : list.children[scrollTo];
    if (target) target.scrollIntoView({ block: 'nearest' });
  }
  function edit(entry) {
    editing = entry;
    const input = $('#input');
    input.value = entry.input;
    $('#editing').hidden = false;
    preview();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  function stopEdit() { editing = null; $('#editing').hidden = true; $('#input').value = ''; preview(); }
  $('#btn-cancel-edit').addEventListener('click', stopEdit);

  let running = false;
  async function submit() {
    const input = $('#input');
    const src = input.value.trim();
    if (!src || running) return;
    running = true;
    const target = editing;
    const index = target ? state.history.indexOf(target) : state.history.length;
    try {
      const entry = await compute(src, index);
      if (target && state.history.includes(target)) state.history[state.history.indexOf(target)] = entry;
      else state.history.push(entry);
      save();
      renderHistory(state.history.indexOf(entry));
      if (entry.result.ok) { if (input.value.trim() === src) stopEdit(); }
      else if (!target) edit(entry); // Fehler: Eingabe zum Verbessern stehen lassen
      else editing = entry;
    } finally { running = false; }
  }
  $('#btn-run').addEventListener('click', submit);

  function preview() {
    const box = $('#preview');
    const src = $('#input').value;
    box.textContent = '';
    if (!src.trim()) return;
    try {
      const st = CAS.parseStatement(src, new Set(Object.keys(state.funcs)));
      let t = CAS.toTex(st.ast);
      if (st.type === 'var') t = CAS.texSym(st.name) + ' := ' + t;
      if (st.type === 'func') t = CAS.texSym(st.name) + '(' + st.params.map(CAS.texSym).join(';') + ') := ' + t;
      box.append(tex(t));
    } catch { /* unvollständige Eingabe: keine Vorschau */ }
  }

  // ---------- Eingabefelder und Mathe-Tastatur ----------
  let target = $('#input');
  document.addEventListener('focusin', e => { if (e.target.matches('.math-input')) target = e.target; });

  const usable = f => f && f.isConnected && !f.closest('[hidden]');
  const current = () => (usable(target) ? target : (target = [...document.querySelectorAll('.math-input')].find(usable)));
  function insert(text, back = 0, field = current()) {
    if (!usable(field)) return;
    const a = field.selectionStart ?? field.value.length, b = field.selectionEnd ?? a;
    const selected = field.value.slice(a, b);
    // Markierten Text in die Klammer nehmen
    if (selected && back) text = text.slice(0, text.length - back) + selected + text.slice(text.length - back);
    field.setRangeText(text, a, b, 'end');
    if (back && !selected) field.setSelectionRange(a + text.length - back, a + text.length - back);
    field.focus({ preventScroll: true });
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function action(name) {
    const f = current();
    if (!f) return;
    const a = f.selectionStart, b = f.selectionEnd;
    if (name === 'back') {
      if (a !== b) f.setRangeText('', a, b, 'end');
      else if (a > 0) f.setRangeText('', a - 1, a, 'end');
    } else if (name === 'clear') f.value = '';
    else if (name === 'left') f.setSelectionRange(Math.max(0, a - 1), Math.max(0, a - 1));
    else if (name === 'right') f.setSelectionRange(Math.min(f.value.length, b + 1), Math.min(f.value.length, b + 1));
    else if (name === 'enter') { f.dispatchEvent(new CustomEvent('enter', { bubbles: true })); return; }
    f.focus({ preventScroll: true });
    f.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // [Beschriftung, Text oder {a: Aktion}, Cursor zurück, Klasse]
  const fn = (label, name = label, args = 1) => [label, name + '(' + ';'.repeat(args - 1) + ')', args, 'word'];
  const k = (label, text = label, cls = '') => [label, text, 0, cls];
  const op = (label, text = label) => [label, text, 0, 'op'];
  const act = (label, a, cls = 'op') => [label, { a }, 0, cls];
  const BOTTOM = [act('◀', 'left'), act('▶', 'right'), act('⌫', 'back'), act('↵', 'enter', 'enter')];
  const PAGES = {
    '123': [
      k('x'), k('y'), k('n'), op('('), op(')'), op(';'), act('⌫', 'back'),
      k('7'), k('8'), k('9'), op('÷', '/'), op('x²', '^2'), op('xʸ', '^'), act('C', 'clear'),
      k('4'), k('5'), k('6'), op('×', '*'), ['√', 'sqrt()', 1, 'op'], op('π'), op('ans'),
      k('1'), k('2'), k('3'), op('−', '-'), ['eˣ', 'e^()', 1, 'op'], op('e'), op(':='),
      k('0'), k(','), op('='), op('+'), act('◀', 'left'), act('▶', 'right'), act('↵', 'enter', 'enter')
    ],
    'ƒ(x)': [
      fn('sin'), fn('cos'), fn('tan'), fn('asin'), fn('acos'), fn('atan'), fn('abs'),
      fn('ln'), fn('log'), ['logₐ', 'log(;)', 2, 'word'], ['ⁿ√', 'root(;)', 2, 'word'], k('n!', '!'), k('∞'), fn('sinh'),
      k('f'), k('g'), k('h'), k("'"), k('[', '['), k(']'), k('|', '|'),
      k('{'), k('}'), fn('nCr', 'nCr', 2), fn('nPr', 'nPr', 2), fn('ggT', 'ggT', 2), fn('kgV', 'kgV', 2), fn('mod', 'mod', 2),
      op('('), op(')'), op(';'), ...BOTTOM
    ],
    'CAS': [
      fn('solve', 'solve', 2), fn('factor'), fn('expand'), fn('simplify'), fn('d/dx', 'diff', 2), fn('∫ dx', 'integral', 2), fn('∫ₐᵇ', 'integral', 4),
      fn('lim', 'limit', 3), fn('Tang.', 'tangente', 3), fn('Nullst.', 'nullstellen'), fn('Extrema', 'extrema'), fn('Wende.', 'wendepunkte'), fn('Fläche', 'flaeche', 4), ['LGS', 'solve({;};{x;y})', 9, 'word'],
      fn('dotP', 'dotP', 2), fn('crossP', 'crossP', 2), fn('norm'), fn('Winkel', 'winkel', 2), fn('lin.abh.', 'lindep', 2), fn('P∈g?', 'punktprobe', 3), fn('Lage', 'lage', 4),
      fn('Bin.pdf', 'binompdf', 3), fn('Bin.cdf', 'binomcdf', 4), fn('Nor.pdf', 'normpdf', 3), fn('Nor.cdf', 'normcdf', 4), fn('invNorm', 'invnorm', 3), k('{'), k('}'),
      op('('), op(')'), op(';'), ...BOTTOM
    ],
    'abc': [
      ...'abcdefghijklmnopqrstuvwxyz'.split('').map(c => k(c)), k('_'),
      k('A'), ...'BPSXY'.split('').map(c => k(c)), k('μ'), k('σ'),
      op('('), op(')'), op(';'), ...BOTTOM
    ]
  };
  // ---------- Handrechner-Tastatur ----------
  // Taste: [Beschriftung, Text oder {a: Aktion} | {p: Seite}, Cursor zurück, Klasse, Zweitbelegung]
  const c = (label, text = label, cls = 'fnk', second = null, back = 0) => [label, text, back, cls, second];
  const digit = label => [label, label, 0, 'num', null];
  const s2 = (label, text = label, back = 0) => ({ label, text, back });
  const CALC = [
    c('esc', { a: 'esc' }), c('⌂', { a: 'home' }), c('◀', { a: 'left' }), c('▲▼', { a: 'down' }, 'fnk', s2('tab', { a: 'tab' })), c('▶', { a: 'right' }), c('Vorl.', { p: 'Vorlagen' }, 'fnk word'), c('menu', { a: 'menu' }, 'fnk word'),
    c('ctrl', { a: 'ctrl' }, 'ctrl'), c('⇧', { a: 'shift' }), c('var', { p: 'var' }, 'fnk word', s2('sto', ':=')), c('x', 'x', 'num'), c('y', 'y', 'num'), c('abc', { p: 'abc' }, 'fnk word abc-key'), c('del', { a: 'back' }, 'fnk word', s2('clear', { a: 'clear' })),
    c('=', '=', 'fnk', s2(':=')), c('trig', { p: 'trig' }, 'fnk word'), digit('7'), digit('8'), digit('9'), c('|▫|', 'abs()', 'fnk', s2('∫', 'integral(;x;;)', 5), 1), c('Katalog', { p: 'ƒ(x)' }, 'fnk word', s2('∞')),
    c('^', '^', 'fnk', s2('ⁿ√', 'root(;)', 2)), c('x²', '^2', 'fnk', s2('√', 'sqrt()', 1)), digit('4'), digit('5'), digit('6'), c('×', '*', 'fnk', s2('!', '!')), c('÷', '/', 'fnk', s2('d/dx', 'diff(;x)', 3)),
    c('eˣ', 'e^()', 'fnk', s2('ln', 'ln()', 1), 1), c('10ˣ', '10^()', 'fnk', s2('log', 'log()', 1), 1), digit('1'), digit('2'), digit('3'), c('+', '+', 'fnk', s2(';', ';')), c('−', '-', 'fnk', s2('|', '|')),
    c('(', '(', 'fnk', s2('[ ]', '[]', 1)), c(')', ')', 'fnk', s2('{ }', '{}', 1)), digit('0'), digit(','), c('(−)', '-', 'num', s2('ans')), c('enter', { a: 'enter' }, 'enter wide word', s2('≈', { a: 'approx' }))
  ];
  const LETTERS = [...'abcdefghijklmnopqrstuvwxyz'.split('').map(l => c(l, l, 'letter')), c('π', 'π', 'letter'), c(';', ';', 'letter')];
  const TEMPLATES = [
    c('|▫|', 'abs()', 'fnk', null, 1), c('√', 'sqrt()', 'fnk', null, 1), c('ⁿ√', 'root(;)', 'fnk', null, 2), c('logₐ', 'log(;)', 'fnk word', null, 2),
    c('∫ₐᵇ', 'integral(;x;;)', 'fnk', null, 5), c('∫ dx', 'integral(;x)', 'fnk', null, 3), c('d/dx', 'diff(;x)', 'fnk word', null, 3),
    c('lim', 'limit(;x;)', 'fnk word', null, 4), c('solve', 'solve(;x)', 'fnk word', null, 3), c('LGS', 'solve({;};{x;y})', 'fnk word', null, 9),
    c('Vektor', '[;;]', 'fnk word', null, 3), c('f(x):=', 'f(x):=', 'fnk word'), c('Fläche', 'flaeche(;x;;)', 'fnk word', null, 5)
  ];
  const TRIG = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh'].map(n => c(n, n + '()', 'fnk word', null, 1)).concat(c('π', 'π'), c('°/rad', { a: 'angle' }, 'fnk word'));
  let sub = null, second = false, upper = false;
  const roomForLetters = matchMedia('(min-height: 1000px), (orientation: landscape) and (min-width: 900px) and (min-height: 700px)');
  roomForLetters.addEventListener('change', () => renderKeypad());

  function press([, text, back, , alt]) {
    let t = text, b = back;
    if (second && alt) { t = alt.text; b = alt.back; }
    const wasSecond = second;
    second = false;
    const menu = CAS.menu;
    if (menu && (t.a !== 'menu' && t.a !== 'home' && t.a !== 'ctrl') && menu.isOpen()) {
      const k = typeof t === 'object' ? t.a : t;
      if (k && menu.key(k)) { renderKeypad(); return; }
      menu.close();
    }
    if (typeof t === 'object') {
      if (t.p) { sub = t.p; renderKeypad(); return; }
      if (t.a === 'ctrl') { second = !wasSecond; renderKeypad(); return; }
      if (t.a === 'shift') { upper = !upper; renderKeypad(); return; }
      if (t.a === 'back-to-main') sub = null;
      else if (t.a === 'esc') { sub = null; upper = false; if (editing) stopEdit(); }
      else if (t.a === 'home') { sub = null; renderKeypad(); menu.home(); return; }
      else if (t.a === 'menu') { sub = null; renderKeypad(); menu.menu(); return; }
      else if (t.a === 'down') { /* Pfeile wirken nur im Menü */ }
      else if (t.a === 'angle') $('#btn-angle').click();
      else if (t.a === 'approx') { action('enter'); $('#btn-approx').click(); }
      else if (t.a === 'tab') {
        const fields = [...document.querySelectorAll('.math-input')].filter(usable);
        const next = fields[(fields.indexOf(current()) + 1) % fields.length];
        if (next) next.focus();
      } else action(t.a);
    } else {
      insert(upper && /^[a-z]$/.test(t) ? t.toUpperCase() : t, b);
      upper = false;
      sub = null;
    }
    renderKeypad();
  }

  function calcKey(def) {
    const [label, , , cls, alt] = def;
    const shown = upper && /^[a-z]$/.test(label) ? label.toUpperCase() : label;
    const b = el('button', { type: 'button', class: cls, 'aria-label': second && alt ? alt.label : shown },
      alt ? el('small', { 'aria-hidden': 'true' }, alt.label) : null, el('span', {}, shown));
    if (label === 'ctrl') b.setAttribute('aria-pressed', second);
    if (label === '⇧') b.setAttribute('aria-pressed', upper);
    b.addEventListener('click', () => press(def));
    return b;
  }
  const grid = (keys, cls = '') => el('div', { class: 'keys ' + cls }, ...keys.map(calcKey));

  function renderCalcKeypad(pad) {
    const letters = roomForLetters.matches;
    if (sub === 'abc' && letters) sub = null;
    if (second) pad.classList.add('second'); else pad.classList.remove('second');
    if (!sub) {
      // Sind die Buchstaben sichtbar, wird aus „abc“ die Taste für den Ableitungsstrich
      pad.append(grid(letters ? CALC.map(k => (k[3].includes('abc-key') ? c("f'", "'") : k)) : CALC));
      if (letters) pad.append(grid(LETTERS, 'letters'));
      return;
    }
    let keys;
    if (sub === 'abc') keys = LETTERS;
    else if (sub === 'Vorlagen') keys = TEMPLATES;
    else if (sub === 'trig') keys = TRIG;
    else if (sub === 'var') {
      keys = [...Object.keys(state.vars).map(n => c(n, n, 'fnk word')), ...Object.keys(state.funcs).map(n => c(n + '()', n + '()', 'fnk word', null, 1)), c('sto', ':=')];
    } else keys = PAGES[sub].filter(k => !k[1] || !k[1].a).map(([label, text, back, cls]) => c(label, text, 'fnk ' + (cls === 'word' ? 'word' : ''), null, back));
    pad.append(grid([c('↩', { a: 'back-to-main' }, 'ctrl'), c('◀', { a: 'left' }), c('▶', { a: 'right' }), c('del', { a: 'back' }, 'fnk word'), c('(', '('), c(')', ')'), c('enter', { a: 'enter' }, 'enter word')]), grid(keys, 'sub'));
  }

  let page = '123';
  function renderKeypad() {
    const pad = $('#keypad');
    pad.textContent = '';
    pad.classList.remove('second');
    if (state.settings.design === 'calc') { renderCalcKeypad(pad); return; }
    const tabs = el('div', { class: 'key-tabs', role: 'tablist' });
    Object.keys(PAGES).forEach(name => tabs.append(el('button', { role: 'tab', 'aria-selected': name === page, onclick: () => { page = name; renderKeypad(); } }, name)));
    const gridEl = el('div', { class: 'keys' });
    PAGES[page].forEach(([label, text, back, cls]) => {
      const b = el('button', { type: 'button', class: cls || false }, label);
      b.addEventListener('click', () => (typeof text === 'object' ? action(text.a) : insert(text, back)));
      gridEl.append(b);
    });
    pad.append(tabs, gridEl);
  }
  // Fokus bleibt beim Eingabefeld
  $('#keypad').addEventListener('pointerdown', e => e.preventDefault());

  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('.math-input')) { e.preventDefault(); e.target.dispatchEvent(new CustomEvent('enter', { bubbles: true })); }
    if (e.key === 'Escape' && editing) stopEdit();
  });
  $('#input').addEventListener('enter', submit);
  $('#input').addEventListener('input', preview);

  // ---------- Ansichten und Einstellungen ----------
  let view = 'calc';
  const listeners = [];
  function show(name) {
    view = name;
    document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== 'view-' + name; });
    document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.view === name));
    if (name === 'calc') target = $('#input');
    else target = $('#view-' + name + ' .math-input');
    listeners.forEach(f => f(name));
  }
  document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => show(b.dataset.view)));

  function applySettings() {
    const s = state.settings;
    if (s.theme === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = s.theme;
    document.documentElement.dataset.design = s.design;
    $('#btn-approx').textContent = s.approx ? 'Dezimal' : 'Exakt';
    $('#btn-angle').textContent = s.deg ? 'GRD' : 'RAD';
    $('#keypad').hidden = !s.keys || s.native;
    document.querySelectorAll('.math-input').forEach(i => i.setAttribute('inputmode', s.native ? 'text' : s.keys ? 'none' : 'text'));
    document.querySelectorAll('meta[name="theme-color"]').forEach(m => { m.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(); });
  }
  const changeSetting = (key, value) => { state.settings[key] = value; save(); applySettings(); listeners.forEach(f => f(view)); };
  $('#btn-approx').addEventListener('click', () => {
    state.history.forEach(e => delete e.approx);
    changeSetting('approx', !state.settings.approx); renderHistory();
  });
  $('#btn-angle').addEventListener('click', () => changeSetting('deg', !state.settings.deg));
  $('#btn-keys').addEventListener('click', () => {
    if (state.settings.native) changeSetting('native', false);
    changeSetting('keys', !state.settings.keys);
  });

  function renderDefinitions() {
    const list = $('#definitions');
    list.textContent = '';
    const add = (label, remove) => list.append(el('li', {}, el('code', {}, label), el('button', { class: 'danger', onclick: () => { remove(); save(); renderDefinitions(); } }, 'Löschen')));
    Object.entries(state.vars).forEach(([n, v]) => add(n + ' := ' + v, () => delete state.vars[n]));
    Object.entries(state.funcs).forEach(([n, f]) => add(n + '(' + f.params.join(';') + ') := ' + f.body, () => delete state.funcs[n]));
    if (!list.children.length) list.append(el('li', { class: 'info' }, 'Noch nichts definiert.'));
  }
  $('#btn-menu').addEventListener('click', () => {
    $('#set-theme').value = state.settings.theme;
    $('#set-design').value = state.settings.design;
    $('#set-complex').checked = state.settings.complex;
    $('#set-native').checked = state.settings.native;
    renderDefinitions();
    $('#menu').showModal();
  });
  $('#set-theme').addEventListener('change', e => changeSetting('theme', e.target.value));
  $('#set-design').addEventListener('change', e => { changeSetting('design', e.target.value); sub = null; renderKeypad(); });
  $('#set-complex').addEventListener('change', e => changeSetting('complex', e.target.checked));
  $('#set-native').addEventListener('change', e => changeSetting('native', e.target.checked));
  $('#btn-clear-history').addEventListener('click', () => {
    if (!confirm('Den gesamten Verlauf löschen? Variablen und Funktionen bleiben erhalten.')) return;
    state.history = []; stopEdit(); save(); renderHistory();
  });

  CAS.app = { insert, view: () => view, state, save, client, compute, el, tex, resultBody, resultMeta, renderHistory, applySettings, show, onShow: f => listeners.push(f) };

  applySettings();
  renderKeypad();
  renderHistory();
  show('calc');

  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
