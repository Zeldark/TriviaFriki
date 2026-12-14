# TriviaFriki 🎮🎵

Trivia friki para jugar en grupo: el PC se conecta a la tele y hace de pantalla, y cada uno juega desde su móvil escaneando un QR. Preguntas de videojuegos, anime, series y películas con música, imágenes y texto. Puntos por acertar y por rapidez.

> ⚠️ **Si vas a jugar, no abras la carpeta `data/`**: ahí está el banco de preguntas.

## Cómo ponerlo en marcha (la primera vez)

### 1. Instala Node.js (una sola vez por PC)

Node.js es el programa que hace funcionar el servidor del juego.

1. Entra en **https://nodejs.org**
2. Descarga la versión que pone **LTS** (es la recomendada).
3. Abre el instalador y dale a *Siguiente* en todo, sin cambiar nada.

Sirve igual en **Windows** y en **Mac**.

### 2. Descarga el juego

1. En la página del repositorio en GitHub, pulsa el botón verde **Code** y luego **Download ZIP**.
2. Descomprime el ZIP donde quieras (por ejemplo, en el Escritorio).

### 3. Arranca el juego

- **Windows**: doble clic en `iniciar-windows.bat`.
- **Mac**: clic derecho en `iniciar-mac.command` y luego **Abrir** (la primera vez Mac pide confirmación).

Se abre una ventana negra (no la cierres mientras jugáis) y, tras unos segundos, el navegador con la **pantalla principal**. La primera vez tarda un poco más porque descarga lo que necesita.

**Windows**: si aparece un aviso del Firewall, marca **Redes privadas** y pulsa **Permitir**. Sin esto los móviles no podrán entrar.

La primera vez que arranca, el juego descarga solo las imágenes de las preguntas (tarda unos minutos y necesita internet). Arriba a la derecha de la pantalla verás «imágenes 40/42» o similar. Las preguntas con imagen que aún no estén descargadas simplemente no salen.

### 4. Conecta Spotify (para las preguntas de música)

Hace falta una cuenta **Spotify Premium** y abrir la pantalla principal en **Chrome** o **Edge**.

1. En la pantalla principal, junto a «Spotify», pulsa **Conectar** e inicia sesión.
2. Pulsa **Comprobar canciones**: te dice cuántas canciones encuentra, sin enseñarte cuáles.
3. Si quieres, pega el enlace de cualquier canción y pulsa **▶ Probar** para comprobar que suena.

### 5. A jugar

1. Pon el navegador a pantalla completa en la tele (tecla **F11** en Windows, **Ctrl+Cmd+F** en Mac).
2. Cada jugador escanea el QR con la cámara del móvil. **Tienen que estar en la misma wifi que el PC.**
3. Elige el número de preguntas y los segundos por pregunta, y pulsa **¡Empezar!**
4. Para avanzar: botón **Siguiente**, o las teclas **Espacio** o **Enter**.

## Si algo falla

| Problema | Solución |
| --- | --- |
| El móvil no abre la página del QR | Comprueba que el móvil está en la misma wifi (no en datos). En Windows, revisa que la wifi esté marcada como **red privada** y que el Firewall permite Node.js. |
| Hay varias direcciones IP | Debajo del QR aparece un selector: prueba otra red. |
| Un móvil se ha bloqueado o recargado | Al volver a abrir la página entra solo, con sus puntos. |
| La pantalla dice que solo se abre desde el PC | La pantalla principal tiene que abrirse en el mismo PC: `http://127.0.0.1:3000/host` |

## Para desarrolladores

```bash
npm install
npm start
```

- `server.js`: servidor (Express + Socket.IO) y lógica del juego.
- `lib/preguntas.js`: carga y valida el banco de preguntas (formato documentado en el propio archivo).
- `public/`: pantalla principal (`host.*`), mando del móvil (`play.*`), reproductor (`audio.js`) y estilos.
- `data/`: banco de preguntas. `banco.dat` está codificado para que no se lea por accidente; `prueba.json` solo se usa si no existe el banco.
- `media/`: imágenes y audios locales.
- `docs/PROMPT.md`: prompt maestro del proyecto.
