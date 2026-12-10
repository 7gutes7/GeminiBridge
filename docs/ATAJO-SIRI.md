# Atajo de Siri: "Oye Siri, Next Bridge"

Guía paso a paso para ejecutar instrucciones en tu Mac desde el iPhone usando Siri y recibir la respuesta hablada.

## Requisitos previos

1. **Tailscale conectado** en el iPhone y en tu Mac.
2. **Token del atajo configurado en `.env`**:
   - Genera un token seguro de 64 caracteres hexadecimales:
     ```bash
     npm run shortcut-token
     ```
   - Pega el resultado en tu archivo `.env`:
     ```env
     SHORTCUT_TOKEN=<token-generado>
     SHORTCUT_WAIT_MS=45000
     ```
3. **Servidor reiniciado** para cargar el nuevo `.env`.
4. **Tailscale Serve activo** apuntando al servidor local:
   ```bash
   tailscale serve --bg --https=443 http://127.0.0.1:3000
   ```
   *(Si ejecutas el servidor en otro puerto local, ajusta el puerto en el comando de `tailscale serve`.)*

## Verificación rápida desde la Mac (curl)

Antes de armar el atajo en el iPhone, valida que el endpoint responda con JSON y campo `text`:

```bash
curl -s -X POST http://127.0.0.1:3000/api/shortcut/run \
  -H "Authorization: Bearer $SHORTCUT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"text":"abre Notas"}'
```

## Pasos para crear el Atajo en el iPhone

Abre la app **Atajos (Shortcuts)** en tu iPhone, toca **+** para crear un atajo nuevo y nómbralo exactamente:

**`Next Bridge`**

Agrega estas **4 acciones en orden**:

1. **Dictar texto**
   - Idioma: `Español (México)`
   - Dejar de escuchar: `Tras pausa`

2. **Obtener contenido de URL**
   - URL: `https://<nombre-mac>.<tailnet>.ts.net/api/shortcut/run`
   - Toca **Mostrar más**:
     - Método: `POST`
     - Encabezados:
       - `Authorization` → `Bearer <SHORTCUT_TOKEN>`
       - `Content-Type` → `application/json`
     - Cuerpo de la solicitud: `JSON`
       - Clave: `text` (tipo **Texto**) → selecciona la variable **`Texto dictado`** (salida del paso 1).

3. **Obtener valor del diccionario**
   - Clave: `text`
   - Diccionario: **`Contenido de URL`** (salida del paso 2).

4. **Leer texto**
   - Texto: **`Valor del diccionario`** (salida del paso 3).

## Uso

Di:

> **"Oye Siri, Next Bridge"**

Dicta tu instrucción y espera a que Siri lea la respuesta. Si la acción requiere aprobación (por ejemplo, Terminal), recibirás una notificación push para aprobarla dentro de Next Bridge.

## Solución de problemas

- **401 (`No autorizado`)**: el token está mal copiado o falta el prefijo `Bearer ` en el encabezado `Authorization`.
- **503 (`Atajo deshabilitado`)**: `SHORTCUT_TOKEN` no está definido en `.env` o tiene menos de 32 caracteres (o faltó reiniciar el servidor).
- **Sin respuesta / tiempo agotado**: Tailscale está desconectado en el iPhone o `tailscale serve` no está activo en la Mac.
