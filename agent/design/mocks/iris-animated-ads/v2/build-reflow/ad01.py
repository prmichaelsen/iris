from common import L, fc_card, INTRO, TEACH, TEACH_HTML, TITLE_CSS

NUM = '01'
NAME = 'Open up'
FILE = '01-open-up-reflow.html'
TOTAL = 30
SEARCH = ('Version 2 of a 30-second animated Instagram ad mock for Iris, the German tutor at askiris.site. '
          'A real-shaped phone flies in under the title Learn with Iris with Iris already greeting on screen, '
          'the title folds back like a lid, and the camera pushes in until the whole ad frame is the app '
          'screen, where the first session plays as live chat before the end card.')

CSS = TITLE_CSS

BODY = r"""<div class="scene" id="scene">
<div class="glow" id="glow"></div>
%TITLE%
%MINI%
%END%
</div>"""

LINES = [
    L(0.3, 'iris', INTRO, pre=True),
    L(2.5, 'you', "I’m completely new to it."),
    L(3.7, 'iris', TEACH, TEACH_HTML),
    L(6.6, 'you', "Hallo!"),
    L(7.5, 'iris', "Yes, there you go!"),
    L(8.6, 'iris', "Now tschüss?", "Now <i>tschüss</i>?"),
    L(9.6, 'you', "Tschüss!"),
    L(10.5, 'iris', "Perfect!", '<span class="ok">Perfect!</span>'),
    fc_card(11.6),
    L(15.0, 'you', "Ich heiße Patrick."),
    L(16.3, 'iris', "Schön, dich kennenzulernen, Patrick!"),
    L(18.0, 'iris', "How would you respond if someone says ‘Freut mich’?",
      '<div class="quizchip">QUIZ</div><br>How would you respond if someone says <i>Freut mich</i>?'),
    L(19.9, 'you', "Freut mich auch!"),
    L(21.0, 'iris', "Richtig!", '<span class="ok">Richtig!</span>'),
    L(22.2, 'you', "Let’s call it a day. How do I say that in German?"),
    L(23.8, 'iris', "Machen wir Schluss für heute!"),
    L(24.9, 'you', "Machen wir Schluss für heute!"),
    L(25.9, 'iris', "Perfekt ausgesprochen! Bis bald, Patrick — gute Nacht!"),
]

JS = r"""
function BUILD(H){
  intro(H,'lid');
  const els=chat($('#turns'),LINES);
  const fc=els[LINES.findIndex(l=>l.kind==='fc')];
  $$('.row',fc).forEach((r,i)=>{ const s=12.0+i*.2;
    move(r,s,s+.45,{opacity:0,transform:'translate3d(0px,24px,-120px) scale(.9)'},
                   {opacity:1,transform:'translate3d(0px,0px,0px) scale(1)'},BACK); });
  move($('.fc-score',fc),13.2,13.7,{opacity:0,transform:'scale(1.8)'},{opacity:1,transform:'scale(1)'},BACK);
  tags($('#tag'),[[0.3,'Start'],[11.6,'3 min in'],[15.0,'4 min in'],[18.0,'11 min in'],[22.2,'13 min in']],27.4);
  outro(27.3);
  endcard(27.6);
}
"""
