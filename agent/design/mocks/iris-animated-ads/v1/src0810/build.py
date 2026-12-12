"""Builds ads 08-10 into single self-contained HTML files in the parent folder."""
import os, sys, importlib
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.dirname(HERE)
rd = lambda n: open(os.path.join(HERE, n)).read()

PLAY = ('<span class="iris-play-btn"><span class="iris-play-btn__circle">'
        '<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><polygon points="5,3 19,12 5,21"/></svg>'
        '</span></span>')
DOTS = ('<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">'
        '<circle cx="4" cy="10" r="1.8"/><circle cx="10" cy="10" r="1.8"/><circle cx="16" cy="10" r="1.8"/></svg>')
CHECK = ('<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" '
         'stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>')


def w(word, key=None):
    return f'<span class="w" data-w="{key or word}">{word}</span>'


def iris(at, html, cls=""):
    return (f'<div class="turn turn-assistant {cls}" data-at="{at}"><span class="turn-speaker">Iris{PLAY}</span>'
            f'<div class="text">{html}</div></div>')


def iris_widget(at, html):
    return f'<div class="turn turn-assistant wide" data-at="{at}"><span class="turn-speaker">Iris{PLAY}</span>{html}</div>'


def you(at, text):
    return f'<div class="turn turn-user" data-at="{at}"><span class="turn-speaker">You</span><div class="text">{text}</div></div>'


def chat(turns, cls="", style=""):
    return (f'<div class="screen {cls}" style="{style}"><div class="app"><header class="app-header"><span class="app-title">Iris</span>'
            f'<span class="more-btn">{DOTS}</span></header><div class="scroll"><div class="turns">{"".join(turns)}</div></div>'
            f'<footer><span class="mic">hold to talk</span><span class="live-toggle">go live</span></footer></div></div>')


def fc_result(rows):
    return ('<div class="fc-widget fc-result"><div class="fc-score-wrap"><div class="fc-score-big">6 / 6</div>'
            '<div class="fc-score-sub">correct</div></div><div class="fc-result-rows">'
            + "".join(f'<div class="fc-result-row"><span class="fc-ic-wrap">{CHECK}</span><div class="fc-row-line">'
                      f'<span class="fc-result-word">{a}</span><span class="fc-result-meaning">{b}</span></div></div>'
                      for a, b in rows) + '</div></div>')


ENDCARD = ('<div class="endcard"><div class="wm">Iris</div><div class="hl">Speak to Iris and Iris speaks back.</div><div class="sub">The new way to learn a language: with a real conversation partner.</div>'
           '<div class="url">askiris.site</div><div class="pill">Start talking</div></div>')

ROT = ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" '
       'stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>'
       '<path d="M3 3v5h5"/></svg>')


def page(nn, name, search, css, body, js, total):
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Iris ad {nn}: {name}</title>
<meta name="claude:search" content="{search}">
<style>{rd('common.css')}</style>
<style>{rd('chat.css')}</style>
<style>{css}</style>
</head>
<body>
<div class="wrap">
<div class="frame"><div id="stage" aria-label="Animated ad: {name}">{body}</div></div>
<div class="controls">
<div class="prog"><div class="bar"><i></i></div><span class="time">0.0 / {total}s</span></div>
<div class="btns"><button id="replay" type="button">{ROT}Replay</button>
<button type="button" data-ratio="11" aria-pressed="true" aria-label="Square, 1:1">1:1</button>
<button type="button" data-ratio="45" aria-pressed="false" aria-label="Portrait, 4:5">4:5</button></div>
</div>
</div>
<script>window.AD={{T:{total}}};</script>
<script>{js}</script>
<script>{rd('common.js')}</script>
</body>
</html>
"""


if __name__ == "__main__":
    sys.path.insert(0, HERE)
    for mod in sys.argv[1:] or ["ad08", "ad09", "ad10"]:
        m = importlib.import_module(mod)
        html = page(m.NN, m.NAME, m.SEARCH, m.CSS, m.BODY, m.JS, m.T)
        p = os.path.join(OUT, f"{m.NN}-{m.SLUG}.html")
        open(p, "w").write(html)
        print(p, len(html))
