// Pantalla principal (la tele).
const socket = io();
const $ = (id) => document.getElementById(id);
const vistas = ['sala', 'ronda', 'preparados', 'pregunta', 'resultado', 'ranking', 'final'];

const NOMBRES_CAT = { anime: 'Anime', videojuegos: 'Videojuegos', series: 'Series', peliculas: 'Películas', prueba: 'Prueba' };
const ICO_CAT = { anime: 'anime', videojuegos: 'videojuegos', series: 'series', peliculas: 'peliculas' };
const NOMBRES_TIPO = { audio: 'Música', imagen: 'Imágenes', texto: 'Texto' };
const ICO_TIPO = { audio: 'musica', imagen: 'imagen', texto: 'texto' };
const MEDALLAS = ['oro', 'plata', 'bronce'];
const catHtml = (c) => (ICO_CAT[c] ? ico(ICO_CAT[c]) : '') + esc(NOMBRES_CAT[c] || c);
const medalla = (pos) => (MEDALLAS[pos - 1] ? ico(MEDALLAS[pos - 1], 'solo') : pos);
const CLAVE_PREF = 'triviafriki-preferencias';

let estado = null;
let desfase = 0;
let ultimaPreguntaSonada = null;
let ultimaPreparada = null;
let pref = Object.assign(
  { num: 15, tiempo: 20, dif: [], cat: [], tipo: [], rondas: false, doble: true },
  JSON.parse(localStorage.getItem(CLAVE_PREF) || '{}'),
);

function mostrar(vista) {
  for (const v of vistas) $(`v-${v}`).classList.toggle('oculto', v !== vista);
  document.body.dataset.vista = vista;
}
const dos = (n) => String(n).padStart(2, '0');
const conectados = () => (estado?.jugadores || []).filter((j) => j.conectado).length;
const ICO_INTRO = { audio: '/img/onda-musical.webp', imagen: '/img/ojo-arcade.webp', texto: '/img/cerebro-arcade.webp' };
const SUB_INTRO = { audio: 'Reconoce la canción antes de que se acabe el tiempo', imagen: 'Fíjate en todos los detalles de la imagen', texto: 'Demuestra cuánto sabes' };
const inicial = (n) => esc(([...String(n || '?')][0] || '?').toUpperCase());
// Avatar elegido en el móvil (o la inicial si no tiene).
const avatar = (j) => (j.avatar ? `<img src="/avatares/${esc(j.avatar)}.webp" alt="">` : inicial(j.nombre));
const avMini = (j) => (j.avatar ? `<img class="av-mini" src="/avatares/${esc(j.avatar)}.webp" alt="">` : '');

function esc(t) {
  return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let toastT = null;
function toast(texto, ms = 4000) {
  $('toast').textContent = texto;
  $('toast').classList.remove('oculto');
  clearTimeout(toastT);
  toastT = setTimeout(() => $('toast').classList.add('oculto'), ms);
}

// ---------- Conexión ----------

function saludar() {
  socket.emit('host:hola', {}, (r) => {
    if (r?.error) {
      $('bloqueo').textContent = r.error;
      $('bloqueo').classList.remove('oculto');
      return;
    }
    $('bloqueo').classList.add('oculto');
    socket.emit('host:tema', TEMA);
    pintarConexion(r.conexion);
  });
}
socket.on('connect', saludar);
socket.on('disconnect', () => {
  $('bloqueo').textContent = 'Se ha perdido la conexión con el juego. ¿Sigue abierta la ventana negra?';
  $('bloqueo').classList.remove('oculto');
});

function pintarConexion(c) {
  $('qr').src = c.qr;
  $('url').textContent = c.url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  if (c.ips.length > 1) {
    $('ips').innerHTML =
      '¿No conecta? Prueba otra red: <select id="sel-ip">' +
      c.ips.map((x) => `<option value="${esc(x.ip)}" ${x.ip === c.ipElegida ? 'selected' : ''}>${esc(x.ip)} (${esc(x.nombre)})</option>`).join('') +
      '</select>';
    $('sel-ip').onchange = (e) => socket.emit('host:elegirIp', e.target.value, pintarConexion);
  } else {
    $('ips').textContent = '';
  }
}

// ---------- Estado ----------

socket.on('estado', (e) => {
  const anterior = estado;
  estado = e;
  desfase = e.ahora - Date.now();
  pintar(anterior);
});

function pintar(anterior) {
  const e = estado;
  if (e.fase !== 'pregunta' && e.fase !== 'revelar' && e.fase !== 'preparados') Reproductor.parar();
  pintarPausa(anterior);
  if (e.fase === 'sala') {
    ultimaPreguntaSonada = null;
    ultimaPreparada = null;
    pintarSala();
  } else if (e.fase === 'ronda') {
    pintarRonda();
  } else if (e.fase === 'preparados') {
    pintarPreparados();
  } else if (e.fase === 'pregunta') {
    pintarPregunta(anterior);
  } else if (e.fase === 'revelar') {
    pintarPregunta(anterior);
    pintarResultado(anterior);
  } else if (e.fase === 'ranking') {
    pintarRanking();
  } else if (e.fase === 'final') {
    pintarFinal();
  }
  pintarControl();
  mostrar(e.fase === 'revelar' ? 'resultado' : e.fase);
  actualizarMusica();
}

// Música de la sala de espera: solo suena en la sala y se corta al empezar la partida
const musicaSala = new Audio('/media/audio/sala.mp3');
musicaSala.loop = true;
musicaSala.volume = 0.35;
let musicaOn = localStorage.getItem('triviafriki-musica') !== 'no';
function actualizarMusica() {
  const debe = musicaOn && estado?.fase === 'sala' && !probar.abierto;
  $('btn-musica').textContent = musicaOn ? '🔊 Música' : '🔇 Música';
  if (debe && musicaSala.paused) musicaSala.play().catch(() => {});
  if (!debe && !musicaSala.paused) musicaSala.pause();
}
function alternarMusica() {
  musicaOn = !musicaOn;
  localStorage.setItem('triviafriki-musica', musicaOn ? 'si' : 'no');
  actualizarMusica();
}
// El navegador no deja sonar audio hasta el primer clic o tecla
document.addEventListener('pointerdown', () => actualizarMusica());
document.addEventListener('keydown', () => setTimeout(actualizarMusica, 0));

function pintarControl() {
  const f = estado.fase;
  const visible = ['ronda', 'preparados', 'pregunta', 'ranking', 'final'].includes(f);
  $('btn-pausa').classList.toggle('oculto', !['ronda', 'preparados', 'pregunta'].includes(f));
  $('btn-pausa').textContent = estado.pausa ? '▶ Seguir' : '⏸ Pausa';
  $('control').classList.toggle('oculto', !visible);
  const p = estado.pregunta;
  const textos = {
    ronda: 'Empezar ronda ▶',
    preparados: 'Siguiente ▶',
    pregunta: 'Revelar ya ▶',
    revelar: p && p.numero === p.total ? 'Ver resultados 🏆' : 'Clasificación ▶',
    ranking: 'Siguiente pregunta ▶',
    final: 'Nueva partida ▶',
  };
  $('btn-siguiente').textContent = textos[f] || 'Siguiente ▶';
  $('btn-sala').classList.toggle('oculto', f === 'final');
  $('btn-reescuchar').classList.toggle('oculto', !(f === 'revelar' && p?.tipo === 'audio'));
}

// ---------- Sala ----------

let fichasIniciadas = false;

function guardarPref() {
  localStorage.setItem(CLAVE_PREF, JSON.stringify(pref));
}

function fichaUnica(id, clave) {
  const cont = $(id);
  const marcar = () => cont.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.classList.toggle('activa', Number(b.dataset.v) === pref[clave])));
  cont.querySelectorAll('button').forEach((b) => {
    b.onclick = () => {
      pref[clave] = Number(b.dataset.v);
      guardarPref();
      marcar();
    };
  });
  marcar();
}

// Fichas de selección múltiple: lista vacía = todas.
function fichaMultiple(id, clave) {
  const cont = $(id);
  const botones = () => [...cont.querySelectorAll('button')];
  const marcar = () => botones().forEach((b) => b.setAttribute('aria-pressed', b.classList.toggle('activa', !pref[clave].length || pref[clave].includes(b.dataset.v))));
  botones().forEach((b) => {
    b.onclick = () => {
      const todos = botones().map((x) => x.dataset.v);
      let sel = pref[clave].length ? [...pref[clave]] : [...todos];
      sel = sel.includes(b.dataset.v) ? sel.filter((v) => v !== b.dataset.v) : [...sel, b.dataset.v];
      if (!sel.length) return; // al menos una
      pref[clave] = sel.length === todos.length ? [] : sel;
      guardarPref();
      marcar();
      contarFichas();
    };
  });
  marcar();
}

// Fichas que se encienden y apagan por separado (rondas temáticas, ronda final x2).
function fichaInterruptor(id) {
  const cont = $(id);
  const marcar = () => cont.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.classList.toggle('activa', !!pref[b.dataset.k])));
  cont.querySelectorAll('button').forEach((b) => {
    b.onclick = () => {
      pref[b.dataset.k] = !pref[b.dataset.k];
      guardarPref();
      marcar();
    };
  });
  marcar();
}

function pintarFichasDinamicas() {
  const b = estado.banco;
  $('sel-cat').innerHTML = Object.keys(b.porCategoria).sort()
    .map((c) => `<button data-v="${esc(c)}"><b>${catHtml(c)}</b><small>${b.porCategoria[c]}</small></button>`).join('');
  $('sel-tipo').innerHTML = ['audio', 'imagen', 'texto'].filter((t) => b.porTipo[t])
    .map((t) => `<button data-v="${t}"><b>${ico(ICO_TIPO[t])}${NOMBRES_TIPO[t]}</b><small>${b.porTipo[t]}</small></button>`).join('');
  for (const d of [1, 2, 3]) $(`n-dif-${d}`).textContent = b.porDificultad?.[d] || 0;
  // Descartamos preferencias que ya no existen.
  pref.cat = pref.cat.filter((c) => b.porCategoria[c]);
  pref.tipo = pref.tipo.filter((t) => b.porTipo[t]);
  fichaUnica('sel-num', 'num');
  fichaUnica('sel-tiempo', 'tiempo');
  fichaMultiple('sel-dif', 'dif');
  fichaMultiple('sel-cat', 'cat');
  fichaMultiple('sel-tipo', 'tipo');
  fichaInterruptor('sel-formato');
  contarFichas();
}

// Cada ficha muestra cuántas preguntas hay combinándola con lo marcado en los otros grupos.
function contarFichas() {
  const combos = estado.banco.combos || {};
  const cuenta = (t, c, d) => {
    let n = 0;
    for (const [k, v] of Object.entries(combos)) {
      const [kt, kc, kd] = k.split('|');
      if ((t ? t.includes(kt) : !pref.tipo.length || pref.tipo.includes(kt)) &&
          (c ? c.includes(kc) : !pref.cat.length || pref.cat.includes(kc)) &&
          (d ? d.includes(Number(kd)) : !pref.dif.length || pref.dif.map(Number).includes(Number(kd)))) n += v;
    }
    return n;
  };
  const poner = (el, n) => { el.textContent = n; el.closest('button')?.classList.toggle('vacia', n === 0); };
  document.querySelectorAll('#sel-cat button').forEach((b) => poner(b.querySelector('small'), cuenta(null, [b.dataset.v], null)));
  document.querySelectorAll('#sel-tipo button').forEach((b) => poner(b.querySelector('small'), cuenta([b.dataset.v], null, null)));
  for (const d of [1, 2, 3]) poner($(`n-dif-${d}`), cuenta(null, null, [d]));
}

function pintarTemas() {
  const b = $('sel-tema');
  b.innerHTML = `<span aria-hidden="true">🎨</span> Estilo: ${TEMAS[TEMA]}`;
  b.onclick = () => {
    const ks = Object.keys(TEMAS);
    aplicarTema(ks[(ks.indexOf(TEMA) + 1) % ks.length]);
    socket.emit('host:tema', TEMA);
    pintarTemas();
  };
}
pintarTemas();

function pintarSala() {
  const e = estado;
  const conectados = e.jugadores.filter((j) => j.conectado);
  const n = conectados.length;
  $('num-jugadores').innerHTML = ico('jugadores') + (n ? `${n} jugador${n === 1 ? '' : 'es'} dentro` : 'Esperando jugadores…');
  const vistos = pintarSala.vistos || (pintarSala.vistos = new Set());
  $('chips').innerHTML = e.jugadores
    .map((j, i) => `<span class="chip ${j.conectado ? '' : 'desconectado'} ${vistos.has(j.id) ? '' : 'nuevo'}" style="--h:${(i * 67 + 300) % 360}"><i class="av">${avatar(j)}</i><span class="nom">${esc(j.nombre)}</span><button data-id="${esc(j.id)}" title="Echar a ${esc(j.nombre)}" aria-label="Echar a ${esc(j.nombre)}">✕</button></span>`)
    .join('');
  $('chips').querySelectorAll('button').forEach((b) => (b.onclick = () => socket.emit('host:expulsar', b.dataset.id)));
  e.jugadores.forEach((j) => vistos.add(j.id));

  const im = e.banco.imagenes;
  $('info-banco').textContent = `📚 ${e.banco.total} preguntas` + (im.total && im.listas < im.total ? ` · imágenes ${im.listas}/${im.total}` : '');

  if (!fichasIniciadas) {
    fichasIniciadas = true;
    pintarFichasDinamicas();
  }
  quizzy('q-lobby', n === 0 ? 'hola' : 'preparado', 'appear');
  $('btn-empezar').disabled = n === 0;
  $('btn-empezar').querySelector('.txt').textContent = n === 0 ? 'Esperando jugadores…' : '¡Empezar!';
  $('btn-empezar').querySelector('.play').textContent = n === 0 ? '⏳' : '▶';
}

$('btn-empezar').onclick = () => {
  $('aviso').textContent = '';
  // Este clic también "desbloquea" el audio del navegador.
  new Audio().play().catch(() => {});
  ReproductorSpotify.activar();

  let tipos = pref.tipo;
  if (ReproductorSpotify.estado() !== 'listo') {
    const todos = Object.keys(estado.banco.porTipo);
    tipos = (tipos.length ? tipos : todos).filter((t) => t !== 'audio');
    toast('Spotify no está conectado: esta partida va sin preguntas de música.');
  }
  socket.emit(
    'host:empezar',
    { numPreguntas: pref.num, tiempo: pref.tiempo, categorias: pref.cat, tipos, dificultades: pref.dif.map(Number), rondas: !!pref.rondas, finalDoble: pref.doble !== false },
    (r) => {
      if (r?.error) $('aviso').textContent = r.error;
    },
  );
};

// ---------- Partida ----------

let prepInicio = 0;
function pintarPreparados() {
  const p = estado.pregunta;
  $('prep-num').textContent = `Próxima pregunta · ${dos(p.numero)} / ${dos(p.total)}`;
  $('prep-chip').textContent = `Pregunta ${p.numero} / ${p.total}`;
  $('prep-pasos').innerHTML = p.total <= 20 ? Array.from({ length: p.total }, (_, i) => `<i class="${i < p.numero ? 'hecho' : ''}"></i>`).join('') : '';
  const titulos = { audio: '¡Escucha!', imagen: '¡Mira bien!', texto: '¡Piensa!' };
  $('prep-titulo').textContent = titulos[p.tipo] || '¡Preparados!';
  $('q-prep').dataset.estado = '';
  quizzy('q-prep', { audio: 'escucha', imagen: 'mira', texto: 'piensa' }[p.tipo] || 'presenta', 'appear');
  $('prep-ico').src = TEMA === 'arcade' && ICO_INTRO[p.tipo] ? ICO_INTRO[p.tipo] : rutaIco(ICO_TIPO[p.tipo] || 'texto');
  $('prep-sub').textContent = SUB_INTRO[p.tipo] || '';
  $('v-preparados').dataset.tipo = p.tipo;
  $('prep-cat').innerHTML = catHtml(p.categoria);
  if (ultimaPreparada !== p.numero) {
    prepInicio = Date.now();
    $('prep-cuenta').textContent = '3';
    ultimaPreparada = p.numero;
    Reproductor.parar();
    if (p.audio) Reproductor.preparar(fragmento(p.audio));
  }
  // Precargamos la imagen para que aparezca al instante.
  if (p.imagen) new Image().src = p.imagen;
}

function pintarPregunta(anterior) {
  const e = estado;
  const p = e.pregunta;
  const revelada = e.fase === 'revelar';
  const nueva = !anterior || anterior.fase !== e.fase || anterior.pregunta?.numero !== p.numero;

  $('preg-cat').innerHTML = catHtml(p.categoria);
  quizzy('q-preg', { audio: 'musica', imagen: 'imagenes', texto: { anime: 'anime', peliculas: 'peliculas', series: 'series', videojuegos: 'videojuegos' }[p.categoria] || 'texto' }[p.tipo] || 'pregunta', 'appear');
  $('preg-num').textContent = `${p.numero} / ${p.total}`;
  $('preg-etiqueta').innerHTML = `${ICO_TIPO[p.tipo] ? ico(ICO_TIPO[p.tipo]) : ''}${esc(NOMBRES_TIPO[p.tipo] || '')} · Pregunta ${dos(p.numero)}` +
    (p.ronda && estado.ajustes?.rondas ? ` · ${esc(p.ronda.nombre)}` : '') + (p.ronda?.doble ? ' <b class="x2">🔥 x2</b>' : '');
  $('preg-enun').textContent = p.enunciado;
  $('v-pregunta').dataset.tipo = p.tipo;
  const n = Math.max(conectados(), p.respondidas);
  $('respondidas').textContent = p.respondidas;
  $('conectados').textContent = ` / ${n}`;
  $('barra-resp').style.width = `${n ? (100 * p.respondidas) / n : 0}%`;
  $('resp-estado').textContent = revelada ? 'Votación cerrada' : p.respondidas && p.respondidas >= n ? '¡Todos han votado!' : 'Esperando votos';
  $('preg-estado').lastChild.textContent = revelada ? 'Respuesta revelada' : 'Esperando respuestas…';
  $('preg-adorno').classList.toggle('oculto', p.tipo !== 'texto' || !!p.imagen);

  const img = $('preg-img');
  img.onerror = () => $('preg-img-marco').classList.add('fallo');
  img.onload = () => $('preg-img-marco').classList.remove('fallo');
  if (p.imagen) {
    if (img.getAttribute('src') !== p.imagen) img.src = p.imagen;
    $('preg-img-marco').classList.remove('oculto');
  } else {
    $('preg-img-marco').classList.add('oculto');
    img.removeAttribute('src');
  }

  const conAudio = p.tipo === 'audio' && p.audio;
  $('preg-audio').classList.toggle('oculto', !conAudio);
  if (conAudio && !revelada && ultimaPreguntaSonada !== p.numero) {
    ultimaPreguntaSonada = p.numero;
    sonar(p.audio, true);
  }

  if (nueva) {
    $('opciones').innerHTML = p.opciones
      .map((t, i) => `<div class="op op${i}" style="animation-delay:${i * 0.07}s"><span class="forma" aria-hidden="true"></span><span class="txt">${esc(t)}</span><span class="votos oculto"></span></div>`)
      .join('');
  }
  $('opciones').classList.toggle('revelada', revelada);
  [...$('opciones').children].forEach((el, i) => {
    el.classList.toggle('buena', revelada && i === p.correcta);
    const v = el.querySelector('.votos');
    v.classList.toggle('oculto', !revelada);
    if (revelada) v.textContent = p.votos[i];
  });
  if (revelada) {
    $('reloj-num').textContent = '✔';
    $('reloj-arco').style.strokeDashoffset = 0;
  }
}

// Suena un trozo del medio de la canción (desde el segundo 30, o antes si es corta)
// que dura lo mismo que el tiempo de respuesta elegido.
function fragmento(audio) {
  return { ...audio, inicioMs: Math.max(audio.inicioMs || 0, 30000), duracionMs: (pref.tiempo || 20) * 1000 };
}

// Quizzy, la mascota: cambia de pose y relanza su animación solo cuando cambia de estado.
function quizzy(id, estadoQ, anim) {
  const el = $(id);
  if (!el) return;
  const src = `/quizzy/quizzy-${estadoQ}.webp`;
  if (el.dataset.estado === estadoQ) return;
  el.dataset.estado = estadoQ;
  el.onerror = () => { el.onerror = null; el.src = '/quizzy/quizzy-normal.webp'; };
  el.src = src;
  if (anim) {
    el.classList.remove('tf-quizzy--appear', 'tf-quizzy--celebrate', 'tf-quizzy--oops', 'tf-quizzy--attention');
    void el.offsetWidth;
    el.classList.add(`tf-quizzy--${anim}`);
  }
}

async function sonar(audio, primeraVez, duracionMs) {
  $('preg-ondas').classList.remove('parado');
  try {
    const f = fragmento(audio);
    if (duracionMs) f.duracionMs = duracionMs;
    await Reproductor.reproducir(f);
  } catch (err) {
    console.error(err);
    $('preg-ondas').classList.add('parado');
    if (primeraVez && estado?.fase === 'pregunta') {
      toast('🔇 Esta canción no se puede reproducir. ¡Pasamos a otra pregunta!');
      setTimeout(() => socket.emit('host:audioFallido'), 1500);
    }
  }
}

function pintarResultado(anterior) {
  const p = estado.pregunta;
  const nueva = !anterior || anterior.fase !== 'revelar';
  const ultima = p.numero === p.total;
  $('res-cat').innerHTML = catHtml(p.categoria);
  $('res-num').textContent = `${p.numero} / ${p.total}`;
  $('res-opciones').innerHTML = p.opciones.map((t, i) =>
    `<div class="rop op${i} ${i === p.correcta ? 'buena' : ''}"><span class="forma" aria-hidden="true"></span><span class="txt">${esc(t)}${i === p.correcta ? ' <b class="ok">✓</b>' : ''}</span><span class="n" title="Votos">${p.votos[i]}</span></div>`).join('');
  if (nueva) {
    const faltan = p.respondidas < conectados() && Date.now() + desfase >= p.fin - 400;
    const ta = $('tiempo-agotado');
    clearTimeout(ta._t);
    ta.classList.toggle('oculto', !faltan);
    if (faltan) { $('q-tiempo').dataset.estado = ''; quizzy('q-tiempo', 'tiempo-agotado', 'attention'); ta._t = setTimeout(() => ta.classList.add('oculto'), 1900); }
  }
  const carta = $('res-carta');
  carta.className = `res-carta op${p.correcta}`;
  $('res-texto').textContent = p.opciones[p.correcta];
  if (nueva) { carta.style.animation = 'none'; void carta.offsetWidth; carta.style.animation = ''; }
  if (p.imagen) { $('res-img').src = p.imagen; $('res-img').classList.remove('oculto'); } else $('res-img').classList.add('oculto');
  $('res-sol').textContent = p.solucion || '';
  const total = p.votos.reduce((a, b) => a + b, 0);
  const acertaron = p.votos[p.correcta];
  if (nueva) $('q-res').dataset.estado = '';
  quizzy('q-res', acertaron > 0 ? 'acierto' : 'fallo', acertaron > 0 ? 'celebrate' : 'oops');
  $('res-votos').innerHTML = total
    ? (acertaron === 0 ? ico('fallo') + '¡Nadie ha acertado!' : acertaron === total ? ico('trofeo') + '¡Habéis acertado todos!' : ico('acierto') + `${acertaron} de ${total} acertaron`)
    : ico('crono') + 'Nadie ha respondido';
  $('btn-sig-res').innerHTML = ultima ? ico('trofeo') + 'Ver resultados' : 'Siguiente pregunta ▶';
  $('btn-reescuchar2').classList.toggle('oculto', p.tipo !== 'audio');

  // Clasificación con subidas y bajadas respecto a antes de esta pregunta.
  const antes = [...estado.jugadores]
    .map((j) => ({ id: j.id, pts: j.puntos - (j.ultimo?.puntos || 0), nombre: j.nombre }))
    .sort((a, b) => b.pts - a.pts || a.nombre.localeCompare(b.nombre));
  const posAntes = new Map(antes.map((j, i) => [j.id, i + 1]));
  $('res-ranking').innerHTML = estado.jugadores.slice(0, 10).map((j, i) => {
    const cambio = (posAntes.get(j.id) || j.posicion) - j.posicion;
    const flecha = cambio > 0 ? `<span class="sube">▲${cambio}</span>` : cambio < 0 ? `<span class="baja">▼${-cambio}</span>` : '';
    const ok = j.ultimo?.acierto ? 'acerto' : 'fallo';
    return `<li class="${ok}" style="animation-delay:${0.6 + i * 0.07}s"><span class="pos">${medalla(j.posicion)}</span>${avMini(j)}<span class="nom">${esc(j.nombre)}</span>${flecha}<span class="delta">${j.ultimo?.puntos ? '+' + j.ultimo.puntos : ''}</span><span class="pts">${j.puntos}</span></li>`;
  }).join('');
}

$('btn-sig-res').onclick = () => siguiente();
$('btn-reescuchar2').onclick = () => estado?.pregunta?.audio && sonar(estado.pregunta.audio, false);

$('btn-reescuchar').onclick = () => estado?.pregunta?.audio && sonar(estado.pregunta.audio, false);

function pintarRanking() {
  const lista = estado.jugadores.slice(0, 8);
  $('lista-ranking').innerHTML = lista
    .map((j, i) => {
      const delta = j.ultimo?.puntos ? `+${j.ultimo.puntos}` : '';
      return `<li style="animation-delay:${i * 0.08}s"><span class="pos">${medalla(j.posicion)}</span>${avMini(j)}<span class="nom">${esc(j.nombre)}</span><span class="delta">${delta}</span><span class="pts">${j.puntos}</span></li>`;
    })
    .join('');
}

function pintarFinal() {
  quizzy('q-final', 'victoria', 'celebrate');
  const js = estado.jugadores;
  const [a, b, c] = js;
  const puesto = (j, lugar) => {
    if (!j) return '';
    const pos = j.posicion || lugar;
    return `<div class="puesto l${lugar}" style="--h:${(lugar * 67 + 260) % 360}">
      ${pos === 1 ? '<img class="corona" src="/img/corona-campeon.webp" alt="">' : ''}
      <div class="ficha">${MEDALLAS[pos - 1] ? `<img class="medalla" src="${rutaIco(MEDALLAS[pos - 1])}" data-ico="${MEDALLAS[pos - 1]}" alt="">` : ''}<i class="av">${avatar(j)}</i><div class="nom">${esc(j.nombre)}</div><div class="pts">${j.puntos.toLocaleString('es-ES')} pts</div></div>
      <div class="peana"><span>${pos}</span></div></div>`;
  };
  $('podio').innerHTML = puesto(b, 2) + puesto(a, 1) + puesto(c, 3);
  $('podio').dataset.n = Math.min(js.length, 3);
  $('final-resto').innerHTML = js.slice(3, 10).map((j) => `<li><span class="pos">${j.posicion}º</span>${avMini(j)}<span class="nom">${esc(j.nombre)}</span><span class="pts">${j.puntos.toLocaleString('es-ES')}</span></li>`).join('');
  $('final-num').textContent = `${estado.ajustes?.numPreguntas ? estado.ajustes.numPreguntas + ' preguntas · ' : ''}Final`;
  $('final-sub').textContent = js.length === 1 ? `¡Enhorabuena, ${js[0].nombre}!` : '¡Enhorabuena a quienes han participado!';
}

// ---------- Botones y teclado ----------

function siguiente() {
  if (!estado) return;
  if (estado.fase === 'sala') return $('btn-empezar').click();
  if (estado.fase === 'final') return volverSala();
  socket.emit('host:siguiente');
}
function volverSala() {
  fichasIniciadas = false;
  socket.emit('host:sala');
}

$('btn-siguiente').onclick = siguiente;
function pausa() {
  if (estado && ['ronda', 'preparados', 'pregunta'].includes(estado.fase)) socket.emit('host:pausa');
}
$('btn-pausa').onclick = pausa;
$('btn-seguir').onclick = pausa;

// Al pausar se corta la canción; al seguir, vuelve a sonar el tiempo que quedaba.
function pintarPausa(anterior) {
  const e = estado;
  $('pausa-capa').classList.toggle('oculto', !e.pausa);
  if (e.pausa && !anterior?.pausa) Reproductor.parar();
  if (!e.pausa && anterior?.pausa) {
    if (e.fase === 'preparados') { prepInicio = Date.now(); }
    if (e.fase === 'pregunta' && e.pregunta?.tipo === 'audio' && e.pregunta.audio) {
      const restante = Math.max(1000, e.pregunta.fin - (Date.now() + desfase));
      sonar(e.pregunta.audio, false, restante);
    }
  }
}

const ICO_RONDA = { 'tipo:audio': 'musica', 'tipo:imagen': 'imagen', 'cat:anime': 'anime', 'cat:videojuegos': 'videojuegos', 'cat:series': 'series', 'cat:peliculas': 'peliculas', mixta: 'texto', final: 'trofeo' };
const SUB_RONDA = { 'tipo:audio': '¿Sabes de dónde es cada canción?', 'tipo:imagen': 'Fíjate bien en cada imagen', mixta: 'Un poco de todo', final: 'La última ronda decide quién gana' };
function pintarRonda() {
  const r = estado.pregunta?.ronda;
  if (!r) return;
  const final = r.clave === 'final' || (!estado.ajustes?.rondas && r.doble);
  $('ronda-chip').textContent = estado.ajustes?.rondas ? `Ronda ${r.numero} / ${r.total}` : 'Ronda final';
  $('ronda-num').textContent = estado.ajustes?.rondas ? `Ronda ${dos(r.numero)} de ${dos(r.total)} · ${r.hasta - r.desde + 1} preguntas` : `Últimas ${r.hasta - r.desde + 1} preguntas`;
  $('ronda-titulo').textContent = r.nombre;
  $('ronda-ico').src = rutaIco(ICO_RONDA[r.clave] || 'texto');
  $('ronda-sub').textContent = SUB_RONDA[r.clave] || 'Todas las preguntas de esta ronda son de este tema';
  $('ronda-doble').classList.toggle('oculto', !r.doble);
  $('v-ronda').classList.toggle('final', final);
  $('q-ronda').dataset.estado = '';
  quizzy('q-ronda', final ? 'sorpresa' : 'presenta', 'appear');
}
$('btn-sala').onclick = () => {
  if (confirmarSala()) volverSala();
};
// Doble pulsación para no cortar la partida sin querer.
let pulsadoSala = 0;
function confirmarSala() {
  if (Date.now() - pulsadoSala < 3000) return true;
  pulsadoSala = Date.now();
  toast('Pulsa otra vez «Sala» para terminar la partida.', 3000);
  return false;
}

document.addEventListener('keydown', (ev) => {
  if (ev.target.tagName === 'INPUT' || ev.target.tagName === 'SELECT') return;
  if (probar.abierto) { if (ev.key === 'Escape') $('btn-probar-cerrar').click(); return; }
  if ((ev.key === 'm' || ev.key === 'M') && estado?.fase === 'sala') return alternarMusica();
  if (ev.key === 'p' || ev.key === 'P') {
    ev.preventDefault();
    return pausa();
  }
  if (ev.key === ' ' || ev.key === 'Enter') {
    ev.preventDefault();
    siguiente();
  }
});

// ---------- Spotify ----------

let comprobado = false;
ReproductorSpotify.alCambiar((st) => {
  const pill = $('sp-pill');
  pill.className = `pill ${st === 'listo' ? 'ok' : 'mal'}`;
  pill.innerHTML = ico('altavoz') + { 'sin-config': 'Spotify sin configurar', desconectado: 'Spotify desconectado', conectando: 'Conectando…', listo: 'Spotify ✔' }[st];
  $('sp-conectar').classList.toggle('oculto', st !== 'desconectado');
  $('sp-salir').classList.toggle('oculto', st !== 'listo' && st !== 'conectando');
  if (st === 'listo' && !comprobado) {
    comprobado = true;
    comprobarCanciones();
  }
});

// Comprueba en segundo plano qué canciones están disponibles, sin enseñar ninguna.
function comprobarCanciones() {
  socket.emit('host:busquedas', async (lista) => {
    if (!lista?.length) return;
    const fallos = await ReproductorSpotify.comprobar(lista, (n, t) => ($('sp-pill').innerHTML = ico('altavoz') + `Spotify ✔ · revisando ${n}/${t}`));
    if (fallos.length) socket.emit('host:audioFallido', fallos);
    $('sp-pill').innerHTML = ico('altavoz') + `Spotify ✔ · ${lista.length - fallos.length} canciones`;
  });
}

fetch('/config').then((r) => r.json()).then((cfg) => ReproductorSpotify.configurar(cfg.spotifyClientId));
$('sp-conectar').onclick = () => ReproductorSpotify.iniciarSesion().catch((e) => toast(e.message));
$('sp-salir').onclick = () => {
  comprobado = false;
  ReproductorSpotify.cerrarSesion();
};

// ---------- Reloj ----------

const CIRC = 2 * Math.PI * 44;
$('reloj-arco').style.strokeDasharray = CIRC;
function tic() {
  if (estado?.fase === 'pregunta' && estado.pregunta) {
    const p = estado.pregunta;
    const quedan = estado.pausa ? estado.pausa.restante : Math.max(0, p.fin - (Date.now() + desfase));
    const total = p.fin - p.inicio;
    $('reloj-num').textContent = Math.ceil(quedan / 1000);
    $('reloj-arco').style.stroke = '';
    $('reloj-arco').style.strokeDashoffset = CIRC * (1 - quedan / total);
    document.querySelector('.reloj').classList.toggle('urgente', quedan < 5000);
  } else if (estado?.fase === 'preparados' && !estado.pausa) {
    const n = String(Math.max(1, 3 - Math.floor((Date.now() - prepInicio) / 1000)));
    const el = $('prep-cuenta');
    if (el.textContent !== n) { el.textContent = n; el.parentElement.classList.remove('late'); void el.offsetWidth; el.parentElement.classList.add('late'); }
  }
  requestAnimationFrame(tic);
}
requestAnimationFrame(tic);

// ---------- Comprobación antes de jugar ----------
// Revisa en un minuto lo que puede fallar en casa de otro: red, móviles (firewall), Spotify e imágenes.

let probar = { abierto: false, sonido: null, probando: false, red: null };
const ipPrivada = (ip) => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip || '');

function pintarProbar() {
  if (!probar.abierto || !estado) return;
  const items = [];
  const it = (ok, titulo, detalle = '', extra = '') => items.push(`<li class="${ok === true ? 'ok' : ok === false ? 'mal' : 'aviso'}"><span class="marca">${ok === true ? '✅' : ok === false ? '❌' : '⚠️'}</span><div><b>${titulo}</b>${detalle ? `<p>${detalle}</p>` : ''}${extra}</div></li>`);

  it(true, 'El juego está en marcha', 'La ventana negra tiene que quedarse abierta toda la noche (puedes minimizarla).');

  const url = $('url').textContent;
  const ip = url.split(':')[0];
  if (ipPrivada(ip) || conectados() > 0) it(true, `Red de la casa: ${esc(url)}`, 'Los móviles tienen que estar en esta misma wifi (no en la de invitados).');
  else it(null, `¿Es la red de la casa? ${esc(url)}`, 'Si los móviles no conectan, comprueba que el PC está en la wifi o el cable del router y cierra y vuelve a abrir el juego.');

  const n = conectados();
  if (n > 0) it(true, `Móviles conectados: ${n}`, 'Los móviles llegan al PC: el firewall no molesta.');
  else it(null, 'Conecta un móvil para probar', 'Escanea el QR con la cámara. Si la página no carga en el móvil:', `<ol class="probar-pasos">
      <li>Comprueba que el móvil está en la misma wifi que el PC y sin datos móviles.</li>
      <li>En Windows, busca <b>"Permitir una aplicación a través del Firewall"</b>, pulsa <b>Cambiar configuración</b> y marca <b>Node.js</b> en <b>Privada</b> y <b>Pública</b>.</li>
      <li>Si el PC tiene varias redes, prueba otra en el desplegable de debajo del QR.</li>
    </ol>`);

  const sp = ReproductorSpotify.estado ? ReproductorSpotify.estado() : null;
  if (sp !== 'listo') {
    it(null, 'Spotify no está conectado', 'Pulsa <b>Conectar Spotify</b> arriba e inicia sesión con tu cuenta Premium. Sin Spotify se juega igual, pero sin preguntas de música.');
  } else if (probar.sonido === true) {
    it(true, 'La música suena por los altavoces');
  } else {
    const fallo = probar.sonido === false ? `<ol class="probar-pasos">
      <li>Sube el volumen de Windows y de la tele o los altavoces.</li>
      <li>Haz clic en el icono del altavoz de Windows (abajo a la derecha) y elige la salida correcta (por ejemplo, la tele por HDMI).</li>
      <li>Si sigue sin sonar, pulsa <b>Desconectar</b> y vuelve a <b>Conectar Spotify</b>.</li>
    </ol>` : '';
    it(probar.sonido === false ? false : null, 'Prueba de sonido', 'Suena una canción de prueba 6 segundos (no es de ninguna pregunta).',
      `<div class="probar-acciones"><button class="boton mini" id="btn-sonido">${probar.probando ? '🎵 Sonando…' : '▶ Probar sonido'}</button>` +
      (probar.probando || probar.sonido !== null ? '<button class="boton mini" id="btn-sonido-si">Se oye</button><button class="boton mini fantasma" id="btn-sonido-no">No se oye</button>' : '') + `</div>${fallo}`);
  }

  const im = estado.banco?.imagenes || {};
  if (!im.total || im.listas >= im.total) it(true, `Preguntas listas: ${estado.banco?.total || 0}`, 'Las imágenes vienen dentro del ZIP; no hace falta internet para ellas.');
  else it(null, `Faltan imágenes: ${im.listas}/${im.total}`, 'Las preguntas de imagen que falten no saldrán.');

  if (/^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent)) it(null, 'Estás usando Safari', 'Spotify funciona mejor en Google Chrome. Si la música falla, abre esta misma dirección en Chrome.');
  it(document.fullscreenElement ? true : null, document.fullscreenElement ? 'Pantalla completa activada' : 'Pon la pantalla completa', 'Pulsa el botón de abajo o la tecla F11.');

  $('probar-lista').innerHTML = items.join('');
  const bs = $('btn-sonido');
  if (bs) bs.onclick = async () => {
    probar.probando = true; pintarProbar();
    try {
      await Reproductor.reproducir({ buscar: 'track:"Never Gonna Give You Up" artist:"Rick Astley"', inicioMs: 0, duracionMs: 6000 });
    } catch (e) {
      probar.sonido = false; toast('No se pudo reproducir: ' + e.message);
    }
    setTimeout(() => { probar.probando = false; pintarProbar(); }, 6000);
  };
  if ($('btn-sonido-si')) $('btn-sonido-si').onclick = () => { probar.sonido = true; Reproductor.parar(); pintarProbar(); };
  if ($('btn-sonido-no')) $('btn-sonido-no').onclick = () => { probar.sonido = false; Reproductor.parar(); pintarProbar(); };
}

$('btn-probar').onclick = () => { probar.abierto = true; $('probar-capa').classList.remove('oculto'); pintarProbar(); actualizarMusica(); };
$('btn-probar-cerrar').onclick = () => { probar.abierto = false; Reproductor.parar(); $('probar-capa').classList.add('oculto'); actualizarMusica(); };
$('btn-musica').onclick = (ev) => { ev.stopPropagation(); alternarMusica(); };
$('btn-pantalla').onclick = () => {
  const el = document.documentElement;
  if (document.fullscreenElement || document.webkitFullscreenElement) return (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  const f = el.requestFullscreen || el.webkitRequestFullscreen;
  if (f) Promise.resolve(f.call(el)).catch(() => {});
};
document.addEventListener('fullscreenchange', pintarProbar);
socket.on('estado', () => pintarProbar());
ReproductorSpotify.alCambiar(() => pintarProbar());

// Spotify en Safari para Mac falla a menudo: avisamos para usar Chrome en la pantalla principal.
if (/^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent)) {
  setTimeout(() => toast('Estás en Safari: para que la música vaya bien, abre esta pantalla en Google Chrome. Los móviles pueden usar Safari sin problema.', 12000), 1500);
}

