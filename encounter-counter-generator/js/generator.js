'use strict';
/* =========================================================
   Encounter Counter Generator: interfaz
   ========================================================= */
const $ = id => document.getElementById(id);

const G = {
  source: null,        // { src, w, h, preCut } imagen de trabajo
  mainName: '',        // nombre del archivo sin extensión
  view: null,          // { zoom, stretchX, stretchY, cx, cy } encuadre
  icon: null,          // HTMLImageElement del icono elegido (null = automático)
  nameTouched: false,  // el usuario escribió un nombre propio
  content: null,       // canvas 210×195 con lo encuadrado
};

const baseName = file => file.name.replace(/\.[^.]+$/, '');
const modName = () => ($('inName').value.trim() || G.mainName || 'Contador');
const outputs = () => {
  const name = modName();
  return { name, id: normalizeId(name), file: `contador ${safeFileName(name) || 'contador'}.mod` };
};
const pct = v => Math.round(v * 1000) / 10;

/* ---------- Vista previa ---------- */
function renderMain(){
  if (!G.source) return;
  G.content = buildContentCanvas(G.source, G.view);
  const pv = $('previewMain'), ctx = pv.getContext('2d');
  ctx.clearRect(0, 0, pv.width, pv.height);
  ctx.drawImage(G.content, 0, 0);
  pv.hidden = false;
  document.querySelector('#dropMain .drop-empty').hidden = true;
  $('dropMain').classList.add('has-image');
  syncAdjust();
  renderIcon();
}
let iconTimer = null;
function renderIcon(){
  // el icono automático depende del encuadre: se recalcula sin bloquear el arrastre
  clearTimeout(iconTimer);
  iconTimer = setTimeout(() => {
    const c = buildIconCanvas(G.icon, G.source ? G.content : null);
    const pv = $('previewIcon'), ctx = pv.getContext('2d');
    pv.width = c.width; pv.height = c.height;
    ctx.drawImage(c, 0, 0);
  }, G.icon ? 0 : 60);
  $('btnIconAuto').hidden = !G.icon;
  $('iconHint').textContent = G.icon
    ? `${G.icon.naturalWidth}×${G.icon.naturalHeight} px` + (G.icon.naturalWidth !== G.icon.naturalHeight ? ' (no es cuadrada: se recorta al centro)' : '')
    : 'Automático: cuadrado central de la imagen del contador (96×96).';
}
function renderOutputs(){
  const o = outputs(), ready = !!G.source;
  $('btnGenerate').disabled = !ready;
  $('outName').textContent = ready ? o.name : '—';
}

/* ---------- Controles de ajuste ---------- */
function syncAdjust(){
  const v = G.view; if (!v) return;
  const set = (id, val) => { const el = $(id); if (document.activeElement !== el) el.value = val; };
  set('rgZoom', pct(v.zoom)); set('inZoom', pct(v.zoom));
  set('rgSX', pct(v.stretchX)); set('inSX', pct(v.stretchX));
  set('rgSY', pct(v.stretchY)); set('inSY', pct(v.stretchY));
  set('inPX', Math.round(v.cx - COUNTER_W / 2)); set('inPY', Math.round(v.cy - CONTENT_H / 2));
  const s = G.source, r = viewRect(s, v);
  $('mainHint').textContent = `Original ${s.w}×${s.h} px` + (s.preCut ? ' (ya traía el corte; se quitó para editarla)' : '')
    + ` · ocupa ${Math.round(r.w)}×${Math.round(r.h)} px del contador (210×195 visibles).`;
}
function applyView(patch){
  if (!G.view) return;
  Object.assign(G.view, patch);
  renderMain();
}
// Zoom manteniendo fijo un punto del área (por defecto el centro del contador)
function zoomAt(newZoom, px = COUNTER_W / 2, py = CONTENT_H / 2){
  const v = G.view, k = newZoom / v.zoom;
  applyView({ zoom: newZoom, cx: px + (v.cx - px) * k, cy: py + (v.cy - py) * k });
}
function stretchAt(axis, val, p){
  const v = G.view;
  if (axis === 'x'){ const c = p ?? COUNTER_W / 2, k = val / v.stretchX; applyView({ stretchX: val, cx: c + (v.cx - c) * k }); }
  else { const c = p ?? CONTENT_H / 2, k = val / v.stretchY; applyView({ stretchY: val, cy: c + (v.cy - c) * k }); }
}
const clampPct = (v, min = 0.01) => Math.max(min, v / 100);
function bindPair(rangeId, numId, fn){
  const h = e => { const v = parseFloat(e.target.value); if (isFinite(v) && v > 0) fn(clampPct(v)); };
  $(rangeId).addEventListener('input', h);
  $(numId).addEventListener('input', h);
}
bindPair('rgZoom', 'inZoom', v => zoomAt(v));
bindPair('rgSX', 'inSX', v => stretchAt('x', v));
bindPair('rgSY', 'inSY', v => stretchAt('y', v));
$('inPX').addEventListener('input', e => { const v = parseFloat(e.target.value); if (isFinite(v)) applyView({ cx: COUNTER_W / 2 + v }); });
$('inPY').addEventListener('input', e => { const v = parseFloat(e.target.value); if (isFinite(v)) applyView({ cy: CONTENT_H / 2 + v }); });
$('btnCenter').onclick = () => applyView({ cx: COUNTER_W / 2, cy: CONTENT_H / 2 });
document.querySelectorAll('[data-fit]').forEach(b => b.onclick = () => {
  if (!G.source) return;
  G.view = fitView(G.source.w, G.source.h, b.dataset.fit);
  renderMain();
});

/* ---------- Carga de imágenes ---------- */
async function setMain(file){
  if (!file || !file.type.startsWith('image/')) return;
  try {
    const img = await loadImageFile(file);
    G.source = prepareSource(img);
    G.mainName = baseName(file);
    // imagen con la medida exacta → 1:1; si no, llenar el contador sin deformar
    const exact = G.source.w === COUNTER_W && G.source.h === CONTENT_H;
    G.view = fitView(G.source.w, G.source.h, exact ? 'original' : 'cover');
    if (!G.nameTouched) $('inName').value = G.mainName;
    $('adjust').disabled = false;
    renderMain(); renderOutputs();
  } catch (err){ alert(err.message); }
}
async function setIcon(file){
  if (!file || !file.type.startsWith('image/')) return;
  try { G.icon = await loadImageFile(file); renderIcon(); }
  catch (err){ alert(err.message); }
}

$('fileMain').onchange = e => { setMain(e.target.files[0]); e.target.value = ''; };
$('fileIcon').onchange = e => { setIcon(e.target.files[0]); e.target.value = ''; };
$('btnIcon').onclick = () => $('fileIcon').click();
$('btnIconAuto').onclick = () => { G.icon = null; renderIcon(); };
$('inName').addEventListener('input', () => { G.nameTouched = $('inName').value.trim() !== ''; renderOutputs(); });
$('dropMain').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); $('fileMain').click(); } });
$('dropMain').addEventListener('click', () => { if (!G.source) $('fileMain').click(); });
$('dropMain').addEventListener('dblclick', () => { if (G.source) $('fileMain').click(); });

/* Arrastrar archivos: sobre el icono → icono; en cualquier otro sitio → imagen del contador */
['dragenter', 'dragover'].forEach(ev => document.addEventListener(ev, e => {
  e.preventDefault(); $('dropMain').classList.add('dragover');
}));
['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, e => {
  e.preventDefault(); if (ev === 'drop' || !e.relatedTarget) $('dropMain').classList.remove('dragover');
}));
document.addEventListener('drop', e => {
  const f = e.dataTransfer?.files?.[0]; if (!f) return;
  if (e.target.closest('.icon-row')) setIcon(f); else setMain(f);
});

/* ---------- Mover arrastrando y zoom con la rueda ---------- */
// píxeles de pantalla → píxeles del contador
function toContent(e){
  const r = $('previewMain').getBoundingClientRect();
  return { x: (e.clientX - r.left) * COUNTER_W / r.width, y: (e.clientY - r.top) * CONTENT_H / r.height, k: COUNTER_W / r.width };
}
let drag = null;
$('dropMain').addEventListener('pointerdown', e => {
  if (!G.source || e.button !== 0) return;
  drag = { x0: e.clientX, y0: e.clientY, cx: G.view.cx, cy: G.view.cy, k: toContent(e).k };
  $('dropMain').setPointerCapture(e.pointerId);
  $('dropMain').classList.add('panning');
});
$('dropMain').addEventListener('pointermove', e => {
  if (!drag) return;
  applyView({ cx: drag.cx + (e.clientX - drag.x0) * drag.k, cy: drag.cy + (e.clientY - drag.y0) * drag.k });
});
const endDrag = () => { drag = null; $('dropMain').classList.remove('panning'); };
$('dropMain').addEventListener('pointerup', endDrag);
$('dropMain').addEventListener('pointercancel', endDrag);
$('dropMain').addEventListener('wheel', e => {
  if (!G.source) return;
  e.preventDefault();
  const f = (e.deltaY || e.deltaX) < 0 ? 1.06 : 1 / 1.06, p = toContent(e), v = G.view;
  if (e.shiftKey) stretchAt('x', Math.max(0.01, v.stretchX * f), p.x);
  else if (e.altKey) stretchAt('y', Math.max(0.01, v.stretchY * f), p.y);
  else zoomAt(Math.max(0.01, v.zoom * f), p.x, p.y);
}, { passive: false });

/* ---------- Generar el .mod ---------- */
$('btnGenerate').onclick = async () => {
  if (!G.source) return;
  const btn = $('btnGenerate'); btn.disabled = true; btn.textContent = 'Generando…';
  try {
    const o = outputs();
    const content = buildContentCanvas(G.source, G.view);
    const counter = buildCounterCanvas(content);      // 210×196 con el corte en la fila 38
    const icon = buildIconCanvas(G.icon, content);
    const blob = await createZip([
      { name: 'addon/' },
      { name: 'addon/encounter.xml', data: encounterXml(o.id) },
      { name: `addon/${o.id}.png`, data: await canvasToPngBytes(counter) },
      { name: 'icon.png', data: await canvasToPngBytes(icon) },
      { name: 'info.xml', data: infoXml(o.name) },
    ]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = o.file;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (err){
    alert('No se pudo generar el mod: ' + err.message); console.error(err);
  } finally {
    btn.disabled = false; btn.textContent = 'Descargar .mod';
  }
};

renderIcon(); renderOutputs();
