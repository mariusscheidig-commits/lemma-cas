/* Numerik, unabhängig von nerdamer: Auswerten, Nullstellen, Ableitung, Integral, Grenzwert. */
(function (root) {
  'use strict';
  const CAS = root.CAS || (root.CAS = {});

  // ---------- Spezialfunktionen ----------
  function gammaLn(x) {
    const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    let y = x, t = x + 5.5, s = 1.000000000190015;
    t -= (x + 0.5) * Math.log(t);
    for (let j = 0; j < 6; j++) s += g[j] / ++y;
    return -t + Math.log(2.5066282746310005 * s / x);
  }
  function erf(x) {
    if (x === 0) return 0;
    const ax = Math.abs(x);
    if (ax < 2) {
      let term = ax, sum = ax;
      for (let n = 1; n < 80; n++) {
        term *= -ax * ax / n;
        const d = term / (2 * n + 1);
        sum += d;
        if (Math.abs(d) < 1e-18) break;
      }
      return Math.sign(x) * sum * 2 / Math.sqrt(Math.PI);
    }
    return Math.sign(x) * (1 - erfcLarge(ax));
  }
  function erfcLarge(x) { // Kettenbruch, x >= 2
    let f = 0;
    for (let n = 80; n > 0; n--) f = (n / 2) / (x + f);
    return Math.exp(-x * x) / Math.sqrt(Math.PI) / (x + f);
  }
  const erfc = x => (x >= 2 ? erfcLarge(x) : x <= -2 ? 2 - erfcLarge(-x) : 1 - erf(x));

  function realPow(b, e) {
    if (b >= 0 || Number.isInteger(e)) return Math.pow(b, e);
    for (let q = 3; q <= 99; q += 2) {
      const p = Math.round(e * q);
      if (Math.abs(e * q - p) < 1e-11) return (p % 2 ? -1 : 1) * Math.pow(-b, e);
    }
    return NaN;
  }
  function factorial(x) {
    if (x < 0 || !Number.isInteger(x)) return NaN;
    let r = 1;
    for (let i = 2; i <= x && r !== Infinity; i++) r *= i;
    return r;
  }

  const F1 = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
    ln: x => (x > 0 ? Math.log(x) : NaN), exp: Math.exp, sqrt: x => (x >= 0 ? Math.sqrt(x) : NaN), cbrt: Math.cbrt,
    abs: Math.abs, sign: Math.sign, floor: Math.floor, ceil: Math.ceil, erf,
    sec: x => 1 / Math.cos(x), csc: x => 1 / Math.sin(x), cot: x => Math.cos(x) / Math.sin(x)
  };

  /* Übersetzt einen Ausdruck in eine JS-Funktion env -> Zahl (NaN = nicht definiert). */
  function compile(n) {
    switch (n.k) {
      case 'num': { const v = Number(n.v); return () => v; }
      case 'sym': { const s = n.n; return env => (s in env ? env[s] : NaN); }
      case 'const': { const v = n.n === 'pi' ? Math.PI : n.n === 'e' ? Math.E : n.n === 'inf' ? Infinity : NaN; return () => v; }
      case 'neg': { const a = compile(n.a); return e => -a(e); }
      case '!': { const a = compile(n.a); return e => factorial(a(e)); }
      case '+': { const a = compile(n.a), b = compile(n.b); return e => a(e) + b(e); }
      case '-': { const a = compile(n.a), b = compile(n.b); return e => a(e) - b(e); }
      case '*': { const a = compile(n.a), b = compile(n.b); return e => a(e) * b(e); }
      case '/': { const a = compile(n.a), b = compile(n.b); return e => { const d = b(e); return d === 0 ? NaN : a(e) / d; }; }
      case '^': { const a = compile(n.a), b = compile(n.b); return e => realPow(a(e), b(e)); }
      case 'call': {
        const a = n.args.map(compile);
        if (F1[n.f] && a.length === 1) { const f = F1[n.f], g = a[0]; return e => f(g(e)); }
        const st = CAS.stats;
        switch (n.f) {
          case 'log': return a.length === 2
            ? e => F1.ln(a[0](e)) / F1.ln(a[1](e))
            : e => { const x = a[0](e); return x > 0 ? Math.log10(x) : NaN; };
          case 'root': return e => realPow(a[0](e), 1 / a[1](e));
          case 'round': return e => { const f = 10 ** (a[1] ? a[1](e) : 0); return Math.round(a[0](e) * f) / f; };
          case 'mod': return e => { const x = a[0](e), y = a[1](e); return y === 0 ? x : x - y * Math.floor(x / y); };
          case 'gcd': case 'lcm': return e => {
            let x = Math.abs(a[0](e)), y = Math.abs(a[1](e));
            if (!Number.isInteger(x) || !Number.isInteger(y)) return NaN;
            const p = x * y;
            while (y) [x, y] = [y, x % y];
            return n.f === 'gcd' ? x : (x ? p / x : 0);
          };
          case 'nCr': return e => st.nCr(a[0](e), a[1](e));
          case 'nPr': return e => st.nPr(a[0](e), a[1](e));
          case 'binompdf': return e => st.binomPdf(a[0](e), a[1](e), a[2](e));
          case 'binomcdf': return e => a.length > 3
            ? st.binomCdf(a[0](e), a[1](e), a[2](e), a[3](e))
            : st.binomCdf(a[0](e), a[1](e), 0, a[2](e));
          case 'normpdf': return e => st.normPdf(a[0](e), a[1] ? a[1](e) : 0, a[2] ? a[2](e) : 1);
          case 'normcdf': return e => st.normCdf(a[0](e), a[1](e), a[2] ? a[2](e) : 0, a[3] ? a[3](e) : 1);
          case 'invnorm': return e => st.invNorm(a[0](e), a[1] ? a[1](e) : 0, a[2] ? a[2](e) : 1);
        }
        return () => NaN;
      }
      default: return () => NaN;
    }
  }
  const evaluate = (ast, env = {}) => compile(ast)(env);

  // ---------- Ableitung ----------
  function derivative(f, x) {
    const h = 1e-3 * Math.max(1, Math.abs(x)) * 0.5;
    const d = k => (f(x + k) - f(x - k)) / (2 * k);
    // Richardson-Extrapolation mit Fehlerschätzung
    const t = [[d(h)]];
    let best = t[0][0], err = Infinity, step = h;
    for (let i = 1; i < 8; i++) {
      step /= 2;
      t[i] = [d(step)];
      for (let j = 1; j <= i; j++) {
        t[i][j] = t[i][j - 1] + (t[i][j - 1] - t[i - 1][j - 1]) / (4 ** j - 1);
        const e = Math.max(Math.abs(t[i][j] - t[i][j - 1]), Math.abs(t[i][j] - t[i - 1][j - 1]));
        if (e < err) { err = e; best = t[i][j]; }
      }
    }
    return { value: best, error: err };
  }

  // ---------- Nullstellen ----------
  function samplePoints(a, b, count) {
    const xs = [];
    if (a === undefined) {
      const T = Math.asinh(1e4);
      for (let i = 0; i <= count; i++) xs.push(Math.sinh(-T + 2 * T * i / count));
      for (let i = -200; i <= 200; i++) xs.push(i / 4); // ganze und Viertel-Stellen exakt treffen
      xs.sort((p, q) => p - q);
    } else {
      for (let i = 0; i <= count; i++) xs.push(i === count ? b : a + (b - a) * i / count);
    }
    return xs;
  }

  function bisect(f, lo, hi, flo) {
    for (let i = 0; i < 200; i++) {
      const m = lo + (hi - lo) / 2;
      if (m <= lo || m >= hi) break;
      const fm = f(m);
      if (fm === 0) return m;
      if (!isFinite(fm)) return NaN;
      if ((fm < 0) === (flo < 0)) { lo = m; flo = fm; } else hi = m;
    }
    return lo + (hi - lo) / 2;
  }
  function minimizeAbs(f, lo, hi) {
    const g = (Math.sqrt(5) - 1) / 2;
    let c = hi - g * (hi - lo), d = lo + g * (hi - lo), fc = Math.abs(f(c)), fd = Math.abs(f(d));
    for (let i = 0; i < 90; i++) {
      if (fc < fd) { hi = d; d = c; fd = fc; c = hi - g * (hi - lo); fc = Math.abs(f(c)); }
      else { lo = c; c = d; fc = fd; d = lo + g * (hi - lo); fd = Math.abs(f(d)); }
    }
    return (lo + hi) / 2;
  }

  /* Reelle Nullstellen; ohne Grenzen im Bereich [-10000; 10000]. Polstellen werden verworfen. */
  function roots(f, a, b, opts = {}) {
    const xs = samplePoints(a, b, opts.count || 8000);
    const ys = xs.map(f);
    const out = [];
    const add = r => {
      if (!isFinite(r)) return;
      if (Math.abs(r - Math.round(r * 1e9) / 1e9) < 1e-11) r = Math.round(r * 1e9) / 1e9;
      if (!out.some(q => Math.abs(q - r) <= 1e-6 * Math.max(1, Math.abs(r)))) out.push(r);
    };
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i], y = ys[i];
      if (y === 0) {
        // nur isolierte Nullstellen, keine Unterlauf-Plateaus
        const l = i > 0 ? ys[i - 1] : 1, r = i < xs.length - 1 ? ys[i + 1] : 1;
        if (l !== 0 && r !== 0) add(x);
        continue;
      }
      if (i === 0 || !isFinite(y)) continue;
      const py = ys[i - 1];
      if (isFinite(py) && py !== 0 && (py < 0) !== (y < 0)) {
        const r = bisect(f, xs[i - 1], x, py);
        const fr = Math.abs(f(r));
        if (fr <= 1e-6 * Math.max(1, Math.min(Math.abs(py), Math.abs(y)))) add(r);
      }
      // Berührstellen (doppelte Nullstellen)
      if (i < xs.length - 1 && isFinite(py) && isFinite(ys[i + 1])) {
        const ny = ys[i + 1];
        if (Math.abs(y) < Math.abs(py) && Math.abs(y) <= Math.abs(ny) && (py < 0) === (y < 0) && (ny < 0) === (y < 0)) {
          const r = minimizeAbs(f, xs[i - 1], xs[i + 1]);
          const fr = Math.abs(f(r));
          const around = Math.min(Math.abs(py), Math.abs(ny));
          if (fr <= 1e-9 && fr <= 1e-7 * around) add(r);
        }
      }
      // Nullstellen am Rand des Definitionsbereichs, z. B. sqrt(x-2)
      if (!isFinite(py)) edge(x, xs[i - 1]);
      if (i < xs.length - 1 && !isFinite(ys[i + 1])) edge(x, xs[i + 1]);
    }
    function edge(good, bad) {
      for (let k = 0; k < 100; k++) {
        const m = (good + bad) / 2;
        if (isFinite(f(m))) good = m; else bad = m;
      }
      if (Math.abs(f(good)) < 1e-6) add(Math.abs(good - Math.round(good)) < 1e-9 ? Math.round(good) : good);
    }
    return out.sort((p, q) => p - q);
  }

  // ---------- Integral (tanh-sinh, adaptiv unterteilt) ----------
  function tanhSinh(f, a, b) {
    const c = (a + b) / 2, d = (b - a) / 2;
    let h = 1, prev = null, value = 0, sum = 0;
    const term = t => {
      const u = Math.PI / 2 * Math.sinh(t);
      const ch = Math.cosh(u);
      const w = Math.PI / 2 * Math.cosh(t) / (ch * ch);
      const off = d * Math.exp(-Math.abs(u)) / ch; // Abstand vom Rand
      const x = t === 0 ? c : t > 0 ? b - off : a + off;
      if (x === a || x === b) return 0;
      const y = f(x);
      return isFinite(y) ? w * y : (w < 1e-10 ? 0 : NaN);
    };
    for (let level = 0; level <= 9; level++) {
      if (level === 0) { sum = term(0); for (let t = 1; t <= 4; t++) sum += term(t) + term(-t); }
      else for (let t = h; t <= 4; t += 2 * h) sum += term(t) + term(-t);
      value = d * h * sum;
      if (!isFinite(value)) return { value: NaN, error: Infinity };
      if (prev !== null) {
        const err = Math.abs(value - prev);
        if (level > 3 && err <= 1e-12 * Math.max(1, Math.abs(value))) return { value, error: err };
        if (level === 9) return { value, error: err };
      }
      prev = value;
      h /= 2;
    }
    return { value, error: Infinity };
  }

  function integrate(f, a, b) {
    if (a === b) return { value: 0, error: 0 };
    if (a > b) { const r = integrate(f, b, a); return { value: -r.value, error: r.error }; }
    if (!isFinite(a) || !isFinite(b)) {
      if (!isFinite(a) && !isFinite(b)) {
        const l = integrate(f, -Infinity, 0), r = integrate(f, 0, Infinity);
        return { value: l.value + r.value, error: l.error + r.error };
      }
      // x = a + t/(1-t)
      const g = isFinite(a)
        ? t => { const u = 1 - t; return f(a + t / u) / (u * u); }
        : t => { const u = 1 - t; return f(b - t / u) / (u * u); };
      return integrate(g, 0, 1);
    }
    let budget = 60;
    const rec = (lo, hi, depth) => {
      const r = tanhSinh(f, lo, hi);
      if (r.error <= 1e-10 * Math.max(1, Math.abs(r.value)) || depth >= 8 || budget <= 0) return r;
      budget--;
      const m = (lo + hi) / 2;
      const p = rec(lo, m, depth + 1), q = rec(m, hi, depth + 1);
      return { value: p.value + q.value, error: p.error + q.error };
    };
    return rec(a, b, 0);
  }

  // ---------- Grenzwert ----------
  /* Einseitiger Grenzwert. kind: 'value' | 'inf' | '-inf' | 'none' | 'undef' | 'unsure' */
  function sequenceLimit(xsFn, f) {
    const v = [];
    for (let k = 0; k < 34; k++) {
      const y = f(xsFn(k));
      if (!Number.isNaN(y)) v.push({ k, y });
    }
    if (v.length < 6) return { kind: 'undef' };
    const ys = v.map(p => p.y);
    // stabilstes Fenster suchen (bevor die Auslöschung einsetzt)
    let best = null;
    for (let i = 3; i < ys.length; i++) {
      const d1 = Math.abs(ys[i] - ys[i - 1]), d2 = Math.abs(ys[i - 1] - ys[i - 2]), d3 = Math.abs(ys[i - 2] - ys[i - 3]);
      if (![d1, d2, d3].every(isFinite)) continue;
      const rel = (d1 + d2) / Math.max(1, Math.abs(ys[i]));
      // Konvergenz: Differenzen nehmen ab
      if (d1 <= d2 * 1.05 + 1e-15 && d2 <= d3 * 1.05 + 1e-15 && (!best || rel < best.rel)) {
        let value = ys[i];
        const q = d2 > 0 ? d1 / d2 : 0;
        if (q > 0.01 && q < 0.95) value = ys[i] + (ys[i] - ys[i - 1]) * q / (1 - q); // Aitken
        best = { rel, value };
      }
    }
    if (best && best.rel < 2e-3) return { kind: 'value', value: best.value, error: best.rel };
    // bestimmte Divergenz
    const tail = ys.slice(-10);
    const grows = tail.every((y, i) => i === 0 || Math.abs(y) >= Math.abs(tail[i - 1]));
    const sameSign = tail.every(y => Math.sign(y) === Math.sign(tail[0]));
    const last = tail[tail.length - 1];
    if (grows && sameSign && (Math.abs(last) > 1e6 || last === Infinity || last === -Infinity)) return { kind: last > 0 ? 'inf' : '-inf' };
    // langsame Divergenz (z. B. Logarithmus): gleichbleibende Zuwächse
    const inc = tail.slice(1).map((y, i) => y - tail[i]);
    if (grows && sameSign && Math.abs(last) > 3 && inc.every(d => Math.abs(d) > 0.5 * Math.abs(inc[0]) && Math.sign(d) === Math.sign(inc[0])) && Math.abs(inc[0]) > 0.05) {
      return { kind: last > 0 ? 'inf' : '-inf' };
    }
    const spread = Math.max(...tail) - Math.min(...tail);
    if (spread > 0.5) return { kind: 'none' };
    return { kind: 'unsure' };
  }

  /* dir: 0 beidseitig, 1 von rechts, -1 von links */
  function limit(f, a, dir = 0) {
    if (a === Infinity) return sequenceLimit(k => 7 * Math.pow(2, k), f);
    if (a === -Infinity) return sequenceLimit(k => -7 * Math.pow(2, k), f);
    const scale = Math.max(1, Math.abs(a));
    const side = s => sequenceLimit(k => a + s * 0.3 * scale * Math.pow(0.5, k), f);
    if (dir) return side(dir);
    const l = side(-1), r = side(1);
    if (l.kind === 'undef') return r;
    if (r.kind === 'undef') return l;
    if (l.kind === 'value' && r.kind === 'value') {
      if (close(l.value, r.value, 1e-3)) return l.error < r.error ? l : r;
      return { kind: 'none', left: l, right: r };
    }
    if (l.kind === r.kind) return l;
    if (l.kind === 'unsure' || r.kind === 'unsure') return { kind: 'unsure', left: l, right: r };
    return { kind: 'none', left: l, right: r };
  }

  const close = (a, b, tol = 1e-8) => a === b || Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));

  Object.assign(CAS, { num: { gammaLn, erf, erfc, realPow, compile, evaluate, derivative, roots, integrate, limit, close } });
  if (typeof module !== 'undefined') module.exports = CAS;
})(typeof self !== 'undefined' ? self : globalThis);
