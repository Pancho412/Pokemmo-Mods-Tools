'use strict';
/* =========================================================
   Escritor ZIP mínimo (el .mod es un ZIP).
   Comprime con deflate (CompressionStream) y, si el navegador no lo soporta,
   guarda sin comprimir. Las entradas se escriben en el orden dado.
   ========================================================= */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++){
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes){
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

async function deflateRaw(bytes){
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch { return null; }
}

function dosDateTime(d){
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

/**
 * entries: [{ name: 'carpeta/' }  (carpeta)  |  { name: 'a.txt', data: Uint8Array | string }]
 * Devuelve un Blob con el ZIP.
 */
async function createZip(entries){
  const enc = new TextEncoder();
  const { time, date } = dosDateTime(new Date());
  const chunks = [], central = [];
  let offset = 0;

  for (const e of entries){
    const isDir = e.name.endsWith('/');
    const nameBytes = enc.encode(e.name);
    const raw = isDir ? new Uint8Array(0) : (typeof e.data === 'string' ? enc.encode(e.data) : e.data);
    const crc = isDir ? 0 : crc32(raw);
    let method = 0, payload = raw;
    if (!isDir && raw.length){
      const def = await deflateRaw(raw);
      if (def && def.length < raw.length){ method = 8; payload = def; }
    }
    const flags = /[^\x00-\x7f]/.test(e.name) ? 0x0800 : 0; // UTF-8 si hace falta

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);            // versión necesaria
    local.setUint16(6, flags, true);
    local.setUint16(8, method, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, payload.length, true);
    local.setUint32(22, raw.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, payload);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 0x031E, true);           // creado en Unix, versión 3.0 (igual que el original)
    cd.setUint16(6, 20, true);
    cd.setUint16(8, flags, true);
    cd.setUint16(10, method, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, payload.length, true);
    cd.setUint32(24, raw.length, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint16(30, 0, true); cd.setUint16(32, 0, true); cd.setUint16(34, 0, true); cd.setUint16(36, 0, true);
    // permisos: carpeta drwxrwxrwx / archivo -rw-rw-rw-
    cd.setUint32(38, isDir ? ((0o40777 << 16) | 0x10) >>> 0 : (0o100666 << 16) >>> 0, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), nameBytes);

    offset += 30 + nameBytes.length + payload.length;
  }

  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}
