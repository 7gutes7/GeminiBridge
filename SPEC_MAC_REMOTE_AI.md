# SPEC: Mac Remote AI Control Center

## 1. Visión General
Aplicación web progresiva (PWA / Mobile-First) alojada localmente en macOS y accesible de forma privada desde un smartphone a través de **Tailscale**. Permite controlar la Mac a distancia mediante lenguaje natural usando la **API de Gemini (Function Calling)**, así como controles visuales directos (capturas de pantalla interactivas, acciones rápidas y envío de prompts directo a **Antigravity IDE**).

### Arquitectura de Flujo
```text
[Smartphone (Navegador vía Tailscale 100.x.x.x:3000)]
        │  HTTPS/HTTP + Header x-access-pin
        ▼
[Frontend: React + Vite + Tailwind CSS (Servido por Express en producción)]
        │  REST API (/api/chat, /api/action, /api/screenshot, /api/confirm)
        ▼
[Backend: Node.js (ESM) + Express]
        ├──► [Gemini API (@google/genai) - Bucle Agéntico Multi-Paso]
        └──► [macOS Bridge (execFile)]
                ├── open -a (Apps y archivos)
                ├── osascript (AppleScript: enfoque, atajos, portapapeles)
                ├── pbcopy + Cmd+V (Escritura confiable con acentos/código)
                ├── screencapture (Capturas de pantalla en tiempo real)
                ├── cliclick (Clics y movimiento de mouse por coordenadas)
                └── Shell restringido (Comandos en repositorios locales)
```

---

## 2. Stack Tecnológico
* **Runtime:** Node.js v20+ (ES Modules `"type": "module"`).
* **Backend:** Express, `@google/genai`, `dotenv`, `cors`.
* **Frontend:** React 19, Vite, Tailwind CSS v4 (o v3), `lucide-react` para iconografía.
* **Utilidades de macOS requeridas:**
  * Nativas: `open`, `osascript`, `pbcopy`, `screencapture`, `caffeinate`.
  * Externa opcional (recomendada para clics): `cliclick` (`brew install cliclick`).
* **Red privada:** Tailscale instalado en Mac y smartphone.

---

## 3. Estructura de Directorios
```text
mac-remote-ai/
├── .env.example
├── package.json              # Scripts unificados (dev, build, start)
├── server/
│   ├── index.js              # Servidor Express, middlewares, rutas API y estáticos
│   ├── auth.js               # Middleware de validación de PIN y rate limiting básico
│   ├── geminiAgent.js        # Configuración de @google/genai, declaraciones de tools y bucle agéntico
│   ├── macBridge.js          # Wrappers seguros con execFile para macOS (osascript, cliclick, etc.)
│   └── pendingActions.js     # Cola en memoria para acciones que requieren confirmación manual (2-step)
└── client/
    ├── index.html
    ├── vite.config.js        # Proxy /api -> http://localhost:3000 en desarrollo
    └── src/
        ├── main.jsx
        ├── App.jsx
        ├── index.css         # Estilos base + utilidades liquid glass
        ├── components/
        │   ├── PinLock.jsx           # Pantalla de desbloqueo con PIN
        │   ├── Header.jsx            # Estado de Mac, botón de captura rápida y botón de pánico
        │   ├── ChatFeed.jsx          # Historial de mensajes + tarjetas de herramientas ejecutadas
        │   ├── ScreenViewer.jsx      # Visor de captura con zoom y modo "Tap-to-Click"
        │   ├── QuickActionsBar.jsx   # Barra horizontal de acciones rápidas de un toque
        │   └── ConfirmModal.jsx      # Modal para aprobar/rechazar comandos sensibles
        └── hooks/
            └── useRemoteApi.js       # Manejo de fetch, PIN, historial y estado de carga
```

---

## 4. Seguridad y Control de Acceso (Obligatorio)
1. **Autenticación por PIN:**
   * Todas las rutas `/api/*` requieren el header `x-access-pin` validado contra `process.env.ACCESS_PIN`.
   * Si el PIN falla 5 veces seguidas desde la misma IP, bloquear 60 segundos.
2. **Prevención de Inyección de Comandos:**
   * **Prohibido** usar `exec()` con concatenación de strings para entradas de usuario. Usar estrictamente `execFile()` con arreglos de argumentos.
3. **Confirmación de Dos Pasos (Two-Step Confirmation):**
   * Las herramientas clasificadas como **sensibles** (`ejecutar_comando_shell`, `cerrar_app`, `bloquear_mac`) NO se ejecutan de inmediato.
   * El backend genera un `actionId` temporal (expira en 2 minutos), lo guarda en `pendingActions.js` y responde al frontend con `{ requiresConfirmation: true, actionId, summary, details }`.
   * Solo se ejecuta cuando el usuario presiona "Aprobar" en el celular (`POST /api/confirm`).
4. **Permisos de macOS necesarios (documentar en README):**
   * *Ajustes del Sistema > Privacidad y seguridad > Accesibilidad*: Activar para Terminal / iTerm / Antigravity.
   * *Grabación de pantalla y audio del sistema*: Activar para la misma app que corra `node`.

---

## 5. Especificación del Backend

### 5.1 Variables de Entorno (`.env.example`)
```env
PORT=3000
GEMINI_API_KEY=tu_clave_de_google_ai_studio
GEMINI_MODEL=gemini-2.5-flash
ACCESS_PIN=1234
PROJECTS_BASE_DIR=/Users/tu_usuario/Projects
ANTIGRAVITY_CHAT_SHORTCUT=l   # Letra del atajo Cmd+<tecla> para enfocar el chat en Antigravity
```

### 5.2 Herramientas de macOS (`server/macBridge.js`)
Implementar cada función devolviendo `{ ok: boolean, output: string, image?: string }`:

1. **`abrirApp(nombre)`**:
   * Ejecuta `open -a <nombre>`.
2. **`enfocarApp(nombre)`**:
   * Ejecuta `osascript -e 'tell application "<nombre>" to activate'`.
3. **`escribirTexto(texto, presionarEnter = false)`**:
   * **CRÍTICO:** No usar `keystroke` directo de AppleScript porque falla con acentos, ñ, símbolos y textos largos.
   * Copiar `texto` al portapapeles usando `pbcopy` (pasando el texto por `stdin` del proceso hijo).
   * Ejecutar `osascript` para simular `Cmd + V` (`keystroke "v" using command down`).
   * Si `presionarEnter === true`, esperar 150ms y simular `key code 36` (Return).
4. **`atajoTeclado(tecla, modificadores = [])`**:
   * Soporta modificadores: `command`, `shift`, `option`, `control`.
   * Soporta teclas especiales: `return`, `escape`, `tab`, `space`, `up`, `down`, `left`, `right`, `delete`.
   * Ejecuta vía `osascript` (`System Events`).
5. **`clicEnCoordenadas(x, y, tipo = "left")`**:
   * Verifica si `cliclick` está instalado. Si existe, ejecuta `cliclick c:x,y` (o `dc:x,y` para doble clic, `rc:x,y` para clic derecho).
   * Si no está instalado, devuelve error claro indicando `brew install cliclick`.
6. **`tomarCaptura()`**:
   * Guarda la imagen en `server/tmp/screen.jpg` (usar `-t jpg` y `-x` para silencio, y redimensionar opcionalmente con `sips -Z 1440` para que cargue rápido en datos móviles).
   * Devuelve la ruta pública `/api/screenshot/latest?t=<timestamp>` y las dimensiones reales de pantalla (`width`, `height`) para que el frontend pueda mapear toques a coordenadas exactas.
7. **`enviarPromptAntigravity(prompt, esperarSegundos = 2)`**:
   * Secuencia automatizada:
     1. `enfocarApp("Antigravity")` (o el nombre exacto del proceso en macOS).
     2. Espera 500ms.
     3. Dispara el atajo de enfoque del chat (`Cmd + ANTIGRAVITY_CHAT_SHORTCUT`).
     4. Espera 300ms.
     5. Usa `escribirTexto(prompt, true)`.
     6. Espera `esperarSegundos * 1000` ms y toma una captura automática para confirmar visualmente en el celular.
8. **`ejecutarComandoProyecto(comando, subcarpeta = "")`** *(Requiere confirmación 2-step)*:
   * Valida que la ruta resuelta esté estrictamente dentro de `PROJECTS_BASE_DIR` (prevenir Path Traversal `..`).
   * Ejecuta el comando con timeout de 30 segundos y devuelve `stdout` y `stderr` truncados a 4000 caracteres.

### 5.3 Bucle Agéntico de Gemini (`server/geminiAgent.js`)
* Modelo por defecto: `process.env.GEMINI_MODEL || 'gemini-2.5-flash'`.
* Mantener historial de conversación en memoria (últimos 20 mensajes) con botón de "Limpiar chat".
* **Bucle Multi-Paso (máximo 5 iteraciones por turno):**
  * Si Gemini devuelve `functionCalls`, ejecutar las herramientas no sensibles, inyectar los `functionResponse` de vuelta a Gemini y permitirle encadenar pasos (ej. abrir app -> escribir -> tomar captura).
  * Si alguna herramienta requiere confirmación 2-step, pausar el bucle y devolver el payload de confirmación al frontend.
* **System Instruction:** Indicarle a Gemini que es un agente de control remoto de macOS, que sea conciso en sus respuestas para pantalla móvil, que prefiera tomar una captura al finalizar acciones visuales y que nunca invente resultados si una herramienta falla.

### 5.4 Endpoints REST (`server/index.js`)
* `GET /api/health` -> Devuelve `{ status: "online", hostname, uptime, cliclickAvailable }`.
* `POST /api/chat` -> Recibe `{ message }`. Devuelve `{ reply, toolLogs: [], image?, screenSize?, pendingConfirmation? }`.
* `POST /api/action` -> Ejecución directa sin pasar por Gemini (para la barra de Quick Actions y Tap-to-Click). Recibe `{ tool, args }`.
* `POST /api/confirm` -> Recibe `{ actionId, approved: boolean }`. Ejecuta o descarta la acción pendiente.
* `GET /api/screenshot/latest` -> Sirve la última captura generada (protegido por PIN o token de sesión).
* `POST /api/chat/reset` -> Limpia el historial en memoria.

---

## 6. Especificación del Frontend (UI/UX Mobile-First)

### 6.1 Dirección Visual
* **Estética:** Minimalista, geométrica, modo oscuro profundo (`#09090b`) con superficies **Liquid Glass** (`bg-white/[0.04] backdrop-blur-xl border border-white/[0.08]`).
* **Tipografía:** Sans-serif limpia para interfaz + monoespaciada para logs de herramientas y salida de terminal.
* **Ergonomía móvil:** Diseñado para uso con una sola mano (`height: 100dvh`, área de escritura fija abajo con `env(safe-area-inset-bottom)`, botones con objetivo táctil mínimo de `44x44px`).

### 6.2 Componentes Clave
1. **`PinLock.jsx`**:
   * Teclado numérico elegante tipo iOS/macOS. Guarda el PIN verificado en `sessionStorage`.
2. **`Header.jsx`**:
   * Indicador LED verde/rojo de conexión con la Mac (polling cada 15s a `/api/health`).
   * Botón directo de cámara (toma captura inmediata vía `/api/action` sin gastar tokens de Gemini).
   * Botón de limpiar chat.
3. **`ChatFeed.jsx`**:
   * Burbujas diferenciadas para usuario y Gemini.
   * **Tool Execution Pills:** Debajo de cada respuesta, mostrar etiquetas colapsables con las herramientas que corrieron (ej. `✓ abrir_app("Antigravity")` · `✓ tomar_captura`).
4. **`ScreenViewer.jsx` (Interactivo)**:
   * Muestra las capturas de pantalla en el chat.
   * Al tocar una captura, se abre en pantalla completa con un toggle **"Modo Tap-to-Click"**.
   * Cuando está activo, tocar cualquier punto de la imagen calcula la coordenada proporcional real `(x, y)` de la pantalla de la Mac, envía `clic_en_coordenadas` vía `/api/action` y refresca la captura automáticamente 800ms después.
5. **`QuickActionsBar.jsx`**:
   * Carrusel horizontal encima del input con chips de un toque (ejecutan `/api/action` directo):
     * `📸 Captura`
     * `🚀 Antigravity` (enfoca Antigravity)
     * `📁 Finder`
     * `↩️ Enter`
     * `⎋ Esc`
     * `⌘S Guardar`
6. **`ConfirmModal.jsx`**:
   * Bottom-sheet con efecto glass que muestra el comando exacto a ejecutar, advertencia clara y botones **Cancelar** / **Ejecutar en Mac**.

---

## 7. Scripts de Ejecución (`package.json` raíz)
* `npm run install:all` -> Instala dependencias en raíz y en `client/`.
* `npm run dev` -> Levanta backend y frontend Vite en paralelo.
* `npm run build` -> Compila `client/` en `client/dist` para que Express lo sirva en el puerto `3000`.
* `npm run start` -> Inicia `server/index.js` envuelto en `caffeinate -i node server/index.js` para evitar que la Mac entre en reposo mientras el servidor esté activo.