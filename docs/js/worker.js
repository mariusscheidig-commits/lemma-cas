/* Alle CAS-Rechnungen laufen hier. Der Worker hält keinen Zustand und darf jederzeit beendet werden. */
'use strict';
importScripts('../vendor/decimal/decimal.js', '../vendor/nerdamer/bundle.js',
  'parser.js', 'numeric.js', 'stats.js', 'pretty.js', 'limit.js', 'engine.js', 'graphcore.js');

self.onmessage = e => {
  const { id, type, payload } = e.data;
  let result;
  try {
    if (type === 'run') result = self.CAS.run(payload.input, payload.context);
    else if (type === 'graph') {
      const asts = payload.sources.map(src => {
        if (!src) return { ast: null };
        try { return { ast: self.CAS.prepareGraph(src, payload.context) }; }
        catch (err) { return { ast: null, error: err.name === 'CasError' ? err.message : 'Diese Funktion kann nicht gezeichnet werden.' }; }
      });
      result = { ok: true, functions: asts, points: self.CAS.graph.analyse(asts.map(a => a.ast), payload.from, payload.to) };
    }
  } catch (err) {
    result = { ok: false, error: 'Die Rechnung ist fehlgeschlagen. Vielleicht ist der Ausdruck zu umfangreich.' };
  }
  self.postMessage({ id, result });
};
self.postMessage({ ready: true });
