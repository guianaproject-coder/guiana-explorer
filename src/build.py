import json, glob, os, re
from html.parser import HTMLParser

t = open('template.html', encoding='utf-8').read()
css = open('leaflet.css', encoding='utf-8').read()
T = json.load(open('../data/gran-corta/app-trails.json')) + json.load(open('../data/galaxy-park/trails.json')) + json.load(open('../data/la-colmena/trails.json'))
CZ = json.load(open('../data/caza/cotos-trails.json'))
for x in T: x['cotos'] = CZ['trails'].get(x['id'], [])

# Idiomas: src/i18n/<código>.json = {"texto en español": "traducción"}. Las claves que empiezan por "_" son notas.
I18N = {}
for f in sorted(glob.glob('i18n/*.json')):
    I18N[os.path.basename(f)[:-5]] = {k: v for k, v in json.load(open(f, encoding='utf-8')).items() if not k.startswith('_') and v}

t = t.replace('__BICI__', json.dumps(json.load(open('../data/servicios/bici-bierzo.json', encoding='utf-8'))['tiendas'], ensure_ascii=False, separators=(',', ':')), 1)
t = t.replace('__COTOS__', json.dumps(CZ['cotos'], ensure_ascii=False), 1)
out = t.replace('__LEAFLETCSS__', css, 1).replace('__DATA__', json.dumps(T, ensure_ascii=False, separators=(',', ':')), 1)
out = out.replace('__VER__', re.search(r'ge-v(\d+)', open('../sw.js').read())[1], 1)
out = out.replace('__I18N__', json.dumps(I18N, ensure_ascii=False, separators=(',', ':')), 1)
out = out.replace('__QR__', open('qrcode.min.js', encoding='utf-8').read(), 1)
out = out.replace('__CASHBACK__', open('cashback.js', encoding='utf-8').read(), 1)
X = open('extras.html', encoding='utf-8').read()
xv, xs = X.split('<!--VISTAS-->', 1)[1].split('<!--SCRIPT-->', 1)
xs = xs.strip().removeprefix('<script>').removesuffix('</script>')
out = out.replace('__EXTRAS_VIEWS__', xv, 1).replace('__EXTRAS_JS__', xs, 1)
out = out.replace('__CUENTA__', open('cuenta.js', encoding='utf-8').read(), 1)
C = open('cuenta.html', encoding='utf-8').read()
cv, cs = C.split('<!--VISTAS-->', 1)[1].split('<!--SCRIPT-->', 1)
cs = cs.strip().removeprefix('<script>').removesuffix('</script>')
out = out.replace('__CUENTA_VIEWS__', cv, 1).replace('__CUENTA_JS__', cs, 1)
open('index.html', 'w', encoding='utf-8').write(out)
open('/tmp/demo.js', 'w').write(re.findall(r'<script>(.*?)</script>', out, re.S)[-1])

# ---- Informe de traducción: textos de la app que faltan en cada idioma ----
key = lambda s: re.sub(r'\s+', ' ', s).strip()
class Txt(HTMLParser):
    def __init__(s):
        super().__init__(); s.skip = 0; s.k = set()
    def handle_starttag(s, tag, a):
        if tag in ('script', 'style'): s.skip += 1
        for n, v in a:
            if n in ('aria-label', 'placeholder', 'title', 'data-toast', 'alt') and v and re.search(r'[^\W\d_]', v): s.k.add(key(v))
    def handle_endtag(s, tag):
        if tag in ('script', 'style'): s.skip -= 1
    def handle_data(s, d):
        if not s.skip and re.search(r'[^\W\d_]', d): s.k.add(key(d))
p = Txt(); p.feed(t[:t.index('<script')]); claves = set(p.k)
js = t[t.index('<script>\n{'):]
claves |= {m.replace("\\'", "'").replace('\\"', '"') for m in re.findall(r"_\('((?:[^'\\]|\\.)*)'", js)}
for x in T:
    for f in ('tipo', 'sentido'):
        if x.get(f): claves.add(x[f])
    claves |= set(x.get('elementos') or [])
claves = {c for c in claves if not c.startswith('{') or ' ' in c}
for l, d in I18N.items():
    falta = sorted(c for c in claves if c not in d)
    falta += [f"{x['id']} · {f}" for x in T for f in ('descripcion', 'aviso', 'acceso')
              if x.get(f) and not (x.get('traducciones') or {}).get(l, {}).get(f) and x[f] not in d]
    print(f'{l}: {len(d)} textos · {len(falta)} sin traducir')
    for c in falta[:40]: print('   -', c)
