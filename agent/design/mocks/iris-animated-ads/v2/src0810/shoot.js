// usage: node shoot.js 08-constellation "1,4,9,..." [vw vh ratio]
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const DIR = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
(async () => {
  const [name, times, vw = '1280', vh = '800', ratio = '11'] = process.argv.slice(2);
  const ts = times.split(',').map(Number);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: +vw, height: +vh }, deviceScaleFactor: 1 });
  const errs = [];
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  await p.goto('file://' + path.join(DIR, name + '.html'));
  await p.waitForTimeout(400);
  await p.evaluate(r => window.__ratio(r), ratio);
  const files = [];
  for (const t of ts) {
    await p.evaluate(t => window.__seek(t), t);
    await p.waitForTimeout(60);
    const f = path.join(OUT, `${name}-${vw}-${ratio}-${String(t).padStart(5, '0')}.png`);
    await p.screenshot({ path: f });
    files.push(f);
  }
  // contact sheet
  const cols = +vw > 800 ? 4 : 6, w = +vw > 800 ? 480 : 260;
  const html = `<body style="margin:0;background:#333;display:grid;grid-template-columns:repeat(${cols},${w}px);gap:4px">` +
    files.map((f, i) => `<div style="position:relative"><img src="file://${f}" style="width:${w}px;display:block"><b style="position:absolute;left:4px;top:2px;color:#0f0;font:bold 16px sans-serif">${ts[i]}</b></div>`).join('') + '</body>';
  const sp = path.join(OUT, 'sheet.html'); fs.writeFileSync(sp, html);
  const q = await b.newPage({ viewport: { width: cols * (w + 4), height: 400 } });
  await q.goto('file://' + sp); await q.waitForTimeout(300);
  const sheet = path.join(OUT, `sheet-${name}-${vw}-${ratio}.png`);
  await q.screenshot({ path: sheet, fullPage: true });
  console.log(sheet);
  console.log('console:', errs.length ? errs.join('\n') : 'none');
  await b.close();
})();
