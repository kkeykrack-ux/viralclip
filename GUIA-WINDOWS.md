# Probar VIRALCLIP AI gratis desde tu computadora Windows

Con esta guía, VIRALCLIP funciona en tu computadora y recibe una dirección `https://…trycloudflare.com`
que puedes abrir desde el teléfono o enviar a otras personas. No cuesta nada.

**Límites de esta forma gratuita:**
- La computadora debe estar encendida, conectada a internet y con la ventana abierta.
- La dirección cambia cada vez que la inicias.
- Es para probar y enseñar la plataforma. Para clientes de pago hace falta un servidor (ver README.md).

## 1. Instalar los programas (una sola vez)

Abre **PowerShell**: pulsa la tecla Windows, escribe `PowerShell` y pulsa Enter. Copia y pega estas líneas
una por una, pulsando Enter después de cada una. Acepta lo que te pregunte (escribe `Y` si lo pide).

Primero **Node.js 22**: abre https://nodejs.org/dist/latest-v22.x/ en el navegador, descarga el archivo
que termina en **`-x64.msi`** y ábrelo (Siguiente, Siguiente… Instalar). Después, en PowerShell:

```powershell
winget install --id Gyan.FFmpeg -e
winget install --id Git.Git -e
winget install --id Cloudflare.cloudflared -e
```

Cuando terminen, **cierra PowerShell y vuelve a abrirlo** (así reconoce los programas nuevos).

> **Importante:** VIRALCLIP está probado con **Node.js 22**. Con versiones más nuevas (por ejemplo la 26)
> falla la instalación de su base de datos. Comprueba la versión con `node --version`: debe empezar por `v22`.
> Si ya tienes otra versión que usan otros proyectos, no la desinstales: descarga el ZIP de Node 22 para Windows
> desde https://nodejs.org/dist/latest-v22.x/ (archivo `node-v22…-win-x64.zip`), descomprímelo dentro de la carpeta
> del proyecto y usa ese `node.exe` y `npm.cmd` solo para VIRALCLIP.

## 2. Descargar el proyecto (una sola vez)

```powershell
cd $HOME\Documents
git clone https://github.com/kkeykrack-ux/viralclip.git
cd viralclip
npm install
```

El repositorio es privado: la primera vez se abrirá el navegador para que inicies sesión en GitHub.
Acepta y vuelve a PowerShell.

## 3. Poner tu clave de Groq (una sola vez)

```powershell
copy .env.example .env
notepad .env
```

En el Bloc de notas busca la línea `GROQ_API_KEY=` y pega tu clave justo después del `=`,
sin espacios ni comillas. Queda así: `GROQ_API_KEY=gsk_...`. Guarda con Ctrl + G (o Ctrl + S) y cierra.

El archivo `.env` se queda solo en tu computadora: nunca se sube a GitHub.

## 4. Encender y publicar

```powershell
cd $HOME\Documents\viralclip
npm run compartir
```

En unos segundos verás:

```
VIRALCLIP AI está en línea:  https://algo-al-azar.trycloudflare.com
```

Abre esa dirección en el navegador o en el teléfono. Para apagarla pulsa **Ctrl + C** en PowerShell.

Para usarla solo en tu computadora, sin publicarla: `npm start` y abre http://localhost:3000

## 5. Actualizar a la última versión

```powershell
cd $HOME\Documents\viralclip
git pull
npm install
```

## Si algo falla

| Mensaje | Qué hacer |
|---|---|
| `winget no se reconoce…` | Actualiza «Instalador de aplicación» desde Microsoft Store y vuelve a abrir PowerShell. |
| `node`, `git`, `ffmpeg` o `cloudflared` «no se reconoce» | Cierra y vuelve a abrir PowerShell. Si sigue, reinicia la computadora. |
| `npm install` falla con `better-sqlite3` o `node-gyp` | Tu Node.js no es la versión 22. Sigue la nota «Importante» del paso 1. |
| «ffmpeg/ffprobe no están instalados» | Ejecuta `winget install --id Gyan.FFmpeg -e` y vuelve a abrir PowerShell. |
| La dirección no abre | Espera 30 segundos y recarga. Revisa que la ventana de PowerShell siga abierta. |

Los videos, los clips y la base de datos se guardan en la carpeta `data` dentro de `viralclip`.
