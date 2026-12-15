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


## Rendimiento (15 dic 2026)

Optimizaciones sin cambio visual (se comprobó comparando capturas de la misma secuencia antes y después):

- Puerto 3D: las 71 secciones se unen al cargar en ~18 mallas (tipo × zona).
- Coche: las ruedas se unen por material (28 → 7 mallas) con un índice de rueda por vértice; el resto del coche, por material (48 → 22 mallas en total).
- Reflejo, sombra y escena comparten esas mallas: llamadas de dibujo en la cámara de persecución, de 151 → 71 (escena) y 138 → 60 (reflejo).
- Efectos: sin asignaciones por fotograma, subida parcial de las marcas de goma, y no se dibuja ni sube nada si no hay humo, chispas o marcas.
- Orden de dibujo: puerto y coche, luego suelo y mar, y el cielo al final solo donde no hay nada delante.
- Precalentado de los efectos al cargar (sin tirón al primer derrape), cálculo de farolas una sola vez por fotograma, sin consultas al DOM por fotograma.
- Pantallas de 120/144 Hz: se limita a ~60 fotogramas por segundo (en 60 Hz no hace nada).

Medido solo en ordenador sin GPU: sirve para comparar antes y después, no para predecir fotogramas por segundo en un iPhone.
