// Carga y valida el banco de preguntas.
//
// - data/banco.dat: el banco "secreto" (JSON comprimido y codificado, para que no se lea por accidente).
// - data/*.json: preguntas en claro (útil para preguntas de prueba).
//
// Formato de cada pregunta:
// {
//   "id": "anime-001",
//   "categoria": "anime" | "videojuegos" | "series" | "peliculas" | ...,
//   "tipo": "texto" | "imagen" | "audio",
//   "enunciado": "¿De qué anime es este opening?",
//   "imagen": "/media/img/archivo.jpg",                    (solo tipo imagen)
//   "audio": { "spotify": "spotify:track:ID", "inicioMs": 30000, "duracionMs": 15000 }
//         o  { "buscar": "track:\"Tank!\" artist:Seatbelts", "inicioMs": 0, "duracionMs": 15000 }  (se busca en Spotify)
//         o  { "archivo": "/media/audio/archivo.mp3", "inicioMs": 0, "duracionMs": 15000 },
//   "opciones": ["A", "B", "C", "D"],
//   "correcta": 0,                                          (índice dentro de opciones)
//   "solucion": "Texto extra que se enseña al revelar",    (opcional)
//   "dificultad": 1 | 2 | 3                                 (opcional)
// }

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const DIR = path.join(__dirname, '..', 'data');

function decodificarBanco(texto) {
  return JSON.parse(zlib.gunzipSync(Buffer.from(texto.trim(), 'base64')).toString('utf8'));
}

function codificarBanco(preguntas) {
  return zlib.gzipSync(Buffer.from(JSON.stringify(preguntas), 'utf8')).toString('base64');
}

function valida(p) {
  if (!p || typeof p !== 'object') return 'no es un objeto';
  if (!['texto', 'imagen', 'audio'].includes(p.tipo)) return 'tipo desconocido';
  if (!p.enunciado) return 'sin enunciado';
  if (!Array.isArray(p.opciones) || p.opciones.length < 2 || p.opciones.length > 4) return 'necesita 2 a 4 opciones';
  if (!Number.isInteger(p.correcta) || p.correcta < 0 || p.correcta >= p.opciones.length) return 'índice correcto inválido';
  if (p.tipo === 'imagen' && !p.imagen) return 'falta la imagen';
  if (p.tipo === 'audio' && !(p.audio && (p.audio.spotify || p.audio.buscar || p.audio.archivo))) return 'falta el audio';
  return null;
}

function cargarPreguntas() {
  const todas = [];
  if (!fs.existsSync(DIR)) return todas;
  const archivos = fs.readdirSync(DIR).sort();
  // Las preguntas de prueba solo se usan mientras no exista el banco de verdad.
  const hayBanco = archivos.some((a) => a.endsWith('.dat'));
  for (const archivo of archivos) {
    if (hayBanco && archivo === 'prueba.json') continue;
    const ruta = path.join(DIR, archivo);
    try {
      let lista = null;
      if (archivo.endsWith('.dat')) lista = decodificarBanco(fs.readFileSync(ruta, 'utf8'));
      else if (archivo.endsWith('.json')) lista = JSON.parse(fs.readFileSync(ruta, 'utf8'));
      if (!lista) continue;
      let malas = 0;
      for (const p of lista) {
        if (valida(p)) {
          malas++;
          continue;
        }
        todas.push({ categoria: 'variado', ...p, id: p.id || `${archivo}-${todas.length}` });
      }
      if (malas) console.warn(`  Aviso: ${malas} preguntas no válidas en ${archivo}`);
    } catch (e) {
      console.warn(`  Aviso: no se pudo leer ${archivo}: ${e.message}`);
    }
  }
  // Sin duplicados por id.
  const vistos = new Set();
  return todas.filter((p) => (vistos.has(p.id) ? false : vistos.add(p.id)));
}

module.exports = { cargarPreguntas, codificarBanco, decodificarBanco, valida };
