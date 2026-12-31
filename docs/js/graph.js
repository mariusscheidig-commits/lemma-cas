/* Funktionsgraph mit Touch-Bedienung, markierten Punkten, Fläche und Wertetabelle. */
(function () {
  'use strict';
  const CAS = window.CAS;
  const { app } = CAS;
  const { el } = app;
  const G = app.state.graph;
  const MAX = 6;

  const client = new CAS.WorkerClient('js/worker.js');
  const root = document.querySelector('#view-graph');
  const canvas = el('canvas', { id: 'graph-canvas', role: 'img', 'aria-label': 'Funktionsgraph' });
  const readout = el('div', { id: 'readout', hidden: true, 'aria-live': 'polite' });
  const panel = el('div', { id: 'graph-panel' });
  const ctx = canvas.getContext('2d');

  let tab = 'functions';
  let compiled = [], errors = [], points = [], area = null, trace = null, showPoints = true;
  let view = G.view || null; // { cx, cy, scale } – scale = Pixel pro Einheit
  let W = 0, H = 0;

  const btn = (label, onclick, attrs = {}) => el('button', { onclick, ...attrs }, label);
  const tabButtons = {
    functions: btn('Funktionen', () => setTab('functions')),
    area: btn('Fläche', () => setTab('area')),
    table: btn('Tabelle', () => setTab('table'))
  };
  const pointsButton = btn('Punkte', () => { showPoints = !showPoints; pointsButton.setAttribute('aria-pressed', showPoints); draw(); }, { 'aria-pressed': true });
  root.append(
    el('div', { id: 'graph-top' }, tabButtons.functions, tabButtons.area, tabButtons.table, pointsButton,
      btn('＋', () => zoom(1.4), { 'aria-label': 'Vergrößern' }), btn('－', () => zoom(1 / 1.4), { 'aria-label': 'Verkleinern' }),
      btn('⌂', () => { view = null; trace = null; resize(); changed(); }, { 'aria-label': 'Standardansicht' })),
    el('div', { id: 'graph-body' }, el('div', { id: 'graph-wrap' }, canvas, readout), panel));

  const colors = () => { const s = getComputedStyle(document.documentElement); const c = n => s.getPropertyValue(n).trim(); return { f: [1, 2, 3, 4, 5, 6].map(i => c('--c' + i)), ink: c('--ink'), muted: c('--muted'), line: c('--line'), panel: c('--panel') }; };
  const num = (v, d = 5) => CAS.fmt(Math.abs(v) < 1e-9 ? 0 : v, d);
  const toPx = (x, y) => [W / 2 + (x - view.cx) * view.scale, H / 2 - (y - view.cy) * view.scale];
  const toX = px => view.cx + (px - W / 2) / view.scale;
  const toY = py => view.cy - (py - H / 2) / view.scale;
  const value = (i, x) => (compiled[i] ? compiled[i]({ x }) : NaN);

  // ---------- Daten ----------
  let version = 0, timer = null;
  function changed(delay = 250) {
    clearTimeout(timer);
    timer = setTimeout(refresh, delay);
  }
  async function refresh() {
    if (!W) return;
    const mine = ++version;
    const margin = (toX(W) - toX(0)) * 0.25;
    const result = await client.call('graph', {
      sources: G.functions.map(f => (f.on && f.src.trim() ? f.src : null)),
      context: { deg: app.state.settings.deg, vars: app.state.vars, funcs: app.state.funcs },
      from: toX(0) - margin, to: toX(W) + margin
    });
    if (mine !== version) return;
    if (!result.ok) { errors = G.functions.map(() => result.error); points = []; }
    else {
      compiled = result.functions.map(f => (f.ast ? CAS.num.compile(f.ast) : null));
      errors = result.functions.map(f => f.error || null);
      points = result.points;
    }
    showErrors();
    if (tab === 'table') renderTable();
    draw();
  }

  // ---------- Zeichnen ----------
  function niceStep(min) {
    const p = 10 ** Math.floor(Math.log10(min));
    return [1, 2, 5, 10].map(m => m * p).find(s => s >= min);
  }
  let frame = 0;
  function draw() { if (!frame) frame = requestAnimationFrame(paint); }
  function paint() {
    frame = 0;
    if (!W || !view) return;
    const c = colors();
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.lineWidth = 1;
    ctx.font = '12px -apple-system, system-ui, sans-serif';

    const step = niceStep(64 / view.scale);
    const [ox, oy] = toPx(0, 0);
    const axisY = Math.min(Math.max(oy, 2), H - 16), axisX = Math.min(Math.max(ox, 4), W - 34);
    ctx.strokeStyle = c.line; ctx.fillStyle = c.muted; ctx.beginPath();
    for (let x = Math.ceil(toX(0) / step) * step; x <= toX(W); x += step) { const px = toPx(x, 0)[0]; ctx.moveTo(px, 0); ctx.lineTo(px, H); }
    for (let y = Math.ceil(toY(H) / step) * step; y <= toY(0); y += step) { const py = toPx(0, y)[1]; ctx.moveTo(0, py); ctx.lineTo(W, py); }
    ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (let x = Math.ceil(toX(0) / step) * step; x <= toX(W); x += step) if (Math.abs(x) > step / 2) ctx.fillText(num(Number(x.toPrecision(12))), toPx(x, 0)[0], axisY + 3);
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (let y = Math.ceil(toY(H) / step) * step; y <= toY(0); y += step) if (Math.abs(y) > step / 2) ctx.fillText(num(Number(y.toPrecision(12))), axisX + 4, toPx(0, y)[1]);
    ctx.strokeStyle = c.muted; ctx.beginPath();
    ctx.moveTo(0, oy); ctx.lineTo(W, oy); ctx.moveTo(ox, 0); ctx.lineTo(ox, H); ctx.stroke();

    // Fläche
    if (area && compiled[area.i]) {
      const lo = Math.max(area.a, toX(0)), hi = Math.min(area.b, toX(W));
      ctx.fillStyle = c.f[area.i]; ctx.globalAlpha = 0.25;
      for (let px = toPx(lo, 0)[0]; px < toPx(hi, 0)[0]; px++) {
        const y = value(area.i, toX(px + 0.5));
        if (!Number.isFinite(y)) continue;
        const py = Math.min(Math.max(toPx(0, y)[1], -10), H + 10);
        ctx.fillRect(px, Math.min(py, oy), Math.min(1, toPx(hi, 0)[0] - px), Math.abs(py - oy));
      }
      ctx.globalAlpha = 1;
    }

    // Funktionen
    ctx.lineWidth = 2.2; ctx.lineJoin = 'round';
    compiled.forEach((f, i) => {
      if (!f || !G.functions[i] || !G.functions[i].on) return;
      ctx.strokeStyle = c.f[i]; ctx.beginPath();
      let pen = false, prevY = NaN;
      for (let px = 0; px <= W; px += 0.5) {
        const y = value(i, toX(px));
        if (!Number.isFinite(y)) { pen = false; continue; }
        const py = H / 2 - (y - view.cy) * view.scale;
        // Sprung oder Polstelle nicht verbinden
        if (pen && Math.abs(py - prevY) > H / 4) {
          const mid = value(i, toX(px - 0.25)), my = H / 2 - (mid - view.cy) * view.scale;
          if (!Number.isFinite(mid) || my < Math.min(py, prevY) || my > Math.max(py, prevY) || Math.abs(py - prevY) > H) pen = false;
        }
        const clamped = Math.min(Math.max(py, -H), 2 * H);
        if (pen) ctx.lineTo(px, clamped); else ctx.moveTo(px, clamped);
        pen = true; prevY = py;
      }
      ctx.stroke();
    });

    if (showPoints) {
      points.forEach(p => {
        const [px, py] = toPx(p.x, p.y);
        ctx.beginPath(); ctx.arc(px, py, 5, 0, 2 * Math.PI);
        ctx.fillStyle = c.panel; ctx.fill();
        ctx.strokeStyle = p.type === 'Schnittpunkt' ? c.ink : c.f[p.f]; ctx.lineWidth = 2.5; ctx.stroke();
      });
    }
    if (trace) {
      const y = trace.point ? trace.point.y : value(trace.i, trace.x);
      if (Number.isFinite(y)) {
        const [px, py] = toPx(trace.x, y);
        ctx.strokeStyle = c.muted; ctx.lineWidth = 1; ctx.setLineDash([4, 4]); ctx.beginPath();
        ctx.moveTo(px, oy); ctx.lineTo(px, py); ctx.lineTo(ox, py); ctx.stroke(); ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(px, py, 6, 0, 2 * Math.PI); ctx.fillStyle = c.ink; ctx.fill();
        const name = trace.point ? trace.point.type + ' ' : 'f' + (trace.i + 1) + ': ';
        readout.textContent = name + '(' + num(trace.x, 6) + ' | ' + num(y, 6) + ')';
        readout.hidden = false;
      } else readout.hidden = true;
    } else readout.hidden = true;
  }

  // ---------- Gesten ----------
  function resize() {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    W = r.width; H = r.height;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    if (!view) view = { cx: 0, cy: 0, scale: Math.max(20, Math.min(W / 14, H / 11)) };
    draw();
  }
  new ResizeObserver(() => { resize(); changed(); }).observe(canvas);

  function zoom(factor, px = W / 2, py = H / 2) {
    const x = toX(px), y = toY(py);
    view.scale = Math.min(1e6, Math.max(0.05, view.scale * factor));
    view.cx = x - (px - W / 2) / view.scale;
    view.cy = y + (py - H / 2) / view.scale;
    G.view = view; app.save(); draw(); changed();
  }
  const pointers = new Map();
  let moved = 0;
  const pos = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    if (!pointers.size) moved = 0; else moved = 99;
    pointers.set(e.pointerId, pos(e));
  });
  canvas.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    const before = [...pointers.values()];
    const old = pointers.get(e.pointerId), now = pos(e);
    pointers.set(e.pointerId, now);
    const after = [...pointers.values()];
    if (after.length === 1) {
      moved += Math.hypot(now[0] - old[0], now[1] - old[1]);
      if (moved < 6) return;
      view.cx -= (now[0] - old[0]) / view.scale;
      view.cy += (now[1] - old[1]) / view.scale;
      draw();
    } else {
      const mid = p => [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2];
      const dist = p => Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) || 1;
      const m0 = mid(before), m1 = mid(after);
      view.cx -= (m1[0] - m0[0]) / view.scale;
      view.cy += (m1[1] - m0[1]) / view.scale;
      zoom(dist(after) / dist(before), m1[0], m1[1]);
    }
  });
  const release = e => {
    if (!pointers.delete(e.pointerId) || pointers.size) return;
    if (e.type === 'pointerup' && moved < 6) readPoint(...pos(e));
    else { G.view = view; app.save(); changed(); }
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0015), ...pos(e)); }, { passive: false });

  function readPoint(px, py) {
    let best = null;
    if (showPoints) for (const p of points) {
      const [a, b] = toPx(p.x, p.y);
      const d = Math.hypot(a - px, b - py);
      if (d < 22 && (!best || d < best.d)) best = { d, x: p.x, i: p.f, point: p };
    }
    if (!best) {
      compiled.forEach((f, i) => {
        if (!f) return;
        const y = value(i, toX(px));
        if (!Number.isFinite(y)) return;
        const d = Math.abs(toPx(0, y)[1] - py);
        if (!best || d < best.d) best = { d, x: toX(px), i };
      });
    }
    trace = best;
    draw();
  }

  // ---------- Seitenleiste ----------
  const input = (cls, val, attrs = {}) => {
    const i = el('input', { type: 'text', class: 'math-input ' + cls, autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false', ...attrs });
    i.value = val;
    return i;
  };
  function setTab(name) {
    tab = name;
    Object.entries(tabButtons).forEach(([k, b]) => b.setAttribute('aria-pressed', k === name));
    panel.textContent = '';
    if (name === 'functions') renderFunctions();
    else if (name === 'area') renderArea();
    else renderTable(true);
    app.applySettings();
  }
  function renderFunctions() {
    const c = colors();
    G.functions.forEach((fn, i) => {
      const toggle = btn('f' + (i + 1), () => { fn.on = !fn.on; trace = null; app.save(); setTab('functions'); changed(0); }, {
        class: 'swatch', 'aria-pressed': fn.on, 'aria-label': 'f' + (i + 1) + (fn.on ? ' ausblenden' : ' einblenden') });
      toggle.style.background = fn.on ? c.f[i] : 'transparent';
      toggle.style.borderColor = c.f[i];
      if (!fn.on) toggle.style.color = c.f[i];
      const field = input('', fn.src, { 'aria-label': 'Funktion f' + (i + 1), placeholder: 'z. B. sin(x)' });
      field.addEventListener('input', () => { fn.src = field.value; trace = null; area = null; app.save(); changed(500); });
      const remove = btn('✕', () => { G.functions.splice(i, 1); compiled = []; points = []; area = null; trace = null; app.save(); setTab('functions'); changed(0); }, { 'aria-label': 'f' + (i + 1) + ' löschen' });
      panel.append(el('div', { class: 'fn-row' }, toggle, field, remove), el('div', { class: 'fn-error', 'data-fn': i, hidden: true }));
    });
    if (G.functions.length < MAX) panel.append(btn('＋ Funktion', () => { G.functions.push({ src: '', on: true }); setTab('functions'); }));
    showErrors();
  }
  function showErrors() {
    panel.querySelectorAll('.fn-error').forEach(d => {
      const e = errors[d.dataset.fn];
      d.hidden = !e; d.textContent = e || '';
    });
  }

  const areaState = { i: 0, a: '-2', b: '2' };
  function renderArea() {
    const select = el('select', { 'aria-label': 'Funktion' });
    G.functions.forEach((f, i) => { if (f.src.trim()) select.append(el('option', { value: i }, 'f' + (i + 1) + ' = ' + f.src)); });
    if ([...select.options].some(o => +o.value === areaState.i)) select.value = areaState.i;
    const a = input('', areaState.a, { 'aria-label': 'Untere Grenze' }), b = input('', areaState.b, { 'aria-label': 'Obere Grenze' });
    const out = el('div');
    const go = async () => {
      if (!select.options.length) return;
      Object.assign(areaState, { i: +select.value, a: a.value, b: b.value });
      const src = G.functions[areaState.i].src.replace(/^\s*y\s*=/, '');
      const context = { deg: app.state.settings.deg, vars: app.state.vars, funcs: app.state.funcs };
      out.textContent = 'Rechnet …';
      const [integral, flaeche] = [await client.call('run', { input: 'integral(' + src + '; x; ' + a.value + '; ' + b.value + ')', context }),
        await client.call('run', { input: 'flaeche(' + src + '; x; ' + a.value + '; ' + b.value + ')', context })];
      out.textContent = '';
      let lo, hi;
      try {
        const bound = s => CAS.num.evaluate(CAS.parse(s));
        [lo, hi] = [bound(a.value), bound(b.value)].sort((p, q) => p - q);
      } catch { lo = NaN; }
      area = Number.isFinite(lo) && Number.isFinite(hi) && flaeche.ok ? { i: areaState.i, a: lo, b: hi } : null;
      for (const [title, r] of [['Integral', integral], ['Flächeninhalt', flaeche]]) {
        const entry = { input: title, result: r, deg: context.deg };
        const box = el('div', { class: 'card' });
        const render = () => { box.textContent = ''; box.append(el('strong', {}, title), app.resultBody(entry), app.resultMeta(entry, render)); };
        render();
        out.append(box);
      }
      draw();
    };
    panel.append(el('div', { class: 'row' }, select), el('div', { class: 'row' }, 'von', a, 'bis', b),
      el('div', { class: 'row' }, btn('Fläche einfärben', go, { class: 'primary' }), btn('Entfernen', () => { area = null; out.textContent = ''; draw(); })), out);
    panel.onenter = go;
  }

  const table = { start: '-5', step: '1', rows: 21 };
  let tableBody = null;
  function renderTable(build) {
    if (build || !tableBody || !tableBody.isConnected) {
      panel.textContent = '';
      const start = input('', table.start, { 'aria-label': 'Startwert' }), step = input('', table.step, { 'aria-label': 'Schrittweite' });
      start.addEventListener('input', () => { table.start = start.value; renderTable(); });
      step.addEventListener('input', () => { table.step = step.value; renderTable(); });
      tableBody = el('div');
      panel.append(el('div', { class: 'row' }, 'ab x =', start, 'Schritt', step), tableBody,
        btn('Mehr Zeilen', () => { table.rows += 20; renderTable(); }));
      panel.onenter = () => renderTable();
    }
    tableBody.textContent = '';
    let x0, dx;
    try { x0 = CAS.num.evaluate(CAS.parse(table.start)); dx = CAS.num.evaluate(CAS.parse(table.step)); } catch { x0 = NaN; }
    if (!Number.isFinite(x0) || !Number.isFinite(dx) || dx === 0) { tableBody.append(el('div', { class: 'error' }, 'Bitte Startwert und Schrittweite (nicht 0) als Zahl eingeben.')); return; }
    const active = G.functions.map((f, i) => i).filter(i => compiled[i] && G.functions[i].on);
    const head = el('tr', {}, el('th', {}, 'x'), ...active.map(i => el('th', {}, 'f' + (i + 1) + '(x)')));
    const t = el('table', {}, head);
    for (let k = 0; k < Math.min(table.rows, 500); k++) {
      const x = Number((x0 + k * dx).toPrecision(12));
      t.append(el('tr', {}, el('td', {}, num(x, 8)), ...active.map(i => { const y = value(i, x); return el('td', {}, Number.isFinite(y) ? num(y, 7) : '—'); })));
    }
    tableBody.append(t);
  }
  panel.addEventListener('enter', () => { if (tab === 'functions') changed(0); else panel.onenter(); });

  setTab('functions');
  app.onShow(name => { if (name === 'graph') requestAnimationFrame(() => { resize(); changed(0); if (tab !== 'area') setTab(tab); }); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { app.applySettings(); draw(); if (tab === 'functions') setTab(tab); });
})();
