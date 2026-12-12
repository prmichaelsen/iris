// usage: node sheet.js out.png cols cellWidth img1 img2 ...
const {chromium}=require('playwright');const path=require('path');
(async()=>{
  const [out,cols,cw,...imgs]=process.argv.slice(2);
  const html=`<body style="margin:0;background:#333;font:12px sans-serif;color:#fff"><div style="display:grid;grid-template-columns:repeat(${cols},${cw}px);gap:4px;padding:4px">`+
    imgs.map(i=>`<div><img src="file://${path.resolve(i)}" style="width:${cw}px;display:block"><div>${path.basename(i)}</div></div>`).join('')+`</div></body>`;
  const b=await chromium.launch();const p=await b.newPage({viewport:{width:cols*(+cw+4)+4,height:400}});
  require('fs').writeFileSync(out+'.html',html);await p.goto('file://'+path.resolve(out+'.html'));await p.waitForTimeout(300);
  await p.screenshot({path:out,fullPage:true});await b.close();
})();
