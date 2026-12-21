# 🏃 Obby Aventura: juego de Roblox

Un obby (carrera de obstáculos) que **se construye solo** al darle a Play. No hace falta modelar nada.

## Qué incluye
- 🌍 **3 mundos** que se desbloquean al llegar a la meta del anterior (32 etapas en total):

  | Mundo | Etapas | Cómo es |
  |---|---|---|
  | 🌳 Pradera | 12 | El obby clásico: saltos, lava, trampolines, cintas, péndulos… |
  | ❄️ Hielo | 10 | Niebla, agua helada y **carámbanos** que caen (la sombra azul avisa dónde) |
  | 🚀 Espacio | 10 | De noche, **gravedad baja** (saltas flotando) y **láseres** que se encienden y apagan |

  - El botón **🌍 Mundos** te lleva a cualquier mundo que ya hayas desbloqueado.
  - Cada mundo tiene su salida, su cronómetro, su tablero de récords y su tienda.
  - El premio de cada meta crece: 25, 50 y 75 monedas.
- 🧱 **11 tipos de obstáculo**:
  - 🟦 **Saltos**: plataformas cada vez más pequeñas y separadas
  - 🔥 **Lava**: un pasillo con franjas de lava que hay que saltar
  - 🤸 **Trampolines**: te lanzan hacia plataformas altas
  - 🌀 **Barra giratoria**: un disco con una barra mortal que gira
  - ➡️ **Cintas transportadoras**: te empujan hacia los lados o hacia atrás (las franjas blancas muestran hacia dónde)
  - 🧊 **Plataformas que desaparecen**: se borran poco después de pisarlas
  - 🚡 **Plataformas móviles**: una te lleva por encima de un gran hueco y otras van de lado a lado
  - 🪜 **Escalera**: hay que trepar para subir
  - 🪓 **Péndulos**: hachas de lava que se balancean sobre un puente estrecho
  - 🧊 **Carámbanos** (Hielo): picos que caen del techo
  - 🔴 **Láseres** (Espacio): rayos que solo matan cuando están encendidos
- ✅ **Checkpoints**: al morir vuelves a la última etapa que alcanzaste
- 🪙 **Monedas** para recoger y 🏁 **meta** con premio
- 🏆 **Tabla de puntos** (Etapa, Monedas y Mundo desbloqueado)
- 💾 **Guardado del progreso** entre partidas
- 📢 Avisos en pantalla y botón para **volver al inicio**
- 🛒 **Tienda de monedas**: se abre con el botón de la pantalla o en el puesto dorado de la zona de inicio.
  Lo que compras se guarda y puedes equiparlo o quitarlo cuando quieras:

  | Artículo | Precio | Efecto |
  |---|---|---|
  | 💡 Aura brillante | 10 | Brillas con una luz de color |
  | 🌈 Rastro arcoíris | 20 | Dejas un rastro de colores al correr |
  | ⚡ Zapatillas veloces | 50 | Corres un 50% más rápido |
  | 🦘 Súper salto | 80 | Saltas mucho más alto |
- ⏱️ **Cronómetro y récords**:
  - El reloj arranca al cruzar la línea verde de **SALIDA** desde el inicio y se para en la **META**.
  - Morir no lo reinicia: vuelves al checkpoint y el reloj sigue corriendo.
  - Cada jugador tiene su **récord personal en cada mundo**, que se guarda.
  - En cada mundo hay un **tablero con los 10 mejores tiempos**, junto a la salida.
  - Para volver a competir, pulsa **↺ Volver al inicio**: te lleva al principio del mundo en el que estás.
- 💎 **Pases con Robux** (en la tienda, sección «Pases con Robux»):
  - ⭐ **VIP** (pase de juego): doble de monedas, etiqueta «⭐ VIP» sobre la cabeza y brillo dorado
  - 🛒 **Pack completo** (pase de juego): todos los artículos de la tienda
  - ⏭️ **Saltar etapa** (producto, se puede comprar muchas veces): te lleva al siguiente checkpoint; esa carrera no cuenta para récords
- 🎵 **Música y sonidos**:
  - Música alegre de fondo, con un botón **🔊 Música** para silenciarla.
  - Efectos para monedas, checkpoints, salida, meta, nuevo récord, compras y botones.
  - Las plataformas que desaparecen crujen, y ese sonido lo oyen los jugadores que están cerca.
  - Usa sonidos que trae Roblox, así que funciona sin subir nada.
    Si quieres una canción de verdad, busca una en **Toolbox → Audio**, copia su ID y ponlo en
    `MUSICA_ID` al principio de la sección de música de `ObbyPantalla.client.lua` (por ejemplo `"rbxassetid://1234567890"`).

## La forma más fácil: abrir el archivo del juego
Descarga `ObbyAventura.rbxlx` y ábrelo con doble clic, o en Studio con **Archivo → Abrir desde archivo**.
Ya trae los dos scripts en su sitio: solo tienes que pulsar **Play** ▶️.

## Cómo instalarlo a mano en Roblox Studio (unos 5 minutos)

1. Abre **Roblox Studio** y crea un juego nuevo con la plantilla **Baseplate**.
2. En el panel **Explorer**, pasa el ratón por encima de **ServerScriptService**, pulsa **+** y elige **Script**.
   Borra lo que trae y pega todo el contenido de `ObbyServidor.server.lua`.
3. Abre **StarterPlayer** → pasa el ratón por **StarterPlayerScripts** → **+** → **LocalScript**.
   Borra lo que trae y pega todo el contenido de `ObbyPantalla.client.lua`.
4. Pulsa **Play** ▶️. El mapa aparece solo y apareces en la salida.

### Para que funcione el guardado
Primero publica el juego (**File → Publish to Roblox**). Después ve a **Home → Game Settings → Security** y activa
**Enable Studio Access to API Services**. Sin esto el juego funciona igual, pero no guarda el progreso.

## Cómo activar los pases con Robux
Los pases solo funcionan cuando el juego está publicado en Roblox.
1. Publica el juego: **Archivo → Publicar en Roblox**.
2. Entra en **create.roblox.com → Creaciones**, abre tu experiencia y ve a **Monetización → Pases**.
   Crea un pase «VIP» y otro «Pack completo» (subes una imagen, le pones nombre y luego, en **Ventas**, lo pones a la venta con un precio).
3. Copia el **ID** de cada pase: es el número que aparece en el enlace o en el menú «⋯ → Copiar ID del recurso».
4. En **Monetización → Productos de desarrollador**, crea «Saltar etapa» y copia su ID.
5. En `ObbyServidor`, busca la lista `PASES` y cambia cada `RobloxId = 0` por su número. Por ejemplo: `RobloxId = 123456789`.
6. Vuelve a publicar. En Studio las compras son de prueba y no te cobran Robux.

## Cómo personalizarlo
Al principio de `ObbyServidor.server.lua` está el bloque `CONFIG`:

| Opción | Qué hace |
|---|---|
| `SEMILLA` | Cambia el número y obtendrás un mapa distinto |
| `MONEDAS_POR_META` | Premio por terminar |
| `SEGUNDOS_MONEDA` | Tiempo en que reaparece una moneda |
| `GUARDAR_PROGRESO` | `true` o `false` |

También puedes cambiar los colores de la lista `COLORES`, y los nombres y precios de la tienda en la lista `ARTICULOS`.

Los mundos están en la lista `MUNDOS`. De cada uno puedes cambiar el nombre, el número de etapas (`Etapas`), el orden de los obstáculos (`Orden`), los colores, la gravedad y la dificultad inicial. Para añadir un cuarto mundo, copia uno de los bloques y cambia su `Origen` (por ejemplo `Vector3.new(1200, 20, 0)`).

## Ideas para seguir mejorándolo
- Más mundos: lava volcánica, ciudad, caramelos…
- Misiones diarias con premios

## Para desarrolladores
`default.project.json` es un proyecto de [Rojo](https://rojo.space). Para volver a generar el archivo del juego después de cambiar los scripts:
```bash
rojo build default.project.json -o ObbyAventura.rbxlx
```
