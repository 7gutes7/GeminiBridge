// client/src/components/ProjectIndexView.jsx
import React, { useMemo, useState } from 'react';
import {
  Search,
  RefreshCw,
  Building2,
  AlertTriangle,
  CheckCircle2,
  Calendar,
  MessageSquare,
  ChevronDown,
  ChevronUp
} from 'lucide-react';

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function ProjectCard({ project, onAskTelemetry }) {
  const [expanded, setExpanded] = useState(false);

  const visibleAvances = expanded ? project.avances : project.avances.slice(0, 2);
  const hiddenCount = Math.max(0, project.avances.length - 2) + (project.cronograma?.items?.length || 0);

  return (
    <article className="glass-card p-4 rounded-2xl flex flex-col gap-4">
      {/* 1. Empresa + 2. Nombre de proyecto */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-mono text-[#d9b963] mb-1">
            <Building2 className="w-3.5 h-3.5 shrink-0" />
            <span>{project.empresa}</span>
          </div>
          <h3 className="font-display text-base font-semibold text-white leading-snug">
            {project.nombre}
          </h3>
          {(project.dominio || project.repo) && (
            <p className="text-xs font-mono text-[#80b8ff] truncate mt-1">
              {project.dominio || project.repo}
            </p>
          )}
        </div>

        <span
          className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-mono border ${
            project.tieneMaestro
              ? 'border-[#aa8bfb]/40 bg-[#aa8bfb]/15 text-[#aa8bfb]'
              : 'border-white/10 bg-white/[0.04] text-neutral-400'
          }`}
        >
          {project.tieneMaestro ? 'MAESTRO' : `Capa ${project.capa}`}
        </span>
      </div>

      {/* 3. Estado */}
      <div>
        <span className="block text-[11px] font-mono uppercase tracking-wider text-neutral-400 mb-1">
          Estado
        </span>
        <p className="text-xs font-normal text-neutral-100 leading-relaxed">
          {project.estado}
        </p>
      </div>

      {/* 4. Alertas */}
      <div>
        <span className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-neutral-400 mb-1">
          <AlertTriangle className="w-3.5 h-3.5 text-[#d9b963]" />
          <span>Alertas ({project.alertas.length})</span>
        </span>
        {project.alertas.length === 0 ? (
          <p className="text-xs font-normal text-neutral-400">Sin alertas registradas</p>
        ) : (
          <ul className="space-y-1">
            {(expanded ? project.alertas : project.alertas.slice(0, 2)).map((alerta, idx) => (
              <li key={idx} className="text-xs font-normal text-[#d9b963] leading-relaxed">
                • {alerta}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* 5. Avances */}
      <div>
        <span className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-neutral-400 mb-1">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          <span>Avances</span>
        </span>
        {visibleAvances.length === 0 ? (
          <p className="text-xs font-normal text-neutral-400">Por confirmar</p>
        ) : (
          <ul className="space-y-1">
            {visibleAvances.map((item, idx) => (
              <li key={idx} className="text-xs font-normal text-neutral-200 leading-relaxed">
                • {item}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* 6. Cronograma */}
      <div>
        <span className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-neutral-400 mb-1">
          <Calendar className="w-3.5 h-3.5 text-[#80b8ff]" />
          <span>Cronograma</span>
        </span>
        <p className="text-xs font-normal text-[#80b8ff] leading-relaxed">
          {project.cronograma?.resumen || 'Por definir'}
        </p>
        {expanded && project.cronograma?.items?.length > 0 && (
          <ul className="mt-2 space-y-1">
            {project.cronograma.items.map((item, idx) => (
              <li key={idx} className="text-xs font-normal text-neutral-300 leading-relaxed">
                • {item}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Acciones */}
      <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
        {hiddenCount > 0 ? (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="min-h-[44px] px-3 rounded-2xl text-xs font-normal text-[#80b8ff] hover:text-white flex items-center gap-1 transition"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Ver menos</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Ver más</span>
              </>
            )}
          </button>
        ) : (
          <span />
        )}

        <button
          type="button"
          onClick={() => onAskTelemetry(project)}
          className="min-h-[44px] px-4 rounded-2xl bg-[#aa8bfb] hover:bg-[#9b78f8] text-[#0b0c10] text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition"
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span>Preguntar a Telemetry</span>
        </button>
      </div>
    </article>
  );
}

export function ProjectIndexView({
  indexData,
  loading,
  onRefresh,
  onAskTelemetry
}) {
  const [selectedEmpresa, setSelectedEmpresa] = useState('Todas');
  const [query, setQuery] = useState('');

  const projects = indexData?.projects || [];
  const empresas = indexData?.empresas || [];

  const filteredProjects = useMemo(() => {
    const q = normalizeText(query.trim());
    return projects.filter((p) => {
      if (selectedEmpresa !== 'Todas' && p.empresa !== selectedEmpresa) {
        return false;
      }
      if (!q) return true;
      const haystack = normalizeText(
        [
          p.empresa,
          p.nombre,
          p.estado,
          p.dominio,
          p.repo,
          ...(p.alertas || []),
          ...(p.avances || []),
          p.cronograma?.resumen || ''
        ].join(' ')
      );
      return haystack.includes(q);
    });
  }, [projects, selectedEmpresa, query]);

  const groupedByEmpresa = useMemo(() => {
    const groups = [];
    for (const emp of empresas) {
      const items = filteredProjects.filter((p) => p.empresa === emp);
      if (items.length > 0) {
        groups.push({ empresa: emp, items });
      }
    }
    return groups;
  }, [empresas, filteredProjects]);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0b0c10]">
      {/* Controles de filtro y búsqueda */}
      <div className="shrink-0 p-4 border-b border-white/10 space-y-4">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 flex items-center">
            <Search className="absolute left-3 w-4 h-4 text-neutral-400 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar empresa, proyecto, estado o alerta…"
              aria-label="Buscar en el índice de proyectos"
              className="w-full pl-9 pr-4 py-2.5 text-base font-normal rounded-2xl bg-white/[0.06] border border-white/10 text-white placeholder-neutral-500 focus:outline-none focus:border-[#aa8bfb]/60 transition"
            />
          </div>

          <button
            type="button"
            onClick={() => onRefresh(true)}
            disabled={loading}
            aria-label="Actualizar índice desde Zcontext"
            title="Actualizar índice desde Zcontext"
            className="glass-pill min-w-[44px] min-h-[44px] flex items-center justify-center text-[#80b8ff] hover:text-white rounded-2xl disabled:opacity-40"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#aa8bfb]' : ''}`} />
          </button>
        </div>

        {/* Chips de empresa */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {['Todas', ...empresas].map((emp) => {
            const count =
              emp === 'Todas'
                ? projects.length
                : projects.filter((p) => p.empresa === emp).length;
            const active = selectedEmpresa === emp;
            return (
              <button
                key={emp}
                type="button"
                onClick={() => setSelectedEmpresa(emp)}
                aria-pressed={active}
                className={`shrink-0 min-h-[44px] px-3 py-2 rounded-2xl text-xs border transition flex items-center gap-2 ${
                  active
                    ? 'bg-[#aa8bfb]/20 border-[#aa8bfb]/50 text-[#aa8bfb] font-semibold'
                    : 'bg-white/[0.06] border-white/10 text-neutral-300 hover:text-white font-normal'
                }`}
              >
                <span>{emp}</span>
                <span className="font-mono text-[#80b8ff]">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Listado agrupado por Empresa */}
      <div className="flex-1 overflow-y-auto p-4 space-y-8">
        {loading && projects.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="glass-card p-4 h-48 animate-pulse" />
            ))}
          </div>
        ) : groupedByEmpresa.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-normal text-neutral-400">
              No se encontraron proyectos con ese filtro.
            </p>
          </div>
        ) : (
          groupedByEmpresa.map((group) => (
            <section key={group.empresa} className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#d9b963]" />
                  <span>{group.empresa}</span>
                </h2>
                <span className="text-xs font-mono text-[#80b8ff]">
                  {group.items.length} {group.items.length === 1 ? 'proyecto' : 'proyectos'}
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {group.items.map((project) => (
                  <ProjectCard
                    key={project.id}
                    project={project}
                    onAskTelemetry={onAskTelemetry}
                  />
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
