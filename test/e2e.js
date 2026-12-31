// Browser-Test: npm run e2e  (braucht Playwright mit Chromium)
'use strict';
const assert = require('node:assert/strict');
const { chromium, devices } = require('playwright');
const server = require('../serve.js');
const SHOTS = process.env.SHOTS;

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://localhost:' + server.address().port + '/';
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 834, height: 1112 }, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const shot = name => SHOTS && page.screenshot({ path: SHOTS + '/' + name + '.png' });
  const cards = page.locator('#history .card');
  const idle = () => page.waitForFunction(() => document.querySelector('#busy').hidden);
  const run = async (input, count) => {
    const n = count ?? (await cards.count()) + 1;
    await page.fill('#input', input);
    await page.press('#input', 'Enter');
    await page.waitForFunction(n => document.querySelectorAll('#history .card').length === n, n, { timeout: 15000 });
  };
  // Die Ablesung erscheint erst mit dem nächsten Bildaufbau
  const readout = re => page.waitForFunction(src => new RegExp(src).test(document.querySelector('#readout').textContent), re.source, { timeout: 3000 });
  const step = async (name, fn) => { await fn(); console.log('ok  ' + name); };

  await page.goto(url);

  await step('Handrechner-Tastatur: definieren, ctrl-Belegung, Vorlagen', async () => {
    const key = label => page.locator('#keypad').getByRole('button', { name: label, exact: true }).first().click();
    assert.equal(await page.getAttribute('#input', 'inputmode'), 'none');
    for (const l of ['f', '(', 'x', ')', 'ctrl', ':=', 'x', 'x²', '−', '4', 'enter']) await key(l);
    await page.waitForFunction(() => document.querySelectorAll('#history .card').length === 1);
    await run('f(3)');
    assert.match(await cards.nth(1).locator('.out annotation').textContent(), /5$/);
    await key('ctrl'); await key('√'); await key('9');
    assert.equal(await page.inputValue('#input'), 'sqrt(9)');
    await key('del'); await key('ctrl'); await key('clear');
    await key('Vorl.'); await key('∫ₐᵇ'); await key('x');
    assert.equal(await page.inputValue('#input'), 'integral(x;x;;)');
    await page.fill('#input', '');
  });

  await step('Menü und Startbildschirm', async () => {
    const key = label => page.locator('#keypad').getByRole('button', { name: label, exact: true }).first().click();
    await page.fill('#input', '');
    await key('menu'); await key('4'); await key('2');
    assert.equal(await page.inputValue('#input'), 'integral(;x;;)');
    assert.ok(await page.locator('#overlay').isHidden());
    await page.fill('#input', '');
    await key('menu'); await key('▲▼'); await key('▲▼'); await key('enter'); await key('esc');
    assert.match(await page.locator('.menu-title').textContent(), /^Rechner$/);
    await page.locator('#overlay').getByRole('menuitem', { name: /Algebra/ }).click();
    await page.keyboard.press('1');
    assert.equal(await page.inputValue('#input'), 'solve(;x)');
    await page.fill('#input', '');
    await key('⌂'); await shot('start'); await key('2');
    assert.ok(await page.locator('#view-analysis').isVisible());
    await key('⌂'); await page.locator('#overlay').getByRole('button', { name: /Rechnen/ }).click();
    await key('menu'); await shot('menue'); await key('esc');
    assert.ok(await page.locator('#overlay').isHidden());
  });

  await step('Schlichte Tastatur bleibt wählbar', async () => {
    const design = async v => { await page.click('#btn-menu'); await page.selectOption('#set-design', v); await page.getByRole('button', { name: 'Schließen' }).click(); };
    await design('flat');
    assert.equal(await page.locator('.key-tabs').count(), 1);
    await design('calc');
    assert.equal(await page.locator('.key-tabs').count(), 0);
  });

  await step('Betrag einer Summe von Integralen', async () => {
    const n = await cards.count();
    await run('abs(integral(sqrt(x)-1;x;0;1)+integral(sqrt(x)-1;x;1;4))');
    assert.match(await cards.nth(n).locator('.out annotation').textContent(), /frac\{4\}\{3\}/);
    await cards.nth(n).getByRole('button', { name: 'Eintrag löschen' }).click();
  });

  await step('Eingabe antippen, bearbeiten, ersetzen', async () => {
    await cards.nth(1).locator('.in').click();
    assert.equal(await page.inputValue('#input'), 'f(3)');
    assert.ok(await page.locator('#editing').isVisible());
    await page.fill('#input', 'f(5)');
    await page.press('#input', 'Enter');
    await page.waitForFunction(() => document.querySelector('#history .card:nth-child(2) .out annotation').textContent.endsWith('21'));
    assert.equal(await cards.count(), 2);
    assert.equal(await page.inputValue('#input'), '');
  });

  await step('exakt/dezimal und Grad', async () => {
    await run('sqrt(8)');
    const out = () => cards.last().locator('.out annotation').textContent();
    assert.match(await out(), /sqrt/);
    await page.click('#btn-approx');
    assert.match(await out(), /2\{,\}828427125/);
    await page.click('#btn-approx');
    await page.click('#btn-angle');
    await run('sin(30)');
    assert.match(await out(), /frac\{1\}\{2\}/);
    await page.click('#btn-angle');
  });

  await step('Fehlermeldung bleibt verständlich, Eingabe bleibt stehen', async () => {
    await run('(2+3');
    assert.match(await cards.last().locator('.error').textContent(), /schließende Klammer/);
    assert.equal(await page.inputValue('#input'), '(2+3');
    await cards.last().getByRole('button', { name: 'Eintrag löschen' }).click();
    await page.fill('#input', '');
  });

  await step('Verlauf und Funktionen überleben das Neuladen', async () => {
    const n = await cards.count();
    await page.reload();
    assert.equal(await cards.count(), n);
    await run('f(10)');
    assert.match(await cards.last().locator('.out annotation').textContent(), /96$/);
  });

  await step('Abbruch nach 10 Sekunden, danach geht es weiter', async () => {
    const t = Date.now();
    await run('expand((a+b+c+d)^60)');
    const text = await cards.last().textContent();
    assert.match(text, /länger als 10 Sekunden/, text.slice(0, 200));
    assert.ok(Date.now() - t < 14000);
    await page.click('#btn-cancel-edit');
    await run('1+1');
    assert.match(await cards.last().locator('.out annotation').textContent(), /2$/);
  });
  await shot('rechner');

  await step('Werkzeugmasken', async () => {
    for (const [tab, tool, expected] of [['algebra', 'Gleichungssystem', /x = 2/], ['analysis', 'Integral', /32/], ['vector', 'Kreuzprodukt', /pmatrix/], ['stats', 'Binomial P(X=k)', /0\{,\}117/]]) {
      await page.click('[data-view=' + tab + ']');
      const view = page.locator('#view-' + tab);
      await view.getByRole('button', { name: tool, exact: true }).click();
      await view.getByRole('button', { name: 'Berechnen' }).click();
      await view.locator('.tool-result .out annotation').waitFor({ state: 'attached' });
      assert.match(await view.locator('.tool-result .out annotation').textContent(), expected, tab);
    }
    await shot('stochastik');
  });

  await step('Graph: Punkte, Ablesen, Verschieben, Zwei-Finger-Zoom, Fläche, Tabelle', async () => {
    await page.click('[data-view=graph]');
    await page.waitForTimeout(900);
    const box = await page.locator('#graph-canvas').boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const scale = Math.max(20, Math.min(box.width / 14, box.height / 11));
    await page.mouse.click(cx + 2 * scale, cy);
    await readout(/Nullstelle \(2 \| 0\)/);
    await page.mouse.click(cx, cy + 4 * scale);
    await readout(/Tiefpunkt \(0 \| -4\)/);
    // Verschieben
    await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 100, cy, { steps: 8 }); await page.mouse.up();
    await page.mouse.click(cx + 100 + 2 * scale, cy);
    await readout(/\(2 \| 0\)/);
    // Zwei Finger auseinander
    const view = () => page.evaluate(() => JSON.parse(localStorage.getItem('lemma.v1')).graph.view);
    const before = await view();
    const cdp = await context.newCDPSession(page);
    const touch = (type, d) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: d === null ? [] : [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }] });
    await touch('touchStart', 40);
    for (let d = 50; d <= 120; d += 10) await touch('touchMove', d);
    await touch('touchEnd', null);
    await page.waitForTimeout(500);
    assert.ok((await view()).scale > before.scale * 1.8, 'Zoom per Touch');
    await page.getByRole('button', { name: 'Standardansicht' }).click();
    await page.getByRole('button', { name: 'Fläche', exact: true }).click();
    await page.getByRole('button', { name: 'Fläche einfärben' }).click();
    await page.locator('#graph-panel .card').nth(1).waitFor();
    assert.match(await page.locator('#graph-panel .card').nth(1).locator('annotation').textContent(), /32/);
    await page.waitForTimeout(400);
    await shot('graph');
    await page.getByRole('button', { name: 'Tabelle', exact: true }).click();
    const row = await page.locator('#graph-panel tr').nth(1).textContent();
    assert.equal(row, '-521');
  });

  await step('Layout: Tasten ≥ 44 px, kein seitliches Überlaufen', async () => {
    for (const [w, h] of [[1194, 834], [834, 1194], [320, 768], [507, 768], [1366, 1024], [694, 1024]]) {
      await page.setViewportSize({ width: w, height: h });
      for (const tab of ['calc', 'algebra', 'graph', 'vector']) {
        await page.click('[data-view=' + tab + ']');
        const bad = await page.evaluate(() => [...document.querySelectorAll('button, select, input[type=text]')]
          .filter(b => b.offsetParent)
          .map(b => [b.textContent || b.id, b.getBoundingClientRect()])
          .filter(([, r]) => r.width < 43.9 || r.height < 43.9)
          .map(([t, r]) => t + ' ' + r.width.toFixed(1) + '×' + r.height.toFixed(1)));
        assert.deepEqual(bad, [], w + '×' + h + ' ' + tab);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Überlauf ' + w);
      }
      await page.click('[data-view=calc]');
      const enter = await page.locator('#btn-run').boundingBox();
      assert.ok(enter.y + enter.height <= h && enter.x + enter.width <= w, 'Eingabe sichtbar bei ' + w + '×' + h);
      if (w === 320) await shot('split-320');
    }
  });

  await step('dunkler Modus', async () => {
    await page.setViewportSize({ width: 1194, height: 834 });
    await page.click('#btn-menu');
    await page.selectOption('#set-theme', 'dark');
    await shot('menu');
    await page.getByRole('button', { name: 'Schließen' }).click();
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(20, 24, 26)');
    await shot('dunkel');
  });

  await step('offline: Neuladen, Rechnen und Schriften ohne Server', async () => {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    server.closeAllConnections();
    await new Promise(r => server.close(r));
    await context.setOffline(true);
    await page.reload();
    await run('solve(x^2=9; x)');
    assert.match(await cards.last().locator('.out annotation').textContent(), /-3.*3/);
    await idle();
    await page.click('[data-view=graph]');
    await page.waitForTimeout(600);
    assert.ok(await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('16px KaTeX_Math'); }));
  });

  assert.deepEqual(errors, []);
  await browser.close();
  console.log('Alle Browser-Tests bestanden.');
})().catch(e => { console.error(e); process.exit(1); });
