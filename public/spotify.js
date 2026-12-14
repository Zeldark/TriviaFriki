// Reproducción de fragmentos con Spotify Premium (Web Playback SDK).
// El PC principal se convierte en un "altavoz" de Spotify llamado TriviaFriki
// y le pedimos que reproduzca cada canción desde el segundo elegido.

window.ReproductorSpotify = (() => {
  const CLAVE = 'triviafriki-spotify';
  const AMBITOS = 'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state';
  const REDIRECCION = `${location.origin}/callback`;

  let clientId = null;
  let player = null;
  let deviceId = null;
  let listo = null; // promesa que se resuelve con el deviceId
  let corte = null;
  let preparado = null; // uri ya cargada y en pausa
  const oyentes = new Set();

  // ---------- Tokens ----------

  const guardados = () => JSON.parse(localStorage.getItem(CLAVE) || 'null');
  const guardar = (t) => localStorage.setItem(CLAVE, JSON.stringify(t));

  function aleatorio(n) {
    const a = new Uint8Array(n);
    crypto.getRandomValues(a);
    return btoa(String.fromCharCode(...a)).replace(/[+/=]/g, '').slice(0, n);
  }

  async function sha256b64(texto) {
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
    return btoa(String.fromCharCode(...new Uint8Array(h))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function iniciarSesion() {
    if (!clientId) throw new Error('Falta el Client ID de Spotify.');
    const verificador = aleatorio(64);
    sessionStorage.setItem('spotify-verificador', verificador);
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: REDIRECCION,
      scope: AMBITOS,
      code_challenge_method: 'S256',
      code_challenge: await sha256b64(verificador),
    });
    location.href = `https://accounts.spotify.com/authorize?${params}`;
  }

  async function pedirToken(cuerpo) {
    const r = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, ...cuerpo }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error_description || d.error || 'Error al pedir el token');
    const anterior = guardados();
    const t = {
      access: d.access_token,
      refresh: d.refresh_token || anterior?.refresh,
      caduca: Date.now() + (d.expires_in - 60) * 1000,
    };
    guardar(t);
    return t;
  }

  // Llamado desde /callback al volver de Spotify.
  async function completarSesion(code) {
    const verificador = sessionStorage.getItem('spotify-verificador');
    return pedirToken({ grant_type: 'authorization_code', code, redirect_uri: REDIRECCION, code_verifier: verificador });
  }

  async function token() {
    let t = guardados();
    if (!t) throw new Error('Spotify no está conectado.');
    if (Date.now() > t.caduca) t = await pedirToken({ grant_type: 'refresh_token', refresh_token: t.refresh });
    return t.access;
  }

  function cerrarSesion() {
    localStorage.removeItem(CLAVE);
    if (player) player.disconnect();
    player = null;
    deviceId = null;
    listo = null;
    avisar();
  }

  // ---------- Reproductor ----------

  function cargarSdk() {
    if (window.Spotify) return Promise.resolve();
    return new Promise((ok, mal) => {
      window.onSpotifyWebPlaybackSDKReady = ok;
      const s = document.createElement('script');
      s.src = 'https://sdk.scdn.co/spotify-player.js';
      s.onerror = () => mal(new Error('No se pudo cargar Spotify (¿hay internet?)'));
      document.head.appendChild(s);
    });
  }

  function conectar() {
    if (listo) return listo;
    listo = (async () => {
      await token();
      await cargarSdk();
      player = new Spotify.Player({
        name: 'TriviaFriki',
        getOAuthToken: (cb) => token().then(cb).catch((e) => console.error(e)),
        volume: 1,
      });
      const id = await new Promise((ok, mal) => {
        player.addListener('ready', ({ device_id }) => ok(device_id));
        player.addListener('initialization_error', ({ message }) => mal(new Error(message)));
        player.addListener('authentication_error', ({ message }) => mal(new Error(`Autenticación: ${message}`)));
        player.addListener('account_error', () => mal(new Error('Hace falta una cuenta Premium.')));
        player.connect();
      });
      deviceId = id;
      player.addListener('not_ready', () => { deviceId = null; avisar(); });
      player.addListener('ready', ({ device_id }) => { deviceId = device_id; avisar(); });
      avisar();
      return id;
    })();
    listo.catch(() => { listo = null; avisar(); });
    return listo;
  }

  async function api(ruta, metodo = 'PUT', cuerpo) {
    const r = await fetch(`https://api.spotify.com/v1${ruta}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    if (!r.ok && r.status !== 204) {
      let msg = `Spotify respondió ${r.status}`;
      try { msg = (await r.json()).error?.message || msg; } catch (_) {}
      throw new Error(msg);
    }
  }

  // Busca una canción por texto (p. ej. 'track:"Tank!" artist:Seatbelts') y recuerda el resultado.
  const CLAVE_CACHE = 'triviafriki-spotify-cache';
  const cache = JSON.parse(localStorage.getItem(CLAVE_CACHE) || '{}');
  const CLAVE_DUR = 'triviafriki-spotify-duraciones';
  const duraciones = JSON.parse(localStorage.getItem(CLAVE_DUR) || '{}');
  // Si la canción es más corta que inicio + fragmento, empezamos antes para que suene entera.
  async function inicioSeguro(uri, inicioMs, duracionMs) {
    if (!inicioMs) return 0;
    if (!duraciones[uri]) {
      try {
        const r = await fetch(`https://api.spotify.com/v1/tracks/${uri.split(':').pop()}`, { headers: { Authorization: `Bearer ${await token()}` } });
        if (r.ok) { duraciones[uri] = (await r.json()).duration_ms; localStorage.setItem(CLAVE_DUR, JSON.stringify(duraciones)); }
      } catch (_) {}
    }
    const d = duraciones[uri];
    return d && inicioMs + duracionMs > d ? Math.max(0, d - duracionMs - 2000) : inicioMs;
  }

  async function resolver(busqueda) {
    if (cache[busqueda]) return cache[busqueda];
    const r = await fetch(`https://api.spotify.com/v1/search?${new URLSearchParams({ q: busqueda, type: 'track', limit: '10', market: 'from_token' })}`, {
      headers: { Authorization: `Bearer ${await token()}` },
    });
    if (!r.ok) throw new Error(`Búsqueda en Spotify falló (${r.status})`);
    const d = await r.json();
    // Solo canciones que se pueden reproducir en tu país.
    const items = (d.tracks?.items || []).filter((t) => t.is_playable !== false);
    const uri = items[0]?.uri;
    if (!uri) throw new Error('Canción no encontrada en Spotify');
    duraciones[uri] = items[0].duration_ms;
    localStorage.setItem(CLAVE_DUR, JSON.stringify(duraciones));
    cache[busqueda] = uri;
    localStorage.setItem(CLAVE_CACHE, JSON.stringify(cache));
    return uri;
  }

  // Comprueba muchas búsquedas sin enseñar nada: solo devuelve cuáles fallan.
  async function comprobar(busquedas, alAvanzar) {
    const fallos = [];
    let hechas = 0;
    for (const { id, buscar } of busquedas) {
      try { await resolver(buscar); } catch (_) { fallos.push(id); }
      alAvanzar?.(++hechas, busquedas.length);
    }
    return fallos;
  }

  function normalizarUri(id) {
    if (id.startsWith('spotify:track:')) return id;
    const m = id.match(/track\/([A-Za-z0-9]+)/);
    return `spotify:track:${m ? m[1] : id}`;
  }

  // Carga la canción en silencio y en pausa, para que luego arranque sin retraso.
  let preparando = null;
  function preparar(id, inicioMs, duracionMs = 15000) {
    preparando = prepararYa(id, inicioMs, duracionMs).catch((e) => {
      preparado = null;
      throw e;
    }).finally(() => { preparando = null; });
    return preparando;
  }
  async function prepararYa(id, inicioMs, duracionMs) {
    const uri = normalizarUri(id);
    inicioMs = await inicioSeguro(uri, inicioMs, duracionMs);
    const dev = await conectar();
    await player.setVolume(0);
    await api(`/me/player/play?device_id=${dev}`, 'PUT', { uris: [uri], position_ms: inicioMs });
    await new Promise((r) => setTimeout(r, 700));
    await player.pause();
    await player.seek(inicioMs);
    await player.setVolume(1);
    preparado = `${uri}@${inicioMs}`;
  }

  async function reproducir(id, inicioMs, duracionMs) {
    // Si la precarga sigue en marcha, la esperamos (máx. 4 s) para que no nos pause la canción.
    if (preparando) await Promise.race([preparando.catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
    parar();
    const uri = normalizarUri(id);
    inicioMs = await inicioSeguro(uri, inicioMs, duracionMs);
    const dev = await conectar();
    await player.setVolume(1);
    if (preparado === `${uri}@${inicioMs}`) {
      await player.resume();
      // Comprobamos que de verdad suena; si no, la pedimos de nuevo.
      await new Promise((r) => setTimeout(r, 600));
      const st = await player.getCurrentState();
      if (!st || st.paused) await api(`/me/player/play?device_id=${dev}`, 'PUT', { uris: [uri], position_ms: inicioMs });
    } else {
      await api(`/me/player/play?device_id=${dev}`, 'PUT', { uris: [uri], position_ms: inicioMs });
    }
    preparado = null;
    corte = setTimeout(() => player && player.pause(), duracionMs);
  }

  function parar() {
    if (corte) clearTimeout(corte);
    corte = null;
    if (player && deviceId) player.pause().catch(() => {});
  }

  // ---------- Estado para la interfaz ----------

  function estado() {
    if (!clientId) return 'sin-config';
    if (!guardados()) return 'desconectado';
    return deviceId ? 'listo' : 'conectando';
  }
  function avisar() { oyentes.forEach((f) => f(estado())); }
  function alCambiar(f) { oyentes.add(f); f(estado()); }

  function configurar(id) {
    clientId = id || null;
    avisar();
    if (clientId && guardados()) conectar().catch((e) => console.warn('Spotify:', e.message));
  }

  return {
    configurar, resolver, comprobar, iniciarSesion, completarSesion, cerrarSesion, conectar,
    preparar, reproducir, parar, estado, alCambiar,
    activar: () => player?.activateElement?.(),
  };
})();
