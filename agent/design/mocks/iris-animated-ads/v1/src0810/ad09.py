from build import iris, you, chat, w

NN, SLUG, NAME, T = "09", "postcard", "Postcard", 30
SEARCH = ("A 30-second animated Instagram ad mock for Iris, the German tutor you talk to, in square and 4:5 frames. "
          "A postcard reading Learn with Iris flips over in 3D to a blank back with a stamp and address lines, and as "
          "the chat plays in the phone beside it, handwritten German lines fill the card; it flips again to the end card.")

TURNS = [
    iris(4.2, "Hi, I’m Iris! I’ll help you learn Deutsch. What do you know so far?"),
    you(6.6, "I’m completely new to it."),
    iris(8.0, "No problem — let’s start with “hallo” and “tschüss.”"),
    you(10.2, "Hallo and Tschüss."),
    iris(12.4, "Perfect! “danke” means thanks, and “bitte” means please."),
    you(14.4, "Danke, bitte."),
    iris(15.8, "To introduce yourself, say “Ich heiße…” and your name."),
    you(17.8, "Ich heiße Patrick."),
    iris(19.6, "Schön, dich kennenzulernen, Patrick!"),
    iris(21.6, "Bis bald, Patrick!"),
]

INK = "#3a2a20"
# handwritten lines on the back: (text, x, baseline y, font size, start, duration)
LINES = [("Hallo!", 44, 236, 74, 10.9, 1.1), ("Ich heiße Patrick.", 44, 330, 47, 18.4, 1.6), ("Bis bald!", 44, 432, 62, 22.4, 1.2)]
# front: "Learn with" + "Iris"
FRONT = [("Learn with", 245, 330, 64, 0.9, 1.0), ("Iris", 245, 520, 210, 1.6, 1.0)]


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

BODY = ('<div class="glow"></div><div class="scene"><div class="ph">' + chat(TURNS) + '</div>'
        '<div class="card">' + FRONT_HTML + BACK + '</div></div>')

CSS = f"""
#stage{{background:radial-gradient(90% 70% at 60% 45%,#24201c 0%,#151311 60%,#0e0c0b 100%)}}
.scene{{position:absolute;inset:0;perspective:1800px;perspective-origin:50% 50%}}
.ph{{position:absolute;left:0;top:0;width:493px;transform-origin:0 0;will-change:transform,opacity;z-index:2}}
.ph .screen{{left:0;top:0;width:340px;transform:scale(1.45);box-shadow:0 0 0 1px #3a352f,0 30px 70px rgba(0,0,0,.55)}}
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
var swash,LINES=%LINES%,FRONT=%FRONT%,chat,ph,card,endSide,titleSide,backW,backT,frontW,frontT,ecKids,glow;
AD.init=function(){chat=new Chat($('.ph .screen'));ph=$('.ph');card=$('.card');endSide=$('.end-side');titleSide=$('.title-side');
  backW=$$('.back .wipe');backT=$$('.back .hw');frontW=$$('.front .wipe');frontT=$$('.front .hw');ecKids=$$('.ec2>*');glow=$('.glow');swash=$('.swash')};
AD.layout=function(){var H=AD.H,ph_h=H-80;$('.ph .screen').style.height=(ph_h/1.45)+'px';chat.measure()};
function write(t,lines,wipes,texts){lines.forEach(function(L,i){var p=seg(t,L[4],L[4]+L[5]);
  var wpx=490*E.io(p);wipes[i].setAttribute('width',wpx.toFixed(1));
  texts[i].style.strokeDashoffset=(420*(1-E.out(seg(t,L[4],L[4]+L[5]*1.1)))).toFixed(1);
  texts[i].style.fillOpacity=E.io(seg(t,L[4]+L[5]*0.35,L[4]+L[5]+0.5)).toFixed(3)})}
function render(t){var H=AD.H,cy=H/2;
  // card: fly in from depth, flip to the back beside the phone, flip again to the end card
  var pin=E.out(seg(t,0,1.5)),toSide=E.io(seg(t,2.9,4.2)),toEnd=E.io(seg(t,25.1,26.3));
  var x0=540,x1=792,s0=1.22,s1=H===1080?0.94:0.97,s2=H===1080?1.36:1.5;
  var x=lerp(lerp(x0,x1,toSide),540,toEnd),y=cy,s=lerp(lerp(s0,s1,toSide),s2,toEnd);
  var ry=kf(t,[[0,-38],[1.5,0],[2.9,0],[4.2,180],[25.5,180],[26.8,360]],E.io)+lerp(-9,0,toEnd)*toSide;
  var rx=lerp(22,0,pin)+lerp(0,4,toSide)*(1-toEnd),rz=lerp(lerp(-6,0,pin),2.5,toSide)*(1-toEnd);
  var lift=0;LINES.forEach(function(L){lift+=Math.sin(Math.PI*seg(t,L[4]-0.4,L[4]+L[5]+0.6))});
  var z=lerp(-1500,0,pin)+lift*30;
  card.style.transform='translate3d('+(x-245).toFixed(1)+'px,'+(y-367.5).toFixed(1)+'px,'+z.toFixed(1)+'px) rotateX('+rx.toFixed(2)+'deg) rotateY('+(ry+lift*4).toFixed(2)+'deg) rotateZ('+rz.toFixed(2)+'deg) scale('+s.toFixed(3)+')';
  // the front shows the title first, the end card after the second flip
  var swap=t>=25.8;titleSide.style.opacity=swap?0:1;endSide.style.opacity=swap?1:0;
  ecKids.forEach(function(n,i){var p=E.out(seg(t,26.6+i*0.3,27.4+i*0.3));n.style.opacity=swap?p:0;n.style.transform='translateY('+((1-p)*26).toFixed(1)+'px)'});
  glow.style.opacity=E.io(seg(t,26.3,27.5));swash.style.strokeDashoffset=(100*(1-E.io(seg(t,2.3,2.9)))).toFixed(1);
  write(t,FRONT,frontW,frontT);write(t,LINES,backW,backT);
  // phone slides in from the left, out again before the end
  var pi=E.out(seg(t,3.5,4.6)),po=E.in(seg(t,24.8,25.7));
  ph.style.opacity=Math.min(pi,1-po);
  ph.style.transform='translate3d('+(40-620*(1-pi)-620*po).toFixed(1)+'px,40px,0) rotateY('+(38*(1-pi)-30*po).toFixed(2)+'deg)';
  chat.render(t)}
AD.render=render;
})();
"""
import json
JS = JS.replace("%LINES%", json.dumps([list(l) for l in LINES])).replace("%FRONT%", json.dumps([list(l) for l in FRONT]))
