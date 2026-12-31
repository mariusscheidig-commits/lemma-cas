/* Bringt Ausgaben des Rechenkerns in eine lesbare Form. */
(function (root) {
  'use strict';
  const CAS = root.CAS || (root.CAS = {});
  const { N, symbols } = CAS;

  const gcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a || 1n; };
  const isInt = n => n.k === 'num' && /^\d+$/.test(n.v);
  /* Zahlwert eines konstanten Exponenten wie -1, 1/2, -(3/2) */
  function ratio(n) {
    if (isInt(n)) return [BigInt(n.v), 1n];
    if (n.k === 'neg') { const r = ratio(n.a); return r && [-r[0], r[1]]; }
    if (n.k === '/') { const a = ratio(n.a), b = ratio(n.b); return a && b && b[0] !== 0n ? norm(a[0] * b[1], a[1] * b[0]) : null; }
    return null;
  }
  const norm = (p, q) => { if (q < 0n) { p = -p; q = -q; } const g = gcd(p, q); return [p / g, q / g]; };
  const ratNode = ([p, q]) => {
    const a = N.num((p < 0n ? -p : p).toString());
    const r = q === 1n ? a : N.div(a, N.num(q.toString()));
    return p < 0n ? N.neg(r) : r;
  };

  function collect(n, inv, acc) {
    if (n.k === '*') { collect(n.a, inv, acc); collect(n.b, inv, acc); return; }
    if (n.k === '/') { collect(n.a, inv, acc); collect(n.b, !inv, acc); return; }
    if (n.k === 'neg') { acc.sign = -acc.sign; collect(n.a, inv, acc); return; }
    if (n.k === 'num') {
      if (/^\d+$/.test(n.v)) { if (inv) acc.q *= BigInt(n.v); else acc.p *= BigInt(n.v); return; }
      const v = n.v.includes('.') ? n.v.replace(/0+$/, '').replace(/\.$/, '') : n.v;
      if (/^\d+$/.test(v)) return collect(N.num(v), inv, acc);
      acc.dec.push({ node: N.num(v), inv }); return;
    }
    if (n.k === '^') {
      const e = ratio(n.b);
      let base = n.a;
      // e^(ln u) = u
      if (base.k === 'const' && base.n === 'e' && n.b.k === 'call' && n.b.f === 'ln') return collect(n.b.args[0], inv, acc);
      // e^(-x) bleibt als Potenz stehen und wandert nicht in den Nenner
      if (!e && base.k === 'const' && base.n === 'e') {
        (inv ? acc.den : acc.num).push(N.pow(base, tidy(n.b, acc.ctx)));
        return;
      }
      if (e) {
        let [p, q] = e;
        if (p < 0n) { inv = !inv; p = -p; }
        let node;
        if (p === 1n && q === 1n) return collect(base, inv, acc);
        if (q === 1n) node = N.pow(tidy(base, acc.ctx), N.num(p.toString()));
        else if (p === 1n && q === 2n) node = N.call('sqrt', tidy(base, acc.ctx));
        else if (p === 1n) node = N.call('root', tidy(base, acc.ctx), N.num(q.toString()));
        else node = N.pow(tidy(base, acc.ctx), ratNode([p, q]));
        (inv ? acc.den : acc.num).push(node);
        return;
      }
      let ex = tidy(n.b, acc.ctx);
      if (ex.k === 'neg') { inv = !inv; ex = ex.a; }
      (inv ? acc.den : acc.num).push(N.pow(tidy(base, acc.ctx), ex));
      return;
    }
    const t = tidy(n, acc.ctx);
    if (t.k === 'neg') { acc.sign = -acc.sign; (inv ? acc.den : acc.num).push(t.a); return; }
    (inv ? acc.den : acc.num).push(t);
  }

  function rank(f) {
    if (f.k === 'const') return f.n === 'pi' ? 1 : f.n === 'i' ? 5 : 7.5;
    if (f.k === 'sym') return 2;
    if (f.k === '^') {
      if (symbols(f.b).size) return 7;
      return f.a.k === 'sym' ? 2 : f.a.k === 'call' ? 6 : f.a.k === 'const' ? 1 : 4;
    }
    if (f.k === 'call') return f.f === 'sqrt' || f.f === 'root' ? 3 : 6;
    return 4;
  }
  const key = f => (f.k === 'sym' ? f.n : f.k === '^' && f.a.k === 'sym' ? f.a.n : '');
  const order = list => list.map((f, i) => [f, i]).sort((a, b) =>
    rank(a[0]) - rank(b[0]) || key(a[0]).localeCompare(key(b[0])) || a[1] - b[1]).map(x => x[0]);
  const product = list => list.reduce((a, b) => N.mul(a, b));

  function factors(n, ctx) {
    const acc = { sign: 1, p: 1n, q: 1n, num: [], den: [], dec: [], ctx };
    collect(n, false, acc);
    return acc;
  }

  function build(acc) {
    if (acc.p === 0n) return { neg: false, node: N.num('0'), degree: 0 };
    const g = gcd(acc.p, acc.q);
    const p = acc.p / g, q = acc.q / g;
    let num = order(acc.num);
    const den = order(acc.den);
    for (const d of acc.dec) (d.inv ? den : num).unshift(d.node);
    if (p !== 1n || !num.length) num = [N.num(p.toString()), ...num];
    if (q !== 1n) den.unshift(N.num(q.toString()));
    let node = product(num);
    if (den.length) node = N.div(node, product(den));
    let degree = 0;
    const deg = f => {
      if (f.k === 'sym') return 1;
      if (f.k === '^' && f.a.k === 'sym') { const r = ratio(f.b); return r ? Number(r[0]) / Number(r[1]) : 0; }
      return 0;
    };
    acc.num.forEach(f => { degree += deg(f); });
    acc.den.forEach(f => { degree -= deg(f); });
    const constant = !symbols(node).size;
    return { neg: acc.sign < 0, node, degree: constant ? -1000 : degree };
  }

  function terms(n, sign, out) {
    if (n.k === '+') { terms(n.a, sign, out); terms(n.b, sign, out); }
    else if (n.k === '-') { terms(n.a, sign, out); terms(n.b, -sign, out); }
    else if (n.k === 'neg') terms(n.a, -sign, out);
    else out.push({ n, sign });
  }

  const isPolyTerm = node => {
    let ok = true;
    CAS.walk(node, m => { if (m.k === 'call' && m.f !== 'sqrt') ok = false; if (m.k === '^' && symbols(m.b).size) ok = false; });
    return ok;
  };

  /* In Grad: sin(x*pi/180) wieder als sin(x) zeigen */
  function undegree(arg, ctx) {
    const list = [];
    terms(arg, 1, list);
    const parts = list.map(t => ({ t, acc: factors(t.n, { ...ctx, deg: false }) }));
    if (!parts.every(({ acc }) => acc.num.some(f => f.k === 'const' && f.n === 'pi'))) return arg;
    let out = null;
    for (const { t, acc } of parts) {
      acc.num.splice(acc.num.findIndex(f => f.k === 'const' && f.n === 'pi'), 1);
      acc.p *= 180n;
      const b = build(acc);
      const neg = b.neg !== (t.sign < 0);
      out = out === null ? (neg ? N.neg(b.node) : b.node) : (neg ? N.sub(out, b.node) : N.add(out, b.node));
    }
    return out;
  }

  function tidy(n, ctx) {
    switch (n.k) {
      case 'num': return n.v.includes('.') ? N.num(n.v.replace(/0+$/, '').replace(/\.$/, '')) : n;
      case 'sym': case 'const': return n;
      case '=': return N.eq(tidy(n.a, ctx), tidy(n.b, ctx));
      case 'list': return N.list(n.items.map(x => tidy(x, ctx)));
      case '!': return { k: '!', a: tidy(n.a, ctx) };
      case 'call': {
        if (n.f === 'cbrt') return N.call('root', tidy(n.args[0], ctx), N.num('3'));
        let args = n.args.map(x => tidy(x, ctx));
        if (ctx.deg && ['sin', 'cos', 'tan'].includes(n.f)) args = [tidy(undegree(args[0], ctx), { deg: false })];
        return { ...n, args };
      }
      case '+': case '-': {
        const list = [];
        terms(n, 1, list);
        const built = [];
        for (const t of list) {
          const b = build(factors(t.n, ctx));
          if (b.node.k === 'num' && b.node.v === '0') continue;
          built.push({ ...b, neg: b.neg !== (t.sign < 0) });
        }
        if (!built.length) return N.num('0');
        built.sort((a, b) => b.degree - a.degree);
        if (built[0].neg && !built.every(t => isPolyTerm(t.node))) {
          const i = built.findIndex(t => !t.neg);
          if (i > 0) built.unshift(...built.splice(i, 1));
        }
        return built.reduce((acc, t, i) => i === 0 ? (t.neg ? N.neg(t.node) : t.node)
          : (t.neg ? N.sub(acc, t.node) : N.add(acc, t.node)), null);
      }
      default: {
        const b = build(factors(n, ctx));
        return b.neg ? N.neg(b.node) : b.node;
      }
    }
  }

  CAS.tidy = (node, ctx = {}) => tidy(node, ctx);
  if (typeof module !== 'undefined') module.exports = CAS;
})(typeof self !== 'undefined' ? self : globalThis);
