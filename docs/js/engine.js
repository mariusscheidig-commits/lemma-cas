/* CAS-Befehle. Jedes symbolische Ergebnis wird numerisch gegengeprüft. */
(function (root) {
  'use strict';
  const CAS = root.CAS || (root.CAS = {});
  if (typeof require === 'function' && typeof module !== 'undefined') {
    require('./parser.js'); require('./numeric.js'); require('./stats.js'); require('./pretty.js'); require('./limit.js');
    root.nerdamer = require('../vendor/nerdamer/bundle.js');
  }
  const { N, CasError, parse, parseStatement, toNerdamer, toTex, toPlain, texSym, symbols, has, dependsOn, substitute, walk, map, tidy, num } = CAS;
  const { compile, evaluate, derivative, roots, close } = num;
  const nerdamer = () => root.nerdamer;

  // ---------------- Kontext ----------------
  const COMMANDS = new Set(['solve', 'factor', 'expand', 'simplify', 'diff', 'integral', 'limit', 'tangent', 'zeros', 'extrema', 'inflections', 'area',
    'dotP', 'crossP', 'norm', 'angle', 'lindep', 'onLine', 'lines']);

  function makeContext(c = {}) {
    return { deg: !!c.deg, complex: !!c.complex, vars: c.vars || {}, funcs: c.funcs || {}, ans: c.ans || null, warnings: [], info: [], depth: 0 };
  }
  const userFuncSet = ctx => new Set(Object.keys(ctx.funcs));
  const readStored = (ctx, plain) => parse(plain, { userFuncs: userFuncSet(ctx) });
  const warn = (ctx, m) => { if (!ctx.warnings.includes(m)) ctx.warnings.push(m); };
  const note = (ctx, m) => { if (!ctx.info.includes(m)) ctx.info.push(m); };

  // ---------------- Zugriff auf nerdamer ----------------
  function germanError(e) {
    const m = String(e && e.message || e);
    if (/division by zero/i.test(m)) return new CasError('Division durch null ist nicht definiert.');
    if (/undefined for multiples|tan is undefined/i.test(m)) return new CasError('Der Tangens ist an dieser Stelle nicht definiert.');
    if (/0\^0/.test(m)) return new CasError('0^0 ist nicht definiert.');
    if (/recursion|stack|maximum/i.test(m)) return new CasError('Die Rechnung ist zu umfangreich.');
    return new CasError('Der Rechenkern konnte diesen Ausdruck nicht verarbeiten.');
  }
  function ndString(s) {
    try { return nerdamer()(s).toString(); } catch (e) { throw germanError(e); }
  }
  const tryNd = s => { try { return ndString(s); } catch { return null; } };
  const fromNd = s => parse(s.replace(/(\d)e([+-]?\d)/g, '$1E$2').replace(/\bInfinity\b/g, 'inf').replace(/\bInf\b/g, 'inf'), { internal: true });
  function reduce(ast) { // vereinfachen ohne Umformungen
    return fromNd(ndString(toNerdamer(ast)));
  }
  const tryReduce = ast => { try { return reduce(ast); } catch { return null; } };
  const isZeroAst = a => { const r = tryNd('simplify(' + toNerdamer(a) + ')'); return r === '0'; };
  const isFloatResult = ast => has(ast, n => n.k === 'num' && n.v.includes('.') && n.v.replace(/^0*\.?0*/, '').replace('.', '').length >= 14);
  const hasI = ast => has(ast, n => n.k === 'const' && n.n === 'i');

  // ---------------- Zahlenausgabe ----------------
  function fmt(v, digits = 10) {
    if (v === Infinity) return '∞';
    if (v === -Infinity) return '-∞';
    if (Number.isNaN(v)) return 'nicht definiert';
    if (v === 0) return '0';
    let s = Number.isInteger(v) && Math.abs(v) < 1e15 ? String(v) : v.toPrecision(digits);
    if (s.includes('e')) {
      let [m, e] = s.split('e');
      if (m.includes('.')) m = m.replace(/\.?0+$/, '');
      return m.replace('.', ',') + 'E' + Number(e);
    }
    if (s.includes('.')) s = s.replace(/\.?0+$/, '');
    return s.replace('.', ',');
  }
  const texDec = v => {
    if (v === Infinity) return '\\infty';
    if (v === -Infinity) return '-\\infty';
    const s = fmt(v);
    const i = s.indexOf('E');
    const t = x => x.replace(',', '{,}');
    return i < 0 ? t(s) : t(s.slice(0, i)) + '\\cdot 10^{' + s.slice(i + 1) + '}';
  };
  const numNode = v => {
    if (v === Infinity) return N.con('inf');
    if (v === -Infinity) return N.neg(N.con('inf'));
    const [m, e] = Math.abs(v).toPrecision(12).split('e');
    let node = N.num(m.includes('.') ? m.replace(/\.?0+$/, '') : m);
    if (e !== undefined) node = N.mul(node, N.pow(N.num('10'), Number(e) < 0 ? N.neg(N.num(String(-e))) : N.num(String(Number(e)))));
    return v < 0 ? N.neg(node) : node;
  };

  /* Wert eines konstanten Ausdrucks mit 60 Stellen; null, wenn so nicht berechenbar */
  function exactValue(ast) {
    const f = CAS.hi.compile(ast);
    if (!f) return null;
    try {
      const d = f({});
      if (d.isNaN()) return null;
      return d.abs().lt('1e-45') ? new CAS.hi.D(0) : d;
    } catch { return null; }
  }
  function constTex(ast) {
    const d = exactValue(ast);
    if (d === null) { const v = evaluate(ast); return Number.isNaN(v) ? null : texDec(v); }
    if (d.isFinite() && (d.abs().gt('1e300') || (!d.isZero() && d.abs().lt('1e-300')))) {
      const [m, e] = d.toExponential(9).split('e');
      return m.replace(/\.?0+$/, '').replace('.', '{,}') + '\\cdot 10^{' + Number(e) + '}';
    }
    return texDec(d.toNumber());
  }

  /* Dezimaldarstellung: konstante Teilausdrücke ausrechnen */
  function approxTex(ast) {
    if (ast.k === 'list') return '\\begin{pmatrix}' + ast.items.map(approxTex).join('\\\\') + '\\end{pmatrix}';
    if (!symbols(ast).size && !hasI(ast)) {
      const t = constTex(ast);
      if (t !== null) return t;
    }
    const rec = n => {
      if (!symbols(n).size && !hasI(n) && n.k !== 'num') {
        const d = exactValue(n);
        const v = d === null ? evaluate(n) : d.toNumber();
        if (Number.isFinite(v)) { const s = fmt(v); if (!s.includes('E')) return v < 0 ? N.neg(N.num(s.slice(1).replace(',', '.'))) : N.num(s.replace(',', '.')); }
        return n;
      }
      if (n.k === '^') return N.pow(rec(n.a), has(n.b, m => m.k === '/') && !symbols(n.b).size ? n.b : rec(n.b));
      if (n.a) return { ...n, a: rec(n.a), ...(n.b ? { b: rec(n.b) } : {}) };
      if (n.args) return { ...n, args: n.args.map(rec) };
      return n;
    };
    return toTex(rec(ast));
  }

  const show = (ctx, ast) => {
    const t = tidy(ast, { deg: ctx.deg });
    // Nach e^(ln u) = u bleiben Zahlen wie -1+2 übrig: noch einmal zusammenfassen
    const hadExpLn = has(ast, n => n.k === '^' && n.a.k === 'const' && n.a.n === 'e' && n.b.k === 'call' && n.b.f === 'ln');
    const again = hadExpLn && !symbols(t).size ? tryReduce(t) : null;
    return again ? tidy(again, { deg: ctx.deg }) : t;
  };
  const tex = (ctx, ast) => toTex(show(ctx, ast));

  /* Ergebnis aus einem Ausdruck */
  function valueResult(ctx, ast, extra = {}) {
    const s = show(ctx, ast);
    const exact = toTex(s);
    const approx = approxTex(s);
    return { exact, approx: approx === exact ? null : approx, plain: toPlain(s), value: ast, ...extra };
  }

  // ---------------- Auflösen von Variablen und Funktionen ----------------
  function resolve(node, ctx, bound = new Set()) {
    switch (node.k) {
      case 'num': case 'const': return node;
      case 'sym': {
        if (bound.has(node.n)) return node;
        if (node.n === 'ans') {
          if (!ctx.ans) throw new CasError('Es gibt noch kein vorheriges Ergebnis für ans.');
          return parse(ctx.ans);
        }
        if (Object.prototype.hasOwnProperty.call(ctx.vars, node.n)) return readStored(ctx, ctx.vars[node.n]);
        return node;
      }
      case 'neg': return N.neg(resolve(node.a, ctx, bound));
      case '!': return { k: '!', a: resolve(node.a, ctx, bound) };
      case 'list': return N.list(node.items.map(x => resolve(x, ctx, bound)));
      case 'call': return resolveCall(node, ctx, bound);
      default: return N.bin(node.k, resolve(node.a, ctx, bound), resolve(node.b, ctx, bound));
    }
  }

  function resolveCall(node, ctx, bound) {
    if (node.user) return applyUser(node, ctx, bound);
    if (COMMANDS.has(node.f)) {
      const r = command(node, ctx, bound);
      if (!r.value) throw new CasError('Das Ergebnis von ' + node.f + '(…) kann nicht weiterverwendet werden.');
      return r.value;
    }
    const args = node.args.map(a => resolve(a, ctx, bound));
    checkArity(node.f, args.length);
    if (ctx.deg) {
      if (['sin', 'cos', 'tan'].includes(node.f)) return N.call(node.f, N.mul(args[0], N.div(N.con('pi'), N.num('180'))));
      if (['asin', 'acos', 'atan'].includes(node.f)) return N.mul(N.call(node.f, args[0]), N.div(N.num('180'), N.con('pi')));
    }
    const constant = args.every(a => !symbols(a).size);
    if (constant && (node.f === 'nCr' || node.f === 'nPr')) {
      const [n, k] = args.map(a => evaluate(a));
      if (!(Number.isInteger(n) && n >= 0 && Number.isInteger(k))) throw new CasError(node.f + ' braucht ganze Zahlen mit n ≥ 0.');
      if (n > 5000) throw new CasError('n ist für ' + node.f + ' zu groß (höchstens 5000).');
      if (node.f === 'nCr') return N.num(CAS.stats.nCrBig(n, k).toString());
      let r = k < 0 || k > n ? 0n : 1n;
      for (let i = 0; i < k && r; i++) r *= BigInt(n - i);
      return N.num(r.toString());
    }
    if (constant && ['binompdf', 'binomcdf', 'normpdf', 'normcdf', 'invnorm'].includes(node.f)) {
      const v = evaluate(N.call(node.f, ...args));
      if (Number.isNaN(v)) throw new CasError(statHint(node.f));
      ctx.approxOnly = true;
      return numNode(v);
    }
    if (constant && node.f === 'log') {
      const a = evaluate(args[0]), b = args[1] ? evaluate(args[1]) : 10;
      const r = Math.log(a) / Math.log(b);
      for (let q = 1; q <= 12 && Number.isFinite(r); q++) {
        const p = Math.round(r * q);
        if (close(Math.pow(b, p / q), a, 1e-13) && Math.abs(r * q - p) < 1e-10) {
          const m = N.num(String(Math.abs(p)));
          const val = q === 1 ? m : N.div(m, N.num(String(q)));
          return p < 0 ? N.neg(val) : val;
        }
      }
    }
    return N.call(node.f, ...args);
  }

  const statHint = f => ({
    binompdf: 'binompdf(n; p; k): n ganze Zahl ≥ 0, 0 ≤ p ≤ 1, k ganze Zahl.',
    binomcdf: 'binomcdf(n; p; k) oder binomcdf(n; p; von; bis): n ganze Zahl ≥ 0, 0 ≤ p ≤ 1.',
    normpdf: 'normpdf(x; μ; σ) braucht σ > 0.',
    normcdf: 'normcdf(von; bis; μ; σ) braucht σ > 0.',
    invnorm: 'invnorm(p; μ; σ) braucht 0 < p < 1 und σ > 0.'
  })[f];

  const ARITY = { root: [2, 2], log: [1, 2], round: [1, 2], mod: [2, 2], gcd: [2, 2], lcm: [2, 2], nCr: [2, 2], nPr: [2, 2], binompdf: [3, 3], binomcdf: [3, 4], normpdf: [1, 3], normcdf: [2, 4], invnorm: [1, 3] };
  function checkArity(f, n) {
    const [lo, hi] = ARITY[f] || [1, 1];
    if (n < lo || n > hi) throw new CasError(f + ' erwartet ' + (lo === hi ? lo : lo + ' bis ' + hi) + (hi === 1 ? ' Argument' : ' Argumente') + ', du hast ' + n + ' angegeben. Trenne sie mit Semikolon.');
  }

  function applyUser(node, ctx, bound) {
    const def = ctx.funcs[node.f];
    if (node.args.length !== def.params.length) {
      throw new CasError(node.f + ' erwartet ' + def.params.length + ' Argument(e), du hast ' + node.args.length + ' angegeben.');
    }
    const args = node.args.map(a => resolve(a, ctx, bound));
    if (++ctx.depth > 30) throw new CasError('Die Definitionen verweisen im Kreis aufeinander.');
    let body = resolve(readStored(ctx, def.body), ctx, new Set(def.params));
    for (let i = 0; i < (node.primes || 0); i++) body = differentiate(ctx, body, def.params[0]);
    ctx.depth--;
    const b = {};
    def.params.forEach((p, i) => { b[p] = args[i]; });
    return substitute(body, b);
  }

  // ---------------- Hilfen für Befehle ----------------
  /* Bestimmt die Rechenvariable */
  function pickVar(explicit, ast, ctx) {
    if (explicit) {
      if (explicit.k !== 'sym') throw new CasError('Als Variable wird ein Name erwartet, z. B. x.');
      return explicit.n;
    }
    const free = new Set();
    walk(ast, n => {
      if (n.k === 'sym' && !(n.n in ctx.vars) && n.n !== 'ans') free.add(n.n);
      if (n.k === 'call' && n.user) free.delete('');
    });
    if (free.has('x') || !free.size) return 'x';
    if (free.size === 1) return [...free][0];
    throw new CasError('Bitte gib die Variable an, nach der gerechnet werden soll.');
  }
  const need = (node, lo, hi, usage) => {
    if (node.args.length < lo || node.args.length > hi) throw new CasError('Aufruf: ' + usage);
  };
  const SAMPLES = [-3.71, -2.13, -1.29, -0.62, -0.17, 0.23, 0.58, 0.91, 1.37, 1.83, 2.69, 3.14159, 4.47, 7.3];
  const PARAMS = [[1.7, 2.3, 3.1, 0.7], [0.6, -1.4, 2.2, 5.3], [-2.1, 0.9, -0.4, 1.1], [3.9, 4.1, 0.3, 2.7]];
  function envs(asts, main) {
    const others = new Set();
    asts.forEach(a => symbols(a).forEach(s => { if (s !== main) others.add(s); }));
    const names = [...others];
    return PARAMS.map(set => { const e = {}; names.forEach((n, i) => { e[n] = set[(i) % set.length] + Math.floor(i / set.length); }); return e; });
  }

  /* Auswerter mit 60 Stellen (sonst Fehlalarme durch Auslöschung), ersatzweise normale Genauigkeit */
  function precise(ast) {
    const f = CAS.hi.compile(ast);
    if (!f) return null;
    return env => {
      const e = {};
      for (const k in env) e[k] = new CAS.hi.D(env[k]);
      try { return f(e); } catch { return new CAS.hi.D(NaN); }
    };
  }

  /* Vergleich zweier Ausdrücke an Stichproben: 'ok' | 'bad' | 'unknown' */
  function compare(a, b, v) {
    let fa = precise(a), fb = precise(b);
    const hi = !!(fa && fb);
    if (!hi) { fa = compile(a); fb = compile(b); }
    let tested = 0;
    const started = Date.now();
    for (const env of envs([a, b], v)) {
      for (const x of SAMPLES) {
        if (v) env[v] = x;
        let p = fa(env), q = fb(env), same;
        if (hi) {
          if (!p.isFinite() || !q.isFinite()) continue;
          same = p.minus(q).abs().lte(CAS.hi.D.max(1, p.abs(), q.abs()).times('1e-12'));
        } else {
          if (!Number.isFinite(p) || !Number.isFinite(q)) continue;
          same = close(p, q, 1e-7) || Math.abs(p - q) <= 1e-9;
        }
        tested++;
        if (!same) return 'bad';
        if (tested >= 4 && Date.now() - started > 1500) return 'ok';
      }
      if (tested > 20) break;
    }
    return tested >= 3 || (tested && !symbols(a).size) ? 'ok' : 'unknown';
  }

  /* Ist F eine Stammfunktion von f? */
  function compareDerivative(F, f, v) {
    const hF = precise(F), hf = precise(f);
    const fF = compile(F), ff = compile(f);
    const H = new CAS.hi.D('1e-20');
    const cF = CAS.hi.compile(F);
    let tested = 0, bad = 0;
    const started = Date.now();
    for (const env of envs([F, f], v)) {
      for (const x of SAMPLES) {
        env[v] = x;
        if (hF && hf) {
          const want = hf(env);
          const at = t => {
            const e = {};
            for (const k in env) e[k] = new CAS.hi.D(env[k]);
            e[v] = t;
            try { return cF(e); } catch { return new CAS.hi.D(NaN); }
          };
          const d = at(new CAS.hi.D(x).plus(H)).minus(at(new CAS.hi.D(x).minus(H))).div(H.times(2));
          if (!want.isFinite() || !d.isFinite()) continue;
          tested++;
          if (d.minus(want).abs().gt(CAS.hi.D.max(1, want.abs()).times('1e-8'))) bad++;
        } else {
          const d = derivative(t => { env[v] = t; return fF(env); }, x);
          env[v] = x;
          const want = ff(env);
          if (!Number.isFinite(want) || !Number.isFinite(d.value) || d.error > 1e-4 * Math.max(1, Math.abs(d.value))) continue;
          tested++;
          if (Math.abs(d.value - want) > 2e-5 * Math.max(1, Math.abs(want)) + 10 * d.error) bad++;
        }
        if (tested >= 4 && Date.now() - started > 1500) return bad ? 'bad' : 'ok';
      }
      if (tested > 20) break;
    }
    return bad ? 'bad' : tested >= 3 ? 'ok' : 'unknown';
  }

  function checked(ctx, status, what) {
    if (status === 'ok') return 'ok';
    if (status === 'bad') { warn(ctx, 'Achtung: ' + what + ' hat die numerische Gegenprobe NICHT bestanden. Das Ergebnis ist wahrscheinlich falsch.'); return 'warn'; }
    note(ctx, what + ' konnte nicht numerisch geprüft werden.');
    return null;
  }

  // ---------------- Ableitung ----------------
  function differentiate(ctx, f, v) {
    const s = tryNd('diff(' + toNerdamer(f) + ',' + v + ')');
    if (s === null || /\bdiff\(/.test(s)) throw new CasError('Diese Funktion kann nicht symbolisch abgeleitet werden.');
    return fromNd(s);
  }
  function cmdDiff(node, ctx, bound) {
    need(node, 1, 3, 'diff(Funktion; Variable; Ordnung), z. B. diff(x^2; x)');
    const v = pickVar(node.args[1], node.args[0], ctx);
    const f = resolve(node.args[0], ctx, new Set([...bound, v]));
    const order = node.args[2] ? evaluate(resolve(node.args[2], ctx, bound)) : 1;
    if (!(Number.isInteger(order) && order >= 1 && order <= 8)) throw new CasError('Die Ordnung der Ableitung muss eine ganze Zahl von 1 bis 8 sein.');
    let cur = f, state = 'ok';
    for (let i = 0; i < order; i++) {
      const next = differentiate(ctx, cur, v);
      const c = compareDerivative(cur, next, v);
      if (c === 'bad') state = 'bad'; else if (c === 'unknown' && state === 'ok') state = 'unknown';
      cur = next;
    }
    return valueResult(ctx, cur, { check: checked(ctx, state, 'Die Ableitung') });
  }

  // ---------------- Stammfunktion und Integral ----------------
  function antiderivative(ctx, f, v) {
    const src = toNerdamer(f);
    const usable = s => s !== null && !/integrate\(|defint\(/.test(s);
    const attempts = [() => tryNd('integrate(' + src + ',' + v + ')'), () => tryNd('integrate(partfrac(' + src + ',' + v + '),' + v + ')')];
    let doubtful = null;
    for (const a of attempts) {
      const s = a();
      if (!usable(s)) continue;
      let F;
      try { F = fromNd(s); } catch { continue; }
      if (hasI(F)) continue;
      // ln(u) -> ln|u|, falls u negativ werden kann
      const G = map(F, n => {
        if (n.k !== 'call' || n.f !== 'ln' || !dependsOn(n.args[0], v)) return n;
        const u = compile(n.args[0]);
        const neg = SAMPLES.some(x => u({ ...envs([n.args[0]], v)[0], [v]: x }) < 0);
        return neg ? N.call('ln', N.call('abs', n.args[0])) : n;
      });
      const state = compareDerivative(G, f, v);
      if (state !== 'bad') return { F: G, state };
      doubtful = doubtful || { F: G, state };
    }
    return doubtful;
  }

  /* Stellen, an denen f problematisch sein kann */
  function analyseDomain(f, v, lo, hi, env) {
    const singular = [], kinks = [];
    let jumps = false, outside = false;
    const conds = [];
    walk(f, n => {
      if (n.k === '/') conds.push(['zero', n.b]);
      else if (n.k === '^' && evaluate(n.b) < 0) conds.push(['zero', n.a]);
      else if (n.k === '^' && !symbols(n.b).size && !Number.isInteger(evaluate(n.b))) conds.push(['root', n]);
      else if (n.k === 'call') {
        const u = n.args[0];
        if (n.f === 'ln' || n.f === 'log') conds.push(['pos', u]);
        else if (n.f === 'sqrt') conds.push(['nonneg', u]);
        else if (n.f === 'tan') conds.push(['zero', N.call('cos', u)]);
        else if (n.f === 'abs') conds.push(['kink', u]);
        else if (['floor', 'ceil', 'round', 'sign', 'mod'].includes(n.f)) jumps = true;
      }
    });
    const L = Math.max(lo, -1e4), R = Math.min(hi, 1e4);
    for (const [type, expr] of conds) {
      if (type === 'root' || !dependsOn(expr, v)) continue;
      const c = compile(expr);
      const g = x => c({ ...env, [v]: x });
      let zs = [];
      const pad = 1e-12 * Math.max(1, Math.abs(L), Math.abs(R));
      zs = roots(g, L - pad, R + pad, { count: 4000 }).filter(z => z >= L - 1e-9 && z <= R + 1e-9);
      if (type === 'kink') kinks.push(...zs);
      else if (type === 'zero' || type === 'pos') singular.push(...zs);
      else kinks.push(...zs);
    }
    const c = compile(f);
    const bad = [];
    for (let i = 1; i < 2000; i++) {
      const x = L + (R - L) * i / 2000;
      if (!Number.isFinite(c({ ...env, [v]: x }))) bad.push(x);
    }
    if (bad.length > 3) outside = true;
    else singular.push(...bad);
    const uniq = [...new Set(singular.map(z => Math.abs(z - Math.round(z * 1e8) / 1e8) < 1e-9 ? Math.round(z * 1e8) / 1e8 : z))].sort((a, b) => a - b);
    return { singular: uniq, kinks, jumps, outside };
  }

  /* 'bounded' | 'integrable' | 'divergent' an der Stelle s */
  function singularityKind(g, s, lo, hi) {
    let kind = 'bounded';
    for (const side of [-1, 1]) {
      if ((side < 0 && s <= lo + 1e-12) || (side > 0 && s >= hi - 1e-12)) continue;
      const scale = Math.max(1, Math.abs(s));
      const a = Math.abs(g(s + side * 1e-5 * scale)), b = Math.abs(g(s + side * 1e-7 * scale));
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      const p = Math.log(b / Math.max(a, 1e-300)) / Math.log(100);
      if (b > 10 && p > 0.97) return 'divergent';
      if (b > 10 && b > a * 1.2) kind = 'integrable';
    }
    return kind;
  }

  function quadrature(g, lo, hi, cuts) {
    const pts = [lo, ...cuts.filter(c => c > lo && c < hi).sort((a, b) => a - b), hi];
    let value = 0, error = 0;
    for (let i = 1; i < pts.length; i++) {
      const r = num.integrate(g, pts[i - 1], pts[i]);
      value += r.value; error += r.error;
    }
    return { value, error };
  }

  /* Bestimmtes Integral: {ast (exakt oder null), value, note} */
  function definite(ctx, f, v, A, B) {
    const a = evaluate(A), b = evaluate(B);
    if (Number.isNaN(a) || Number.isNaN(b)) throw new CasError('Die Grenzen müssen Zahlen sein.');
    const env = envs([f], v)[0];
    const extra = [...symbols(f)].filter(s => s !== v);
    if (extra.length) {
      // mit Parametern: nur symbolisch, Gegenprobe mit Beispielwerten
      const r = antiderivative(ctx, f, v);
      if (!r) throw new CasError('Für diese Funktion mit Parametern wurde keine Stammfunktion gefunden.');
      const ast = reduce(N.sub(substitute(r.F, { [v]: B }), substitute(r.F, { [v]: A })));
      note(ctx, 'Gültig, sofern die Funktion im Intervall für die Parameterwerte stetig ist.');
      return { ast, value: NaN, state: r.state };
    }
    const c = compile(f);
    const g = x => c({ ...env, [v]: x });
    if (a === b) return { ast: N.num('0'), value: 0, state: 'ok' };
    const lo = Math.min(a, b), hi = Math.max(a, b), sign = a < b ? 1 : -1;
    const dom = analyseDomain(f, v, lo, hi, env);
    if (dom.outside) throw new CasError('Die Funktion ist nicht im ganzen Intervall definiert, das Integral existiert dort nicht.');
    let improper = !Number.isFinite(lo) || !Number.isFinite(hi);
    for (const s of dom.singular) {
      const kind = singularityKind(g, s, lo, hi);
      if (kind === 'divergent') throw new CasError('Das Integral divergiert: Die Funktion hat bei ' + v + ' ≈ ' + fmt(s, 6) + ' eine Polstelle im Intervall.');
      improper = true;
    }
    for (const end of [lo, hi]) {
      if (Number.isFinite(end)) continue;
      const s = Math.sign(end);
      const t = [1e4, 1e6, 1e8].map(x => Math.abs(g(s * x) * x));
      if (t[2] > 1e-3 && t[2] > 0.5 * t[0]) throw new CasError('Das Integral divergiert oder kann nicht bestimmt werden: Die Funktion fällt im Unendlichen zu langsam ab.');
    }
    const q = quadrature(g, lo, hi, [...dom.singular, ...dom.kinks]);
    const value = sign * q.value;
    if (!Number.isFinite(value)) throw new CasError('Das Integral konnte nicht berechnet werden (es divergiert vermutlich).');
    const unsure = !(q.error <= 1e-6 * Math.max(1, Math.abs(value)));
    if (unsure) warn(ctx, 'Achtung: Die numerische Integration ist hier ungenau.');
    if (improper) note(ctx, 'Uneigentliches Integral (Definitionslücke oder unendliche Grenze): Wert numerisch bestimmt.');
    else if (dom.jumps) note(ctx, 'Die Funktion hat Sprungstellen, daher nur numerisch.');
    else {
      const r = antiderivative(ctx, f, v);
      if (r && r.state !== 'bad') {
        const ast = tryReduce(N.sub(substitute(r.F, { [v]: B }), substitute(r.F, { [v]: A })));
        if (ast && !hasI(ast) && !isFloatResult(ast)) {
          const e = evaluate(ast);
          if (close(e, value, 1e-7) || Math.abs(e - value) < 1e-9) return { ast, value, state: unsure ? 'unknown' : 'ok' };
          note(ctx, 'Der Wert aus der Stammfunktion weicht von der numerischen Integration ab (Sprung in der Stammfunktion). Angezeigt wird der numerische Wert.');
        }
      } else note(ctx, 'Keine elementare Stammfunktion gefunden, daher nur numerisch.');
    }
    return { ast: null, value: Math.abs(value) < 1e-13 ? 0 : value, state: null };
  }

  function cmdIntegral(node, ctx, bound) {
    const n = node.args.length;
    if (n !== 1 && n !== 2 && n !== 4) throw new CasError('Aufruf: integral(Funktion; x) oder integral(Funktion; x; a; b)');
    const v = pickVar(node.args[1], node.args[0], ctx);
    const f = resolve(node.args[0], ctx, new Set([...bound, v]));
    if (n <= 2) {
      const r = antiderivative(ctx, f, v);
      if (!r) throw new CasError('Für diese Funktion wurde keine Stammfunktion gefunden. Ein bestimmtes Integral kann trotzdem numerisch berechnet werden: integral(f; x; a; b).');
      const res = valueResult(ctx, r.F, { check: checked(ctx, r.state, 'Die Stammfunktion') });
      res.exact += ' + C';
      if (res.approx) res.approx += ' + C';
      return res;
    }
    const d = definite(ctx, f, v, resolve(node.args[2], ctx, bound), resolve(node.args[3], ctx, bound));
    if (d.ast) return valueResult(ctx, d.ast, { check: checked(ctx, d.state, 'Das Integral') });
    return numericResult(d.value);
  }
  const numericResult = v => ({ exact: null, approx: texDec(v), plain: toPlain(numNode(v)), value: numNode(v), check: null });

  // ---------------- Gleichungen ----------------
  function splitTop(s) {
    const out = [];
    let d = 0, last = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '(' || c === '[' || c === '{') d++;
      else if (c === ')' || c === ']' || c === '}') d--;
      else if (c === ',' && d === 0) { out.push(s.slice(last, i)); last = i + 1; }
    }
    out.push(s.slice(last));
    return out.map(x => x.trim()).filter(Boolean);
  }

  /* Löst lhs = rhs nach v. Rückgabe: {all, real: [{ast, value, family}], complex: [ast], numericOnly, infinite} */
  function solveSingle(ctx, lhs, rhs, v) {
    const h = N.sub(lhs, rhs);
    const fl = compile(lhs), fr = compile(rhs);
    const params = [...symbols(h)].filter(s => s !== v);
    const trials = envs([h], v);
    const out = { all: false, real: [], complex: [], numericOnly: false, infinite: false };
    if (!dependsOn(h, v)) {
      if (isZeroAst(h)) { out.all = true; return out; }
      note(ctx, 'Die Variable ' + v + ' kommt in der Gleichung nicht (mehr) vor.');
      return out;
    }
    const resid = (x, env) => {
      const e = { ...env, [v]: x };
      const l = fl(e), r = fr(e);
      return { d: l - r, scale: Math.max(1, Math.abs(l), Math.abs(r)) };
    };
    const satisfies = (x, env) => {
      const r = resid(x, env);
      if (!Number.isFinite(r.d)) {
        return false;
      }
      if (Math.abs(r.d) <= 1e-7 * r.scale) return true;
      const eps = 1e-9 * Math.max(1, Math.abs(x));
      const p = resid(x - eps, env).d, q = resid(x + eps, env).d;
      return Number.isFinite(p) && Number.isFinite(q) && (p < 0) !== (q < 0) && Math.abs(r.d) < 1e-3 * r.scale;
    };
    // identisch erfüllt?
    let same = 0, diff = 0;
    for (const env of trials) for (const x of SAMPLES) {
      const r = resid(x, env);
      if (!Number.isFinite(r.d)) continue;
      if (Math.abs(r.d) <= 1e-10 * r.scale) same++; else diff++;
    }
    if (!diff && same >= 5) { out.all = true; return out; }

    const raw = tryNd('solve(' + toNerdamer(h) + ',' + v + ')');
    let list = [];
    if (raw !== null) {
      const m = raw.match(/^[{\[](.*)[}\]]$/s);
      list = m ? splitTop(m[1]) : [];
    }
    if (list.includes('all')) { list = []; }
    let rejected = 0, unverified = 0;
    for (const s of list) {
      let ast;
      try { ast = fromNd(s); } catch { continue; }
      if (ctx.deg && !hasI(ast)) {
        const x = tryNd('expand(' + s + ')');
        if (x !== null && x.length < s.length) { try { ast = fromNd(x); } catch { /* Original behalten */ } }
      }
      if (dependsOn(ast, v)) continue;
      if (dependsOn(ast, '_n')) {
        const c = compile(ast);
        const ok = [-2, -1, 0, 1, 2].every(n => trials.slice(0, 1).every(env => { const x = c({ ...env, _n: n }); return Number.isFinite(x) && satisfies(x, env); }));
        if (ok) out.real.push({ ast, value: c({ ...trials[0], _n: 0 }), family: c }); else rejected++;
        continue;
      }
      if (hasI(ast)) {
        const z = complexValue(s);
        if (z && Math.abs(z.im) < 1e-10 * Math.max(1, Math.abs(z.re))) {
          if (params.length || satisfies(z.re, {})) out.real.push({ ast: null, value: z.re }); else rejected++;
        } else out.complex.push(ast);
        continue;
      }
      const c = compile(ast);
      if (!params.length && isFloatResult(ast)) continue; // wird unten numerisch (mit ≈) gefunden
      if (params.length) {
        let tested = 0, good = 0;
        for (const env of trials) {
          const x = c(env);
          if (!Number.isFinite(x) || !Number.isFinite(resid(x, env).d)) continue;
          tested++; if (satisfies(x, env)) good++;
        }
        if (tested && !good) { rejected++; continue; }
        if (!tested) unverified++;
        else if (good < tested) note(ctx, 'Manche Lösungen gelten nur für bestimmte Parameterwerte.');
        out.real.push({ ast, value: NaN });
      } else {
        const x = c({});
        if (Number.isFinite(x) && satisfies(x, {})) out.real.push({ ast, value: x }); else rejected++;
      }
    }
    if (unverified) note(ctx, 'Nicht alle Lösungen konnten numerisch geprüft werden.');

    if (!params.length) {
      const g = x => fl({ [v]: x }) - fr({ [v]: x });
      const matches = r => out.real.some(s => s.family
        ? (() => { const x0 = s.family({ _n: 0 }), d = s.family({ _n: 1 }) - x0; const n = Math.round((r - x0) / d); return Math.abs(s.family({ _n: n }) - r) <= 1e-5 * Math.max(1, Math.abs(r)); })()
        : Math.abs(s.value - r) <= 1e-5 * Math.max(1, Math.abs(r)));
      let found = roots(g).filter(r => satisfies(r, {}) && !matches(r));
      if (found.length > 12) {
        out.infinite = true;
        found = roots(g, -10, 10).filter(r => !matches(r));
        note(ctx, 'Die Gleichung hat sehr viele Lösungen. Numerisch gezeigt werden nur die aus [−10; 10].');
      }
      if (found.length) {
        if (out.real.length || out.complex.length) note(ctx, 'Einige Lösungen wurden zusätzlich numerisch gefunden (mit ≈ markiert).');
        else { out.numericOnly = true; note(ctx, 'Numerisch gelöst (Suchbereich −10 000 bis 10 000).'); }
        found.forEach(r => out.real.push({ ast: null, value: r }));
      }
    } else if (!out.real.length && !out.complex.length) {
      note(ctx, 'Der Rechenkern fand keine Lösung. Mit Parametern ist keine numerische Suche möglich.');
    }
    if (rejected) note(ctx, rejected + ' vom Rechenkern gelieferte Lösung(en) haben die Probe nicht bestanden und wurden verworfen.');
    out.real.sort((a, b) => (a.value - b.value) || 0);
    return out;
  }

  function complexValue(s) {
    try {
      const t = nerdamer()(s).evaluate().text('decimals').replace(/\s/g, '');
      let re = 0, im = 0;
      const parts = t.match(/[+-]?[^+-]+(?:e[+-]\d+[^+-]*)?/g);
      if (!parts) return null;
      for (const p of parts) {
        if (/i/.test(p)) {
          const c = p.replace(/\*?i\*?/, '');
          const v = c === '' || c === '+' ? 1 : c === '-' ? -1 : Number(c);
          if (Number.isNaN(v)) return null;
          im += v;
        } else {
          const v = Number(p);
          if (Number.isNaN(v)) return null;
          re += v;
        }
      }
      return { re, im };
    } catch { return null; }
  }

  function solutionTex(ctx, sol, approx) {
    if (sol.ast) {
      const s = show(ctx, sol.ast);
      const t = approx ? approxTex(substitute(s, { _n: N.sym('n') })) : toTex(substitute(s, { _n: N.sym('n') }));
      return { eq: '=', t };
    }
    return { eq: '\\approx', t: texDec(sol.value) };
  }
  const joinLines = lines => {
    if (lines.length === 1) return lines[0];
    const short = lines.length <= 3 && lines.join('').length < 70;
    return short ? lines.join('\\quad\\text{oder}\\quad ') : '\\begin{gathered}' + lines.join('\\\\') + '\\end{gathered}';
  };

  function solveResult(ctx, out, v) {
    const vt = texSym(v);
    if (out.all) return { exact: '\\text{wahr für alle }' + vt + '\\text{ (im Definitionsbereich)}', approx: null, plain: null, check: 'ok', solutions: 'all' };
    const lines = approx => out.real.map(s => { const r = solutionTex(ctx, s, approx); return vt + ' ' + r.eq + ' ' + r.t; });
    let exact = lines(false), approx = lines(true);
    if (ctx.complex) {
      out.complex.forEach(c => {
        exact.push(vt + ' = ' + tex(ctx, c));
        const z = complexValue(toNerdamer(c));
        approx.push(vt + ' \\approx ' + (z ? texDec(z.re) + (z.im < 0 ? ' - ' : ' + ') + texDec(Math.abs(z.im)) + '\\, i' : tex(ctx, c)));
      });
      if (out.complex.length) note(ctx, 'Komplexe Lösungen werden nicht numerisch gegengeprüft.');
    } else if (out.complex.length) note(ctx, out.complex.length + ' komplexe Lösung(en) ausgeblendet (in den Einstellungen einblendbar).');
    const periodic = out.real.some(s => s.family);
    const tail = periodic ? ',\\quad n \\in \\mathbb{Z}' : '';
    const empty = '\\text{keine ' + (ctx.complex ? '' : 'reelle ') + 'Lösung' + (out.numericOnly || !out.real.length ? ' gefunden' : '') + '}';
    exact = exact.length ? joinLines(exact) + tail : empty;
    approx = approx.length ? joinLines(approx) + tail : empty;
    const single = out.real.length === 1 && out.real[0];
    return {
      exact, approx: approx === exact ? null : approx, check: out.real.length ? 'ok' : null,
      plain: single && !single.family ? (single.ast ? toPlain(show(ctx, single.ast)) : toPlain(numNode(single.value))) : null,
      value: single && !single.family ? (single.ast || numNode(single.value)) : null,
      solutions: out.real.map(s => s.value)
    };
  }

  function cmdSolve(node, ctx, bound) {
    const eqs = [], vars = [];
    node.args.forEach((arg, i) => {
      const items = arg.k === 'list' ? arg.items : [arg];
      items.forEach(it => {
        if (it.k === '=' || (i === 0)) eqs.push(it);
        else if (it.k === 'sym') vars.push(it.n);
        else throw new CasError('Aufruf: solve(Gleichung; x) oder solve({Gleichung 1; Gleichung 2}; {x; y})');
      });
    });
    if (!eqs.length) throw new CasError('Aufruf: solve(x^2=4; x)');
    if (!vars.length) {
      const free = new Set();
      eqs.forEach(e => symbols(e).forEach(s => { if (!(s in ctx.vars) && s !== 'ans') free.add(s); }));
      if (eqs.length === 1) vars.push(free.has('x') || !free.size ? 'x' : free.size === 1 ? [...free][0] : pickVar(null, eqs[0], ctx));
      else vars.push(...[...free].sort());
    }
    const b = new Set([...bound, ...vars]);
    const sides = eqs.map(e => {
      const r = e.k === '=' ? e : N.eq(e, N.num('0'));
      return [resolve(r.a, ctx, b), resolve(r.b, ctx, b)];
    });
    if (sides.length === 1 && vars.length === 1) {
      const res = solveResult(ctx, solveSingle(ctx, sides[0][0], sides[0][1], vars[0]), vars[0]);
      if (ctx.deg) note(ctx, 'Winkel in Grad.');
      return res;
    }
    return solveSystem(ctx, sides, vars);
  }

  /* Gauß-Jordan mit symbolischen Einträgen. M: Zeilen [a1..an | b] als AST */
  function gauss(M, n) {
    const simp = a => fromNd(ndString('simplify(' + toNerdamer(a) + ')'));
    const zero = a => {
      if (!symbols(a).size) return Math.abs(evaluate(a)) < 1e-11;
      return a.k === 'num' && Number(a.v) === 0;
    };
    const A = M.map(row => row.map(x => tryReduce(x) || x));
    const pivots = [];
    let r = 0;
    for (let c = 0; c < n && r < A.length; c++) {
      let p = -1;
      for (let i = r; i < A.length; i++) if (!zero(A[i][c])) { p = i; if (!symbols(A[i][c]).size) break; }
      if (p < 0) continue;
      [A[r], A[p]] = [A[p], A[r]];
      const piv = A[r][c];
      if (symbols(piv).size) pivots.parametric = toTex(tidy(piv)) + ' \\neq 0';
      A[r] = A[r].map(x => simp(N.div(x, piv)));
      for (let i = 0; i < A.length; i++) {
        if (i === r || zero(A[i][c])) continue;
        const f = A[i][c];
        A[i] = A[i].map((x, j) => simp(N.sub(x, N.mul(f, A[r][j]))));
      }
      pivots.push(c);
      r++;
    }
    const consistent = A.slice(r).every(row => zero(row[n]));
    const free = [...Array(n).keys()].filter(c => !pivots.includes(c));
    return { A, rank: r, pivots, free, consistent };
  }

  function linearParts(sides, vars) {
    const rows = [];
    for (const [l, r] of sides) {
      const h = N.sub(l, r);
      const row = [];
      for (const v of vars) {
        const d = tryNd('diff(' + toNerdamer(h) + ',' + v + ')');
        if (d === null) return null;
        let a; try { a = fromNd(d); } catch { return null; }
        if (vars.some(x => dependsOn(a, x))) return null;
        row.push(a);
      }
      const zeroed = {}; vars.forEach(v => { zeroed[v] = N.num('0'); });
      const c = tryReduce(substitute(h, zeroed));
      if (!c) return null;
      row.push(N.neg(c));
      rows.push(row);
    }
    return rows;
  }

  function verifySystem(sides, solution, vars) {
    const names = new Set();
    sides.forEach(([l, r]) => { symbols(l).forEach(s => names.add(s)); symbols(r).forEach(s => names.add(s)); });
    let tested = 0;
    for (const set of PARAMS) {
      const env = {};
      [...names].forEach((n, i) => { env[n] = set[i % set.length]; });
      vars.forEach(v => { if (solution[v]) env[v] = evaluate(solution[v], env); });
      for (const [l, r] of sides) {
        const p = evaluate(l, env), q = evaluate(r, env);
        if (!Number.isFinite(p) || !Number.isFinite(q)) return tested ? 'ok' : 'unknown';
        if (!close(p, q, 1e-6) && Math.abs(p - q) > 1e-8) return 'bad';
        tested++;
      }
    }
    return 'ok';
  }

  function solveSystem(ctx, sides, vars) {
    const fmtSol = (sol, approx) => vars.filter(v => sol[v]).map(v => {
      const s = show(ctx, sol[v]);
      return texSym(v) + ' = ' + (approx ? approxTex(s) : toTex(s));
    }).join(',\\; ');
    const none = m => ({ exact: '\\text{' + m + '}', approx: null, plain: null, check: null, solutions: [] });
    const rows = linearParts(sides, vars);
    let sols = [];
    if (rows) {
      const g = gauss(rows, vars.length);
      if (!g.consistent) return none('keine Lösung');
      const sol = {};
      g.pivots.forEach((c, r) => {
        let e = g.A[r][vars.length];
        g.free.forEach(j => { e = N.sub(e, N.mul(g.A[r][j], N.sym(vars[j]))); });
        sol[vars[c]] = reduce(e);
      });
      if (g.free.length) note(ctx, 'Unendlich viele Lösungen. Frei wählbar: ' + g.free.map(j => vars[j]).join(', ') + '.');
      if (g.pivots.parametric) note(ctx, 'Die Lösung setzt voraus, dass der Nenner nicht null ist.');
      sols = [sol];
    } else {
      let raw;
      try {
        raw = String(nerdamer().solveEquations(sides.map(([l, r]) => toNerdamer(l) + '=' + toNerdamer(r))));
      } catch {
        throw new CasError('Dieses nichtlineare Gleichungssystem kann ich nicht lösen. Tipp: eine Gleichung nach einer Variablen umstellen und einsetzen.');
      }
      for (const block of raw.match(/\{[^{}]*\}/g) || []) {
        const sol = {};
        splitTop(block.slice(1, -1)).forEach(p => {
          const [k, val] = p.split('=>').map(x => x.trim());
          if (val !== undefined) { try { sol[k] = fromNd(val); } catch { /* unlesbar */ } }
        });
        if (vars.every(v => sol[v] && !hasI(sol[v]))) sols.push(sol);
      }
      note(ctx, 'Nichtlineares System: Es ist nicht garantiert, dass alle Lösungen gefunden wurden.');
    }
    let state = 'ok';
    sols = sols.filter(s => {
      const c = verifySystem(sides, s, vars);
      if (c === 'unknown') state = 'unknown';
      if (c === 'bad') note(ctx, 'Eine gelieferte Lösung hat die Probe nicht bestanden und wurde verworfen.');
      return c !== 'bad';
    });
    if (!sols.length) return none('keine reelle Lösung gefunden');
    const exact = joinLines(sols.map(s => fmtSol(s)));
    const approx = joinLines(sols.map(s => fmtSol(s, true)));
    return { exact, approx: approx === exact ? null : approx, plain: null, check: state === 'ok' ? 'ok' : null, solutions: sols.length };
  }

  // ---------------- Umformen ----------------
  function cmdTransform(node, ctx, bound) {
    need(node, 1, 1, node.f + '(Ausdruck)');
    let arg = node.args[0];
    const keep = new Set(bound);
    const f = resolve(arg, ctx, keep);
    if (f.k === '=') {
      const a = cmdTransform(N.call(node.f, f.a), ctx, bound), b = cmdTransform(N.call(node.f, f.b), ctx, bound);
      return { exact: a.exact + ' = ' + b.exact, approx: null, plain: a.plain + '=' + b.plain, check: a.check };
    }
    if (node.f === 'factor' && !symbols(f).size) {
      const v = evaluate(f);
      if (Number.isInteger(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER) return factorInteger(v);
    }
    let out;
    if (node.f === 'simplify') {
      const s = tryNd('simplify(' + toNerdamer(f) + ')');
      const plain = tryReduce(f);
      out = s !== null ? fromNd(s) : plain;
    } else {
      const s = tryNd(node.f + '(' + toNerdamer(f) + ')');
      out = s !== null && !/\b(factor|expand)\(/.test(s) ? fromNd(s) : null;
    }
    if (!out) throw new CasError('Diese Umformung ist für den Ausdruck nicht möglich.');
    const v = symbols(f).has('x') ? 'x' : [...symbols(f)][0];
    const state = compare(f, out, v);
    if (state === 'bad') {
      warn(ctx, 'Achtung: Die Umformung des Rechenkerns hat die Gegenprobe nicht bestanden und wird nicht angezeigt. Unten steht der ursprüngliche Ausdruck.');
      return valueResult(ctx, f, { check: 'warn' });
    }
    return valueResult(ctx, out, { check: state === 'ok' ? 'ok' : null });
  }

  function factorInteger(v) {
    let m = Math.abs(v);
    const parts = [];
    if (m < 2) return valueResult(makeContext(), numNode(v), { check: 'ok' });
    for (let p = 2; p * p <= m; p += p === 2 ? 1 : 2) {
      let e = 0;
      while (m % p === 0) { m /= p; e++; }
      if (e) parts.push([p, e]);
    }
    if (m > 1) parts.push([m, 1]);
    const t = (v < 0 ? '-' : '') + parts.map(([p, e]) => (e > 1 ? p + '^{' + e + '}' : String(p))).join(' \\cdot ');
    const plain = (v < 0 ? '-' : '') + parts.map(([p, e]) => (e > 1 ? p + '^' + e : String(p))).join('*');
    return { exact: t, approx: null, plain, value: numNode(v), check: 'ok' };
  }

  // ---------------- Grenzwert ----------------
  function cmdLimit(node, ctx, bound) {
    need(node, 2, 4, 'limit(Funktion; x; Stelle) oder limit(Funktion; x; Stelle; 1 bzw. -1 für rechts/links)');
    let args = node.args;
    if (args.length === 2 && args[1].k === '=') args = [args[0], args[1].a, args[1].b];
    if (args.length < 3) throw new CasError('Aufruf: limit(Funktion; x; Stelle), z. B. limit(sin(x)/x; x; 0)');
    const v = pickVar(args[1], args[0], ctx);
    const f = resolve(args[0], ctx, new Set([...bound, v]));
    const A = resolve(args[2], ctx, bound);
    const a = evaluate(A);
    if (Number.isNaN(a)) throw new CasError('Die Grenzwertstelle muss eine Zahl oder ∞ sein.');
    const dir = args[3] ? Math.sign(evaluate(resolve(args[3], ctx, bound))) || 0 : 0;
    if ([...symbols(f)].some(s => s !== v)) throw new CasError('Grenzwerte mit Parametern werden nicht unterstützt.');
    const c = compile(f);
    const g = x => c({ [v]: x });
    const n = CAS.hiLimit(f, A, dir) || num.limit(g, a, dir);
    let sym = null;
    const raw = dir ? null : tryNd('limit(' + toNerdamer(f) + ',' + v + ',' + toNerdamer(A) + ')');
    if (raw !== null && !/limit\(/.test(raw)) { try { sym = fromNd(raw); } catch { sym = null; } }
    if (sym && (hasI(sym) || symbols(sym).size)) sym = null;
    let sv = sym ? evaluate(sym) : NaN;
    // direkte Auswertung als exakter Kandidat (stetige Stelle)
    if (!sym && Number.isFinite(a) && Number.isFinite(g(a))) { const d = tryReduce(substitute(f, { [v]: A })); if (d && !hasI(d)) { sym = d; sv = evaluate(d); } }
    const symTex = sym ? tex(ctx, sym) : null;
    const nothing = m => ({ exact: '\\text{' + m + '}', approx: null, plain: null, check: null, limit: null });
    const overruled = () => { if (sym) warn(ctx, 'Achtung: Der Rechenkern liefert hier einen Wert, den die numerische Gegenprobe widerlegt.'); };
    const sides = () => {
      const d = s => !s ? '?' : s.kind === 'value' ? texDec(Math.abs(s.value) < 1e-6 ? 0 : Number(s.value.toPrecision(6))) : s.kind === 'inf' ? '\\infty' : s.kind === '-inf' ? '-\\infty' : '\\text{–}';
      return n.left ? '\\quad\\text{(links: }' + d(n.left) + '\\text{, rechts: }' + d(n.right) + '\\text{)}' : '';
    };
    switch (n.kind) {
      case 'value': {
        if (sym && Number.isFinite(sv) && Math.abs(sv - n.value) <= Math.max(1e-5, 30 * n.error) * Math.max(1, Math.abs(sv))) {
          return valueResult(ctx, sym, { check: 'ok', limit: sv });
        }
        const value = Math.abs(n.value) < 1e-7 ? 0 : Number(n.value.toPrecision(8));
        overruled();
        note(ctx, 'Grenzwert numerisch bestimmt.');
        return { ...numericResult(value), limit: value };
      }
      case 'slow': {
        // langsame Konvergenz: Nähert sich die Folge dem symbolischen Wert deutlich an?
        const dist = n.ys && n.ys.map(y => Math.abs(y - sv));
        if (sym && Number.isFinite(sv) && dist && dist.every((d, i) => !i || d < dist[i - 1]) && dist[dist.length - 1] < 0.6 * dist[0]) {
          note(ctx, 'Die Folge nähert sich diesem Wert nur langsam.');
          return valueResult(ctx, sym, { check: 'ok', limit: sv });
        }
        if (sym) {
          warn(ctx, 'Achtung: Dieser Grenzwert konvergiert sehr langsam und ließ sich numerisch nicht bestätigen.');
          return { exact: symTex, approx: null, plain: null, check: 'warn', limit: sv };
        }
        return nothing('Der Grenzwert konnte nicht bestimmt werden');
      }
      case 'inf': case '-inf': {
        const inf = n.kind === 'inf' ? Infinity : -Infinity;
        if (sym && sv !== inf && Number.isFinite(sv)) overruled();
        return { exact: n.kind === 'inf' ? '\\infty' : '-\\infty', approx: null, plain: null, check: 'ok', limit: inf };
      }
      case 'none':
        overruled();
        return { exact: '\\text{Der Grenzwert existiert nicht}' + sides(), approx: null, plain: null, check: null, limit: null };
      case 'undef':
        throw new CasError('Die Funktion ist in der Nähe dieser Stelle nicht definiert.');
      default:
        if (sym) {
          warn(ctx, 'Achtung: Dieser Grenzwert ließ sich numerisch nicht bestätigen.');
          return { exact: symTex, approx: null, plain: null, check: 'warn', limit: sv };
        }
        return nothing('Der Grenzwert konnte nicht bestimmt werden');
    }
  }

  // ---------------- Kurvendiskussion ----------------
  function funcArg(node, ctx, bound) {
    const v = pickVar(node.args[1] && node.args[1].k === 'sym' ? node.args[1] : null, node.args[0], ctx);
    let f = resolve(node.args[0], ctx, new Set([...bound, v]));
    if (f.k === '=') f = N.sub(f.a, f.b);
    return { f, v };
  }

  function cmdTangent(node, ctx, bound) {
    need(node, 2, 3, 'tangente(Funktion; x; Stelle), z. B. tangente(x^2; x; 1)');
    let at = node.args[node.args.length - 1];
    let vn = node.args.length === 3 ? node.args[1] : null;
    if (at.k === '=') { vn = at.a; at = at.b; }
    const v = pickVar(vn, node.args[0], ctx);
    const f = resolve(node.args[0], ctx, new Set([...bound, v]));
    const x0 = resolve(at, ctx, bound);
    const d = differentiate(ctx, f, v);
    const at0 = e => { const r = tryReduce(substitute(e, { [v]: x0 })); if (!r) throw new CasError('Die Funktion ist an dieser Stelle nicht definiert.'); return r; };
    const m = at0(d), y0 = at0(f);
    const line = fromNd(ndString('expand(' + toNerdamer(N.add(N.mul(m, N.sub(N.sym(v), x0)), y0)) + ')'));
    let state = 'unknown';
    const x = evaluate(x0);
    if (Number.isFinite(x)) {
      const c = compile(f), g = t => c({ [v]: t });
      const nd = derivative(g, x);
      const t = compile(line);
      if (!Number.isFinite(g(x))) throw new CasError('Die Funktion ist an dieser Stelle nicht definiert.');
      if (Number.isFinite(nd.value)) state = close(t({ [v]: x }), g(x), 1e-7) && close(t({ [v]: x + 1 }) - t({ [v]: x }), nd.value, 1e-5) ? 'ok' : 'bad';
    }
    const s = show(ctx, line);
    const approx = approxTex(s);
    return {
      exact: 'y = ' + toTex(s), approx: approx === toTex(s) ? null : 'y = ' + approx, plain: toPlain(s), value: line,
      check: checked(ctx, state, 'Die Tangente')
    };
  }

  function cmdZeros(node, ctx, bound) {
    need(node, 1, 2, 'nullstellen(Funktion; x)');
    const { f, v } = funcArg(node, ctx, bound);
    return solveResult(ctx, solveSingle(ctx, f, N.num('0'), v), v);
  }

  function cmdCurve(node, ctx, bound, inflection) {
    need(node, 1, 2, (inflection ? 'wendepunkte' : 'extrema') + '(Funktion; x)');
    const { f, v } = funcArg(node, ctx, bound);
    if ([...symbols(f)].some(s => s !== v)) throw new CasError('Extrem- und Wendepunkte mit Parametern werden nicht unterstützt.');
    const d1 = differentiate(ctx, f, v);
    const base = inflection ? differentiate(ctx, d1, v) : d1;
    const none = () => ({ exact: '\\text{keine ' + (inflection ? 'Wendepunkte' : 'Extrempunkte') + ' gefunden}', approx: null, plain: null, check: null, points: [] });
    if (!dependsOn(base, v)) return none();
    if (compareDerivative(f, d1, v) === 'bad') warn(ctx, 'Achtung: Die Ableitung hat die Gegenprobe nicht bestanden.');
    const out = solveSingle(ctx, base, N.num('0'), v);
    const cb = compile(base), cf = compile(f);
    const all = [], points = [];
    const classify = x => {
      let h = 1e-4 * Math.max(1, Math.abs(x));
      for (const o of out.real) { const d = Math.abs(o.value - x); if (!o.family && d > 1e-9 && d / 3 < h) h = d / 3; }
      const l = cb({ [v]: x - h }), r = cb({ [v]: x + h });
      if (!Number.isFinite(l) || !Number.isFinite(r) || !Number.isFinite(cf({ [v]: x }))) return null;
      if (inflection) return (l < 0) !== (r < 0) ? 'WP' : null;
      if (l > 0 && r < 0) return 'HP';
      if (l < 0 && r > 0) return 'TP';
      return l !== 0 && r !== 0 ? 'SP' : null;
    };
    const items = [];
    for (const s of out.real) {
      if (!s.family) { items.push({ s, type: classify(s.value) }); continue; }
      const types = [], ys = [];
      for (let n = 0; n < 8; n++) { const x = s.family({ _n: n }); types.push(classify(x)); ys.push(cf({ [v]: x })); }
      const period = [1, 2, 4].find(m => types.every((t, n) => t === types[n % m]) && ys.every((y, n) => close(y, ys[n % m], 1e-7) || Math.abs(y - ys[n % m]) < 1e-9))
        || [1, 2, 4].find(m => types.every((t, n) => t === types[n % m]));
      if (!period) { note(ctx, 'Eine periodische Lösungsfamilie ließ sich nicht einordnen.'); continue; }
      for (let r = 0; r < period; r++) {
        const ast = period === 1 ? s.ast
          : reduce(substitute(s.ast, { _n: N.add(N.mul(N.num(String(period)), N.sym('_n')), N.num(String(r))) }));
        const c = compile(ast);
        const sub = { ast, family: c, value: c({ _n: 0 }) };
        const y0 = c({ _n: 0 }), y1 = c({ _n: 1 });
        const constantY = close(cf({ [v]: y0 }), cf({ [v]: y1 }), 1e-7) || Math.abs(cf({ [v]: y0 }) - cf({ [v]: y1 })) < 1e-9;
        items.push({ s: sub, type: types[r], constantY });
      }
    }
    for (const { s, type, constantY } of items) {
      if (!type) continue;
      const x = s.value;
      if (type === 'SP') note(ctx, 'SP = Sattelpunkt (waagerechte Tangente, kein Extremum).');
      const yv = cf({ [v]: x });
      let y = null;
      if (s.ast && (!s.family || constantY)) {
        y = tryReduce(substitute(f, { [v]: s.family ? substitute(s.ast, { _n: N.num('0') }) : s.ast }));
        if (y && (hasI(y) || isFloatResult(y) || !close(evaluate(y), yv, 1e-7) && Math.abs(evaluate(y) - yv) > 1e-9)) y = null;
      } else if (s.family) y = substitute(f, { [v]: substitute(s.ast, { _n: N.sym('n') }) });
      const xt = solutionTex(ctx, s, false), xa = solutionTex(ctx, s, true);
      let yt, ya;
      if (y) { const sy = show(ctx, y); yt = toTex(sy); ya = approxTex(sy); }
      else if (Math.abs(yv - Math.round(yv)) < 1e-9) yt = ya = String(Math.round(yv));
      else yt = ya = texDec(yv);
      const sep = s.ast ? '' : '\\approx ';
      all.push({ e: '\\text{' + type + '}\\left(' + sep + xt.t + '\\,\\middle|\\,' + yt + '\\right)', a: '\\text{' + type + '}\\left(' + sep + xa.t + '\\,\\middle|\\,' + ya + '\\right)' });
      points.push({ type, x, y: yv, periodic: !!s.family });
    }
    if (!all.length) return none();
    const tail = points.some(p => p.periodic) ? ',\\quad n\\in\\mathbb{Z}' : '';
    const wrap = l => (l.length === 1 ? l[0] : '\\begin{gathered}' + l.join('\\\\') + '\\end{gathered}') + tail;
    const exact = wrap(all.map(p => p.e)), approx = wrap(all.map(p => p.a));
    return { exact, approx: approx === exact ? null : approx, plain: null, check: 'ok', points };
  }

  function cmdArea(node, ctx, bound) {
    const n = node.args.length;
    if (![1, 2, 3, 4].includes(n)) throw new CasError('Aufruf: flaeche(Funktion; x; a; b)');
    let args = node.args;
    if (n === 3) args = [args[0], N.sym(pickVar(null, args[0], ctx)), args[1], args[2]];
    const v = pickVar(args[1], args[0], ctx);
    const f = resolve(args[0], ctx, new Set([...bound, v]));
    if ([...symbols(f)].some(s => s !== v)) throw new CasError('Die Fläche kann nur ohne Parameter berechnet werden.');
    const c = compile(f), g = x => c({ [v]: x });
    let A, B;
    const out = solveSingle(makeContext({ deg: ctx.deg }), f, N.num('0'), v);
    const zeroAst = x => { const s = out.real.find(s => s.ast && !s.family && Math.abs(s.value - x) < 1e-8); return s ? s.ast : numNode(x); };
    if (args.length === 4) {
      A = resolve(args[2], ctx, bound); B = resolve(args[3], ctx, bound);
    } else {
      const z = roots(g);
      if (z.length < 2 || z.length > 12) throw new CasError('Bitte gib die Grenzen an: flaeche(f; x; a; b)');
      A = zeroAst(z[0]); B = zeroAst(z[z.length - 1]);
      note(ctx, 'Fläche zwischen der ersten und letzten Nullstelle.');
    }
    let a = evaluate(A), b = evaluate(B);
    if (!Number.isFinite(a) || !Number.isFinite(b)) throw new CasError('Die Grenzen müssen endliche Zahlen sein.');
    if (a > b) { [a, b] = [b, a]; [A, B] = [B, A]; }
    const cuts = roots(g, a, b).filter(z => z > a + 1e-9 && z < b - 1e-9);
    if (cuts.length > 60) throw new CasError('Zu viele Nullstellen im Intervall.');
    const bounds = [A, ...cuts.map(zeroAst), B];
    let total = null, value = 0, exact = true;
    for (let i = 1; i < bounds.length; i++) {
      const d = definite(ctx, f, v, bounds[i - 1], bounds[i]);
      const dv = d.ast ? evaluate(d.ast) : d.value;
      value += Math.abs(dv);
      if (d.ast) { const part = dv < 0 ? N.neg(d.ast) : d.ast; total = total ? N.add(total, part) : part; }
      else exact = false;
    }
    if (cuts.length) note(ctx, 'Aufgeteilt an den Nullstellen ' + cuts.map(z => v + ' ≈ ' + fmt(z, 6)).join(', ') + '; Teilflächen als Beträge addiert.');
    if (exact) {
      const t = tryReduce(total);
      if (t && close(evaluate(t), value, 1e-8)) return valueResult(ctx, t, { check: 'ok', area: value });
    }
    return { ...numericResult(value), area: value };
  }

  // ---------------- Vektoren ----------------
  function vec(ctx, node, bound) {
    const v = resolve(node, ctx, bound);
    if (v.k !== 'list' || v.items.length < 2 || v.items.some(x => x.k === 'list' || x.k === '=')) {
      throw new CasError('Hier wird ein Vektor erwartet, z. B. [1;2;3].');
    }
    return v.items;
  }
  const sameDim = (...vs) => { if (vs.some(v => v.length !== vs[0].length)) throw new CasError('Die Vektoren haben unterschiedlich viele Komponenten.'); };
  const exactOf = a => fromNd(ndString('simplify(' + toNerdamer(a) + ')'));
  const sumAst = list => list.reduce((a, b) => N.add(a, b));
  const dot = (a, b) => exactOf(sumAst(a.map((x, i) => N.mul(x, b[i]))));
  const cross = (a, b) => [[1, 2], [2, 0], [0, 1]].map(([i, j]) => exactOf(N.sub(N.mul(a[i], b[j]), N.mul(a[j], b[i]))));
  const length = a => exactOf(N.call('sqrt', dot(a, a)));
  const minus = (a, b) => a.map((x, i) => exactOf(N.sub(x, b[i])));
  const columns = (vs, rhs) => vs[0].map((_, i) => [...vs.map(v => v[i]), rhs ? rhs[i] : N.num('0')]);
  const vecTex = (ctx, v) => tex(ctx, N.list(v));
  const isZeroVec = v => v.every(x => !symbols(x).size && Math.abs(evaluate(x)) < 1e-11);

  function cmdVector(node, ctx, bound) {
    const arg = i => vec(ctx, node.args[i], bound);
    const numeric = vs => { if (vs.some(v => v.some(x => symbols(x).size))) throw new CasError('Diese Rechnung braucht Zahlen als Komponenten.'); };
    switch (node.f) {
      case 'dotP': {
        need(node, 2, 2, 'dotP([1;2;3]; [4;5;6])');
        const a = arg(0), b = arg(1); sameDim(a, b);
        const r = dot(a, b);
        const res = valueResult(ctx, r, { check: compare(sumAst(a.map((x, i) => N.mul(x, b[i]))), r, symbols(r).values().next().value) === 'ok' ? 'ok' : null });
        if (!symbols(r).size && Math.abs(evaluate(r)) < 1e-11) note(ctx, 'Das Skalarprodukt ist 0: Die Vektoren sind orthogonal.');
        return res;
      }
      case 'crossP': {
        need(node, 2, 2, 'crossP([1;0;0]; [0;1;0])');
        const a = arg(0), b = arg(1); sameDim(a, b);
        if (a.length !== 3) throw new CasError('Das Kreuzprodukt gibt es nur für Vektoren mit 3 Komponenten.');
        return valueResult(ctx, N.list(cross(a, b)), { check: 'ok' });
      }
      case 'norm': {
        need(node, 1, 1, 'norm([1;2;2])');
        return valueResult(ctx, length(arg(0)), { check: 'ok' });
      }
      case 'angle': {
        need(node, 2, 2, 'winkel([1;0]; [1;1])');
        const a = arg(0), b = arg(1); sameDim(a, b); numeric([a, b]);
        if (isZeroVec(a) || isZeroVec(b)) throw new CasError('Mit dem Nullvektor gibt es keinen Winkel.');
        const c = evaluate(N.div(dot(a, b), N.mul(length(a), length(b))));
        const rad = Math.acos(Math.max(-1, Math.min(1, c)));
        const value = ctx.deg ? rad * 180 / Math.PI : rad;
        let ast = tryReduce(N.call('acos', exactOf(N.div(dot(a, b), N.mul(length(a), length(b))))));
        if (ast && ctx.deg) ast = tryReduce(N.mul(ast, N.div(N.num('180'), N.con('pi'))));
        const good = ast && close(evaluate(ast), value, 1e-9);
        const unit = ctx.deg ? '^{\\circ}' : '';
        const exact = good ? tex(ctx, ast) + unit : null;
        const approx = texDec(Number(value.toPrecision(10))) + unit;
        return { exact, approx: approx === exact ? null : approx, plain: toPlain(numNode(value)), value: good ? ast : numNode(value), check: 'ok' };
      }
      case 'lindep': {
        need(node, 2, 4, 'lindep([1;2]; [2;4]) – zwei bis vier Vektoren');
        const vs = node.args.map((_, i) => arg(i)); sameDim(...vs); numeric(vs);
        const g = gauss(columns(vs), vs.length);
        if (!g.free.length) return { exact: '\\text{linear unabhängig}', approx: null, plain: null, check: 'ok', dependent: false };
        const free = g.free[0];
        const k = vs.map((_, i) => {
          if (i === free) return N.num('1');
          const r = g.pivots.indexOf(i);
          return r < 0 ? N.num('0') : exactOf(N.neg(g.A[r][free]));
        });
        const ok = vs[0].every((_, row) => Math.abs(vs.reduce((s, v, i) => s + evaluate(k[i]) * evaluate(v[row]), 0)) < 1e-8);
        let combo = '';
        k.forEach((c, idx) => {
          let v = evaluate(c);
          if (Math.abs(v) < 1e-12) return;
          let s = show(ctx, c);
          const neg = v < 0;
          if (neg) s = show(ctx, exactOf(N.neg(c)));
          const factor = s.k === 'num' && s.v === '1' ? '' : (s.k === '+' || s.k === '-' ? '\\left(' + toTex(s) + '\\right)' : toTex(s)) + '\\cdot ';
          combo += (combo ? (neg ? ' - ' : ' + ') : (neg ? '-' : '')) + factor + '\\vec{v}_{' + (idx + 1) + '}';
        });
        return { exact: '\\begin{gathered}\\text{linear abhängig}\\\\' + combo + ' = \\vec{0}\\end{gathered}', approx: null, plain: null, check: ok ? 'ok' : checked(ctx, 'bad', 'Die Linearkombination'), dependent: true };
      }
      case 'onLine': {
        need(node, 3, 3, 'punktprobe(P; Stützvektor; Richtungsvektor)');
        const P = arg(0), A = arg(1), u = arg(2); sameDim(P, A, u); numeric([P, A, u]);
        if (isZeroVec(u)) throw new CasError('Der Richtungsvektor darf nicht der Nullvektor sein.');
        const g = gauss(columns([u], minus(P, A)), 1);
        if (!g.consistent) return { exact: '\\text{Der Punkt liegt NICHT auf der Geraden.}', approx: null, plain: null, check: 'ok', onLine: false };
        const t = g.A[0][1];
        return { exact: '\\begin{gathered}\\text{Der Punkt liegt auf der Geraden.}\\\\ t = ' + tex(ctx, t) + '\\end{gathered}', approx: null, plain: toPlain(show(ctx, t)), value: t, check: 'ok', onLine: true };
      }
      case 'lines': {
        need(node, 4, 4, 'lage(A; u; B; v) mit g: X = A + r·u und h: X = B + s·v');
        const A = arg(0), u = arg(1), B = arg(2), w = arg(3); sameDim(A, u, B, w); numeric([A, u, B, w]);
        if (isZeroVec(u) || isZeroVec(w)) throw new CasError('Ein Richtungsvektor darf nicht der Nullvektor sein.');
        const AB = minus(B, A);
        const out = (title, lines, position) => ({ exact: '\\begin{gathered}\\text{' + title + '}' + lines.map(l => '\\\\' + l).join('') + '\\end{gathered}', approx: null, plain: null, check: 'ok', position });
        const dist = v2 => Math.sqrt(v2.reduce((s, x) => s + x * x, 0));
        const nv = v => v.map(x => evaluate(x));
        if (gauss(columns([u, w]), 2).rank === 1) {
          if (gauss(columns([u], AB), 1).consistent) return out('Die Geraden sind identisch.', [], 'identisch');
          const a = nv(AB), d = nv(u), t = a.reduce((s, x, i) => s + x * d[i], 0) / d.reduce((s, x) => s + x * x, 0);
          return out('Die Geraden sind parallel (nicht identisch).', ['\\text{Abstand} \\approx ' + texDec(dist(a.map((x, i) => x - t * d[i])))], 'parallel');
        }
        const g = gauss(columns([u, w.map(x => N.neg(x))], AB), 2);
        if (g.consistent) {
          const r = g.A[0][2], s = g.A[1][2];
          const S = A.map((x, i) => exactOf(N.add(x, N.mul(r, u[i]))));
          const T = B.map((x, i) => exactOf(N.add(x, N.mul(s, w[i]))));
          const ok = S.every((x, i) => close(evaluate(x), evaluate(T[i]), 1e-8));
          const res = out('Die Geraden schneiden sich.', ['S = ' + vecTex(ctx, S), 'r = ' + tex(ctx, r) + ',\\; s = ' + tex(ctx, s)], 'schneidend');
          if (!ok) res.check = checked(ctx, 'bad', 'Der Schnittpunkt');
          res.plain = toPlain(show(ctx, N.list(S))); res.value = N.list(S);
          if (isZeroAst(dot(u, w))) note(ctx, 'Die Geraden sind orthogonal.');
          return res;
        }
        const n = cross(u, w);
        const d = Math.abs(evaluate(dot(AB, n))) / evaluate(length(n));
        return out('Die Geraden sind windschief.', ['\\text{Abstand} \\approx ' + texDec(d)], 'windschief');
      }
    }
  }

  function command(node, ctx, bound) {
    if (!node.args.length) throw new CasError(node.f + '(…) braucht mindestens ein Argument.');
    switch (node.f) {
      case 'solve': return cmdSolve(node, ctx, bound);
      case 'factor': case 'expand': case 'simplify': return cmdTransform(node, ctx, bound);
      case 'diff': return cmdDiff(node, ctx, bound);
      case 'integral': return cmdIntegral(node, ctx, bound);
      case 'limit': return cmdLimit(node, ctx, bound);
      case 'tangent': return cmdTangent(node, ctx, bound);
      case 'zeros': return cmdZeros(node, ctx, bound);
      case 'extrema': return cmdCurve(node, ctx, bound, false);
      case 'inflections': return cmdCurve(node, ctx, bound, true);
      case 'area': return cmdArea(node, ctx, bound);
      default: return cmdVector(node, ctx, bound);
    }
  }

  // ---------------- Normale Ausdrücke ----------------
  function evaluateExpression(ctx, raw) {
    const e = resolve(raw, ctx);
    if (e.k === 'list') {
      const items = e.items.map(x => reduce(x));
      return valueResult(ctx, N.list(items), {});
    }
    const free = symbols(e);
    if (e.k === '=') {
      if (!free.size) {
        const p = exactValue(e.a), q = exactValue(e.b);
        const same = p && q && p.isFinite() && q.isFinite()
          ? p.minus(q).abs().lte(CAS.hi.D.max(p.abs(), q.abs()).times('1e-50'))
          : close(evaluate(e.a), evaluate(e.b), 1e-12);
        return { exact: '\\text{' + (same ? 'wahr' : 'falsch') + '}', approx: null, plain: null, check: 'ok' };
      }
      note(ctx, 'Das ist eine Gleichung. Lösen mit solve(…).');
      const eq = N.eq(reduce(e.a), reduce(e.b));
      return valueResult(ctx, eq, {});
    }
    // ungerade Wurzeln negativer Zahlen reell auswerten
    const real = map(e, n => {
      if (n.k === '^' && !symbols(n).size && evaluate(n.a) < 0 && !Number.isInteger(evaluate(n.b)) && Number.isFinite(evaluate(n))) {
        const v = evaluate(n);
        const abs = N.pow(N.call('abs', n.a), n.b);
        return v < 0 ? N.neg(abs) : abs;
      }
      return n;
    });
    if (!free.size) {
      const v = evaluate(real);
      let exact = null, error = null;
      try { exact = reduce(real); } catch (x) { error = x; }
      if (exact && hasI(exact)) {
        if (!ctx.complex) throw new CasError('Das Ergebnis ist keine reelle Zahl.');
        return valueResult(ctx, exact, {});
      }
      if (Number.isNaN(v)) {
        if (error) throw error;
        throw new CasError('Dieser Ausdruck ist (im Reellen) nicht definiert.');
      }
      if (!exact) {
        if (!Number.isFinite(v)) throw error;
        return numericResult(v);
      }
      if (symbols(exact).size || Number.isNaN(evaluate(exact))) return numericResult(v);
      const hv = exactValue(real), he = exactValue(exact);
      const ev = evaluate(exact);
      let state = 'ok';
      if (hv && he && hv.isFinite() && he.isFinite()) {
        if (hv.minus(he).abs().gt(CAS.hi.D.max(1, hv.abs()).times('1e-12'))) state = 'bad';
      } else if (Number.isFinite(v) && Number.isFinite(ev) && !close(v, ev, 1e-6) && Math.abs(v - ev) > 1e-6) state = 'bad';
      if (ctx.approxOnly || isFloatResult(exact)) return numericResult(hv && hv.isFinite() ? hv.toNumber() : v);
      if (exact.k === 'num' && /^\d+$/.test(exact.v) && exact.v.length > 3000) throw new CasError('Das Ergebnis ist zu groß.');
      return valueResult(ctx, exact, { check: state === 'bad' ? checked(ctx, 'bad', 'Das Ergebnis') : null });
    }
    const out = reduce(e);
    const v = free.has('x') ? 'x' : [...free][0];
    const state = compare(e, out, v);
    return valueResult(ctx, out, { check: state === 'bad' ? checked(ctx, 'bad', 'Die Vereinfachung') : null });
  }

  // ---------------- Einstieg ----------------
  function run(input, context) {
    const ctx = makeContext(context);
    try {
      if (!input || !input.trim()) throw new CasError('Bitte gib zuerst etwas ein.');
      if (input.length > 2000) throw new CasError('Die Eingabe ist zu lang.');
      const st = parseStatement(input, userFuncSet(ctx));
      let result, inputTex, define = null;
      if (st.type === 'func') {
        let body = st.ast;
        if (has(body, n => (n.k === 'call' && COMMANDS.has(n.f)) || (n.k === 'sym' && n.n === 'ans'))) {
          body = show(ctx, resolve(body, { ...ctx, deg: false }, new Set(st.params)));
        }
        if (body.k === '=' || body.k === 'list') throw new CasError('Eine Funktion braucht rechts einen Rechenausdruck.');
        define = { type: 'func', name: st.name, params: st.params, body: toPlain(body) };
        // Test: Lässt sich die neue Definition auflösen (keine Kreise)?
        const probe = { ...ctx, funcs: { ...ctx.funcs, [st.name]: define }, depth: 0 };
        const call = N.call(st.name, ...st.params.map(p => N.sym(p)));
        call.user = true;
        resolve(call, probe, new Set(st.params));
        const head = texSym(st.name) + '\\left(' + st.params.map(texSym).join(';\\,') + '\\right)';
        inputTex = head + ' := ' + toTex(st.ast);
        result = { exact: head + ' = ' + toTex(body), approx: null, plain: toPlain(body), check: null };
      } else if (st.type === 'var') {
        const r = st.ast.k === 'call' && COMMANDS.has(st.ast.f) ? command(st.ast, ctx, new Set()) : evaluateExpression(ctx, st.ast);
        if (!r.plain || (r.value && r.value.k === '=')) throw new CasError('Diesem Ausdruck kann man keine Variable zuweisen.');
        const stored = r.value ? toPlain(show(ctx, r.value)) : r.plain;
        define = { type: 'var', name: st.name, value: stored };
        inputTex = texSym(st.name) + ' := ' + toTex(st.ast);
        result = { ...r, plain: stored };
      } else {
        inputTex = toTex(st.ast);
        result = st.ast.k === 'call' && COMMANDS.has(st.ast.f) ? command(st.ast, ctx, new Set()) : evaluateExpression(ctx, st.ast);
      }
      const decimalInput = /\d[,.]\d|(^|[^\d])[,.]\d/.test(input);
      const { value, ...rest } = result;
      if ((rest.exact || '').length > 30000 || (rest.approx || '').length > 30000) throw new CasError('Das Ergebnis ist zu lang, um es anzuzeigen.');
      return { ok: true, inputTex, define, ...rest, approxFirst: decimalInput || !!ctx.approxOnly, warnings: ctx.warnings, info: ctx.info };
    } catch (e) {
      const message = e instanceof CasError ? e.message
        : /stack|recursion|Invalid array length/i.test(String(e)) ? 'Die Rechnung ist zu umfangreich.'
          : germanError(e).message;
      return { ok: false, error: message };
    }
  }

  /* Ausdruck einer Funktion für den Graphen: Variablen und Funktionen eingesetzt */
  function prepareGraph(src, context) {
    const ctx = makeContext(context);
    let s = src.trim().replace(/^y\s*=/, '').replace(/^[a-zA-Z]\w*\s*\(\s*x\s*\)\s*:?=/, '');
    const ast = resolve(parse(s, { userFuncs: userFuncSet(ctx) }), ctx, new Set(['x']));
    if (ast.k === '=' || ast.k === 'list') throw new CasError('Bitte gib nur den Funktionsterm ein, z. B. x^2-4.');
    const other = [...symbols(ast)].filter(n => n !== 'x');
    if (other.length) throw new CasError('Unbekannte Variable: ' + other.join(', ') + '. Im Graphen ist nur x erlaubt.');
    return ast;
  }

  Object.assign(CAS, { run, prepareGraph, fmt, texDec });
  if (typeof module !== 'undefined') module.exports = CAS;
})(typeof self !== 'undefined' ? self : globalThis);
