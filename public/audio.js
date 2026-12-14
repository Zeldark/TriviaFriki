// Reproductor de fragmentos para la pantalla principal.
// Ahora mismo reproduce archivos locales; Spotify se añade en el paso 3.

window.Reproductor = (() => {
  let elemento = null;
  let corte = null;

  function parar() {
    if (corte) clearTimeout(corte);
    corte = null;
    if (elemento) {
      elemento.pause();
      elemento = null;
    }
    if (window.ReproductorSpotify) window.ReproductorSpotify.parar();
  }

  async function reproducir(audio) {
    parar();
    if (!audio) return;
    const inicio = (audio.inicioMs || 0) / 1000;
    const duracion = audio.duracionMs || 15000;

    if (audio.spotify) {
      if (!window.ReproductorSpotify) throw new Error('Spotify no está configurado todavía.');
      return window.ReproductorSpotify.reproducir(audio.spotify, audio.inicioMs || 0, duracion);
    }

    elemento = new Audio(audio.archivo);
    elemento.volume = 1;
    await new Promise((ok) => {
      elemento.addEventListener('loadedmetadata', ok, { once: true });
      elemento.addEventListener('error', ok, { once: true });
    });
    try { elemento.currentTime = inicio; } catch (_) { /* algunos formatos no permiten saltar */ }
    await elemento.play();
    corte = setTimeout(parar, duracion);
  }

  // Se llama durante la cuenta atrás: deja la canción cargada para que suene al instante.
  async function preparar(audio) {
    if (audio?.spotify && window.ReproductorSpotify) {
      return window.ReproductorSpotify.preparar(audio.spotify, audio.inicioMs || 0).catch((e) => console.warn('No se pudo precargar:', e.message));
    }
  }

  return { reproducir, parar, preparar };
})();
