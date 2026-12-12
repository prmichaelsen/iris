from build import iris, you, phone, w, ENDCARD

NN, SLUG, NAME = "08", "constellation", "Constellation"
T = 30
SEARCH = ("Version 2 of a 30-second animated Instagram ad mock for Iris, the German tutor you talk to, in square and "
          "4:5 frames. A phone already showing Iris's greeting flies out of a starfield and pushes in until the ad "
          "frame is the app screen; each German word learned flies out of its bubble and becomes a labelled star "
          "behind the chat, and the constellation forms a ring around the end card.")

TURNS = [
    iris(0.3, "Hi, I’m Iris! I’ll help you learn Deutsch. What do you know so far?", show=-1),
    you(2.6, "I’m completely new to it."),
    iris(3.8, f"Let’s start with “{w('hallo')}” and “{w('tschüss')}.” They mean ‘hello’ and ‘bye’. Can you try saying hallo?"),
    you(7.2, "Hallo!"),
    iris(8.2, "Yes, there you go!"),
    iris(9.2, "Now tschüss?"),
    you(10.1, "Tschüss!"),
    iris(11.0, f"Perfect! “{w('danke')}” means thanks, and “{w('bitte')}” means please."),
    iris(14.0, f"And “{w('ja')}” means yes, “{w('nein')}” means no."),
    you(17.2, "Ich heiße Patrick."),
    iris(18.4, f"Schön, dich kennenzulernen, Patrick! Reply with “{w('Freut mich', 'freut')}!” It means ‘pleased to meet you’."),
    you(21.4, "Freut mich!"),
]

STARS = [("hallo", "hello"), ("tschüss", "bye"), ("danke", "thanks"), ("bitte", "please"),
         ("ja", "yes"), ("nein", "no"), ("Freut mich", "pleased to meet you")]

BODY = (
    '<canvas id="dust" width="1080" height="1350"></canvas>'
    '<svg id="lines" width="1080" height="1350" viewBox="0 0 1080 1350"></svg>'
    '<div id="stars">' + "".join(
        f'<div class="star" data-i="{i}"><i class="dot"></i><div class="lab"><b>{de}</b><span>{en}</span></div></div>'
        for i, (de, en) in enumerate(STARS)) + '</div>'
    '<div class="scene">' + phone(TURNS) + '</div>'
    '<div id="flies">' + "".join(f'<div class="fly">{de}</div>' for de, en in STARS) + '</div>'
    '<div class="title"><span class="lw">Learn with</span> <span class="iris">'
    + "".join(f'<span>{c}</span>' for c in "Iris") + '</span></div>'
    + ENDCARD)

CSS = """
#stage{background:radial-gradient(120% 90% at 50% 30%,#1d1a17 0%,#141211 55%,#0c0b0a 100%)}
#dust,#lines{position:absolute;left:0;top:0;z-index:1}
#stars,#flies{position:absolute;inset:0}
#stars{z-index:1}
.scene{position:absolute;inset:0;perspective:1600px;perspective-origin:50% 45%;z-index:3}
.star{position:absolute;left:0;top:0;width:0;height:0;will-change:transform,opacity}
.star .dot{position:absolute;left:-24px;top:-24px;width:48px;height:48px;border-radius:50%;
  background:radial-gradient(circle,#fff6e8 0 12%,rgba(240,170,120,.85) 22%,rgba(199,93,58,.35) 45%,rgba(199,93,58,0) 70%)}
.star .lab{position:absolute;left:-160px;width:320px;top:24px;text-align:center;line-height:1.1}
.star.up .lab{top:auto;bottom:24px}
.star .lab b{display:block;font-family:var(--serif);font-style:italic;font-weight:normal;font-size:44px;color:#f3ebdd;
  text-shadow:0 0 18px rgba(232,135,95,.55),0 0 6px #0c0b0a}
.star .lab span{display:block;font-family:var(--sans);font-size:24px;letter-spacing:.06em;color:var(--muted);margin-top:4px;text-shadow:0 0 6px #0c0b0a}
.fly{position:absolute;left:0;top:0;font-family:var(--serif);font-style:italic;font-size:42px;color:#ffd9c2;white-space:nowrap;
  text-shadow:0 0 14px rgba(232,135,95,.9),0 0 34px rgba(199,93,58,.6);opacity:0;will-change:transform,opacity}
#flies{z-index:8;pointer-events:none}
.title{position:absolute;left:0;right:0;top:36px;text-align:center;z-index:9;perspective:1000px;white-space:nowrap}
#stage.r45 .title{top:90px}
.title .lw{font-family:var(--serif);font-size:84px;color:var(--ink)}
.title .iris{font-family:var(--serif);font-style:italic;font-weight:bold;font-size:120px;line-height:1.05;color:var(--ink);
  text-shadow:0 0 50px rgba(199,93,58,.45)}
.title .iris{margin-left:22px}
.title .iris span,.title .lw{display:inline-block;will-change:transform,opacity}
.endcard{z-index:20}
.endcard .hl{max-width:600px}
.endcard .sub{max-width:560px;font-size:28px}
.endcard .wm{font-size:150px}
.endcard .pill{margin-top:30px}
"""

JS = r"""
(function(){
var N=7, LAND=[5.8,6.3,13.0,13.5,16.0,16.5,20.4], OM=3*Math.PI/180, END0=22.6, END1=28.6;
var YL=[-300,-160,-30,100,230,330,-240];
var stars,flies,lines,ctx,chat,ph,title,irisL,lw,dust=[],starts=[];
function rnd(i){var x=Math.sin(i*127.1+311.7)*43758.5453;return x-Math.floor(x)}
for(var i=0;i<170;i++){var u=rnd(i)*2-1,a=rnd(i+500)*6.283,r=Math.sqrt(1-u*u);dust.push([r*Math.cos(a)*1500,u*1500,r*Math.sin(a)*1500,rnd(i+900)])}
AD.init=function(){stars=$$('.star');flies=$$('.fly');lines=$('#lines');ctx=$('#dust').getContext('2d');
  ph=new Phone($('.phone'));title=$('.title');irisL=$$('.title .iris span');lw=$('.title .lw');
  var s='';for(var i=0;i<N;i++)s+='<line stroke="rgba(240,190,150,.55)" stroke-width="2.5" stroke-linecap="round"/>';
  lines.innerHTML=s;lines=$$('line',lines);chat=new Chat(ph.band)};
AD.layout=function(){ph.layout();chat.measure();
  starts=LAND.map(function(L,i){render(L-1.0);var r=stageRect($$('.band .w')[i]);return [r.cx,r.cy]})};
function theta(t){return OM*t+kf(t,[[END0-1,0],[END1,Math.PI*0.9]])}
function phi(i,t){var land=Math.PI/2-OM*LAND[i],fin=Math.PI+Math.PI/N+i*2*Math.PI/N-theta(END1);
  while(fin-land>Math.PI)fin-=2*Math.PI;while(land-fin>Math.PI)fin+=2*Math.PI;
  return lerp(land,fin,E.io(seg(t,END0-1,END1)))}
function cyAt(t){var H=AD.H;return kf(t,[[END0-1,H/2-20],[END1,H/2]])}
function project(i,t){var cx=540,cy=cyAt(t);
  var R=kf(t,[[END0-1,420],[END1,400]]),tau=kf(t,[[END0-1,0.12],[END1,1.0]]);
  var a=phi(i,t)+theta(t),y=lerp(YL[i],(i%2?24:-24),E.io(seg(t,END0-1,END1)));
  var x=R*Math.sin(a),z=R*Math.cos(a);var y2=y*Math.cos(tau)+z*Math.sin(tau),z2=-y*Math.sin(tau)+z*Math.cos(tau);
  var k=1100/(1100-z2);return {x:cx+x*k,y:cy+y2*k,k:k,z:z2}}
function render(t){var H=AD.H;
  ctx.clearRect(0,0,1080,1350);var th=theta(t)*0.35,tau=kf(t,[[END0-1,0.12],[END1,0.6]]),dz=kf(t,[[0,-1400],[1.9,0]],E.out);
  for(var i=0;i<dust.length;i++){var d=dust[i],x=d[0]*Math.cos(th)+d[2]*Math.sin(th),z=-d[0]*Math.sin(th)+d[2]*Math.cos(th);
    var y=d[1]*Math.cos(tau)+z*Math.sin(tau);z=-d[1]*Math.sin(tau)+z*Math.cos(tau)-dz;if(z>1500)continue;
    var k=1100/(1600-z);var sx=540+x*k,sy=H/2+y*k;if(sx<0||sx>1080||sy<0||sy>H)continue;
    ctx.fillStyle='rgba(233,227,216,'+(0.15+0.55*d[3])*clamp(k,0,1)+')';var sz=1+1.6*d[3]*k;ctx.fillRect(sx,sy,sz,sz)}
  // title sets in over the phone's entrance, then flies past the camera as the push starts
  var out=E.in(seg(t,PUSH0-0.3,PUSH0+0.15));
  lw.style.opacity=E.out(seg(t,0,0.5))*(1-out);
  lw.style.transform='translateZ('+(-400*(1-E.out(seg(t,0,0.6)))+500*out)+'px)';
  irisL.forEach(function(s,i){var p=E.out(seg(t,0.12+i*0.08,0.72+i*0.08));
    s.style.opacity=p*(1-out);s.style.transform='translateZ('+(-1200*(1-p)+500*out)+'px) rotateY('+(-70*(1-p))+'deg)'});
  // phone: Iris's greeting is on screen from the first frame; push-in completes at PUSH1
  var m=AD.H===1080?{x:540,y:604,k:0.33}:{x:540,y:740,k:0.379};
  var pose=introPose(t,m);pose.op=Math.min(pose.op,1-E.io(seg(t,END0,END0+0.8)));ph.pose(pose);ph.chrome(t);
  ph.pbg.style.opacity=1-seg(t,PUSH1,PUSH1+0.4);
  chat.render(t);
  $$('.band .w').forEach(function(n,i){n.classList.toggle('lit',t>=LAND[i]-1.0)});
  var cy0=cyAt(t),P=[];
  for(var i=0;i<N;i++){var p=project(i,t);P.push(p);var s=stars[i];
    var on=seg(t,LAND[i]-0.08,LAND[i]+0.35),pop=t>=LAND[i]?E.back(seg(t,LAND[i],LAND[i]+0.5)):0;
    var depth=clamp((p.z+500)/700,0.25,1),endScale=lerp(1,0.74,E.io(seg(t,END0+0.4,END1)));
    s.style.opacity=on*depth;
    s.style.transform='translate('+p.x.toFixed(1)+'px,'+p.y.toFixed(1)+'px) scale('+(p.k*endScale*(0.6+0.4*pop)).toFixed(3)+')';
    s.style.zIndex=p.z>0?3:2;s.classList.toggle('up',t>END0+0.5&&p.y<cy0-40)}
  for(var i=0;i<N;i++){var a=P[i],b=P[(i+1)%N],q=i<N-1?seg(t,LAND[i+1]-0.1,LAND[i+1]+0.6):seg(t,END1-2.6,END1-1.4);
    var l=lines[i];if(q<=0){l.setAttribute('stroke-opacity',0);continue}
    l.setAttribute('stroke-opacity',(0.25+0.5*Math.min(a.k,b.k)).toFixed(2));
    l.setAttribute('x1',a.x.toFixed(1));l.setAttribute('y1',a.y.toFixed(1));
    l.setAttribute('x2',lerp(a.x,b.x,E.io(q)).toFixed(1));l.setAttribute('y2',lerp(a.y,b.y,E.io(q)).toFixed(1))}
  for(var i=0;i<N;i++){var f=flies[i],st=starts[i]||[540,540],p=seg(t,LAND[i]-1.0,LAND[i]);
    if(p<=0||p>=1){f.style.opacity=0;continue}var e=E.io(p),tg=P[i];
    var x=lerp(st[0],tg.x,e),y=lerp(st[1],tg.y+48,e)-Math.sin(Math.PI*e)*160;
    f.style.opacity=Math.min(1,p*6)*(1-seg(p,0.85,1));
    f.style.transform='translate('+x.toFixed(1)+'px,'+y.toFixed(1)+'px) translate(-50%,-50%) scale('+lerp(1,1.05,e).toFixed(3)+')'}
  endcard(t,END1-1.8)}
AD.render=render;
})();
"""
