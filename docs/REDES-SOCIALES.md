# Publicar en TikTok, YouTube, Instagram y Facebook

VIRALCLIP AI puede subir los clips directamente a las redes de cada usuario. El usuario conecta sus cuentas en
**Cuenta → Redes sociales** con el inicio de sesión oficial de cada red (nunca vemos su contraseña) y luego pulsa
**📤 Publicar** en cualquier clip generado.

Para que eso funcione, **el dueño de la web** (tú) debe registrar una "app" gratuita en cada red y poner sus claves
en el archivo `.env`. Cada red se activa por separado: puedes empezar solo con una.

> Cambia `http://localhost:3000` por tu dirección real (`PUBLIC_URL`) cuando publiques la web en internet.
> En **Cuenta**, si eres administrador, verás la URL de redirección exacta de cada red.

Después de editar `.env`, reinicia la web (Ctrl+C y `npm.cmd start`).

---

## YouTube (Shorts)

1. Entra en https://console.cloud.google.com y crea un proyecto (por ejemplo "ViralClip").
2. Menú → **APIs y servicios → Biblioteca** → busca **YouTube Data API v3** → **Habilitar**.
3. Menú → **APIs y servicios → Pantalla de consentimiento de OAuth** (Google Auth Platform):
   - Tipo de usuario: **Externo**. Escribe el nombre de la app y tu correo.
   - En **Público / Usuarios de prueba**, añade los correos de Google que vayan a conectar YouTube (el tuyo primero).
4. Menú → **APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth**:
   - Tipo: **Aplicación web**.
   - **URI de redireccionamiento autorizados**: `http://localhost:3000/api/social/callback/google`
5. Copia el **ID de cliente** y el **Secreto** en `.env`:
   ```
   GOOGLE_CLIENT_ID=...
   GOOGLE_CLIENT_SECRET=...
   ```

Importante:
- Mientras la app está "en prueba", solo los usuarios de prueba pueden conectar y Google pide reconectar cada 7 días.
- Google deja **privados** los videos subidos por apps no verificadas. Para publicar en público, solicita la
  verificación de la app y la auditoría de la API de YouTube (formulario "YouTube API Services - Audit").
- Cuota gratis: unas 6 subidas al día por proyecto de Google (se puede pedir más).

## Facebook (Reels de páginas) e Instagram (Reels)

Una sola app de Meta sirve para las dos redes.

1. Entra en https://developers.facebook.com → **Mis apps → Crear app**.
   Elige los casos de uso para **administrar páginas** y **Instagram (API con inicio de sesión de Facebook)**.
2. En la app, añade el producto **Inicio de sesión con Facebook** → **Configuración** →
   **URI de redireccionamiento de OAuth válidos**: `http://localhost:3000/api/social/callback/meta`
3. **Configuración de la app → Básica**: copia el **Identificador de la app** y la **Clave secreta**:
   ```
   META_APP_ID=...
   META_APP_SECRET=...
   ```
4. Requisitos de las cuentas:
   - Facebook: hay que administrar una **página** (no se puede publicar en perfiles personales).
   - Instagram: la cuenta debe ser **profesional** (Empresa o Creador) y estar **vinculada a esa página**.

Importante:
- En "modo desarrollo" solo pueden conectar las personas con un rol en la app (añádelas en **Roles de la app**).
- Para que cualquier usuario pueda publicar, pasa la **Revisión de la app** pidiendo los permisos
  `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `business_management`,
  `instagram_basic` e `instagram_content_publish`, y completa la verificación del negocio.
- Facebook acepta Reels de hasta 90 s; los clips más largos se publican como video normal de la página.

## TikTok

1. Entra en https://developers.tiktok.com → **Manage apps → Connect an app**.
2. Añade los productos **Login Kit** y **Content Posting API** (activa **Direct Post**).
3. Permisos (scopes): `user.info.basic` y `video.publish`.
4. **Redirect URI**: TikTok exige una dirección **https** pública (no acepta `localhost`). Usa la de tu web publicada,
   por ejemplo `https://tudominio.com/api/social/callback/tiktok`, y pon esa misma dirección base en `PUBLIC_URL`.
   Para probar desde tu PC puedes usar un túnel https (por ejemplo Cloudflare Tunnel) y poner su dirección en `PUBLIC_URL`.
5. Copia **Client key** y **Client secret**:
   ```
   TIKTOK_CLIENT_KEY=...
   TIKTOK_CLIENT_SECRET=...
   ```

Importante:
- Hasta que TikTok **apruebe (audite)** la app, solo se puede publicar como **"Solo yo"** y en cuentas **privadas**.
  Cuando la apruebe, los usuarios podrán elegir "Público".

---

## Seguridad

- Los permisos (tokens) se guardan **cifrados**. La clave está en `data/social.key` (se crea sola) o en la variable
  `SOCIAL_SECRET` si la defines. Si se pierde, cada usuario solo tiene que volver a conectar sus redes.
- Cada usuario puede desconectar una red cuando quiera desde **Cuenta → Redes sociales**.
- Publica solo contenido propio o con permiso: cada red puede bloquear cuentas que suban contenido ajeno.
