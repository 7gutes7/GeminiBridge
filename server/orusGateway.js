// server/orusGateway.js
const DEFAULT_ORUS_GATEWAY_MODEL = 'maestra-alto';
const VALID_PROVIDERS = new Set(['auto', 'orus', 'gemini']);

/**
 * Lee la configuración del gateway LiteLLM de ORUS (syborx-orus) sin exponer secretos.
 */
export function getOrusGatewayConfig(env = process.env) {
  const rawUrl = typeof env?.ORUS_GATEWAY_URL === 'string' ? env.ORUS_GATEWAY_URL.trim() : '';
  const url = rawUrl.replace(/\/+$/, '');
  const model =
    typeof env?.ORUS_GATEWAY_MODEL === 'string' && env.ORUS_GATEWAY_MODEL.trim()
      ? env.ORUS_GATEWAY_MODEL.trim()
      : DEFAULT_ORUS_GATEWAY_MODEL;
  const apiKey = typeof env?.ORUS_GATEWAY_KEY === 'string' ? env.ORUS_GATEWAY_KEY.trim() : '';
  const rawProvider =
    typeof env?.TELEMETRY_PROVIDER === 'string' ? env.TELEMETRY_PROVIDER.trim().toLowerCase() : '';
  const providerMode = VALID_PROVIDERS.has(rawProvider) ? rawProvider : 'auto';

  return {
    configured: Boolean(url),
    url,
    model,
    apiKey,
    providerMode
  };
}

/**
 * Verifica conectividad con el endpoint de salud del gateway LiteLLM de ORUS.
 */
export async function checkOrusGatewayHealth(env = process.env, fetchImpl = fetch) {
  const cfg = getOrusGatewayConfig(env);
  if (!cfg.configured) {
    return { configured: false, reachable: false, url: '', model: cfg.model };
  }

  try {
    const res = await fetchImpl(`${cfg.url}/health/liveliness`, {
      method: 'GET',
      signal: AbortSignal.timeout(1500)
    });
    return { configured: true, reachable: Boolean(res.ok), url: cfg.url, model: cfg.model };
  } catch {
    return { configured: true, reachable: false, url: cfg.url, model: cfg.model };
  }
}

/**
 * Envía el historial de conversación al gateway LiteLLM de ORUS (/v1/chat/completions).
 */
export async function chatViaOrusGateway({
  systemInstruction,
  history,
  env = process.env,
  fetchImpl = fetch
}) {
  const cfg = getOrusGatewayConfig(env);
  if (!cfg.configured) {
    const err = new Error('ORUS_GATEWAY_URL no está configurada.');
    err.isGatewayUnreachable = true;
    throw err;
  }

  const messages = [];
  if (systemInstruction) {
    messages.push({ role: 'system', content: systemInstruction });
  }
  for (const turn of history || []) {
    const text = (turn?.parts || [])
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .filter(Boolean)
      .join('\n')
      .trim();
    if (!text) continue;
    messages.push({
      role: turn.role === 'model' ? 'assistant' : 'user',
      content: text
    });
  }

  const headers = { 'Content-Type': 'application/json' };
  if (cfg.apiKey) {
    headers.Authorization = `Bearer ${cfg.apiKey}`;
  }

  let response;
  try {
    response = await fetchImpl(`${cfg.url}/v1/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: cfg.model, messages }),
      signal: AbortSignal.timeout(45000)
    });
  } catch (networkErr) {
    const err = new Error(`ORUS Gateway no accesible en ${cfg.url}: ${networkErr.message}`);
    err.isGatewayUnreachable = true;
    throw err;
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const err = new Error(
      `ORUS Gateway respondió ${response.status}${errText ? `: ${errText.slice(0, 200)}` : ''}`
    );
    err.status = response.status;
    if (response.status >= 500 || response.status === 429 || response.status === 404) {
      err.isGatewayUnreachable = true;
    }
    throw err;
  }

  const data = await response.json();
  const reply = (data?.choices?.[0]?.message?.content || '').trim();
  if (!reply) {
    throw new Error('ORUS Gateway devolvió una respuesta vacía.');
  }

  return {
    ok: true,
    reply,
    model: data?.model || cfg.model,
    provider: 'orus-gateway'
  };
}
