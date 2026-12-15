# SLIDE DISTRICT

Drift arcade nocturno en una metrópolis ficticia de cultura japonesa. Visión e identidad: [docs/VISION.md](docs/VISION.md).

**Estado: Fase 1, comparación visual A/B.** Un coche (Kestrel 27), un circuito portuario en bucle (~200 m) y dos
implementaciones visuales sobre la misma simulación:

| | Versión | Cómo dibuja |
| --- | --- | --- |
| `?v=a` | 2D HD cenital | Puerto pre-renderizado y coche de sprites iluminado con mapa de normales |
| `?v=b` | 3D inclinada | Puerto en 3D con luz cocida, coche 3D, reflejo en el asfalto, tres cámaras (aérea, persecución alta y persecución baja), cielo con horizonte |

Sin probar todavía en un iPhone real. Sin sonido (previsto para la Fase 2).

## Uso

```sh
npm ci
npm run dev        # jugar en local
npm run check      # tipos + pruebas
npm run build      # versión estática en dist/
```

Controles: táctil (tres esquemas, en Pausa), mando (stick, R2, L2, ✕, △, Options) o teclado (flechas, espacio, R, P).

## Arte

Todo se genera por código con Blender como módulo de Python (`pip install bpy cairocffi opencv-python`); las salidas
están en el repositorio, así que no hace falta para jugar ni compilar.

```sh
python3 tools/art/car_kestrel.py    # modelo del coche (versión B)
python3 tools/art/car_sprites.py    # sprites del mismo modelo (versión A)
python3 tools/art/harbor.py         # escena del puerto, imagen cenital y datos del circuito
python3 tools/art/pack.py           # atlas de la capa elevada (versión A) y humo
python3 tools/art/harbor3d.py       # la misma escena en 3D con luz por vértice (versión B)
```

Fuentes: Anton y Montserrat (OFL, en `public/fonts`). Los rótulos en japonés se pintan con Noto Sans CJK (OFL) al
renderizar; no se distribuye la fuente.

## Estructura

| Carpeta | Contenido |
| --- | --- |
| `src/core` | Simulación pura (vehículo, colisiones, puntuación). Sin DOM ni dibujo. |
| `src/render/common` | Efectos, seguimiento de cámara y sombras comunes a las dos versiones. |
| `src/render/a`, `src/render/b` | Las dos implementaciones visuales. |
| `src/input`, `src/ui`, `src/game` | Controles, interfaz y mediciones. |
| `test` | Pruebas del núcleo y del medidor. |
