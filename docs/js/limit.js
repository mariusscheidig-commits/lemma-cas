/* Grenzwert-Gegenprobe mit 60 Stellen (decimal.js), damit keine Auslöschung das Ergebnis verfälscht. */
(function (root) {
  'use strict';
  const CAS = root.CAS || (root.CAS = {});
  const Decimal = root.Decimal || (typeof require === 'function' ? require('../vendor/decimal/decimal.js') : null);
  const D = Decimal.clone({ precision: 60, toExpPos: 40, toExpNeg: -40 });
  const PI = D.acos(-1);

  const UNARY = {
    sin: x => x.sin(), cos: x => x.cos(), tan: x => x.tan(), asin: x => x.asin(), acos: x => x.acos(), atan: x => x.atan(),
    sinh: x => x.sinh(), cosh: x => x.cosh(), tanh: x => x.tanh(), asinh: x => x.asinh(), acosh: x => x.acosh(), atanh: x => x.atanh(),
    ln: x => (x.gt(0) ? x.ln() : new D(NaN)), exp: x => x.exp(), sqrt: x => x.sqrt(), cbrt: x => x.cbrt(), abs: x => x.abs(),
    sign: x => new D(x.isZero() ? 0 : x.isNeg() ? -1 : 1), floor: x => x.floor(), ceil: x => x.ceil(),
    sec: x => new D(1).div(x.cos()), csc: x => new D(1).div(x.sin()), cot: x => x.cos().div(x.sin())
  };

  function pow(b, e) {
    if (b.gte(0) || e.isInteger()) return b.pow(e);
    for (let q = 3; q <= 99; q += 2) {
      const p = e.times(q);
      if (p.minus(p.round()).abs().lt('1e-40')) {
        const r = b.neg().pow(e);
        return p.round().mod(2).isZero() ? r : r.neg();
      }
    }
    return new D(NaN);
  }

  /* null, wenn der Ausdruck eine nicht unterstützte Funktion enthält */
  function compile(n) {
    switch (n.k) {
      case 'num': { const v = new D(n.v); return () => v; }
      case 'sym': { const s = n.n; return x => (x.d !== undefined ? x : x[s]); } // Zahl oder Umgebung {name: Zahl}
      case 'const': {
        const v = n.n === 'pi' ? PI : n.n === 'e' ? new D(1).exp() : n.n === 'inf' ? new D(Infinity) : new D(NaN);
        return () => v;
      }
      case 'neg': { const a = compile(n.a); return a && (x => a(x).neg()); }
      case '+': case '-': case '*': case '/': case '^': {
        const a = compile(n.a), b = compile(n.b);
        if (!a || !b) return null;
        if (n.k === '+') return x => a(x).plus(b(x));
        if (n.k === '-') return x => a(x).minus(b(x));
        if (n.k === '*') return x => a(x).times(b(x));
        if (n.k === '/') return x => { const d = b(x); return d.isZero() ? new D(NaN) : a(x).div(d); };
        return x => {
          const base = a(x), ex = b(x);
          // riesige Potenzen abfangen, ohne Werte nahe 1 (wie (1+1/x)^x) zu verfälschen
          if (ex.abs().gt(1e6) && !base.isZero()) {
            const size = ex.toNumber() * Math.log10(Math.abs(base.toNumber()));
            if (Math.abs(size) > 1e9 && (base.gt(0) || ex.isInteger())) return new D(size < 0 ? 0 : Infinity);
          }
          return pow(base, ex);
        };
      }
      case 'call': {
        const a = n.args.map(compile);
        if (a.some(f => !f)) return null;
        if (n.f === 'log') {
          return x => { const u = a[0](x); return u.gt(0) ? u.ln().div(a[1] ? a[1](x).ln() : new D(10).ln()) : new D(NaN); };
        }
        if (n.f === 'root') return x => pow(a[0](x), new D(1).div(a[1](x)));
        const f = UNARY[n.f];
        if (!f || a.length !== 1) return null;
        const huge = ['exp', 'sinh', 'cosh'].includes(n.f);
        return x => {
          const u = a[0](x);
          if (huge && u.abs().gt(1e9)) return new D(n.f === 'exp' && u.isNeg() ? 0 : u.isNeg() && n.f === 'sinh' ? -Infinity : Infinity);
          return f(u);
        };
      }
      default: return null;
    }
  }

  /* kind: 'value' | 'inf' | '-inf' | 'none' | 'undef' | 'slow' | 'unsure' */
  function classify(ys) {
    if (ys.length < 6) return { kind: 'undef' };
    const tail = ys.slice(-7);
    const last = tail[tail.length - 1], prev = tail[tail.length - 2];
    const nums = tail.map(y => y.toNumber());
    if (tail.every(y => !y.isFinite())) return { kind: nums[6] > 0 ? 'inf' : '-inf' };
    const sameSign = nums.every(y => Math.sign(y) === Math.sign(nums[nums.length - 1]));
    const growing = nums.every((y, i) => i === 0 || Math.abs(y) >= Math.abs(nums[i - 1]));
    if (!last.isFinite()) return sameSign && growing ? { kind: nums[nums.length - 1] > 0 ? 'inf' : '-inf' } : { kind: 'unsure' };
    const d = [];
    for (let i = 1; i < tail.length; i++) d.push(tail[i].minus(tail[i - 1]).abs().toNumber());
    const d1 = d[d.length - 1], d2 = d[d.length - 2], d3 = d[d.length - 3];
    const size = Math.max(1, Math.abs(nums[nums.length - 1]));
    if ((d1 < 1e-7 * size && d2 < 1e-6 * size) || (d1 < 1e-3 * size && d1 <= 0.5 * d2 && d2 <= 0.5 * d3)) {
      let value = last;
      const q = d2 > 0 ? d1 / d2 : 0;
      if (q > 0 && q < 0.9) value = last.plus(last.minus(prev).times(q / (1 - q)));
      let v = value.toNumber();
      if (Math.abs(v) < 1e-7) v = 0;
      return { kind: 'value', value: v, error: Math.max(d1 / size, 1e-15), ys: nums };
    }
    if (growing && sameSign) {
      const steady = d.every(x => x > 0.4 * d[0]) && d[0] > 0.01;
      if (Math.abs(nums[nums.length - 1]) > 1e5 || steady) return { kind: nums[nums.length - 1] > 0 ? 'inf' : '-inf' };
    }
    if (d1 <= d2 && d2 <= d3 && d1 < 0.1 * size) return { kind: 'slow', value: last.toNumber(), error: d1 / size, ys: nums };
    if (Math.max(...nums) - Math.min(...nums) > 0.3) return { kind: 'none' };
    return { kind: 'unsure', ys: nums };
  }

  /* ast in der Variablen, a: AST der Stelle, dir: 0 beidseitig, 1 rechts, -1 links. null = nicht unterstützt */
  function limit(ast, aAst, dir = 0) {
    const f = compile(ast), af = compile(aAst);
    if (!f || !af) return null;
    const a = af(new D(0));
    const sample = at => {
      const ys = [];
      for (let k = 1; k <= 14; k++) {
        try {
          const y = f(at(k));
          if (!y.isNaN()) ys.push(y);
        } catch { /* außerhalb des Rechenbereichs */ }
      }
      return classify(ys);
    };
    if (!a.isFinite()) {
      const s = a.isNeg() ? -1 : 1;
      return sample(k => new D(10).pow(k).times('1.2345').times(s));
    }
    const side = s => sample(k => a.plus(new D(10).pow(-k).times('0.7131').times(s)));
    if (dir) return side(dir);
    const l = side(-1), r = side(1);
    if (l.kind === 'undef') return r;
    if (r.kind === 'undef') return l;
    if (l.kind === 'value' && r.kind === 'value') {
      return Math.abs(l.value - r.value) <= 1e-4 * Math.max(1, Math.abs(l.value)) ? (l.error < r.error ? l : r) : { kind: 'none', left: l, right: r };
    }
    if (l.kind === r.kind) return l;
    if ([l.kind, r.kind].some(k => k === 'unsure' || k === 'slow')) return { kind: 'unsure', left: l, right: r };
    return { kind: 'none', left: l, right: r };
  }

  CAS.hi = { D, compile };
  CAS.hiLimit = limit;
  if (typeof module !== 'undefined') module.exports = CAS;
})(typeof self !== 'undefined' ? self : globalThis);
