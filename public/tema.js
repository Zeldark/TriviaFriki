// Temas visuales: iconos, fondo y colores. Lo elige el host y lo reciben los móviles.
const TEMAS = { arcade: 'Party Arcade', pixel: 'Pixel neón', plato: 'Plató', cartoon: 'Cartoon', popart: 'Pop-art' };
let TEMA = TEMAS[localStorage.getItem('triviafriki-estilo')] ? localStorage.getItem('triviafriki-estilo') : 'arcade';

function rutaIco(nombre, tema = TEMA) { return `/temas/${tema}/${nombre}.webp`; }
function ico(nombre, clase = '') { return `<img class="ico ${clase}" data-ico="${nombre}" src="${rutaIco(nombre)}" alt="">`; }

function aplicarTema(t) {
  if (!TEMAS[t]) return;
  TEMA = t;
  localStorage.setItem('triviafriki-estilo', t);
  document.documentElement.dataset.tema = t;
  document.documentElement.style.setProperty('--fondo-img', `url(/temas/${t}/fondo.jpg)`);
  document.querySelectorAll('img[data-ico]').forEach((i) => { i.src = rutaIco(i.dataset.ico); });
}
aplicarTema(TEMA);
