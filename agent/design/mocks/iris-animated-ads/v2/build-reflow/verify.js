// usage: NODE_PATH=$(npm root -g) node verify.js <file.html> <outdir> <t,...>
const { chromium } = require('playwright');
const path = require('path'); const fs = require('fs');
(async () => {
  const [file, outdir, ts] = process.argv.slice(2);
  const times = ts.split(',').map(Number); fs.mkdirSync(outdir, { recursive: true });
  const b = await chromium.launch(); const errors = []; const report = {};
  for (const [w, h] of [[390, 844], [1280, 800]]) for (const ratio of ['r11', 'r45']) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    p.on('console', m => { if (m.type() === 'error') errors.push(`${w} ${ratio}: ${m.text()}`); });
    p.on('pageerror', e => errors.push(`${w} ${ratio}: ${e.message}`));
    await p.goto('file://' + path.resolve(file)); await p.waitForTimeout(200);
    await p.click('#' + ratio); await p.waitForTimeout(100);
    for (const t of times) {
      await p.evaluate(t => window.__seek(t), t); await p.waitForTimeout(80);
      if (outdir !== '-') await p.screenshot({ path: `${outdir}/${w}-${ratio}-${t.toFixed(t*10%1?2:1).replace('.', '_')}.png` });
      // effective on-screen font size of the greeting: computed font-size x (rendered height / layout height)
      const m = await p.evaluate(() => { const tx = document.querySelector('.turn.first .tx');
        const r = tx.getBoundingClientRect(); const fs = parseFloat(getComputedStyle(tx).fontSize);
        const k = r.height / tx.offsetHeight; const fr = document.querySelector('#frame').getBoundingClientRect();
        const bub = document.querySelector('.turn.first').getBoundingClientRect();
        const clip = bub.left < fr.left - 1 || bub.right > fr.right + 1;
        return { px: +(fs * k).toFixed(1), bubW: Math.round(bub.width), bubH: Math.round(bub.height), clip }; });
      (report[`${w}-${ratio}`] ||= {})[t] = m;
    }
    if (ratio === 'r11' && w === 390) report.plan = await p.evaluate(() => ({ plan: window.__reflowPlan, all: window.__reflowAll }));
    await p.close();
  }
  await b.close();
  console.log(JSON.stringify(report));
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors');
})();
