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
GEMINI_API_KEY=AIzaSy...tu_clave_de_gemini
GEMINI_MODEL=gemini-2.5-flash
ACCESS_PIN=1234
PROJECTS_BASE_DIR=/Users/tu_usuario/Projects
ANTIGRAVITY_CHAT_SHORTCUT=l
```

* **`ACCESS_PIN`**: PIN numérico que solicitará la aplicación en tu celular para autorizar el acceso.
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

1. Abre la app de **Tailscale** en tu Mac y en tu teléfono, y asegúrate de que ambos estén conectados a tu red privada ("tailnet").
2. Copia la dirección IP de Tailscale de tu Mac (empieza por `100.x.x.x`).
3. En el navegador de tu celular (Safari o Chrome), ingresa a:
   ```text
   http://100.x.x.x:3000
   ```
4. Ingresa el **PIN** configurado en `.env` en el teclado numérico en pantalla.
5. *(Opcional)* En Safari en iOS, pulsa el botón **Compartir > Agregar a pantalla de inicio** para instalarla como app nativa a pantalla completa.

---

## 🛡️ Seguridad y Confirmación de 2 Pasos

* **Protección de API:** Cada petición a `/api/*` requiere el header `x-access-pin`. Si se cometen 5 intentos fallidos consecutivos, la IP es bloqueada por 60 segundos.
* **Confirmación de Acciones Sensibles:** Comandos como ejecución de scripts shell (`ejecutar_comando_shell`), cerrar aplicaciones (`cerrar_app`) o suspender/bloquear la Mac (`bloquear_mac`) se pausan automáticamente y muestran un modal en tu celular con los detalles exactos para que pulses **"Aprobar y Ejecutar"** antes de realizarse.
