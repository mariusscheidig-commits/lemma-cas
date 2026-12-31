'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const CAS = require('../docs/js/engine.js');
require('../docs/js/graphcore.js');

const run = (input, ctx = {}) => CAS.run(input, ctx);
function ok(input, ctx) {
  const r = run(input, ctx);
  assert.ok(r.ok, input + ' → ' + r.error);
  return r;
}
const value = (plain, env = {}) => CAS.num.evaluate(CAS.parse(plain), env);
const near = (a, b, tol = 1e-8, msg) => assert.ok(a === b || Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), (msg || '') + ' erwartet ' + b + ', erhalten ' + a);
const sameFunction = (plain, fn) => { for (const x of [-2.3, -0.7, 0.4, 1.9, 3.1]) near(value(plain, { x }), fn(x), 1e-8, plain + ' bei x=' + x); };
const solutions = (input, expected, ctx) => {
  const r = ok(input, ctx);
  assert.equal(r.solutions.length, expected.length, input + ' → ' + r.exact);
  expected.forEach((e, i) => near(r.solutions[i], e, 1e-8, input));
  return r;
};
const failsWith = (input, pattern, ctx) => {
  const r = run(input, ctx);
  assert.equal(r.ok, false, input + ' sollte fehlschlagen: ' + r.exact);
  assert.match(r.error, pattern, input);
};

// ---------- Vorgegebene Testfälle ----------
test('solve(x^2-5x+6=0;x) ergibt 2 und 3', () => {
  const r = solutions('solve(x^2-5x+6=0; x)', [2, 3]);
  assert.equal(r.check, 'ok');
});
test('Ableitung von x^2*e^(-x)', () => {
  const r = ok('diff(x^2*e^(-x); x)');
  assert.equal(r.plain, '2*x*e^(-x)-x^2*e^(-x)');
  assert.equal(r.check, 'ok');
});
test('Integral von x^2-4 von -2 bis 2 ist exakt -32/3', () => {
  const r = ok('integral(x^2-4; x; -2; 2)');
  assert.equal(r.exact, '-\\frac{32}{3}');
  assert.equal(r.check, 'ok');
});

// ---------- Eingabe ----------
test('Dezimalkomma und Semikolon', () => {
  near(value(ok('2,5*4').plain), 10);
  assert.equal(ok('0,1+0,2').exact, '0{,}3');
  assert.equal(ok('log(8; 2)').plain, '3');
  failsWith('1,2,3', /Dezimalkomma/);
  failsWith('solve(x^2=4, x)', /Semikolon/);
});
test('verständliche Fehlermeldungen', () => {
  failsWith('', /eingeben|etwas ein/);
  failsWith('(2+3', /schließende Klammer/);
  failsWith('2+3)', /zu viel/);
  failsWith('sin x', /Klammer/);
  failsWith('3 4', /Rechenzeichen/);
  failsWith('1/0', /Division durch null/);
  failsWith('sqrt(-4)', /keine reelle Zahl/);
  failsWith('f(3)', /noch nicht definiert/);
  failsWith('x<3', /Ungleichungen/);
  failsWith('ans+1', /kein vorheriges Ergebnis/);
  failsWith('nCr(5,5)', /./);
  failsWith('binompdf(10; 2; 3)', /0 ≤ p ≤ 1/);
  failsWith('root(8)', /erwartet 2/);
});
test('ln wird natürlicher Logarithmus und als ln angezeigt', () => {
  assert.equal(ok('ln(e^2)').plain, '2');
  const r = ok('diff(ln(x); x)');
  sameFunction('abs(' + r.plain + ')', x => Math.abs(1 / x));
  assert.match(ok('ln(x)+1').exact, /\\ln/);
  assert.equal(ok('log(1000)').plain, '3');
});
test('Variablen, Funktionen, ans, Ableitungsstrich', () => {
  const f = ok('f(x):=x^2-4');
  assert.deepEqual(f.define, { type: 'func', name: 'f', params: ['x'], body: 'x^2-4' });
  const ctx = { funcs: { f: f.define }, vars: { a: '5' }, ans: '7' };
  assert.equal(ok('f(3)', ctx).plain, '5');
  assert.equal(ok("f'(2)", ctx).plain, '4');
  assert.equal(ok('a*3', ctx).plain, '15');
  assert.equal(ok('ans+1', ctx).plain, '8');
  solutions('solve(f(x)=0)', [-2, 2], ctx);
  assert.equal(ok('b:=sqrt(8)').define.value, '2*sqrt(2)');
});
test('Definitionen im Kreis werden abgefangen', () => {
  const funcs = { f: { params: ['x'], body: 'g(x)' }, g: { params: ['x'], body: 'f(x)' } };
  failsWith('f(1)', /Kreis/, { funcs });
});
test('sehr kleine Zahlen überleben ans', () => {
  const r = ok('binompdf(100; 0,5; 3)');
  near(value(r.plain) / CAS.stats.binomPdf(100, 0.5, 3), 1, 1e-9);
  near(value(ok('ans*2', { ans: r.plain }).plain) / CAS.stats.binomPdf(100, 0.5, 3), 2, 1e-9);
  near(value('1,5E-3'), 0.0015);
  // nerdamer schreibt "2.4e-25": darf nicht als 2,4·e−25 gelesen werden
  const s = ok('1,2*10^(-25)*2');
  near(value(s.plain) / 2.4e-25, 1, 1e-9);
  assert.equal(s.warnings.length, 0);
  near(value(ok('10^30*1,5').plain) / 1.5e30, 1, 1e-9);
});

test('keine Rundungsfehler durch Auslöschung', () => {
  assert.equal(ok('sqrt(1000000000001)-1000000').approx, '5\\cdot 10^{-7}');
  assert.equal(ok('10^20+1-10^20').warnings.length, 0);
  assert.match(ok('10^20+1=10^20').exact, /falsch/);
  assert.match(ok('sqrt(2)^2=2').exact, /wahr/);
  assert.doesNotMatch(ok('171!').approx, /infty/);
});

// ---------- Algebra ----------
test('Gleichungen: nur reelle Lösungen, komplexe auf Wunsch', () => {
  solutions('solve(x^2+1=0; x)', []);
  assert.match(ok('solve(x^2+1=0; x)', { complex: true }).exact, /i/);
  solutions('solve(x^3+x+1=0; x)', [-0.6823278038280193]);
  solutions('solve(x^3-3x+1=0; x)', [-1.879385241571817, 0.3472963553338607, 1.532088886237956]);
  solutions('solve((x^2-1)/(x-1)=0; x)', [-1]);
  solutions('solve(sqrt(x+2)=x; x)', [2]);
  solutions('solve(e^(-x)=0; x)', []);
  solutions('solve(x^5-x-1=0; x)', [1.1673039782614187]);
  solutions('solve(cos(x)=x; x)', [0.7390851332151607]);
});
test('periodische Lösungen mit n ∈ ℤ', () => {
  const r = ok('solve(sin(x)=0; x)');
  assert.match(r.exact, /n \\in \\mathbb\{Z\}/);
  assert.doesNotMatch(r.exact, /_n|\\_/);
  assert.match(ok('solve(sin(x)=0,5; x)', { deg: true }).exact, /360\\, n\+30/);
});
test('Gleichungssysteme', () => {
  assert.equal(ok('solve({x+y=3; x-y=1}; {x; y})').exact, 'x = 2,\\; y = 1');
  assert.match(ok('solve({x+y=1; x+y=2}; {x; y})').exact, /keine Lösung/);
  assert.match(ok('solve({x+y=a; x-y=1}; {x; y})').exact, /a\+1/);
  assert.equal(ok('solve({x^2+y^2=25; x-y=1}; {x; y})').solutions, 2);
  assert.ok(ok('solve({x+y+z=6; x-y=0}; {x; y; z})').info.some(t => /Unendlich/.test(t)));
});
test('factor, expand, simplify', () => {
  sameFunction(ok('factor(x^2-5x+6)').plain, x => (x - 2) * (x - 3));
  assert.equal(ok('factor(360)').plain, '2^3*3^2*5');
  sameFunction(ok('expand((x+1)^3)').plain, x => (x + 1) ** 3);
  assert.equal(ok('simplify((x^2-1)/(x-1))').plain, 'x+1');
  // Rundungsfehler dürfen keinen Fehlalarm auslösen
  const big = ok('expand((x+1)^30)');
  assert.equal(big.check, 'ok');
  assert.equal(big.warnings.length, 0);
});

// ---------- Analysis ----------
test('Stammfunktionen bestehen die Ableitungsprobe', () => {
  for (const f of ['x^2-4', 'x*sin(x)', 'x*e^x', '1/(x^2+1)', '1/(x^2-4)', '1/x', '1/(x-2)', 'sin(x)^2', '2^x', 'ln(x)']) {
    assert.equal(ok('integral(' + f + '; x)').check, 'ok', f);
  }
  assert.match(ok('integral(1/x; x)').exact, /\\ln\\left\|x\\right\|/);
  failsWith('integral(x^x; x)', /keine Stammfunktion/);
});
test('bestimmtes Integral: Stetigkeit wird beachtet', () => {
  failsWith('integral(1/x; x; -1; 1)', /divergiert/);
  failsWith('integral(1/x^2; x; -1; 1)', /divergiert/);
  failsWith('integral(1/(x-1); x; 0; 2)', /divergiert/);
  failsWith('integral(tan(x); x; 0; pi)', /divergiert/);
  failsWith('integral(1/x; x; 1; inf)', /divergiert/);
  failsWith('integral(ln(x); x; -1; 1)', /nicht im ganzen Intervall/);
  near(value(ok('integral(1/sqrt(x); x; 0; 1)').plain), 2, 1e-6);
  near(value(ok('integral(1/(x^2+1); x; -inf; inf)').plain), Math.PI, 1e-7);
  // Stammfunktion mit Sprung: numerischer Wert statt falschem exaktem
  near(value(ok('integral(1/(2+cos(x)); x; 0; 2*pi)').plain), 2 * Math.PI / Math.sqrt(3), 1e-9);
  assert.equal(ok('integral(sqrt(x); x; 0; 4)').plain, '16/3');
  assert.equal(ok('integral(e^x; x; 0; ln(2))').plain, '1');
});
test('Grenzwerte, auch wo der Rechenkern irrt', () => {
  near(ok('limit(sin(x)/x; x; 0)').limit, 1);
  near(ok('limit((1-cos(x))/x^2; x; 0)').limit, 0.5);
  near(ok('limit((1+1/x)^x; x; inf)').limit, Math.E);
  near(ok('limit(sqrt(x^2+x)-x; x; inf)').limit, 0.5, 1e-6);
  near(ok('limit(x*ln(x); x; 0)').limit, 0);
  assert.equal(ok('limit(1/x^2; x; 0)').limit, Infinity);
  assert.equal(ok('limit(1/x; x; 0; 1)').limit, Infinity);
  assert.equal(ok('limit(1/x; x; 0; -1)').limit, -Infinity);
  const r = ok('limit(abs(x)/x; x; 0)');
  assert.match(r.exact, /existiert nicht/);
  assert.ok(r.warnings.length, 'Widerspruch zum Rechenkern muss gemeldet werden');
  assert.match(ok('limit(sin(x); x; inf)').exact, /existiert nicht/);
});
test('Tangente, Nullstellen, Extrem- und Wendepunkte', () => {
  assert.equal(ok('tangente(x^2-4; x; 1)').plain, '2*x-5');
  solutions('nullstellen(x^3-4x)', [-2, 0, 2]);
  assert.deepEqual(ok('extrema(x^3-3x)').points.map(p => [p.type, p.x, p.y]), [['HP', -1, 2], ['TP', 1, -2]]);
  assert.deepEqual(ok('wendepunkte(x^3-3x)').points.map(p => [p.type, p.x]), [['WP', 0]]);
  assert.deepEqual(ok('extrema(x^3)').points.map(p => p.type), ['SP']);
  assert.match(ok('wendepunkte(x^4)').exact, /keine/);
});
test('periodische Extrema: Hoch- und Tiefpunkte werden unterschieden', () => {
  const r = ok('extrema(sin(x))');
  assert.deepEqual(r.points.map(p => [p.type, Math.round(p.y)]), [['HP', 1], ['TP', -1]]);
});
test('Fläche zwischen Graph und x-Achse', () => {
  assert.equal(ok('flaeche(x^2-4; x; -3; 3)').plain, '46/3');
  assert.equal(ok('flaeche(x^3-x)').plain, '1/2');
  failsWith('flaeche(1/x; x; -1; 1)', /divergiert/);
});

test('nerdamer-Eigenheiten: Exponentensummen und Sonderfunktionen', () => {
  sameFunction(ok('e^(x^2)*e^x').plain, x => Math.exp(x * x + x));
  sameFunction(ok('2^(x^2)*2^x').plain, x => 2 ** (x * x + x));
  const d = ok('diff(e^(x^2)*e^x; x)');
  assert.equal(d.check, 'ok');
  sameFunction(d.plain, x => (2 * x + 1) * Math.exp(x * x + x));
  failsWith('integral(ln(x)*sin(x); x)', /keine Stammfunktion/);
});

// ---------- Vektoren und Stochastik ----------
test('Vektorrechnung', () => {
  assert.equal(ok('dotP([1;2;3]; [4;-5;6])').plain, '12');
  assert.equal(ok('crossP([1;0;0]; [0;1;0])').plain, '[0;0;1]');
  assert.equal(ok('norm([1;2;2])').plain, '3');
  assert.equal(ok('winkel([1;0]; [1;1])', { deg: true }).plain, '45');
  assert.equal(ok('lindep([1;2;3]; [4;5;6]; [7;8;9])').dependent, true);
  assert.equal(ok('lindep([1;0]; [0;1])').dependent, false);
  assert.equal(ok('punktprobe([3;4;5]; [1;2;3]; [1;1;1])').onLine, true);
  assert.equal(ok('punktprobe([3;4;6]; [1;2;3]; [1;1;1])').onLine, false);
  failsWith('dotP([1;2]; [1;2;3])', /unterschiedlich/);
});
test('Lage von Geraden', () => {
  const lage = (a, u, b, v) => ok('lage(' + [a, u, b, v].join(';') + ')').position;
  assert.equal(lage('[0;0;0]', '[1;0;0]', '[0;1;1]', '[0;1;0]'), 'windschief');
  assert.equal(lage('[0;0;0]', '[1;1;0]', '[1;0;0]', '[0;1;0]'), 'schneidend');
  assert.equal(lage('[0;0;0]', '[1;1;1]', '[1;0;0]', '[2;2;2]'), 'parallel');
  assert.equal(lage('[0;0;0]', '[1;1;1]', '[3;3;3]', '[-1;-1;-1]'), 'identisch');
});
test('Stochastik', () => {
  assert.equal(ok('nCr(49; 6)').plain, '13983816');
  assert.equal(ok('nCr(100; 50)').plain, '100891344545564193334812497256');
  near(value(ok('binompdf(10; 0,5; 3)').plain), 120 / 1024);
  near(value(ok('binomcdf(10; 0,5; 3)').plain), 176 / 1024);
  near(value(ok('binomcdf(10; 0,5; 4; 10)').plain), 848 / 1024);
  near(value(ok('normcdf(-1; 1)').plain), 0.6826894921370859);
  near(value(ok('normcdf(-inf; 0)').plain), 0.5);
  near(value(ok('normpdf(0)').plain), 1 / Math.sqrt(2 * Math.PI));
  near(value(ok('invnorm(0,975)').plain), 1.959963984540054);
  near(CAS.stats.normCdf(8, Infinity, 0, 1) / 6.22096057427178e-16, 1, 1e-6);
});

// ---------- Graph ----------
test('besondere Punkte im Graphen', () => {
  const asts = ['x^2-4', 'x+2', '1/x'].map(s => CAS.prepareGraph(s, {}));
  const pts = CAS.graph.analyse(asts, -6, 6);
  const of = (type, f) => pts.filter(p => p.type === type && p.f === f).map(p => Math.round(p.x * 1e6) / 1e6);
  assert.deepEqual(of('Nullstelle', 0), [-2, 2]);
  assert.deepEqual(of('Tiefpunkt', 0), [0]);
  assert.deepEqual(of('Nullstelle', 2), [], 'Polstelle ist keine Nullstelle');
  assert.deepEqual(pts.filter(p => p.f === 2 && /punkt/.test(p.type) && p.type !== 'Schnittpunkt'), []);
  assert.deepEqual(pts.filter(p => p.type === 'Schnittpunkt' && p.f === 0 && p.g === 1).map(p => Math.round(p.x)), [-2, 3]);
});

// ---------- Robustheit ----------
test('Unsinnige Eingaben stürzen nicht ab', () => {
  const inputs = ['(((((', ')))', '^^', '1++', 'solve()', 'diff()', 'integral(x;x;a)', 'limit(x)', '[[1;2];[3;4]]+1', '{}', '||', 'f(x):=f(x)', 'x:=', ':=5',
    'sqrt()', 'ln(1;2)', 'winkel([0;0];[1;1])', 'lage(1;2;3;4)', 'solve([1;2];x)', '∫(x)', '2^^3', 'a'.repeat(3000), '('.repeat(400) + '1' + ')'.repeat(400), 'e^e^e^e^e', '0^0', 'tan(pi/2)'];
  for (const i of inputs) {
    const r = run(i);
    assert.equal(typeof r.ok, 'boolean', i);
    if (!r.ok) assert.ok(r.error && !/TypeError|undefined is not|Cannot read/.test(r.error), i + ' → ' + r.error);
  }
});
