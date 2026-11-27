# Checklist de Pruebas Manuales — Mac Remote AI

Proyecto: `/Users/carlosvazquez/Antigravity/xDev/mac-remote-ai`

## 1. Verificación de Repositorio y Build Local

```bash
cd /Users/carlosvazquez/Antigravity/xDev/mac-remote-ai
git status --short
npm test
npm run check
```

- [ ] `.env`, `node_modules/`, `server/tmp/`, `client/dist/` y `logs/` **NO** aparecen versionados en `git status` ni en `git ls-files`.
- [ ] `npm test` pasa todas las suites unitarias en verde (`history.test.js`, `perception.test.js`, `policy.test.js`).
- [ ] `npm run check` finaliza con `CHECK OK` (`node --check` de módulos del servidor + `vite build` del cliente).
- [ ] `git diff package.json client/package.json` no contiene dependencias no previstas.

## 2. Verificación de Optimización de Tokens y Monitor Inteligente

Con el servidor corriendo (`npm run start`) y una sesión autenticada (cookie en `/tmp/c.txt` o desde DevTools):

- [ ] `GET /api/yabai/windows` responde `200` con la lista textual de ventanas activas (vía `yabai` o `osascript-fallback`) y su `summary` sin tomar capturas de pantalla.
- [ ] **Filtro de cambio `< 2%` (`screenDiff`):** al solicitar dos capturas seguidas sin cambios en pantalla (sin `forzar: true`), la segunda registra que el cambio visual es `< 2%` y omite reenviar `inlineData` al modelo.
- [ ] **Monitor inteligente (`/api/monitor/*`):**
  - [ ] `GET /api/monitor/status` devuelve el estado inicial (`stopped` o `running`), contadores `visionCalls` y `skippedByDiff`.
  - [ ] `POST /api/monitor/start` cambia el estado a `running`.
  - [ ] `POST /api/monitor/run-now` ejecuta un ciclo texto-primero + captura `1024px` JPEG `75%` + filtro `< 2%`; tras 3 ciclos consecutivos sin cambios pasa automáticamente a `paused_idle`.
  - [ ] `POST /api/monitor/pause` cambia a `paused_manual` y `POST /api/monitor/resume` reactiva `running`.

## 3. Pruebas Funcionales en Smartphone (Chrome Android / Safari iOS, ~360×800)

- [ ] **Red y HTTPS:** con `tailscale serve --bg --https=443 http://127.0.0.1:3000`, `lsof -nP -iTCP:3000 -sTCP:LISTEN` muestra `127.0.0.1:3000`; `https://<mac>.<tailnet>.ts.net` abre sin aviso de "sitio no seguro" y `http://<ip-lan>:3000` no responde.
- [ ] **Rate-limit exponencial:** ingresar un PIN incorrecto 5 veces bloquea el acceso por 60 s (`HTTP 429`); tras expirar ese bloqueo, otros 5 fallos duplican el tiempo a 120 s.
- [ ] **Panel Aplicaciones:** ocupa el 100 % del ancho con fondo sólido completo, sin tarjetas fantasma al hacer scroll rápido, incluye `Terminal`, muestra la sección `"En ejecución"` arriba con punto verde, carga iconos reales y filtra sin distinguir acentos ni mayúsculas.
- [ ] **Capturas por ID y Tap-to-Click:** cada mensaje del historial conserva su propia imagen (`/api/screenshot/<uuid>`); Tap-to-Click envía `xNorm`/`yNorm` (`Izq`/`Doble`/`Der`) y acierta sobre la pantalla principal (probar también con 2 monitores si aplica).
- [ ] **Resiliencia de red:** apagar temporalmente el servidor y ejecutar una acción muestra un toast de error legible sin congelar la interfaz; Quick Actions y Captura siguen habilitados mientras el chat procesa una instrucción.
- [ ] **Confirmación en 2 pasos y reanudación:** pedir `"cierra Notas"` abre el modal con aplicación, motivo de política y contador de 120 s; al aprobar, el orquestador reanuda el bucle, entrega la respuesta final y el siguiente mensaje funciona sin errores.
- [ ] **Política en Terminal:** pedir `"abre Terminal y escribe ls"` solicita confirmación antes de escribir en `Terminal`.
- [ ] **Bloqueos duros (`deny`):** intentar escribir en un campo de contraseña (`AXSecureTextField`), abrir Acceso a Llaveros o interactuar en una URL bancaria/pagos se bloquea con mensaje claro de política.
- [ ] **Kill Switch y bitácora:** pulsar el botón rojo **DETENER** durante una instrucción corta el bucle antes de la siguiente acción (`< 1 s`), y `logs/actions.jsonl` registra cada paso sin exponer secretos (`[REDACTED]`). Pulsación larga (`0.8 s`) crea `~/.mac-remote-ai/STOP` (`POST /api/agent/resume-global` lo limpia).
- [ ] **Puente Antigravity IDE:** pedir `"dile a Antigravity: responde solo OK"` verifica el foco AX antes de pegar y espera estabilidad; pulsar `"Leer Antigravity"` (o pedir `"lee la respuesta de Antigravity"`) devuelve el texto reciente del panel.
- [ ] **Accesibilidad e instalación PWA:** todos los botones táctiles miden ≥ `44×44 px` (`48 px` en confirmación), textos ≥ `12 px`, el zoom del navegador está permitido, los botones solo-icono tienen `aria-label` en español, e **Instalar aplicación / Agregar a pantalla de inicio** abre la PWA en modo `standalone`.
- [ ] **Consumo de visión:** una instrucción habitual (ej. `"abre Finder y entra a Descargas"`) se resuelve usando AX con ≤ 2 capturas registradas en `logs/actions.jsonl`.
