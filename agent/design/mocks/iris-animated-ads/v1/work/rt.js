const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();
for(const f of ['05-tap-any-word','06-rally','07-fifteen-minutes']){
  const p=await b.newPage({viewport:{width:390,height:844}});let e=0;p.on('pageerror',x=>{e++;console.log(x.message)});p.on('console',m=>{if(m.type()==='error')e++});
  await p.goto('file://'+process.cwd()+'/../'+f+'.html');await p.waitForTimeout(2000);
  const a=await p.textContent('#ptime');await p.click('.rbtn[data-r="1350"]');await p.waitForTimeout(500);const b2=await p.textContent('#ptime');
  const r=await b.newPage({reducedMotion:'reduce'});await r.goto('file://'+process.cwd()+'/../'+f+'.html');await r.waitForTimeout(300);const c=await r.textContent('#ptime');
  await r.click('#replay');await r.waitForTimeout(800);const d=await r.textContent('#ptime');
  console.log(f,'autoplay',a,'after-ratio',b2,'reduced',c,'reduced-replay',d,'errors',e);}
await b.close();})();
