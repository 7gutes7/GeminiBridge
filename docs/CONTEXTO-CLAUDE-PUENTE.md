# Contexto Técnico para Claude — Puente de Control Fluido (mac-remote-ai / GeminiBridge)

> **Propósito de este documento:** compartir el estado real del repositorio `mac-remote-ai` (`GeminiBridge`) para que Claude y Gemini diseñen e implementen juntos la siguiente evolución: darle a Gemini **control fluido y completo de macOS** desde el teléfono (cursor, ventanas, portapapeles y puente bidireccional **Claude ↔ Antigravity ↔ Gemini**) sin que la app se sienta trabada ni forzada.

---

## 1. Datos del repositorio y stack actual
- **Ruta local:** `/Users/carlosvazquez/Antigravity/xDev/mac-remote-ai`
- **Remoto Git:** `https://github.com/7gutes7/GeminiBridge.git` (rama `main`)
- **Stack:**
  - **Backend:** Node.js (ESM) + Express + `@google/genai` (`gemini-3.8-flash` con clave `AQ.` de AI Studio)
  - **Frontend:** React 19 + Vite 6 + Tailwind CSS 3 + `@tanstack/react-virtual` (PWA móvil servida por Tailscale Serve / LAN)
- **Scripts:** `npm run start`, `npm run dev`, `npm run build`, `npm test` (24/24 tests pasando), `npm run check`

## 2. Estado actual ya resuelto
1. **Autenticación y sesión:** cookie `HttpOnly` + `SameSite=Strict`, rate-limit exponencial (`server/auth.js`, `server/session.js`).
2. **Percepción y visión stateless:**
   - `server/yabaiBridge.js`: listado de ventanas del espacio activo vía `yabai` con fallback `osascript`.
   - `server/ax/axdump.js` + `server/perception.js`: árbol AX resumido (≤ 150 elementos, `AXSecureTextField` enmascarado) y `zoom` stateless.
   - `server/screenDiff.js`: filtro local SHA-256 + luminancia `64×64` (`< 2%` omite envío de imagen a Gemini).
   - `server/history.js`: recorte por turnos completos y eliminación estricta de `inlineData` (visión 100% stateless).
3. **Orquestador y SSE:**
   - `server/agent/orchestrator.js` + `server/index.js`: bucle percibir → razonar → actuar → verificar con SSE (`POST /api/agent/run`, `res.on('close')`), kill switch (`POST /api/agent/stop` y `~/.mac-remote-ai/STOP`) y verificación en vivo (`POST /api/gemini/ping`).
4. **Frontend PWA:**
   - Chat desbloqueado tras capturas (`createPortal` en `ScreenViewer.jsx`, `select-text` en input, `shrink-0` en barras), dictado por voz nativo (`useSpeechToText.js` con Web Speech API), badge interactivo de Gemini en `Header.jsx` y `Tap-to-Click` en capturas.

---

## 3. Diagnóstico: ¿por qué hoy se siente «trabada y forzada»?

### A. Motor de políticas demasiado restrictivo (`config/policy.json` y `server/policy.js`)
- **Regla #7 (`allowedBundleIds` cerrada):** solo permite 7 apps (`Finder`, `Antigravity`, `Chrome`, `Safari`, `TextEdit`, `Notes`, `Terminal`).
  - **Claude Desktop (`com.anthropic.claudefordesktop`) NO está en `allowedBundleIds`.**
  - Cualquier clic, atajo o escritura en Claude o cualquier otra app fuera de esa lista **pausa al agente y dispara el modal de confirmación manual**, rompiendo el flujo continuo.
- **Límites cortos para flujos multi-app:** `maxActions: 15`, `maxSeconds: 180`, `maxScreenshots: 4`. Un ciclo completo de *leer en Claude → cambiar a Antigravity → pegar → esperar respuesta → copiar → volver a Claude* fácilmente consume > 15 acciones.

### B. Herramientas faltantes en `server/macBridge.js` y `server/geminiAgent.js`
Actualmente existen 20 herramientas, pero faltan piezas clave para control total y transferencia de prompts:
1. **Portapapeles:** no existen `leer_portapapeles` (`pbpaste`) ni `escribir_portapapeles` (`pbcopy`). Hoy `escribirTexto` restaura el portapapeles previo, impidiendo que Gemini lea texto copiado de una app y lo mueva a otra.
2. **Control completo del cursor:** solo hay `clic_en_coordenadas` (`left`, `double`, `right`). Faltan:
   - `mover_cursor` (`cliclick m:x,y`)
   - `arrastrar_cursor` (`cliclick dd:x1,y1 du:x2,y2` para seleccionar texto o arrastrar elementos/ventanas)
   - `triple_clic` / selección rápida de párrafos o bloques.
3. **Gestión multi-espacio / multi-ventana:** `yabaiBridge.queryWindowsSpace()` solo consulta `--space` (espacio actual). Si Claude y Antigravity están en distintos Spaces de macOS o en otra pantalla, Gemini no los ve en el listado inicial. Falta `consultar_todas_ventanas` (`yabai -m query --windows`) y cambio/enfoque entre espacios.
4. **Puente bidireccional Claude ↔ Antigravity ↔ Gemini:**
   - Existen `enviar_prompt_antigravity` y `leer_respuesta_antigravity`, pero **no existe puente equivalente para Claude** (ni para Claude Desktop ni para Claude en navegador) ni una herramienta directa de transferencia/copiado de último mensaje.

### C. Latencia innecesaria por paso en `server/agent/orchestrator.js`
- Tras **cada** herramienta en `UI_CHANGING_TOOLS`, el orquestador espera `400 ms` y ejecuta un `perception.snapshot()` completo vía JXA/System Events (hasta 2.5–4 s cada vez), incluso en secuencias rápidas (ej. enfocar → `Cmd+A` → `Cmd+C` → cambiar ventana → `Cmd+V`).
- Al finalizar, ejecuta siempre una llamada adicional al modelo (`verifyGoalCompletion`) que agrega varios segundos extra por turno.

---

## 4. Objetivo deseado (Diseño del Puente Fluido)

Al dar una instrucción por texto o voz desde el teléfono en una sesión autenticada, Gemini debe poder operar la Mac con libertad y rapidez:

1. **Modo de control fluido («Autonomía Alta») con guardrails esenciales intactos:**
   - Agregar un modo configurable (ej. `autonomyMode: "full"` o toggle en UI/env) donde el modelo pase de *allowlist cerrada* a **denylist estricta**:
     - **Mantener SIEMPRE bloqueados (`deny`):** gestores de contraseñas (`keychainaccess`, `1password`, `bitwarden`), campos `AXSecureTextField`, patrones de contraseñas/tarjetas/seed phrases y URLs bancarias/cripto.
     - **Mantener SIEMPRE activos:** autenticación por cookie `HttpOnly`, kill switch instantáneo (`DETENER` / `~/.mac-remote-ai/STOP`) y bitácora `logs/actions.jsonl`.
     - **Mantener confirmación solo para acciones destructivas reales:** `bloquear_mac`, `cerrar_app`, `Cmd+Q`, `Cmd+Delete`, `ejecutar_comando_shell` (opcionalmente configurable).
     - **Permitir libremente sin interrupciones:** navegar, enfocar, hacer clic, arrastrar, copiar y pegar entre **todas las ventanas/apps de trabajo** (incluyendo Claude Desktop, Antigravity IDE, navegadores, editores y notas).
   - Subir límites del orquestador (ej. `maxActions: 35`, `maxSeconds: 300`, `maxScreenshots: 10`).

2. **Nuevas herramientas en `server/macBridge.js` + `server/geminiAgent.js`:**
   - `leer_portapapeles` / `escribir_portapapeles` (con filtro de patrones sensibles para no filtrar contraseñas).
   - `mover_cursor` y `arrastrar_cursor` (coordenadas normalizadas `0–1000` vía `cliclick`).
   - `consultar_todas_ventanas` (todos los Spaces vía `yabai -m query --windows` + fallback `osascript`).
   - `enviar_prompt_claude` y `leer_respuesta_claude` (detección automática: Claude Desktop vía AX o pestaña activa de Claude en Chrome/Safari).
   - `puente_prompt` (macro atómica opcional: leer respuesta/selección de `origen` (`claude` | `antigravity` | `portapapeles`) y enviarla directamente a `destino` (`antigravity` | `claude` | `portapapeles`) en 1 solo paso sin gastar múltiples turnos del LLM).

3. **Aceleración del orquestador (`server/agent/orchestrator.js`):**
   - Permitir que Gemini emita **lotes de acciones encadenadas** (batch de `functionCalls` en un turno) y ejecutar `perception.snapshot()` solo al final del lote (en lugar de después de cada micro-acción).
   - Hacer `verifyGoalCompletion` opcional/ligero (solo para tareas complejas o cuando no hubo confirmación visual/AX explícita), reduciendo la latencia por respuesta a la mitad.
   - Actualizar `server/agent/prompts.js` para instruir a Gemini a actuar con iniciativa, usar `puente_prompt` / portapapeles / cursor libremente y mantener visión stateless.

---

## 5. Invariantes que NO se deben romper
- Visión **100% stateless** (nunca guardar `inlineData` en `session.history`).
- Filtro local `< 2%` en `server/screenDiff.js` y compresión `1024px` / JPEG `75%`.
- Enfoque **texto primero** (Yabai / AX / portapapeles / logs antes que capturas).
- Cookie `HttpOnly`, protección `AXSecureTextField` / `denyBundleIds` / `denyUrlPatterns`, kill switch y `logs/actions.jsonl`.
- No instalar dependencias npm nuevas salvo acuerdo explícito.

---

## 6. Preguntas / decisiones sugeridas para revisar con Claude
1. **¿Cómo usas Claude principalmente en la Mac?** ¿App de escritorio (`Claude.app`), navegador (Chrome/Safari en `claude.ai`), o ambos? Esto define si `leer_respuesta_claude` / `enviar_prompt_claude` debe priorizar AX en Desktop o AppleScript/AX en navegador.
2. **Nivel de autonomía por defecto:** ¿activar modo *denylist* (libertad total salvo contraseñas/banca/acciones destructivas) siempre por defecto, o con un interruptor rápido «Modo Libre / Estricto» en la cabecera del teléfono?
3. **Transferencia de prompts:** ¿prefieres que Gemini pueda además **resumir/adaptar** el prompt entre Claude y Antigravity cuando se lo pidas, o copiarlo 100% literal (podemos soportar ambos con un parámetro `literal: true/false`)?
4. **Flujo de implementación en conjunto:** una vez que Claude revise y ajuste este plan, podemos implementarlo en 3 bloques limpios con pruebas unitarias en `server/tests/`:
   - Bloque 1: Política fluida (denylist + límites ampliados + tests en `policy.test.js`).
   - Bloque 2: Herramientas de cursor, portapapeles, multi-espacio y puente Claude ↔ Antigravity (`macBridge.js`, `yabaiBridge.js`, `geminiAgent.js`).
   - Bloque 3: Optimización de latencia del orquestador (snapshot por lote + prompt actualizado + botón de modo en UI).
