/* Besondere Punkte für den Graphen, rein numerisch. */
(function (root) {
  'use strict';
  const CAS = root.CAS || (root.CAS = {});

  function extrema(f, a, b, n = 1500) {
    const out = [];
    const h = (b - a) / n;
    let p = f(a), q = f(a + h);
    for (let i = 2; i <= n; i++) {
      const x = a + i * h, r = f(x);
      if (Number.isFinite(p) && Number.isFinite(q) && Number.isFinite(r)) {
        const max = q > p && q >= r, min = q < p && q <= r;
        if (max || min) {
          const s = max ? -1 : 1, g = (Math.sqrt(5) - 1) / 2;
          let lo = x - 2 * h, hi = x;
          for (let k = 0; k < 70; k++) {
            const c = hi - g * (hi - lo), d = lo + g * (hi - lo);
            if (s * f(c) < s * f(d)) hi = d; else lo = c;
          }
          const m = (lo + hi) / 2, y = f(m);
          // Polstellen aussortieren: der Wert muss nahe an den Nachbarn liegen
          const spread = Math.max(Math.abs(q - p), Math.abs(q - r));
          if (Number.isFinite(y) && Math.abs(y - q) <= 2 * spread + 1e-9 && spread > 1e-13 * Math.max(1, Math.abs(q))) {
            const rx = Math.abs(m - Math.round(m * 1e6) / 1e6) < 2e-7 ? Math.round(m * 1e6) / 1e6 : m;
            out.push({ type: max ? 'Hochpunkt' : 'Tiefpunkt', x: rx, y: f(rx) });
          }
        }
      }
      p = q; q = r;
    }
    return out;
  }

  /* asts: Funktionsterme in x (null = ausgeblendet) */
  function analyse(asts, a, b) {
    const fs = asts.map(t => { if (!t) return null; const c = CAS.num.compile(t); return x => c({ x }); });
    const points = [];
    const zeros = g => CAS.num.roots(g, a, b, { count: 1500 });
    fs.forEach((f, i) => {
      if (!f) return;
      const z = zeros(f);
      if (z.length <= 40) z.forEach(x => points.push({ type: 'Nullstelle', x, y: 0, f: i }));
      const e = extrema(f, a, b);
      if (e.length <= 40) e.forEach(p => points.push({ ...p, f: i }));
      for (let j = i + 1; j < fs.length; j++) {
        const g = fs[j];
        if (!g) continue;
        const s = zeros(x => f(x) - g(x));
        if (s.length <= 40) s.forEach(x => points.push({ type: 'Schnittpunkt', x, y: f(x), f: i, g: j }));
      }
    });
    return points;
  }

  CAS.graph = { analyse, extrema };
  if (typeof module !== 'undefined') module.exports = CAS;
})(typeof self !== 'undefined' ? self : globalThis);
