// server/telemetryContext.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_ZCONTEXT_DIR =
  process.env.ORUS_ZCONTEXT_DIR || path.resolve(__dirname, '..', '..', '..', 'Zcontext');

export const LOCAL_FALLBACK_CONTEXT_PATH = path.resolve(
  __dirname,
  '..',
  'context',
  'CONTEXTO-GENERAL-ORUS.md'
);

export const COMPANY_ORDER = [
  'Vector Inside',
  'SyborX',
  'IA y Control',
  'Personales-Empresariales'
];

function safeReadText(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, 'utf8');
    }
  } catch {
    // Continuar con respaldo si no se puede leer
  }
  return '';
}

function safeReadJson(filePath) {
  const raw = safeReadText(filePath);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function splitMarkdownSections(markdown) {
  const sections = {};
  if (!markdown) return sections;

  let current = '_root';
  sections[current] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const match = line.match(/^##\s+(.+?)\s*$/);
    if (match) {
      current = normalizeText(match[1]);
      sections[current] = [];
    } else {
      sections[current].push(line);
    }
  }

  for (const key of Object.keys(sections)) {
    sections[key] = sections[key].join('\n').trim();
  }
  return sections;
}

function cleanInlineMarkdown(text) {
  return String(text || '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .trim();
}

function extractBullets(text) {
  if (!text) return [];
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^[-*]\s+/.test(l))
    .map((l) => cleanInlineMarkdown(l.replace(/^[-*]\s+/, '')))
    .filter(Boolean);
}

function parseMarkdownTables(markdown) {
  const rows = [];
  if (!markdown) return rows;

  const lines = markdown.split(/\r?\n/);
  let headers = null;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) {
      headers = null;
      continue;
    }
    const cells = trimmed
      .slice(1, -1)
      .split('|')
      .map((c) => c.trim());

    if (cells.every((c) => /^:?-+:?$/.test(c))) {
      continue;
    }

    if (!headers) {
      headers = cells.map((h) => normalizeText(h));
      continue;
    }

    const row = {};
    headers.forEach((header, idx) => {
      row[header] = (cells[idx] || '').replace(/\*\*/g, '').replace(/`/g, '').trim();
    });
    rows.push(row);
  }
  return rows;
}

function parsePlanFases(planMarkdown) {
  const sections = splitMarkdownSections(planMarkdown);
  const cronoSection = Object.entries(sections).find(([k]) => k.startsWith('5. cronograma'))?.[1] || '';
  return parseMarkdownTables(cronoSection).map((row) => ({
    fase: row.fase || '',
    fechas: row.fechas || '',
    objetivo: row['que se logra'] || '',
    responsable: row.responsable || '',
    estado: row.estado || 'Pendiente'
  }));
}

function parseDecisionesGonzalo(planMarkdown) {
  const sections = splitMarkdownSections(planMarkdown);
  const sec = Object.entries(sections).find(([k]) => k.startsWith('9. lo que necesito'))?.[1] || '';
  return sec
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^\d+\.\s+/.test(l))
    .map((l) => l.replace(/^\d+\.\s+/, '').trim());
}

function parseBitacoraEntries(bitacoraMarkdown, limit = 3) {
  if (!bitacoraMarkdown) return [];
  const entries = [];
  let current = null;

  for (const line of bitacoraMarkdown.split(/\r?\n/)) {
    const heading = line.match(/^##\s+(.+)$/);
    if (heading) {
      if (current) entries.push(current);
      current = { titulo: heading[1].trim(), bullets: [] };
      continue;
    }
    if (current && /^[-*]\s+/.test(line.trim())) {
      current.bullets.push(line.trim().replace(/^[-*]\s+/, '').trim());
    }
  }
  if (current) entries.push(current);
  return entries.slice(0, limit);
}

function loadProjectDocs(zcontextDir) {
  const docs = new Map();
  const proyectosDir = path.join(zcontextDir, 'proyectos');
  if (!fs.existsSync(proyectosDir)) return docs;

  for (const entry of fs.readdirSync(proyectosDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('_')) continue;
    const dirPath = path.join(proyectosDir, entry.name);
    const maestroRaw = safeReadText(path.join(dirPath, 'MAESTRO.md'));
    const cronogramaRaw = safeReadText(path.join(dirPath, 'CRONOGRAMA.md'));
    if (maestroRaw || cronogramaRaw) {
      docs.set(entry.name, {
        slug: entry.name,
        maestroRaw,
        maestroSections: splitMarkdownSections(maestroRaw),
        cronogramaRaw,
        cronogramaRows: parseMarkdownTables(cronogramaRaw)
      });
    }
  }
  return docs;
}

function resolveEmpresa(node, enlaces) {
  if (node.id === 'vector-inside') return 'Vector Inside';
  if (node.id === 'syborx') return 'SyborX';
  if (node.capa === 3) return 'IA y Control';

  const ownedBy = enlaces.find(
    (e) =>
      e.de === node.id &&
      (e.tipo === 'producto_de' || e.tipo === 'cliente_de') &&
      (e.a === 'vector-inside' || e.a === 'syborx')
  );
  if (ownedBy?.a === 'vector-inside') return 'Vector Inside';
  if (ownedBy?.a === 'syborx') return 'SyborX';

  if (node.capa === 5) return 'Personales-Empresariales';
  if (node.capa === 4) {
    const text = normalizeText(`${node.tipo} ${node.nota || ''} ${node.carpeta || ''}`);
    if (text.includes('syborx')) return 'SyborX';
    return 'Vector Inside';
  }
  return 'IA y Control';
}

function findIndexRow(indexRows, node) {
  const nodeName = normalizeText(node.nombre);
  const nodeFolder = normalizeText(node.carpeta);
  const nodeDomain = normalizeText(node.dominio);

  return indexRows.find((row) => {
    const proj = normalizeText(row.proyecto);
    const folder = normalizeText(row['carpeta local']);
    if (nodeDomain && proj.includes(nodeDomain)) return true;
    if (proj && (proj === nodeName || proj.includes(nodeName) || nodeName.includes(proj))) {
      return true;
    }
    if (nodeFolder && folder && (folder.includes(nodeFolder) || nodeFolder.includes(folder))) {
      return true;
    }
    return false;
  });
}

function inferPhaseSchedule(node, planFases) {
  const fase0 = planFases[0];
  const fase1 = planFases[1];
  const fase2 = planFases[2];
  const fase5 = planFases[5];

  if (node.id === 'vector-community') {
    return fase2
      ? `${fase2.fase} (${fase2.fechas}): ${fase2.estado}`
      : 'Fase 2 (8–28 dic): Front nuevo y módulo de proyectos';
  }
  if (['vector-inside', 'syborx', 'integritus', 'lealtix'].includes(node.id)) {
    return fase1
      ? `${fase1.fase} (${fase1.fechas}): ${fase1.objetivo}`
      : 'Fase 1 (8–21 dic): Oferta, landings y alta en CRM';
  }
  if (node.id === 'simbiotik' || node.id === 'gemini-bridge') {
    return fase5
      ? `${fase5.fase} (${fase5.fechas}): ${fase5.objetivo}`
      : 'Fase 5 (desde mar 2027): Escala de producto';
  }
  if (node.capa === 3) {
    return fase0
      ? `${fase0.fase} (${fase0.fechas}): ${fase0.estado}`
      : 'En operación paralela de IA y control';
  }
  if (node.nota && normalizeText(node.nota).includes('fuera')) {
    return 'En pausa (fuera de agentes de desarrollo ORUS hasta nuevo aviso)';
  }
  return 'En cola después del sistema comercial prioritario (Fases 1–3)';
}

/**
 * Construye el índice vivo y estructurado de proyectos leyendo ~/Antigravity/Zcontext/.
 */
export function buildProjectIndex(zcontextDir = DEFAULT_ZCONTEXT_DIR) {
  const grafo = safeReadJson(path.join(zcontextDir, 'GRAFO-ORUS.json'));
  const indiceMd = safeReadText(path.join(zcontextDir, 'INDICE-PROYECTOS.md'));
  const planMd = safeReadText(path.join(zcontextDir, 'PLAN-ORUS.md'));
  const bitacoraMd = safeReadText(path.join(zcontextDir, 'BITACORA-ORUS.md'));
  const docsBySlug = loadProjectDocs(zcontextDir);

  const zcontextAvailable = Boolean(grafo || indiceMd || planMd || docsBySlug.size > 0);
  const indexRows = parseMarkdownTables(indiceMd);
  const cronogramaMaestro = parsePlanFases(planMd);
  const decisionesGonzalo = parseDecisionesGonzalo(planMd);
  const bitacoraReciente = parseBitacoraEntries(bitacoraMd, 3);

  const rawNodes = Array.isArray(grafo?.nodos) ? grafo.nodos : [];
  const enlaces = Array.isArray(grafo?.enlaces) ? grafo.enlaces : [];

  const allBitacoraBullets = bitacoraReciente.flatMap((entry) => entry.bullets);

  const projects = rawNodes
    .filter((node) => node && node.capa >= 1 && node.capa <= 5)
    .filter((node) => !normalizeText(node.id).includes('leva') && !normalizeText(node.nombre).includes('leva'))
    .map((node) => {
      const empresa = resolveEmpresa(node, enlaces);
      const doc = docsBySlug.get(node.id) || null;
      const idxRow = findIndexRow(indexRows, node);

      const estadoBullets = doc ? extractBullets(doc.maestroSections['estado real hoy']) : [];
      const riesgoBullets = doc ? extractBullets(doc.maestroSections['riesgos']) : [];
      const pendienteBullets = doc ? extractBullets(doc.maestroSections['pendientes']) : [];

      const estado =
        estadoBullets[0] ||
        idxRow?.estado ||
        node.rol ||
        node.meta ||
        'Documentado en grafo (por confirmar detalle)';

      const alertas = [...riesgoBullets];
      if (node.nota && !alertas.some((a) => a.includes(node.nota))) {
        alertas.push(node.nota);
      }
      if (node.id === 'pinturas-jm') {
        alertas.push('Sin firmar: prohibido mostrar en material público.');
      }

      const bitacoraMatches = allBitacoraBullets.filter((b) => {
        const normB = normalizeText(b);
        return (
          normB.includes(normalizeText(node.nombre)) ||
          normB.includes(normalizeText(node.id))
        );
      });

      const avances = [...estadoBullets, ...bitacoraMatches].filter(
        (item, idx, arr) => arr.indexOf(item) === idx
      );
      if (avances.length === 0 && idxRow?.estado) {
        avances.push(`Estado en inventario: ${idxRow.estado}`);
      }

      const cronogramaItems =
        doc?.cronogramaRows?.length > 0
          ? doc.cronogramaRows.map((r) =>
              [r.fase, r.tarea, r.inicio && r.fin ? `${r.inicio}–${r.fin}` : '', r.estado]
                .filter(Boolean)
                .join(' · ')
            )
          : pendienteBullets;

      const cronograma = {
        resumen:
          doc?.cronogramaRows?.length > 0
            ? `${doc.cronogramaRows.length} hitos en CRONOGRAMA.md`
            : inferPhaseSchedule(node, cronogramaMaestro),
        items: cronogramaItems
      };

      return {
        id: node.id,
        empresa,
        nombre: node.nombre,
        capa: node.capa,
        prioridad: node.prioridad || (node.capa <= 2 ? 2 : 3),
        tipo: node.tipo || '',
        dominio: node.dominio || '',
        repo: node.repo || idxRow?.['repo y rama'] || '',
        carpeta: node.carpeta || idxRow?.['carpeta local'] || '',
        tieneMaestro: Boolean(doc?.maestroRaw),
        estado,
        alertas,
        avances,
        cronograma
      };
    });

  projects.sort((a, b) => {
    const compDiff = COMPANY_ORDER.indexOf(a.empresa) - COMPANY_ORDER.indexOf(b.empresa);
    if (compDiff !== 0) return compDiff;
    if (a.tieneMaestro !== b.tieneMaestro) return a.tieneMaestro ? -1 : 1;
    if (a.prioridad !== b.prioridad) return a.prioridad - b.prioridad;
    if (a.capa !== b.capa) return a.capa - b.capa;
    return a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' });
  });

  const conMaestro = projects.filter((p) => p.tieneMaestro).length;
  const conAlertas = projects.filter((p) => p.alertas.length > 0).length;

  return {
    generatedAt: new Date().toISOString(),
    zcontextAvailable,
    empresas: COMPANY_ORDER,
    counts: {
      total: projects.length,
      conMaestro,
      conAlertas
    },
    cronogramaMaestro,
    decisionesGonzalo,
    bitacoraReciente,
    projects
  };
}

/**
 * Construye el system prompt de Telemetry con contexto completo del Plan ORUS y sus proyectos.
 */
export function buildTelemetrySystemPrompt(snapshot, zcontextDir = DEFAULT_ZCONTEXT_DIR) {
  const generalContext =
    safeReadText(path.join(zcontextDir, 'CONTEXTO-GENERAL-ORUS.md')) ||
    safeReadText(LOCAL_FALLBACK_CONTEXT_PATH);

  const phasesBlock = (snapshot?.cronogramaMaestro || [])
    .map((f) => `- ${f.fase} (${f.fechas}) [${f.estado}]: ${f.objetivo} — Resp: ${f.responsable}`)
    .join('\n');

  const decisionsBlock = (snapshot?.decisionesGonzalo || [])
    .map((d, i) => `${i + 1}. ${d}`)
    .join('\n');

  const bitacoraBlock = (snapshot?.bitacoraReciente || [])
    .map((entry) => `### ${entry.titulo}\n${entry.bullets.map((b) => `- ${b}`).join('\n')}`)
    .join('\n\n');

  const projectsDigest = (snapshot?.projects || [])
    .map((p) => {
      const alertas = p.alertas.length > 0 ? p.alertas.slice(0, 3).join(' | ') : 'Ninguna';
      const avances = p.avances.length > 0 ? p.avances.slice(0, 3).join(' | ') : 'Por confirmar';
      const cronoItems =
        p.cronograma?.items?.length > 0 ? ` — Siguiente: ${p.cronograma.items.slice(0, 2).join(' | ')}` : '';
      return [
        `[${p.empresa}] ${p.nombre} (id: ${p.id}${p.dominio ? `, ${p.dominio}` : ''}${p.tieneMaestro ? ', con MAESTRO.md' : ''})`,
        `  Estado: ${p.estado}`,
        `  Alertas: ${alertas}`,
        `  Avances: ${avances}`,
        `  Cronograma: ${p.cronograma?.resumen || 'Por definir'}${cronoItems}`
      ].join('\n');
    })
    .join('\n');

  return [
    'Eres Telemetry, el chatbot de inteligencia operativa y seguimiento de proyectos del Plan ORUS para Gonzalo Gutiérrez Espinoza.',
    'Responde siempre en español, de forma directa, breve y accionable (pensado para lectura rápida en smartphone o escritorio).',
    '',
    'Reglas duras:',
    '- Todo proyecto se evalúa según su aporte a hacer rentables Vector Inside (marketing/Awwwards) y SyborX (sistemas a la medida).',
    '- Todas las tareas requieren autorización previa de Gonzalo. No inventes datos, precios, fechas ni estados: si algo no está confirmado, dilo explícitamente como "por confirmar".',
    '- Nunca expongas secretos, claves ni archivos .env.',
    '- LEVA: cero contacto. Brevemente y 4GUARD están fuera de los agentes de desarrollo de ORUS hasta nuevo aviso. Pinturas JM no se muestra en material público.',
    '- "CyberX" en dictado de voz significa SyborX.',
    '- Si el usuario pide una revisión general o estatus del Plan ORUS, responde exactamente con estos 5 puntos: 1) Qué se terminó, 2) Qué va tarde, 3) Alertas, 4) Qué falta de Gonzalo, 5) Siguientes tres tareas propuestas.',
    '',
    generalContext ? `--- CONTEXTO GENERAL ORUS ---\n${generalContext.trim()}` : '',
    phasesBlock ? `--- CRONOGRAMA MAESTRO ---\n${phasesBlock}` : '',
    decisionsBlock ? `--- DECISIONES PENDIENTES DE GONZALO ---\n${decisionsBlock}` : '',
    bitacoraBlock ? `--- BITÁCORA RECIENTE ---\n${bitacoraBlock}` : '',
    projectsDigest ? `--- ÍNDICE VIVO DE PROYECTOS (${snapshot.projects.length}) ---\n${projectsDigest}` : ''
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Obtiene el detalle completo de un nodo/proyecto específico (grafo + MAESTRO.md + CRONOGRAMA.md)
 * para consultas profundas de Telemetry desde el grafo 3D.
 */
export function getDetailedProjectContext(
  projectId,
  focusLabel = null,
  zcontextDir = DEFAULT_ZCONTEXT_DIR
) {
  const grafo = safeReadJson(path.join(zcontextDir, 'GRAFO-ORUS.json'));
  const rawNodes = Array.isArray(grafo?.nodos) ? grafo.nodos : [];
  const enlaces = Array.isArray(grafo?.enlaces) ? grafo.enlaces : [];

  const normId = normalizeText(projectId);
  const normLabel = normalizeText(focusLabel);

  const node = rawNodes.find((n) => {
    if (!n) return false;
    if (normId && normalizeText(n.id) === normId) return true;
    if (normLabel && normalizeText(n.nombre) === normLabel) return true;
    return false;
  });

  if (!node) return '';
  if (normalizeText(node.id).includes('leva') || normalizeText(node.nombre).includes('leva')) {
    return '';
  }

  const nodeById = new Map(rawNodes.map((n) => [n.id, n]));
  const relatedEdges = enlaces
    .filter((e) => e.de === node.id || e.a === node.id)
    .map((e) => {
      const otherId = e.de === node.id ? e.a : e.de;
      const otherName = nodeById.get(otherId)?.nombre || otherId;
      const dir = e.de === node.id ? '→' : '←';
      return `- ${e.tipo} (${dir} ${otherName})${e.nota ? `: ${e.nota}` : ''}`;
    });

  const docsBySlug = loadProjectDocs(zcontextDir);
  const doc = docsBySlug.get(node.id) || null;

  const metaLines = [
    `Nombre: ${node.nombre} (id: ${node.id})`,
    node.tipo ? `Tipo: ${node.tipo} · Capa ${node.capa}` : '',
    node.rol ? `Rol: ${node.rol}` : '',
    node.meta ? `Meta: ${node.meta}` : '',
    node.rubro ? `Rubro: ${node.rubro}` : '',
    node.dominio ? `Dominio: ${node.dominio}` : '',
    node.carpeta ? `Carpeta local: ${node.carpeta}` : '',
    node.repo ? `Repo: ${node.repo}` : '',
    node.nota ? `Nota: ${node.nota}` : ''
  ].filter(Boolean);

  return [
    `--- DETALLE PROFUNDO DEL NODO SELECCIONADO (${node.nombre}) ---`,
    metaLines.join('\n'),
    relatedEdges.length > 0 ? `Conexiones en el grafo (${relatedEdges.length}):\n${relatedEdges.join('\n')}` : '',
    doc?.maestroRaw ? `Documento MAESTRO completo:\n${doc.maestroRaw.trim()}` : '',
    doc?.cronogramaRaw ? `CRONOGRAMA.md completo:\n${doc.cronogramaRaw.trim()}` : ''
  ]
    .filter(Boolean)
    .join('\n\n');
}
