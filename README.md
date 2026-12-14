# VIRALCLIP AI

Plataforma web que convierte videos largos en clips verticales (9:16) para TikTok, YouTube Shorts e Instagram Reels, con detección de los mejores momentos, subtítulos automáticos y suscripciones de pago con PayPal.

## Qué hace (MVP)

| Función | Cómo funciona de verdad |
|---|---|
| Registro e inicio de sesión | Contraseñas con scrypt, sesiones en cookie `HttpOnly`, límite de intentos por cliente, protección CSRF por origen y aceptación obligatoria de términos. |
| Verificación del correo | Con SMTP configurado, al registrarse llega un enlace (válido 24 h, se puede reenviar). Hasta confirmarlo no se pueden subir videos. Sin SMTP, las cuentas se dan por verificadas. |
| Cuenta | Recuperar contraseña por correo (enlace de un solo uso, válido 1 hora), cambiar contraseña (cierra las demás sesiones) y eliminar la cuenta (cancela antes la suscripción en PayPal y borra todos los archivos). |
| Páginas legales | Términos, Privacidad y Reembolsos, que describen cómo funciona realmente la plataforma. Usan `LEGAL_NAME`, `LEGAL_COUNTRY` y `CONTACT_EMAIL`. **Deben revisarse con un abogado.** |
| Subir videos | Desde computadora o teléfono (`accept="video/*"`), con barra de progreso. ffprobe valida que sea un video real. |
| Detectar mejores momentos | **Con IA:** OpenAI Whisper transcribe con tiempos por palabra; Claude (`claude-opus-5-5`) lee la transcripción y elige los clips con título, razón y puntuación (salida JSON validada en el servidor). **Sin claves de IA:** análisis de intensidad de audio, mostrado como "Análisis de audio", nunca como IA. |
| Recortar | El usuario ajusta inicio y fin (o usa la posición del reproductor) y crea clips manuales. |
| Subtítulos automáticos | Subtítulos ASS estilo karaoke quemados con ffmpeg/libass, a partir de la transcripción. |
| Enlaces de cualquier plataforma | Pega el enlace de un video o directo de YouTube, TikTok, Facebook, Instagram, X, Twitch, Kick, Vimeo, Dailymotion y más de 1000 sitios (o un enlace directo .mp4/.m3u8). El servidor lo descarga con yt-dlp (hasta 1080p), comprueba la duración del plan y lo analiza igual que una subida. Nunca abre direcciones internas (localhost, red local). Las plataformas con protección DRM (Netflix, ViX Premium, Disney+, Prime Video, Peacock…) no se pueden descargar: se explica y se pide subir el archivo. |
| Generación rápida | El fondo desenfocado se calcula a tamaño reducido (más del doble de rápido), se generan 2 clips a la vez en equipos de 4 núcleos o más, los clips de un directo en curso pasan delante en la cola y, si el equipo tiene tarjeta gráfica (NVIDIA, Intel o AMD), se usa para codificar (`VIDEO_ENCODER=auto`). Si la tarjeta falla, se vuelve al procesador. |
| Subtítulos sincronizados | Transcripción con whisper-large-v3; se descartan las frases que Whisper se inventa con música o ruido, las palabras repetidas o fuera de orden, y nunca se muestran dos frases a la vez. Si el audio empieza un poco después que el video, se respeta ese hueco. |
| Clips al instante en directos | Si el enlace es un directo en curso (de cualquier plataforma compatible), se graba de forma continua y un radar lo vigila: cada 4 s mide el sonido y detecta los picos (gritos, aplausos, risas, peleas, golazos) frente a lo normal de ese directo; cada ~25 s transcribe lo nuevo; la IA revisa cada pico en cuanto tiene la reacción y, cada 2 min, repasa lo último por si hubo algo viral sin ruido (una confesión, una revelación, una frase). Cada momento aceptado se convierte en clip con lo que lo provoca y la reacción completa, y se genera al momento directamente desde la grabación (sin esperar a tramos): suele estar listo 20-40 s después de ocurrir. Sin IA, los clips se cortan alrededor de cada pico de sonido. Se para al terminar el directo, al pulsar «Detener directo» o al llegar al máximo del plan. Si no se puede conectar, actualiza yt-dlp (`yt-dlp -U`) y pulsa «Volver a conectar con el directo». |
| Grabar un tramo de un directo | Alternativa: graba 5, 10, 15, 30 o 60 min (según el plan) y después saca todos los clips juntos. |
| Galería de clips | Hasta 40 momentos por video, ordenados por potencial; se reproducen al pasar el ratón y se descargan o editan desde la tarjeta. |
| Formato 9:16 | "Seguir a quien habla" (por defecto, a pantalla completa 9:16 sin bandas: detecta a las personas con un detector de cuerpos incluido en `models/` (funciona aunque lleven gafas, se tapen la boca o estén de perfil) y sitúa su cabeza con el detector de caras; descarta las que no se mueven (carteles, fotos), encuadra a la persona que está hablando por el movimiento de su boca y la sigue con una cámara suave; sin caras visibles sigue la zona con movimiento y, si no hay ninguna clara, encuadra el centro; en el editor de cada clip se indica qué hizo el encuadre), "Plano completo", "Recortar centro" o "Fondo desenfocado". 720p (gratis) o 1080p (Pro). |
| Vista previa y descarga | Reproductor del original para revisar fragmentos y del clip final; descarga MP4 (H.264 + AAC, `faststart`). |
| Estilos de subtítulos | 19 plantillas tipo redes: Karaoke amarillo, Viral verde, Marcador rosa y morado (caja de color detrás de la palabra que se dice), Palabra a palabra, Titular, Manuscrito, Simple blanco, Caja negra, Cómic, Bestia, Neón (brillo), Limpio, Burbuja amarilla, Impacto rojo, Gamer, Rotulador, Pop 3D y Elegante; con animación «pop» y posición abajo o al centro. Las fuentes van incluidas en `public/fonts` (licencias SIL OFL y Apache 2.0, ver `OFL.txt`; todas gratuitas y de uso comercial), así se ven igual en Windows, Mac y Linux. |
| Descarga en ZIP | Todos los clips listos de un proyecto en un solo ZIP (streaming, sin cargar los videos en memoria). |
| Progreso y prioridad | El porcentaje del render sale de ffmpeg en tiempo real. En la cola, los trabajos de usuarios Pro van primero. |
| Texto para publicar (IA) | En cada clip, Claude escribe título, descripción y hashtags a partir de lo que se dice en él; se puede editar, copiar y regenerar. Límite diario: 5 (Gratis) / 100 (Pro). Requiere transcripción y `ANTHROPIC_API_KEY`. |
| Publicar en redes | Cada usuario conecta su YouTube, Facebook (páginas), Instagram (cuenta profesional) y TikTok en **Cuenta → Redes sociales** con el inicio de sesión oficial de cada red, y pulsa **📤 Publicar** en un clip: elige dónde, título, descripción, hashtags y privacidad. La subida va en segundo plano y debajo del clip se ve el estado y el enlace a la publicación. Los permisos se guardan cifrados. Hay que registrar una app gratuita en cada red: ver [docs/REDES-SOCIALES.md](docs/REDES-SOCIALES.md). |
| Editar subtítulos | Antes de generar el clip se corrige el texto de cada frase manteniendo los tiempos (la transcripción automática comete errores). |
| Historial | Lista de proyectos con estado, miniatura y clips; se pueden renombrar y borrar (se eliminan los archivos). |
| Retención | En el plan gratis, cada proyecto se borra automáticamente a los 30 días (se avisa en el panel y en el proyecto). Pro lo conserva mientras esté activo y 30 días después. Revisión cada 6 horas. |
| Panel de administración | Para los correos de `ADMIN_EMAILS`: ingreso mensual estimado, suscripciones, usuarios, uso, cola de trabajos, almacenamiento, estado de los servicios y errores recientes. Solo lectura. |
| Operación | `GET /healthz` (base de datos, ffmpeg y disco; 503 si algo falla), subidas pausadas si queda poco disco (`MIN_FREE_DISK_MB`), copias automáticas de la base de datos y apagado ordenado que espera los renders en curso. |
| Compartir y SEO | Etiquetas Open Graph y Twitter con imagen propia (`og.jpg`, 1200×630), `robots.txt` y `sitemap.xml` generados con `PUBLIC_URL`. |
| Planes y pagos | Gratis / Pro mensual US$9.99 / Pro anual US$79.99 con PayPal Subscriptions, **verificadas en el servidor** (ver abajo). |

### Límites por plan (se aplican en el servidor, `src/plans.js`)

| | Gratis | Pro (mensual o anual) |
|---|---|---|
| Videos al mes | 3 | 60 |
| Duración máxima | 10 min | 120 min |
| Tamaño máximo | 300 MB | 4 GB |
| Clips generados por video | 3 | 20 |
| Resolución | 720×1280 | 1080×1920 |
| Marca de agua | Sí | No |
| Conservación de proyectos | 30 días | Mientras Pro esté activo (+30 días) |
| Textos para publicar con IA | 5 al día | 100 al día |

Borrar un proyecto no devuelve cupo mensual.

## Requisitos

- Node.js 20 o superior (probado con 22).
- ffmpeg y ffprobe 6 o superior, compilados con libass y libfreetype, y la fuente DejaVu Sans.
  - Ubuntu/Debian: `sudo apt install ffmpeg fonts-dejavu-core`
  - macOS: `brew install ffmpeg`
  - Windows: instala ffmpeg desde https://ffmpeg.org/download.html y añádelo al PATH.
- Opcional, para crear proyectos pegando un enlace de YouTube: [yt-dlp](https://github.com/yt-dlp/yt-dlp).
  - Windows: `winget install yt-dlp.yt-dlp` · macOS: `brew install yt-dlp` · Linux: `pipx install yt-dlp`
  - Si no está en el PATH, indica su ruta con `YTDLP_PATH`. Sin yt-dlp, la opción de enlace aparece desactivada.
  - Úsalo solo con videos propios o que tengas permiso para reutilizar.

## Ejecutar en tu computadora

```bash
cd viralclip
npm install
cp .env.example .env      # edita las claves que tengas
npm start                 # http://localhost:3000
```

Al arrancar, la consola indica qué servicios están activos:

```
VIRALCLIP AI escuchando en http://localhost:3000 (puerto 3000)
  Transcripción/subtítulos (OpenAI): NO configurado
  Detección de momentos con IA (Claude): NO configurado → análisis de audio
  Pagos PayPal (sandbox): NO configurado
```

Sin claves, la app funciona igual (subir, detectar por audio, recortar, 9:16, descargar) y le explica al usuario qué no está disponible. No simula nada.

### Activar la IA

1. **Claude (momentos):** crea una clave en https://console.anthropic.com → `ANTHROPIC_API_KEY=...`
2. **Whisper (transcripción y subtítulos):** crea una clave en https://platform.openai.com/api-keys → `OPENAI_API_KEY=...`

**Opción gratuita para empezar — Groq:** crea una clave en https://console.groq.com (API Keys) y ponla en `GROQ_API_KEY=...`. Groq ofrece Whisper y modelos abiertos (por defecto `openai/gpt-oss-120b`) con un nivel gratuito con límites diarios (consulta los límites actuales en su consola). Con solo esa clave la plataforma transcribe, pone subtítulos, elige momentos con IA y escribe los textos para publicar. Si más adelante añades `OPENAI_API_KEY` o `ANTHROPIC_API_KEY`, esos proveedores pasan a usarse para su parte y Groq queda para el resto. La página de Privacidad nombra automáticamente a los proveedores que estén en uso. Si Groq no devuelve tiempos por palabra, se reparten dentro de los tiempos reales de cada frase. Si el proveedor de IA falla o alcanza su límite de uso, el proyecto no se pierde: se usa el análisis de audio, el usuario ve un mensaje claro y puede pulsar «Reintentar con IA» más tarde (reutiliza la transcripción si ya existe y no consume cupo mensual).

La detección con IA necesita transcripción y un modelo de lenguaje: Claude (o el modelo de Groq) trabaja sobre la transcripción. Con solo OpenAI hay subtítulos, pero los momentos se detectan por audio.

Coste aproximado por video de 30 min: transcripción ≈ US$0.18 (Whisper a US$0.006/min). Claude, con unos 8 000 tokens de transcripción, ≈ US$0.04–0.06. Revisa los precios actuales de cada proveedor.

El texto para publicar de cada clip usa solo Claude (sobre la transcripción): unos US$0.01 por texto.

### Activar el correo (verificación y recuperar contraseña)

Configura cualquier proveedor SMTP (Brevo, SendGrid, Amazon SES, Mailgun…) en `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` y `MAIL_FROM`. Con correo, las cuentas nuevas deben confirmar su dirección antes de subir videos. Sin correo configurado no se pide verificación y la opción "¿Olvidaste tu contraseña?" no aparece. Las cuentas que ya existían antes de activar el correo se consideran verificadas. Configura SPF y DKIM de tu dominio en el proveedor para que los correos no caigan en spam.

### Activar la publicación en redes sociales

Sigue la guía paso a paso de [docs/REDES-SOCIALES.md](docs/REDES-SOCIALES.md): registra una app en Google (YouTube), Meta (Facebook e Instagram) y/o TikTok, y pon sus claves en `.env` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `META_APP_ID`, `META_APP_SECRET`, `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`). Cada red se activa por separado.

### Activar los pagos con PayPal

1. Entra en https://developer.paypal.com → *Apps & Credentials*. Crea una app (primero en **Sandbox**) y copia `PAYPAL_CLIENT_ID` y `PAYPAL_CLIENT_SECRET` al `.env`, con `PAYPAL_ENV=sandbox`.
2. Ejecuta:
   ```bash
   npm run paypal:setup
   ```
   Crea el producto y los planes (9.99 USD/mes y 79.99 USD/año) y, si `PUBLIC_URL` es `https://`, el webhook. Copia al `.env` las líneas que imprime (`PAYPAL_PLAN_MONTHLY`, `PAYPAL_PLAN_YEARLY`, `PAYPAL_WEBHOOK_ID`) y reinicia.
3. Prueba una compra con una cuenta *personal* de sandbox (Developer Dashboard → *Sandbox accounts*).
4. Para cobrar de verdad, repite los pasos 1 y 2 con las credenciales **Live** y `PAYPAL_ENV=live`.

**Cómo se verifica cada pago:**

1. El servidor crea la suscripción en PayPal con `custom_id` = id del usuario.
2. Cuando el cliente aprueba en PayPal, el navegador solo envía el id de la suscripción. El servidor consulta `GET /v1/billing/subscriptions/{id}` y activa Pro **solo** si el estado es `ACTIVE`, el plan es uno de los nuestros y `custom_id` coincide con el usuario conectado.
3. El webhook (`/api/paypal/webhook`) verifica la firma con `verify-webhook-signature`, descarta eventos repetidos y vuelve a consultar la suscripción en PayPal antes de aplicar cualquier cambio (renovación, suspensión, cancelación).
4. Pro dura hasta `next_billing_time` + 3 días de gracia. Si el cliente cancela, conserva Pro hasta el final de lo que ya pagó. Si PayPal suspende la suscripción, Pro se retira de inmediato.

## Pruebas

```bash
npm test          # 34 pruebas (incluye Groq como alternativa gratuita y su límite de uso)
                  # (también: verificación de correo, texto con IA y su límite diario, healthz, disco lleno,
                  # copias de seguridad, apagado ordenado, SEO, estilos de subtítulos, ZIP validado con Python, prioridad Pro,
                  # edición de subtítulos, administración y retención): auth, CSRF, límite de intentos, subida, análisis, render real con ffmpeg,
                  # límites, permisos entre usuarios, recuperación y cambio de contraseña,
                  # baja de cuenta, envío SMTP real (servidor local), IA y PayPal contra servidores simulados
npm run test:e2e  # recorrido completo en Chromium, con servidor SMTP local real (abre el enlace de verificación del correo)
                  # (necesita: npm i -D playwright && npx playwright install chromium)
```

Las pruebas generan un video real con ffmpeg y comprueban el MP4 resultante: 720×1280, duración correcta y audio. Las APIs de OpenAI, Anthropic y PayPal se simulan **solo dentro de las pruebas**, imitando sus respuestas documentadas. Antes de cobrar, haz una compra real en Sandbox y un análisis con tus claves reales.

## Probar gratis desde tu computadora (Windows, macOS o Linux)

`npm run compartir` arranca la plataforma y la publica con una dirección `https://…trycloudflare.com` gratuita (Cloudflare Quick Tunnel, sin cuenta). Necesita `cloudflared` instalado. La dirección cambia en cada arranque y solo funciona mientras la computadora esté encendida: sirve para probar y enseñar, no para clientes. Paso a paso para Windows: **[GUIA-WINDOWS.md](GUIA-WINDOWS.md)**.

## Publicar en producción

Recomendado: un VPS Linux (2–4 vCPU, 4–8 GB de RAM y suficiente disco para los videos) con dominio y HTTPS.

### Opción A: Docker (la más sencilla)

```bash
git clone <tu-repo> viralclip && cd viralclip
cp .env.example .env        # NODE_ENV=production, PUBLIC_URL=https://tudominio.com, claves…
DOMAIN=tudominio.com docker compose up -d --build
```

Levanta la app y Caddy, que obtiene el certificado HTTPS automáticamente. Los datos quedan en el volumen `viralclip-data`.

> La imagen no se pudo construir en el entorno donde se desarrolló (Docker Hub bloqueaba las descargas). Lo que sí se probó es lo mismo que ejecuta: instalación limpia con `npm ci --omit=dev` y arranque con `NODE_ENV=production` (cookies `Secure`, HSTS, CSP). Haz un `docker compose up --build` de prueba antes de abrir al público.

### Opción B: sin Docker

```bash
sudo apt install -y ffmpeg fonts-dejavu-core nodejs npm   # Node 20+
git clone <tu-repo> /opt/viralclip && cd /opt/viralclip
npm ci --omit=dev
cp .env.example .env   # NODE_ENV=production, PUBLIC_URL=https://tudominio.com, claves...
```

Servicio systemd (`/etc/systemd/system/viralclip.service`):

```ini
[Unit]
Description=VIRALCLIP AI
After=network.target

[Service]
WorkingDirectory=/opt/viralclip
ExecStart=/usr/bin/node src/server.js
Restart=always
User=viralclip

[Install]
WantedBy=multi-user.target
```

Proxy HTTPS con Caddy (`/etc/caddy/Caddyfile`). Obtiene el certificado automáticamente y no limita el tamaño de subida:

```
tudominio.com {
    reverse_proxy 127.0.0.1:3000
}
```

Con nginx, añade `client_max_body_size 4200m;` y `proxy_request_buffering off;`.

La app confía en proxies locales o de red privada (`TRUST_PROXY`, por defecto `loopback, uniquelocal`) para conocer la IP real del cliente. **No expongas el puerto 3000 directamente a Internet**: publica solo el proxy HTTPS.

**Copias de seguridad:** el servidor copia la base de datos cada `BACKUP_INTERVAL_HOURS` horas (24 por defecto; `0` las desactiva) en `data/backups`, y conserva las últimas `BACKUP_KEEP` (14). Copia manual: `npm run backup`. Las copias usan la API de backup de SQLite, así que son consistentes con la app en marcha. **Guárdalas también fuera del servidor**, junto con la carpeta `data/storage` (videos), por ejemplo con `rclone` a S3/R2 una vez al día.

**Monitorización:** apunta tu monitor (UptimeRobot, Better Stack…) a `https://tudominio.com/healthz`. Devuelve 503 si la base de datos, ffmpeg o el disco fallan. Si el espacio libre baja de `MIN_FREE_DISK_MB` (1024 por defecto), se pausan las subidas con un mensaje claro en lugar de fallar a medias.

**Reinicios y despliegues:** con `SIGTERM` (systemd, `docker compose`) la app deja de aceptar conexiones, espera los renders en curso hasta `SHUTDOWN_TIMEOUT_MS` (25 s) y cierra la base de datos. Lo que quede en cola se retoma solo al arrancar.

### Escalar más adelante

- Varios servidores: cambiar SQLite por PostgreSQL, los archivos a S3/R2 (URLs firmadas) y la cola en proceso por Redis/BullMQ con workers aparte.
- La cola actual guarda su estado en la base de datos y retoma los trabajos tras un reinicio.

## Estructura

```
src/
  server.js      arranque y comprobación de ffmpeg
  app.js         rutas HTTP (auth, proyectos, clips, pagos, webhook) y cabeceras de seguridad
  auth.js        contraseñas, sesiones, CSRF, límite de intentos
  media.js       ffprobe/ffmpeg: miniaturas, audio, análisis de energía, subtítulos ASS, render 9:16
  ai.js          transcripción (OpenAI o Groq) + modelo de lenguaje (Claude o gpt-oss vía Groq) para momentos y textos
  jobs.js        cola de análisis y render
  paypal.js      API de PayPal Subscriptions y verificación
  live.js        Radar de momentos épicos en directos (picos de sonido, recortes)
  social.js      Conectar cuentas (OAuth) y publicar en YouTube, Facebook, Instagram y TikTok
  mailer.js      correo SMTP (verificación y recuperar contraseña)
  backup.js      copias de la base de datos y espacio libre en disco
  retention.js   borrado automático de proyectos caducados
  zip.js         generación de ZIP en streaming
  plans.js       planes, precios y límites
  db.js          esquema SQLite
public/          interfaz (HTML/CSS/JS sin dependencias), logo.svg, og.jpg (imagen para compartir), legal.js (textos legales)
Dockerfile, docker-compose.yml
scripts/paypal-setup.js, scripts/backup.js, scripts/compartir.js (túnel gratuito)
test/            pruebas automáticas y E2E
```

## Antes de vender

- Que un abogado de tu país revise Términos, Privacidad y Reembolsos (`public/legal.js`), sobre todo la política de reembolso de 14 días, que es una decisión de negocio tuya.
- Rellenar `LEGAL_NAME`, `LEGAL_COUNTRY` y `CONTACT_EMAIL`.
- Hacer una compra real en PayPal Sandbox y analizar un video con tus claves reales de IA.
- Configurar SMTP (con SPF/DKIM) para que las cuentas confirmen su correo, y un monitor sobre `/healthz`.
- Llevar las copias de `data/backups` y `data/storage` fuera del servidor.
