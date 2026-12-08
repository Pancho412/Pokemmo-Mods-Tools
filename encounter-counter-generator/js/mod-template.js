'use strict';
/* =========================================================
   Plantillas del mod, copiadas byte a byte de "Jabubu Encounter.mod".
   Lo único que cambia es el nombre interno de la imagen (antes "jabubu")
   y el nombre del mod en info.xml.
   Ojo: info.xml usa saltos de línea LF y encounter.xml usa CRLF, igual que el original.
   ========================================================= */

const xmlAttr = s => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function infoXml(modName){
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '',
    `<resource name="${xmlAttr(modName)}" version="1" description="Jaburrita" author="Pancho" weblink="https://forums.pokemmo.com/index.php?/topic/182105-goldfeather-theme/">`,
    '    <theme_extensions theme_extension_revision="1">',
    '        <theme_extension path="addon/encounter.xml" name="Encounter Addon" is_mobile="false"/>',
    '    </theme_extensions>',
    '</resource>',
  ].join('\n');
}

function encounterXml(id){
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<themes>',
    `    <images file="${id}.png" filter="nearest">`,
    `        <composed name="${id}" inset="0,-5,0,-5">`,
    '          <area xywh="0,0,210,38" splity="T37,B0"/>',
    '          <area xywh="0,38,210,37"  inset="37,0,121,0"/>',
    '          <area xywh="0,75,210,37"  inset="74,0,84,0"/>',
    '          <area xywh="0,112,210,37" inset="111,0,47,0"/>',
    '          <area xywh="0,149,210,37" inset="148,0,10,0"/>',
    '          <area xywh="0,186,210,10" inset="185,0,0,0"/>',
    '        </composed>',
    '    </images>',
    '',
    '  <theme name="hud-encounters" ref="-defaults" allowWildcard="true">',
    '\t\t<param name="background"><image>none</image></param>',
    `\t\t<param name="panelFill"><image>${id}</image></param>`,
    '\t\t<param name="panelEdge"><image>none</image></param>',
    '\t\t<param name="panelFillTint"><color>#FFFFFFFF</color></param>',
    '\t\t<param name="panelEdgeTint"><color>#00000000</color></param>',
    '\t</theme>',
    '</themes>',
  ].join('\r\n');
}

/* Nombre interno seguro para TWL: minúsculas, sin acentos, solo a-z 0-9 y guion bajo.
   "Prueba 123" -> "prueba_123", "Señal Ñandú!" -> "senal_nandu" */
function normalizeId(name){
  const id = String(name)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return id || 'contador';
}

/* Nombre de archivo válido en Windows (se permiten espacios y mayúsculas) */
function safeFileName(name){
  return String(name).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
}
