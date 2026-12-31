/* Eingabemasken für Algebra, Analysis, Vektoren und Stochastik. Sie erzeugen normale Rechner-Befehle. */
(function () {
  'use strict';
  const { app } = window.CAS;
  const { el } = app;

  // Feld: [Schlüssel, Beschriftung, Vorgabe, Platzhalter]
  const f = (key, label, value = '', hint = '') => ({ key, label, value, hint });
  const F = v => f('f', 'Funktion f(x)', v);
  const call = (name, ...args) => name + '(' + args.join('; ') + ')';
  const vec = s => '[' + s.trim().replace(/^[[(]|[\])]$/g, '') + ']';
  const opt = list => list.filter(s => s.trim() !== '');

  const TOOLS = {
    algebra: [
      { name: 'Gleichung', fields: [f('e', 'Gleichung', 'x^2-5x+6=0'), f('v', 'Variable', 'x')], build: d => call('solve', d.e, d.v) },
      { name: 'Gleichungssystem', fields: [f('a', 'Gleichung 1', 'x+y=3'), f('b', 'Gleichung 2', 'x-y=1'), f('c', 'Gleichung 3', '', 'optional'), f('d', 'Gleichung 4', '', 'optional'), f('v', 'Variablen', 'x; y')],
        build: d => 'solve({' + opt([d.a, d.b, d.c, d.d]).join('; ') + '}; {' + d.v + '})' },
      { name: 'Faktorisieren', fields: [f('e', 'Ausdruck', 'x^2-5x+6')], build: d => call('factor', d.e) },
      { name: 'Ausmultiplizieren', fields: [f('e', 'Ausdruck', '(x+1)^3')], build: d => call('expand', d.e) },
      { name: 'Vereinfachen', fields: [f('e', 'Ausdruck', '(x^2-1)/(x-1)')], build: d => call('simplify', d.e) }
    ],
    analysis: [
      { name: 'Ableitung', fields: [F('x^2*e^(-x)'), f('n', 'Ordnung', '1')], build: d => call('diff', d.f, 'x', d.n || '1') },
      { name: 'Stammfunktion', fields: [F('x^2-4')], build: d => call('integral', d.f, 'x') },
      { name: 'Integral', fields: [F('x^2-4'), f('a', 'von', '-2'), f('b', 'bis', '2')], build: d => call('integral', d.f, 'x', d.a, d.b) },
      { name: 'Grenzwert', fields: [F('sin(x)/x'), f('a', 'x gegen', '0', 'Zahl, ∞ oder -∞'), f('d', 'Seite', '', 'leer, 1 (rechts) oder -1 (links)')], build: d => call('limit', ...opt([d.f, 'x', d.a, d.d])) },
      { name: 'Tangente', fields: [F('x^2-4'), f('a', 'an der Stelle', '1')], build: d => call('tangente', d.f, 'x', d.a) },
      { name: 'Nullstellen', fields: [F('x^3-4x')], build: d => call('nullstellen', d.f, 'x') },
      { name: 'Extrempunkte', fields: [F('x^3-3x')], build: d => call('extrema', d.f, 'x') },
      { name: 'Wendepunkte', fields: [F('x^3-3x')], build: d => call('wendepunkte', d.f, 'x') },
      { name: 'Fläche', fields: [F('x^2-4'), f('a', 'von', '-3'), f('b', 'bis', '3')], build: d => call('flaeche', ...opt([d.f, 'x', d.a, d.b])) }
    ],
    vector: [
      { name: 'Skalarprodukt', fields: [f('a', 'Vektor a', '1; 2; 3'), f('b', 'Vektor b', '4; -5; 6')], build: d => call('dotP', vec(d.a), vec(d.b)) },
      { name: 'Kreuzprodukt', fields: [f('a', 'Vektor a', '1; 0; 0'), f('b', 'Vektor b', '0; 1; 0')], build: d => call('crossP', vec(d.a), vec(d.b)) },
      { name: 'Betrag', fields: [f('a', 'Vektor a', '1; 2; 2')], build: d => call('norm', vec(d.a)) },
      { name: 'Winkel', fields: [f('a', 'Vektor a', '1; 0; 0'), f('b', 'Vektor b', '1; 1; 0')], build: d => call('winkel', vec(d.a), vec(d.b)) },
      { name: 'Lineare Abhängigkeit', fields: [f('a', 'Vektor a', '1; 2; 3'), f('b', 'Vektor b', '4; 5; 6'), f('c', 'Vektor c', '7; 8; 9', 'optional')], build: d => call('lindep', ...opt([d.a, d.b, d.c]).map(vec)) },
      { name: 'Punktprobe', fields: [f('p', 'Punkt P', '3; 4; 5'), f('a', 'Stützvektor', '1; 2; 3'), f('u', 'Richtung', '1; 1; 1')], build: d => call('punktprobe', vec(d.p), vec(d.a), vec(d.u)) },
      { name: 'Lage zweier Geraden', fields: [f('a', 'g: Stützvektor', '0; 0; 0'), f('u', 'g: Richtung', '1; 1; 0'), f('b', 'h: Stützvektor', '1; 0; 0'), f('v', 'h: Richtung', '0; 1; 0')], build: d => call('lage', vec(d.a), vec(d.u), vec(d.b), vec(d.v)) }
    ],
    stats: [
      { name: 'nCr', fields: [f('n', 'n', '49'), f('k', 'k', '6')], build: d => call('nCr', d.n, d.k) },
      { name: 'Binomial P(X=k)', fields: [f('n', 'n', '10'), f('p', 'p', '0,5'), f('k', 'k', '3')], build: d => call('binompdf', d.n, d.p, d.k) },
      { name: 'Binomial P(a≤X≤b)', fields: [f('n', 'n', '10'), f('p', 'p', '0,5'), f('a', 'a (von)', '0'), f('b', 'b (bis)', '3')], build: d => call('binomcdf', d.n, d.p, d.a, d.b) },
      { name: 'Normal Dichte', fields: [f('x', 'x', '0'), f('m', 'μ', '0'), f('s', 'σ', '1')], build: d => call('normpdf', d.x, d.m, d.s) },
      { name: 'Normal P(a≤X≤b)', fields: [f('a', 'a (von)', '-1', '-∞ möglich'), f('b', 'b (bis)', '1', '∞ möglich'), f('m', 'μ', '0'), f('s', 'σ', '1')], build: d => call('normcdf', d.a, d.b, d.m, d.s) },
      { name: 'Inverse Normal', fields: [f('p', 'P(X≤x)', '0,95'), f('m', 'μ', '0'), f('s', 'σ', '1')], build: d => call('invnorm', d.p, d.m, d.s) }
    ]
  };

  for (const [view, tools] of Object.entries(TOOLS)) {
    const root = document.querySelector('#view-' + view);
    const chips = el('div', { class: 'chips' });
    const form = el('div', { class: 'tool-form' });
    const out = el('div', { class: 'tool-result' });
    root.append(chips, form, out);
    const values = new Map();
    let active = 0, ticket = 0;

    const select = i => {
      active = i; ticket++;
      const tool = tools[i];
      [...chips.children].forEach((c, j) => c.setAttribute('aria-pressed', i === j));
      form.textContent = ''; out.textContent = '';
      const inputs = tool.fields.map(field => {
        const id = view + '-' + i + '-' + field.key;
        const input = el('input', { id, type: 'text', class: 'math-input', placeholder: field.hint, autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false' });
        input.value = values.get(id) ?? field.value;
        input.addEventListener('input', () => values.set(id, input.value));
        form.append(el('div', { class: 'field' }, el('label', { for: id }, field.label), input));
        return [field.key, input];
      });
      const go = async () => {
        const data = Object.fromEntries(inputs.map(([k, input]) => [k, input.value.trim()]));
        const mine = ++ticket;
        out.textContent = '';
        const entry = await app.compute(tool.build(data));
        app.state.history.push(entry);
        app.save();
        app.renderHistory();
        if (mine !== ticket) return;
        const render = () => {
          out.textContent = '';
          const box = el('div', { class: 'card' });
          if (entry.result.ok) box.append(app.tex(entry.result.inputTex, 'math'));
          box.append(app.resultBody(entry), app.resultMeta(entry, render));
          out.append(box, el('div', { class: 'info' }, 'Befehl: ' + entry.input));
          out.scrollIntoView({ block: 'nearest' });
        };
        render();
      };
      const button = el('button', { class: 'primary', onclick: go }, 'Berechnen');
      form.append(button);
      form.onenter = go;
      app.applySettings();
    };
    form.addEventListener('enter', () => form.onenter());
    tools.forEach((t, i) => chips.append(el('button', { onclick: () => select(i) }, t.name)));
    select(active);
  }
})();
