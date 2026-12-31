/* Kombinatorik und Verteilungen. */
(function (root) {
  'use strict';
  const CAS = root.CAS || (root.CAS = {});
  const isN = n => Number.isInteger(n) && n >= 0;

  function nCrBig(n, k) {
    if (k < 0 || k > n) return 0n;
    k = Math.min(k, n - k);
    let r = 1n;
    for (let i = 1; i <= k; i++) r = r * BigInt(n - k + i) / BigInt(i);
    return r;
  }
  function nCr(n, k) {
    if (!isN(n) || !Number.isInteger(k)) return NaN;
    if (k < 0 || k > n) return 0;
    k = Math.min(k, n - k);
    let r = 1;
    for (let i = 1; i <= k && r !== Infinity; i++) r = r * (n - k + i) / i;
    return r < 1e15 ? Math.round(r) : r;
  }
  function nPr(n, k) {
    if (!isN(n) || !Number.isInteger(k)) return NaN;
    if (k < 0 || k > n) return 0;
    let r = 1;
    for (let i = 0; i < k && r !== Infinity; i++) r *= n - i;
    return r;
  }
  function binomPdf(n, p, k) {
    if (!isN(n) || n > 1e6 || !(p >= 0 && p <= 1) || !Number.isInteger(k)) return NaN;
    if (k < 0 || k > n) return 0;
    if (p === 0) return k === 0 ? 1 : 0;
    if (p === 1) return k === n ? 1 : 0;
    if (n <= 50) return nCr(n, k) * Math.pow(p, k) * Math.pow(1 - p, n - k);
    const g = CAS.num.gammaLn;
    let lc;
    if (n <= 5000) { lc = 0; for (let i = 1; i <= Math.min(k, n - k); i++) lc += Math.log((n - Math.min(k, n - k) + i) / i); }
    else lc = g(n + 1) - g(k + 1) - g(n - k + 1);
    return Math.exp(lc + k * Math.log(p) + (n - k) * Math.log1p(-p));
  }
  function binomCdf(n, p, a, b) {
    if (!isN(n) || n > 1e6 || !(p >= 0 && p <= 1) || !Number.isInteger(a) || !Number.isInteger(b)) return NaN;
    let s = 0;
    for (let k = Math.max(0, a); k <= Math.min(n, b); k++) s += binomPdf(n, p, k);
    return Math.min(1, s);
  }
  function normPdf(x, mu, sigma) {
    if (!(sigma > 0)) return NaN;
    const z = (x - mu) / sigma;
    return Math.exp(-z * z / 2) / (sigma * Math.sqrt(2 * Math.PI));
  }
  function normCdf(a, b, mu, sigma) {
    if (!(sigma > 0) || Number.isNaN(a) || Number.isNaN(b)) return NaN;
    const u = (a - mu) / sigma / Math.SQRT2, v = (b - mu) / sigma / Math.SQRT2;
    const erfc = CAS.num.erfc;
    // Darstellung wählen, die keine Auslöschung in den Rändern erzeugt
    if (u > 0 && v > 0) return (erfc(u) - erfc(v)) / 2;
    if (u < 0 && v < 0) return (erfc(-v) - erfc(-u)) / 2;
    return (CAS.num.erf(v) - CAS.num.erf(u)) / 2;
  }
  function invNorm(p, mu, sigma) {
    if (!(p > 0 && p < 1) || !(sigma > 0)) return NaN;
    let lo = -40, hi = 40;
    for (let i = 0; i < 200; i++) {
      const m = (lo + hi) / 2;
      if (CAS.num.erfc(-m / Math.SQRT2) / 2 < p) lo = m; else hi = m;
    }
    return mu + sigma * (lo + hi) / 2;
  }

  CAS.stats = { nCr, nCrBig, nPr, binomPdf, binomCdf, normPdf, normCdf, invNorm };
  if (typeof module !== 'undefined') module.exports = CAS;
})(typeof self !== 'undefined' ? self : globalThis);
