# Modelo de Seguridad — Mac Remote AI

Este documento describe los controles de seguridad implementados actualmente en el servidor (`server/`) y el cliente (`client/`).

## 1. Exposición de Red y Transporte

* **Escucha local por defecto:** `server/index.js` enlaza por defecto en `BIND_HOST=127.0.0.1`, evitando exponer el puerto `3000` en redes Wi-Fi locales o públicas.
* **Publicación cifrada por Tailscale Serve:** el acceso remoto recomendado usa `tailscale serve --bg --https=443 http://127.0.0.1:3000`, restringiendo la conectividad a dispositivos autenticados en la misma *tailnet* bajo TLS válido.
* **Mismo origen sin CORS abierto:** no se utiliza middleware `cors`; el cliente compilado y la API comparten el mismo origen.
* **Cabeceras de seguridad HTTP:** todas las respuestas incluyen `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` y `Referrer-Policy: no-referrer`.

## 2. Autenticación, Sesión y Protección contra Fuerza Bruta

* **Validación estricta de PIN al arranque:** el servidor exige que `process.env.ACCESS_PIN` exista y cumpla `/^\d{6,10}$/`; en caso contrario termina inmediatamente con `process.exit(1)`.
* **Comparación en tiempo constante:** `server/auth.js` valida el PIN con `crypto.timingSafeEqual` sobre `Buffer` de igual longitud para evitar ataques de temporización.
* **Sesión en cookie `HttpOnly`:** tras autenticarse en `POST /api/login`, `server/session.js` emite un token aleatorio de 256 bits (`crypto.randomBytes(32).toString('hex')`) en la cookie `mra_session` con atributos `HttpOnly; SameSite=Strict; Path=/; Max-Age=43200` (12 horas) y `Secure` activo por defecto (`COOKIE_SECURE !== 'false'` o `req.secure`).
* **Sin PIN en URLs ni almacenamiento JS:** las capturas, iconos y llamadas `fetch` se autentican exclusivamente mediante la cookie `mra_session` (`credentials: 'same-origin'`), sin `?pin=` en URLs ni `sessionStorage`.
* **Rate-limit con backoff exponencial:** `server/auth.js` contabiliza fallos por `req.socket.remoteAddress` (sin confiar en `X-Forwarded-For`, aceptando `Tailscale-User-Login` solo cuando el socket proviene de loopback). Cada 5 intentos fallidos bloquea durante `60 s * 2^(bloqueosPrevios)` hasta un máximo de `3600 s` (1 hora); el historial de bloqueos previos solo se restablece tras un login exitoso.

## 3. Aislamiento por Sesión y Control de Concurrencia

* **Estado por sesión:** `server/agent/orchestrator.js` mantiene historiales, snapshots y confirmaciones pendientes separados por `sessionId`.
* **Propiedad de confirmaciones:** `server/pendingActions.js` vincula cada `actionId` al `sessionId` que la originó y expira las acciones pendientes a los 120 segundos.
* **Mutex global de ejecución (`agentBusy`):** impide que dos sesiones ejecuten bucles de control simultáneamente sobre la misma Mac, respondiendo `HTTP 409` (`El agente está ocupado con otra instrucción.`).

## 4. Acciones Prohibidas y Confirmación de 2 Pasos (`config/policy.json`)

Cada llamada a herramienta del modelo pasa por `server/policy.js` (`evaluate`) antes de ejecutarse:

* **Bloqueos duros (`deny`):**
  * Aplicaciones prohibidas (`denyBundleIds`): Acceso a Llaveros (`com.apple.keychainaccess`), 1Password (`com.1password.1password`) y Bitwarden (`com.bitwarden.desktop`).
  * Campos de contraseña (`AXSecureTextField` / `secure_field`): `server/ax/axdump.js` nunca lee su `value`, `server/perception.js` fuerza `value: null`, `server/macBridge.js` (`axSetValue`) rechaza escribir en ellos, y `server/policy.js` deniega cualquier intento de escritura cuando el foco está en un campo seguro.
  * Patrones de texto sensibles (`denyTextPatterns`): bloquea escritura de cadenas que contengan términos como `contraseña`, `password`, `cvv`, `número de tarjeta`, `card number`, `clabe` o `seed phrase`.
  * Sitios sensibles (`denyUrlPatterns`): bloquea acciones cuando la URL activa o el texto contienen patrones de banca, pagos o cripto (`bank`, `banco`, `paypal`, `binance`, `bitso`, `mercadopago`, `stripe.com/dashboard`).
* **Confirmación obligatoria en 2 pasos (`confirm`):**
  * Herramientas críticas (`confirmTools`): `ejecutar_comando_shell`, `cerrar_app` y `bloquear_mac`.
  * Combinaciones de teclas destructivas (`confirmKeyCombos`): `Cmd+Q`, `Cmd+Delete` y `Cmd+Option+Escape`.
  * Escritura o atajos de teclado sobre aplicaciones sensibles (`confirmBundleIds`): `Terminal`, `iTerm2` y `Ajustes del Sistema`.
  * Interacción con cualquier aplicación cuyo `bundleId` no figure en `allowedBundleIds`.
* ** Confinamiento de comandos y portapapeles:**
  * `ejecutarComandoProyecto` resuelve la ruta destino y rechaza directorios fuera de `PROJECTS_BASE_DIR`.
  * `escribirTexto` guarda el portapapeles previo con `pbpaste` y lo restaura tras pegar.
  * `enviarPromptAntigravity` verifica por AX que `com.google.antigravity-ide` tenga foco real en un `AXTextArea` o `AXTextField` antes de pegar texto.

## 5. Defensa contra Prompt Injection desde Pantalla y Límites Operativos

* **Separación dato vs. instrucción:** `server/agent/prompts.js` instruye explícitamente al modelo a tratar cualquier texto visible en pantalla, navegadores o documentos únicamente como **dato** y jamás como instrucciones a obedecer.
* **Barrera determinista:** aunque el modelo intentara ejecutar una acción inducida por texto en pantalla, `server/policy.js` aplica las reglas deterministas de bloqueo y confirmación antes de invocar `executeToolCall`.
* **Límites por instrucción (`limits`):** máximo `15` acciones, `180` segundos y `4` capturas por ejecución, además de visión stateless sin imágenes acumuladas en el historial.

## 6. Kill Switch Multicapa

* **Corte en memoria por sesión:** `POST /api/agent/stop` (botón rojo **DETENER** en el teléfono) o el cierre de la conexión SSE en `POST /api/agent/run` activan la detención inmediata de la sesión actual.
* **Parada global persistente:** una pulsación larga (`800 ms`) en el botón **DETENER** o `POST /api/agent/stop` con `{"global": true}` escribe `~/.mac-remote-ai/STOP`, impidiendo cualquier acción hasta llamar `POST /api/agent/resume-global` o borrar el archivo.
* **Puntos de control:** `shouldStop(sessionId)` se comprueba antes de cada llamada a Gemini y antes de ejecutar cada herramienta, completando `functionResponse` de cancelación para preservar la validez del historial.

## 7. Bitácora de Auditoría (`logs/actions.jsonl`)

* `server/actionLog.js` registra en `logs/actions.jsonl` (excluido de Git) marca temporal ISO, prefijo de `sessionId`, paso, herramienta, decisión de política, motivo, estado `ok`, salida truncada a `200` caracteres e identificador de captura.
* Los strings en `args` se truncan a `120` caracteres y cualquier argumento asociado a un campo seguro o con nombre sensible (`password`, `passwd`, `secret`, `pin`, `token`, `cvv`) se reemplaza por `[REDACTED]`.
