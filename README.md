# 🍏 Mac Remote AI Control Center

Aplicación web progresiva (**PWA / Mobile-First**) alojada localmente en tu Mac y accesible de forma privada por HTTPS desde tu smartphone mediante **Tailscale Serve**. Controla macOS en lenguaje natural con un orquestador agéntico de **Gemini (`@google/genai`)** basado en el ciclo **percibir → razonar → actuar → verificar**, árbol de accesibilidad (**AX**), inspección de ventanas con **Yabai**, visión **100% stateless**, motor de políticas de seguridad, **Kill Switch**, bitácora de auditoría y puente verificado con **Antigravity IDE**.

---

## 📋 Requisitos Previos

1. **Node.js** v20 o superior.
2. **Tailscale** instalado y autenticado en tu Mac y en tu smartphone ([tailscale.com](https://tailscale.com)).
3. Clave de API de **Google AI Studio** ([aistudio.google.com](https://aistudio.google.com)).
4. **cliclick** (requerido para clics remotos / Tap-to-Click):
   ```bash
   brew install cliclick
   ```
5. **yabai** *(opcional, recomendado para consulta rápida de ventanas y recorte exacto al frame activo; si no está instalado, el servidor usa automáticamente un respaldo nativo con `osascript`)*:
   ```bash
   brew install koekeishiya/formulae/yabai
   ```

---

## 🔒 1. Permisos Obligatorios de macOS

El proceso que ejecuta Node (`Terminal`, `iTerm` o `Antigravity`) necesita dos permisos en **Ajustes del Sistema > Privacidad y seguridad**:

1. **Accesibilidad**: permite leer el árbol AX (`System Events`), enfocar ventanas, escribir texto y enviar atajos.
2. **Grabación de pantalla y audio del sistema**: permite tomar capturas con `screencapture`.

> Tras conceder o actualizar permisos, reinicia la aplicación terminal donde ejecutas el servidor.

---

## ⚙️ 2. Variables de Entorno

Copia `.env.example` a `.env` y ajusta tus valores:

```bash
cp .env.example .env
```

```env
PORT=3000
BIND_HOST=127.0.0.1
COOKIE_SECURE=true
ACCESS_PIN=123456
GEMINI_API_KEY=tu_clave_de_google_ai_studio
GEMINI_MODEL=gemini-2.5-flash
PROJECTS_BASE_DIR=/Users/tu_usuario/Projects
ANTIGRAVITY_CHAT_SHORTCUT=l
MONITOR_AUTOSTART=false
MONITOR_INTERVAL_MS=300000
```

| Variable | Descripción |
|----------|-------------|
| `PORT` | Puerto HTTP local del servidor Express (por defecto `3000`). |
| `BIND_HOST` | Interfaz de red donde escucha Express (`127.0.0.1` por defecto para producción con Tailscale Serve; `0.0.0.0` solo para pruebas temporales en LAN). |
| `ACCESS_PIN` | **Obligatorio.** PIN numérico de **6 a 10 dígitos** (`/^\d{6,10}$/`). El servidor aborta el arranque si falta o no cumple el formato. |
| `COOKIE_SECURE` | En `true` (por defecto) marca la cookie `mra_session` como `Secure` (solo HTTPS). Usa `false` únicamente para pruebas locales por HTTP. |
| `GEMINI_API_KEY` | Clave de API de Google Gemini. |
| `GEMINI_MODEL` | Modelo de Gemini utilizado por el orquestador y el monitor stateless. |
| `PROJECTS_BASE_DIR` | Directorio raíz permitido para `ejecutar_comando_shell` (con protección contra *path traversal*). |
| `ANTIGRAVITY_CHAT_SHORTCUT` | Tecla usada junto con `Cmd` para enfocar el panel de chat de Antigravity IDE (por defecto `l` → `Cmd+L`). |
| `MONITOR_AUTOSTART` | Si es `true`, inicia automáticamente el monitor periódico al arrancar el servidor. |
| `MONITOR_INTERVAL_MS` | Intervalo base del monitor inteligente en milisegundos (por defecto `300000` = 5 min). |

---

## 🚀 3. Instalación, Verificación y Ejecución

```bash
# Instalar dependencias de servidor y cliente
npm run install:all

# Ejecutar suite de pruebas unitarias (historial, percepción AX y políticas)
npm test

# Verificar sintaxis del backend + compilar bundle de producción del cliente
npm run check

# Iniciar servidor en producción (evita reposo con caffeinate)
npm run start

# Modo desarrollo (servidor + Vite en paralelo)
npm run dev
```

---

## 📱 4. Conexión Segura con Tailscale Serve e Instalación PWA

### Producción recomendada (HTTPS privado vía Tailscale Serve)

Con `BIND_HOST=127.0.0.1` y `COOKIE_SECURE=true`, el puerto `3000` no queda expuesto en ninguna red Wi-Fi local ni pública.

1. Verifica que **Tailscale** esté conectado en tu Mac y en tu teléfono a la misma *tailnet*.
2. Compila e inicia el servidor:
   ```bash
   npm run build && npm run start
   ```
3. Publica el servidor local por HTTPS dentro de tu *tailnet*:
   ```bash
   tailscale serve --bg --https=443 http://127.0.0.1:3000
   ```
   *(El comando imprimirá tu URL `https://<nombre-mac>.<tailnet>.ts.net` con certificado TLS válido automático).*
4. Abre esa URL `https://...ts.net` desde el navegador de tu teléfono e ingresa tu `ACCESS_PIN`.
5. **Instalar como PWA a pantalla completa:**
   * **Android (Chrome):** toca el menú `⋮` > **Instalar aplicación** (o **Agregar a la pantalla principal**).
   * **iPhone (Safari):** toca **Compartir** > **Agregar a pantalla de inicio**.

### Nota para pruebas temporales en LAN local (HTTP)

Si deseas probar en la misma red Wi-Fi sin HTTPS, define temporalmente en `.env` `BIND_HOST=0.0.0.0` y `COOKIE_SECURE=false`, reinicia el servidor y abre `http://<IP-LAN-Mac>:3000`. Al terminar, restaura `BIND_HOST=127.0.0.1` y `COOKIE_SECURE=true`.

---

## ⚡ 5. Arquitectura de Ahorro de Tokens y Percepción

* **Texto primero (Yabai + AX + Logs):** antes de pedir capturas, el orquestador adjunta automáticamente un snapshot del árbol de accesibilidad (`ver_pantalla_ax`: hasta 150 elementos con `id`, `role`, `title`, `value` truncado a 80 caracteres y coordenadas `frameNorm` `0–1000`) y dispone de `GET /api/yabai/windows` (`consultar_ventanas_yabai`) y `leer_logs_recientes`.
* **Acciones AX directas:** prioriza `ax_pulsar` y `ax_escribir` sobre clics por coordenadas, adjuntando automáticamente un diff resumido del árbol AX tras cada acción que modifica la interfaz.
* **Visión 100% stateless:** ninguna imagen (`inlineData`) se guarda jamás en el historial persistente (`stripInlineData` + `assertValid`). Las capturas y los recortes `zoom` se envían solo en el paso actual y se descartan de inmediato; `analyzeScreenStateless()` resume en máximo 3 líneas sin historial.
* **Compresión y recorte inteligente:** `tomarCaptura()` genera capturas identificadas por UUID (`server/tmp/shots/<id>.jpg`, rotación de 30 archivos) limitadas a **1024 px** y **JPEG 75%**, recortando a la ventana enfocada de Yabai cuando se solicita o a la pantalla principal (`-D 1`).
* **Filtro local `screenDiff` (`< 2%`):** compara hash SHA-256 y rejilla de luminancia `64×64`; si la pantalla cambió menos del `2%`, omite el envío de la imagen a Gemini.
* **Monitor periódico inteligente (`/api/monitor/*`):** endpoints `GET /api/monitor/status` y `POST /api/monitor/start|pause|resume|run-now`. Espacia el intervalo progresivamente cuando no hay cambios (5m → 10m → 15m), se pausa tras 3 ciclos inactivos (`paused_idle`) y se reactiva automáticamente al detectar actividad del usuario.

---

## 🛡️ 6. Seguridad, Políticas, Kill Switch y Bitácora

Consulta el detalle completo en [docs/SEGURIDAD.md](docs/SEGURIDAD.md) y el plan de validación en [docs/PRUEBAS-MANUALES.md](docs/PRUEBAS-MANUALES.md).

* **Sesión y Rate-Limit:** cookie `mra_session` (`HttpOnly; SameSite=Strict; Secure`, expiración 12 h), validación de PIN con `crypto.timingSafeEqual` y bloqueo exponencial por IP / usuario Tailscale (`5` fallos → `60 s`, duplicando hasta `3600 s`).
* **Motor de políticas (`config/policy.json`):** evalúa cada herramienta en orden (`deny` → `confirm` → `allow`):
  * **Prohibido (`deny`):** gestores de contraseñas y llaveros (`denyBundleIds`), campos `AXSecureTextField` / `secure_field`, textos con patrones de credenciales/tarjetas (`denyTextPatterns`) y dominios de banca/pagos/cripto (`denyUrlPatterns`).
  * **Confirmación de 2 pasos (`confirm`):** `ejecutar_comando_shell`, `cerrar_app`, `bloquear_mac`, atajos destructivos (`Cmd+Q`, `Cmd+Delete`, `Cmd+Opt+Esc`), escritura/atajos en `Terminal`, `iTerm2` o `System Settings`, y aplicaciones fuera de `allowedBundleIds`. El modal móvil muestra aplicación, motivo de política y cuenta regresiva de `120 s`.
* **Kill Switch inmediato:**
  * Botón rojo flotante **DETENER** en la UI móvil mientras el agente trabaja: un toque detiene la sesión actual (`POST /api/agent/stop`); mantener pulsado `0.8 s` activa la parada global creando `~/.mac-remote-ai/STOP` (reanudable con `POST /api/agent/resume-global`).
  * Se revisa antes de cada llamada a Gemini y antes de cada acción, además de activarse automáticamente si se corta la conexión SSE (`POST /api/agent/run`).
* **Bitácora (`logs/actions.jsonl`):** registra fecha, sesión parcial, paso, herramienta, argumentos truncados (enmascarando secretos como `[REDACTED]`), decisión de política, resultado e ID de captura.

---

## 🤖 7. Puente Confiable con Antigravity IDE

* **`enviar_prompt_antigravity`:** activa `com.google.antigravity-ide` por *bundleId*, ejecuta `Cmd + ANTIGRAVITY_CHAT_SHORTCUT` y comprueba en el árbol AX que el foco esté realmente en un `AXTextArea` o `AXTextField` antes de pegar el texto (si no hay foco verificado, aborta sin pegar y devuelve captura de diagnóstico). Tras enviar, monitorea snapshots AX cada `1.5 s` hasta detectar estabilidad y devuelve una captura final.
* **`leer_respuesta_antigravity`:** extrae los últimos `1500` caracteres del panel de chat de Antigravity IDE vía AX (accesible tanto desde el agente como desde el botón rápido **Leer Antigravity**).
