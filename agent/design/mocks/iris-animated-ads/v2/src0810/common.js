/* Shared timeline, stage fitting, chat playback and end card. Every frame is a pure function of t, so Replay and seeking are exact. */
var clamp=function(v,a,b){return v<a?a:v>b?b:v};
var lerp=function(a,b,p){return a+(b-a)*p};
var seg=function(t,a,b){return clamp((t-a)/(b-a),0,1)};
var E={lin:function(p){return p},
  out:function(p){return 1-Math.pow(1-p,3)},
  in:function(p){return p*p*p},
  io:function(p){return p<.5?4*p*p*p:1-Math.pow(-2*p+2,3)/2},
  back:function(p){var c=1.5;return 1+(c+1)*Math.pow(p-1,3)+c*Math.pow(p-1,2)}};
/* keyframes: [[t,v],...] eased between keys */
function kf(t,keys,ease){ease=ease||E.io;if(t<=keys[0][0])return keys[0][1];
  for(var i=1;i<keys.length;i++){if(t<=keys[i][0]){var a=keys[i-1],b=keys[i];return lerp(a[1],b[1],ease((t-a[0])/(b[0]-a[0])))}}
  return keys[keys.length-1][1]}
var $=function(s,r){return (r||document).querySelector(s)};
var $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var AD=window.AD||{};AD.H=1080;AD.s=1;

function Chat(el){this.el=el;this.scroll=$('.scroll',el);this.list=$('.turns',el);this.mic=$('.mic',el);
  this.turns=$$('.turn',this.list).map(function(n){return {n:n,at:+n.dataset.at,user:n.classList.contains('turn-user')}});this.measure()}
Chat.prototype.measure=function(){var vh=this.scroll.clientHeight;
  this.targets=this.turns.map(function(o){return Math.max(0,o.n.offsetTop+o.n.offsetHeight+14-vh)})};
Chat.prototype.render=function(t){var y=0,self=this,press=false;
  this.turns.forEach(function(o,i){
    if(t>=o.at)y=lerp(y,self.targets[i],E.io(seg(t,o.at,o.at+.6)));
    var p=E.out(seg(t,o.at,o.at+.5));
    o.n.style.opacity=p;
    o.n.style.transform='translateY('+((1-p)*26).toFixed(1)+'px) scale('+(0.94+0.06*p).toFixed(3)+')';
    o.n.style.transformOrigin=o.user?'100% 100%':'0 100%';
    if(o.user&&t>o.at-1.3&&t<o.at-.05)press=true;});
  this.list.style.transform='translateY('+(-y).toFixed(1)+'px)';
  if(this.mic){this.mic.style.transform=press?'scale(.97)':'none';this.mic.style.background=press?'#b94a3a':'';this.mic.style.borderColor=press?'#b94a3a':''}};


/* v2 phone: a real-shaped phone whose screen holds the full-frame app layout (.band). At k=1 the
   screen is 5% wider than the frame, the band sits exactly on the stage and the bezel is off-frame. */
var PUSH0=1.15,PUSH1=1.9;
function Phone(el){this.el=el;this.band=$('.band',el);this.pbg=$('.pbg',el);this.fh=$('.fh',this.band);this.ff=$('.ff',this.band)}
Phone.prototype.layout=function(){var H=AD.H;this.band.style.height=H+'px';this.band.style.top=((2454-H)/2)+'px'};
Phone.prototype.pose=function(p){this.el.style.opacity=p.op==null?1:p.op;
  this.el.style.transform='translate3d('+(p.x-607).toFixed(1)+'px,'+(p.y-1267).toFixed(1)+'px,'+(p.z||0).toFixed(1)+'px) rotateX('+(p.rx||0).toFixed(2)+'deg) rotateY('+(p.ry||0).toFixed(2)+'deg) rotateZ('+(p.rz||0).toFixed(2)+'deg) scale('+p.k.toFixed(4)+')'};
Phone.prototype.chrome=function(t){var o=seg(t,PUSH1-0.24,PUSH1);this.fh.style.opacity=o;this.ff.style.opacity=o};
/* entrance from below/back, settle at the mini pose m, then push in to full frame (complete at PUSH1) */
function introPose(t,m){var H=AD.H,e=E.out(seg(t,0,0.95)),p=E.io(seg(t,PUSH0,PUSH1));
  var x=lerp(m.x+(m.dx||200),m.x,e),y=lerp(m.y+620,m.y,e),z=lerp(-900,0,e),rx=lerp(46,0,e),ry=lerp(m.ry0||-24,0,e),rz=lerp(m.rz0||12,0,e);
  return {x:lerp(x,540,p),y:lerp(y,H/2,p),z:z*(1-p),rx:rx*(1-p),ry:ry*(1-p),rz:rz*(1-p),k:m.k*Math.pow(1/m.k,p),op:1}}

/* rect of el in stage coordinates */
function stageRect(el){var s=$('#stage').getBoundingClientRect(),r=el.getBoundingClientRect(),k=AD.s;
  return {x:(r.left-s.left)/k,y:(r.top-s.top)/k,w:r.width/k,h:r.height/k,cx:(r.left-s.left+r.width/2)/k,cy:(r.top-s.top+r.height/2)/k}}

function endcard(t,t0){var ec=$('.endcard');if(!ec)return;ec.style.opacity=t>=t0?1:0;
  $$('.endcard>*').forEach(function(n,i){var p=E.out(seg(t,t0+i*.32,t0+i*.32+.9));
    n.style.opacity=p;n.style.transform='perspective(900px) translateY('+((1-p)*40).toFixed(1)+'px) rotateX('+((1-p)*-35).toFixed(1)+'deg)'})}

(function(){
  var stage=$('#stage'),frame=$('.frame'),ctrl=$('.controls'),bar=$('.bar i'),time=$('.time');
  var cur=0,t0=0,playing=false,raf=0;
  function fit(){var ah=innerHeight-24-ctrl.offsetHeight-10,aw=innerWidth-24;var s=Math.min(aw/1080,ah/AD.H);AD.s=s;
    frame.style.width=(1080*s)+'px';frame.style.height=(AD.H*s)+'px';stage.style.transform='scale('+s+')';
    ctrl.style.maxWidth=Math.max(320,1080*s)+'px'}
  function show(t){cur=t;AD.render(t);bar.style.transform='scaleX('+(t/AD.T)+')';time.textContent=t.toFixed(1)+' / '+AD.T+'s'}
  function loop(now){var t=(now-t0)/1000;if(t>=AD.T){t=AD.T;playing=false}show(t);if(playing)raf=requestAnimationFrame(loop)}
  function play(){cancelAnimationFrame(raf);playing=true;t0=performance.now();show(0);raf=requestAnimationFrame(loop)}
  function setRatio(r){AD.H=r==='45'?1350:1080;stage.classList.toggle('r45',r==='45');
    $$('[data-ratio]').forEach(function(b){b.setAttribute('aria-pressed',b.dataset.ratio===r?'true':'false')});
    fit();if(AD.layout)AD.layout();show(cur)}
  $('#replay').addEventListener('click',play);
  $$('[data-ratio]').forEach(function(b){b.addEventListener('click',function(){setRatio(b.dataset.ratio)})});
  addEventListener('resize',function(){fit();if(AD.layout)AD.layout();show(cur)});
  window.__seek=function(t){cancelAnimationFrame(raf);playing=false;show(t)};
  window.__ratio=setRatio;
  fit();if(AD.init)AD.init();if(AD.layout)AD.layout();
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)show(AD.T);else play();
})();
