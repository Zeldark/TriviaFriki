// Pantalla principal (la tele).
const socket = io();
const $ = (id) => document.getElementById(id);
const vistas = ['sala', 'preparados', 'pregunta', 'resultado', 'ranking', 'final'];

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
  { num: 15, tiempo: 20, dif: [], cat: [], tipo: [] },
  JSON.parse(localStorage.getItem(CLAVE_PREF) || '{}'),
);

function mostrar(vista) {
  for (const v of vistas) $(`v-${v}`).classList.toggle('oculto', v !== vista);
}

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
  if (e.fase === 'sala') {
    ultimaPreguntaSonada = null;
    ultimaPreparada = null;
    pintarSala();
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
}

function pintarControl() {
  const f = estado.fase;
  const visible = ['pregunta', 'ranking', 'final'].includes(f);
  $('control').classList.toggle('oculto', !visible);
  const p = estado.pregunta;
  const textos = {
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
}

function pintarTemas() {
  $('sel-tema').innerHTML = Object.entries(TEMAS)
    .map(([k, n]) => `<button data-v="${k}" title="Estilo: ${n}"><img src="${rutaIco('logo', k)}" alt="${n}"></button>`).join('');
  const marcar = () => $('sel-tema').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.classList.toggle('activa', b.dataset.v === TEMA)));
  $('sel-tema').querySelectorAll('button').forEach((b) => (b.onclick = () => { aplicarTema(b.dataset.v); socket.emit('host:tema', TEMA); marcar(); }));
  marcar();
}
pintarTemas();

function pintarSala() {
  const e = estado;
  const conectados = e.jugadores.filter((j) => j.conectado);
  const n = conectados.length;
  $('num-jugadores').innerHTML = ico('jugadores') + (n ? `${n} jugador${n === 1 ? '' : 'es'} dentro` : 'Esperando jugadores…');
  $('chips').innerHTML = e.jugadores
    .map((j, i) => `<span class="chip ${j.conectado ? '' : 'desconectado'}" style="--h:${(i * 67 + 300) % 360}"><i class="av">${esc([...j.nombre][0] || '?').toUpperCase()}</i><span class="nom">${esc(j.nombre)}</span><button data-id="${esc(j.id)}" title="Echar a ${esc(j.nombre)}" aria-label="Echar a ${esc(j.nombre)}">✕</button></span>`)
    .join('');
  $('chips').querySelectorAll('button').forEach((b) => (b.onclick = () => socket.emit('host:expulsar', b.dataset.id)));

  const im = e.banco.imagenes;
  $('info-banco').textContent = `📚 ${e.banco.total} preguntas` + (im.total && im.listas < im.total ? ` · imágenes ${im.listas}/${im.total}` : '');

  if (!fichasIniciadas) {
    fichasIniciadas = true;
    pintarFichasDinamicas();
  }
  $('btn-empezar').disabled = n === 0;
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
    { numPreguntas: pref.num, tiempo: pref.tiempo, categorias: pref.cat, tipos, dificultades: pref.dif.map(Number) },
    (r) => {
      if (r?.error) $('aviso').textContent = r.error;
    },
  );
};

// ---------- Partida ----------

function pintarPreparados() {
  const p = estado.pregunta;
  $('prep-num').textContent = `Pregunta ${p.numero} de ${p.total}`;
  const titulos = { audio: '¡Escucha!', imagen: '¡Mira bien!', texto: '¡Piensa!' };
  $('prep-titulo').innerHTML = (ICO_TIPO[p.tipo] ? ico(ICO_TIPO[p.tipo], 'xl') : '') + (titulos[p.tipo] || '¡Preparados!');
  $('prep-cat').innerHTML = catHtml(p.categoria);
  if (ultimaPreparada !== p.numero) {
    ultimaPreparada = p.numero;
    Reproductor.parar();
    if (p.audio) Reproductor.preparar(p.audio);
  }
  // Precargamos la imagen para que aparezca al instante.
  if (p.imagen) new Image().src = p.imagen;
}

function pintarPregunta(anterior) {
  const e = estado;
  const p = e.pregunta;
  const revelada = e.fase === 'revelar';
  const nueva = !anterior || anterior.fase !== e.fase || anterior.pregunta?.numero !== p.numero;

  $('preg-num').innerHTML = `${catHtml(p.categoria)} · ${p.numero} / ${p.total}`;
  $('preg-enun').textContent = p.enunciado;
  $('respondidas').textContent = p.respondidas;

  const img = $('preg-img');
  if (p.imagen) {
    if (img.getAttribute('src') !== p.imagen) img.src = p.imagen;
    $('preg-img-marco').classList.remove('oculto');
  } else {
    $('preg-img-marco').classList.add('oculto');
    img.removeAttribute('src');
  }

  const conAudio = p.tipo === 'audio' && p.audio;
  $('preg-ondas').classList.toggle('oculto', !conAudio);
  if (conAudio && !revelada && ultimaPreguntaSonada !== p.numero) {
    ultimaPreguntaSonada = p.numero;
    sonar(p.audio, true);
  }

  if (nueva) {
    $('opciones').innerHTML = p.opciones
      .map((t, i) => `<div class="op op${i}" style="animation-delay:${i * 0.07}s"><span class="forma"></span><span class="txt">${esc(t)}</span><span class="votos oculto"></span></div>`)
      .join('');
  }
  $('opciones').classList.toggle('revelada', revelada);
  [...$('opciones').children].forEach((el, i) => {
    el.classList.toggle('buena', revelada && i === p.correcta);
    const v = el.querySelector('.votos');
    v.classList.toggle('oculto', !revelada);
    if (revelada) v.textContent = p.votos[i];
  });
  $('solucion').textContent = revelada && p.solucion ? p.solucion : '';
  if (revelada) {
    $('reloj-num').textContent = '✔';
    $('reloj-arco').style.strokeDashoffset = 0;
  }
}

async function sonar(audio, primeraVez) {
  $('preg-ondas').classList.remove('parado');
  try {
    await Reproductor.reproducir(audio);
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
  $('res-num').innerHTML = `${catHtml(p.categoria)} · ${p.numero} / ${p.total}`;
  const carta = $('res-carta');
  carta.className = `res-carta op${p.correcta}`;
  $('res-texto').textContent = p.opciones[p.correcta];
  if (nueva) { carta.style.animation = 'none'; void carta.offsetWidth; carta.style.animation = ''; }
  if (p.imagen) { $('res-img').src = p.imagen; $('res-img').classList.remove('oculto'); } else $('res-img').classList.add('oculto');
  $('res-sol').textContent = p.solucion || '';
  const total = p.votos.reduce((a, b) => a + b, 0);
  const acertaron = p.votos[p.correcta];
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
    return `<li class="${ok}" style="animation-delay:${0.6 + i * 0.07}s"><span class="pos">${medalla(j.posicion)}</span><span class="nom">${esc(j.nombre)}</span>${flecha}<span class="delta">${j.ultimo?.puntos ? '+' + j.ultimo.puntos : ''}</span><span class="pts">${j.puntos}</span></li>`;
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
      return `<li style="animation-delay:${i * 0.08}s"><span class="pos">${medalla(j.posicion)}</span><span class="nom">${esc(j.nombre)}</span><span class="delta">${delta}</span><span class="pts">${j.puntos}</span></li>`;
    })
    .join('');
}

function pintarFinal() {
  const [a, b, c] = estado.jugadores;
  const p = (j, n) =>
    j ? `<div class="p p${n}"><div class="nom">${esc(j.nombre)}</div><div class="bloque">${ico(MEDALLAS[n - 1])}<small>${j.puntos} pts</small></div></div>` : '';
  $('podio').innerHTML = p(b, 2) + p(a, 1) + p(c, 3);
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
    const quedan = Math.max(0, p.fin - (Date.now() + desfase));
    const total = p.fin - p.inicio;
    $('reloj-num').textContent = Math.ceil(quedan / 1000);
    $('reloj-arco').style.strokeDashoffset = CIRC * (1 - quedan / total);
    document.querySelector('.reloj').classList.toggle('urgente', quedan < 5000);
  }
  requestAnimationFrame(tic);
}
requestAnimationFrame(tic);
