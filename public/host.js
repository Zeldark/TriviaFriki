// Pantalla principal (la tele).
const socket = io();
const $ = (id) => document.getElementById(id);
const vistas = ['sala', 'preparados', 'pregunta', 'ranking', 'final'];

let estado = null;
let desfase = 0; // diferencia entre el reloj del servidor y el nuestro
let ultimaPreguntaSonada = null;
let ajustesIniciados = false;

function mostrar(vista) {
  for (const v of vistas) $(`v-${v}`).classList.toggle('oculto', v !== vista);
}

function esc(t) {
  return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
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
    pintarConexion(r.conexion);
  });
}
socket.on('connect', saludar);
socket.on('disconnect', () => {
  $('bloqueo').textContent = 'Se ha perdido la conexión con el servidor. ¿Sigue abierta la ventana negra del juego?';
  $('bloqueo').classList.remove('oculto');
});

function pintarConexion(c) {
  $('qr').src = c.qr;
  $('url').textContent = c.url.replace(/\/$/, '');
  if (c.ips.length > 1) {
    $('ips').innerHTML =
      '¿El móvil no conecta? Prueba otra red: <select id="sel-ip">' +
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
  if (e.fase !== 'pregunta' && e.fase !== 'revelar') Reproductor.parar();
  if (e.fase === 'sala') {
    ultimaPreguntaSonada = null;
    pintarSala();
  } else if (e.fase === 'preparados') {
    pintarPreparados();
  } else if (e.fase === 'pregunta' || e.fase === 'revelar') {
    pintarPregunta(anterior);
  } else if (e.fase === 'ranking') {
    pintarRanking();
  } else if (e.fase === 'final') {
    pintarFinal();
  }
  mostrar(e.fase === 'revelar' ? 'pregunta' : e.fase);
}

function pintarSala() {
  const e = estado;
  const n = e.jugadores.filter((j) => j.conectado).length;
  $('num-jugadores').textContent = n ? `${n} jugador${n === 1 ? '' : 'es'} dentro` : 'Esperando jugadores…';
  $('chips').innerHTML = e.jugadores
    .map((j) => `<span class="chip ${j.conectado ? '' : 'desconectado'}">${esc(j.nombre)}<button data-id="${esc(j.id)}" title="Echar">✕</button></span>`)
    .join('');
  $('chips').querySelectorAll('button').forEach((b) => (b.onclick = () => socket.emit('host:expulsar', b.dataset.id)));
  const im = e.banco.imagenes;
  $('info-banco').innerHTML = `${e.banco.total} preguntas en el banco` +
    (im.total ? ` · imágenes ${im.listas}/${im.total}` + (im.progreso ? ` (descargando ${esc(im.progreso)})` : im.listas < im.total ? ' <button class="boton secundario mini" id="btn-imagenes">Descargar</button>' : ' ✔') : '');
  const bi = $('btn-imagenes');
  if (bi) bi.onclick = () => socket.emit('host:imagenes');

  if (!ajustesIniciados) {
    ajustesIniciados = true;
    $('aj-num').value = e.ajustes.numPreguntas;
    $('aj-tiempo').value = e.ajustes.tiempo;
    casillas('aj-cat', e.banco.porCategoria, e.ajustes.categorias);
    casillas('aj-tipo', e.banco.porTipo, e.ajustes.tipos);
  }
  $('btn-empezar').disabled = n === 0;
}

function casillas(id, conteo, marcadas) {
  const nombres = Object.keys(conteo).sort();
  const fs = $(id);
  fs.querySelectorAll('label').forEach((l) => l.remove());
  for (const nombre of nombres) {
    const l = document.createElement('label');
    const sel = !marcadas.length || marcadas.includes(nombre);
    l.innerHTML = `<input type="checkbox" value="${esc(nombre)}" ${sel ? 'checked' : ''}> ${esc(nombre)} (${conteo[nombre]})`;
    fs.appendChild(l);
  }
}

function marcadas(id) {
  const todas = [...$(id).querySelectorAll('input')];
  const sel = todas.filter((i) => i.checked).map((i) => i.value);
  return sel.length === todas.length ? [] : sel; // vacío = todas
}

$('btn-empezar').onclick = () => {
  $('aviso').textContent = '';
  // Este clic también "desbloquea" el audio del navegador.
  new Audio().play().catch(() => {});
  ReproductorSpotify.activar();
  socket.emit(
    'host:empezar',
    {
      numPreguntas: Number($('aj-num').value),
      tiempo: Number($('aj-tiempo').value),
      categorias: marcadas('aj-cat'),
      tipos: marcadas('aj-tipo'),
    },
    (r) => {
      if (r?.error) $('aviso').textContent = r.error;
    },
  );
};

let ultimaPreparada = null;
function pintarPreparados() {
  const p = estado.pregunta;
  if (p.audio && ultimaPreparada !== p.numero) {
    ultimaPreparada = p.numero;
    Reproductor.preparar(p.audio);
  }
  $('prep-num').textContent = `Pregunta ${p.numero} de ${p.total}`;
  const titulos = { audio: '🎵 ¡Escucha!', imagen: '👀 ¡Mira bien!', texto: '🧠 ¡Piensa!' };
  $('prep-titulo').textContent = titulos[p.tipo] || '¡Preparados!';
  $('prep-cat').textContent = p.categoria;
}

function pintarPregunta(anterior) {
  const e = estado;
  const p = e.pregunta;
  const revelada = e.fase === 'revelar';
  const nueva = !anterior || anterior.fase !== e.fase || anterior.pregunta?.numero !== p.numero;

  $('preg-num').textContent = `Pregunta ${p.numero} / ${p.total} · ${p.categoria}`;
  $('preg-enun').textContent = p.enunciado;
  $('respondidas').textContent = p.respondidas;

  const img = $('preg-img');
  if (p.imagen) {
    if (img.getAttribute('src') !== p.imagen) img.src = p.imagen;
    img.classList.remove('oculto');
  } else {
    img.classList.add('oculto');
    img.removeAttribute('src');
  }

  const conAudio = p.tipo === 'audio' && p.audio;
  $('preg-ondas').classList.toggle('oculto', !conAudio);
  $('btn-reescuchar').classList.toggle('oculto', !(conAudio && revelada));
  if (conAudio && !revelada && ultimaPreguntaSonada !== p.numero) {
    ultimaPreguntaSonada = p.numero;
    sonar(p.audio);
  }

  if (nueva) {
    $('opciones').innerHTML = p.opciones
      .map((t, i) => `<div class="op op${i}"><span class="forma"></span><span>${esc(t)}</span><span class="votos oculto"></span></div>`)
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
  $('btn-siguiente').textContent = revelada ? (p.numero === p.total ? 'Ver resultados' : 'Clasificación') : 'Revelar ya';
  if (revelada) {
    $('reloj').textContent = '✔';
    $('barra').style.width = '0%';
  }
}

async function sonar(audio) {
  const ondas = $('preg-ondas');
  ondas.classList.remove('parado');
  try {
    await Reproductor.reproducir(audio);
  } catch (err) {
    console.error(err);
    $('solucion').textContent = `⚠️ No se pudo reproducir el audio: ${err.message}`;
  }
}

$('btn-reescuchar').onclick = () => estado?.pregunta?.audio && sonar(estado.pregunta.audio);

function pintarRanking() {
  const lista = estado.jugadores.slice(0, 8);
  $('lista-ranking').innerHTML = lista
    .map((j, i) => {
      const delta = j.ultimo?.puntos ? `+${j.ultimo.puntos}` : '';
      return `<li style="animation-delay:${i * 0.08}s"><span class="pos">${j.posicion}</span><span>${esc(j.nombre)}</span><span class="pts">${j.puntos}</span><span class="delta">${delta}</span></li>`;
    })
    .join('');
}

function pintarFinal() {
  const [a, b, c] = estado.jugadores;
  const p = (j, n) =>
    j ? `<div class="p p${n}"><div class="nom">${esc(j.nombre)}</div><div class="bloque">${n}<small>${j.puntos} pts</small></div></div>` : '';
  $('podio').innerHTML = p(b, 2) + p(a, 1) + p(c, 3);
}

// ---------- Spotify ----------

const textosSpotify = {
  'sin-config': 'falta el Client ID',
  desconectado: 'sin conectar',
  conectando: 'conectando…',
  listo: '✔ listo',
};
ReproductorSpotify.alCambiar((st) => {
  $('sp-estado').textContent = textosSpotify[st];
  $('sp-estado').className = st === 'listo' ? 'sp-listo' : 'sp-mal';
  $('sp-client').classList.toggle('oculto', st !== 'sin-config');
  $('sp-guardar').classList.toggle('oculto', st !== 'sin-config');
  $('sp-conectar').classList.toggle('oculto', st !== 'desconectado');
  $('sp-prueba').classList.toggle('oculto', st !== 'listo');
  $('sp-probar').classList.toggle('oculto', st !== 'listo');
  $('sp-comprobar').classList.toggle('oculto', st !== 'listo');
  $('sp-salir').classList.toggle('oculto', st === 'sin-config' || st === 'desconectado');
});

fetch('/config').then((r) => r.json()).then((cfg) => ReproductorSpotify.configurar(cfg.spotifyClientId));

$('sp-guardar').onclick = () => {
  const id = $('sp-client').value.trim();
  if (!id) return;
  socket.emit('host:config', { spotifyClientId: id }, (cfg) => ReproductorSpotify.configurar(cfg.spotifyClientId));
};
$('sp-conectar').onclick = () => ReproductorSpotify.iniciarSesion().catch((e) => ($('aviso').textContent = e.message));
$('sp-comprobar').onclick = () => {
  socket.emit('host:busquedas', async (lista) => {
    const fallos = await ReproductorSpotify.comprobar(lista, (n, t) => ($('aviso').textContent = `Comprobando canciones… ${n}/${t}`));
    $('aviso').textContent = fallos.length
      ? `${lista.length - fallos.length}/${lista.length} canciones encontradas. Fallan: ${fallos.join(', ')}`
      : `✔ Las ${lista.length} canciones están en Spotify.`;
  });
};
$('sp-salir').onclick = () => ReproductorSpotify.cerrarSesion();
$('sp-probar').onclick = async () => {
  const enlace = $('sp-prueba').value.trim();
  if (!enlace) return ($('aviso').textContent = 'Pega el enlace de una canción de Spotify (Compartir > Copiar enlace).');
  ReproductorSpotify.activar();
  try {
    $('aviso').textContent = 'Sonando 10 segundos…';
    await ReproductorSpotify.reproducir(enlace, 30000, 10000);
  } catch (e) {
    $('aviso').textContent = `Spotify: ${e.message}`;
  }
};

// ---------- Botones y teclado ----------

$('btn-siguiente').onclick = () => socket.emit('host:siguiente');
$('btn-siguiente2').onclick = () => socket.emit('host:siguiente');
$('btn-sala').onclick = () => {
  ajustesIniciados = false;
  socket.emit('host:sala');
};

document.addEventListener('keydown', (ev) => {
  if (ev.target.tagName === 'INPUT') return;
  if (ev.key === ' ' || ev.key === 'Enter') {
    ev.preventDefault();
    if (!estado) return;
    if (estado.fase === 'sala') $('btn-empezar').click();
    else if (estado.fase === 'final') $('btn-sala').click();
    else socket.emit('host:siguiente');
  }
});

// ---------- Reloj ----------

function tic() {
  if (estado?.fase === 'pregunta' && estado.pregunta) {
    const p = estado.pregunta;
    const ahora = Date.now() + desfase;
    const quedan = Math.max(0, p.fin - ahora);
    const total = p.fin - p.inicio;
    $('reloj').textContent = Math.ceil(quedan / 1000);
    $('barra').style.width = `${(quedan / total) * 100}%`;
  }
  requestAnimationFrame(tic);
}
requestAnimationFrame(tic);
