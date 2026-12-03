#!/usr/bin/env python3
"""Genera las fotos y vídeos DE MUESTRA de la demo (assets/muestras/).

Todo es sintético: paisajes ilustrados y una animación del trazado real con
ejemplos de avisos del audioguiado. Llevan la marca «MUESTRA» para que nadie
los confunda con material real del destino. Sustitúyelos por fotos y vídeos
reales desde el panel de editores (ficha del trail > Fotos y vídeo).

Uso: python3 tools/generar-muestras.py   (necesita Pillow, numpy y ffmpeg)
"""
import json, math, os, subprocess, tempfile
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SALIDA = os.path.join(RAIZ, 'assets', 'muestras')
FUENTE = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
FUENTE_B = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'


def fuente(tam, negrita=False):
    return ImageFont.truetype(FUENTE_B if negrita else FUENTE, tam)


def ruido1d(n, rng, octavas=6, base=4):
    y = np.zeros(n)
    amp, tot = 1.0, 0.0
    for o in range(octavas):
        k = base * 2 ** o
        v = rng.standard_normal(k + 2)
        y += amp * np.interp(np.linspace(0, k, n), np.arange(k + 2), v)
        tot += amp
        amp *= 0.5
    return y / tot


def ruido2d(h, w, rng, octavas=6, base=3):
    z = np.zeros((h, w))
    amp, tot = 1.0, 0.0
    for o in range(octavas):
        k = base * 2 ** o
        g = rng.standard_normal((k + 2, k + 2))
        im = Image.fromarray(((g - g.min()) / (np.ptp(g) + 1e-9) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        z += amp * (np.asarray(im, dtype=float) / 255 - .5)
        tot += amp
        amp *= 0.5
    return z / tot


def mezcla(c1, c2, t):
    return tuple(int(a + (b - a) * t) for a, b in zip(c1, c2))


def sello(img, texto='FOTO DE MUESTRA', sub='Imagen generada para la demo · Guiana Explorer'):
    d = ImageDraw.Draw(img, 'RGBA')
    f1, f2 = fuente(26, True), fuente(17)
    w1 = d.textlength(texto, font=f1)
    w2 = d.textlength(sub, font=f2)
    w = max(w1, w2) + 36
    x, y = 24, img.height - 98
    d.rounded_rectangle([x, y, x + w, y + 74], 14, fill=(14, 46, 68, 200))
    d.text((x + 18, y + 10), texto, font=f1, fill=(121, 252, 176, 255))
    d.text((x + 18, y + 44), sub, font=f2, fill=(230, 238, 242, 255))


PALETAS = {
    'manana': dict(cielo=[(250, 214, 165), (163, 196, 222)], sol=(255, 236, 200), lejos=(150, 160, 185), cerca=(52, 78, 48)),
    'mediodia': dict(cielo=[(206, 226, 240), (92, 150, 205)], sol=(255, 255, 240), lejos=(140, 165, 190), cerca=(46, 82, 44)),
    'tarde': dict(cielo=[(247, 180, 120), (118, 104, 160)], sol=(255, 210, 150), lejos=(150, 128, 160), cerca=(48, 60, 44)),
}


def foto(semilla, paleta, ciclista=True, W=1280, H=853):
    rng = np.random.default_rng(semilla)
    P = PALETAS[paleta]
    # cielo
    t = np.linspace(0, 1, H)[:, None, None]
    c0, c1 = np.array(P['cielo'][1], float), np.array(P['cielo'][0], float)
    arr = (c0 * (1 - t) + c1 * t) * np.ones((H, W, 3))
    sx, sy = rng.uniform(.2, .8) * W, rng.uniform(.12, .3) * H
    yy, xx = np.mgrid[0:H, 0:W]
    glow = np.exp(-((xx - sx) ** 2 + (yy - sy) ** 2) / (2 * (W * .12) ** 2))[..., None]
    arr = arr * (1 - .55 * glow) + np.array(P['sol'], float) * .55 * glow
    img = Image.fromarray(arr.clip(0, 255).astype(np.uint8))
    # cordilleras: de lejos a cerca
    capas = 5
    for i in range(capas):
        f = i / (capas - 1)
        base = H * (.42 + .13 * f)
        amp = H * (.16 - .05 * f)
        y = base - amp * (ruido1d(W, rng, 7, 2 + i) * 1.6 + .2)
        col = mezcla(P['lejos'], P['cerca'], f ** .9)
        lay = np.zeros((H, W), np.uint8)
        lay[yy >= y[None, :]] = 255
        mask = Image.fromarray(lay)
        tex = ruido2d(H, W, rng, 5, 6) * (18 + 30 * f)
        capa = np.clip(np.array(col, float)[None, None, :] + tex[..., None] - (yy - base)[..., None] * .05 * f, 0, 255).astype(np.uint8)
        img.paste(Image.fromarray(capa), (0, 0), mask)
        d = ImageDraw.Draw(img)
        if 1 <= i <= 3:  # árboles en las laderas
            n = int(160 * f + 40)
            for _ in range(n):
                x = rng.integers(0, W)
                yb = y[x] + rng.uniform(4, 60 + 120 * f)
                s = (5 + 14 * f) * rng.uniform(.7, 1.3)
                tc = mezcla(col, (20, 40, 26), .45)
                if rng.random() < .55:
                    d.polygon([(x, yb - s * 2.6), (x - s, yb), (x + s, yb)], fill=tc)
                else:
                    d.ellipse([x - s * 1.2, yb - s * 1.9, x + s * 1.2, yb], fill=mezcla(tc, (60, 70, 30), .3))
        if i < capas - 2:
            img = img.filter(ImageFilter.GaussianBlur(1.1))
    # primer plano: ladera con brezo y piorno, y el sendero
    d = ImageDraw.Draw(img, 'RGBA')
    fy = H * .7 + ruido1d(W, rng, 5, 2) * 40
    fondo = (74, 92, 50)
    lay = np.zeros((H, W), np.uint8)
    lay[yy >= fy[None, :]] = 255
    tex = ruido2d(H, W, rng, 6, 8) * 46
    capa = np.clip(np.array(fondo, float)[None, None, :] + tex[..., None], 0, 255).astype(np.uint8)
    img.paste(Image.fromarray(capa), (0, 0), Image.fromarray(lay))
    d = ImageDraw.Draw(img, 'RGBA')
    # sendero (curva de abajo hacia la ladera)
    x0 = rng.uniform(.35, .65) * W
    pts = []
    for k in range(60):
        u = k / 59
        yv = H + 10 - u * (H + 10 - fy[int(np.clip(x0, 0, W - 1))] - 8)
        xv = x0 + math.sin(u * 3.4 + semilla) * W * .16 * (1 - u * .4) + (u ** 2) * rng.uniform(-1, 1) * 30
        pts.append((xv, yv, 70 * (1 - u) + 6))
    for (xa, ya, wa), (xb, yb, wb) in zip(pts, pts[1:]):
        d.line([(xa, ya), (xb, yb)], fill=(118, 90, 62, 255), width=int(wa))
    for (xa, ya, wa), (xb, yb, wb) in zip(pts, pts[1:]):
        d.line([(xa, ya), (xb, yb)], fill=(166, 132, 96, 255), width=max(2, int(wa * .45)))
    # brezo (morado) y piorno (amarillo)
    for _ in range(2600):
        x = rng.integers(0, W)
        y = rng.uniform(fy[x], H)
        s = 1.5 + (y - fy[x]) / (H - fy[x] + 1) * 7
        c = (142, 72, 140, 210) if rng.random() < .62 else (222, 186, 52, 210)
        if rng.random() < .25:
            c = (40, 62, 34, 200)
        d.ellipse([x - s, y - s * .7, x + s, y + s * .7], fill=c)
    # ciclista
    if ciclista:
        u = rng.uniform(.45, .62)
        k = int(u * 59)
        cx, cy, wa = pts[k]
        s = max(10, wa * .9)
        ink = (24, 28, 30, 255)
        r = s * .42
        d.ellipse([cx - s - r, cy - r * 2, cx - s + r, cy], outline=ink, width=max(2, int(s * .08)))
        d.ellipse([cx + s * .7 - r, cy - r * 2, cx + s * .7 + r, cy], outline=ink, width=max(2, int(s * .08)))
        d.line([(cx - s, cy - r), (cx - s * .1, cy - r * 2.2), (cx + s * .7, cy - r)], fill=ink, width=max(2, int(s * .1)))
        d.line([(cx - s * .1, cy - r * 2.2), (cx - s * .25, cy - s * 1.6), (cx + s * .45, cy - s * 1.25)], fill=(200, 60, 40, 255), width=max(3, int(s * .28)))
        d.ellipse([cx - s * .5, cy - s * 2.15, cx - s * .02, cy - s * 1.65], fill=(230, 230, 230, 255))
    img = img.filter(ImageFilter.GaussianBlur(.4))
    # grano + viñeta
    a = np.asarray(img, float)
    a += np.random.default_rng(semilla + 1).normal(0, 4, a.shape)
    v = 1 - .28 * (((xx - W / 2) / (W / 2)) ** 2 + ((yy - H / 2) / (H / 2)) ** 2)[..., None] ** 1.2
    img = Image.fromarray((a * v).clip(0, 255).astype(np.uint8))
    sello(img)
    return img


# ------------------------------------------------------------------- vídeo
def video(trail, avisos, ruta_mp4, segundos=14, fps=25, W=1280, H=720):
    tr = np.array(trail['trazado'], float)
    lat, lng, alt = tr[:, 0], tr[:, 1], tr[:, 2]
    k = 111320 * math.cos(math.radians(lat.mean()))
    x, y = (lng - lng.min()) * k, (lat - lat.min()) * 111320
    seg = np.hypot(np.diff(x), np.diff(y))
    dist = np.concatenate([[0], np.cumsum(seg)])
    total = dist[-1]
    # mapa: zona superior, perfil abajo
    MH = H - 150
    esc = min((W - 520) / (np.ptp(x) + 1), (MH - 140) / (np.ptp(y) + 1))
    ox = 80 + ((W - 520) - np.ptp(x) * esc) / 2
    oy = 90 + ((MH - 140) - np.ptp(y) * esc) / 2
    px = ox + (x - x.min()) * esc
    py = oy + (np.ptp(y) - (y - y.min())) * esc
    rng = np.random.default_rng(len(tr))
    z = ruido2d(H, W, rng, 6, 3)
    gy, gx = np.gradient(z * 60)
    sombra = np.clip(.75 + (gx - gy) * .9, .35, 1.15)
    tono = (z - z.min()) / np.ptp(z)
    c_bajo, c_alto = np.array([86, 122, 70.]), np.array([168, 170, 128.])
    fondo = (c_bajo * (1 - tono[..., None]) + c_alto * tono[..., None]) * sombra[..., None]
    base = Image.fromarray(fondo.clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1))
    d = ImageDraw.Draw(base, 'RGBA')
    for lvl in np.linspace(-.4, .4, 14):  # curvas de nivel suaves
        m = np.abs(z - lvl) < .004
        ys, xs = np.nonzero(m[::2, ::2])
        for a, b in zip(xs * 2, ys * 2):
            d.point((a, b), fill=(40, 50, 30, 60))
    linea = list(zip(px, py))
    d.line(linea, fill=(255, 255, 255, 150), width=9, joint='curve')
    d.line(linea, fill=(14, 46, 68, 150), width=4, joint='curve')
    # panel lateral
    d.rounded_rectangle([W - 410, 40, W - 40, MH - 30], 18, fill=(14, 46, 68, 215))
    d.text((W - 386, 62), trail['nombre'], font=fuente(34, True), fill=(255, 255, 255))
    d.text((W - 386, 108), (trail.get('tipo') or '')[:38], font=fuente(18), fill=(200, 216, 226))
    d.text((W - 386, 138), f"{total / 1000:.2f} km · −{int(alt.max() - alt.min())} m", font=fuente(18), fill=(200, 216, 226))
    # perfil
    pr = Image.new('RGBA', (W, 150), (11, 21, 28, 235))
    pd = ImageDraw.Draw(pr)
    amin, amax = alt.min(), alt.max() + 1
    perf = [(40 + dist[i] / total * (W - 80), 130 - (alt[i] - amin) / (amax - amin) * 90) for i in range(len(alt))]
    pd.polygon(perf + [(W - 40, 140), (40, 140)], fill=(31, 111, 209, 90))
    pd.line(perf, fill=(121, 252, 176), width=3)
    base.paste(pr, (0, H - 150), pr)
    d = ImageDraw.Draw(base, 'RGBA')
    d.rounded_rectangle([24, 20, 470, 62], 12, fill=(210, 59, 46, 230))
    d.text((40, 28), 'VÍDEO DE MUESTRA · animación del trazado', font=fuente(19, True), fill=(255, 255, 255))
    # tiempo -> distancia (más lento al principio)
    n = segundos * fps
    tmp = tempfile.mkdtemp()
    f_hud, f_av, f_av2 = fuente(26, True), fuente(22, True), fuente(17)
    for fr in range(n):
        u = fr / (n - 1)
        u = min(1, max(0, (u - .06) / .88))
        s = total * (u * u * (3 - 2 * u) * .3 + u * .7)
        i = int(np.searchsorted(dist, s).clip(1, len(dist) - 1))
        f = (s - dist[i - 1]) / (seg[i - 1] or 1)
        cx = px[i - 1] + (px[i] - px[i - 1]) * f
        cy = py[i - 1] + (py[i] - py[i - 1]) * f
        al = alt[i - 1] + (alt[i] - alt[i - 1]) * f
        img = base.copy()
        d = ImageDraw.Draw(img, 'RGBA')
        hecho = linea[:i] + [(cx, cy)]
        if len(hecho) > 1:
            d.line(hecho, fill=(121, 252, 176, 255), width=6, joint='curve')
        d.ellipse([cx - 13, cy - 13, cx + 13, cy + 13], fill=(255, 255, 255, 255))
        d.ellipse([cx - 8, cy - 8, cx + 8, cy + 8], fill=(210, 59, 46, 255))
        # marcador en el perfil
        mx = 40 + s / total * (W - 80)
        d.line([(mx, H - 140), (mx, H - 10)], fill=(255, 255, 255, 200), width=2)
        vel = 14 + 18 * abs(math.sin(u * 9)) * (1 - abs(u - .5))
        d.text((W - 386, 190), f"{s / 1000:.2f} km", font=f_hud, fill=(255, 255, 255))
        d.text((W - 386, 226), f"{al:.0f} m alt.", font=f_hud, fill=(255, 255, 255))
        d.text((W - 386, 262), f"{vel:.0f} km/h", font=f_hud, fill=(255, 255, 255))
        # avisos del audioguiado
        for (pos, tipo, texto) in avisos:
            if pos * total - 30 <= s <= pos * total + total * .16:
                d.rounded_rectangle([W - 410, 320, W - 40, MH - 52], 14, fill=(255, 255, 255, 240))
                d.text((W - 390, 336), '🔊 Audioguiado · ejemplo'.replace('🔊 ', '» '), font=f_av2, fill=(92, 107, 117))
                d.text((W - 390, 362), tipo, font=f_av, fill=(14, 46, 68))
                y0 = 396
                linea_txt = ''
                for pal in texto.split():
                    if d.textlength(linea_txt + ' ' + pal, font=f_av2) > 330:
                        d.text((W - 390, y0), linea_txt.strip(), font=f_av2, fill=(20, 33, 43)); y0 += 24; linea_txt = ''
                    linea_txt += ' ' + pal
                d.text((W - 390, y0), linea_txt.strip(), font=f_av2, fill=(20, 33, 43))
                kk = int(np.searchsorted(dist, pos * total).clip(0, len(px) - 1))
                d.ellipse([px[kk] - 9, py[kk] - 9, px[kk] + 9, py[kk] + 9], fill=(233, 146, 44, 255), outline=(255, 255, 255), width=3)
        img.convert('RGB').save(os.path.join(tmp, f'{fr:04d}.png'))
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(fps), '-i', os.path.join(tmp, '%04d.png'),
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '30', '-preset', 'slow', '-movflags', '+faststart', ruta_mp4], check=True)
    # póster
    Image.open(os.path.join(tmp, f'{int(n * .5):04d}.png')).convert('RGB').save(ruta_mp4.replace('.mp4', '-poster.jpg'), quality=80)
    for f in os.listdir(tmp):
        os.remove(os.path.join(tmp, f))
    os.rmdir(tmp)


MUESTRAS = {
    'el-aprendiz': {
        'fotos': [('manana', True, 'Ejemplo: la línea de saltos con luz de mañana'), ('mediodia', False, 'Ejemplo: vista del valle desde la salida'), ('tarde', True, 'Ejemplo: última bajada de la tarde')],
        'avisos': [(.16, 'Pilotaje', 'Primera mesa de salto en 50 metros. Velocidad constante, sin frenar en la rampa.'),
                   (.42, 'Pilotaje', 'Peralte largo a la izquierda: mira a la salida de la curva.'),
                   (.66, 'Seguridad', 'Zona expuesta al viento. Si hay rachas, rueda los saltos sin despegar.'),
                   (.88, 'Dirección', 'Fin del trail. Si te has sentido cómodo, el siguiente paso es El Crisol.')],
    },
    'el-picon': {
        'fotos': [('mediodia', True, 'Ejemplo: singletrack entre brezo y piorno'), ('tarde', False, 'Ejemplo: panorámica desde la parte alta'), ('manana', True, 'Ejemplo: tramo técnico de la mitad del trail')],
        'avisos': [(.1, 'Pilotaje', 'Entrada técnica: piedra suelta en los primeros 100 metros.'),
                   (.38, 'Pilotaje', 'Curva cerrada a la derecha. Frena antes, no dentro.'),
                   (.62, 'Punto de interés', 'A tu izquierda, vista del valle del Burbia. Parada recomendada.'),
                   (.88, 'Seguridad', 'Cruce con pista forestal al final. Cede el paso.')],
    },
    'trilobite': {
        'fotos': [('tarde', True, 'Ejemplo: sección de peraltes encadenados'), ('mediodia', True, 'Ejemplo: zona media del trail')],
        'avisos': None,
    },
}


def main():
    os.makedirs(SALIDA, exist_ok=True)
    semilla = json.load(open(os.path.join(RAIZ, 'editor', 'semilla.json')))
    trails = {t['id']: t for t in semilla['trails']}
    for n, (tid, cfg) in enumerate(MUESTRAS.items()):
        for i, (pal, cic, _) in enumerate(cfg['fotos']):
            ruta = os.path.join(SALIDA, f'{tid}-{i + 1}.jpg')
            foto(1000 + n * 17 + i * 5, pal, cic).save(ruta, quality=78, optimize=True, progressive=True)
            print('foto', ruta)
        if cfg['avisos']:
            ruta = os.path.join(SALIDA, f'{tid}.mp4')
            video(trails[tid], cfg['avisos'], ruta)
            print('vídeo', ruta)


if __name__ == '__main__':
    main()
