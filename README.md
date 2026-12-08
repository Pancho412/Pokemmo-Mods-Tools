# Pokemmo Mods Tools

Herramientas web para crear contenido de mods de PokeMMO. Funcionan directamente en el navegador, sin instalar nada: abre `index.html`.

## Herramientas

### Battle Sprite Editor
`battle-sprite-editor/`

Carga un GIF animado y coloca imágenes **delante** (overlay) y **detrás** (fondo) en cada frame.

- Posición, rotación, escala, opacidad y volteo por frame.
- Keyframes con interpolación automática y ajuste relativo a varios frames.
- Vista pixel-perfect (sin suavizado) y papel cebolla.
- Exporta el GIF con los colores exactos (codificador propio, sin cuantizar si hay ≤256 colores).
- Guarda y carga proyectos (`.json`) con las imágenes incluidas.

### Encounter Counter Generator
`encounter-counter-generator/`

Convierte una imagen en un mod de contador de encuentros (`.mod`).

- Ajuste de la imagen: cubrir, contener, estirar, 100 %, zoom, ancho/alto y posición.
- Genera la imagen de 210×196 px con el corte transparente en la fila 38 que necesita el tema.
- Normaliza el nombre interno (minúsculas, sin acentos ni espacios) para TWL.
- Icono personalizable (cualquier imagen cuadrada) o automático.

El `.mod` debe ir en la carpeta `mods` del juego y luego activarse desde el administrador de mods.

## Estructura

```
index.html                      página de inicio
shared/base.css                 estilos comunes
battle-sprite-editor/           editor de GIF (HTML, css/, js/)
encounter-counter-generator/    generador de contadores (HTML, css/, js/)
```

Todo es HTML, CSS y JavaScript sin dependencias ni compilación.
