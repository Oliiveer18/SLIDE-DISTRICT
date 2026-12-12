# SLIDE DISTRICT

Conducción arcade 2D HD con cámara cenital, centrada en el derrape.

**Estado: Fase 0 (fundamentos).** Todavía no hay nada jugable ni gráficos: hay el núcleo de
conducción y puntuación, probado en Node sin interfaz.

## Uso

```sh
npm ci
npm run check      # tipos + pruebas
npm run validate   # cifras de conducción y memoria
```

## Estructura

| Carpeta | Contenido |
| --- | --- |
| `src/core` | Simulación pura (vehículo, paso fijo, puntuación). Sin DOM ni renderer. |
| `src/data` | Parámetros de coches en JSON; se equilibran sin tocar código. |
| `scripts` | Conductores sintéticos y validación. |
| `test` | Pruebas del núcleo. |

`render`, `input`, `audio`, `ui`, `game` y `save` se crearán en la fase que los necesite.
El informe de fase y los criterios de aceptación se guardan fuera del repositorio.
