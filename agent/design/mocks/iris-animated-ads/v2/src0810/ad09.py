from build import iris, you, phone, ENDCARD

NN, SLUG, NAME, T = "09", "postcard", "Postcard", 30
SEARCH = ("Version 2 of a 30-second animated Instagram ad mock for Iris, the German tutor you talk to, in square and "
          "4:5 frames. Learn with Iris is handwritten on a postcard while a phone already showing Iris's greeting "
          "slides in beside it and pushes in to fill the frame; between chat beats the postcard flips in over the "
          "screen and German lines write themselves on it, then it flips to the end card.")

TURNS = [
    iris(0.3, "Hi, I’m Iris! I’ll help you learn Deutsch. What do you know so far?", show=-1),
    you(2.6, "I’m completely new to it."),
    iris(3.8, "Let’s start with “hallo” and “tschüss.” They mean ‘hello’ and ‘bye’. Can you try saying hallo?"),
    you(6.8, "Hallo!"),
    iris(7.7, "Yes, there you go!"),
    iris(11.2, "Now tschüss?"),
    you(12.1, "Tschüss!"),
    iris(13.0, "Perfect! To introduce yourself, say “Ich heiße…” and your name."),
    you(15.4, "Ich heiße Patrick."),
    iris(16.4, "Schön, dich kennenzulernen, Patrick!"),
    iris(20.6, "“Bis bald” means ‘see you soon’. Bis bald, Patrick!"),
]

INK = "#3a2a20"
# handwritten lines on the back: (text, x, baseline y, font size, start, duration)
LINES = [("Hallo!", 44, 236, 74, 9.25, 1.0), ("Ich heiße Patrick.", 44, 330, 47, 18.25, 1.5), ("Bis bald!", 44, 432, 62, 23.3, 1.1)]
# front: "Learn with" + "Iris"
FRONT = [("Learn with", 245, 330, 64, 0.1, 0.5), ("Iris", 245, 520, 210, 0.45, 0.55)]


def hw_svg(lines, anchor, prefix):
    defs, body = [], []
    for i, (txt, x, y, fs, *_rest) in enumerate(lines):
        cid = f"{prefix}{i}"
        h = fs * 1.4
        defs.append(f'<clipPath id="{cid}"><rect class="wipe" x="0" y="{y - fs * 1.05:.0f}" width="0" height="{h:.0f}"/></clipPath>')
        body.append(f'<g clip-path="url(#{cid})"><text class="hw" x="{x}" y="{y}" font-size="{fs}" text-anchor="{anchor}">{txt}</text></g>')
    return (f'<svg class="hwsvg" width="490" height="735" viewBox="0 0 490 735"><defs>{"".join(defs)}</defs>'
            f'{"".join(body)}</svg>')


STAMP = f"""<svg class="stamp" width="150" height="180" viewBox="0 0 150 180">
<defs><mask id="perf"><rect width="150" height="180" fill="#fff"/>
{''.join(f'<circle cx="{x}" cy="0" r="5" fill="#000"/><circle cx="{x}" cy="180" r="5" fill="#000"/>' for x in range(5, 150, 14))}
{''.join(f'<circle cx="0" cy="{y}" r="5" fill="#000"/><circle cx="150" cy="{y}" r="5" fill="#000"/>' for y in range(6, 180, 14))}
</mask></defs>
<g transform="translate(36 8)"><g transform="scale(.76)"><rect width="150" height="180" fill="#f6efe2" mask="url(#perf)"/>
<rect x="14" y="14" width="122" height="152" fill="#c75d3a"/>
<circle cx="98" cy="58" r="20" fill="none" stroke="#f6efe2" stroke-width="3"/>
<path d="M14 128 C44 104 64 118 84 108 S120 96 136 104" fill="none" stroke="#f6efe2" stroke-width="3"/>
<text x="30" y="156" font-family="Georgia,serif" font-style="italic" font-weight="bold" font-size="34" fill="#f6efe2">Iris</text>
</g></g>
<g fill="none" stroke="{INK}" stroke-width="2" opacity=".5" transform="translate(-12 70)">
<circle cx="40" cy="40" r="34"/><circle cx="40" cy="40" r="26"/>
<path d="M-60 26 q10 -6 20 0 t20 0 t20 0 t20 0 M-60 40 q10 -6 20 0 t20 0 t20 0 t20 0 M-60 54 q10 -6 20 0 t20 0 t20 0 t20 0"/>
</g>
<text x="28" y="114" font-family="system-ui,sans-serif" font-size="9" letter-spacing="2" fill="{INK}" opacity=".55">DEUTSCH</text>
</svg>"""

BACK = (f'<div class="face back"><div class="paper"></div>{STAMP}<div class="divider"></div>'
        '<div class="addr"><i></i><i></i><i></i></div>' + hw_svg(LINES, "start", "cb") + '</div>')
FRONT_HTML = ('<div class="face front"><div class="paper"></div><div class="frame-line"></div>'
              '<div class="fside title-side">' + hw_svg(FRONT, "middle", "cf").replace('</svg>', '<path class="swash" d="M110 566 C190 600 330 598 392 552" pathLength="100"/></svg>') + '</div>'
              '<div class="fside end-side"><div class="ec2"><div class="wm">Iris</div>'
              '<div class="hl">Speak to Iris and Iris speaks back.</div><div class="sub">The new way to learn a language: with a real conversation partner.</div><div class="url">askiris.site</div>'
              '<div class="pill">Start talking</div></div></div></div>')

BODY = ('<div class="glow"></div><div class="scene cl"><div class="card">' + FRONT_HTML + BACK + '</div></div>'
        '<div class="scene pl">' + phone(TURNS) + '</div><div class="dimv"></div>')

CSS = f"""
#stage{{background:radial-gradient(90% 70% at 60% 45%,#24201c 0%,#151311 60%,#0e0c0b 100%)}}
.scene{{position:absolute;inset:0;perspective:1800px;perspective-origin:50% 50%}}
.pl{{z-index:3}}.cl{{z-index:2}}
.dimv{{position:absolute;inset:0;background:#0d0b0a;opacity:0;z-index:4;pointer-events:none}}
.card{{position:absolute;left:0;top:0;width:490px;height:735px;transform-style:preserve-3d;will-change:transform;z-index:1}}
.face{{position:absolute;inset:0;backface-visibility:hidden;-webkit-backface-visibility:hidden;border-radius:10px;overflow:hidden;
  box-shadow:0 30px 80px rgba(0,0,0,.55)}}
.back{{transform:rotateY(180deg)}}
.paper{{position:absolute;inset:0;background:linear-gradient(160deg,#f3ecdd 0%,#ece3d0 60%,#e4d8c1 100%)}}
.frame-line{{position:absolute;inset:18px;border:2px solid rgba(199,93,58,.55);border-radius:4px}}
.fside{{position:absolute;inset:0}}
.hwsvg{{position:absolute;left:0;top:0}}
.hw{{font-family:var(--serif);font-style:italic;fill:{INK};fill-opacity:0;stroke:{INK};stroke-width:1.4;stroke-dasharray:420;stroke-dashoffset:420}}
.title-side .hw{{fill:#c75d3a;stroke:#c75d3a}}
.stamp{{position:absolute;right:14px;top:16px;overflow:visible}}
.swash{{fill:none;stroke:#c75d3a;stroke-width:4;stroke-linecap:round;stroke-dasharray:100;stroke-dashoffset:100}}
.divider{{position:absolute;left:36px;right:36px;top:500px;height:2px;background:#cdbfa6}}
.addr{{position:absolute;left:44px;right:44px;top:560px}}
.addr i{{display:block;height:2px;background:#bfae92;margin-bottom:52px}}
.end-side{{display:flex;align-items:center;justify-content:center;opacity:0}}
.ec2{{text-align:center;color:#1f1a16;padding:0 40px}}
.ec2 .wm{{font-family:var(--serif);font-style:italic;font-weight:bold;font-size:132px;line-height:1}}
.ec2 .hl{{font-family:var(--serif);font-size:40px;line-height:1.18;margin-top:20px}}
.ec2 .sub{{font-family:var(--serif);font-size:24px;line-height:1.3;margin-top:14px;color:#6f6558}}
.ec2 .url{{font-family:var(--sans);font-size:28px;letter-spacing:.04em;color:#b4502c;margin-top:22px}}
.ec2 .pill{{display:inline-block;margin-top:30px;font-family:var(--serif);font-style:italic;font-size:30px;color:#fff;
  background:#c75d3a;border-radius:999px;padding:18px 48px}}
.ec2>*{{will-change:transform,opacity}}
.glow{{position:absolute;inset:0;background:radial-gradient(40% 35% at 50% 50%,rgba(199,93,58,.18),rgba(199,93,58,0));opacity:0}}
"""

JS = r"""
(function(){
var swash,LINES=%LINES%,FRONT=%FRONT%,chat,ph,card,cl,dimv,endSide,titleSide,backW,backT,frontW,frontT,ecKids,glow;
var IN=[[8.6,11.0],[17.6,20.4]],FIN=22.6,FLIP0=25.0,FLIP1=26.2;
AD.init=function(){ph=new Phone($('.phone'));chat=new Chat(ph.band);card=$('.card');cl=$('.cl');dimv=$('.dimv');
  endSide=$('.end-side');titleSide=$('.title-side');backW=$$('.back .wipe');backT=$$('.back .hw');frontW=$$('.front .wipe');
  frontT=$$('.front .hw');ecKids=$$('.ec2>*');glow=$('.glow');swash=$('.swash')};
AD.layout=function(){ph.layout();chat.measure()};
function write(t,lines,wipes,texts){lines.forEach(function(L,i){var p=seg(t,L[4],L[4]+L[5]);
  wipes[i].setAttribute('width',(490*E.io(p)).toFixed(1));
  texts[i].style.strokeDashoffset=(420*(1-E.out(seg(t,L[4],L[4]+L[5]*1.1)))).toFixed(1);
  texts[i].style.fillOpacity=E.io(seg(t,L[4]+L[5]*0.35,L[4]+L[5]+0.4)).toFixed(3)})}
/* card pose: beside the phone in the intro, then flipping in over the full-frame chat between beats */
function cardPose(t){var H=AD.H,big=H===1080?1.15:1.3,end=H===1080?1.36:1.5,cy=H/2;
  var mini=H===1080?{x:285,y:560,s:0.8}:{x:285,y:690,s:0.86};
  if(t<FIN-0.01&&t<IN[0][0]){var e=E.out(seg(t,0,0.75)),o=E.io(seg(t,PUSH0,PUSH0+0.6));
    return {x:lerp(-260,mini.x,e)-260*o,y:mini.y,z:lerp(-700,0,e)-500*o,s:mini.s,ry:lerp(-45,0,e),rx:lerp(18,0,e),rz:lerp(-12,-4,e),op:1-seg(t,PUSH0+0.3,PUSH0+0.7)}}
  var a,b,fin=t>=FIN-0.01;
  if(fin){a=FIN;b=99}else{for(var i=0;i<IN.length;i++){if(t<IN[i][1]+0.01){a=IN[i][0];b=IN[i][1];break}}}
  if(a==null||t<a)return {x:1500,y:cy,z:0,s:big,ry:270,rx:0,rz:8,op:0};
  var pin=E.out(seg(t,a,a+0.65)),pout=E.in(seg(t,b-0.6,b)),flip=E.io(seg(t,FLIP0,FLIP1));
  return {x:lerp(1450,540,pin)-1100*pout,y:cy,z:lerp(-300,0,pin),s:lerp(big,end,flip),ry:lerp(255,180,pin)-80*pout+180*flip,
    rx:0,rz:lerp(9,-2,pin)*(1-flip)-6*pout,op:1}}
function render(t){var H=AD.H;
  var p=cardPose(t),lift=0;LINES.forEach(function(L){lift+=Math.sin(Math.PI*seg(t,L[4]-0.3,L[4]+L[5]+0.4))});
  card.style.opacity=p.op;
  card.style.transform='translate3d('+(p.x-245).toFixed(1)+'px,'+(p.y-367.5).toFixed(1)+'px,'+(p.z+lift*24).toFixed(1)+'px) rotateX('+p.rx.toFixed(2)+'deg) rotateY('+(p.ry+lift*3).toFixed(2)+'deg) rotateZ('+p.rz.toFixed(2)+'deg) scale('+p.s.toFixed(3)+')';
  var over=t>=IN[0][0]-0.01;cl.style.zIndex=over?5:2;
  var dimA=0;IN.forEach(function(r){dimA=Math.max(dimA,seg(t,r[0],r[0]+0.4)*(1-seg(t,r[1]-0.5,r[1])))});dimA=Math.max(dimA,seg(t,FIN,FIN+0.4));
  dimv.style.opacity=(0.6*dimA).toFixed(3);
  var swap=t>=FLIP0+0.6;titleSide.style.opacity=swap?0:1;endSide.style.opacity=swap?1:0;
  ecKids.forEach(function(n,i){var q=E.out(seg(t,FLIP1+0.2+i*0.28,FLIP1+1.0+i*0.28));n.style.opacity=swap?q:0;n.style.transform='translateY('+((1-q)*26).toFixed(1)+'px)'});
  glow.style.opacity=E.io(seg(t,FLIP1,FLIP1+1.2));
  swash.style.strokeDashoffset=(100*(1-E.io(seg(t,0.9,1.2)))).toFixed(1);
  write(t,FRONT,frontW,frontT);write(t,LINES,backW,backT);
  var m=H===1080?{x:790,y:560,k:0.28,dx:320,ry0:30,rz0:-10}:{x:800,y:690,k:0.30,dx:320,ry0:30,rz0:-10};
  var pose=introPose(t,m);pose.op=1-E.io(seg(t,FLIP0-0.6,FLIP0+0.2));ph.pose(pose);ph.chrome(t);
  chat.render(t)}
AD.render=render;
})();
"""
import json
JS = JS.replace("%LINES%", json.dumps([list(l) for l in LINES])).replace("%FRONT%", json.dumps([list(l) for l in FRONT]))
