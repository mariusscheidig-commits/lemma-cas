// Erzeugt docs/sw.js mit Dateiliste und Versions-Hash. Nach jeder Änderung: npm run build
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, 'docs');
const files = fs.readdirSync(root, { recursive: true }).map(f => f.split(path.sep).join('/'))
  .filter(f => fs.statSync(path.join(root, f)).isFile() && !/(^|\/)\./.test(f) && f !== 'sw.js' && !/LICEN|\.txt$/i.test(f)).sort();
const hash = crypto.createHash('sha256');
files.forEach(f => hash.update(f).update(fs.readFileSync(path.join(root, f))));
const version = hash.digest('hex').slice(0, 12);
fs.writeFileSync(path.join(root, 'sw.js'), `/* automatisch erzeugt von build-sw.js */
const CACHE = 'lemma-${version}';
const FILES = ${JSON.stringify(['./', ...files], null, 1)};
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('lemma-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => (await c.match(e.request, { ignoreSearch: true })) || fetch(e.request)));
});
`);
console.log('sw.js: ' + files.length + ' Dateien, Version ' + version);
