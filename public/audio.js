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

    if (audio.spotify || audio.buscar) {
      if (!window.ReproductorSpotify) throw new Error('Spotify no está configurado todavía.');
      const id = audio.spotify || (await window.ReproductorSpotify.resolver(audio.buscar));
      return window.ReproductorSpotify.reproducir(id, audio.inicioMs || 0, duracion);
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
    if ((audio?.spotify || audio?.buscar) && window.ReproductorSpotify) {
      try {
        const id = audio.spotify || (await window.ReproductorSpotify.resolver(audio.buscar));
        await window.ReproductorSpotify.preparar(id, audio.inicioMs || 0, audio.duracionMs || 15000);
      } catch (e) {
        console.warn('No se pudo precargar:', e.message);
      }
    }
  }

  return { reproducir, parar, preparar };
})();
