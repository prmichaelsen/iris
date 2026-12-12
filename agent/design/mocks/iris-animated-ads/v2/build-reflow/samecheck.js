const { chromium } = require('playwright'); const path = require('path');
(async () => { const b = await chromium.launch(); const out = [];
  for (const [w, h] of [[390, 844], [1280, 800]]) for (const ratio of ['r11', 'r45']) {
    const shots = [];
    for (const f of ['01-open-up.html', '01-open-up-reflow.html']) {
      const p = await b.newPage({ viewport: { width: w, height: h } });
      await p.goto('file://' + path.resolve(f)); await p.waitForTimeout(150); await p.click('#' + ratio); await p.waitForTimeout(80);
      const arr = [];
      for (const t of [2.0, 2.5, 4.5, 12, 20, 27.6, 29.9]) { await p.evaluate(t => window.__seek(t), t); await p.waitForTimeout(60);
        arr.push((await p.screenshot({ clip: await p.evaluate(() => { const r = document.getElementById('frame').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }) })).toString('base64')); }
      // toggle ratio back and forth mid-intro and replay: no errors
      shots.push(arr); await p.close();
    }
    out.push(`${w} ${ratio}: ` + shots[0].map((s, i) => s === shots[1][i] ? 'same' : 'DIFF').join(' '));
  }
  await b.close(); console.log(out.join('\n')); })();
