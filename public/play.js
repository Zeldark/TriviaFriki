// Mando del jugador (móvil).
const socket = io();
const $ = (id) => document.getElementById(id);
const CLAVE = 'triviafriki';

let yo = JSON.parse(localStorage.getItem(CLAVE) || 'null'); // { id, nombre }
let estado = null;
let desfase = 0;
let pintadaPregunta = null;

function esc(t) {
  return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function ver(id) {
  for (const v of ['v-entrar', 'v-mensaje', 'v-botones']) $(v).classList.toggle('oculto', v !== id);
}

const ICO_EMOJI = { '✅': 'acierto', '❌': 'fallo', '🏆': 'trofeo', '🥈': 'plata', '🥉': 'bronce', '🎮': 'jugadores', '🤞': 'crono', '📊': 'trofeo', '🎉': 'trofeo' };
function mensaje(icono, titulo, sub = '', clase = '') {
  document.body.className = `jugador ${clase}`;
  if (ICO_EMOJI[icono]) $('m-icono').innerHTML = ico(ICO_EMOJI[icono]); else $('m-icono').textContent = icono;
  $('m-titulo').textContent = titulo;
  $('m-sub').textContent = sub;
  ver('v-mensaje');
}

// ---------- Entrar ----------

const AVATARES = ['friki', 'glitch', 'bip', 'pixi', 'chispa', 'bit', 'boobit', 'profesor', 'kubi', 'niko', 'popi', 'vinyl', 'pagix', 'clap', 'zeta'];
let avatar = yo?.avatar || localStorage.getItem('triviafriki-avatar') || AVATARES[Math.floor(Math.random() * AVATARES.length)];
const rutaAvatar = (a) => `/avatares/${a}.webp`;

function pintarAvatares() {
  $('avatares').innerHTML = AVATARES.map((a) => `<button type="button" data-a="${a}" class="${a === avatar ? 'activo' : ''}" aria-label="${a}"><img src="${rutaAvatar(a)}" alt=""></button>`).join('');
  $('avatares').querySelectorAll('button').forEach((b) => {
    b.onclick = () => {
      avatar = b.dataset.a;
      localStorage.setItem('triviafriki-avatar', avatar);
      pintarAvatares();
    };
  });
}
pintarAvatares();

if (yo?.nombre) $('nombre').value = yo.nombre;

function unirse() {
  const nombre = $('nombre').value.trim();
  if (!nombre) {
    $('error').textContent = 'Escribe un nombre 🙂';
    return;
  }
  socket.emit('unirse', { nombre, id: yo?.id, avatar }, (r) => {
    yo = r;
    localStorage.setItem(CLAVE, JSON.stringify(yo));
    $('mi-nombre').textContent = yo.nombre;
  });
}

$('btn-entrar').onclick = unirse;
$('nombre').addEventListener('keydown', (e) => e.key === 'Enter' && unirse());

socket.on('connect', () => {
  // Si ya habíamos entrado antes (recarga, se apagó la pantalla...), volvemos solos.
  if (yo?.id) unirse();
});
socket.on('disconnect', () => mensaje('📡', 'Reconectando…', 'Asegúrate de seguir en la wifi de la casa.'));
// Al volver a la pantalla (tras bloquear el móvil), reconectamos al momento sin esperar al reintento.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !socket.connected) socket.connect();
});
window.addEventListener('online', () => !socket.connected && socket.connect());
socket.on('expulsado', () => {
  localStorage.removeItem(CLAVE);
  yo = null;
  estado = null;
  document.body.className = 'jugador';
  $('mi-nombre').innerHTML = 'Trivia<span>Friki</span>';
  $('mi-avatar').classList.add('oculto');
  $('mis-puntos').textContent = '';
  ver('v-entrar');
});

// ---------- Estado ----------

socket.on('estado', (e) => {
  estado = e;
  if (e.tema && e.tema !== TEMA) aplicarTema(e.tema);
  desfase = e.ahora - Date.now();
  $('mis-puntos').textContent = `${e.yo.puntos} pts`;
  $('mi-nombre').textContent = e.yo.nombre;
  if (e.yo.avatar) { $('mi-avatar').src = rutaAvatar(e.yo.avatar); $('mi-avatar').classList.remove('oculto'); }
  pintar();
});

function pintar() {
  const e = estado;
  if (e.fase !== 'pregunta') pintadaPregunta = null;

  if (e.pausa && e.fase !== 'sala') {
    pintadaPregunta = null;
    return mensaje('⏸️', 'Pausa', 'El juego seguirá enseguida. ¡No te vayas!');
  }
  if (e.fase === 'ronda') {
    const r = e.ronda;
    return mensaje(r.doble ? '🔥' : '🎬', r.nombre, r.doble ? '¡Esta ronda vale el doble de puntos!' : `Ronda ${r.numero} de ${r.total}. Mira la tele.`, r.doble ? 'doble' : '');
  }
  if (e.fase === 'sala') {
    return mensaje('🎮', '¡Estás dentro!', 'Mira la tele. La partida empezará enseguida.');
  }
  if (e.fase === 'preparados') {
    const p = e.pregunta;
    return mensaje('⏳', `Pregunta ${p.numero}`, `${p.categoria} · ¡prepárate!`);
  }
  if (e.fase === 'pregunta') {
    const p = e.pregunta;
    if (p.respondida !== null) {
      return mensaje('🤞', '¡Respuesta enviada!', 'A ver si has acertado…');
    }
    if (pintadaPregunta !== p.numero) {
      pintadaPregunta = p.numero;
      document.body.className = 'jugador';
      $('enun').textContent = p.enunciado || '👀 Mira la tele';
      $('doble').classList.toggle('oculto', !p.doble);
      $('rejilla').innerHTML = p.opciones
        .map((t, i) => `<button class="op${i}" data-i="${i}"><span class="forma"></span><span>${esc(t)}</span></button>`)
        .join('');
      $('rejilla').querySelectorAll('button').forEach((b) => {
        b.onclick = () => {
          socket.emit('responder', Number(b.dataset.i));
          if (navigator.vibrate) navigator.vibrate(30);
          mensaje('🤞', '¡Respuesta enviada!', 'A ver si has acertado…');
        };
      });
      ver('v-botones');
    }
    return;
  }
  if (e.fase === 'revelar') {
    const r = e.resultado;
    const pos = r.posicion ? `Vas ${r.posicion}º de ${r.de}` : '';
    if (r.ultimo?.acierto) {
      if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
      return mensaje('✅', `+${r.ultimo.puntos}`, `¡Correcto! ${pos}`, 'acierto');
    }
    if (navigator.vibrate) navigator.vibrate(200);
    const titulo = r.ultimo?.opcion === null ? 'Sin respuesta' : '¡Fallaste!';
    return mensaje('❌', titulo, `Era: ${e.correcta?.texto ?? ''}. ${pos}`, 'fallo');
  }
  if (e.fase === 'ranking') {
    const r = e.resultado;
    return mensaje('📊', `Vas ${r.posicion}º`, `de ${r.de} jugadores · ${e.yo.puntos} puntos`);
  }
  if (e.fase === 'final') {
    const r = e.resultado;
    const icono = r.posicion === 1 ? '🏆' : r.posicion === 2 ? '🥈' : r.posicion === 3 ? '🥉' : '🎉';
    return mensaje(icono, `Has quedado ${r.posicion}º`, `${e.yo.puntos} puntos. ¡Feliz año nuevo!`);
  }
}

// ---------- Cuenta atrás ----------

setInterval(() => {
  if (estado?.fase === 'pregunta' && estado.pregunta) {
    const ms = estado.pregunta.restante ?? estado.pregunta.fin - (Date.now() + desfase);
    const quedan = Math.max(0, Math.ceil(ms / 1000));
    $('tiempo').textContent = `⏱ ${quedan} s`;
  }
}, 200);
