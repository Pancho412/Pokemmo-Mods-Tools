'use strict';
/* =========================================================
   Procesado de imágenes del contador.

   El usuario encuadra su imagen en un área de 210×195 px (lo que se ve en la vista previa).
   Al generar el archivo se inserta automáticamente una fila transparente como fila nº 38
   contando desde arriba (índice y=37), por lo que el PNG final siempre mide 210×196.
   Es lo que espera encounter.xml (splity="T37,B0").
   ========================================================= */

const COUNTER_W = 210, COUNTER_H = 196, CUT_Y = 37;
const CONTENT_H = COUNTER_H - 1; // 195 px de imagen visible
const AUTO_ICON_SIZE = 96;       // tamaño del icon.png del mod de ejemplo
const MAX_ICON_SIZE = 512;

function loadImageFile(file){
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la imagen')); };
    img.src = url;
  });
}

function makeCanvas(w, h){
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}
const sizeOf = img => ({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height });

/* ¿La imagen ya viene preparada (210×196 con la fila 38 transparente)? */
function isPreCut(img){
  const { w, h } = sizeOf(img);
  if (w !== COUNTER_W || h !== COUNTER_H) return false;
  const c = makeCanvas(w, h), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const row = ctx.getImageData(0, CUT_Y, w, 1).data;
  for (let i = 3; i < row.length; i += 4) if (row[i] !== 0) return false;
  return true;
}

/* Fuente de trabajo: si la imagen ya trae el corte, se le quita para editarla sin él (210×195) */
function prepareSource(img){
  if (!isPreCut(img)){ const { w, h } = sizeOf(img); return { src: img, w, h, preCut: false }; }
  const c = makeCanvas(COUNTER_W, CONTENT_H), ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, COUNTER_W, CUT_Y, 0, 0, COUNTER_W, CUT_Y);
  ctx.drawImage(img, 0, CUT_Y + 1, COUNTER_W, CONTENT_H - CUT_Y, 0, CUT_Y, COUNTER_W, CONTENT_H - CUT_Y);
  return { src: c, w: COUNTER_W, h: CONTENT_H, preCut: true };
}

/* ---------- Encuadre ----------
   view = { zoom, stretchX, stretchY, cx, cy }
   - zoom: multiplicador uniforme sobre la escala "cubrir"
   - stretchX / stretchY: estirar o contraer cada eje por separado
   - cx, cy: centro de la imagen dentro del área 210×195            */
const coverScale = (w, h) => Math.max(COUNTER_W / w, CONTENT_H / h);

function fitView(w, h, mode){
  const cover = coverScale(w, h);
  const v = { zoom: 1, stretchX: 1, stretchY: 1, cx: COUNTER_W / 2, cy: CONTENT_H / 2 };
  if (mode === 'contain') v.zoom = Math.min(COUNTER_W / w, CONTENT_H / h) / cover;
  else if (mode === 'stretch'){ v.stretchX = (COUNTER_W / w) / cover; v.stretchY = (CONTENT_H / h) / cover; }
  else if (mode === 'original') v.zoom = 1 / cover;
  return v;
}
function viewScale(w, h, v){
  const base = coverScale(w, h) * v.zoom;
  return { sx: base * v.stretchX, sy: base * v.stretchY };
}
/* Rectángulo que ocupa la imagen dentro del área 210×195 */
function viewRect(source, v){
  const { sx, sy } = viewScale(source.w, source.h, v);
  const dw = source.w * sx, dh = source.h * sy;
  return { x: v.cx - dw / 2, y: v.cy - dh / 2, w: dw, h: dh };
}

/* Dibuja con buena calidad: si se reduce mucho, primero baja a la mitad por pasos */
function drawImageHQ(ctx, src, dx, dy, dw, dh){
  let s = src, { w, h } = sizeOf(src);
  while (w / 2 >= Math.abs(dw) && h / 2 >= Math.abs(dh) && w > 2 && h > 2){
    const c = makeCanvas(w / 2, h / 2), cx = c.getContext('2d');
    cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
    cx.drawImage(s, 0, 0, c.width, c.height);
    s = c; w = c.width; h = c.height;
  }
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(s, dx, dy, dw, dh);
}

/* Lo que se ve: 210×195, sin el corte */
function buildContentCanvas(source, view){
  const c = makeCanvas(COUNTER_W, CONTENT_H);
  if (!source) return c;
  const r = viewRect(source, view);
  drawImageHQ(c.getContext('2d'), source.src, r.x, r.y, r.w, r.h);
  return c;
}

/* Archivo final: 210×196 con la fila 38 (y=37) totalmente transparente.
   Se inserta la fila, así no se pierde ninguna línea de lo encuadrado. */
function buildCounterCanvas(content){
  const out = makeCanvas(COUNTER_W, COUNTER_H), ctx = out.getContext('2d');
  ctx.drawImage(content, 0, 0, COUNTER_W, CUT_Y, 0, 0, COUNTER_W, CUT_Y);
  ctx.drawImage(content, 0, CUT_Y, COUNTER_W, CONTENT_H - CUT_Y, 0, CUT_Y + 1, COUNTER_W, CONTENT_H - CUT_Y);
  ctx.clearRect(0, CUT_Y, COUNTER_W, 1);
  return out;
}

/**
 * Icono del mod.
 * - Imagen propia: si no es cuadrada se recorta al centro; se mantiene su tamaño (máx. 512).
 * - Automático: cuadrado central de lo encuadrado en el contador, 96×96.
 */
function buildIconCanvas(iconImg, content){
  if (iconImg){
    const { w, h } = sizeOf(iconImg), s = Math.min(w, h), size = Math.min(s, MAX_ICON_SIZE);
    const crop = makeCanvas(s, s);
    crop.getContext('2d').drawImage(iconImg, (w - s) / 2, (h - s) / 2, s, s, 0, 0, s, s);
    const c = makeCanvas(size, size);
    drawImageHQ(c.getContext('2d'), crop, 0, 0, size, size);
    return c;
  }
  const c = makeCanvas(AUTO_ICON_SIZE, AUTO_ICON_SIZE);
  if (!content) return c;
  const s = CONTENT_H, crop = makeCanvas(s, s);
  crop.getContext('2d').drawImage(content, (COUNTER_W - s) / 2, 0, s, s, 0, 0, s, s);
  drawImageHQ(c.getContext('2d'), crop, 0, 0, AUTO_ICON_SIZE, AUTO_ICON_SIZE);
  return c;
}

function canvasToPngBytes(canvas){
  return new Promise((resolve, reject) => canvas.toBlob(async b => {
    if (!b) return reject(new Error('No se pudo generar el PNG'));
    resolve(new Uint8Array(await b.arrayBuffer()));
  }, 'image/png'));
}
