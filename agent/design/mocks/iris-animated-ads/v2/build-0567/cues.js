const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();
for(const f of ['05-tap-any-word','06-rally','07-fifteen-minutes']){const p=await b.newPage();await p.goto('file://'+process.cwd()+'/../'+f+'.html');
console.log(f);console.log((await p.evaluate(()=>CUES)).map(c=>`  {t:${c.t}, who:'${c.who}', text:"${c.text}"}`).join('\n'));}
await b.close()})();
