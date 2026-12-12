import re, sys, pathlib
W = pathlib.Path(__file__).parent
base = (W / 'base.html').read_text()
for part in sys.argv[1:]:
    src = (W / part).read_text()
    sec = dict(re.findall(r'<<<(\w+)>>>\n(.*?)(?=\n<<<\w+>>>|\Z)', src, re.S))
    out = base
    for k in ['TITLE', 'SEARCH', 'TOTAL', 'CSS', 'STAGE', 'JS']:
        out = out.replace('%' + k + '%', sec[k].strip())
    dest = W.parent / sec['FILE'].strip()
    dest.write_text(out)
    print('wrote', dest)
