// server/policy.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const policyPath = path.resolve(__dirname, '..', 'config', 'policy.json');

const WRITE_TOOLS = new Set(['escribir_texto', 'ax_escribir']);
const INPUT_TOOLS = new Set(['escribir_texto', 'ax_escribir', 'atajo_teclado']);
const READ_ONLY_TOOLS = new Set([
  'consultar_ventanas_yabai',
  'ver_pantalla_ax',
  'leer_logs_recientes',
  'leer_respuesta_antigravity',
  'tomar_captura',
  'zoom'
]);

const MOD_ALIASES = {
  cmd: 'command',
  command: 'command',
  meta: 'command',
  opt: 'option',
  option: 'option',
  alt: 'option',
  ctrl: 'control',
  control: 'control',
  shift: 'shift'
};

const KEY_ALIASES = {
  backspace: 'delete',
  del: 'delete',
  delete: 'delete',
  esc: 'escape',
  escape: 'escape',
  enter: 'return',
  return: 'return'
};

let cachedPolicy = null;

export function loadPolicy() {
  if (cachedPolicy) return cachedPolicy;
  const raw = fs.readFileSync(policyPath, 'utf8');
  cachedPolicy = JSON.parse(raw);
  return cachedPolicy;
}

export function getLimits(policy = loadPolicy()) {
  return {
    maxActions: 15,
    maxSeconds: 180,
    maxScreenshots: 4,
    maxRetriesPerStep: 2,
    ...(policy.limits || {})
  };
}

function normalizeCombo(args = {}) {
  const mods = Array.isArray(args.modificadores)
    ? args.modificadores.map((m) => MOD_ALIASES[String(m).toLowerCase()] || String(m).toLowerCase())
    : [];
  const rawKey = String(args.tecla || '').toLowerCase().trim();
  const key = KEY_ALIASES[rawKey] || rawKey;
  const set = new Set(mods);
  if (key) set.add(key);
  return set;
}

function matchesKeyCombo(args, confirmKeyCombos = []) {
  const pressed = normalizeCombo(args);
  if (pressed.size === 0) return false;
  for (const combo of confirmKeyCombos) {
    if (!Array.isArray(combo) || combo.length === 0) continue;
    const allPresent = combo.every((part) => pressed.has(String(part).toLowerCase()));
    if (allPresent) return true;
  }
  return false;
}

/**
 * Evalúa una acción contra config/policy.json en orden estricto:
 * 1. deny por bundle prohibido
 * 2. deny por campo seguro o patrón de texto sensible
 * 3. deny por URL sensible
 * 4. confirm por herramienta sensible
 * 5. confirm por atajo destructivo
 * 6. confirm por escritura/atajo en app sensible (Terminal, Ajustes, etc.)
 * 7. confirm si la app no está en allowedBundleIds
 * 8. allow en cualquier otro caso
 */
export function evaluate({ tool, args = {}, context = {} }, policy = loadPolicy()) {
  const frontBundleId = context.frontBundleId || '';
  const focusedRole = context.focusedRole || '';
  const targetBundleId =
    tool === 'abrir_app_bundle' && args?.bundleId ? String(args.bundleId) : frontBundleId;

  const denyBundles = new Set(policy.denyBundleIds || []);
  const confirmBundles = new Set(policy.confirmBundleIds || []);
  const allowedBundles = new Set(policy.allowedBundleIds || []);

  // 1. Aplicación prohibida (gestores de contraseñas, llaveros)
  if ((frontBundleId && denyBundles.has(frontBundleId)) || (targetBundleId && denyBundles.has(targetBundleId))) {
    return {
      decision: 'deny',
      reason: `Aplicación prohibida por política (${targetBundleId || frontBundleId}).`
    };
  }

  // 2. Escritura en campo de contraseña o texto con patrones sensibles
  if (WRITE_TOOLS.has(tool)) {
    if (focusedRole === 'AXSecureTextField' || focusedRole === 'secure_field') {
      return {
        decision: 'deny',
        reason: 'Campo de contraseña (AXSecureTextField): escritura prohibida.'
      };
    }

    const textoLower = String(args?.texto || '').toLowerCase();
    for (const pattern of policy.denyTextPatterns || []) {
      if (textoLower.includes(String(pattern).toLowerCase())) {
        return {
          decision: 'deny',
          reason: `Texto bloqueado por patrón sensible ("${pattern}").`
        };
      }
    }
  }

  // 3. URL de banca, pagos o cripto
  const urlCandidates = [context.url, args?.url, args?.texto].filter(
    (v) => typeof v === 'string' && v.trim().length > 0
  );
  for (const candidate of urlCandidates) {
    const lower = candidate.toLowerCase();
    for (const pattern of policy.denyUrlPatterns || []) {
      if (lower.includes(String(pattern).toLowerCase())) {
        return {
          decision: 'deny',
          reason: `Sitio sensible bloqueado por política ("${pattern}").`
        };
      }
    }
  }

  // 4. Herramientas que siempre requieren confirmación
  if ((policy.confirmTools || []).includes(tool)) {
    return {
      decision: 'confirm',
      reason: `La herramienta "${tool}" requiere confirmación explícita.`
    };
  }

  // 5. Combinaciones de teclas destructivas (Cmd+Q, Cmd+Delete, Cmd+Opt+Esc)
  if (tool === 'atajo_teclado' && matchesKeyCombo(args, policy.confirmKeyCombos || [])) {
    return {
      decision: 'confirm',
      reason: 'Atajo de teclado sensible requiere confirmación.'
    };
  }

  // 6. Escribir o pulsar teclas en Terminal, iTerm o Ajustes del Sistema
  if (INPUT_TOOLS.has(tool) && frontBundleId && confirmBundles.has(frontBundleId)) {
    return {
      decision: 'confirm',
      reason: `Introducir texto o atajos en "${frontBundleId}" requiere confirmación.`
    };
  }

  // 7. Aplicación fuera de allowlist (para herramientas no de solo lectura)
  if (!READ_ONLY_TOOLS.has(tool) && targetBundleId && !allowedBundles.has(targetBundleId)) {
    return {
      decision: 'confirm',
      reason: `La aplicación "${targetBundleId}" no está en la lista permitida.`
    };
  }

  // 8. Permitido
  return {
    decision: 'allow',
    reason: 'Permitido por política.'
  };
}
