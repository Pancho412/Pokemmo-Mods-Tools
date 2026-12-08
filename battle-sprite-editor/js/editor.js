'use strict';
/* =========================================================
   Estado
   ========================================================= */
const $ = id => document.getElementById(id);
const stage = $('stage'), sctx = stage.getContext('2d');
const S = {
  w: 0, h: 0, frames: [], name: 'gif',
  cur: 0, zoom: 2, fit: true, playing: false, timer: null,
  clipboard: null, undo: [], redo: [], lastUndoPush: 0,
};
/* Dos capas: 'under' se dibuja detrás del GIF y 'over' delante.
   Cada una tiene su imagen y su transform por frame. S.overlay / S.tr apuntan a la capa activa. */
const LAYER_ORDER = ['under', 'over'];
const LAYER_NAME = { over: 'Delante', under: 'Detrás' };
const L = {
  over:  { overlay: null, tr: [], hidden: false },   // overlay: { img, w, h, name, src }
  under: { overlay: null, tr: [], hidden: false },
};
let active = 'over';
Object.defineProperty(S, 'overlay', { get: () => L[active].overlay, set: v => { L[active].overlay = v; } });
Object.defineProperty(S, 'tr', { get: () => L[active].tr, set: v => { L[active].tr = v; } });
const anyLayer = () => LAYER_ORDER.some(k => L[k].overlay);

const rad = d => d * Math.PI / 180;
const clone = o => JSON.parse(JSON.stringify(o));
const round = (v, n = 2) => Math.round(v * 10 ** n) / 10 ** n;

function defaultTransform(layer = L[active]){
  let scale = 1;
  const o = layer.overlay;
  // 1:1 por defecto; solo se reduce si la imagen es más grande que el GIF completo
  if (o && S.w) scale = Math.min(1, S.w / o.w, S.h / o.h);
  return { x: S.w / 2, y: S.h / 2, scale: round(scale, 4), rot: 0, opacity: 1, visible: true, flip: false, key: false };
}
const T = () => S.tr[S.cur];

/* ---------- Checkerboard ---------- */
const checker = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 16;
  const x = c.getContext('2d'); x.fillStyle = '#cfd3da'; x.fillRect(0, 0, 16, 16);
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8);
  return c;
})();

/* =========================================================
   Render
   ========================================================= */
// Compone un frame completo: capa de detrás → frame del GIF → capa de delante
function drawComposite(ctx, i, z, onion = false){
  for (const key of LAYER_ORDER){
    const layer = L[key];
    if (key === 'over') ctx.drawImage(S.frames[i].canvas, 0, 0, S.w * z, S.h * z);
    if (!layer.overlay || layer.hidden) continue;
    if (onion && key === active && S.frames.length > 1){
      if (i > 0) drawOverlay(ctx, layer.tr[i - 1], z, 0.22, layer);
      if (i < S.frames.length - 1) drawOverlay(ctx, layer.tr[i + 1], z, 0.22, layer);
    }
    drawOverlay(ctx, layer.tr[i], z, 1, layer);
  }
}
function drawOverlay(ctx, t, z, alphaMul = 1, layer = L[active]){
  const o = layer.overlay;
  if (!o || !t || !t.visible) return;
  const smooth = $('cbSmooth').checked;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, t.opacity * alphaMul));
  if (!smooth && ((t.rot % 360) + 360) % 360 === 0){
    // sin rotación: alinear a la rejilla de píxeles del GIF
    const w = Math.max(1, Math.round(o.w * t.scale)), h = Math.max(1, Math.round(o.h * t.scale));
    const x = Math.round(t.x - w / 2), y = Math.round(t.y - h / 2);
    ctx.imageSmoothingEnabled = false;
    if (t.flip){ ctx.translate((x + w) * z, y * z); ctx.scale(-1, 1); ctx.drawImage(o.img, 0, 0, w * z, h * z); }
    else ctx.drawImage(o.img, x * z, y * z, w * z, h * z);
    ctx.restore(); return;
  }
  ctx.translate(t.x * z, t.y * z);
  ctx.rotate(rad(t.rot));
  ctx.scale(t.scale * z * (t.flip ? -1 : 1), t.scale * z);
  ctx.imageSmoothingEnabled = $('cbSmooth').checked; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(o.img, -o.w / 2, -o.h / 2);
  ctx.restore();
}
function localToScreen(t, lx, ly){
  const z = S.zoom, c = Math.cos(rad(t.rot)), s = Math.sin(rad(t.rot));
  const fx = lx * t.scale, fy = ly * t.scale;
  return { x: (t.x + fx * c - fy * s) * z, y: (t.y + fx * s + fy * c) * z };
}
function handles(t){
  const o = S.overlay, hw = o.w / 2, hh = o.h / 2;
  const corners = [[-hw,-hh],[hw,-hh],[hw,hh],[-hw,hh]].map(([a,b]) => localToScreen(t, a, b));
  const top = localToScreen(t, 0, -hh);
  const ang = rad(t.rot) - Math.PI / 2;
  const rotH = { x: top.x + Math.cos(ang) * 28, y: top.y + Math.sin(ang) * 28 };
  return { corners, top, rotH, center: { x: t.x * S.zoom, y: t.y * S.zoom } };
}
function sizeStage(){
  if (!S.w) return;
  if (S.fit){
    const wrap = $('stageWrap');
    let z = Math.min((wrap.clientWidth - 48) / S.w, (wrap.clientHeight - 48) / S.h);
    if (z >= 1) z = Math.floor(z); // zoom entero: pixel art nítido
    S.zoom = Math.max(0.1, Math.min(z, 16));
  }
  const W = Math.round(S.w * S.zoom), H = Math.round(S.h * S.zoom);
  if (stage.width !== W || stage.height !== H){ stage.width = W; stage.height = H; }
}
let compCanvas = null;
function render(){
  if (!S.frames.length) return;
  sizeStage();
  const z = S.zoom, ctx = sctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = ctx.createPattern(checker, 'repeat');
  ctx.fillRect(0, 0, stage.width, stage.height);
  // Se compone a la resolución real del GIF (igual que el export) y luego se amplía sin suavizado
  if (!compCanvas || compCanvas.width !== S.w || compCanvas.height !== S.h){
    compCanvas = document.createElement('canvas'); compCanvas.width = S.w; compCanvas.height = S.h;
  }
  const cc = compCanvas.getContext('2d');
  cc.clearRect(0, 0, S.w, S.h);
  drawComposite(cc, S.cur, 1, $('cbOnion').checked && !S.playing);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(compCanvas, 0, 0, stage.width, stage.height);
  if (S.overlay && !L[active].hidden && $('cbHandles').checked && !S.playing) drawHandles(ctx, T());
}
function drawHandles(ctx, t){
  const h = handles(t);
  ctx.save();
  const col = active === 'over' ? '#4f8cff' : '#2ec4a6'; // azul = delante, verde = detrás
  ctx.lineWidth = 1.5; ctx.strokeStyle = t.visible ? col : '#9097a6';
  ctx.setLineDash(t.visible ? [] : [5, 4]);
  ctx.beginPath(); h.corners.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath(); ctx.moveTo(h.top.x, h.top.y); ctx.lineTo(h.rotH.x, h.rotH.y); ctx.stroke();
  ctx.fillStyle = '#fff';
  for (const p of h.corners){ ctx.fillRect(p.x - 5, p.y - 5, 10, 10); ctx.strokeRect(p.x - 5, p.y - 5, 10, 10); }
  ctx.beginPath(); ctx.arc(h.rotH.x, h.rotH.y, 6, 0, Math.PI * 2); ctx.fillStyle = '#ffb02e'; ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(h.center.x, h.center.y, 3, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
  ctx.restore();
}

/* ---------- Timeline ---------- */
let thumbs = [];
const THUMB_H = 56;
function buildTimeline(){
  const tl = $('timeline'); tl.innerHTML = ''; thumbs = [];
  const tw = Math.max(20, Math.round(THUMB_H * S.w / S.h));
  S.frames.forEach((f, i) => {
    const d = document.createElement('div'); d.className = 'thumb';
    const c = document.createElement('canvas'); c.width = Math.min(tw, 140); c.height = Math.round(c.width * S.h / S.w);
    d.append(c);
    const n = document.createElement('span'); n.className = 'n'; d.append(n);
    const k = document.createElement('span'); k.className = 'k'; d.append(k);
    d.onclick = () => gotoFrame(i);
    tl.append(d); thumbs.push({ el: d, c, n });
  });
  updateAllThumbs();
}
function drawThumb(i){
  const th = thumbs[i]; if (!th) return;
  const ctx = th.c.getContext('2d'), z = th.c.width / S.w;
  ctx.fillStyle = ctx.createPattern(checker, 'repeat'); ctx.fillRect(0, 0, th.c.width, th.c.height);
  drawComposite(ctx, i, z);
  const t = S.tr[i];
  th.el.classList.toggle('key', !!(S.overlay && t.key));
  th.el.classList.toggle('hidden', !!(S.overlay && !t.visible));
  th.el.classList.toggle('active', i === S.cur);
  th.n.textContent = `${i + 1} · ${S.frames[i].delay}ms`;
}
let thumbTimer = null;
function updateAllThumbs(){ clearTimeout(thumbTimer); thumbTimer = null; for (let i = 0; i < thumbs.length; i++) drawThumb(i); }
function scheduleThumbs(){ if (!thumbTimer) thumbTimer = setTimeout(updateAllThumbs, 120); }

/* ---------- Panel ---------- */
function syncPanel(){
  const has = S.frames.length > 0, t = has ? T() : null;
  $('frameSlider').max = Math.max(0, S.frames.length - 1);
  $('frameSlider').value = S.cur;
  $('frameLabel').textContent = has ? `Frame ${S.cur + 1} / ${S.frames.length}` : '—';
  $('curFrameTxt').textContent = has ? `#${S.cur + 1}` : '';
  if (!t) return;
  const set = (id, v) => { const el = $(id); if (document.activeElement !== el) el.value = v; };
  set('inX', round(t.x)); set('inY', round(t.y));
  set('inScale', round(t.scale * 100)); set('inRot', round(t.rot));
  set('rgRot', ((t.rot % 360) + 540) % 360 - 180); set('rgScale', Math.round(t.scale * 100));
  set('rgOp', Math.round(t.opacity * 100)); $('opTxt').textContent = Math.round(t.opacity * 100);
  $('cbVisible').checked = t.visible; $('cbFlip').checked = t.flip; $('cbKey').checked = t.key;
  set('inDelay', S.frames[S.cur].delay);
  thumbs.forEach((th, i) => th.el.classList.toggle('active', i === S.cur));
}
function enableUI(){
  const has = S.frames.length > 0;
  $('btnExport').disabled = !(has && anyLayer());
  renderLayerPanel();
  $('btnSaveProj').disabled = !has; $('btnLoadProj').disabled = !has;
  $('drop').style.display = has ? 'none' : 'flex';
}

/* =========================================================
   Edición
   ========================================================= */
function pushUndo(force = false){
  const now = performance.now();
  if (!force && now - S.lastUndoPush < 400) return;
  S.lastUndoPush = now;
  S.undo.push(snapshot()); if (S.undo.length > 200) S.undo.shift();
  S.redo = [];
}
const snapshot = () => clone({ over: L.over.tr, under: L.under.tr });
const restoreSnap = s => { L.over.tr = s.over; L.under.tr = s.under; };
function undo(){ if (!S.undo.length) return; S.redo.push(snapshot()); restoreSnap(S.undo.pop()); refresh(); }
function redo(){ if (!S.redo.length) return; S.undo.push(snapshot()); restoreSnap(S.redo.pop()); refresh(); }

function setActive(key){
  if (!L[key] || active === key) return;
  active = key;
  renderLayerPanel(); refresh();
}
// Panel de capas: miniatura, nombre, cargar / quitar / ocultar, y selección de capa activa
function renderLayerPanel(){
  const box = $('layers'); if (!box) return;
  box.innerHTML = '';
  for (const key of ['over', 'under']){
    const layer = L[key], o = layer.overlay;
    const row = document.createElement('div');
    row.className = 'layer' + (key === active ? ' active' : '') + ' ' + key;
    row.onclick = e => { if (!e.target.closest('button')) setActive(key); };
    const th = document.createElement(o ? 'img' : 'div'); th.className = 'lthumb';
    if (o) th.src = o.src;
    const info = document.createElement('div'); info.className = 'linfo';
    const title = document.createElement('b'); title.textContent = key === 'over' ? 'Delante (overlay)' : 'Detrás (fondo)';
    const sub = document.createElement('span'); sub.className = 'hint';
    sub.textContent = o ? `${o.name} · ${o.w}×${o.h}px` : 'Sin imagen';
    info.append(title, sub);
    const btns = document.createElement('div'); btns.className = 'lbtns';
    const mk = (txt, tip, fn) => { const b = document.createElement('button'); b.textContent = txt; b.title = tip; b.onclick = fn; btns.append(b); return b; };
    mk(o ? 'Cambiar' : 'Cargar', 'Cargar imagen en esta capa', () => pickImage(key));
    if (o){
      const eye = mk(layer.hidden ? '🙈' : '👁', 'Mostrar / ocultar capa (también en el export)', () => { layer.hidden = !layer.hidden; renderLayerPanel(); refresh(); });
      eye.classList.toggle('off', layer.hidden);
      mk('✕', 'Quitar imagen de esta capa', () => {
        if (!confirm(`¿Quitar la imagen de la capa "${LAYER_NAME[key]}"? Se pierden sus posiciones.`)) return;
        layer.overlay = null; layer.tr = S.frames.map(() => defaultTransform(layer)); if (layer.tr[0]) layer.tr[0].key = true;
        enableUI(); refresh();
      });
    }
    row.append(th, info, btns);
    box.append(row);
  }
  $('activeLayerTxt').textContent = `· ${LAYER_NAME[active]}`;
  $('activeLayerTxt').className = 'lbadge ' + active;
}

function ease(f){
  const m = $('easeSel').value;
  if (m === 'ease') return f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;
  if (m === 'hold') return 0;
  return f;
}
function interpolate(){
  const n = S.tr.length, keys = [];
  S.tr.forEach((t, i) => t.key && keys.push(i));
  if (!keys.length) return;
  let ki = 0;
  for (let i = 0; i < n; i++){
    if (S.tr[i].key) continue;
    while (ki < keys.length && keys[ki] < i) ki++;
    const a = ki > 0 ? keys[ki - 1] : null, b = ki < keys.length ? keys[ki] : null;
    let nt;
    if (a === null) nt = { ...S.tr[b] };
    else if (b === null) nt = { ...S.tr[a] };
    else {
      const A = S.tr[a], B = S.tr[b], f = ease((i - a) / (b - a)), L = (p, q) => p + (q - p) * f;
      nt = { x: L(A.x, B.x), y: L(A.y, B.y), scale: L(A.scale, B.scale), rot: L(A.rot, B.rot),
             opacity: L(A.opacity, B.opacity), visible: A.visible, flip: A.flip };
    }
    nt.key = false; S.tr[i] = nt;
  }
}
function afterEdit(markKey = true){
  if (markKey) T().key = true;
  if ($('cbAuto').checked) interpolate();
  render(); syncPanel(); scheduleThumbs(); autosave();
}
function refresh(){ render(); syncPanel(); updateAllThumbs(); autosave(); }
function edit(fn, markKey = true){
  if (!S.frames.length || !S.overlay) return;
  pushUndo(); fn(T()); afterEdit(markKey);
}
function gotoFrame(i){
  if (!S.frames.length) return;
  const n = S.frames.length;
  S.cur = ((i % n) + n) % n;
  render(); syncPanel();
  // desplaza solo el timeline (scrollIntoView movía toda la página)
  const th = thumbs[S.cur]?.el, tl = $('timeline');
  if (th){
    const l = th.offsetLeft - tl.offsetLeft, r = l + th.offsetWidth;
    if (l < tl.scrollLeft) tl.scrollLeft = l - 8;
    else if (r > tl.scrollLeft + tl.clientWidth) tl.scrollLeft = r - tl.clientWidth + 8;
  }
}

/* ---------- Reproducción ---------- */
function play(on){
  S.playing = on ?? !S.playing;
  $('btnPlay').textContent = S.playing ? '⏸' : '▶';
  clearTimeout(S.timer);
  if (S.playing){
    const step = () => { gotoFrame(S.cur + 1); S.timer = setTimeout(step, S.frames[S.cur].delay); };
    S.timer = setTimeout(step, S.frames[S.cur].delay);
  } else render();
}

/* =========================================================
   Interacción con el canvas
   ========================================================= */
let drag = null;
// Sin suavizado, la escala se "imanta" a 1x, 2x, 3x… o 1/2, 1/3… para no deformar el pixel art (Alt = libre)
function snapScale(s, free){
  if (free || $('cbSmooth').checked) return round(s, 4);
  let best = null, bestErr = 0.08; // imán: ±8%
  for (let n = 1; n <= 16; n++) for (const c of [n, 1 / n]){
    const err = Math.abs(s - c) / c;
    if (err < bestErr){ best = c; bestErr = err; }
  }
  return round(best ?? s, 4);
}
function stagePoint(e){
  const r = stage.getBoundingClientRect();
  return { x: (e.clientX - r.left) * stage.width / r.width, y: (e.clientY - r.top) * stage.height / r.height };
}
function hitTest(p){
  if (!S.overlay || !S.frames.length || L[active].hidden) return null;
  const t = T(), h = handles(t), d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  if ($('cbHandles').checked){
    if (d(p, h.rotH) <= 10) return 'rotate';
    for (const c of h.corners) if (d(p, c) <= 9 && d(p, c) < d(p, h.center)) return 'scale';
  }
  const z = S.zoom, dx = p.x / z - t.x, dy = p.y / z - t.y, c = Math.cos(-rad(t.rot)), s = Math.sin(-rad(t.rot));
  const lx = (dx * c - dy * s) / t.scale, ly = (dx * s + dy * c) / t.scale;
  if (Math.abs(lx) <= S.overlay.w / 2 && Math.abs(ly) <= S.overlay.h / 2) return 'move';
  return null;
}
stage.addEventListener('pointerdown', e => {
  if (S.playing) play(false);
  const p = stagePoint(e);
  let mode = hitTest(p);
  if (!mode){
    // clic sobre la imagen de la otra capa: se selecciona esa capa
    const prev = active, other = active === 'over' ? 'under' : 'over';
    if (L[other].overlay){
      active = other; mode = hitTest(p);
      if (mode) renderLayerPanel(); else active = prev;
    }
  }
  if (!mode) return;
  pushUndo(true);
  const t = T();
  drag = { mode, p0: p, t0: { ...t },
           a0: Math.atan2(p.y - t.y * S.zoom, p.x - t.x * S.zoom),
           d0: Math.hypot(p.x - t.x * S.zoom, p.y - t.y * S.zoom) };
  stage.setPointerCapture(e.pointerId);
});
stage.addEventListener('pointermove', e => {
  const p = stagePoint(e);
  if (!drag){
    const m = hitTest(p);
    stage.style.cursor = m === 'move' ? 'move' : m === 'scale' ? 'nwse-resize' : m === 'rotate' ? 'grab' : 'default';
    return;
  }
  const t = T(), t0 = drag.t0, z = S.zoom;
  if (drag.mode === 'move'){
    let dx = (p.x - drag.p0.x) / z, dy = (p.y - drag.p0.y) / z;
    if (e.shiftKey){ if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    t.x = round(t0.x + dx); t.y = round(t0.y + dy);
  } else if (drag.mode === 'rotate'){
    const a = Math.atan2(p.y - t0.y * z, p.x - t0.x * z);
    let r = t0.rot + (a - drag.a0) * 180 / Math.PI;
    if (e.shiftKey) r = Math.round(r / 15) * 15;
    t.rot = round(r);
  } else if (drag.mode === 'scale'){
    const d = Math.hypot(p.x - t0.x * z, p.y - t0.y * z);
    t.scale = snapScale(Math.max(0.01, t0.scale * d / Math.max(1, drag.d0)), e.altKey);
  }
  afterEdit();
});
const endDrag = () => { if (drag){ drag = null; updateAllThumbs(); } };
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);
stage.addEventListener('wheel', e => {
  if (!S.frames.length) return;
  e.preventDefault();
  if (e.ctrlKey){
    S.fit = false; S.zoom = Math.max(0.25, Math.min(16, S.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    $('zoomSel').value = ''; render(); return;
  }
  if (!S.overlay) return;
  const dir = e.deltaY < 0 ? 1 : -1;
  if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) edit(t => { t.rot = round(t.rot + (e.deltaX ? -Math.sign(e.deltaX) : dir) * 2); });
  else edit(t => { t.scale = round(Math.max(0.01, t.scale * (dir > 0 ? 1.04 : 1 / 1.04)), 4); });
}, { passive: false });

/* ---------- Teclado ---------- */
document.addEventListener('keydown', e => {
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' && !['checkbox', 'range', 'color'].includes(e.target.type) || tag === 'select') return;
  const k = e.key, st = e.shiftKey ? 10 : 1;
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z'){ e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'y'){ e.preventDefault(); redo(); return; }
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'c'){ copyT(); return; }
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'v'){ pasteT(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const map = {
    ArrowLeft: () => edit(t => t.x = round(t.x - st)),
    ArrowRight: () => edit(t => t.x = round(t.x + st)),
    ArrowUp: () => edit(t => t.y = round(t.y - st)),
    ArrowDown: () => edit(t => t.y = round(t.y + st)),
    q: () => edit(t => t.rot = round(t.rot - (e.shiftKey ? 15 : 1))),
    e: () => edit(t => t.rot = round(t.rot + (e.shiftKey ? 15 : 1))),
    '+': () => edit(t => t.scale = round(t.scale * 1.02, 4)),
    '=': () => edit(t => t.scale = round(t.scale * 1.02, 4)),
    '-': () => edit(t => t.scale = round(Math.max(0.01, t.scale / 1.02), 4)),
    a: () => gotoFrame(S.cur - 1), ',': () => gotoFrame(S.cur - 1),
    d: () => gotoFrame(S.cur + 1), '.': () => gotoFrame(S.cur + 1),
    ' ': () => play(),
    k: () => toggleKey(),
    h: () => edit(t => t.visible = !t.visible),
    l: () => setActive(active === 'over' ? 'under' : 'over'),
  };
  const fn = map[k] || map[k.toLowerCase()];
  if (fn && S.frames.length){ e.preventDefault(); fn(); }
});

/* =========================================================
   Panel: inputs y botones
   ========================================================= */
function bindNum(id, apply){
  $(id).addEventListener('input', e => {
    const v = parseFloat(e.target.value); if (!isFinite(v)) return;
    edit(t => apply(t, v));
  });
}
bindNum('inX', (t, v) => t.x = v);
bindNum('inY', (t, v) => t.y = v);
bindNum('inScale', (t, v) => t.scale = Math.max(0.01, v / 100));
bindNum('inRot', (t, v) => t.rot = v);
bindNum('rgRot', (t, v) => t.rot = v);
bindNum('rgScale', (t, v) => t.scale = Math.max(0.01, v / 100));
bindNum('rgOp', (t, v) => t.opacity = v / 100);
$('cbVisible').onchange = e => edit(t => t.visible = e.target.checked);
$('cbFlip').onchange = e => edit(t => t.flip = e.target.checked);
$('cbKey').onchange = () => toggleKey();
function toggleKey(){
  if (!S.overlay) return;
  pushUndo(true);
  T().key = !T().key;
  afterEdit(false);
}
function copyT(){ if (S.frames.length) S.clipboard = { ...T() }; }
function pasteT(){ if (S.clipboard) edit(t => Object.assign(t, S.clipboard, { key: true })); }
$('btnCopy').onclick = copyT;
$('btnPaste').onclick = pasteT;
$('btnReset').onclick = () => edit(t => Object.assign(t, defaultTransform()));
$('btn11').onclick = () => edit(t => t.scale = 1);

/* ---------- Ajuste relativo a varios frames ---------- */
function relRange(){
  const s = $('relScope').value, n = S.tr.length;
  return s === 'from' ? [S.cur, n - 1] : s === 'until' ? [0, S.cur] : [0, n - 1];
}
function applyRelative(fn){
  if (!S.overlay || !S.frames.length) return;
  pushUndo(true);
  const [a, b] = relRange();
  // Se aplica a todos los frames del rango (keyframes e interpolados) para que el resultado sea consistente
  for (let i = a; i <= b; i++) fn(S.tr[i]);
  refresh();
}
$('btnRelApply').onclick = () => {
  const dx = parseFloat($('relX').value) || 0, dy = parseFloat($('relY').value) || 0;
  const dr = parseFloat($('relRot').value) || 0, sc = (parseFloat($('relScale').value) || 100) / 100;
  applyRelative(t => {
    t.x = round(t.x + dx); t.y = round(t.y + dy);
    t.rot = round(t.rot + dr); t.scale = round(Math.max(0.01, t.scale * sc), 4);
  });
  $('relX').value = 0; $('relY').value = 0; $('relRot').value = 0; $('relScale').value = 100;
};
$('btnRelFlip').onclick = () => {
  const mirror = $('relMirrorRot').checked;
  applyRelative(t => { t.flip = !t.flip; if (mirror) t.rot = round(-t.rot); });
};
$('btnAll').onclick = () => {
  if (!S.overlay) return; pushUndo(true);
  const src = { ...T() };
  S.tr = S.tr.map((_, i) => ({ ...src, key: i === S.cur }));
  refresh();
};
$('btnNext').onclick = () => {
  if (!S.overlay) return; pushUndo(true);
  const src = { ...T() };
  for (let i = S.cur + 1; i < S.tr.length; i++) S.tr[i] = { ...src, key: false };
  T().key = true;
  // si hay keyframes después, se respetan sólo si auto-interp está apagado; aquí los quitamos para que el valor se mantenga
  refresh();
};
$('btnUndo').onclick = undo; $('btnRedo').onclick = redo;
$('btnInterp').onclick = () => { pushUndo(true); interpolate(); refresh(); };
$('btnClearKeys').onclick = () => { pushUndo(true); S.tr.forEach(t => t.key = false); T().key = true; refresh(); };
$('easeSel').onchange = () => { if ($('cbAuto').checked){ pushUndo(true); interpolate(); refresh(); } };
$('cbAuto').onchange = e => { if (e.target.checked){ pushUndo(true); interpolate(); refresh(); } };
$('cbOnion').onchange = render; $('cbHandles').onchange = render;
$('cbSmooth').onchange = () => { render(); updateAllThumbs(); };
$('inDelay').addEventListener('change', e => {
  const v = Math.max(10, parseInt(e.target.value) || 100);
  S.frames[S.cur].delay = Math.round(v / 10) * 10; syncPanel(); drawThumb(S.cur); autosave();
});
$('btnPrev').onclick = () => gotoFrame(S.cur - 1);
$('btnNextF').onclick = () => gotoFrame(S.cur + 1);
$('btnPlay').onclick = () => S.frames.length && play();
$('frameSlider').oninput = e => gotoFrame(+e.target.value);
$('zoomSel').onchange = e => {
  if (e.target.value === 'fit') S.fit = true; else { S.fit = false; S.zoom = +e.target.value; }
  render();
};
new ResizeObserver(() => { if (S.fit) render(); }).observe($('stageWrap'));

/* =========================================================
   Carga de archivos
   ========================================================= */
$('btnGif').onclick = () => $('fileGif').click();
let pickTarget = 'over';
function pickImage(key){ pickTarget = key; $('fileOverlay').click(); }
$('btnOverlay').onclick = () => pickImage('over');
$('btnUnder').onclick = () => pickImage('under');
$('btnLoadProj').onclick = () => $('fileProj').click();
$('fileGif').onchange = e => { const f = e.target.files[0]; if (f) loadGif(f); e.target.value = ''; };
$('fileOverlay').onchange = e => { const f = e.target.files[0]; if (f) loadOverlay(f, pickTarget); e.target.value = ''; };
$('fileProj').onchange = e => { const f = e.target.files[0]; if (f) loadProject(f); e.target.value = ''; };

async function loadGif(file){
  try {
    const g = decodeGif(await file.arrayBuffer());
    play(false);
    S.w = g.width; S.h = g.height; S.frames = g.frames; S.cur = 0;
    S.name = file.name.replace(/\.gif$/i, '');
    for (const key of LAYER_ORDER){
      L[key].tr = S.frames.map(() => defaultTransform(L[key]));
      L[key].tr[0].key = true;
    }
    S.undo = []; S.redo = [];
    $('zoomSel').value = 'fit'; S.fit = true;
    $('cbTransp').checked = gifHasTransparency();
    enableUI(); buildTimeline(); refresh();
    tryRestore();
  } catch (err){ alert('No se pudo leer el GIF: ' + err.message); console.error(err); }
}
function loadOverlay(file, key = active){
  const fr = new FileReader();
  fr.onload = () => loadOverlaySrc(fr.result, file.name, false, key);
  fr.readAsDataURL(file);
}
function loadOverlaySrc(src, name, keepTransforms, key = active){
  const img = new Image();
  img.onload = () => {
    const layer = L[key], hadOverlay = !!layer.overlay;
    layer.overlay = { img, w: img.naturalWidth, h: img.naturalHeight, name, src };
    layer.hidden = false;
    // primera imagen de la capa: ajusta la escala inicial si no se ha editado nada
    if (!keepTransforms && !hadOverlay && S.frames.length && layer.tr.filter(t => t.key).length <= 1){
      layer.tr = S.frames.map(() => defaultTransform(layer)); layer.tr[0].key = true;
    }
    if (!keepTransforms) active = key;
    enableUI(); refresh(); autosave();
  };
  img.onerror = () => alert('No se pudo cargar la imagen');
  img.src = src;
}

/* ---------- Autoguardado en el navegador ---------- */
const autoKey = () => `gif-overlay-editor:${S.name}:${S.w}x${S.h}:${S.frames.length}`;
let autoTimer = null;
function autosave(){
  if (!S.frames.length) return;
  clearTimeout(autoTimer);
  autoTimer = setTimeout(() => {
    const layers = {};
    for (const k of LAYER_ORDER){
      const o = L[k].overlay;
      layers[k] = { transforms: L[k].tr, hidden: L[k].hidden, image: o ? { name: o.name, src: o.src } : null };
    }
    const data = { version: 2, layers, delays: S.frames.map(f => f.delay), smooth: $('cbSmooth').checked, savedAt: Date.now() };
    try { localStorage.setItem(autoKey(), JSON.stringify(data)); }
    catch { try { for (const k of LAYER_ORDER) layers[k].image = null; localStorage.setItem(autoKey(), JSON.stringify(data)); } catch {} }
  }, 400);
}
// Convierte un guardado/proyecto antiguo (una sola capa) al formato de capas
function normalizeLayers(data){
  if (data.layers) return data.layers;
  if (Array.isArray(data.transforms))
    return { over: { transforms: data.transforms, image: data.overlay?.src ? data.overlay : null } };
  return null;
}
function applyLayers(layers, withImages){
  for (const k of LAYER_ORDER){
    const d = layers[k]; if (!d) continue;
    if (Array.isArray(d.transforms))
      d.transforms.forEach((t, i) => { if (L[k].tr[i]) L[k].tr[i] = { ...defaultTransform(L[k]), ...t }; });
    if ('hidden' in d) L[k].hidden = !!d.hidden;
    if (withImages && d.image?.src) loadOverlaySrc(d.image.src, d.image.name, true, k);
  }
}
function tryRestore(){
  let data = null;
  try { data = JSON.parse(localStorage.getItem(autoKey())); } catch {}
  const layers = data && normalizeLayers(data);
  if (!layers) return;
  const len = (layers.over?.transforms || layers.under?.transforms || []).length;
  if (len !== S.frames.length) return;
  const when = new Date(data.savedAt).toLocaleString();
  if (!confirm(`Hay una edición guardada de este GIF (${when}).\n¿Quieres recuperarla?`)) return;
  applyLayers(layers, true);
  (data.delays || []).forEach((d, i) => { if (S.frames[i]) S.frames[i].delay = d; });
  $('cbSmooth').checked = !!data.smooth;
  refresh();
}
function gifHasTransparency(){
  const d = S.frames[0].canvas.getContext('2d').getImageData(0, 0, S.w, S.h).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return true;
  return false;
}

/* ---------- Drag & drop ---------- */
const wrap = $('stageWrap');
['dragenter', 'dragover'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); wrap.classList.add('dragover'); }));
['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); if (ev === 'drop' || !e.relatedTarget) wrap.classList.remove('dragover'); }));
document.addEventListener('drop', e => {
  const files = [...(e.dataTransfer?.files || [])];
  for (const f of files){
    if (f.name.endsWith('.json')) { loadProject(f); continue; }
    if (!f.type.startsWith('image/')) continue;
    if (f.type === 'image/gif' && (!S.frames.length || (files.length > 1 && f === files[0]))) loadGif(f);
    else if (f.type === 'image/gif' && S.frames.length && !confirm(`¿Usar este GIF como imagen de la capa "${LAYER_NAME[active]}"?\n(Cancelar = reemplazar el GIF base)`)) loadGif(f);
    else loadOverlay(f, active);
  }
});

/* ---------- Proyecto ---------- */
function download(blob, name){
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('btnSaveProj').onclick = () => {
  // Incluye las imágenes (como data URL) para que el proyecto se pueda abrir completo
  const layers = {};
  for (const k of LAYER_ORDER){
    const o = L[k].overlay;
    layers[k] = { transforms: L[k].tr, hidden: L[k].hidden, image: o ? { name: o.name, w: o.w, h: o.h, src: o.src } : null };
  }
  const data = { app: 'gif-overlay-editor', version: 2, width: S.w, height: S.h,
    delays: S.frames.map(f => f.delay), layers };
  download(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), `${S.name}-proyecto.json`);
};
async function loadProject(file){
  try {
    const data = JSON.parse(await file.text());
    if (!S.frames.length) throw new Error('Carga primero el GIF');
    let layers = normalizeLayers(data);
    if (!layers) throw new Error('Formato no reconocido');
    // Proyecto antiguo de una sola capa: se aplica a la capa activa
    if (!data.layers && active !== 'over'){ layers = { [active]: layers.over }; }
    pushUndo(true);
    const len = Math.max(...Object.values(layers).map(l => l?.transforms?.length || 0));
    if (len !== S.frames.length)
      alert(`El proyecto tiene ${len} frames y el GIF ${S.frames.length}. Se aplicarán los que coincidan.`);
    applyLayers(layers, true);
    (data.delays || []).forEach((d, i) => { if (S.frames[i]) S.frames[i].delay = d; });
    refresh();
  } catch (err){ alert('No se pudo cargar el proyecto: ' + err.message); }
}

function renderFrameForExport(i, keepTransp, bg){
  const c = document.createElement('canvas'); c.width = S.w; c.height = S.h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!keepTransp){ ctx.fillStyle = bg; ctx.fillRect(0, 0, S.w, S.h); }
  drawComposite(ctx, i, 1);
  return ctx.getImageData(0, 0, S.w, S.h).data;
}
$('btnExport').onclick = async () => {
  play(false);
  const box = $('progress'), bar = $('progressBar'), txt = $('progressTxt');
  box.style.display = 'flex'; bar.style.width = '0'; txt.textContent = 'Codificando GIF…';
  try {
    const keep = $('cbTransp').checked, bg = $('inBg').value;
    const frames = S.frames.map((f, i) => ({ data: renderFrameForExport(i, keep, bg), delay: f.delay }));
    const { bytes, lossy } = await encodeGif(S.w, S.h, frames, keep, p => { bar.style.width = (p * 100).toFixed(1) + '%'; });
    box.style.display = 'none';
    download(new Blob([bytes], { type: 'image/gif' }), `${S.name}-editado.gif`);
    if (lossy) alert('Aviso: algún frame tenía más de 256 colores y se redujo su paleta (los GIF no admiten más). Desactiva "Suavizar overlay" o baja la opacidad parcial para mantener colores exactos.');
  } catch (err){
    box.style.display = 'none'; alert('Error al exportar: ' + err.message); console.error(err);
  }
};

enableUI();
