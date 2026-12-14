# Pociones Revueltas

Juego de combinar tres fichas iguales ambientado en el taller de una bruja. Se juega en el navegador, en el móvil o en el ordenador, sin instalar nada.

![Portada](capturas/1-portada.png)

## Cómo se juega

- **Desliza** una ficha hacia su vecina (o tócalas una tras otra) para juntar 3 o más iguales.
- Cada nivel tiene un **objetivo**: recoger ingredientes, romper telarañas o piedras, derretir hielo, espantar al gato o llegar a unos puntos. Hay que cumplirlo antes de quedarse sin movimientos.
- **Fichas especiales:**
  - 4 en línea → **ficha rayada**: limpia toda la fila o la columna.
  - Forma de L o T → **frasco explosivo**: estalla a su alrededor.
  - 5 en línea → **orbe de estrellas**: intercámbialo con una ficha para eliminar todas las de ese tipo.
  - Dos especiales juntas se combinan en efectos aún más grandes.
- **Obstáculos:** telarañas (la ficha atrapada no se mueve), piedras (dos golpes), hielo bajo las fichas (una o dos capas) y un gato que cambia de sitio cada dos movimientos.
- **Hora mágica:** al ganar, los movimientos sobrantes se convierten en fichas rayadas que dan puntos extra.
- **Potenciadores:** cuchara (quita una ficha), fuego (cuadro de 3×3) y escoba (fila entera). Se compran con las monedas que se ganan.
- 40 niveles en dos mundos: el **Bosque Encantado** (1–20) y el **Lago Helado** (21–40), con 3 estrellas en cada uno. El progreso se guarda en el navegador.
- **Regalo diario:** monedas cada día que entras; si vuelves 7 días seguidos, el séptimo trae también una ayuda de cada tipo.

| Mapa | Partida |
|---|---|
| ![Mapa](capturas/2-mapa.png) | ![Partida](capturas/4-partida.png) |

## Logotipo e icono

- El logotipo se dibuja una sola vez a alta resolución (contorno doble, relieve con degradado, brillo, gotas de poción y sombrero de bruja) y se reutiliza escalado: en la portada, con un destello que lo cruza cada 6 segundos, y en pequeño al pie de Ajustes.
- El icono de la pestaña y de la pantalla de inicio del móvil (una «P» dorada con sombrero) se genera al arrancar, sin archivos aparte.
- Comparación antes y ahora: `bocetos/logo-v1.2.png`.

## Gráficos 3D

Todos los objetos del juego (las seis fichas, las fichas rayadas, el frasco explosivo, el orbe, el gato, las piedras y el caldero) son **modelos 3D**. `js/modelos.js` los describe con funciones de distancia y los dibuja con trazado de rayos en WebGL: luz principal con sombras suaves, oclusión ambiental, brillos, reflejos del entorno, metal para la moneda y cristal con refracción para el frasco y el orbe. Cada modelo se dibuja una sola vez al empezar y se reutiliza como imagen, así que el juego va igual de fluido. Si el navegador no tiene WebGL, se usan los dibujos vectoriales de `js/art.js`.

## Cuenta y progreso

En **Ajustes › Cuenta y progreso** hay dos formas de no perder nada al cambiar de teléfono:

- **Guardado en la nube.** Cuando el juego se abre como página de Claude con una cuenta iniciada, el progreso se guarda solo en un espacio privado de esa cuenta (`data/users/<id>/progreso`), que nadie más puede leer. En otro teléfono con la misma cuenta, el progreso aparece al abrir el juego. Hasta que la nube responde no se escribe nada, así que un teléfono nuevo sin jugar nunca borra lo guardado. Si los dos teléfonos tienen progreso, se conserva lo mejor de cada uno: niveles, estrellas y récords. Monedas y ayudas vienen del que se usó por última vez, y borrar o recuperar el progreso manda sobre todo lo anterior.
- **Código de transferencia.** Funciona en cualquier sitio y sin cuenta. «Ver mi código» muestra un texto (`PR1-…`) con todo el progreso, y «Tengo un código» lo recupera en el otro teléfono. El código lleva una suma de control, así que un código incompleto o mal copiado se rechaza.

Fuera de Claude (por ejemplo, en un hosting propio) la nube no está disponible y el juego lo indica. Para tener cuentas propias con usuario y contraseña haría falta un servidor como Firebase o Supabase.

## Vidas

- El jugador tiene **5 vidas**. Pierde una cuando no supera un nivel (al pulsar Reintentar o Mapa) o cuando reinicia o sale de un nivel en el que ya ha jugado.
- Cada **5 minutos** se recupera una vida, hasta volver a 5, aunque el juego esté cerrado.
- Con 0 vidas no se puede empezar un nivel: se abre la ventana de vidas con la cuenta atrás y la opción de rellenarlas por 150 monedas.
- Las vidas se ven arriba en el mapa (corazón, número y tiempo para la siguiente) y en la ventana de cada nivel.
- `node juego-pociones/tests/vidas.cjs` comprueba todo el recorrido.

## Dificultad y estrategia

- Cada nivel tiene los movimientos justos: hay que jugar con cabeza para ganar y es posible perder.
- Niveles **Difíciles** (6, 9, 14, 17, 18, 25, 28, 33, 36, 39) y **Muy difíciles** (10, 20, 30, 40) llevan una etiqueta en el mapa y en la ventana del nivel.
- Antes de cada nivel sale un consejo pensado para sus obstáculos; al perder, otro consejo para el siguiente intento.
- La **Guía de estrategia** (desde el nivel, la pausa o Ajustes) explica las fichas especiales, las combinaciones y consejos generales.
- Los movimientos y las estrellas se calibran con `tests/dificultad.cjs`, que juega cada nivel con un bot: `node tests/dificultad.cjs` propone movimientos, `FIJO=1 node tests/dificultad.cjs` mide los actuales (normal ≈ 85-100 % de victorias para un jugador con estrategia, difícil ≈ 55-80 %, muy difícil ≈ 45-70 %; jugando al azar casi siempre se pierde).

## Abrirlo

Es una página estática: basta con servir esta carpeta con cualquier servidor web y abrir `index.html`.

```bash
cd juego-pociones && python3 -m http.server 8080
```

Después se abre `http://localhost:8080` en el navegador.

## Estructura

| Archivo | Qué hace |
|---|---|
| `js/engine.js` | Motor del tablero: combinaciones, fichas especiales, gravedad, obstáculos, mezclas y la secuencia de cada jugada. No dibuja nada. |
| `js/modelos.js` | Modelos 3D de los objetos (WebGL, trazado de rayos). |
| `js/cuenta.js` | Cuenta: guardado en la nube y código de transferencia. |
| `js/levels.js` | Los 40 niveles y los dos mundos: plano, colores, movimientos, objetivos y puntos para las estrellas. |
| `js/art.js` | Todas las ilustraciones, dibujadas con código en canvas (sin imágenes). |
| `js/audio.js` | Efectos y música generados en el navegador (sin archivos de sonido). |
| `js/game.js` | Pantallas, animaciones, controles, menús, tienda y progreso guardado. |
| `fonts/` | Lilita One y Nunito, con su licencia SIL Open Font License. |
| `bocetos/` | Las imágenes de las tres ideas propuestas antes de elegir esta. |

## Pruebas

```bash
node --test juego-pociones/tests/engine.test.cjs
```

Comprueba las reglas del motor y juega todos los niveles con un jugador automático: falla si alguna casilla queda sin rellenar, si aparece una ficha duplicada o si el tablero se queda sin jugadas.

```bash
node juego-pociones/tests/calibrate.cjs 30
```

Juega 30 partidas de cada nivel y muestra el porcentaje de victorias y los puntos, para ajustar la dificultad y las estrellas.

```bash
node juego-pociones/tests/e2e.cjs
```

Abre el juego en Chromium con cuatro tamaños de pantalla (móvil, móvil pequeño, tableta y ordenador), lo recorre con toques simulados (portada, mapa, partida, potenciador, pausa, victoria, derrota, tienda y ajustes) y falla si aparece cualquier error en la consola. Las capturas se guardan en `tests/capturas/`. Necesita Playwright.

```bash
node juego-pociones/tests/cuenta.cjs
node juego-pociones/tests/vidas.cjs
node juego-pociones/tests/ventanas.cjs /tmp/ventanas
node juego-pociones/tests/aleatorio.cjs 1 600
```

`ventanas.cjs` abre todas las ventanas del juego (regalo, tienda, cuenta, ajustes, nivel, pausa, derrota y victoria) y guarda una captura de cada una.

`cuenta.cjs` comprueba el código de transferencia (copiar, borrar, recuperar y rechazar un código dañado) y la nube con dos «teléfonos» simulados.

Prueba de estrés: un jugador aleatorio toca botones y casillas sin parar, cambia el tamaño de la ventana y simula cambios de pestaña. Falla si aparece un error en la consola o si el juego se queda bloqueado. El primer número es la semilla (cada una hace una partida distinta) y el segundo, la cantidad de acciones.

## Versión de un solo archivo

```bash
node juego-pociones/build.cjs
```

Genera `dist/index.html`, con fuentes y código incluidos dentro. Se abre con doble clic, sin servidor.
