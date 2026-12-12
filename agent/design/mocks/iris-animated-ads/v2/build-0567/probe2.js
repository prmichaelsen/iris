const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1280,height:800}});
await p.goto('file://'+process.argv[2]);await p.evaluate(()=>window.__seek(3));
console.log(await p.evaluate(()=>{const e=document.querySelector('#turns .tx');const c=getComputedStyle(e);return [c.fontSize,c.fontFamily,e.getBoundingClientRect().width, document.querySelector('#turns .t2').offsetWidth, document.querySelector('#full').offsetWidth]}));await b.close()})();
