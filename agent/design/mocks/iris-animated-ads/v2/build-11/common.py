"""Shared content helpers for the v2 ad modules."""

CHECK = ('<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" '
         'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>')

WORDS = [('hallo', 'hello'), ('tschüss', 'bye'), ('danke', 'thanks'),
         ('bitte', 'please'), ('ja', 'yes'), ('nein', 'no')]

INTRO = "Hi, I’m Iris! I’ll help you learn Deutsch. What do you know so far?"
TEACH_HTML = ("Let’s start with <i class=\"hw\">hallo</i> and <i>tschüss</i>. They mean ‘hello’ and ‘bye’. "
              "Can you try saying <i>hallo</i>?")
TEACH = "Let’s start with hallo and tschüss. They mean ‘hello’ and ‘bye’. Can you try saying hallo?"

TITLE_CSS = """
#title{top:56px}
.r45 #title{top:86px}
"""


def L(t, who, text, html=None, **kw):
    d = {'t': t, 'who': who, 'text': text, 'html': html or text}
    d.update(kw)
    return d


def fc_card(t):
    rows = ''.join(f'<div class="row"><span class="ic">{CHECK}</span><span class="w">{w}</span>'
                   f'<span class="m">{m}</span></div>' for w, m in WORDS)
    return {'t': t, 'who': 'iris', 'kind': 'fc',
            'raw': '<div class="fc-score"><div class="big">6 / 6</div><div class="sub">correct</div></div>'
                   f'<div class="rows">{rows}</div>'}
