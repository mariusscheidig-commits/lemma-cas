// Kopiert die Bibliotheken nach docs/vendor und behebt einen Fehler in nerdamer 2.1.0: npm run vendor
const fs = require('fs'), path = require('path');
const from = p => path.join(__dirname, 'node_modules', p);
const to = p => path.join(__dirname, 'docs/vendor', p);
const copy = (a, b) => { fs.mkdirSync(path.dirname(to(b)), { recursive: true }); fs.copyFileSync(from(a), to(b)); };

copy('katex/dist/katex.min.js', 'katex/katex.min.js');
copy('katex/dist/katex.min.css', 'katex/katex.min.css');
copy('katex/LICENSE', 'katex/LICENSE');
fs.readdirSync(from('katex/dist/fonts')).filter(f => f.endsWith('.woff2')).forEach(f => copy('katex/dist/fonts/' + f, 'katex/fonts/' + f));
copy('decimal.js/decimal.js', 'decimal/decimal.js');
copy('decimal.js/LICENCE.md', 'decimal/LICENCE.md');
copy('nerdamer/LICENSE.md', 'nerdamer/LICENSE.md');
copy('nerdamer/dist/bundle.js.LICENSE.txt', 'nerdamer/bundle.js.LICENSE.txt');

// Fehler: e^(x^2)*e^x wird als "e^x+x^2" ausgegeben – Exponenten vom Typ GRP fehlen die Klammern.
let code = fs.readFileSync(from('nerdamer/dist/bundle.js'), 'utf8');
const patches = [
  ['s.type===Nn||s.type===An?t=!0', 's.type===Sn||s.type===Nn||s.type===An?t=!0'],
  ['t.type===Nn||t.type===An?n=!0', 't.type===Sn||t.type===Nn||t.type===An?n=!0']
];
for (const [bad, good] of patches) {
  if (code.split(bad).length !== 2) throw new Error('Patch passt nicht mehr zu dieser nerdamer-Version: ' + bad);
  code = code.replace(bad, good);
}
fs.writeFileSync(to('nerdamer/bundle.js'), code);
console.log('Bibliotheken kopiert und gepatcht.');
