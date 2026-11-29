# Código fuente de Guiana Explorer (demo)

- `src/template.html`: la app (HTML, CSS y JavaScript). Los marcadores `__LEAFLETCSS__`, `__DATA__` y `__COTOS__` se rellenan al montar.
- `src/leaflet.css`: estilos de Leaflet que se incrustan.
- `src/build.py`: monta `index.html` uniendo la plantilla con los datos de `data/`.
- `data/`: senderos por zona (Gran Corta, Galaxy Park, La Colmena) y cruce con cotos de caza.
- `assets/`: logotipo.

Montar: desde `src/`, ejecutar `python3 build.py` y copiar el `index.html` resultante a la raíz del repositorio (que es lo que publica GitHub Pages).
