from build import iris, widget, you, band, w, fc_result, ENDCARD, CHECK

NN, SLUG, NAME, T = "10", "windows-at-dusk", "Windows at dusk", 45
SEARCH = ("Version 2 of a 45-second animated Instagram ad mock for Iris, the German tutor you talk to, in square and "
          "4:5 frames. A building at dusk lights a Learn with Iris sign while its big centre window already shows "
          "Iris's greeting; the camera dollies into the window until it is the full-frame app screen, cuts back out "
          "between beats as each German word lights another window, then pulls back as the window goes dark on "
          "gute Nacht before the end card.")

QUIZ = ('<div class="fc-widget quiz"><div class="fc-header"><span>QUIZ</span><span>1 / 5</span></div>'
        '<div class="q">How would you respond if someone says “Freut mich”?</div><div class="fc-options">'
        '<span class="fc-option ok">Freut mich auch!</span><span class="fc-option">Gute Nacht!</span>'
        '<span class="fc-option">Bitte schön!</span></div></div>')

TURNS = [
    iris(0.3, "Hi, I’m Iris! I’ll help you learn Deutsch. What do you know so far?", show=-1),
    you(2.6, "I’m completely new to it."),
    iris(3.8, f"Let’s start with “{w('hallo')}” and “{w('tschüss')}.” They mean ‘hello’ and ‘bye’. Can you try saying hallo?"),
    you(6.8, "Hallo!"),
    iris(7.7, "Yes, there you go!"),
    iris(8.7, "Now tschüss?"),
    you(9.6, "Tschüss!"),
    iris(10.5, "Perfect!"),
    iris(14.3, f"Two polite ones: “{w('danke')}” means thanks, and “{w('bitte')}” means please."),
    iris(16.3, f"And “{w('ja')}” means yes, “{w('nein')}” means no."),
    widget(20.7, fc_result([("hallo", "hello"), ("tschüss", "bye"), ("danke", "thanks"), ("bitte", "please"),
                            ("ja", "yes"), ("nein", "no")])),
    widget(23.8, QUIZ, spoken="How would you respond if someone says ‘Freut mich’?"),
    iris(26.2, '<span class="richtig">Richtig!</span>'),
    you(27.6, "Let’s call it a day. How do I say that in German?"),
    iris(29.4, "Machen wir Schluss für heute!"),
    you(31.4, "Machen wir Schluss für heute!"),
    iris(32.8, "Perfekt ausgesprochen! Bis bald, Patrick — gute Nacht!"),
]

WY = 720
XS = [150, 255, 400, 540, 680, 825, 930]
YS = [330, 500, 670, 840, 1010, 1180, 1350, 1520]
WORDS = {(255, 500): ("hallo", "hello"), (825, 500): ("tschüss", "bye"), (255, 670): ("danke", "thanks"),
         (825, 670): ("bitte", "please"), (255, 840): ("ja", "yes"), (825, 840): ("nein", "no")}
ORDER = [(255, 500), (825, 500), (255, 670), (825, 670), (255, 840), (825, 840)]


def win(x, y):
    cls, lab, key = "win", "", ""
    if (x, y) in WORDS:
        de, en = WORDS[(x, y)]
        cls += " word " + ("L" if x < 540 else "R")
        lab = f'<div class="lab"><b>{de}</b><span>{en}</span></div>'
        key = f' data-k="{ORDER.index((x, y))}"'
    return f'<div class="{cls}"{key} style="left:{x - 40}px;top:{y - 60}px"><i class="lit"></i>{lab}<i class="mull"></i></div>'


WINDOWS = "".join(win(x, y) for y in YS for x in XS if not (400 <= x <= 680 and 420 <= y <= 1060))
SIGN = ('<div class="sign"><div class="posts"><i></i><i></i></div><div class="sbox">'
        '<div class="slw">' + "".join(f'<span>{ch}</span>' if ch != " " else '<span>&nbsp;</span>' for ch in "LEARN WITH") + '</div>'
        '<div class="siris">' + "".join(f'<span>{ch}</span>' for ch in "Iris") + '</div></div></div>')
FAR = ('<div class="far">' + "".join(f'<i style="left:{x}px;top:{y}px;width:{wd}px"></i>' for x, y, wd in
       [(-520, 700, 260), (-300, 900, 200), (-120, 620, 230), (980, 760, 220), (1150, 560, 260), (1380, 820, 240)]) + '</div>')

BODY = ('<div class="sky"></div>' + FAR + '<div class="world"><div class="bld"></div>' + WINDOWS +
        '<div class="bigwin"><i class="bwglow"></i></div><div class="glass">' + band(TURNS) + '<i class="off"></i></div>'
        + SIGN + '</div><div class="gn">gute Nacht!</div><div class="dim"></div>' + ENDCARD)

CSS = """
#stage{background:#141018}
.sky{position:absolute;inset:0;background:linear-gradient(180deg,#120f1a 0%,#1d1622 38%,#3a2428 70%,#7a3f2c 100%)}
.far,.world{position:absolute;left:0;top:0;width:1080px;height:1350px;transform-origin:0 0}
.far{will-change:transform}
.far i{position:absolute;height:1600px;background:#120f12;box-shadow:inset 0 1px 0 rgba(255,200,160,.05)}
.bld{position:absolute;left:100px;top:250px;width:880px;height:1600px;background:linear-gradient(180deg,#26211c,#1b1815 40%,#141210);
  box-shadow:0 0 0 2px #2e2822,0 -6px 30px rgba(0,0,0,.4)}
.win{position:absolute;width:80px;height:120px;background:linear-gradient(160deg,#16151a,#0d0c0e);
  box-shadow:0 0 0 5px #2d2721,0 0 0 6px #3a332b}
.win .lit{position:absolute;inset:0;background:radial-gradient(120% 90% at 50% 30%,#ffd9a6 0%,#f0a868 45%,#c8643c 100%);opacity:0;
  box-shadow:0 0 30px 6px rgba(240,150,90,.45)}
.win .mull{position:absolute;inset:0;background:linear-gradient(90deg,transparent 47%,#2d2721 47% 53%,transparent 53%),
  linear-gradient(180deg,transparent 40%,#2d2721 40% 44%,transparent 44%);pointer-events:none}
.win .lab{position:absolute;left:-10px;right:-10px;top:52px;text-align:center;opacity:0;z-index:3;line-height:1}
.win .lab::before{content:'';position:absolute;left:50%;top:-5px;bottom:-5px;width:84px;margin-left:-42px;background:#ffe9cf;
  border-radius:4px;box-shadow:0 1px 3px rgba(80,30,10,.35);z-index:-1}
.win .lab b,.win .lab span{position:relative}
.win.L .lab{right:6px}.win.R .lab{left:6px}
.win .lab b{display:block;font-family:var(--serif);font-style:italic;font-weight:normal;font-size:19px;color:#4a2414}
.win .lab span{display:block;font-family:var(--sans);font-size:11px;letter-spacing:.06em;color:#6a3a22;margin-top:3px}
.bigwin{position:absolute;border-radius:6px;background:#0d0c0b;box-shadow:0 0 0 4px #3a332b}
.bwglow{position:absolute;inset:-6px;border-radius:10px;box-shadow:0 0 70px 18px rgba(240,150,90,.45);opacity:0}
.glass{position:absolute;left:0;top:0;width:1080px;transform-origin:50% 50%;overflow:hidden}
.glass .band{position:relative}
.glass .off{position:absolute;inset:0;background:#0b0a0c;opacity:0;z-index:5}
.band .quiz .q{font-size:40px;line-height:1.3;margin:6px 0 20px}
.band .richtig{color:#7fa86a;font-style:italic}
.sign{position:absolute;left:290px;top:92px;width:500px;height:160px}
.sign .posts i{position:absolute;bottom:0;width:6px;height:36px;background:#2d2721}
.sign .posts i:first-child{left:90px}.sign .posts i:last-child{right:90px}
.sbox{position:absolute;left:0;right:0;top:0;height:128px;text-align:center;perspective:600px}
.slw{font-family:var(--sans);font-size:24px;letter-spacing:.3em;color:#f2c9a8;text-shadow:0 0 10px rgba(240,150,90,.9);padding-left:.3em}
.siris{font-family:var(--serif);font-style:italic;font-weight:bold;font-size:96px;line-height:1;color:#ffe2cc;
  text-shadow:0 0 12px rgba(255,170,110,.95),0 0 40px rgba(200,100,60,.8)}
.slw span,.siris span{display:inline-block;transform-origin:50% 100%}
.gn{position:absolute;left:0;top:0;font-family:var(--serif);font-style:italic;font-size:56px;color:#ffe2cc;white-space:nowrap;
  text-shadow:0 0 18px rgba(240,150,90,.8);opacity:0;z-index:6;padding:10px 40px;border-radius:60px;
  background:radial-gradient(closest-side,rgba(13,11,10,.85),rgba(13,11,10,.6) 60%,rgba(13,11,10,0))}
.dim{position:absolute;inset:0;background:#0d0b0a;opacity:0;z-index:7}
.endcard{z-index:20}
"""

JS = r"""
(function(){
var WY=%WY%,ZF=2.6,LIGHT=[12.3,12.7,18.3,18.6,18.9,19.2],CUT=[[11.5,14.1],[17.5,20.5]],PB=35.4,DARK=39.2;
var world,far,wins=[],glass,bigwin,bwglow,off,chat,signL,signI,gn,dim,ok,words,bandEl;
AD.init=function(){world=$('.world');far=$('.far');glass=$('.glass');bigwin=$('.bigwin');bwglow=$('.bwglow');off=$('.glass .off');
  gn=$('.gn');dim=$('.dim');bandEl=$('.glass .band');chat=new Chat(bandEl);ok=$('.quiz .ok');words=$$('.band .w');
  $$('.win').forEach(function(n){wins.push({lit:$('.lit',n),lab:$('.lab',n),k:n.dataset.k==null?-1:+n.dataset.k})});
  signL=$$('.slw span');signI=$$('.siris span')};
AD.layout=function(){var H=AD.H,ih=H/ZF,iw=1080/ZF;bandEl.style.height=H+'px';glass.style.height=H+'px';
  glass.style.transform='translate(0px,'+(WY-H/2)+'px) scale('+(1/ZF)+')';
  bigwin.style.left=(540-iw/2-14)+'px';bigwin.style.top=(WY-ih/2-14)+'px';bigwin.style.width=(iw+28)+'px';bigwin.style.height=(ih+28)+'px';
  chat.measure()};
function flick(t,t0){if(t<t0)return 0;var d=t-t0;if(d<.07)return .9;if(d<.16)return .15;if(d<.24)return .8;if(d<.32)return .3;return clamp((d-.32)/.2+.6,0,1)}
function zx(a,b,p){return a*Math.pow(b/a,p)}
function cam(t){var H=AD.H,wide=H===1080?560:640,wz=0.98;
  // intro drift, push-in to full frame (done at PUSH1)
  var c={cy:lerp(wide+20,wide,E.out(seg(t,0,PUSH0))),z:lerp(wz*0.95,wz,E.out(seg(t,0,PUSH0))),yaw:lerp(-8,-3,seg(t,0,PUSH0)),pitch:lerp(4,2,seg(t,0,PUSH0))};
  var p=E.io(seg(t,PUSH0,PUSH1));c.cy=lerp(c.cy,WY,p);c.z=zx(c.z,ZF,p);c.yaw*=1-p;c.pitch*=1-p;
  // cutaways between beats: back out to see the facade, then in again
  CUT.forEach(function(r){var o=E.io(seg(t,r[0],r[0]+0.7)),i=E.io(seg(t,r[1]-0.7,r[1])),q=o*(1-i);
    if(q>0){c.z=zx(ZF,1.5,q);c.yaw=6*Math.sin(Math.PI*seg(t,r[0],r[1]))}});
  // final pull-back to the whole building
  var b=E.io(seg(t,PB,PB+3.2));if(b>0){c.z=zx(ZF,wz,b);c.cy=lerp(WY,wide,b);c.yaw=10*Math.sin(Math.PI*b);c.pitch=3*b}
  return c}
function render(t){var H=AD.H,c=cam(t);
  world.style.transform='translate(540px,'+(H/2)+'px) perspective(1400px) rotateY('+c.yaw.toFixed(2)+'deg) rotateX('+c.pitch.toFixed(2)+'deg) scale('+c.z.toFixed(4)+') translate(-540px,'+(-c.cy).toFixed(1)+'px)';
  var fz=1+(c.z-1)*0.45;
  far.style.transform='translate(540px,'+(H/2)+'px) perspective(1400px) rotateY('+(c.yaw*0.5).toFixed(2)+'deg) scale('+fz.toFixed(4)+') translate(-540px,'+(-c.cy*0.9).toFixed(1)+'px)';
  // sign letters flip up and the neon flickers on (this is the "Learn with Iris" open)
  var neon=flick(t,0.62),fade=1-seg(t,40.0,40.8);
  signL.concat(signI).forEach(function(s,i){var p=E.back(seg(t,i*0.045,0.42+i*0.045));
    s.style.transform='rotateX('+(-90*(1-p)).toFixed(1)+'deg)';s.style.opacity=(clamp(p*3,0,1)*(0.3+0.7*neon)*fade).toFixed(3)});
  wins.forEach(function(o){if(o.k<0)return;var v=flick(t,LIGHT[o.k]);o.lit.style.opacity=v.toFixed(3);
    o.lab.style.opacity=(0.9*seg(t,LIGHT[o.k]+0.2,LIGHT[o.k]+0.7)).toFixed(3)});
  words.forEach(function(n,i){n.classList.toggle('lit',t>=LIGHT[i])});
  bwglow.style.opacity=(1-seg(t,DARK,DARK+0.6)).toFixed(3);off.style.opacity=(0.92*seg(t,DARK,DARK+0.6)).toFixed(3);
  chat.render(t);ok.classList.toggle('fc-option-correct',t>=25.6);
  var tx=540,ty=H/2+(WY-c.cy)*c.z-(H/ZF/2)*c.z-20;
  var g=seg(t,38.0,38.6)*(1-seg(t,40.0,40.6));
  gn.style.opacity=g.toFixed(3);gn.style.transform='translate('+tx+'px,'+(ty-24*E.out(seg(t,38,40.6))).toFixed(1)+'px) translate(-50%,-100%)';
  dim.style.opacity=(0.86*E.io(seg(t,40.2,41.2))).toFixed(3);
  endcard(t,40.6)}
AD.render=render;
})();
""".replace("%WY%", str(WY))
