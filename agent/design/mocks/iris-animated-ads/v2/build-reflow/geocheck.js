const { chromium } = require('playwright'); const path = require('path');
(async () => { const b = await chromium.launch();
  for (const f of ['01-open-up.html', '01-open-up-reflow.html']) {
    const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
    await p.goto('file://' + path.resolve(f)); await p.waitForTimeout(150);
    await p.evaluate(() => window.__seek(2.5)); await p.waitForTimeout(60);
    console.log(f, JSON.stringify(await p.evaluate(() => ['#tag', '#tag span', '.fh .dots', '.fh .ph-title'].map(s => {
      const e = document.querySelector(s), r = e.getBoundingClientRect(); return s + ' ' + [r.x, r.y, r.width, r.height].map(v => v.toFixed(2)).join(',') + ' ' + getComputedStyle(e).transform.slice(0, 90) + ' ' + getComputedStyle(e).willChange + ' op=' + getComputedStyle(e).opacity; }))));
    await p.close(); }
  await b.close(); })();
