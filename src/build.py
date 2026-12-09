import json
t=open('template.html').read()
css=open('leaflet.css').read()
T=json.load(open('../data/gran-corta/app-trails.json'))+json.load(open('../data/galaxy-park/trails.json'))+json.load(open('../data/la-colmena/trails.json'))
CZ=json.load(open('../data/caza/cotos-trails.json'))
for x in T: x['cotos']=CZ['trails'].get(x['id'],[])
t=t.replace('__BICI__',json.dumps(json.load(open('../data/servicios/bici-bierzo.json'))['tiendas'],ensure_ascii=False,separators=(',',':')),1)
t=t.replace('__COTOS__',json.dumps(CZ['cotos'],ensure_ascii=False),1)
out=t.replace('__LEAFLETCSS__',css,1).replace('__DATA__',json.dumps(T,ensure_ascii=False,separators=(',',':')),1)
out=out.replace('__QR__',open('qrcode.min.js').read(),1)
open('index.html','w').write(out)
import re
open('/tmp/demo.js','w').write(re.findall(r'<script>(.*?)</script>',out,re.S)[-1])
