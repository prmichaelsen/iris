from build import iris, iris_widget, you, chat, w, fc_result, ENDCARD, CHECK

NN, SLUG, NAME, T = "10", "windows-at-dusk", "Windows at dusk", 45
SEARCH = ("A 45-second animated Instagram ad mock for Iris, the German tutor you talk to, in square and 4:5 frames. "
          "A building at dusk lights a Learn with Iris sign, the camera dollies into one window that becomes the chat, "
          "and each German word learned lights another window on the facade; it pulls back to the lit building, the "
          "last window goes dark on gute Nacht, then the end card.")

QUIZ = ('<div class="fc-widget quiz"><div class="fc-header"><span>QUIZ</span><span>1 / 5</span></div>'
        '<div class="q">How would you respond if someone says “Freut mich”?</div><div class="fc-options">'
        '<span class="fc-option ok">Freut mich auch!</span><span class="fc-option">Gute Nacht!</span>'
        '<span class="fc-option">Bitte schön!</span></div>'
        f'<div class="richtig">{CHECK}Richtig!</div></div>')

TURNS = [
    iris(7.2, "Hi, I’m Iris! I’ll help you learn Deutsch. What do you know so far?"),
    you(9.6, "I’m completely new to it."),
    iris(11.0, f"No problem — let’s start with “{w('hallo')}” and “{w('tschüss')}.”"),
    you(14.0, "Hallo and Tschüss."),
    iris(15.4, f"Perfect! “{w('danke')}” means thanks, and “{w('bitte')}” means please."),
    iris(18.6, f"Wunderbar! Last two: “{w('ja')}” means yes, “{w('nein')}” means no."),
    iris_widget(21.6, fc_result([("hallo", "hello"), ("tschüss", "bye"), ("danke", "thanks"), ("bitte", "please"),
                                 ("ja", "yes"), ("nein", "no")])),
    iris_widget(24.6, QUIZ),
    you(28.6, "Let’s call it a day. How do I say that in German?"),
    iris(30.4, "Machen wir Schluss für heute!"),
    you(32.4, "Machen wir Schluss für heute!"),
    iris(33.8, "Perfekt ausgesprochen! Bis bald, Patrick — gute Nacht!"),
]

COLS, ROWS = 5, 7
TARGET = (2, 2)
WORDS = {(1, 1): ("hallo", "hello"), (3, 1): ("tschüss", "bye"), (1, 2): ("danke", "thanks"),
         (3, 2): ("bitte", "please"), (1, 3): ("ja", "yes"), (3, 3): ("nein", "no")}


def win(c, r):
    x, y = 540 + (c - 2) * 150 - 48, 380 + r * 190 - 70
    cls = "win"
    lab = ""
    if (c, r) in WORDS:
        de, en = WORDS[(c, r)]
        cls += " word " + ("L" if c < 2 else "R")
        lab = f'<div class="lab"><b>{de}</b><span>{en}</span></div>'
    if (c, r) == TARGET:
        cls += " target"
    return f'<div class="{cls}" style="left:{x}px;top:{y}px"><i class="lit"></i>{lab}<i class="mull"></i></div>'


WINDOWS = "".join(win(c, r) for r in range(ROWS) for c in range(COLS))
SIGN = ('<div class="sign"><div class="posts"><i></i><i></i></div><div class="sbox">'
        '<div class="slw">' + "".join(f'<span>{ch}</span>' if ch != " " else '<span>&nbsp;</span>' for ch in "LEARN WITH") + '</div>'
        '<div class="siris">' + "".join(f'<span>{ch}</span>' for ch in "Iris") + '</div></div></div>')
FAR = ('<div class="far">' + "".join(f'<i style="left:{x}px;top:{y}px;width:{wd}px"></i>' for x, y, wd in
       [(-520, 700, 260), (-300, 900, 200), (-120, 620, 230), (980, 760, 220), (1150, 560, 260), (1380, 820, 240)]) + '</div>')

BODY = ('<div class="sky"></div>' + FAR + '<div class="world"><div class="bld">' + WINDOWS + '</div>' + SIGN + '</div>'
        '<div class="pw">' + chat(TURNS) + '</div><div class="gn">gute Nacht!</div><div class="dim"></div>' + ENDCARD)

CSS = """
#stage{background:#141018}
.sky{position:absolute;inset:0;background:linear-gradient(180deg,#120f1a 0%,#1d1622 38%,#3a2428 70%,#7a3f2c 100%)}
.far,.world{position:absolute;left:0;top:0;width:1080px;height:1350px;transform-origin:0 0;will-change:transform}
.far i{position:absolute;height:1400px;background:#120f12;box-shadow:inset 0 1px 0 rgba(255,200,160,.05)}
.bld{position:absolute;left:150px;top:260px;width:780px;height:1500px;background:linear-gradient(180deg,#26211c,#1b1815 40%,#141210);
  box-shadow:0 0 0 2px #2e2822,0 -6px 30px rgba(0,0,0,.4)}
.bld::before{content:"";position:absolute;inset:0;background:repeating-linear-gradient(180deg,rgba(255,240,220,.025) 0 2px,transparent 2px 190px);
  background-position:0 -36px}
.win{position:absolute;width:96px;height:140px;margin-left:-150px;margin-top:-260px;background:linear-gradient(160deg,#16151a,#0d0c0e);
  box-shadow:0 0 0 5px #2d2721,0 0 0 6px #3a332b;overflow:visible}
.win .lit{position:absolute;inset:0;background:radial-gradient(120% 90% at 50% 30%,#ffd9a6 0%,#f0a868 45%,#c8643c 100%);opacity:0;
  box-shadow:0 0 30px 6px rgba(240,150,90,.45)}
.win .mull{position:absolute;inset:0;background:linear-gradient(90deg,transparent 47%,#2d2721 47% 53%,transparent 53%),
  linear-gradient(180deg,transparent 40%,#2d2721 40% 44%,transparent 44%);pointer-events:none}
.win .lab{position:absolute;left:-8px;right:-8px;top:66px;text-align:center;opacity:0;z-index:3;line-height:1}
.win .lab::before{content:'';position:absolute;left:50%;top:-5px;bottom:-5px;width:84px;margin-left:-42px;background:#ffe9cf;border-radius:4px;box-shadow:0 1px 3px rgba(80,30,10,.35);z-index:-1}
.win .lab b,.win .lab span{position:relative}
.win.L .lab{right:14px}.win.R .lab{left:14px}
.win .lab b{display:block;font-family:var(--serif);font-style:italic;font-weight:normal;font-size:20px;color:#4a2414}
.win .lab span{display:block;font-family:var(--sans);font-size:11px;letter-spacing:.06em;color:#6a3a22;margin-top:3px}
.sign{position:absolute;left:290px;top:92px;width:500px;height:170px}
.sign .posts i{position:absolute;bottom:0;width:6px;height:40px;background:#2d2721}
.sign .posts i:first-child{left:90px}.sign .posts i:last-child{right:90px}
.sbox{position:absolute;left:0;right:0;top:0;height:132px;text-align:center;perspective:600px}
.slw{font-family:var(--sans);font-size:24px;letter-spacing:.3em;color:#f2c9a8;text-shadow:0 0 10px rgba(240,150,90,.9);padding-left:.3em}
.siris{font-family:var(--serif);font-style:italic;font-weight:bold;font-size:96px;line-height:1;color:#ffe2cc;
  text-shadow:0 0 12px rgba(255,170,110,.95),0 0 40px rgba(200,100,60,.8)}
.slw span,.siris span{display:inline-block;transform-origin:50% 100%;will-change:transform,opacity}
.pw{position:absolute;left:0;top:0;width:476px;transform-origin:50% 50%;will-change:transform,opacity;z-index:5}
.pw .screen{left:0;top:0;width:340px;transform:scale(1.4);box-shadow:0 0 0 6px #2d2721,0 0 0 7px #3a332b,0 30px 90px rgba(0,0,0,.6),0 0 140px rgba(240,150,90,.25)}
.screen .quiz .q{font-size:1.15rem;line-height:1.4;margin:.25rem 0 .9rem}
.screen .quiz .fc-option{transition:none}
.screen .richtig{display:flex;align-items:center;gap:.4rem;margin-top:.8rem;color:#7fa86a;font-style:italic;font-size:1.25rem;opacity:0}
.gn{position:absolute;left:0;top:0;font-family:var(--serif);font-style:italic;font-size:56px;color:#ffe2cc;white-space:nowrap;
  text-shadow:0 0 18px rgba(240,150,90,.8);opacity:0;z-index:6;padding:10px 40px;border-radius:60px;
  background:radial-gradient(closest-side,rgba(13,11,10,.85),rgba(13,11,10,.6) 60%,rgba(13,11,10,0));will-change:transform,opacity}
.dim{position:absolute;inset:0;background:#0d0b0a;opacity:0;z-index:7}
.endcard{z-index:20}
"""

JS = r"""
(function(){
var LIGHT={'1,1':12.0,'3,1':12.6,'1,2':16.4,'3,2':17.0,'1,3':19.6,'3,3':20.2};
var world,far,wins=[],target,pw,chat,signL,signI,gn,dim,ok,richtig,words;
AD.init=function(){world=$('.world');far=$('.far');pw=$('.pw');gn=$('.gn');dim=$('.dim');chat=new Chat($('.pw .screen'));
  ok=$('.quiz .ok');richtig=$('.richtig');words=$$('.screen .w');
  $$('.win').forEach(function(n,i){var c=i%5,r=Math.floor(i/5);var o={n:n,lit:$('.lit',n),lab:$('.lab',n),key:c+','+r,c:c,r:r};
    o.seed=Math.sin(i*91.7)*0.5+0.5;wins.push(o);if(n.classList.contains('target'))target=o});
  signL=$$('.slw span');signI=$$('.siris span')};
AD.layout=function(){var H=AD.H,ph=H===1080?1000:1230;$('.pw .screen').style.height=(ph/1.4)+'px';
  pw.style.height=ph+'px';chat.measure()};
function flick(t,t0){if(t<t0)return 0;var d=t-t0;if(d<.07)return .9;if(d<.16)return .15;if(d<.24)return .8;if(d<.32)return .3;return clamp((d-.32)/.2+.6,0,1)}
function cam(t){var H=AD.H,wide=H===1080?560:600,z0=H===1080?0.92:0.92;
  return {cx:kf(t,[[0,540],[3.6,540],[6.6,540],[36.6,540],[40,540]]),
    cy:kf(t,[[0,wide+30],[3.6,wide],[6.6,760],[36.6,760],[40,wide]]),
    z:kf(t,[[0,z0*0.96],[3.6,z0],[6.6,2.06],[36.6,2.06],[40,z0]]),
    yaw:kf(t,[[0,-6],[3.6,-14],[6.6,0],[36.6,0],[38.4,10],[40,0]],E.io),
    pitch:kf(t,[[0,6],[3.6,4],[6.6,0],[36.6,0],[40,3]])}}
function render(t){var H=AD.H,c=cam(t);
  world.style.transform='translate(540px,'+(H/2)+'px) perspective(1400px) rotateY('+c.yaw.toFixed(2)+'deg) rotateX('+c.pitch.toFixed(2)+'deg) scale('+c.z.toFixed(4)+') translate('+(-c.cx).toFixed(1)+'px,'+(-c.cy).toFixed(1)+'px)';
  var fz=1+(c.z-1)*0.45;
  far.style.transform='translate(540px,'+(H/2)+'px) perspective(1400px) rotateY('+(c.yaw*0.5).toFixed(2)+'deg) scale('+fz.toFixed(4)+') translate('+(-c.cx).toFixed(1)+'px,'+(-c.cy*0.9).toFixed(1)+'px)';
  // sign: letters flip up, then the neon flickers on
  var neon=flick(t,1.5);
  signL.concat(signI).forEach(function(s,i){var p=E.back(seg(t,0.2+i*0.07,0.8+i*0.07));
    s.style.transform='rotateX('+(-90*(1-p)).toFixed(1)+'deg)';s.style.opacity=(clamp(p*3,0,1)*(0.25+0.75*neon)*(1-seg(t,41.4,42.2))).toFixed(3)});
  // windows
  wins.forEach(function(o){var v=0,lab=0;
    if(o===target){v=Math.max(flick(t,3.3)*0.9,0)*(1-seg(t,40.6,41.3));}
    else if(LIGHT[o.key]){v=flick(t,LIGHT[o.key]);lab=seg(t,LIGHT[o.key]+0.2,LIGHT[o.key]+0.8)}
    o.lit.style.opacity=v.toFixed(3);if(o.lab)o.lab.style.opacity=(lab*0.85).toFixed(3)});
  var keys=['1,1','3,1','1,2','3,2','1,3','3,3'];words.forEach(function(n,i){n.classList.toggle('lit',t>=LIGHT[keys[i]])});
  // the target window grows into the chat, then shrinks back into it
  var em=E.out(seg(t,6.0,7.0)),back=E.in(seg(t,36.0,36.9)),pv=Math.min(em,1-back);
  var ph=H===1080?1000:1230,sc=lerp(0.4,1,pv);
  pw.style.opacity=clamp(pv*1.6,0,1).toFixed(3);
  pw.style.transform='translate('+(540-238)+'px,'+(H/2-ph/2).toFixed(1)+'px) scale('+sc.toFixed(4)+')';
  chat.render(t);
  ok.classList.toggle('fc-option-correct',t>=26.4);
  var rp=E.back(seg(t,26.8,27.3));richtig.style.opacity=seg(t,26.8,27.0);richtig.style.transform='scale('+(0.6+0.4*rp).toFixed(3)+')';
  richtig.style.transformOrigin='0 50%';
  // gute Nacht caption over the window, then the window goes dark
  var tx=540+(540-c.cx)*c.z,ty=H/2+(760-c.cy)*c.z-110*c.z;
  var g=seg(t,39.6,40.2)*(1-seg(t,41.2,41.8));
  gn.style.opacity=g.toFixed(3);gn.style.transform='translate('+tx.toFixed(1)+'px,'+(ty-30*E.out(seg(t,39.6,41.8))).toFixed(1)+'px) translate(-50%,-100%)';
  dim.style.opacity=(0.86*E.io(seg(t,41.6,42.6))).toFixed(3);
  endcard(t,42.0)}
AD.render=render;
})();
"""
