#!/usr/bin/env python3
"""Compose the self-contained Iris ad mocks 01-04 from shared parts."""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.dirname(HERE)

SHARED_CSS = r"""
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:#0b0a09;color:#e9e3d8;
  font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
  -webkit-text-size-adjust:100%}
body{display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:10px;overflow:hidden;padding:12px 0}
#frame{position:relative;overflow:hidden;flex:none;border-radius:4px}
#stage{position:absolute;left:0;top:0;width:1080px;height:var(--H,1080px);
  transform-origin:0 0;overflow:hidden;color:#e9e3d8;
  background:radial-gradient(110% 75% at 50% 38%,#26201b 0%,#1a1714 45%,#151311 75%)}
.scene{position:absolute;inset:0;perspective:1600px;perspective-origin:50% 45%}
#controls{display:flex;align-items:center;gap:8px;flex:none}
.ctl{min-width:44px;height:44px;border-radius:999px;border:1px solid #3a352f;
  background:transparent;color:#e9e3d8;font:500 14px/1 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
  padding:0 12px;display:inline-flex;align-items:center;justify-content:center;gap:6px;
  cursor:pointer;-webkit-tap-highlight-color:transparent}
.ctl svg{flex:none}
.ctl[aria-pressed="true"]{background:#2a2622;border-color:#c75d3a}
.ctl:focus-visible{outline:2px solid #c75d3a;outline-offset:2px}
.prog{flex:1;min-width:40px;height:4px;background:#2a2622;border-radius:2px;overflow:hidden}
.prog i{display:block;height:100%;background:#c75d3a;transform-origin:0 0;transform:scaleX(0)}
.time{font:500 13px/1 system-ui,-apple-system,sans-serif;color:#a59d90;
  font-variant-numeric:tabular-nums;min-width:58px;text-align:right}

/* --- Iris app pieces, scaled for a 1080 canvas --- */
.serif{font-family:Georgia,'Iowan Old Style','Palatino Linotype',Palatino,serif}
.phone{position:absolute;width:var(--pw);height:var(--ph);
  left:calc(50% - var(--pw) / 2);top:calc(50% - var(--ph) / 2);
  border-radius:64px;background:#0d0c0b;padding:14px;
  box-shadow:0 0 0 2px #3a352f,0 40px 120px rgba(0,0,0,.65)}
.scr{position:relative;width:100%;height:100%;border-radius:50px;background:#1a1816;
  overflow:hidden;display:flex;flex-direction:column}
.ph-head{height:96px;flex:none;display:flex;align-items:center;padding:0 34px;
  border-bottom:1px solid rgba(255,255,255,.09);position:relative}
.ph-title{font:italic 700 44px/1 Georgia,'Iowan Old Style',serif;letter-spacing:.02em;color:#f0ebe1}
.ph-tag{position:absolute;right:30px;top:50%;height:44px;margin-top:-22px;width:220px}
.ph-tag span{position:absolute;right:0;top:0;height:44px;display:flex;align-items:center;
  padding:0 18px;border:1px solid #3a352f;border-radius:999px;font:500 20px/1 system-ui,-apple-system,sans-serif;
  color:#a59d90;white-space:nowrap;opacity:0}
.chatvp{flex:1;position:relative;overflow:hidden}
.turns{position:absolute;left:0;right:0;top:0;padding:26px 26px;display:flex;flex-direction:column;
  gap:18px;perspective:900px;perspective-origin:50% 100%}
.ph-foot{height:132px;flex:none;display:flex;gap:16px;align-items:center;justify-content:center;
  border-top:1px solid rgba(255,255,255,.09);padding:0 28px}
.mic{flex:1;max-width:330px;text-align:center;padding:24px 26px;font:italic 30px/1 Georgia,serif;
  background:#c75d3a;color:#fff;border-radius:999px;white-space:nowrap}
.live{padding:20px 26px;font:26px/1 Georgia,serif;border:1.5px solid #3a352f;border-radius:999px;
  color:#f0ebe1;white-space:nowrap}
.scr-off{position:absolute;inset:0;pointer-events:none;
  background:linear-gradient(150deg,#34302b 0%,#121110 38%,#0b0a09 64%,#221f1b 100%)}
.turn{padding:20px 26px 22px;border-radius:14px;border:1.5px solid #3a352f;max-width:86%;flex:none}
.turn.iris{margin-right:auto;background:#221f1c}
.turn.you{margin-left:auto;background:#2a2622}
.spk{display:flex;align-items:center;gap:12px;font:500 18px/1 system-ui,-apple-system,sans-serif;
  text-transform:uppercase;letter-spacing:.1em;color:#a59d90;margin-bottom:10px}
.pb{width:32px;height:32px;border-radius:50%;border:1.5px solid #c75d3a;color:#c75d3a;
  display:inline-flex;align-items:center;justify-content:center}
.tx{font:31px/1.42 Georgia,'Iowan Old Style',serif;color:#f0ebe1}
.tx i{color:#f3d9c9}
.fc-score{text-align:center;padding:4px 0 14px}
.fc-score .big{font:italic 58px/1.1 Georgia,serif;color:#f0ebe1}
.fc-score .sub{font:500 20px/1.2 system-ui,sans-serif;color:#a59d90;letter-spacing:.06em}
.rows{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.row{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:12px;
  background:rgba(127,168,106,.1)}
.row .ic{color:#7fa86a;display:flex}
.row .w{font:italic 27px/1 Georgia,serif;color:#f0ebe1}
.row .m{font:20px/1 system-ui,sans-serif;color:#a59d90}
.quizchip{display:inline-block;font:600 16px/1 system-ui,sans-serif;letter-spacing:.12em;
  color:#c75d3a;border:1.5px solid rgba(199,93,58,.6);border-radius:999px;padding:7px 12px;margin-bottom:12px}
.ok{color:#7fa86a}

/* --- Title + end card --- */
.title{position:absolute;left:0;right:0;text-align:center;perspective:1200px;
  font-family:Georgia,'Iowan Old Style',serif;color:#f0ebe1}
.title .l1{display:block;font-size:96px;line-height:1.05;letter-spacing:-.01em}
.title .l2{display:block;font-size:210px;line-height:1;font-style:italic;font-weight:700;letter-spacing:.01em}
.title .w,.title .c{display:inline-block}
.glow{position:absolute;left:50%;top:50%;width:1100px;height:1100px;margin:-550px 0 0 -550px;
  border-radius:50%;background:radial-gradient(closest-side,rgba(199,93,58,.30),rgba(199,93,58,.08) 55%,rgba(199,93,58,0));
  opacity:0}
.ec{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
  perspective:1200px;text-align:center;pointer-events:none}
.ec > *{opacity:0}
.ec .wm{font:italic 700 220px/1 Georgia,'Iowan Old Style',serif;color:#f0ebe1;letter-spacing:.01em}
.ec .ln{font:62px/1.2 Georgia,'Iowan Old Style',serif;color:#f0ebe1;margin-top:30px;max-width:940px}
.ec .sl{font:34px/1.35 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#a59d90;margin-top:24px;max-width:760px}
.ec .url{font:500 38px/1 system-ui,-apple-system,sans-serif;color:#c9c1b4;margin-top:36px;letter-spacing:.02em}
.ec .pill{margin-top:44px;font:italic 40px/1 Georgia,serif;color:#fff;background:#c75d3a;
  border-radius:999px;padding:26px 60px;box-shadow:0 18px 60px rgba(199,93,58,.35)}

/* --- v2: real-shaped phone (iPhone 12, 390:844); its screen holds the full-frame app at 1/S --- */
.mini{position:absolute;width:var(--pw);height:calc(var(--pw) * 844 / 390);
  left:calc(50% - var(--pw) / 2);top:calc(50% - var(--pw) * 422 / 390);
  border-radius:calc(var(--pw) * 0.135);background:#0d0c0b;padding:14px;
  box-shadow:0 0 0 2px #4a443c,0 0 0 5px #0d0c0b,0 40px 120px rgba(0,0,0,.65)}
.mini .scr{border-radius:calc(var(--pw) * 0.135 - 14px)}
.mini .island{position:absolute;left:50%;top:12px;width:30%;height:30px;margin-left:-15%;border-radius:15px;background:#000;z-index:5}
.mini .full{opacity:1;inset:auto;left:50%;top:50%;width:1080px;height:var(--H);
  margin:calc(var(--H) / -2) 0 0 -540px;background:transparent;transform-origin:50% 50%}
.mini .full .fh,.mini .full .ff{margin:0 -60px;padding-left:112px;padding-right:112px;background:#1a1816;z-index:2}
.mini .full .ff{position:relative}
.full .turn.first{max-width:600px}
.full .quizchip{font-size:22px;padding:9px 16px;margin-bottom:6px}
/* --- v2: the ad frame IS the app screen after the push-in --- */
.full{position:absolute;inset:0;background:#1a1816;display:flex;flex-direction:column;opacity:0}
.full .fh{height:140px;flex:none;display:flex;align-items:center;padding:0 52px;gap:24px;
  border-bottom:1.5px solid rgba(255,255,255,.09);position:relative}
.full .fh .ph-title{font-size:66px}
.full .fh .dots{margin-left:auto;color:#a59d90;display:flex;width:64px;height:64px;align-items:center;justify-content:center}
.full .ph-tag{position:relative;right:auto;top:auto;margin:0 0 0 auto;width:260px;height:56px}
.full .ph-tag span{height:56px;font-size:26px;padding:0 22px}
.full .ph-tag + .dots{margin-left:0}
.full .chatvp{flex:1;position:relative;overflow:hidden}
.full .turns{padding:36px 48px;gap:24px;perspective:1200px}
.full .turn{padding:26px 34px 30px;border-radius:18px;border-width:2px;max-width:82%}
.full .spk{font-size:22px;gap:14px;margin-bottom:14px}
.full .pb{width:40px;height:40px;border-width:2px}
.full .pb svg{width:15px;height:15px}
.full .tx{font-size:42px;line-height:1.36}
.full .fc-score{padding:4px 0 18px}
.full .fc-score .big{font-size:80px}
.full .fc-score .sub{font-size:26px}
.full .rows{gap:14px}
.full .row{padding:16px 20px;gap:16px;border-radius:14px}
.full .row .w{font-size:36px}
.full .row .m{font-size:26px}
.full .ff{height:184px;flex:none;display:flex;gap:22px;align-items:center;justify-content:center;
  border-top:1.5px solid rgba(255,255,255,.09);padding:0 48px}
.full .ff .mic{max-width:480px;font-size:42px;padding:34px 40px}
.full .ff .live{font-size:36px;padding:28px 36px;border-width:2px}
"""

SHARED_HTML_TAIL = r"""
<div id="controls">
  <button class="ctl" id="replay" type="button" aria-label="Replay">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
  </button>
  <button class="ctl" id="r11" type="button" aria-pressed="true" aria-label="Square, 1:1">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/></svg>1:1</button>
  <button class="ctl" id="r45" type="button" aria-pressed="false" aria-label="Portrait, 4:5">
    <svg width="12" height="15" viewBox="0 0 20 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="2" width="16" height="20" rx="2"/></svg>4:5</button>
  <div class="prog" aria-hidden="true"><i id="pfill"></i></div>
  <span class="time" id="time">0 / 0s</span>
</div>
"""

SHARED_JS = r"""
const $=(s,r=document)=>r.querySelector(s);
const $$=(s,r=document)=>Array.from(r.querySelectorAll(s));
const stage=$('#stage'), frame=$('#frame'), ctrls=$('#controls');
const EASE='cubic-bezier(.22,.8,.24,1)', INOUT='cubic-bezier(.45,0,.55,1)',
      BACK='cubic-bezier(.2,.9,.3,1.25)', LIN='linear';
let H=1080, anims=[], clockA=null; const keys=new Map();
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
function key(el,t,props,ease){ if(typeof el==='string') el=$(el);
  if(!keys.has(el)) keys.set(el,[]); keys.get(el).push([t,props,ease]); }
function move(el,t0,t1,from,to,ease){ key(el,t0,from); key(el,t1,to,ease||EASE); }
function commit(){
  for(const [el,ks] of keys){
    ks.forEach((k,i)=>k.push(i)); ks.sort((a,b)=>a[0]-b[0]||a[3]-b[3]);
    const names=new Set(); ks.forEach(k=>Object.keys(k[1]).forEach(n=>names.add(n)));
    for(const n of names){
      const pk=ks.filter(k=>n in k[1]);
      const fr=[{offset:0,[n]:pk[0][1][n],easing:LIN}];
      for(const k of pk){ fr[fr.length-1].easing=k[2]||EASE;
        fr.push({offset:Math.min(1,Math.max(0,k[0]/TOTAL)),[n]:k[1][n],easing:LIN}); }
      fr.push({offset:1,[n]:pk[pk.length-1][1][n]});
      const a=el.animate(fr,{duration:TOTAL*1000,fill:'both'});
      if(el.id==='pfill') clockA=a; anims.push(a);
    }
  }
  keys.clear();
}
function now(){ return clockA ? (clockA.currentTime||0)/1000 : 0; }
function play(from){ anims.forEach(a=>{ a.currentTime=from*1000; a.play(); }); }
function seek(t){ anims.forEach(a=>{ a.pause(); a.currentTime=Math.min(TOTAL,t)*1000; }); reflow(Math.min(TOTAL,t)); }
function fit(){
  const aw=window.innerWidth-16, ah=window.innerHeight-24-54;
  const s=Math.max(.1,Math.min(aw/1080, ah/H));
  frame.style.width=(1080*s)+'px'; frame.style.height=(H*s)+'px';
  stage.style.transform='scale('+s+')';
  ctrls.style.width=Math.max(1080*s,Math.min(window.innerWidth-16,340))+'px';
}
function setH(h){ H=h; stage.style.setProperty('--H',H+'px'); stage.classList.toggle('r45',H>1080);
  $('#r11').setAttribute('aria-pressed',String(H===1080)); $('#r45').setAttribute('aria-pressed',String(H!==1080)); }
function rebuild(keepT){
  const t=keepT?now():0; const running=clockA&&clockA.playState==='running';
  anims.forEach(a=>a.cancel()); anims=[]; clockA=null;
  fit(); BUILD(H);
  key('#pfill',0,{transform:'scaleX(0)'}); key('#pfill',TOTAL,{transform:'scaleX(1)'},LIN);
  commit();
  if(keepT){ running?play(t):seek(t); }
}

/* v2 intro: title + real phone entrance with Iris's first bubble already on screen, then the push-in.
   The phone's screen holds the full-frame app scaled by 1/S, so at phone scale S it is exactly the frame. */
function phonePT(x,y,z,a,b,c,s){ return 'translate3d('+x+'px,'+y+'px,'+z+'px) rotateX('+a+'deg) rotateY('+b+'deg) rotateZ('+c+'deg) scale('+(s||1)+')'; }
function intro(H,mode){
  const pw=H>1080?560:460, ph=pw*844/390, S=1080/(pw-28)*1.05, dy=380;
  SS=S; P0=1.3; P1=2.0;
  stage.style.setProperty('--pw',pw+'px');
  const p=$('#phone');
  key(p,0.1,{opacity:0,transform:phonePT(560,dy+620,-500,0,-28,10,1)});
  key(p,0.3,{opacity:1},LIN);
  key(p,0.85,{transform:phonePT(0,dy,0,0,0,0,1)},'cubic-bezier(.2,.8,.3,1)');
  key(p,0.9,{transform:phonePT(0,dy,0,0,0,0,1)});
  key(p,P0,{transform:phonePT(0,0,0,0,0,0,1)},'cubic-bezier(.4,0,.6,1)');
  key(p,P1,{transform:phonePT(0,0,0,0,0,0,S)},INOUT);
  /* reflow: the app screen is laid out at the phone screen's current size every frame (see reflow()) */
  RF={sw:pw-28, sh:ph-28, S, H, u0:.7, T:42, F:.97, D:.32, cfg:null};
  flowFull(); RF.mode='flow'; RF.text=LINES.find(l=>l.pre).text;
  /* the original animates these with transforms that end at identity; keep identity animations so the
     post-push compositing (and so every pixel after t=2.0) matches it */
  ['#fh','#fvp','#ff'].forEach(s=>{ key(s,0,{transform:'translateY(0px)'}); key(s,P1,{transform:'translateY(0px)'}); });
  /* title */
  const ti=$('#title');
  $$('.title .w').forEach((w,i)=>{ const s=i*.12;
    move(w,s,s+.5,{opacity:0,transform:'translate3d(0px,80px,-380px) rotateX(-70deg)'},
                  {opacity:1,transform:'translate3d(0px,0px,0px) rotateX(0deg)'},'cubic-bezier(.2,.85,.3,1.06)'); });
  if(mode==='lid'){ ti.style.transformOrigin='50% 100%';
    move(ti,0.9,1.35,{opacity:1,transform:'translate3d(0px,0px,0px) rotateX(0deg)'},
                     {opacity:0,transform:'translate3d(0px,-120px,-200px) rotateX(96deg)'},'cubic-bezier(.55,0,.6,1)'); }
  else if(mode==='flip'){ ti.style.transformOrigin='50% 0%';
    move(ti,0.9,1.3,{opacity:1,transform:'translate3d(0px,0px,0px) rotateX(0deg)'},
                    {opacity:0,transform:'translate3d(0px,-120px,-300px) rotateX(-85deg)'},'cubic-bezier(.5,0,.7,1)'); }
  move('#glow',0.1,1.0,{opacity:0,transform:'scale(.6)'},{opacity:1,transform:'scale(1)'});
  return {S,P0,P1};
}
function outro(t){ const p=$('#phone');
  key(p,t,{opacity:1,transform:phonePT(0,0,0,0,0,0,SS)});
  key(p,t+.8,{transform:phonePT(0,-40,-1500,18,0,0,SS)},'cubic-bezier(.5,0,.7,1)');
  key(p,t+.15,{opacity:1}); key(p,t+.55,{opacity:0},LIN);
  move('#glow',t,t+1.2,{opacity:1,transform:'scale(1)'},{opacity:.75,transform:'scale(1.25)'}); }

/* ---- Reflow intro ----
   During the fly-in and push the app screen is NOT a scaled-down 1080 layout. Each frame it is laid out
   at the phone screen's current size: the app box is the visible part of the screen (screen minus island
   and home-indicator insets, clipped to the ad frame), chrome is drawn at UI scale u (0.7 -> 1), and the
   first bubble's text is held at a constant 42 ad px. As the phone grows the bubble widens continuously;
   the words only re-break at line-count changes, and when they do each word slides from its old spot to
   its new one (deterministic in t, so seeking and Replay give the same frame). At t >= P1 everything is
   back in normal flow, identical to 01-open-up.html. */
let RF=null;
function bez(x1,y1,x2,y2){ const f=(a,b,t)=>3*a*t*(1-t)*(1-t)+3*b*t*t*(1-t)+t*t*t;
  return x=>{ if(x<=0) return 0; if(x>=1) return 1; let lo=0,hi=1,t=x;
    for(let i=0;i<48;i++){ t=(lo+hi)/2; if(f(x1,x2,t)<x) lo=t; else hi=t; } return f(y1,y2,t); }; }
const INOUTF=bez(.45,0,.55,1), SLIDE=bez(.4,0,.2,1);
function wordsHTML(text){ return text.split(' ').map(w=>'<span class="wd">'+w+'</span>').join(' '); }
function geo(t){ const R=RF, p=t<=P0?0:t>=P1?1:INOUTF((t-P0)/(P1-P0));
  const s=1+(R.S-1)*p, u=R.u0+(1-R.u0)*p;
  const wl=Math.min(R.sw,1080/s), top=Math.max(46,R.sh/2-R.H/(2*s)), bot=Math.min(R.sh-18,R.sh/2+R.H/(2*s));
  const wA=wl*s, hA=(bot-top)*s, tw=Math.min(532,R.F*(wA-96*u)-68*u);
  return {p,s,u,wl,top,bot,wA,hA,tw}; }
function setFull(g){ const f=$('#full').style;
  f.left=((RF.sw-g.wl)/2)+'px'; f.top=g.top+'px'; f.margin='0';
  f.width=(g.wA/g.u)+'px'; f.height=(g.hA/g.u)+'px'; f.transformOrigin='0 0'; f.transform='scale('+(g.u/g.s)+')'; }
/* final state: exactly the placement 01-open-up.html uses (CSS centring + scale(1/S)), so t >= P1 renders identically */
function flowFull(){ const f=$('#full').style; f.left=f.top=f.margin=f.width=f.height=f.transformOrigin='';
  f.transform='scale('+(1/RF.S)+')'; }
function measure(first){
  const tx=$('.tx',first), m=document.createElement('div'); m.className='tx';
  m.style.cssText='position:absolute;left:-99999px;top:0;visibility:hidden;font-size:'+RF.T+'px;line-height:1.36';
  m.innerHTML=tx.innerHTML; document.body.appendChild(m);
  const ws=$$('.wd',m);
  const lay=w=>{ m.style.width=w+'px'; const r=m.getBoundingClientRect();
    const pos=ws.map(e=>{ const b=e.getBoundingClientRect(); return [b.left-r.left,b.top-r.top]; });
    const lines=[]; let ln=0; pos.forEach((q,i)=>{ if(i&&q[1]>pos[i-1][1]+1) ln++; lines.push(ln); });
    return {w,pos,h:r.height,lines,key:lines.join(','),n:ln+1}; };
  const w0=geo(0).tw, wE=532, all=[lay(w0)];
  for(let w=Math.ceil(w0);w<wE;w++){ const c=lay(w); if(c.key!==all[all.length-1].key) all.push(c); }
  const fin=lay(wE); if(fin.key!==all[all.length-1].key) all.push(fin);
  /* jitter control: of the natural re-breaks along the way (window.__reflowAll counts them), keep only
     the opening layout and the final one, so the words move exactly once while the bubble widens */
  const keep=[all[0]]; const lastAll=all[all.length-1];
  if(lastAll.key!==all[0].key) keep.push(lastAll);
  m.remove();
  /* time at which the bubble's text width first reaches each layout's width; slides are chained */
  const tAt=w=>{ if(geo(P0).tw>=w) return P0; let lo=P0,hi=P1; for(let i=0;i<40;i++){ const mid=(lo+hi)/2; if(geo(mid).tw>=w) hi=mid; else lo=mid; } return hi; };
  let prevEnd=0; keep.forEach((c,i)=>{ if(!i) return;
    let a=Math.max(tAt(c.w),prevEnd), b=Math.min(a+RF.D,P1); if(b-a<.08){ a=Math.max(prevEnd,P1-.08); b=P1; }
    c.t0=a; c.t1=b; prevEnd=b; });
  window.__reflowPlan=keep.map(c=>({w:Math.round(c.w),lines:c.n,t0:c.t0,t1:c.t1}));
  window.__reflowAll=all.length;
  return keep;
}
function reflow(t){
  if(!RF) return; const first=$('.turn.first'); if(!first) return;
  const tx=$('.tx',first);
  if(t>=P1){ if(RF.mode!=='flow'){ flowFull(); first.style.cssText=''; tx.style.cssText='';
      tx.textContent=RF.text; RF.mode='flow'; } return; }
  /* intro only: the text is split into word spans (normal flow keeps the plain text node, as in the original) */
  if(RF.mode!=='reflow') tx.innerHTML=wordsHTML(RF.text);
  if(!RF.cfg) RF.cfg=measure(first);
  const ws=$$('.wd',tx);
  const g=geo(t), u=g.u, C=RF.cfg; setFull(g);
  let a=C[0], b=C[0], q=0;
  for(let i=1;i<C.length;i++){ if(t<C[i].t0) break; a=C[i-1]; b=C[i];
    q=t>=C[i].t1?1:(t-C[i].t0)/(C[i].t1-C[i].t0); }
  first.style.maxWidth='none'; first.style.width=((g.tw+68*u)/u)+'px';
  tx.style.cssText='position:relative;font-size:'+(RF.T/u)+'px;width:'+(g.tw/u)+'px;height:'+((a.h+(b.h-a.h)*SLIDE(q))/u)+'px';
  /* FLIP: every word slides straight from its old spot to its new one; words that change line dip to 35%
     opacity mid-flight so the crossing reads as motion, not as overlapping text */
  ws.forEach((w,i)=>{ const A=a.pos[i], B=b.pos[i]; let x, y, o=1;
    const e=SLIDE(q); x=A[0]+(B[0]-A[0])*e; y=A[1]+(B[1]-A[1])*e;
    if(a.lines[i]!==b.lines[i]) o=1-.65*Math.sin(Math.PI*q);
    w.style.cssText='position:absolute;white-space:nowrap;left:'+(x/u)+'px;top:'+(y/u)+'px;opacity:'+o; });
  RF.mode='reflow';
}
/* chat helpers */
const PLAY='<span class="pb"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6,3 20,12 6,21"/></svg></span>';
const CHECK=(s)=>'<svg width="'+s+'" height="'+s+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
function bubble(it){ const d=document.createElement('div'); d.className='turn '+it.who+(it.pre?' first':'');
  d.innerHTML='<div class="spk">'+(it.who==='iris'?'Iris'+PLAY:'You')+'</div>'+(it.raw||('<div class="tx">'+it.html+'</div>'));
  return d; }
let P0=1.35, P1=2.0, SS=1;
function chat(turns,items){
  turns.innerHTML=''; const els=items.map(it=>{ const d=bubble(it); turns.appendChild(d); return d; });
  const vh=turns.parentElement.clientHeight; let y=0;
  key(turns,0,{transform:'translateY(0px)'});
  els.forEach((d,i)=>{ const t=items[i].t;
    if(items[i].pre){ key(d,0,{transform:'scale(1)'}); key(d,P1,{transform:'scale(1)'}); return; }
    move(d,t,t+.6,{opacity:0,transform:'translate3d(0px,80px,-260px) rotateX(28deg)'},
                  {opacity:1,transform:'translate3d(0px,0px,0px) rotateX(0deg)'},'cubic-bezier(.2,.85,.3,1.1)');
    const ny=Math.min(0,vh-(d.offsetTop+d.offsetHeight+26));
    if(ny!==y){ move(turns,t-.02,t+.55,{transform:'translateY('+y+'px)'},{transform:'translateY('+ny+'px)'}); y=ny; }
  });
  return els;
}
function tags(el,list,end){ el.innerHTML=list.map(x=>'<span>'+x[1]+'</span>').join('');
  $$('span',el).forEach((s,i)=>{ const t=list[i][0], t2=i+1<list.length?list[i+1][0]:end;
    key(s,0,{opacity:0,transform:'translateY(14px)'});
    move(s,t,t+.4,{opacity:0,transform:'translateY(14px)'},{opacity:1,transform:'translateY(0px)'});
    move(s,t2-.3,t2,{opacity:1,transform:'translateY(0px)'},{opacity:0,transform:'translateY(-14px)'});
  }); }
function endcard(t){ $$('.ec > *').forEach((c,i)=>{ const s=t+i*.22;
  move(c,s,s+.8,{opacity:0,transform:'translate3d(0px,70px,-320px) rotateX(32deg)'},
                {opacity:1,transform:'translate3d(0px,0px,0px) rotateX(0deg)'},'cubic-bezier(.2,.85,.3,1.08)'); }); }
function titleIn(t,gap){ $$('.title .w').forEach((w,i)=>{ const s=t+i*(gap||.2);
  move(w,s,s+.75,{opacity:0,transform:'translate3d(0px,90px,-420px) rotateX(-75deg)'},
                {opacity:1,transform:'translate3d(0px,0px,0px) rotateX(0deg)'},'cubic-bezier(.2,.85,.3,1.06)'); }); }

$('#replay').addEventListener('click',()=>{ play(0); });
$('#r11').addEventListener('click',()=>{ if(H!==1080){ setH(1080); rebuild(true); } });
$('#r45').addEventListener('click',()=>{ if(H!==1350){ setH(1350); rebuild(true); } });
window.addEventListener('resize',fit);
(function tick(){ const t=now(); reflow(t); $('#time').textContent=(Math.min(TOTAL,Math.floor(t)))+' / '+TOTAL+'s'; requestAnimationFrame(tick); })();
window.__seek=(t)=>seek(t); window.__total=()=>TOTAL;
setH(1080); rebuild(false);
if(reduce) seek(TOTAL); else play(0);
"""

ENDCARD = """<div class="ec"><div class="wm">Iris</div>
<div class="ln">Speak to Iris and Iris speaks back.</div>
<div class="sl">The new way to learn a language: with a real conversation partner.</div>
<div class="url">askiris.site</div><div class="pill">Start talking</div></div>"""

TITLE2 = """<div class="title" id="title"><span class="l1"><span class="w">Learn</span> <span class="w">with</span></span><span class="l2"><span class="w">Iris</span></span></div>"""

PHONE = """<div class="phone" id="phone"><div class="scr">
<div class="ph-head"><span class="ph-title">Iris</span><span class="ph-tag" id="tag"></span></div>
<div class="chatvp"><div class="turns" id="turns"></div></div>
<div class="ph-foot"><span class="mic">hold to talk</span><span class="live">go live</span></div>
<div class="scr-off" id="scroff"></div></div></div>"""


DOTS = '<span class="dots"><svg width="%d" height="%d" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="4" cy="10" r="1.8"/><circle cx="10" cy="10" r="1.8"/><circle cx="16" cy="10" r="1.8"/></svg></span>'

MINI = ("""<div class="mini" id="phone"><div class="scr"><span class="island"></span>
<div class="full" id="full">
<div class="fh" id="fh"><span class="ph-title">Iris</span><span class="ph-tag" id="tag"></span>""" + DOTS % (40, 40) + """</div>
<div class="chatvp" id="fvp"><div class="turns" id="turns"></div>%FULLEXTRA%</div>
<div class="ff" id="ff"><span class="mic">hold to talk</span><span class="live">go live</span></div></div>
</div></div>""")
FULL = ''

def page(num, name, search, css, body, js, total):
    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>Iris ad {num}: {name}</title>
<meta name="claude:search" content="{search}">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<style>{SHARED_CSS}
{css}</style></head>
<body>
<div id="frame"><div id="stage" aria-label="Animated ad: {name}">
{body}
</div></div>
{SHARED_HTML_TAIL}
<script>
const TOTAL={total};
{js}
{SHARED_JS}
</script>
</body></html>
"""


def lines_js(mod):
    import json
    L = mod.get('LINES')
    if not L:
        return ''
    cues = [{'t': l['t'], 'who': l['who'], 'text': l['text']} for l in L if l.get('text')]
    return ('const LINES=' + json.dumps(L, ensure_ascii=False) + ';\n'
            '/* CUES: one entry per spoken line; t = seconds when that bubble appears (for voice timing). */\n'
            'const CUES=' + json.dumps(cues, ensure_ascii=False, indent=1) + ';\n')


def build(spec):
    mod = {}
    import sys; sys.path.insert(0, HERE)
    exec(open(os.path.join(HERE, spec)).read(), mod)
    html = page(mod['NUM'], mod['NAME'], mod['SEARCH'], mod['CSS'],
                mod['BODY'].replace('%MINI%', MINI).replace('%FULL%', FULL).replace('%FULLEXTRA%', mod.get('FULLEXTRA', '')).replace('%PHONE%', PHONE).replace('%TITLE%', TITLE2)
                .replace('%END%', ENDCARD), lines_js(mod) + mod['JS'], mod['TOTAL'])
    path = os.path.join(OUT, mod['FILE'])
    open(path, 'w').write(html)
    print('wrote', path, len(html))


if __name__ == '__main__':
    import sys
    for s in (sys.argv[1:] or ['ad01.py']):
        build(s)
