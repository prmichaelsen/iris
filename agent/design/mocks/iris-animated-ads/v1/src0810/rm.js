const { chromium } = require('playwright'); const path=require('path');
(async()=>{const b=await chromium.launch();
for (const n of ['08-constellation','09-postcard','10-windows-at-dusk']){
  for (const rm of ['reduce','no-preference']){
    const ctx=await b.newContext({viewport:{width:390,height:844},reducedMotion:rm});const p=await ctx.newPage();const errs=[];
    p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
    await p.goto('file://'+path.resolve(__dirname,'..',n+'.html'));await p.waitForTimeout(1500);
    const a=await p.textContent('.time');await p.click('[data-ratio="45"]');await p.waitForTimeout(300);
    await p.click('#replay');await p.waitForTimeout(1200);const c=await p.textContent('.time');
    const tgt=await p.evaluate(()=>{const r=[...document.querySelectorAll('.btns button')].map(b=>{const q=b.getBoundingClientRect();return Math.round(q.width)+'x'+Math.round(q.height)});return r.join(',')});
    console.log(n,rm,'load:',a,'| after replay:',c,'| btns',tgt,'| errs',errs.length?errs:'none');await ctx.close()}}
await b.close()})();
