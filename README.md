# 🍏 Mac Remote AI Control Center

Aplicación web progresiva (PWA / Mobile-First) alojada localmente en tu Mac y accesible de forma privada desde tu smartphone a través de **Tailscale**. Permite controlar macOS a distancia mediante lenguaje natural usando la **API de Gemini (bucle agéntico con Function Calling)**, visualización de capturas en tiempo real con modo interactivo **"Tap-to-Click"**, y puente de comunicación automatizado con **Antigravity IDE**.

---

## 📋 Requisitos Previos

1. **Node.js** v20 o superior.
2. **Tailscale** instalado en tu Mac y en tu smartphone ([tailscale.com](https://tailscale.com)).
3. Clave de API de **Google AI Studio** ([aistudio.google.com](https://aistudio.google.com)).
4. (Recomendado para clics remotos): **cliclick** vía Homebrew:
   ```bash
   brew install cliclick
   ```

---

## 🔒 1. Permisos de macOS (Obligatorio)

Para que el servidor de Node pueda interactuar con la pantalla, teclado y aplicaciones:

1. Ve a **Ajustes del Sistema > Privacidad y seguridad > Accesibilidad**:
   * Asegúrate de marcar y habilitar la aplicación donde corre Node (`Terminal`, `iTerm`, o `Antigravity`).
2. Ve a **Ajustes del Sistema > Privacidad y seguridad > Grabación de pantalla y audio del sistema**:
   * Habilita igualmente la aplicación (`Terminal`, `iTerm`, etc.) para permitir la toma de capturas con `screencapture`.

---

## ⚙️ 2. Configuración de Variables de Entorno

Copia el archivo `.env.example` a `.env`:

```bash
cp .env.example .env
```

Edita `.env` con tus valores:

```env
PORT=3000
BIND_HOST=127.0.0.1
COOKIE_SECURE=true
GEMINI_API_KEY=AIzaSy...tu_clave_de_gemini
GEMINI_MODEL=gemini-2.5-flash
ACCESS_PIN=123456
PROJECTS_BASE_DIR=/Users/tu_usuario/Projects
ANTIGRAVITY_CHAT_SHORTCUT=l
```

* **`ACCESS_PIN`**: PIN numérico de 6 a 10 dígitos que solicitará la aplicación en tu celular para autorizar el acceso (el servidor no arrancará sin un PIN válido).
* **`BIND_HOST`**: Dirección de escucha del servidor (`127.0.0.1` recomendado para publicar únicamente vía Tailscale Serve; `0.0.0.0` solo para pruebas temporales en LAN local).
* **`COOKIE_SECURE`**: En `true` (por defecto) exige HTTPS para enviar la cookie de sesión. Usa `false` únicamente durante pruebas locales HTTP en tu LAN.
* **`ANTIGRAVITY_CHAT_SHORTCUT`**: La tecla de acceso rápido configurada en macOS para abrir el chat de Antigravity (`Cmd + <tecla>`), por defecto `l`.

---

## 🚀 3. Instalación y Ejecución

### Instalar todas las dependencias (servidor y cliente):
```bash
npm run install:all
```

### Compilar el frontend para producción:
```bash
npm run build
```

### Iniciar el servidor (con protección contra suspensión de Mac):
```bash
npm run start
```
> El script `npm run start` utiliza `caffeinate -i node server/index.js` para evitar automáticamente que la Mac entre en modo de reposo mientras el servidor esté activo.

### Modo Desarrollo (Vite + Nodemon/Node en paralelo):
```bash
npm run dev
```

---

## 📱 4. Conexión desde el Smartphone con Tailscale

### Opción recomendada (Producción con HTTPS vía Tailscale Serve)
El servidor escucha por defecto únicamente en `127.0.0.1:3000` para no quedar expuesto en redes Wi-Fi públicas o locales.

1. Abre la app de **Tailscale** en tu Mac y en tu teléfono, y asegúrate de que ambos estén conectados a tu red privada ("tailnet").
2. En tu Mac, publica el servidor local con certificado HTTPS automático usando Tailscale Serve:
   ```bash
   tailscale serve --bg --https=443 http://127.0.0.1:3000
   ```
3. En el navegador de tu celular (Safari o Chrome), ingresa a la URL HTTPS asignada a tu Mac:
   ```text
   https://<nombre-mac>.<tailnet>.ts.net
   ```
4. Ingresa el **PIN** (6 a 10 dígitos) configurado en `.env` en el teclado numérico en pantalla.
5. *(Opcional)* En Safari en iOS, pulsa el botón **Compartir > Agregar a pantalla de inicio** (o en Chrome Android **Instalar app**) para usarla a pantalla completa.

### Pruebas temporales en LAN local (HTTP)
Si necesitas probar en tu red Wi-Fi local sin HTTPS, configura explícitamente en `.env`:

```env
BIND_HOST=0.0.0.0
COOKIE_SECURE=false
```

Reinicia el servidor e ingresa desde tu celular a `http://<IP-LAN-de-tu-Mac>:3000`. Al terminar las pruebas, restaura `BIND_HOST=127.0.0.1` y `COOKIE_SECURE=true` para no exponer el servicio en redes compartidas ni enviar cookies sin cifrado.

---

## 🛡️ Seguridad y Confirmación de 2 Pasos

* **Sesión por Cookie y Protección de API:** El inicio de sesión en `POST /api/login` compara el PIN en tiempo constante (`crypto.timingSafeEqual`) y emite una cookie `mra_session` (`HttpOnly; SameSite=Strict; Secure`) válida por 12 horas. Cada petición a `/api/*` valida dicha cookie. Tras 5 intentos fallidos consecutivos, la IP (o usuario de Tailscale) se bloquea con backoff exponencial (60 s iniciales, duplicándose en cada bloqueo hasta un máximo de 1 hora).
* **Confirmación de Acciones Sensibles:** Comandos como ejecución de scripts shell (`ejecutar_comando_shell`), cerrar aplicaciones (`cerrar_app`) o suspender/bloquear la Mac (`bloquear_mac`) se pausan automáticamente y muestran un modal en tu celular con los detalles exactos para que pulses **"Aprobar y Ejecutar"** antes de realizarse.
