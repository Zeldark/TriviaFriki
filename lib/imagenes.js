// Descarga las imágenes del banco al PC (una sola vez) para no depender de internet en la fiesta.
// Los archivos se guardan con nombres sin sentido para no destripar nada si alguien abre la carpeta.
//
// Una pregunta de imagen puede indicar:
//   "imagen": "/media/img/archivo.jpg"        archivo ya incluido en el proyecto
//   "imagen": { "url": "https://..." }         descarga directa
//   "imagen": { "jikan": "Spike Spiegel" }     personaje de anime (MyAnimeList, vía Jikan)
//   "imagen": { "wiki": "Master Chief (Halo)" } imagen principal del artículo de Wikipedia en inglés

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIR = path.join(__dirname, '..', 'media', 'cache');
const INDICE = path.join(DIR, 'indice.json');
const AGENTE = 'TriviaFriki/1.0 (juego privado de fiesta)';

let indice = {};
try {
  indice = JSON.parse(fs.readFileSync(INDICE, 'utf8'));
} catch (_) {}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function guardarIndice() {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(INDICE, JSON.stringify(indice));
}

function necesitaDescarga(p) {
  return p.tipo === 'imagen' && p.imagen && typeof p.imagen === 'object';
}

// Ruta pública de la imagen, o null si todavía no está descargada.
function rutaImagen(p) {
  if (!p.imagen) return null;
  if (typeof p.imagen === 'string') return p.imagen;
  const archivo = indice[p.id];
  return archivo && fs.existsSync(path.join(DIR, archivo)) ? `/media/cache/${archivo}` : null;
}

async function json(url) {
  const r = await fetch(url, { headers: { 'User-Agent': AGENTE, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function urlDeOrigen(img) {
  if (img.url) return img.url;
  if (img.jikan) {
    const q = new URLSearchParams({ q: img.jikan, order_by: 'favorites', sort: 'desc', limit: '1' });
    const d = await json(`https://api.jikan.moe/v4/characters?${q}`);
    const imgs = d.data?.[0]?.images;
    return imgs?.webp?.image_url || imgs?.jpg?.image_url;
  }
  if (img.wiki) {
    const q = new URLSearchParams({
      action: 'query', prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '800',
      titles: img.wiki, redirects: '1', format: 'json', origin: '*',
    });
    const d = await json(`https://en.wikipedia.org/w/api.php?${q}`);
    const pagina = Object.values(d.query?.pages || {})[0];
    return pagina?.thumbnail?.source;
  }
  return null;
}

async function descargarUna(p) {
  const url = await urlDeOrigen(p.imagen);
  if (!url) throw new Error('sin imagen en el origen');
  const r = await fetch(url, { headers: { 'User-Agent': AGENTE }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const tipo = r.headers.get('content-type') || '';
  const ext = tipo.includes('png') ? 'png' : tipo.includes('webp') ? 'webp' : tipo.includes('svg') ? 'svg' : tipo.includes('gif') ? 'gif' : 'jpg';
  const archivo = `${crypto.randomBytes(6).toString('hex')}.${ext}`;
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, archivo), Buffer.from(await r.arrayBuffer()));
  if (indice[p.id]) fs.rmSync(path.join(DIR, indice[p.id]), { force: true });
  indice[p.id] = archivo;
  guardarIndice();
}

let enCurso = null;

// Descarga las que falten. Devuelve { listas, total, fallos: [ids] }.
function descargarFaltan(banco, alAvanzar) {
  if (enCurso) return enCurso;
  enCurso = (async () => {
    const todas = banco.filter(necesitaDescarga);
    const faltan = todas.filter((p) => !rutaImagen(p));
    const fallos = [];
    let hechas = 0;
    for (const p of faltan) {
      try {
        await descargarUna(p);
      } catch (e) {
        fallos.push(p.id);
      }
      alAvanzar?.(++hechas, faltan.length);
      // Jikan permite unas 60 peticiones por minuto: vamos con calma.
      await espera(p.imagen.jikan ? 1200 : 300);
    }
    return { ...resumen(banco), fallos };
  })().finally(() => {
    enCurso = null;
  });
  return enCurso;
}

function resumen(banco) {
  const todas = banco.filter((p) => p.tipo === 'imagen');
  return { listas: todas.filter((p) => rutaImagen(p)).length, total: todas.length, descargando: !!enCurso };
}

module.exports = { rutaImagen, descargarFaltan, resumen };
