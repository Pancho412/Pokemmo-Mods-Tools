'use strict';
/* =========================================================
   Decodificador GIF (con disposal, transparencia, entrelazado)
   ========================================================= */
function lzwDecode(minCodeSize, data, pixelCount){
  const out = new Uint8Array(pixelCount);
  const clear = 1 << minCodeSize, eoi = clear + 1;
  const prefix = new Uint16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
  for (let i = 0; i < clear; i++) suffix[i] = i;
  let codeSize = minCodeSize + 1, mask = (1 << codeSize) - 1, next = eoi + 1;
  let datum = 0, bits = 0, pos = 0, op = 0, old = -1, first = 0;
  while (op < pixelCount){
    while (bits < codeSize){
      if (pos >= data.length) return out;
      datum |= data[pos++] << bits; bits += 8;
    }
    let code = datum & mask; datum >>>= codeSize; bits -= codeSize;
    if (code === clear){ codeSize = minCodeSize + 1; mask = (1 << codeSize) - 1; next = eoi + 1; old = -1; continue; }
    if (code === eoi) break;
    if (old === -1){ out[op++] = suffix[code]; old = code; first = code; continue; }
    const inCode = code; let sp = 0;
    if (code >= next){ stack[sp++] = first; code = old; }
    while (code >= clear){ stack[sp++] = suffix[code]; code = prefix[code]; }
    first = suffix[code]; stack[sp++] = first;
    if (next < 4096){
      prefix[next] = old; suffix[next] = first; next++;
      if (next === (1 << codeSize) && codeSize < 12){ codeSize++; mask = (1 << codeSize) - 1; }
    }
    old = inCode;
    while (sp > 0 && op < pixelCount) out[op++] = stack[--sp];
  }
  return out;
}
function deinterlace(px, w, h){
  const out = new Uint8Array(px.length); let r = 0;
  for (const [s, st] of [[0,8],[4,8],[2,4],[1,2]])
    for (let y = s; y < h; y += st){ out.set(px.subarray(r*w, (r+1)*w), y*w); r++; }
  return out;
}
function decodeGif(buf){
  const d = new Uint8Array(buf); let p = 0;
  const sig = String.fromCharCode(...d.subarray(0, 6));
  if (!/^GIF8[79]a$/.test(sig)) throw new Error('El archivo no es un GIF válido');
  p = 6;
  const W = d[p] | d[p+1] << 8, H = d[p+2] | d[p+3] << 8, packed = d[p+4]; p += 7;
  let gct = null;
  if (packed & 0x80){ const size = 3 * (1 << ((packed & 7) + 1)); gct = d.subarray(p, p + size); p += size; }
  const comp = document.createElement('canvas'); comp.width = W; comp.height = H;
  const cctx = comp.getContext('2d', { willReadFrequently: true });
  const frames = [];
  let gce = { disposal: 0, delay: 0, trans: -1 };
  const readSub = () => {
    const chunks = []; let total = 0;
    while (p < d.length){ const len = d[p++]; if (!len) break; chunks.push(d.subarray(p, p + len)); total += len; p += len; }
    const out = new Uint8Array(total); let o = 0;
    for (const c of chunks){ out.set(c, o); o += c.length; }
    return out;
  };
  while (p < d.length){
    const b = d[p++];
    if (b === 0x3B) break;
    if (b === 0x21){
      const label = d[p++]; const data = readSub();
      if (label === 0xF9 && data.length >= 4){
        gce = { disposal: (data[0] >> 2) & 7, delay: (data[1] | data[2] << 8) * 10, trans: (data[0] & 1) ? data[3] : -1 };
      }
      continue;
    }
    if (b === 0x2C){
      const fx = d[p] | d[p+1] << 8, fy = d[p+2] | d[p+3] << 8, fw = d[p+4] | d[p+5] << 8, fh = d[p+6] | d[p+7] << 8, pk = d[p+8]; p += 9;
      let ct = gct;
      if (pk & 0x80){ const size = 3 * (1 << ((pk & 7) + 1)); ct = d.subarray(p, p + size); p += size; }
      const minCode = d[p++]; const data = readSub();
      let px = lzwDecode(minCode, data, fw * fh);
      if (pk & 0x40) px = deinterlace(px, fw, fh);
      const saved = gce.disposal === 3 ? cctx.getImageData(0, 0, W, H) : null;
      if (fw > 0 && fh > 0 && ct){
        const img = cctx.getImageData(fx, fy, fw, fh), id = img.data;
        for (let i = 0, n = fw * fh; i < n; i++){
          const ci = px[i]; if (ci === gce.trans) continue;
          const c = ci * 3; if (c + 2 >= ct.length) continue;
          const o = i * 4; id[o] = ct[c]; id[o+1] = ct[c+1]; id[o+2] = ct[c+2]; id[o+3] = 255;
        }
        cctx.putImageData(img, fx, fy);
      }
      const fc = document.createElement('canvas'); fc.width = W; fc.height = H;
      fc.getContext('2d').drawImage(comp, 0, 0);
      frames.push({ canvas: fc, delay: gce.delay < 20 ? 100 : gce.delay });
      if (gce.disposal === 2) cctx.clearRect(fx, fy, fw, fh);
      else if (gce.disposal === 3 && saved) cctx.putImageData(saved, 0, 0);
      gce = { disposal: 0, delay: 0, trans: -1 };
      continue;
    }
    break; // bloque desconocido: fin
  }
  if (!frames.length) throw new Error('El GIF no contiene frames');
  return { width: W, height: H, frames };
}
