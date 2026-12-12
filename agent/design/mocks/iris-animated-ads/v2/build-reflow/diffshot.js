const { chromium } = require('playwright'); const path = require('path');
(async () => { const [ratio, t, w] = process.argv.slice(2); const b = await chromium.launch();
  for (const f of ['01-open-up.html', '01-open-up-reflow.html']) {
    const p = await b.newPage({ viewport: { width: +w, height: 800 } });
    await p.goto('file://' + path.resolve(f)); await p.waitForTimeout(150); await p.click('#' + ratio); await p.waitForTimeout(80);
    await p.evaluate(t => window.__seek(t), +t); await p.waitForTimeout(60);
    await p.screenshot({ path: `../diffchk/${f}-${ratio}-${t}.png` }); await p.close(); }
  await b.close(); })();
