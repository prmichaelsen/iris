// usage: node shoot.js file.html outprefix t1,t2,... [vp=390x844,1280x800] [ratios=1080,1350]
const {chromium}=require('playwright');
(async()=>{
  const [file,prefix,ts,vps='390x844,1280x800',rs='1080,1350']=process.argv.slice(2);
  const b=await chromium.launch();
  let errs=0;
  for(const vp of vps.split(',')){
    const [w,h]=vp.split('x').map(Number);
    const p=await b.newPage({viewport:{width:w,height:h},deviceScaleFactor:1});
    p.on('console',m=>{if(m.type()==='error'||m.type()==='warning'){errs++;console.log('CONSOLE',m.type(),m.text())}});
    p.on('pageerror',e=>{errs++;console.log('PAGEERROR',e.message)});
    await p.goto('file://'+file);
    await p.waitForTimeout(300);
    for(const r of rs.split(',')){
      await p.click(`.rbtn[data-r="${r}"]`);
      for(const t of ts.split(',')){
        await p.evaluate(t=>window.__seek(+t),t);
        await p.waitForTimeout(60);
        await p.screenshot({path:`${prefix}-${w}-${r}-${String(Math.round(t*10)).padStart(3,'0')}.png`});
      }
    }
    await p.close();
  }
  console.log('errors:',errs);
  await b.close();
})();
