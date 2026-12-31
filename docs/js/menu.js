/* Startbildschirm und nummeriertes Menü über dem Bildschirm, bedienbar mit Touch, Ziffern, Pfeilen und esc. */
(function () {
  'use strict';
  const { app } = window.CAS;
  const { el } = app;
  const $ = s => document.querySelector(s);

  // Eintrag: [Titel, Einfügetext, Zeichen hinter dem Cursor] | [Titel, Funktion] | [Titel, Untermenü]
  const cmd = (title, text, back = 0) => [title, () => { if (app.view() !== 'calc') app.show('calc'); app.insert(text, back, $('#input')); }];
  const click = sel => () => { const b = $(sel); if (b) b.click(); };
  const graphButton = label => () => [...document.querySelectorAll('#graph-top button')].find(b => b.textContent === label || b.getAttribute('aria-label') === label)?.click();

  const CALC = ['Rechner', [
    ['Aktionen', [cmd('Funktion definieren', 'f(x):=x', 1), cmd('Variable speichern', ':='), ['Dezimal / exakt', click('#btn-approx')], ['Bogenmaß / Grad', click('#btn-angle')], ['Verlauf löschen', click('#btn-clear-history')]]],
    ['Zahl', [cmd('Größter gemeinsamer Teiler', 'ggT(;)', 2), cmd('Kleinstes gemeinsames Vielfaches', 'kgV(;)', 2), cmd('Rest (mod)', 'mod(;)', 2), cmd('Primfaktorzerlegung', 'factor()', 1), cmd('Betrag', 'abs()', 1), cmd('Runden', 'round(;)', 2)]],
    ['Algebra', [cmd('Löse', 'solve(;x)', 3), cmd('Faktorisiere', 'factor()', 1), cmd('Entwickle', 'expand()', 1), cmd('Vereinfache', 'simplify()', 1), cmd('Nullstellen', 'nullstellen()', 1), cmd('Gleichungssystem (2)', 'solve({;};{x;y})', 9)]],
    ['Analysis', [cmd('Ableitung', 'diff(;x)', 3), cmd('Bestimmtes Integral', 'integral(;x;;)', 5), cmd('Stammfunktion', 'integral(;x)', 3), cmd('Grenzwert', 'limit(;x;)', 4), cmd('Tangente', 'tangente(;x;)', 4), cmd('Extrempunkte', 'extrema()', 1), cmd('Wendepunkte', 'wendepunkte()', 1), cmd('Fläche', 'flaeche(;x;;)', 5)]],
    ['Wahrscheinlichkeit', [cmd('Fakultät (!)', '!'), cmd('Permutationen', 'nPr(;)', 2), cmd('Kombinationen', 'nCr(;)', 2)]],
    ['Verteilungen', [cmd('Normal Pdf', 'normpdf(;;)', 3), cmd('Normal Cdf', 'normcdf(;;;)', 4), cmd('Inverse Normal', 'invnorm(;;)', 3), cmd('Binomial Pdf', 'binompdf(;;)', 3), cmd('Binomial Cdf', 'binomcdf(;;;)', 4)]],
    ['Vektor', [cmd('Vektor', '[;;]', 3), cmd('Skalarprodukt', 'dotP(;)', 2), cmd('Kreuzprodukt', 'crossP(;)', 2), cmd('Betrag (Länge)', 'norm()', 1), cmd('Winkel', 'winkel(;)', 2), cmd('Lineare Abhängigkeit', 'lindep(;)', 2), cmd('Punktprobe', 'punktprobe(;;)', 3), cmd('Lage zweier Geraden', 'lage(;;;)', 4)]]
  ]];
  const GRAPH = ['Graph', [
    ['Funktionen', graphButton('Funktionen')], ['Fläche', graphButton('Fläche')], ['Wertetabelle', graphButton('Tabelle')], ['Punkte ein/aus', graphButton('Punkte')],
    ['Fenster', [['Vergrößern', graphButton('Vergrößern')], ['Verkleinern', graphButton('Verkleinern')], ['Standardansicht', graphButton('Standardansicht')]]]
  ]];
  const open = view => () => app.show(view);
  const HOME = [
    { title: 'Schnellzugriff', items: [['A', 'Rechnen', open('calc')], ['B', 'Graph', open('graph')]] },
    { title: 'Bereiche', items: [['1', 'Algebra', open('algebra')], ['2', 'Analysis', open('analysis')], ['3', 'Vektoren', open('vector')], ['4', 'Stochastik', open('stats')], ['5', 'Einstellungen', click('#btn-menu')]] }
  ];
  const ICONS = [['±', 'calc'], ['∿', 'graph'], ['x=', 'algebra'], ['∫', 'analysis'], ['↗', 'vector'], ['▥', 'stats']];

  const layer = el('div', { id: 'overlay', hidden: true });
  $('#content main').append(layer);
  // Fokus bleibt im Eingabefeld
  layer.addEventListener('pointerdown', e => e.preventDefault());

  let mode = null, path = [], sel = 0;
  const close = () => { mode = null; layer.hidden = true; };
  const node = () => path[path.length - 1];

  function choose(i) {
    const item = node()[1][i];
    if (!item) return;
    if (Array.isArray(item[1])) { path.push(item); sel = 0; render(); return; }
    close();
    item[1]();
  }
  function back() {
    if (mode === 'menu' && path.length > 1) { path.pop(); sel = 0; render(); } else close();
  }
  function render() {
    layer.textContent = '';
    layer.hidden = false;
    layer.className = mode;
    if (mode === 'menu') {
      const list = el('div', { class: 'menu-box', role: 'menu', 'aria-label': node()[0] });
      list.append(el('div', { class: 'menu-title' }, path.map(p => p[0]).join(' ▸ ')));
      node()[1].forEach((item, i) => list.append(el('button', { role: 'menuitem', class: i === sel ? 'sel' : false, onclick: () => choose(i) },
        el('b', {}, String(i + 1)), el('span', {}, item[0]), Array.isArray(item[1]) ? el('i', {}, '▸') : null)));
      layer.append(list);
      list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
    } else {
      const columns = el('div', { class: 'home-columns' }, ...HOME.map(group => el('div', {}, el('h3', {}, group.title),
        ...group.items.map(([key, title, run]) => el('button', { onclick: () => { close(); run(); } }, el('b', {}, key), el('span', {}, title))))));
      const icons = el('div', { class: 'home-icons' }, ...ICONS.map(([glyph, view]) => el('button', { 'aria-label': 'Öffne ' + view, onclick: () => { close(); app.show(view); } }, glyph)));
      layer.append(columns, icons);
    }
  }

  const api = {
    isOpen: () => !!mode,
    close,
    menu() { if (mode === 'menu') return close(); mode = 'menu'; path = [app.view() === 'graph' ? GRAPH : CALC]; sel = 0; render(); },
    home() { if (mode === 'home') return close(); mode = 'home'; path = []; render(); },
    /* Taste verarbeiten, solange etwas offen ist. true = verbraucht */
    key(k) {
      if (!mode) return false;
      if (k === 'esc' || k === 'back') { back(); return true; }
      if (mode === 'home') {
        const hit = HOME.flatMap(g => g.items).find(i => i[0].toLowerCase() === String(k).toLowerCase());
        if (hit) { close(); hit[2](); return true; }
        return k === 'enter';
      }
      const n = node()[1].length;
      if (/^[1-9]$/.test(k)) choose(+k - 1);
      else if (k === 'up') { sel = (sel + n - 1) % n; render(); }
      else if (k === 'down') { sel = (sel + 1) % n; render(); }
      else if (k === 'left') back();
      else if (k === 'right' || k === 'enter') choose(sel);
      else return false;
      return true;
    }
  };
  window.CAS.menu = api;

  const NAMES = { Escape: 'esc', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'enter', Backspace: 'back' };
  document.addEventListener('keydown', e => {
    if (!mode || e.metaKey || e.ctrlKey) return;
    if (api.key(NAMES[e.key] || e.key)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  app.onShow(close);
})();
