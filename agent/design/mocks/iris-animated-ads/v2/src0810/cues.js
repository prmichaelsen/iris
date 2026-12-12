const { chromium } = require('playwright'); const path=require('path');
(async()=>{const b=await chromium.launch();const p=await b.newPage();
for(const n of ['08-constellation','09-postcard','10-windows-at-dusk']){await p.goto('file://'+path.resolve(__dirname,'..',n+'.html'));
 const c=await p.evaluate(()=>window.CUES);console.log('## '+n);c.forEach(x=>console.log(x.t+'\t'+x.who+'\t'+x.text))}
await b.close()})();
