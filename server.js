// TriviaFriki: servidor del juego.
// El PC que lo ejecuta es la pantalla principal (http://127.0.0.1:3000/host)
// y los móviles se conectan por la wifi escaneando el QR.

const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { cargarPreguntas } = require('./lib/preguntas');
const imagenes = require('./lib/imagenes');

const PORT = Number(process.env.PORT) || 3000;
// Por seguridad, solo el propio PC puede ser presentador (nadie desde el móvil).
const HOST_DESDE_CUALQUIER_SITIO = process.env.HOST_ANYWHERE === '1';

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Spotify solo acepta 127.0.0.1 (no "localhost") como dirección de vuelta, así que usamos siempre esa.
app.use((req, res, next) => {
  if (req.hostname === 'localhost' && (req.path === '/host' || req.path === '/callback')) {
    return res.redirect(`http://127.0.0.1:${PORT}${req.originalUrl}`);
  }
  next();
});
app.use(express.static(path.join(__dirname, 'public')));
app.use('/media', express.static(path.join(__dirname, 'media')));
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'play.html')));
app.get('/host', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'host.html')));
app.get('/callback', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'callback.html')));
app.get('/config', (_req, res) => res.json(leerConfig()));

// ---------- Configuración (config.json) ----------

const RUTA_CONFIG = path.join(__dirname, 'config.json');
function leerConfig() {
  try {
    return JSON.parse(require('fs').readFileSync(RUTA_CONFIG, 'utf8'));
  } catch (_) {
    return {};
  }
}
function guardarConfig(cambios) {
  const cfg = { ...leerConfig(), ...cambios };
  require('fs').writeFileSync(RUTA_CONFIG, JSON.stringify(cfg, null, 2) + '\n');
  return cfg;
}

// ---------- Red local y QR ----------

function ipsLocales() {
  const ips = [];
  for (const [nombre, lista] of Object.entries(os.networkInterfaces())) {
    for (const i of lista || []) {
      if (i.family === 'IPv4' && !i.internal) ips.push({ nombre, ip: i.address });
    }
  }
  // Las redes domésticas típicas primero.
  const prioridad = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3);
  // Primero la wifi o el cable de verdad (en0 en Mac, Wi-Fi/Ethernet en Windows); al final puentes, VPN y máquinas virtuales.
  const tipo = (n) => (/^(bridge|utun|vmnet|vboxnet|docker|veth|zt|tailscale|awdl|llw)/i.test(n) || /virtual|vpn|vethernet/i.test(n) ? 1 : 0);
  return ips.sort((a, b) => tipo(a.nombre) - tipo(b.nombre) || prioridad(a.ip) - prioridad(b.ip));
}

let ipElegida = null;

async function datosConexion() {
  const ips = ipsLocales();
  if (!ipElegida || !ips.some((x) => x.ip === ipElegida)) ipElegida = ips[0]?.ip || 'localhost';
  const url = process.env.PUBLIC_URL || `http://${ipElegida}:${PORT}/`;
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 600 });
  return { url, qr, ips, ipElegida };
}

// ---------- Estado del juego ----------

const COLORES = 4;
const audioFallido = new Set(); // canciones que fallaron al sonar durante la partida: no vuelven a salir
let audioNoDisponible = new Set(); // resultado de la última revisión de Spotify en la sala (se sustituye en cada revisión)
const jugadores = new Map(); // id -> { id, nombre, puntos, conectado, socketId, ultimo }
let banco = [];

const juego = {
  fase: 'sala', // sala | ronda | preparados | pregunta | revelar | ranking | final
  ajustes: { numPreguntas: 15, tiempo: 20, categorias: [], tipos: [], dificultades: [], rondas: false, finalDoble: true },
  rondas: [], // [{ nombre, clave, desde, hasta, doble }]
  pausa: null, // { desde, restante }
  preguntas: [],
  indice: -1,
  actual: null, // { p, opciones, correcta, inicio, fin, respuestas: Map }
  temporizador: null,
};

const AVATARES = ['friki', 'glitch', 'bip', 'pixi', 'chispa', 'bit', 'boobit', 'profesor', 'kubi', 'niko', 'popi', 'vinyl', 'pagix', 'clap', 'zeta'];

function barajar(lista) {
  const a = [...lista];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function resumenBanco() {
  const porCategoria = {};
  const porTipo = {};
  const porDificultad = {};
  const combos = {};
  for (const p of banco) {
    const k = `${p.tipo}|${p.categoria}|${p.dificultad || 2}`;
    combos[k] = (combos[k] || 0) + 1;
    porDificultad[p.dificultad || 2] = (porDificultad[p.dificultad || 2] || 0) + 1;
    porCategoria[p.categoria] = (porCategoria[p.categoria] || 0) + 1;
    porTipo[p.tipo] = (porTipo[p.tipo] || 0) + 1;
  }
  return { total: banco.length, porCategoria, porTipo, porDificultad, combos, imagenes: { ...imagenes.resumen(banco), progreso: progresoImagenes } };
}

function ranking() {
  return [...jugadores.values()]
    .sort((a, b) => b.puntos - a.puntos || a.nombre.localeCompare(b.nombre))
    .map((j, i) => ({ id: j.id, nombre: j.nombre, avatar: j.avatar, puntos: j.puntos, ultimo: j.ultimo, conectado: j.conectado, posicion: i + 1 }));
}

function limpiarTemporizador() {
  if (juego.temporizador) clearTimeout(juego.temporizador);
  juego.temporizador = null;
}

// Historial de preguntas ya jugadas, guardado en disco para que sobreviva a reinicios:
// salen primero las que nunca han salido y, después, las que salieron hace más partidas.
const RUTA_HISTORIAL = path.join(__dirname, 'historial.json');
let historial = { partida: 0, usadas: {} };
try { historial = JSON.parse(fs.readFileSync(RUTA_HISTORIAL, 'utf8')); } catch {}
function guardarHistorial() {
  try { fs.writeFileSync(RUTA_HISTORIAL, JSON.stringify(historial)); } catch {}
}
function marcarUsadas(preguntas) {
  for (const p of preguntas) historial.usadas[p.id] = historial.partida;
  guardarHistorial();
}
function menosUsadasPrimero(lista) {
  const u = (p) => historial.usadas[p.id] ?? -1;
  return barajar(lista).sort((a, b) => u(a) - u(b));
}

// Reparte la partida a partes iguales entre los tipos disponibles (texto, imagen, audio),
// para que no salgan casi todas de texto solo porque hay más en el banco.
// Estilo de una pregunta de imagen: escena/captura, personaje o actor.
function estiloImagen(p) {
  if (p.estilo) return p.estilo;
  if (/actor|actriz/i.test(p.enunciado)) return 'actor';
  if (/personaje/i.test(p.enunciado)) return 'personaje';
  return 'escena';
}

// Las de imagen se piden en este orden, para que haya popurrí y pocos actores (1 de cada 4 como mucho).
const TURNO_IMAGEN = ['escena', 'personaje', 'escena', 'actor'];
function ordenarImagenes(lista) {
  const por = {};
  for (const p of lista) (por[estiloImagen(p)] ||= []).push(p);
  const out = [];
  for (let i = 0; out.length < lista.length; i++) {
    const turno = TURNO_IMAGEN[i % TURNO_IMAGEN.length];
    const l = por[turno]?.length ? por[turno] : Object.values(por).find((x) => x.length && x !== por.actor) || por.actor;
    if (!l?.length) break;
    out.push(l.shift());
  }
  return out;
}

// Evita dos preguntas seguidas del mismo estilo de imagen (p. ej., dos actores).
function separarParecidas(lista) {
  const clave = (p) => (p.tipo === 'imagen' ? 'img:' + estiloImagen(p) : p.tipo);
  for (let i = 1; i < lista.length; i++) {
    if (lista[i].tipo !== 'imagen' || clave(lista[i]) !== clave(lista[i - 1])) continue;
    const j = lista.findIndex((q, k) => k > i && clave(q) !== clave(lista[i]) && (k + 1 >= lista.length || clave(lista[k + 1]) !== clave(lista[i])) && clave(lista[k - 1]) !== clave(lista[i]));
    if (j > 0) [lista[i], lista[j]] = [lista[j], lista[i]];
  }
  return lista;
}

function repartirPorTipo(candidatas, n) {
  const grupos = {};
  for (const p of menosUsadasPrimero(candidatas)) (grupos[p.tipo] ||= []).push(p);
  if (grupos.imagen) grupos.imagen = ordenarImagenes(grupos.imagen);
  const listas = barajar(Object.values(grupos));
  const elegidas = [];
  while (elegidas.length < n && listas.some((l) => l.length)) {
    for (const l of listas) if (l.length && elegidas.length < n) elegidas.push(l.shift());
  }
  return separarParecidas(barajar(elegidas));
}

const NOMBRE_CAT = { anime: 'anime', videojuegos: 'videojuegos', series: 'series', peliculas: 'películas' };

// Reparte la partida en rondas temáticas de unas 5 preguntas (una categoría, música, imágenes o mixta).
// Si hay ronda final, es mixta y vale el doble.
function construirPartida(candidatas, n, conRondas, finalDoble) {
  if (!conRondas) {
    const preguntas = repartirPorTipo(candidatas, n);
    const rondas = [];
    if (finalDoble && preguntas.length >= 6) {
      const k = Math.min(5, Math.ceil(preguntas.length / 3));
      rondas.push({ nombre: 'Ronda final', clave: 'final', desde: preguntas.length - k, hasta: preguntas.length - 1, doble: true });
    }
    return { preguntas, rondas };
  }
  const numRondas = Math.max(1, Math.round(n / 5));
  const tam = Array.from({ length: numRondas }, (_, i) => Math.floor(n / numRondas) + (i < n % numRondas ? 1 : 0));
  const temas = [];
  for (const c of new Set(candidatas.map((p) => p.categoria))) temas.push({ clave: `cat:${c}`, nombre: `Ronda de ${NOMBRE_CAT[c] || c}`, f: (p) => p.categoria === c });
  if (candidatas.some((p) => p.tipo === 'audio')) temas.push({ clave: 'tipo:audio', nombre: 'Ronda musical', f: (p) => p.tipo === 'audio' });
  if (candidatas.some((p) => p.tipo === 'imagen')) temas.push({ clave: 'tipo:imagen', nombre: 'Ronda de imágenes', f: (p) => p.tipo === 'imagen' });
  const mixta = { clave: 'mixta', nombre: 'Ronda mixta', f: () => true };
  let pendientes = barajar(temas);
  const usadas = new Set();
  const preguntas = [];
  const rondas = [];
  tam.forEach((t, i) => {
    const libres = candidatas.filter((p) => !usadas.has(p.id));
    const esFinal = finalDoble && numRondas > 1 && i === numRondas - 1;
    let tema = esFinal ? { ...mixta, clave: 'final', nombre: 'Ronda final' } : null;
    if (!tema) {
      const idx = pendientes.findIndex((x) => libres.filter(x.f).length >= t);
      tema = idx >= 0 ? pendientes.splice(idx, 1)[0] : mixta;
      if (!pendientes.length) pendientes = barajar(temas);
    }
    const elegidas = repartirPorTipo(libres.filter(tema.f), t);
    if (!elegidas.length) return;
    elegidas.forEach((p) => usadas.add(p.id));
    rondas.push({ nombre: tema.nombre, clave: tema.clave, desde: preguntas.length, hasta: preguntas.length + elegidas.length - 1, doble: esFinal || (finalDoble && numRondas === 1) });
    preguntas.push(...elegidas);
  });
  return { preguntas, rondas };
}

function rondaDe(indice) {
  const i = juego.rondas.findIndex((r) => indice >= r.desde && indice <= r.hasta);
  return i < 0 ? null : { ...juego.rondas[i], numero: i + 1, total: juego.rondas.length };
}

function empezarPartida(ajustes = {}) {
  const numPreguntas = Math.max(1, Math.min(200, Number(ajustes.numPreguntas) || juego.ajustes.numPreguntas));
  const tiempo = Math.max(5, Math.min(60, Number(ajustes.tiempo) || juego.ajustes.tiempo));
  const categorias = Array.isArray(ajustes.categorias) ? ajustes.categorias : [];
  const tipos = Array.isArray(ajustes.tipos) ? ajustes.tipos : [];
  const dificultades = Array.isArray(ajustes.dificultades) ? ajustes.dificultades.map(Number) : [];
  const rondas = !!ajustes.rondas;
  const finalDoble = ajustes.finalDoble !== false;
  juego.ajustes = { numPreguntas, tiempo, categorias, tipos, dificultades, rondas, finalDoble };

  const candidatas = banco.filter(
    (p) =>
      (p.tipo !== 'imagen' || imagenes.rutaImagen(p)) &&
      !audioFallido.has(p.id) && !audioNoDisponible.has(p.id) &&
      (!categorias.length || categorias.includes(p.categoria)) &&
      (!tipos.length || tipos.includes(p.tipo)) &&
      (!dificultades.length || dificultades.includes(p.dificultad || 2)),
  );
  if (!candidatas.length) return 'No hay preguntas con esos filtros.';

  // Quien se desconectó en la sala no entra en la partida.
  for (const [id, j] of jugadores) if (!j.conectado) jugadores.delete(id);
  historial.partida++;
  const partida = construirPartida(candidatas, numPreguntas, rondas, finalDoble);
  juego.preguntas = partida.preguntas;
  juego.rondas = partida.rondas;
  juego.pausa = null;
  marcarUsadas(juego.preguntas);
  juego.indice = -1;
  for (const j of jugadores.values()) {
    j.puntos = 0;
    j.ultimo = null;
  }
  siguientePregunta();
  return null;
}

function siguientePregunta(sinRonda = false) {
  limpiarTemporizador();
  juego.indice++;
  if (juego.indice >= juego.preguntas.length) {
    juego.fase = 'final';
    juego.actual = null;
    emitirTodo();
    return;
  }
  const p = juego.preguntas[juego.indice];
  // Barajamos las opciones y recordamos dónde quedó la correcta.
  const orden = barajar(p.opciones.map((_, i) => i));
  juego.actual = {
    p,
    opciones: orden.map((i) => p.opciones[i]),
    correcta: orden.indexOf(p.correcta),
    inicio: 0,
    fin: 0,
    respuestas: new Map(),
  };
  for (const j of jugadores.values()) j.ultimo = null;
  const r = rondaDe(juego.indice);
  if (r && r.desde === juego.indice && !sinRonda) {
    juego.fase = 'ronda';
    emitirTodo();
    juego.temporizador = setTimeout(entrarPreparados, 5000);
    return;
  }
  entrarPreparados();
}

function entrarPreparados() {
  limpiarTemporizador();
  juego.fase = 'preparados';
  emitirTodo();
  juego.temporizador = setTimeout(abrirPregunta, 3000);
}

// ---------- Pausa ----------

function pausar() {
  if (juego.pausa || !['ronda', 'preparados', 'pregunta'].includes(juego.fase)) return;
  limpiarTemporizador();
  juego.pausa = { desde: Date.now(), restante: juego.fase === 'pregunta' ? Math.max(0, juego.actual.fin - Date.now()) : 0 };
  emitirTodo();
}

function reanudar() {
  if (!juego.pausa) return;
  const parada = Date.now() - juego.pausa.desde;
  juego.pausa = null;
  if (juego.fase === 'pregunta') {
    const a = juego.actual;
    a.inicio += parada;
    a.fin += parada;
    juego.temporizador = setTimeout(revelar, Math.max(0, a.fin - Date.now()) + 250);
    emitirTodo();
  } else if (juego.fase === 'preparados') {
    entrarPreparados();
  } else if (juego.fase === 'ronda') {
    emitirTodo();
    juego.temporizador = setTimeout(entrarPreparados, 3000);
  } else emitirTodo();
}

function abrirPregunta() {
  limpiarTemporizador();
  const a = juego.actual;
  a.inicio = Date.now();
  a.fin = a.inicio + juego.ajustes.tiempo * 1000;
  juego.fase = 'pregunta';
  emitirTodo();
  juego.temporizador = setTimeout(revelar, juego.ajustes.tiempo * 1000 + 250);
}

function puntosPorRespuesta(ms) {
  const total = juego.ajustes.tiempo * 1000;
  const rapidez = Math.max(0, 1 - ms / total);
  return Math.round(500 + 500 * rapidez);
}

function responder(jugador, opcion) {
  const a = juego.actual;
  if (juego.fase !== 'pregunta' || !a || juego.pausa) return;
  if (a.respuestas.has(jugador.id)) return;
  if (!Number.isInteger(opcion) || opcion < 0 || opcion >= a.opciones.length) return;
  const ms = Math.min(Date.now() - a.inicio, juego.ajustes.tiempo * 1000);
  const acierto = opcion === a.correcta;
  const puntos = acierto ? puntosPorRespuesta(ms) * (rondaDe(juego.indice)?.doble ? 2 : 1) : 0;
  a.respuestas.set(jugador.id, { opcion, ms, acierto, puntos });

  const conectados = [...jugadores.values()].filter((j) => j.conectado);
  if (conectados.length && conectados.every((j) => a.respuestas.has(j.id))) {
    revelar();
  } else {
    emitirTodo();
  }
}

// La canción no ha sonado: la pregunta no cuenta y pasamos a otra.
function anularPregunta() {
  if (juego.fase !== 'pregunta' && juego.fase !== 'preparados') return;
  juego.pausa = null;
  const a = juego.actual;
  if (a) audioFallido.add(a.p.id);
  // Intentamos meter otra pregunta en su lugar para no acortar la partida.
  const usadas = new Set(juego.preguntas.map((p) => p.id));
  const { categorias, tipos, dificultades } = juego.ajustes;
  const repuesto = menosUsadasPrimero(banco).find(
    (p) =>
      !usadas.has(p.id) && p.tipo !== 'audio' &&
      (p.tipo !== 'imagen' || imagenes.rutaImagen(p)) &&
      (!categorias.length || categorias.includes(p.categoria)) &&
      (!tipos.length || tipos.includes(p.tipo)) &&
      (!dificultades.length || dificultades.includes(p.dificultad || 2)),
  );
  if (repuesto) { juego.preguntas[juego.indice] = repuesto; marcarUsadas([repuesto]); }
  else juego.preguntas.splice(juego.indice, 1);
  juego.indice--;
  siguientePregunta(true);
}

function revelar() {
  if (juego.fase !== 'pregunta') return;
  juego.pausa = null;
  limpiarTemporizador();
  const a = juego.actual;
  for (const j of jugadores.values()) {
    const r = a.respuestas.get(j.id);
    j.ultimo = r ? { acierto: r.acierto, puntos: r.puntos, opcion: r.opcion } : { acierto: false, puntos: 0, opcion: null };
    j.puntos += j.ultimo.puntos;
  }
  juego.fase = 'revelar';
  emitirTodo();
}

function avanzar() {
  if (juego.pausa) return reanudar();
  if (juego.fase === 'ronda') return entrarPreparados();
  if (juego.fase === 'pregunta') return revelar();
  if (juego.fase === 'revelar') {
    const esUltima = juego.indice >= juego.preguntas.length - 1;
    if (esUltima) {
      juego.fase = 'final';
      juego.actual = null;
      return emitirTodo();
    }
    // La clasificación ya se ve junto a la respuesta: pasamos directamente a la siguiente.
    return siguientePregunta();
  }
  if (juego.fase === 'ranking') return siguientePregunta();
}

function volverASala() {
  limpiarTemporizador();
  juego.fase = 'sala';
  juego.pausa = null;
  juego.rondas = [];
  juego.preguntas = [];
  juego.indice = -1;
  juego.actual = null;
  for (const j of jugadores.values()) {
    j.puntos = 0;
    j.ultimo = null;
  }
  // Quitamos a quien ya no está conectado.
  for (const [id, j] of jugadores) if (!j.conectado) jugadores.delete(id);
  emitirTodo();
}

// ---------- Envío de estado ----------

function preguntaPublica(conRespuesta) {
  const a = juego.actual;
  if (!a) return null;
  const p = a.p;
  const datos = {
    numero: juego.indice + 1,
    total: juego.preguntas.length,
    tipo: p.tipo,
    categoria: p.categoria,
    enunciado: p.enunciado,
    imagen: imagenes.rutaImagen(p),
    audio: p.audio || null,
    opciones: a.opciones,
    inicio: a.inicio,
    fin: a.fin,
    respondidas: a.respuestas.size,
    ronda: rondaDe(juego.indice),
  };
  if (conRespuesta) {
    datos.correcta = a.correcta;
    datos.solucion = p.solucion || null;
    datos.votos = a.opciones.map((_, i) => [...a.respuestas.values()].filter((r) => r.opcion === i).length);
  }
  return datos;
}

let tema = 'arcade';

function estadoHost() {
  const verRespuesta = juego.fase === 'revelar';
  return {
    fase: juego.fase,
    ajustes: juego.ajustes,
    banco: resumenBanco(),
    jugadores: ranking(),
    pregunta: juego.fase === 'sala' || juego.fase === 'final' ? null : preguntaPublica(verRespuesta),
    pausa: juego.pausa ? { restante: juego.pausa.restante } : null,
    ahora: Date.now(),
  };
}

function estadoJugador(j) {
  const a = juego.actual;
  const base = {
    fase: juego.fase,
    yo: { id: j.id, nombre: j.nombre, avatar: j.avatar, puntos: j.puntos },
    tema,
    pausa: !!juego.pausa,
    ahora: Date.now(),
  };
  if (juego.fase === 'ronda' && a) base.ronda = rondaDe(juego.indice);
  if (juego.fase === 'preparados' && a) {
    base.pregunta = { numero: juego.indice + 1, total: juego.preguntas.length, tipo: a.p.tipo, categoria: a.p.categoria };
  }
  if (juego.fase === 'pregunta' && a) {
    const r = a.respuestas.get(j.id);
    base.pregunta = {
      numero: juego.indice + 1,
      total: juego.preguntas.length,
      // En el móvil no mostramos el enunciado si es de audio o imagen: hay que mirar la tele.
      enunciado: a.p.tipo === 'texto' ? a.p.enunciado : null,
      opciones: a.opciones,
      fin: a.fin,
      doble: !!rondaDe(juego.indice)?.doble,
      restante: juego.pausa ? juego.pausa.restante : null,
      respondida: r ? r.opcion : null,
    };
  }
  if (juego.fase === 'revelar' || juego.fase === 'ranking' || juego.fase === 'final') {
    const rk = ranking();
    const yo = rk.find((x) => x.id === j.id);
    base.resultado = { ultimo: j.ultimo, posicion: yo?.posicion, de: rk.length };
    if (juego.fase === 'revelar' && a) base.correcta = { indice: a.correcta, texto: a.opciones[a.correcta] };
  }
  return base;
}

function emitirTodo() {
  io.to('host').emit('estado', estadoHost());
  for (const j of jugadores.values()) {
    if (j.conectado && j.socketId) io.to(j.socketId).emit('estado', estadoJugador(j));
  }
}

// ---------- Conexiones ----------

function esLocal(socket) {
  const ip = socket.handshake.address || '';
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip);
}

function nombreLibre(nombre, idPropio) {
  let limpio = String(nombre || '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Anónimo';
  const usado = (n) => [...jugadores.values()].some((j) => j.id !== idPropio && j.nombre.toLowerCase() === n.toLowerCase());
  if (!usado(limpio)) return limpio;
  for (let i = 2; ; i++) if (!usado(`${limpio} ${i}`)) return `${limpio} ${i}`;
}

io.on('connection', (socket) => {
  let jugador = null;

  // ----- Presentador -----
  socket.on('host:hola', async (_datos, responder_) => {
    if (!HOST_DESDE_CUALQUIER_SITIO && !esLocal(socket)) {
      return responder_?.({ error: 'La pantalla principal solo se puede abrir desde el PC donde corre el juego.' });
    }
    socket.join('host');
    socket.data.host = true;
    responder_?.({ ok: true, conexion: await datosConexion() });
    socket.emit('estado', estadoHost());
  });

  const soloHost = (fn) => (...args) => {
    if (!socket.data.host) return;
    fn(...args);
  };

  socket.on('host:elegirIp', soloHost(async (ip, cb) => {
    ipElegida = ip;
    cb?.(await datosConexion());
  }));
  socket.on('host:empezar', soloHost((ajustes, cb) => {
    if (![...jugadores.values()].some((j) => j.conectado)) return cb?.({ error: 'Aún no hay jugadores.' });
    const error = empezarPartida(ajustes);
    cb?.(error ? { error } : { ok: true });
  }));
  socket.on('host:siguiente', soloHost(() => avanzar()));
  socket.on('host:pausa', soloHost(() => (juego.pausa ? reanudar() : pausar())));
  socket.on('host:config', soloHost((cambios, cb) => {
    const permitido = {};
    if (typeof cambios?.spotifyClientId === 'string') permitido.spotifyClientId = cambios.spotifyClientId.trim();
    cb?.(guardarConfig(permitido));
  }));
  socket.on('host:sala', soloHost(() => volverASala()));
  socket.on('host:tema', soloHost((t) => {
    if (typeof t === 'string' && /^[a-z]{1,20}$/.test(t)) { tema = t; emitirTodo(); }
  }));
  socket.on('host:audioFallido', soloHost((ids) => {
    // Una revisión nueva (p. ej. tras cambiar de cuenta de Spotify) sustituye a la anterior.
    if (Array.isArray(ids)) audioNoDisponible = new Set(ids.map(String));
    else anularPregunta();
    emitirTodo();
  }));
  socket.on('host:expulsar', soloHost((id) => {
    const j = jugadores.get(id);
    if (!j) return;
    if (j.socketId) io.to(j.socketId).emit('expulsado');
    jugadores.delete(id);
    emitirTodo();
  }));
  socket.on('host:busquedas', soloHost((cb) => {
    cb?.(banco.filter((p) => p.audio?.buscar).map((p) => ({ id: p.id, buscar: p.audio.buscar })));
  }));
  socket.on('host:imagenes', soloHost(() => descargarImagenes()));
  socket.on('host:recargar', soloHost((cb) => {
    banco = cargarPreguntas();
    cb?.(resumenBanco());
    emitirTodo();
  }));

  // ----- Jugador -----
  socket.on('unirse', ({ nombre, id, avatar } = {}, cb) => {
    // Sin id guardado (otro navegador, se borró...): si hay un jugador desconectado con ese nombre, es él.
    if (!(id && jugadores.has(id)) && nombre) {
      const limpio = String(nombre).replace(/\s+/g, ' ').trim().toLowerCase();
      const previo = [...jugadores.values()].find((j) => !j.conectado && j.nombre.toLowerCase() === limpio);
      if (previo) { id = previo.id; nombre = previo.nombre; }
    }
    if (id && jugadores.has(id)) {
      jugador = jugadores.get(id);
      if (nombre && nombre !== jugador.nombre) jugador.nombre = nombreLibre(nombre, jugador.id);
    } else {
      jugador = {
        id: crypto.randomUUID(),
        nombre: nombreLibre(nombre),
        puntos: 0,
        ultimo: null,
        conectado: true,
        socketId: null,
      };
      jugadores.set(jugador.id, jugador);
    }
    if (AVATARES.includes(avatar)) jugador.avatar = avatar;
    if (!jugador.avatar) jugador.avatar = AVATARES[crypto.randomInt(AVATARES.length)];
    // Si alguien reconecta con la sesión aún abierta en otra pestaña, la antigua deja de mandar.
    jugador.conectado = true;
    jugador.socketId = socket.id;
    cb?.({ id: jugador.id, nombre: jugador.nombre, avatar: jugador.avatar });
    emitirTodo();
  });

  socket.on('responder', (opcion) => {
    if (jugador) responder(jugador, opcion);
  });

  socket.on('disconnect', () => {
    if (jugador && jugador.socketId === socket.id) {
      jugador.conectado = false;
      jugador.socketId = null;
      emitirTodo();
    }
  });
});

// ---------- Imágenes ----------

let progresoImagenes = null;
async function descargarImagenes() {
  const r = imagenes.resumen(banco);
  if (r.listas === r.total) return;
  progresoImagenes = 'empezando…';
  emitirTodo();
  const fin = await imagenes.descargarFaltan(banco, (n, t) => {
    progresoImagenes = `${n}/${t}`;
    if (n % 3 === 0 || n === t) emitirTodo();
  });
  progresoImagenes = null;
  if (fin.fallos.length) console.log(`  Imágenes que no se pudieron descargar: ${fin.fallos.join(', ')}`);
  emitirTodo();
}

// ---------- Arranque ----------

banco = cargarPreguntas();
descargarImagenes().catch((e) => console.warn('  Aviso: no se pudieron descargar las imágenes:', e.message));

server.listen(PORT, '0.0.0.0', async () => {
  const { url } = await datosConexion();
  const r = resumenBanco();
  console.log('');
  console.log('  ==============================================');
  console.log('   TriviaFriki está en marcha');
  console.log('  ==============================================');
  console.log(`   Pantalla principal (abre esto en este PC):`);
  console.log(`     http://127.0.0.1:${PORT}/host`);
  console.log(`   Móviles (o escanear el QR de la pantalla):`);
  console.log(`     ${url}`);
  console.log(`   Preguntas cargadas: ${r.total} (imágenes listas: ${r.imagenes.listas}/${r.imagenes.total})`);
  console.log('   Para parar el juego: cierra esta ventana o pulsa Ctrl+C');
  console.log('');
  if (process.env.ABRIR === '1') abrirNavegador(`http://127.0.0.1:${PORT}/host`);
});

function abrirNavegador(url) {
  const { exec } = require('child_process');
  // En Mac abrimos Chrome si está instalado: Spotify en Safari falla a menudo. Si no hay Chrome, el navegador por defecto.
  if (process.platform === 'darwin') return exec(`open -a "Google Chrome" "${url}"`, (err) => err && exec(`open "${url}"`, () => {}));
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

module.exports = { server };
