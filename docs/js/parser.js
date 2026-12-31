/* Parser für die deutsche Eingabe, Ausgabe als LaTeX, Klartext und nerdamer-Syntax. */
(function (root) {
  'use strict';
  const CAS = root.CAS || (root.CAS = {});

  class CasError extends Error {
    constructor(msg) { super(msg); this.name = 'CasError'; }
  }

  // ---------- Knoten ----------
  const N = {
    num: v => ({ k: 'num', v: String(v) }),
    sym: n => ({ k: 'sym', n }),
    con: n => ({ k: 'const', n }),
    bin: (k, a, b) => ({ k, a, b }),
    add: (a, b) => ({ k: '+', a, b }),
    sub: (a, b) => ({ k: '-', a, b }),
    mul: (a, b) => ({ k: '*', a, b }),
    div: (a, b) => ({ k: '/', a, b }),
    pow: (a, b) => ({ k: '^', a, b }),
    neg: a => ({ k: 'neg', a }),
    call: (f, ...args) => ({ k: 'call', f, args }),
    list: items => ({ k: 'list', items }),
    eq: (a, b) => ({ k: '=', a, b })
  };

  // Name in der Eingabe -> interner Funktionsname
  const FUNCS = {
    sin: 'sin', cos: 'cos', tan: 'tan',
    asin: 'asin', acos: 'acos', atan: 'atan', arcsin: 'asin', arccos: 'acos', arctan: 'atan',
    sinh: 'sinh', cosh: 'cosh', tanh: 'tanh',
    ln: 'ln', log: 'log', lg: 'log', exp: 'exp', sqrt: 'sqrt', wurzel: 'sqrt', root: 'root', abs: 'abs', betrag: 'abs',
    sign: 'sign', floor: 'floor', ceil: 'ceil', round: 'round', runden: 'round',
    ncr: 'nCr', npr: 'nPr', ggt: 'gcd', gcd: 'gcd', kgv: 'lcm', lcm: 'lcm', mod: 'mod',
    binompdf: 'binompdf', binomcdf: 'binomcdf', normpdf: 'normpdf', normcdf: 'normcdf', invnorm: 'invnorm',
    solve: 'solve', 'löse': 'solve', loese: 'solve',
    factor: 'factor', faktorisiere: 'factor', expand: 'expand', ausmultipliziere: 'expand',
    simplify: 'simplify', vereinfache: 'simplify',
    diff: 'diff', ableitung: 'diff',
    integral: 'integral', integrate: 'integral', defint: 'integral', '∫': 'integral',
    limit: 'limit', lim: 'limit', grenzwert: 'limit',
    tangente: 'tangent', tangent: 'tangent',
    nullstellen: 'zeros', zeros: 'zeros',
    extrema: 'extrema', extremstellen: 'extrema', extrempunkte: 'extrema',
    wendepunkte: 'inflections', wendestellen: 'inflections',
    flaeche: 'area', 'fläche': 'area', area: 'area',
    erf: 'erf', cbrt: 'cbrt', sec: 'sec', csc: 'csc', cot: 'cot', asinh: 'asinh', acosh: 'acosh', atanh: 'atanh',
    lindep: 'lindep', linabh: 'lindep', punktprobe: 'onLine', lage: 'lines', geraden: 'lines',
    dotp: 'dotP', skalarprodukt: 'dotP', crossp: 'crossP', kreuzprodukt: 'crossP',
    norm: 'norm', winkel: 'angle', angle: 'angle'
  };

  const GREEK = { α: 'alpha', β: 'beta', γ: 'gamma_', δ: 'delta', λ: 'lambda', μ: 'mu', σ: 'sigma', φ: 'phi', θ: 'theta' };
  const SUP = { '²': '2', '³': '3', '⁴': '4' };

  function tokenize(s) {
    const t = [];
    let i = 0;
    const isDigit = c => c >= '0' && c <= '9';
    const isLetter = c => /[A-Za-zÄÖÜäöüß_αβγδλμσφθ]/.test(c);
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if (isDigit(c) || ((c === ',' || c === '.') && isDigit(s[i + 1] || ''))) {
        if ((c === ',' || c === '.') && t.length && (t[t.length - 1].t === 'num')) {
          throw new CasError('Eine Zahl darf nur ein Dezimalkomma enthalten. Trenne Argumente mit einem Semikolon (;).');
        }
        let j = i, seen = false;
        while (j < s.length && (isDigit(s[j]) || (!seen && (s[j] === ',' || s[j] === '.') && isDigit(s[j + 1] || '')))) {
          if (!isDigit(s[j])) seen = true;
          j++;
        }
        const v = s.slice(i, j).replace(',', '.');
        // Zehnerpotenz-Schreibweise wie 1,2E-7
        const exp = s.slice(j).match(/^E([+-]?)(\d+)/);
        if (exp) {
          t.push({ t: '(' }, { t: 'num', v }, { t: '*' }, { t: 'num', v: '10' }, { t: '^' }, { t: '(' });
          if (exp[1] === '-') t.push({ t: '-' });
          t.push({ t: 'num', v: exp[2] }, { t: ')' }, { t: ')' });
          i = j + exp[0].length; continue;
        }
        t.push({ t: 'num', v });
        i = j; continue;
      }
      if (isLetter(c)) {
        let j = i + 1;
        while (j < s.length && (isLetter(s[j]) || isDigit(s[j]))) j++;
        let v = s.slice(i, j);
        if (v.length === 1 && GREEK[v]) v = GREEK[v];
        t.push({ t: 'id', v });
        i = j; continue;
      }
      if (c === ':' && s[i + 1] === '=') { t.push({ t: ':=' }); i += 2; continue; }
      if (c === '·' || c === '×' || c === '⋅') { t.push({ t: '*' }); i++; continue; }
      if (c === '÷' || c === ':') { t.push({ t: '/' }); i++; continue; }
      if (c === '−' || c === '–') { t.push({ t: '-' }); i++; continue; }
      if (c === 'π') { t.push({ t: 'id', v: 'pi' }); i++; continue; }
      if (c === '∞') { t.push({ t: 'id', v: 'inf' }); i++; continue; }
      if (c === '√') { t.push({ t: '√' }); i++; continue; }
      if (c === '∫') { t.push({ t: 'id', v: '∫' }); i++; continue; }
      if (SUP[c]) { t.push({ t: 'sup', v: SUP[c] }); i++; continue; }
      if ('+-*/^!=();[]{}|\''.includes(c)) { t.push({ t: c }); i++; continue; }
      if (c === ',') throw new CasError('Unerwartetes Komma. Das Komma ist nur das Dezimalzeichen; trenne Argumente mit einem Semikolon (;).');
      if (c === '<' || c === '>' || c === '≤' || c === '≥') throw new CasError('Ungleichungen werden nicht unterstützt.');
      throw new CasError('Das Zeichen „' + c + '“ kenne ich nicht.');
    }
    t.push({ t: 'end' });
    return t;
  }

  const SHOW = { end: 'das Ende der Eingabe' };
  const show = tk => SHOW[tk.t] || '„' + (tk.v !== undefined ? tk.v : tk.t) + '“';

  /* opts.internal: Ausgabe von nerdamer lesen (log = natürlicher Logarithmus). opts.userFuncs: Set eigener Funktionen. */
  function parse(src, opts = {}) {
    const tk = tokenize(src);
    let p = 0, depth = 0;
    const peek = () => tk[p];
    const next = () => tk[p++];
    const eat = type => {
      if (peek().t !== type) {
        if (type === ')') throw new CasError('Es fehlt eine schließende Klammer „)“.');
        throw new CasError('Hier wird „' + type + '“ erwartet, gefunden wurde ' + show(peek()) + '.');
      }
      return next();
    };
    const userFuncs = opts.userFuncs || new Set();

    function equation() {
      const a = expr();
      if (peek().t === '=') { next(); return N.eq(a, expr()); }
      return a;
    }
    function expr() {
      if (++depth > 150) throw new CasError('Der Ausdruck ist zu tief verschachtelt.');
      let a = term();
      while (peek().t === '+' || peek().t === '-') {
        const op = next().t;
        a = N.bin(op, a, term());
      }
      depth--;
      return a;
    }
    function term() {
      let a = unary();
      for (;;) {
        const t = peek().t;
        if (t === '*' || t === '/') { next(); a = N.bin(t, a, unary()); }
        else if (t === 'id' || t === '(' || t === '√') a = N.mul(a, power());
        else if (t === 'num') throw new CasError('Vor der Zahl „' + peek().v.replace('.', ',') + '“ fehlt ein Rechenzeichen.');
        else return a;
      }
    }
    function unary() {
      if (peek().t === '-') { next(); return N.neg(unary()); }
      if (peek().t === '+') { next(); return unary(); }
      return power();
    }
    function power() {
      let a = postfix();
      if (peek().t === '^') { next(); a = N.pow(a, unary()); }
      return a;
    }
    function postfix() {
      let a = primary();
      for (;;) {
        if (peek().t === '!') { next(); a = { k: '!', a }; }
        else if (peek().t === 'sup') a = N.pow(a, N.num(next().v));
        else return a;
      }
    }
    function argList(close) {
      const args = [];
      if (peek().t === close) { next(); return args; }
      for (;;) {
        args.push(equation());
        if (peek().t === ';') { next(); continue; }
        eat(close);
        return args;
      }
    }
    function primary() {
      const t = next();
      switch (t.t) {
        case 'num': return N.num(t.v);
        case '(': { const e = equation(); if (peek().t === ';') throw new CasError('Ein Semikolon trennt nur Argumente von Funktionen oder Einträge in [ ] bzw. { }.'); eat(')'); return e; }
        case '[': return N.list(argList(']'));
        case '{': return N.list(argList('}'));
        case '|': { const e = expr(); eat('|'); return N.call('abs', e); }
        case '√': return N.call('sqrt', unary());
        case 'id': return ident(t.v);
        case 'end': throw new CasError('Die Eingabe ist unvollständig.');
        default: throw new CasError('Hier passt ' + show(t) + ' nicht.');
      }
    }
    function ident(name) {
      const low = name.toLowerCase();
      if (name === 'pi' || name === 'Pi' || name === 'PI') return N.con('pi');
      if (name === 'e') return N.con('e');
      if (name === 'i') return N.con('i');
      if (low === 'inf' || low === 'unendlich' || name === 'Infinity' || name === 'Inf') return N.con('inf');
      let primes = 0;
      while (peek().t === '\'') { next(); primes++; }
      if (userFuncs.has(name)) {
        if (peek().t !== '(') throw new CasError('Nach der Funktion ' + name + ' fehlt eine Klammer, z. B. ' + name + '(x).');
        next();
        const node = N.call(name, ...argList(')'));
        node.user = true;
        if (primes) node.primes = primes;
        return node;
      }
      if (primes) throw new CasError('Die Funktion ' + name + ' ist nicht definiert.');
      let fn = Object.prototype.hasOwnProperty.call(FUNCS, low) ? FUNCS[low] : null;
      if (opts.internal && name === 'log') fn = 'ln';
      if (opts.internal && name === 'log10') fn = 'log';
      if (fn) {
        if (peek().t !== '(') throw new CasError('Nach „' + name + '“ fehlt eine Klammer, z. B. ' + name + '(x).');
        next();
        return N.call(fn, ...argList(')'));
      }
      if (/^[fgh]$/.test(name) && peek().t === '(') {
        throw new CasError('Die Funktion ' + name + ' ist noch nicht definiert. Beispiel: ' + name + '(x):=x^2-4');
      }
      // Unbekannte Funktion in der Ausgabe des Rechenkerns (z. B. Ci, Ei) nicht als Produkt missverstehen
      if (opts.internal && peek().t === '(') throw new CasError('Das Ergebnis enthält die Sonderfunktion ' + name + ', die nicht unterstützt wird.');
      return N.sym(name);
    }

    const out = equation();
    if (peek().t !== 'end') {
      if (peek().t === ';') throw new CasError('Das Semikolon trennt nur Argumente von Funktionen oder Einträge in [ ] bzw. { }.');
      if (peek().t === ')') throw new CasError('Es gibt eine schließende Klammer „)“ zu viel.');
      if (peek().t === ':=') throw new CasError('„:=“ ist nur ganz am Anfang erlaubt, z. B. f(x):=x^2 oder a:=5.');
      throw new CasError('Nach dem Ausdruck steht noch ' + show(peek()) + '.');
    }
    return out;
  }

  /* Eine ganze Eingabezeile, inklusive Definitionen. */
  function parseStatement(src, userFuncs) {
    const i = src.indexOf(':=');
    if (i < 0) return { type: 'expr', ast: parse(src, { userFuncs }) };
    const lhs = src.slice(0, i).trim(), rhs = src.slice(i + 2);
    const m = lhs.match(/^([A-Za-zÄÖÜäöü_][A-Za-z0-9_]*)\s*(?:\(([^()]*)\))?$/);
    if (!m) throw new CasError('Links von „:=“ muss ein Name stehen, z. B. a:=5 oder f(x):=x^2-4.');
    const name = m[1];
    if (['e', 'i', 'pi', 'ans', 'inf'].includes(name) || Object.prototype.hasOwnProperty.call(FUNCS, name.toLowerCase())) {
      throw new CasError('„' + name + '“ ist vergeben und kann nicht neu definiert werden.');
    }
    if (m[2] === undefined) return { type: 'var', name, ast: parse(rhs, { userFuncs }) };
    const params = m[2].split(';').map(s => s.trim());
    if (!params.every(s => /^[A-Za-z][A-Za-z0-9_]*$/.test(s) && !['e', 'i', 'pi'].includes(s))) {
      throw new CasError('Parameter müssen Namen sein, mehrere trennst du mit Semikolon: f(x;y):=x*y');
    }
    const others = new Set(userFuncs); others.delete(name);
    return { type: 'func', name, params, ast: parse(rhs, { userFuncs: others }) };
  }

  // ---------- Hilfen ----------
  function map(node, fn) {
    let n = node;
    if (n.a) n = { ...n, a: map(n.a, fn), ...(n.b ? { b: map(n.b, fn) } : {}) };
    else if (n.args) n = { ...n, args: n.args.map(x => map(x, fn)) };
    else if (n.items) n = { ...n, items: n.items.map(x => map(x, fn)) };
    return fn(n);
  }
  function walk(node, fn) {
    fn(node);
    if (node.a) walk(node.a, fn);
    if (node.b) walk(node.b, fn);
    if (node.args) node.args.forEach(x => walk(x, fn));
    if (node.items) node.items.forEach(x => walk(x, fn));
  }
  function symbols(node) {
    const s = new Set();
    walk(node, n => { if (n.k === 'sym') s.add(n.n); });
    return s;
  }
  const has = (node, pred) => { let r = false; walk(node, n => { if (pred(n)) r = true; }); return r; };
  const dependsOn = (node, name) => has(node, n => n.k === 'sym' && n.n === name);
  function substitute(node, bindings) {
    return map(node, n => (n.k === 'sym' && Object.prototype.hasOwnProperty.call(bindings, n.n)) ? bindings[n.n] : n);
  }

  // ---------- nerdamer-Syntax ----------
  function toNerdamer(n) {
    switch (n.k) {
      case 'num': return n.v.startsWith('-') ? '(' + n.v + ')' : n.v;
      case 'sym': return n.n;
      case 'const': return n.n === 'inf' ? 'Infinity' : n.n;
      case 'neg': return '(-' + toNerdamer(n.a) + ')';
      case '!': return 'factorial(' + toNerdamer(n.a) + ')';
      case '=': return toNerdamer(n.a) + '=' + toNerdamer(n.b);
      case '+': case '-': case '*': case '/': case '^':
        return '(' + toNerdamer(n.a) + n.k + toNerdamer(n.b) + ')';
      case 'call': {
        const a = n.args.map(toNerdamer);
        switch (n.f) {
          case 'ln': return 'log(' + a[0] + ')';
          case 'log': return '(log(' + a[0] + ')/log(' + (a[1] || '10') + '))';
          case 'exp': return '(e^(' + a[0] + '))';
          case 'sqrt': return 'sqrt(' + a[0] + ')';
          case 'root': return '((' + a[0] + ')^(1/(' + a[1] + ')))';
          case 'cbrt': return '((' + a[0] + ')^(1/3))';
          default: return n.f + '(' + a.join(',') + ')';
        }
      }
      default: throw new CasError('Listen sind an dieser Stelle nicht erlaubt.');
    }
  }

  // ---------- Schöne Darstellung ----------
  const PREC = { '=': 0, '+': 1, '-': 1, neg: 2, '*': 3, '/': 3, '^': 4, '!': 5 };
  const precOf = n => (n.k in PREC ? PREC[n.k] : 9);

  const TEXNAME = { alpha: '\\alpha', beta: '\\beta', gamma_: '\\gamma', delta: '\\delta', lambda: '\\lambda', mu: '\\mu', sigma: '\\sigma', phi: '\\varphi', theta: '\\theta' };
  function texSym(s) {
    if (TEXNAME[s]) return TEXNAME[s];
    const m = s.match(/^([A-Za-z]+?)_?(\d+)$/);
    if (m) return texSym(m[1]) + '_{' + m[2] + '}';
    const u = s.match(/^([A-Za-z]+)_([A-Za-z0-9]+)$/);
    if (u) return texSym(u[1]) + '_{\\mathrm{' + u[2] + '}}';
    return s.length === 1 ? s : '\\mathit{' + s.replace(/_/g, '\\_') + '}';
  }
  const texNum = v => String(v).replace('.', '{,}');

  const TEXFN = { sin: '\\sin', cos: '\\cos', tan: '\\tan', sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh', ln: '\\ln', sec: '\\sec', csc: '\\csc', cot: '\\cot' };
  const TEXOP = { asin: 'arcsin', acos: 'arccos', atan: 'arctan', sign: 'sgn', gcd: 'ggT', lcm: 'kgV', atanh: 'artanh', asinh: 'arsinh', acosh: 'arcosh', erf: 'erf' };

  function paren(s) { return '\\left(' + s + '\\right)'; }

  function toTex(n, ctx = 0) {
    let s;
    switch (n.k) {
      case 'num': s = texNum(n.v); break;
      case 'sym': s = texSym(n.n); break;
      case 'const': s = n.n === 'pi' ? '\\pi' : n.n === 'inf' ? '\\infty' : n.n === 'e' ? 'e' : 'i'; break;
      case 'neg': s = '-' + toTex(n.a, 3); break;
      case '+': s = toTex(n.a, 1) + '+' + toTex(n.b, n.b.k === 'neg' ? 3 : 1); break;
      case '-': s = toTex(n.a, 1) + '-' + toTex(n.b, 3); break;
      case '*': {
        const a = toTex(n.a, 3), b = toTex(n.b, n.b.k === 'neg' ? 4 : 3);
        const dot = /^[0-9]/.test(b) || (n.a.k !== 'num' && n.b.k === 'num') || /^\\frac\{[0-9]/.test(b);
        const thin = n.a.k === 'sym' && n.b.k === 'sym';
        s = a + (dot ? ' \\cdot ' : thin ? ' \\cdot ' : '\\, ') + b;
        break;
      }
      case '/': s = '\\frac{' + toTex(n.a) + '}{' + toTex(n.b) + '}'; break;
      case '^': {
        const base = (n.a.k === 'call' || n.a.k === '/' || n.a.k === '^') && n.a.f !== 'sqrt' && n.a.f !== 'abs'
          ? paren(toTex(n.a)) : toTex(n.a, 5);
        s = '{' + base + '}^{' + toTex(n.b) + '}';
        break;
      }
      case '!': s = toTex(n.a, 5) + '!'; break;
      case '=': s = toTex(n.a) + ' = ' + toTex(n.b); break;
      case 'list': s = '\\begin{pmatrix}' + n.items.map(x => toTex(x)).join('\\\\') + '\\end{pmatrix}'; break;
      case 'call': s = texCall(n); break;
      default: s = '?';
    }
    return precOf(n) < ctx ? paren(s) : s;
  }

  function texCall(n) {
    const a = n.args.map(x => toTex(x));
    const join = () => a.join(';\\,');
    if (n.f === 'solve') {
      const set = x => (x.k === 'list' ? '\\left\\{' + x.items.map(i => toTex(i)).join(';\\;') + '\\right\\}' : toTex(x));
      return '\\operatorname{solve}' + paren(n.args.map(set).join(';\\,'));
    }
    switch (n.f) {
      case 'sqrt': return '\\sqrt{' + a[0] + '}';
      case 'root': return '\\sqrt[' + a[1] + ']{' + a[0] + '}';
      case 'cbrt': return '\\sqrt[3]{' + a[0] + '}';
      case 'abs': return '\\left|' + a[0] + '\\right|';
      case 'exp': return '{e}^{' + a[0] + '}';
      case 'ln':
        if (n.args[0] && n.args[0].k === 'call' && n.args[0].f === 'abs') return '\\ln' + a[0];
        break;
      case 'log':
        if (a.length === 2) return '\\log_{' + a[1] + '}' + paren(a[0]);
        return '\\log_{10}' + paren(a[0]);
      case 'floor': return '\\left\\lfloor ' + a[0] + '\\right\\rfloor';
      case 'ceil': return '\\left\\lceil ' + a[0] + '\\right\\rceil';
      case 'nCr': if (a.length === 2) return '\\binom{' + a[0] + '}{' + a[1] + '}'; break;
      case 'diff':
        if (a.length >= 1) {
          const v = a[1] || 'x', ord = a[2];
          return (ord ? '\\frac{d^{' + ord + '}}{d' + v + '^{' + ord + '}}' : '\\frac{d}{d' + v + '}') + paren(a[0]);
        }
        break;
      case 'integral':
        if (a.length === 4) return '\\int_{' + a[2] + '}^{' + a[3] + '}' + paren(a[0]) + '\\, d' + a[1];
        if (a.length <= 2 && a.length) return '\\int ' + paren(a[0]) + '\\, d' + (a[1] || 'x');
        break;
      case 'limit':
        if (a.length >= 3) {
          const dir = n.args[3] ? toPlain(n.args[3]) : '';
          return '\\lim_{' + a[1] + ' \\to ' + a[2] + (dir === '1' ? '^{+}' : dir === '-1' ? '^{-}' : '') + '}' + paren(a[0]);
        }
        break;
    }
    if (n.user) return texSym(n.f) + '\''.repeat(n.primes || 0) + paren(join());
    if (TEXFN[n.f]) return TEXFN[n.f] + paren(join());
    return '\\operatorname{' + (TEXOP[n.f] || n.f) + '}' + paren(join());
  }

  /* Klartext in Eingabeschreibweise (Dezimalkomma, Semikolon). */
  function toPlain(n, ctx = 0) {
    let s;
    switch (n.k) {
      case 'num': s = n.v.replace('.', ','); if (n.v.startsWith('-') && ctx > 1) return '(' + s + ')'; break;
      case 'sym': s = n.n === 'gamma_' ? 'γ' : n.n; break;
      case 'const': s = n.n === 'pi' ? 'π' : n.n === 'inf' ? '∞' : n.n; break;
      case 'neg': s = '-' + toPlain(n.a, 3); break;
      case '+': s = toPlain(n.a, 1) + '+' + toPlain(n.b, n.b.k === 'neg' ? 3 : 1); break;
      case '-': s = toPlain(n.a, 1) + '-' + toPlain(n.b, 3); break;
      case '*': s = toPlain(n.a, 3) + '*' + toPlain(n.b, 4); break;
      case '/': s = toPlain(n.a, 3) + '/' + toPlain(n.b, 4); break;
      case '^': s = toPlain(n.a, 5) + '^' + toPlain(n.b, 5); break;
      case '!': s = toPlain(n.a, 5) + '!'; break;
      case '=': s = toPlain(n.a) + '=' + toPlain(n.b); break;
      case 'list': s = '[' + n.items.map(x => toPlain(x)).join(';') + ']'; break;
      case 'call': s = n.f + '\''.repeat(n.primes || 0) + '(' + n.args.map(x => toPlain(x)).join(';') + ')'; break;
      default: s = '?';
    }
    return precOf(n) < ctx ? '(' + s + ')' : s;
  }

  Object.assign(CAS, { CasError, N, parse, parseStatement, map, walk, symbols, has, dependsOn, substitute, toNerdamer, toTex, toPlain, texSym, FUNCS });
  if (typeof module !== 'undefined') module.exports = CAS;
})(typeof self !== 'undefined' ? self : globalThis);
