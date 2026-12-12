"""Builds v2 of ads 08-10 into single self-contained HTML files in the parent (v2) folder."""
import os, sys, re, json, importlib
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.dirname(HERE)
rd = lambda n: open(os.path.join(HERE, n)).read()

PLAY = ('<span class="pb"><svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'
        '<polygon points="6,3 20,12 6,21"/></svg></span>')
DOTS = ('<span class="dots"><svg width="%d" height="%d" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">'
        '<circle cx="4" cy="10" r="1.8"/><circle cx="10" cy="10" r="1.8"/><circle cx="16" cy="10" r="1.8"/></svg></span>')
CHECK = ('<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" '
         'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>')


def w(word, key=None):
    return f'<span class="w" data-w="{key or word}">{word}</span>'


def iris(at, html, spoken=None, show=None):
    return dict(who="iris", at=at, html=html, spoken=spoken, show=show)


def you(at, html, spoken=None):
    return dict(who="you", at=at, html=html, spoken=spoken, show=None)


def widget(at, html, spoken=None):
    return dict(who="iris", at=at, html=html, spoken=spoken, widget=True, show=None)


def turn_html(t):
    at = t["show"] if t.get("show") is not None else t["at"]
    if t.get("widget"):
        return f'<div class="turn turn-assistant wide" data-at="{at}"><span class="turn-speaker">Iris{PLAY}</span>{t["html"]}</div>'
    if t["who"] == "iris":
        return (f'<div class="turn turn-assistant" data-at="{at}"><span class="turn-speaker">Iris{PLAY}</span>'
                f'<div class="text">{t["html"]}</div></div>')
    return f'<div class="turn turn-user" data-at="{at}"><span class="turn-speaker">You</span><div class="text">{t["html"]}</div></div>'


def plain(html):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", html)).strip()


def cues(turns):
    out = []
    for t in turns:
        if t.get("widget") and not t.get("spoken"):
            continue
        out.append({"t": t["at"], "who": t["who"], "text": t.get("spoken") or plain(t["html"])})
    return "var CUES=[\n" + ",\n".join("  " + json.dumps(c, ensure_ascii=False) for c in out) + "\n];\nwindow.CUES=CUES;"


def band(turns, extra=""):
    return ('<div class="band"><div class="fh"><span class="app-title">Iris</span>' + DOTS % (40, 40) + '</div>'
            f'<div class="scroll">{extra}<div class="turns">{"".join(turn_html(t) for t in turns)}</div></div>'
            '<div class="ff"><span class="mic">hold to talk</span><span class="live">go live</span></div></div>')


def phone(turns, extra=""):
    return ('<div class="phone"><div class="pscr"><div class="pbg"></div><span class="island"></span>'
            '<div class="phead"><span class="app-title">Iris</span>' + DOTS % (60, 60) + '</div><span class="chip">Start</span>'
            '<div class="pfoot"><span class="mic">hold to talk</span><span class="live">go live</span></div>'
            + band(turns, extra) + '</div></div>')


def fc_result(rows):
    return ('<div class="fc-widget fc-result"><div class="fc-score-wrap"><div class="fc-score-big">6 / 6</div>'
            '<div class="fc-score-sub">correct</div></div><div class="fc-result-rows">'
            + "".join(f'<div class="fc-result-row"><span class="fc-ic-wrap">{CHECK}</span><div class="fc-row-line">'
                      f'<span class="fc-result-word">{a}</span><span class="fc-result-meaning">{b}</span></div></div>'
                      for a, b in rows) + '</div></div>')


ENDCARD = ('<div class="endcard"><div class="wm">Iris</div><div class="hl">Speak to Iris and Iris speaks back.</div>'
           '<div class="sub">The new way to learn a language: with a real conversation partner.</div>'
           '<div class="url">askiris.site</div><div class="pill">Start talking</div></div>')

ROT = ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" '
       'stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>'
       '<path d="M3 3v5h5"/></svg>')


def page(nn, name, search, css, body, js, total, cue_js):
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
<script>window.AD={{T:{total}}};
/* One entry per spoken line; t = when that bubble appears (used later for voice timing). */
{cue_js}</script>
<script>{js}</script>
<script>{rd('common.js')}</script>
</body>
</html>
"""


if __name__ == "__main__":
    sys.path.insert(0, HERE)
    for mod in sys.argv[1:] or ["ad08", "ad09", "ad10"]:
        m = importlib.import_module(mod)
        html = page(m.NN, m.NAME, m.SEARCH, m.CSS, m.BODY, m.JS, m.T, cues(m.TURNS))
        p = os.path.join(OUT, f"{m.NN}-{m.SLUG}.html")
        open(p, "w").write(html)
        print(p, len(html))
