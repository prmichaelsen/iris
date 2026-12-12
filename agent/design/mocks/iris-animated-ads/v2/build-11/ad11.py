from common import L, INTRO, TEACH, TEACH_HTML, TITLE_CSS, CHECK

# Ad 11 "First lesson": follows iris-ads/v2/11-SCRIPT.md row by row.
NUM = '11'
NAME = 'First lesson'
FILE = '11-first-lesson.html'
TOTAL = 46
SEARCH = ('Version 2 of a 46-second animated Instagram ad mock for Iris, the German tutor at askiris.site, built '
          'from the agreed First lesson script. A real-shaped phone flies in under Learn German with Iris and pushes '
          'in to a full-frame app screen where a first session plays: hallo and tschuess, two tapped flashcards, '
          'introducing yourself, a tapped word popover, a two-question quiz, then the constellation end panel.')

def opt(text, ok=False):
    o = f'<span class="okl">{CHECK}<span>{text}</span></span>' if ok else ''
    return f'<div class="opt{" right" if ok else ""}"><span class="ot">{text}</span>{o}</div>'

def card(cls, de, opts, right):
    return (f'<div class="fcc {cls}"><div class="front"><span class="lab">Deutsch</span><span class="de">{de}</span>'
            f'<span class="bar"></span></div><div class="opts">'
            + ''.join(opt(o, i == right) for i, o in enumerate(opts)) + '</div></div>')

FC_HTML = ('<div class="fcw"><div class="fch"><span>Flashcards</span><span class="fcn"><span class="n1">1 / 2</span>'
           '<span class="n2">2 / 2</span></span></div><div class="fcstage">'
           + card('c1', 'hallo', ['thanks', 'hello', 'bye', 'please'], 1)
           + card('c2', 'tschüss', ['hello', 'please', 'yes', 'bye'], 3) + '</div></div>')

ROWS = [('hallo', 'hello'), ('tschüss', 'bye')]
SCORE_HTML = ('<div class="fc-score"><div class="big">2 / 2</div><div class="sub">correct</div></div><div class="rows">'
              + ''.join(f'<div class="row"><span class="ic">{CHECK}</span><span class="w">{w}</span>'
                        f'<span class="m">{m}</span></div>' for w, m in ROWS) + '</div>')

def qopt(text, ok=False):
    o = f'<span class="okl">{text}</span>' if ok else ''
    return f'<div class="qo{" right" if ok else ""}"><span class="ot">{text}</span>{o}</div>'

XICON = ('<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
         'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>')
QCHECK = CHECK.replace('width="30" height="30"', 'width="36" height="36"')

QUIZ = ('<div class="qz" id="qz"><div class="qtop"><span class="qx">' + XICON + '</span><span class="qt">Quiz</span>'
        '<span class="qc"><span class="k1">1 / 2</span><span class="k2">2 / 2</span></span></div>'
        '<div class="qprog"><i id="qfill"></i></div><div class="qbody">'
        '<div class="qq q1"><p class="qques">What does <i>hallo</i> mean?</p><div class="qopts">'
        + qopt('bye') + qopt('hello', True) + qopt('please') + qopt('thanks') + '</div></div>'
        '<div class="qq q2"><p class="qques">How do you say ‘my name is’?</p><div class="qopts">'
        + qopt('Tschüss') + qopt('Hallo') + qopt('Ich heiße', True) + qopt('Danke') + '</div></div>'
        '<div class="qq qr"><div class="qsw"><div class="qsb">2 / 2</div><div class="qss">correct</div></div><div class="qrows">'
        '<div class="qrow"><span class="ic">' + QCHECK + '</span><div><div class="qp">What does <i>hallo</i> mean?</div>'
        '<div class="qa">hello</div></div></div>'
        '<div class="qrow"><span class="ic">' + QCHECK + '</span><div><div class="qp">How do you say ‘my name is’?</div>'
        '<div class="qa">Ich heiße</div></div></div></div></div>'
        '</div></div>')

FULLTOP = QUIZ

STARS = [('hallo', 'hello'), ('Ich heiße', 'my name is'), ('tschüss', 'bye')]
EXTRA = ('<canvas id="dust" width="1080" height="1350"></canvas>'
         '<svg id="lines" width="1080" height="1350" viewBox="0 0 1080 1350"></svg>'
         '<div id="stars">' + ''.join(f'<div class="star"><i class="dot"></i><div class="lab"><b>{de}</b><span>{en}</span></div></div>'
                                      for de, en in STARS) + '</div>')

CSS = TITLE_CSS + r"""
#title .l1{font-size:92px}
:root{--serif:Georgia,'Iowan Old Style','Palatino Linotype',Palatino,serif;--sans:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
  --ink:#e9e3d8;--muted:#a59d90;--accent:#c75d3a}
.full .turn{position:relative}
/* flashcard widget (front card look from 04, options from the app's fc-option) */
.full .turn.fcb{width:82%}
.fcw .fch{display:flex;justify-content:space-between;align-items:center;font:500 22px/1 var(--sans);color:#a59d90;
  letter-spacing:.1em;text-transform:uppercase;margin-bottom:16px}
.fcw .fcn{position:relative;width:90px;height:22px}
.fcw .fcn span{position:absolute;right:0;top:0}
.fcw .fcstage{position:relative;height:420px;overflow:hidden;margin:0 -6px;padding:0 6px}
.fcc{position:absolute;left:6px;right:6px;top:0;bottom:0;display:flex;flex-direction:column;gap:18px}
.fcc .front{height:196px;flex:none;border-radius:20px;border:2px solid #3a352f;background:linear-gradient(160deg,#2a2622,#1c1a17);
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px}
.fcc .lab{font:600 18px/1 var(--sans);letter-spacing:.16em;text-transform:uppercase;color:#a59d90}
.fcc .de{font:italic 64px/1.05 var(--serif);color:#f0ebe1}
.fcc .bar{width:60px;height:4px;border-radius:2px;background:#c75d3a}
.fcc .opts{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.opt{position:relative;height:89px;display:flex;align-items:center;justify-content:center;border:2px solid #3a352f;border-radius:14px;
  background:#1a1816;font:34px/1 var(--sans);color:#f0ebe1}
.opt .okl,.qo .okl{position:absolute;inset:-2px;border-radius:14px;display:flex;align-items:center;justify-content:center;gap:12px;
  border:2px solid #7fa86a;background:#25291f;color:#8fb879;opacity:0}
/* score card (01 look) */
.full .rows{grid-template-columns:1fr 1fr}
/* tap a word */
.wt{position:relative;display:inline-block}
.wt .wth{position:absolute;left:-6px;right:-6px;top:2px;bottom:0;border-radius:8px;background:rgba(240,235,225,.14);opacity:0}
/* word popover: client/styles.css .word-popover* (dark tokens), scaled x2.5 (1rem = 40px on the 1080 screen) */
.wpop{position:absolute;left:0;top:0;z-index:5;min-width:450px;max-width:800px;padding:25px 30px;background:#2b2824;color:#f0ebe1;
  border-radius:20px;box-shadow:0 10px 45px rgba(0,0,0,.5);font:34px/1.35 var(--serif);white-space:normal;text-align:left;
  border:2px solid rgba(255,255,255,.1);opacity:0;transform-origin:var(--arrow-left,50%) 0}
.wpop::after{content:'';position:absolute;left:var(--arrow-left,50%);bottom:100%;margin-left:-15px;border:15px solid transparent;
  border-bottom-color:#2b2824}
.wpop .wp-head{display:flex;align-items:center;gap:20px;margin-bottom:8px}
.wpop .wp-lemma{font-size:38px}
.wpop .wp-lemma strong{font-weight:600}
.wpop .wp-cefr{font:600 28px/1.35 var(--serif);padding:3px 15px;border-radius:25px;background:rgba(34,197,94,.18);color:#4ade80}
.wpop .pb{margin-left:auto;width:56px;height:56px;border-width:2px}
.wpop .pb svg{width:22px;height:22px}
.wpop .wp-gloss{color:#d7d0c5;margin-bottom:15px}
.wpop .wp-ex{margin-top:15px;padding-top:15px;border-top:2px solid rgba(255,255,255,.08);font-size:31px}
.wpop .ex-de{color:#f0ebe1;font-style:italic}
.wpop .ex-en{color:#a8a099;margin-top:5px}
.wpop .wp-foot{display:flex;align-items:center;justify-content:space-between;margin-top:20px;padding-top:20px;
  border-top:2px solid rgba(255,255,255,.08);gap:15px}
.wpop .wp-more{font-size:33px;font-style:italic;color:#c75d3a}
.wpop .wp-add{color:#c75d3a;display:flex;padding:5px}
/* quiz overlay (the app's full-screen quiz panel) */
.qz{position:absolute;inset:0;z-index:10;background:#1a1816;display:flex;flex-direction:column;opacity:0}
.qtop{height:140px;flex:none;display:flex;align-items:center;gap:20px;padding:0 52px 0 34px;border-bottom:1.5px solid rgba(255,255,255,.09)}
.qx{width:88px;height:88px;display:flex;align-items:center;justify-content:center;color:#f0ebe1}
.qt{flex:1;font:500 40px/1 var(--sans);color:#f0ebe1}
.qc{position:relative;width:110px;height:36px;font:34px/1 var(--sans);color:#a59d90}
.qc span{position:absolute;right:0;top:0}
.qprog{height:6px;flex:none;background:rgba(255,255,255,.09)}
.qprog i{display:block;height:100%;background:#c75d3a;transform-origin:0 0;transform:scaleX(0)}
.qbody{flex:1;position:relative;overflow:hidden}
.qq{position:absolute;left:0;right:0;top:0;padding:60px 56px;display:flex;flex-direction:column;gap:46px}
.qques{margin:0;font:50px/1.4 var(--serif);color:#f0ebe1}
.qques i{color:#f3d9c9}
.qopts{display:flex;flex-direction:column;gap:20px}
.qo{position:relative;min-height:112px;display:flex;align-items:center;justify-content:center;border:2px solid #3a352f;
  border-radius:20px;background:#221f1c;font:40px/1.2 var(--serif);color:#f0ebe1}
.qo .okl{border-radius:20px;background:rgba(127,154,106,.18);border-color:#7f9a6a;color:#8fb879}
.qsw{text-align:center;padding:10px 0 20px}
.qsb{font:600 110px/1 var(--serif);color:#f0ebe1}
.qss{font:36px/1.2 var(--sans);color:#a59d90;margin-top:16px}
.qrows{display:flex;flex-direction:column;gap:20px}
.qrow{display:flex;align-items:flex-start;gap:26px;padding:28px 34px;border-radius:24px;background:rgba(127,154,106,.1)}
.qrow .ic{color:#7fa86a;display:flex;margin-top:6px}
.qp{font:40px/1.35 var(--serif);color:#f0ebe1}
.qp i{color:#f3d9c9}
.qa{font:italic 34px/1.3 var(--serif);color:#a59d90;margin-top:6px}
/* tap effect on the touched item: soft ripple from its centre */
.rip{position:absolute;border-radius:50%;z-index:49;opacity:0;pointer-events:none;
  background:radial-gradient(closest-side,rgba(240,235,225,.34),rgba(240,235,225,.12) 60%,rgba(240,235,225,0))}
/* hold to talk: the real app's pressed + .mic-listening state (#b94a3a, pulse) */
.full .ff .mic{position:relative}
.mic .mbg{position:absolute;inset:-2px;border-radius:999px;background:#b94a3a;opacity:0}
.mic .ml{position:relative;display:block}
.mic .ml2{position:absolute;left:0;right:0;top:50%;margin-top:-.5em;line-height:1;opacity:0}
/* end panel, from 08 Constellation */
#dust,#lines{position:absolute;left:0;top:0;z-index:4;opacity:0;pointer-events:none}
#stars{position:absolute;inset:0;z-index:5;pointer-events:none}
.star{position:absolute;left:0;top:0;width:0;height:0;opacity:0;will-change:transform,opacity}
.star .dot{position:absolute;left:-24px;top:-24px;width:48px;height:48px;border-radius:50%;
  background:radial-gradient(circle,#fff6e8 0 12%,rgba(240,170,120,.85) 22%,rgba(199,93,58,.35) 45%,rgba(199,93,58,0) 70%)}
.star .lab{position:absolute;left:-160px;width:320px;top:24px;text-align:center;line-height:1.1}
.star.up .lab{top:auto;bottom:24px}
.star .lab b{display:block;font-family:var(--serif);font-style:italic;font-weight:normal;font-size:44px;color:#f3ebdd;
  text-shadow:0 0 18px rgba(232,135,95,.55),0 0 6px #0c0b0a}
.star .lab span{display:block;font-family:var(--sans);font-size:24px;letter-spacing:.06em;color:var(--muted);margin-top:4px;text-shadow:0 0 6px #0c0b0a}
.endcard{position:absolute;left:0;right:0;top:50%;display:flex;flex-direction:column;align-items:center;text-align:center;
  transform:translateY(-50%);opacity:0;z-index:20;pointer-events:none}
.endcard .wm{font-family:var(--serif);font-style:italic;font-weight:bold;font-size:150px;line-height:1;letter-spacing:.01em;color:var(--ink)}
.endcard .hl{font-family:var(--serif);font-size:54px;line-height:1.15;margin-top:30px;color:var(--ink);max-width:600px}
.endcard .sub{font-family:var(--serif);font-size:28px;line-height:1.3;margin-top:18px;color:var(--muted);max-width:560px}
.endcard .url{font-family:var(--sans);font-size:36px;letter-spacing:.04em;color:#e07a52;margin-top:26px}
.endcard .pill{margin-top:30px;font-family:var(--serif);font-style:italic;font-size:36px;color:#fff;background:var(--accent);
  border-radius:999px;padding:22px 64px;box-shadow:0 10px 40px rgba(199,93,58,.35)}
.endcard>*{will-change:transform,opacity}
.endcard .hl,.endcard .sub{text-wrap:balance}
"""

BODY = r"""<div class="scene" id="scene">
<div class="glow" id="glow"></div>
%TITLE%
%MINI%
</div>""" + EXTRA + "%END%"

KENN = 'Schön, dich <span class="wt" id="wt">kennenzulernen<span class="wth"></span></span>, Patrick!'

LINES = [
    L(0.3, 'iris', INTRO, pre=True),                                                    # row 2
    L(2.5, 'you', "I’m completely new to it."),                                         # row 3
    L(3.7, 'iris', TEACH.replace('hallo and tschüss.', '“hallo” and “tschüss.”'),
      TEACH_HTML.replace('<i class="hw">hallo</i> and <i>tschüss</i>.', '“<i>hallo</i>” and “<i>tschüss</i>.”')),  # row 4
    L(6.6, 'you', "Hallo!"),                                                            # row 5
    L(7.5, 'iris', "Yes, there you go! Now tschüss?", "Yes, there you go! Now <i>tschüss</i>?"),  # row 6
    L(8.7, 'you', "Tschüss!"),                                                          # row 7
    L(9.6, 'iris', "Perfect!"),                                                         # row 8
    {'t': 10.5, 'who': 'iris', 'kind': 'fc', 'raw': FC_HTML, 'cls': 'fcb'},             # rows 9-10
    {'t': 14.6, 'who': 'iris', 'kind': 'score', 'raw': SCORE_HTML},                     # row 11
    L(16.2, 'you', "How do I introduce myself?"),                                       # row 12
    L(17.4, 'iris', "Say “Ich heiße” and then your name.", "Say “<i>Ich heiße</i>” and then your name."),  # row 13
    L(19.0, 'you', "Ich heiße Patrick."),                                               # row 14
    L(20.2, 'iris', "Schön, dich kennenzulernen, Patrick!", KENN, padT=21.3),            # row 15 (+16)
    L(25.0, 'you', "Can you quiz me?"),                                                 # row 17
    L(26.2, 'iris', "Sure, here’s a quick quiz on what we just practiced."),            # row 18
    L(35.6, 'you', "Let’s call it a day. How do I say that in German?"),                 # row 21
    L(37.2, 'iris', "Machen wir Schluss für heute!"),                                   # row 22
    L(38.5, 'you', "Machen wir Schluss für heute!"),                                    # row 23
    L(39.7, 'iris', "Bis bald, Patrick!"),                                              # row 24
]

JS = r"""
/* beat times (s) */
const SLIDE='cubic-bezier(.22,1,.36,1)', SOFT='cubic-bezier(.25,1,.5,1)';
const FC1=11.7, FC_SWAP=12.7, FC2=13.7, WORD=22.0, WORD_OFF=24.4, QIN=27.8, Q1=29.4, QSWAP=30.3, Q2=31.9, QRES=32.8, QOUT=35.0,
      OUT=41.2, END0=41.5, END1=43.8;
function rel(el,anc){ let x=0,y=0; while(el&&el!==anc){ x+=el.offsetLeft; y+=el.offsetTop; el=el.offsetParent; } return {x,y}; }
/* bubbles are created first so the popover can be measured; chat11Keep then adds the 02/01 entrance + scroll */
function chat11(turns,items){
  turns.innerHTML=''; return items.map(it=>{ const d=bubble(it); if(it.cls) d.classList.add(it.cls); turns.appendChild(d); return d; });
}
const FT=(x,y,s)=>'translate('+Math.round(x)+'px,'+Math.round(y)+'px) scale('+s+')';
/* tap effect without a pointer: the touched item presses to .97 and a soft ripple spreads from its centre */
function tap(el,p){ const full=$('#full'), d=Math.max(el.offsetWidth,el.offsetHeight)*1.1;
  const r=document.createElement('div'); r.className='rip';
  r.style.width=r.style.height=d+'px'; r.style.left=(p.x-d/2)+'px'; r.style.top=(p.y-d/2)+'px'; full.appendChild(r);
  key(r,0,{opacity:0,transform:'scale(.2)'}); key(r,p.t-.01,{opacity:0,transform:'scale(.2)'});
  key(r,p.t+.06,{opacity:1},LIN); key(r,p.t+.55,{opacity:0,transform:'scale(1)'},'cubic-bezier(.2,.7,.3,1)');
  key(el,0,{transform:'scale(1)'}); key(el,p.t-.03,{transform:'scale(1)'}); key(el,p.t+.08,{transform:'scale(.97)'},'cubic-bezier(.4,0,.6,1)');
  key(el,p.t+.34,{transform:'scale(1)'},SOFT); }
/* hold to talk looks held during each learner turn: scale .98, #b94a3a, label "listening…", pulse; released as the bubble lands */
function micHold(){
  const mic=$('#ff .mic'), bg=$('.mbg',mic), l1=$('.ml1',mic), l2=$('.ml2',mic);
  const PU='0px 0px 0px 0px rgba(185,74,58,0.5)', PD='0px 0px 0px 30px rgba(185,74,58,0)';
  key(mic,0,{transform:'scale(1)',boxShadow:PD}); key(bg,0,{opacity:0}); key(l1,0,{opacity:1}); key(l2,0,{opacity:0});
  let prev=P1+.05;
  LINES.forEach(l=>{ if(l.pre||l.who!=='you'){ prev=Math.max(prev,l.t+.35); return; }
    const dur=Math.min(1.5,Math.max(.8,.6+.035*l.text.length)), s=Math.max(prev,l.t-dur), e=l.t;
    key(mic,s,{transform:'scale(1)'}); key(mic,s+.08,{transform:'scale(.98)'}); key(mic,e,{transform:'scale(.98)'}); key(mic,e+.1,{transform:'scale(1)'});
    key(bg,s,{opacity:0}); key(bg,s+.1,{opacity:1},LIN); key(bg,e,{opacity:1}); key(bg,e+.15,{opacity:0},LIN);
    key(l1,s,{opacity:1}); key(l1,s+.1,{opacity:0},LIN); key(l1,e,{opacity:0}); key(l1,e+.15,{opacity:1},LIN);
    key(l2,s,{opacity:0}); key(l2,s+.1,{opacity:1},LIN); key(l2,e,{opacity:1}); key(l2,e+.15,{opacity:0},LIN);
    key(mic,s,{boxShadow:PD}); key(mic,s+.01,{boxShadow:PU},LIN);
    for(let k=s+.01;k<e;k+=1.2){ key(mic,Math.min(e,k+.6),{boxShadow:PD},'ease-in-out'); if(k+1.2<e) key(mic,k+1.2,{boxShadow:PU},'ease-in-out'); }
    key(mic,e+.01,{boxShadow:PD},LIN);
    prev=l.t+.35; });
}
function correct(optEl,t){ const ok=$('.okl',optEl);
  key(ok,0,{opacity:0}); key(ok,t+.02,{opacity:0}); key(ok,t+.2,{opacity:1},LIN);
}
function BUILD(H){
  intro(H,'lid');
  const full=$('#full'), vp=$('#fvp');
  const els=chat11($('#turns'),LINES);
  tags($('#tag'),[[0.3,'Start'],[10.5,'3 min in'],[16.2,'5 min in'],[25.0,'9 min in'],[35.6,'13 min in']],OUT);

  /* rows 9-10: two flashcards, the right answer is tapped on each */
  const fc=els[LINES.findIndex(l=>l.kind==='fc')];
  const c1=$('.c1',fc), c2=$('.c2',fc), r1=$('.c1 .right',fc), r2=$('.c2 .right',fc);
  key(c2,0,{transform:'translateX(110%)',opacity:0});
  move(c1,FC_SWAP,FC_SWAP+.5,{transform:'translateX(0%)',opacity:1},{transform:'translateX(-110%)',opacity:0},'cubic-bezier(.5,0,.6,1)');
  move(c2,FC_SWAP+.1,FC_SWAP+.65,{transform:'translateX(110%)',opacity:0},{transform:'translateX(0%)',opacity:1},SLIDE);
  key($('.n2',fc),0,{opacity:0}); move($('.n1',fc),FC_SWAP,FC_SWAP+.3,{opacity:1},{opacity:0},LIN); move($('.n2',fc),FC_SWAP+.2,FC_SWAP+.5,{opacity:0},{opacity:1},LIN);
  correct(r1,FC1); correct(r2,FC2);

  /* row 11: score card 2 / 2 (01 look) */
  const sc=els[LINES.findIndex(l=>l.kind==='score')], st=LINES.find(l=>l.kind==='score').t;
  $$('.row',sc).forEach((r,i)=>{ const s=st+.4+i*.2;
    move(r,s,s+.45,{opacity:0,transform:'translate3d(0px,24px,-120px) scale(.9)'},{opacity:1,transform:'translate3d(0px,0px,0px) scale(1)'},SOFT); });
  move($('.fc-score',sc),st+.9,st+1.4,{opacity:0,transform:'scale(1.8)'},{opacity:1,transform:'scale(1)'},SOFT);

  /* row 16: tap "kennenzulernen", the word popover opens under it */
  const wi=LINES.findIndex(l=>l.padT), wb=els[wi], wt=$('#wt',wb);
  const pop=document.createElement('div'); pop.className='wpop';
  /* data from client/DemoScreensA.tsx S6_DEFS.kennenzulernen; structure from client/WordHoverText.tsx */
  pop.innerHTML='<div class="wp-head"><span class="wp-lemma"><strong>kennenlernen</strong></span><span class="wp-cefr">A1</span>'+PLAY+'</div>'+
    '<div class="wp-gloss">get to know, meet</div><div class="wp-ex"><div class="ex-de">Ich möchte deine Eltern kennenlernen.</div>'+
    '<div class="ex-en">I would like to meet your parents.</div></div><div class="wp-foot"><span class="wp-more">Learn more</span>'+
    '<span class="wp-add"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span></div>';
  wb.appendChild(pop);
  const wr=rel(wt,wb), pw=pop.offsetWidth, ph=pop.offsetHeight;
  const pl=Math.max(-10,Math.min(wb.offsetWidth-pw+10,wr.x+wt.offsetWidth/2-pw/2)), ptop=wr.y+wt.offsetHeight+18;
  pop.style.left=pl+'px'; pop.style.top=ptop+'px'; pop.style.setProperty('--arrow-left',(wr.x+wt.offsetWidth/2-pl)+'px');
  LINES[wi].pad=Math.max(0,ptop+ph+30-wb.offsetHeight);
  const C2=chat11Keep($('#turns'),LINES,els); const yAt2=C2.yAt;
  const at2=(el,t)=>{ const r=rel(el,full); return {x:r.x+el.offsetWidth/2, y:r.y+el.offsetHeight/2+(vp.contains(el)?yAt2(t):0), t}; };
  const hl=$('.wth',wt);
  key(hl,0,{opacity:0}); move(hl,WORD,WORD+.15,{opacity:0},{opacity:1},LIN); move(hl,WORD_OFF,WORD_OFF+.25,{opacity:1},{opacity:0},LIN);
  key(pop,0,{opacity:0,transform:'translateY(-10px) scale(.94)'});
  move(pop,WORD+.05,WORD+.35,{opacity:0,transform:'translateY(-10px) scale(.94)'},{opacity:1,transform:'translateY(0px) scale(1)'},SOFT);
  move(pop,WORD_OFF,WORD_OFF+.25,{opacity:1,transform:'translateY(0px) scale(1)'},{opacity:0,transform:'translateY(-6px) scale(.97)'},LIN);

  /* rows 19-20: the quiz panel pops up over the chat, two taps, then 2 / 2 */
  const qz=$('#qz'), q1=$('.q1',qz), q2=$('.q2',qz), qr=$('.qr',qz);
  key(qz,0,{opacity:0,transform:'translate3d(0px,90px,0px) scale(.94)'});
  move(qz,QIN,QIN+.5,{opacity:0,transform:'translate3d(0px,90px,0px) scale(.94)'},{opacity:1,transform:'translate3d(0px,0px,0px) scale(1)'},SLIDE);
  move(qz,QOUT,QOUT+.4,{opacity:1,transform:'translate3d(0px,0px,0px) scale(1)'},{opacity:0,transform:'translate3d(0px,70px,0px) scale(.96)'},'cubic-bezier(.5,0,.7,1)');
  key(q2,0,{opacity:0,transform:'translateX(100%)'}); key(qr,0,{opacity:0,transform:'scale(1)'});
  move(q1,QSWAP,QSWAP+.45,{opacity:1,transform:'translateX(0%)'},{opacity:0,transform:'translateX(-100%)'},'cubic-bezier(.5,0,.6,1)');
  move(q2,QSWAP+.1,QSWAP+.6,{opacity:0,transform:'translateX(100%)'},{opacity:1,transform:'translateX(0%)'},SLIDE);
  move(q2,QRES,QRES+.35,{opacity:1},{opacity:0},LIN);
  move(qr,QRES+.2,QRES+.6,{opacity:0},{opacity:1},LIN);
  const qsb=$('.qsb',qr); move(qsb,QRES+.3,QRES+.85,{transform:'scale(1.8)'},{transform:'scale(1)'},SOFT);
  $$('.qrow',qr).forEach((r,i)=>{ const s=QRES+.6+i*.2;
    move(r,s,s+.45,{transform:'translate3d(0px,30px,0px)',opacity:0},{transform:'translate3d(0px,0px,0px)',opacity:1},SOFT); });
  key($('.k2',qz),0,{opacity:0}); move($('.k1',qz),QSWAP,QSWAP+.3,{opacity:1},{opacity:0},LIN);
  move($('.k2',qz),QSWAP+.2,QSWAP+.5,{opacity:0},{opacity:1},LIN);
  key('#qfill',0,{transform:'scaleX(0)'}); key('#qfill',QIN+.4,{transform:'scaleX(0)'}); key('#qfill',QIN+.8,{transform:'scaleX(.5)'});
  key('#qfill',QSWAP+.1,{transform:'scaleX(.5)'}); key('#qfill',QSWAP+.5,{transform:'scaleX(1)'});
  const o1=$('.q1 .right',qz), o2=$('.q2 .right',qz); correct(o1,Q1); correct(o2,Q2);

  /* tap effect on each touched item */
  $$('.rip',full).forEach(r=>r.remove());
  [[r1,FC1],[r2,FC2],[wt,WORD],[o1,Q1],[o2,Q2]].forEach(x=>tap(x[0],at2(x[0],x[1])));
  micHold();

  outro(OUT);
  endLayout(H);
}
/* entrance (as in 02 / 01) and scroll keys for the bubbles chat11 made; returns the scroll lookup */
function chat11Keep(turns,items,els){
  const vh=turns.parentElement.clientHeight; let y=0; const ys=[[0,0]];
  key(turns,0,{transform:'translateY(0px)'});
  const scrollTo=(t,ny)=>{ if(ny!==y){ move(turns,t-.02,t+.55,{transform:'translateY('+y+'px)'},{transform:'translateY('+ny+'px)'}); y=ny; ys.push([t+.55,y]); } };
  els.forEach((d,i)=>{ const it=items[i], t=it.t;
    if(it.pre){ d.style.transformOrigin='0 0'; key(d,0,{transform:'scale('+K0+')'}); key(d,P0,{transform:'scale('+K0+')'}); key(d,P1,{transform:'scale(1)'},INOUT); return; }
    /* slide from the centre of the chat column to its own side (Iris left, learner right); ease-out, no overshoot */
    const cw=turns.clientWidth, dx=Math.min(300,Math.max(60,(cw-d.offsetWidth)/2))*(it.who==='you'?-1:1);
    key(d,0,{opacity:0,transform:'translateX('+Math.round(dx)+'px)'});
    move(d,t,t+.5,{transform:'translateX('+Math.round(dx)+'px)'},{transform:'translateX(0px)'},SLIDE);
    move(d,t,t+.35,{opacity:0},{opacity:1},LIN);
    scrollTo(t,Math.min(0,vh-(d.offsetTop+d.offsetHeight+26)));
    if(it.padT) scrollTo(it.padT,Math.min(y,vh-(d.offsetTop+d.offsetHeight+26+(it.pad||0))));
  });
  return {yAt:t=>{ let v=0; ys.forEach(k=>{ if(k[0]<=t) v=k[1]; }); return v; }};
}

/* ---- end panel, ported from 08 Constellation: three word stars on a tilted ring around the wordmark ---- */
const clamp=(v,a,b)=>v<a?a:v>b?b:v, lerp=(a,b,p)=>a+(b-a)*p, seg=(t,a,b)=>clamp((t-a)/(b-a),0,1);
const EE={out:p=>1-Math.pow(1-p,3), io:p=>p<.5?4*p*p*p:1-Math.pow(-2*p+2,3)/2, back:p=>{const c=1.5;return 1+(c+1)*Math.pow(p-1,3)+c*Math.pow(p-1,2);}};
const NS=3; let EH=1080, dust=[], stEls=[], lnEls=[], ctx=null;
(function(){ const r=i=>{const x=Math.sin(i*127.1+311.7)*43758.5453;return x-Math.floor(x);};
  for(let i=0;i<170;i++){ const u=r(i)*2-1,a=r(i+500)*6.283,q=Math.sqrt(1-u*u); dust.push([q*Math.cos(a)*1500,u*1500,q*Math.sin(a)*1500,r(i+900)]); } })();
function endLayout(H){ EH=H; stEls=$$('.star'); ctx=$('#dust').getContext('2d');
  const sv=$('#lines'); sv.innerHTML=Array.from({length:NS},()=>'<polyline fill="none" stroke="rgba(240,190,150,.55)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>').join('');
  lnEls=$$('polyline',sv); }
const TH=t=>lerp(-2.4,0,EE.io(seg(t,END0,END1)));
const TAU=t=>lerp(0.12,1.0,EE.io(seg(t,END0,END1)));
function ring(a,R,t){ const tau=TAU(t), x=R*Math.sin(a), z=R*Math.cos(a), y2=z*Math.sin(tau), z2=z*Math.cos(tau), k=1100/(1100-z2);
  return {x:540+x*k, y:EH/2+y2*k, k, z:z2}; }
const ANG=i=>Math.PI+Math.PI/NS+i*2*Math.PI/NS;
function endRender(t){
  if(!ctx) return;
  const vis=seg(t,OUT+.2,OUT+1.0);
  $('#dust').style.opacity=vis; $('#lines').style.opacity=vis;
  ctx.clearRect(0,0,1080,1350);
  if(vis>0){ const th=TH(t)*0.35, tau=TAU(t)*0.6, dz=lerp(-1400,0,EE.out(seg(t,OUT,OUT+1.9)));
    for(const d of dust){ let x=d[0]*Math.cos(th)+d[2]*Math.sin(th), z=-d[0]*Math.sin(th)+d[2]*Math.cos(th);
      const y=d[1]*Math.cos(tau)+z*Math.sin(tau); z=-d[1]*Math.sin(tau)+z*Math.cos(tau)-dz; if(z>1500) continue;
      const k=1100/(1600-z), sx=540+x*k, sy=EH/2+y*k; if(sx<0||sx>1080||sy<0||sy>EH) continue;
      ctx.fillStyle='rgba(233,227,216,'+((0.15+0.55*d[3])*clamp(k,0,1))+')'; const sz=1+1.6*d[3]*k; ctx.fillRect(sx,sy,sz,sz); } }
  const R=t=>400*EE.out(seg(t,END0,END0+1.4)), cy=EH/2;
  const P=[];
  for(let i=0;i<NS;i++){ const s0=END0+i*.22, a=ANG(i)+TH(t), p=ring(a,R(t),t); P.push(p);
    const s=stEls[i], on=seg(t,s0,s0+.4), pop=t>=s0?EE.back(seg(t,s0,s0+.6)):0, depth=clamp((p.z+500)/700,.25,1);
    s.style.opacity=on*depth;
    s.style.transform='translate('+p.x.toFixed(1)+'px,'+p.y.toFixed(1)+'px) scale('+(p.k*0.74*(0.6+0.4*pop)).toFixed(3)+')';
    s.style.zIndex=p.z>0?3:2; s.classList.toggle('up',p.y<cy-40); }
  /* links follow the ring from each star to the next */
  for(let i=0;i<NS;i++){ const q=seg(t,END0+1.3+i*.35,END0+1.9+i*.35), l=lnEls[i];
    if(q<=0){ l.setAttribute('points',''); continue; }
    const a0=ANG(i)+TH(t), span=2*Math.PI/NS*EE.io(q), pts=[];
    for(let j=0;j<=24;j++){ const p=ring(a0+span*j/24,R(t),t); pts.push(p.x.toFixed(1)+','+p.y.toFixed(1)); }
    l.setAttribute('points',pts.join(' ')); }
  const ec=$('.endcard'), t0=END0+0.8; ec.style.opacity=t>=t0?1:0;
  $$('.endcard>*').forEach((n,i)=>{ const p=EE.out(seg(t,t0+i*.32,t0+i*.32+.9));
    n.style.opacity=p; n.style.transform='perspective(900px) translateY('+((1-p)*40).toFixed(1)+'px) rotateX('+((1-p)*-35).toFixed(1)+'deg)'; });
}
"""
