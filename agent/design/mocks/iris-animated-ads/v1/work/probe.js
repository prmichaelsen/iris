const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({colorScheme:'dark'});
await p.goto('file://'+process.argv[2]);
const sels=['.screen','.app-header','.app-title','.turn-assistant','.turn-user','.turn-speaker','.turn-assistant .text','.turn-user .text','.iris-play-btn__circle','.mic','.live-toggle','footer','.word-popover','.word-popover-lemma strong','.word-popover-cefr','.word-popover-gloss','.example-de','.example-en','.word-popover-learn-more','.word-popover-add-icon','.word-token.demo-tapped','.fc-score-big','.fc-score-sub','.fc-result-row','.fc-ic-wrap','.fc-result-word','.fc-result-meaning','.fc-widget'];
const props=['background-color','background-image','color','font-family','font-size','font-style','font-weight','letter-spacing','text-transform','border','border-radius','padding','box-shadow','line-height','width','height','margin'];
for(const s of sels){const r=await p.evaluate(([s,props])=>{const e=document.querySelector(s);if(!e)return null;const c=getComputedStyle(e);const o={};for(const k of props)o[k]=c.getPropertyValue(k);return o},[s,props]);console.log(s,JSON.stringify(r));}
await b.close();})();
