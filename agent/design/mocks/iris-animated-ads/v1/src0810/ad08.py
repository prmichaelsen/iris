from build import iris, you, chat, w, ENDCARD

NN, SLUG, NAME, T = "08", "constellation", "Constellation", 30
SEARCH = ("A 30-second animated Instagram ad mock for Iris, the German tutor you talk to, in square and 4:5 frames. "
          "Each German word the learner picks up in the chat flies out of its bubble and becomes a labelled star in a "
          "rotating 3D starfield; lines join the stars into a constellation that frames the end card.")

TURNS = [
    iris(3.8, "Hi, I’m Iris! I’ll help you learn Deutsch. What do you know so far?"),
    you(6.0, "I’m completely new to it."),
    iris(7.4, f"No problem — let’s start with “{w('hallo')}” and “{w('tschüss')}.”"),
    you(10.4, "Hallo and Tschüss."),
    iris(11.6, f"Perfect! “{w('danke')}” means thanks, and “{w('bitte')}” means please."),
    iris(14.8, f"Wunderbar! Last two: “{w('ja')}” means yes, “{w('nein')}” means no."),
    you(17.8, "Ich heiße Patrick."),
    iris(19.0, f"Schön, dich kennenzulernen, Patrick! You can reply: “{w('Freut mich', 'freut')}!”"),
]

STARS = [("hallo", "hello"), ("tschüss", "bye"), ("danke", "thanks"), ("bitte", "please"),
         ("ja", "yes"), ("nein", "no"), ("Freut mich", "pleased to meet you")]

BODY = (
    '<canvas id="dust" width="1080" height="1350"></canvas>'
    '<svg id="lines" width="1080" height="1350" viewBox="0 0 1080 1350"></svg>'
    '<div id="stars">' + "".join(
        f'<div class="star" data-i="{i}"><i class="dot"></i><div class="lab"><b>{de}</b><span>{en}</span></div></div>'
        for i, (de, en) in enumerate(STARS)) + '</div>'
    '<div class="pw"><div class="pin">' + chat(TURNS) + '</div></div>'
    '<div id="flies">' + "".join(f'<div class="fly">{de}</div>' for de, en in STARS) + '</div>'
    '<div class="title"><div class="lw">Learn with</div><div class="iris">'
    + "".join(f'<span>{c}</span>' for c in "Iris") + '</div></div>'
    + ENDCARD)

CSS = """
#stage{background:radial-gradient(120% 90% at 50% 30%,#1d1a17 0%,#121010 55%,#0a0908 100%)}
#dust,#lines{position:absolute;left:0;top:0}
#stars,#flies{position:absolute;inset:0}
.star{position:absolute;left:0;top:0;width:0;height:0;will-change:transform,opacity}
.star .dot{position:absolute;left:-22px;top:-22px;width:44px;height:44px;border-radius:50%;
  background:radial-gradient(circle,#fff6e8 0 12%,rgba(240,170,120,.85) 22%,rgba(199,93,58,.35) 45%,rgba(199,93,58,0) 70%)}
.star .lab{position:absolute;left:-150px;width:300px;top:22px;text-align:center;line-height:1.1}
.star .lab b{display:block;font-family:var(--serif);font-style:italic;font-weight:normal;font-size:40px;color:#f3ebdd;
  text-shadow:0 0 18px rgba(232,135,95,.55)}
.star.up .lab{top:auto;bottom:22px}
.star .lab span{display:block;font-family:var(--sans);font-size:22px;letter-spacing:.06em;color:var(--muted);margin-top:4px}
.pw{position:absolute;left:236px;width:608px;perspective:1600px;perspective-origin:50% 0;z-index:5}
.pin{position:absolute;inset:0;transform-origin:50% 0;will-change:transform,opacity}
.pin .screen{left:0;top:0;width:380px;transform:scale(1.6);box-shadow:0 0 0 1px #3a352f,0 30px 80px rgba(0,0,0,.6),0 0 120px rgba(199,93,58,.12)}
.fly{position:absolute;left:0;top:0;font-family:var(--serif);font-style:italic;font-size:30px;color:#ffd9c2;white-space:nowrap;
  text-shadow:0 0 14px rgba(232,135,95,.9),0 0 34px rgba(199,93,58,.6);opacity:0;z-index:8;will-change:transform,opacity}
#flies{z-index:8;pointer-events:none}
.title{position:absolute;left:0;right:0;top:50%;text-align:center;z-index:9;perspective:1000px}
.title .lw{font-family:var(--sans);font-size:44px;letter-spacing:.32em;text-transform:uppercase;color:var(--muted);padding-left:.32em}
.title .iris{font-family:var(--serif);font-style:italic;font-weight:bold;font-size:230px;line-height:1.05;color:var(--ink);
  text-shadow:0 0 60px rgba(199,93,58,.45)}
.title .iris span,.title .lw{display:inline-block;will-change:transform,opacity}
.endcard{z-index:20}
.endcard .hl{max-width:600px}
.endcard .sub{max-width:560px;font-size:28px}
.endcard .wm{font-size:150px}
.endcard .pill{margin-top:30px}
"""

JS = r"""
(function(){
var N=7, LAND=[9.2,9.7,13.4,13.9,16.6,17.1,20.9], OM=3*Math.PI/180;
var SIDE=[1,-1,1,-1,1,-1,1], YL=[-330,-250,-90,30,150,290,380];
var stars,flies,lines,ctx,chat,pin,pw,title,irisL,lw,dust=[],starts=[];
function rnd(i){var x=Math.sin(i*127.1+311.7)*43758.5453;return x-Math.floor(x)}
for(var i=0;i<170;i++){var u=rnd(i)*2-1,a=rnd(i+500)*6.283,r=Math.sqrt(1-u*u);dust.push([r*Math.cos(a)*1500,u*1500,r*Math.sin(a)*1500,rnd(i+900)])}
AD.init=function(){stars=$$('.star');flies=$$('.fly');lines=$('#lines');ctx=$('#dust').getContext('2d');
  pin=$('.pin');pw=$('.pw');title=$('.title');irisL=$$('.title .iris span');lw=$('.title .lw');
  var s='';for(var i=0;i<N;i++)s+='<line stroke="rgba(240,190,150,.55)" stroke-width="2" stroke-linecap="round"/>';
  lines.innerHTML=s;lines=$$('line',lines);chat=new Chat($('.screen'))};
AD.layout=function(){var H=AD.H,top=H===1080?96:230,h=H===1080?H-96-48:H-230-70;
  pw.style.top=top+'px';pw.style.height=h+'px';var sc=$('.screen');sc.style.height=(h/1.6)+'px';
  chat.measure();
  // where each word sits in its bubble at the moment it takes off
  starts=LAND.map(function(L,i){render(L-1.0);var r=stageRect($$('.screen .w')[i]);return [r.cx,r.cy]})};
function theta(t){return OM*t+kf(t,[[21.5,0],[28.5,Math.PI*0.9]])}
function phi(i,t){var land=SIDE[i]*Math.PI/2-OM*LAND[i],fin=Math.PI+Math.PI/N+i*2*Math.PI/N-theta(28.5);
  // unwrap so the move is short
  while(fin-land>Math.PI)fin-=2*Math.PI;while(land-fin>Math.PI)fin+=2*Math.PI;
  return lerp(land,fin,E.io(seg(t,21.5,28.5)))}
function project(i,t){var H=AD.H,cx=540,cy=kf(t,[[21.5,H/2+(H===1080?20:60)],[28.5,H/2]]);
  var R=kf(t,[[21.5,422],[28.5,400]]),tau=kf(t,[[21.5,0.14],[28.5,1.0]]);
  var a=phi(i,t)+theta(t);
  var y=lerp(YL[i],(i%2?24:-24),E.io(seg(t,21.5,28.5)));
  var x=R*Math.sin(a),z=R*Math.cos(a);var y2=y*Math.cos(tau)+z*Math.sin(tau),z2=-y*Math.sin(tau)+z*Math.cos(tau);
  var k=1100/(1100-z2);return {x:cx+x*k,y:cy+y2*k,k:k,z:z2}}
function render(t){var H=AD.H;
  // dust: warp in, then slow drift
  ctx.clearRect(0,0,1080,1350);var th=theta(t)*0.35,tau=kf(t,[[21.5,0.14],[28.5,0.6]]),dz=kf(t,[[0,-1400],[3.2,0]],E.out);
  for(var i=0;i<dust.length;i++){var d=dust[i],x=d[0]*Math.cos(th)+d[2]*Math.sin(th),z=-d[0]*Math.sin(th)+d[2]*Math.cos(th);
    var y=d[1]*Math.cos(tau)+z*Math.sin(tau);z=-d[1]*Math.sin(tau)+z*Math.cos(tau)-dz;if(z>1500)continue;
    var k=1100/(1600-z);var sx=540+x*k,sy=H/2+y*k;if(sx<0||sx>1080||sy<0||sy>H)continue;
    ctx.fillStyle='rgba(233,227,216,'+(0.15+0.55*d[3])*clamp(k,0,1)+')';var sz=1+1.6*d[3]*k;ctx.fillRect(sx,sy,sz,sz)}
  // title open
  var to=1-E.in(seg(t,2.1,2.9));
  lw.style.opacity=E.out(seg(t,0.2,0.9))*to;
  lw.style.transform='translateY(-170px) translateZ('+(-400*(1-E.out(seg(t,0.2,1.0))))+'px)';
  irisL.forEach(function(s,i){var p=E.out(seg(t,0.35+i*0.14,1.35+i*0.14));
    s.style.opacity=p*to;s.style.transform='translateZ('+(-1400*(1-p)+300*(1-to))+'px) rotateY('+(-70*(1-p))+'deg) translateY('+(-140-160*(1-to))+'px)'});
  // panel opens (unfolds from the top edge), then recedes into the sky
  var po=E.out(seg(t,2.8,3.8)),pr=E.io(seg(t,21.4,22.6));
  pin.style.opacity=Math.min(po,1-pr);
  pin.style.transform='translateZ('+(-900*pr)+'px) rotateX('+(-82*(1-po)+18*pr)+'deg)';
  chat.render(t);
  $$('.screen .w').forEach(function(n,i){n.classList.toggle('lit',t>=LAND[i]-1.0)});
  // stars
  var cy0=project(0,t),P=[];cy0=kf(t,[[21.5,H/2+(H===1080?20:60)],[28.5,H/2]]);for(var i=0;i<N;i++){var p=project(i,t);P.push(p);var s=stars[i];
    var on=seg(t,LAND[i]-0.08,LAND[i]+0.35),pop=t>=LAND[i]?E.back(seg(t,LAND[i],LAND[i]+0.5)):0;
    var depth=clamp((p.z+500)/700,0.25,1),endScale=lerp(1,0.78,E.io(seg(t,23,28.5)));
    s.style.opacity=on*depth;
    s.style.transform='translate('+p.x.toFixed(1)+'px,'+p.y.toFixed(1)+'px) scale('+(p.k*endScale*(0.6+0.4*pop)).toFixed(3)+')';
    s.style.zIndex=p.z>0?3:2;s.classList.toggle('up',t>22.5&&p.y<cy0-40)}
  // constellation lines, drawn as each star lands; the loop closes as the ring forms
  for(var i=0;i<N;i++){var a=P[i],b=P[(i+1)%N],q=i<N-1?seg(t,LAND[i+1]-0.1,LAND[i+1]+0.6):seg(t,26.0,27.2);
    var l=lines[i];if(q<=0){l.setAttribute('stroke-opacity',0);continue}
    l.setAttribute('stroke-opacity',(0.25+0.6*Math.min(a.k,b.k)*0.8).toFixed(2));
    l.setAttribute('x1',a.x.toFixed(1));l.setAttribute('y1',a.y.toFixed(1));
    l.setAttribute('x2',lerp(a.x,b.x,E.io(q)).toFixed(1));l.setAttribute('y2',lerp(a.y,b.y,E.io(q)).toFixed(1))}
  // words fly from bubble to star
  for(var i=0;i<N;i++){var f=flies[i],st=starts[i]||[540,540],p=seg(t,LAND[i]-1.0,LAND[i]);
    if(p<=0||p>=1){f.style.opacity=0;continue}var e=E.io(p),tg=P[i];
    var x=lerp(st[0],tg.x,e),y=lerp(st[1],tg.y+44,e)-Math.sin(Math.PI*e)*160;
    f.style.opacity=Math.min(1,p*6)*(1-seg(p,0.85,1));
    f.style.transform='translate('+x.toFixed(1)+'px,'+y.toFixed(1)+'px) translate(-50%,-50%) scale('+lerp(1,1.33,e).toFixed(3)+')'}
  endcard(t,26.6)}
AD.render=render;
})();
"""
