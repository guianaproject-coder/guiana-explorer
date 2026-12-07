"""Genera editor/semilla.json con los datos actuales del repositorio.

El panel usa este archivo para el modo demo y para la carga inicial en Supabase
(botón «Cargar datos iniciales» en Datos). Ejecutar desde la raíz del repo:
    python3 tools/generar-semilla.py
"""
import json, os

R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def J(p): return json.load(open(os.path.join(R, p), encoding='utf-8'))

trails = J('data/gran-corta/app-trails.json') + J('data/galaxy-park/trails.json') + J('data/la-colmena/trails.json')
caza = J('data/caza/cotos-trails.json')
estado = J('estado.json')

NOMBRES = {
    'gran-corta': ('Gran Corta Gravity Park', 'Gran Corta'),
    'puerta-de-ancares': ('Ride Center Puerta de Ancares', 'Puerta de Ancares'),
}
destinos = []
for did, (nombre, corto) in NOMBRES.items():
    pts = [p for t in trails if t['dest'] == did for p in t['c']]
    e = estado.get('destinos', {}).get(did, {})
    destinos.append({
        'id': did, 'nombre': nombre, 'corto': corto, 'pais': 'ES', 'region': 'El Bierzo (León)',
        'actividades': ['mtb'], 'descripcion': '', 'web': '',
        'lat': round(sum(p[0] for p in pts) / len(pts), 5), 'lng': round(sum(p[1] for p in pts) / len(pts), 5),
        'estado': e.get('estado', 'abierto'), 'nota': e.get('nota', ''), 'aviso': estado.get('aviso_general', ''),
        'publicado': True, 'traducciones': {},
    })

out_trails = []
for i, t in enumerate(trails):
    st = estado.get('trails', {}).get(t['id'], {})
    out_trails.append({
        'id': t['id'], 'destino_id': t['dest'], 'nombre': t['nombre'], 'zona': t.get('zona'), 'actividad': 'mtb',
        'dificultad': t.get('dificultad'), 'tipo': t.get('tipo'), 'sentido': t.get('sentido'),
        'distancia_km': t.get('distancia_km'), 'desnivel_positivo_m': t.get('desnivel_positivo_m'),
        'desnivel_negativo_m': t.get('desnivel_negativo_m'), 'tiempo_medio': t.get('tiempo_medio'),
        'elementos': t.get('elementos') or [], 'descripcion': t.get('descripcion') or '',
        'aviso': t.get('aviso') or '', 'acceso': t.get('acceso') or '', 'trailforks_url': t.get('trailforks_url') or '',
        'itrs': st.get('itrs', ''), 'video_url': st.get('video', ''), 'fotos': st.get('fotos', []), 'aforo_hora': None,
        'trazado': t['c'], 'estado': st.get('estado', 'abierto'), 'estado_nota': st.get('aviso', ''),
        'orden': i, 'publicado': True, 'traducciones': t.get('traducciones') or {},
    })

cotos = [{'codigo': k, 'nombre': v['nombre'], 'municipio': v['municipio'], 'fuente': caza.get('_fuente', '')}
         for k, v in caza['cotos'].items()]
trail_cotos = [{'trail_id': tid, 'coto': c, 'porcentaje': pct}
               for tid, lst in caza['trails'].items() for c, pct in lst if any(t['id'] == tid for t in trails)]
cacerias = []
for did, e in estado.get('destinos', {}).items():
    for n, c in enumerate(e.get('cacerias', [])):
        if c.get('fecha'):
            cacerias.append({'id': f'semilla-{did}-{n}', 'destino_id': did, 'coto': c.get('coto') or None,
                             'fecha': c['fecha'], 'notas': ''})

json.dump({'destinos': destinos, 'trails': out_trails, 'avisos': [], 'comercios': [], 'cotos': cotos,
           'trail_cotos': trail_cotos, 'cacerias': cacerias},
          open(os.path.join(R, 'editor/semilla.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(destinos), 'destinos ·', len(out_trails), 'trails ·', len(cotos), 'cotos ·', len(cacerias), 'cacerías')
