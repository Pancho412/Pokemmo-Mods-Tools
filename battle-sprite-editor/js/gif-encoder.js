'use strict';
/* =========================================================
   Codificador GIF propio (sin pérdida si el frame tiene ≤256 colores)
   ========================================================= */
class ByteOut {
  constructor(){ this.buf = new Uint8Array(1 << 16); this.len = 0; }
  byte(b){ if (this.len >= this.buf.length){ const n = new Uint8Array(this.buf.length * 2); n.set(this.buf); this.buf = n; } this.buf[this.len++] = b; }
  word(w){ this.byte(w & 255); this.byte((w >> 8) & 255); }
  bytes(a){ for (let i = 0; i < a.length; i++) this.byte(a[i]); }
  str(s){ for (const c of s) this.byte(c.charCodeAt(0)); }
  result(){ return this.buf.subarray(0, this.len); }
}
function lzwEncode(minCode, idx, out){
  out.byte(minCode);
  const clear = 1 << minCode, eoi = clear + 1;
  let codeSize = minCode + 1, next = eoi + 1;
  const dict = new Map();
  const block = new Uint8Array(255); let bl = 0, acc = 0, nbits = 0;
  const flushByte = b => { block[bl++] = b; if (bl === 255){ out.byte(255); out.bytes(block); bl = 0; } };
  const write = code => { acc |= code << nbits; nbits += codeSize; while (nbits >= 8){ flushByte(acc & 255); acc >>>= 8; nbits -= 8; } };
  write(clear);
  let prefix = idx[0];
  for (let i = 1; i < idx.length; i++){
    const k = idx[i], key = prefix * 256 + k, v = dict.get(key);
    if (v !== undefined){ prefix = v; continue; }
    write(prefix);
    if (next < 4096){ dict.set(key, next++); if (next > (1 << codeSize) && codeSize < 12) codeSize++; }
    else { write(clear); dict.clear(); codeSize = minCode + 1; next = eoi + 1; }
    prefix = k;
  }
  write(prefix); write(eoi);
  if (nbits > 0) flushByte(acc & 255);
  if (bl > 0){ out.byte(bl); out.bytes(block.subarray(0, bl)); }
  out.byte(0);
}
// Convierte RGBA → índices + paleta. Exacto si hay ≤256 colores; si no, reduce colores.
function indexFrame(d, allowTransp){
  const n = d.length / 4, idx = new Uint8Array(n);
  let hasT = false;
  if (allowTransp) for (let i = 3; i < d.length; i += 4) if (d[i] < 128){ hasT = true; break; }
  const pal = hasT ? [0] : [], map = new Map();
  let overflow = false;
  for (let i = 0, p = 0; i < n; i++, p += 4){
    if (hasT && d[p+3] < 128){ idx[i] = 0; continue; }
    const c = (d[p] << 16) | (d[p+1] << 8) | d[p+2];
    let k = map.get(c);
    if (k === undefined){
      if (pal.length >= 256){ overflow = true; break; }
      k = pal.length; map.set(c, k); pal.push(c);
    }
    idx[i] = k;
  }
  if (!overflow) return { idx, pal, trans: hasT ? 0 : -1, lossy: false };
  // > 256 colores: histograma 5 bits/canal, los colores más frecuentes, y mapeo al más cercano
  const cnt = new Uint32Array(32768), sr = new Float64Array(32768), sg = new Float64Array(32768), sb = new Float64Array(32768);
  for (let p = 0; p < d.length; p += 4){
    if (hasT && d[p+3] < 128) continue;
    const k = ((d[p] >> 3) << 10) | ((d[p+1] >> 3) << 5) | (d[p+2] >> 3);
    cnt[k]++; sr[k] += d[p]; sg[k] += d[p+1]; sb[k] += d[p+2];
  }
  const buckets = [];
  for (let k = 0; k < 32768; k++) if (cnt[k]) buckets.push(k);
  buckets.sort((a, b) => cnt[b] - cnt[a]);
  const pal2 = hasT ? [0] : [];
  for (const k of buckets.slice(0, 256 - pal2.length))
    pal2.push((Math.round(sr[k] / cnt[k]) << 16) | (Math.round(sg[k] / cnt[k]) << 8) | Math.round(sb[k] / cnt[k]));
  const cache = new Int16Array(32768).fill(-1), start = hasT ? 1 : 0;
  for (let i = 0, p = 0; i < n; i++, p += 4){
    if (hasT && d[p+3] < 128){ idx[i] = 0; continue; }
    const k = ((d[p] >> 3) << 10) | ((d[p+1] >> 3) << 5) | (d[p+2] >> 3);
    if (cache[k] < 0){
      let best = start, bd = Infinity;
      for (let j = start; j < pal2.length; j++){
        const c = pal2[j], dr = (c >> 16) - d[p], dg = ((c >> 8) & 255) - d[p+1], db = (c & 255) - d[p+2];
        const dd = dr * dr * 2 + dg * dg * 4 + db * db * 3;
        if (dd < bd){ bd = dd; best = j; }
      }
      cache[k] = best;
    }
    idx[i] = cache[k];
  }
  return { idx, pal: pal2, trans: hasT ? 0 : -1, lossy: true };
}
async function encodeGif(W, H, frames, keepTransp, onProgress){
  const out = new ByteOut();
  out.str('GIF89a'); out.word(W); out.word(H); out.byte(0x70); out.byte(0); out.byte(0);
  out.byte(0x21); out.byte(0xFF); out.byte(11); out.str('NETSCAPE2.0'); out.byte(3); out.byte(1); out.word(0); out.byte(0);
  let lossy = false;
  for (let f = 0; f < frames.length; f++){
    const { data, delay } = frames[f];
    const q = indexFrame(data, keepTransp); lossy ||= q.lossy;
    let bits = 1; while ((1 << bits) < q.pal.length) bits++;
    const minCode = Math.max(2, bits);
    // Graphic Control Extension
    out.byte(0x21); out.byte(0xF9); out.byte(4);
    out.byte(((keepTransp ? 2 : 1) << 2) | (q.trans >= 0 ? 1 : 0));
    out.word(Math.round(delay / 10)); out.byte(q.trans >= 0 ? q.trans : 0); out.byte(0);
    // Image descriptor + paleta local
    out.byte(0x2C); out.word(0); out.word(0); out.word(W); out.word(H); out.byte(0x80 | (bits - 1));
    for (let i = 0; i < (1 << bits); i++){
      const c = q.pal[i] ?? 0; out.byte(c >> 16); out.byte((c >> 8) & 255); out.byte(c & 255);
    }
    lzwEncode(minCode, q.idx, out);
    onProgress?.((f + 1) / frames.length);
    if (f % 5 === 4) await new Promise(r => setTimeout(r));
  }
  out.byte(0x3B);
  return { bytes: out.result(), lossy };
}
