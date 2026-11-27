// client/src/components/AppsDrawer.jsx
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { LayoutGrid, Search, X, RefreshCw } from 'lucide-react';

const CARD_COLORS = [
  'bg-blue-500/20 text-cyan-300 border-cyan-500/25',
  'bg-purple-500/20 text-purple-300 border-purple-500/25',
  'bg-emerald-500/20 text-emerald-300 border-emerald-500/25',
  'bg-amber-500/20 text-amber-300 border-amber-500/25',
  'bg-rose-500/20 text-rose-300 border-rose-500/25',
  'bg-sky-500/20 text-sky-300 border-sky-500/25'
];

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function chunkIntoRows(items, columns, keyPrefix) {
  const rows = [];
  for (let i = 0; i < items.length; i += columns) {
    rows.push({
      type: 'row',
      key: `${keyPrefix}-${i}`,
      items: items.slice(i, i + columns)
    });
  }
  return rows;
}

function AppCard({ app, onSelect, disabled }) {
  const [iconFailed, setIconFailed] = useState(false);
  const charCode = (app.name || 'A').charCodeAt(0) || 65;
  const colorClass = CARD_COLORS[charCode % CARD_COLORS.length];

  return (
    <button
      type="button"
      onClick={() => {
        if (!disabled) {
          onSelect(app);
        }
      }}
      disabled={disabled}
      title={app.name}
      aria-label={`Abrir ${app.name}`}
      className="h-14 w-full px-2.5 rounded-2xl bg-white/[0.04] hover:bg-white/[0.09] active:scale-[0.98] transition-colors duration-150 flex items-center gap-2.5 text-left border border-white/10 disabled:opacity-50 relative overflow-hidden"
    >
      <div className="relative shrink-0 w-8 h-8">
        {!iconFailed ? (
          <img
            src={`/api/apps/icon/${encodeURIComponent(app.bundleId)}`}
            alt=""
            loading="lazy"
            width={32}
            height={32}
            onError={() => setIconFailed(true)}
            className="w-8 h-8 rounded-lg object-contain bg-white/[0.03]"
          />
        ) : (
          <div
            className={`w-8 h-8 rounded-lg border flex items-center justify-center font-bold text-xs ${colorClass}`}
          >
            {(app.name || '?').charAt(0).toUpperCase()}
          </div>
        )}
        {app.running && (
          <span
            aria-label="En ejecución"
            className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0e0e12]"
          />
        )}
      </div>

      <span className="text-[13px] font-medium leading-tight text-neutral-100 line-clamp-2 break-words min-w-0">
        {app.name}
      </span>
    </button>
  );
}

export function AppsDrawer({ isOpen, onClose, onSelectApp, disabled }) {
  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [animatingIn, setAnimatingIn] = useState(false);
  const [columns, setColumns] = useState(2);

  const searchInputRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const previousFocusRef = useRef(null);

  const fetchApps = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/apps', {
        credentials: 'same-origin'
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Error ${res.status}: no se pudieron cargar las aplicaciones`);
      }

      const data = await res.json();
      setApps(Array.isArray(data.apps) ? data.apps : []);
    } catch (err) {
      console.error('Error fetching apps:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // Al abrir el panel, siempre refresca /api/apps (manteniendo lista anterior visible mientras actualiza running)
  useEffect(() => {
    if (isOpen) {
      previousFocusRef.current = document.activeElement;
      setAnimatingIn(true);
      fetchApps();
      const focusTimer = setTimeout(() => {
        searchInputRef.current?.focus();
      }, 150);
      return () => {
        clearTimeout(focusTimer);
        if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
          previousFocusRef.current.focus();
        }
      };
    }

    setSearchQuery('');
    setDebouncedQuery('');
    setAnimatingIn(false);
  }, [isOpen, fetchApps]);

  // Debounce de 150 ms en búsqueda
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery);
    }, 150);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Cerrar con tecla Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // Calcular número de columnas dinámicamente con ResizeObserver
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!isOpen || !el) return;

    const updateCols = (width) => {
      const next = Math.max(2, Math.floor(width / 160));
      setColumns(next);
    };

    updateCols(el.clientWidth);

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        updateCols(entry.contentRect.width);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [isOpen]);

  const normalizedQuery = useMemo(() => normalizeText(debouncedQuery.trim()), [debouncedQuery]);

  const filteredApps = useMemo(() => {
    if (!normalizedQuery) return apps;
    return apps.filter((app) => {
      const nameNorm = normalizeText(app.name);
      const bundleNorm = normalizeText(app.bundleId);
      return nameNorm.includes(normalizedQuery) || bundleNorm.includes(normalizedQuery);
    });
  }, [apps, normalizedQuery]);

  const virtualRows = useMemo(() => {
    if (normalizedQuery) {
      return chunkIntoRows(filteredApps, columns, 'search');
    }

    const rows = [];
    const runningApps = apps.filter((app) => app.running);
    const allAlphaApps = [...apps].sort((a, b) =>
      a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
    );

    if (runningApps.length > 0) {
      rows.push({
        type: 'header',
        key: 'header-running',
        title: 'En ejecución',
        count: runningApps.length
      });
      rows.push(...chunkIntoRows(runningApps, columns, 'running'));
    }

    if (allAlphaApps.length > 0) {
      rows.push({
        type: 'header',
        key: 'header-all',
        title: 'Todas A–Z',
        count: allAlphaApps.length
      });
      rows.push(...chunkIntoRows(allAlphaApps, columns, 'all'));
    }

    return rows;
  }, [apps, filteredApps, normalizedQuery, columns]);

  const rowVirtualizer = useVirtualizer({
    count: virtualRows.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 64,
    overscan: 6
  });

  if (!isOpen) return null;

  const displayCount = normalizedQuery ? filteredApps.length : apps.length;

  return (
    <div className="fixed inset-0 z-50">
      {/* Fondo sólido semitransparente sin backdrop-blur */}
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />

      {/* Hoja inferior sin backdrop-blur */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Aplicaciones"
        onAnimationEnd={() => setAnimatingIn(false)}
        style={{
          paddingBottom: 'env(safe-area-inset-bottom)',
          contain: 'layout paint'
        }}
        className={`absolute inset-x-0 bottom-0 w-screen max-w-full h-[85dvh] flex flex-col rounded-t-3xl bg-[#0e0e12] border-t border-white/10 overflow-hidden ${
          animatingIn ? 'animate-slide-up' : ''
        }`}
      >
        {/* Barra superior / Drag indicator */}
        <div className="pt-3 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-white/20" />
        </div>

        {/* Header con título, contador y botones >= 44x44 px */}
        <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="p-2 rounded-xl bg-indigo-500/15 border border-indigo-500/25 text-indigo-400 shrink-0">
              <LayoutGrid className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <span>Aplicaciones</span>
                <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-white/10 text-neutral-300 font-normal">
                  {displayCount} {displayCount === 1 ? 'app' : 'apps'}
                </span>
              </h2>
              <p className="text-xs text-neutral-400 truncate">Toca para abrir en macOS</p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={fetchApps}
              disabled={loading}
              aria-label="Refrescar lista de aplicaciones"
              title="Refrescar lista"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-neutral-300 hover:text-white hover:bg-white/10 active:scale-95 transition"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-indigo-400' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar panel de aplicaciones"
              title="Cerrar"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-neutral-300 hover:text-white hover:bg-white/10 active:scale-95 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Barra de búsqueda (text-base = 16px para evitar zoom móvil) */}
        <div className="p-3 border-b border-white/10 bg-[#0b0b0f] shrink-0">
          <div className="relative flex items-center">
            <Search className="absolute left-3 w-4 h-4 text-neutral-400 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar aplicación (ej. Terminal, Safari)..."
              aria-label="Buscar aplicación"
              className="w-full pl-9 pr-11 py-2.5 text-base rounded-xl bg-white/[0.06] border border-white/10 text-white placeholder-neutral-500 focus:outline-none focus:border-indigo-500/60 focus:ring-1 focus:ring-indigo-500/40 transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-1 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-neutral-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Contenedor scrolleable virtualizado */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto px-3 py-2"
        >
          {loading && apps.length === 0 ? (
            <div className="grid grid-cols-2 gap-2 pt-2">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-14 rounded-2xl bg-white/[0.04] border border-white/5 animate-pulse flex items-center gap-2.5 px-2.5"
                >
                  <div className="w-8 h-8 rounded-lg bg-white/10 shrink-0" />
                  <div className="h-3.5 w-24 rounded bg-white/10" />
                </div>
              ))}
            </div>
          ) : error && apps.length === 0 ? (
            <div className="py-12 px-4 flex flex-col items-center justify-center text-center">
              <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 mb-3">
                <X className="w-6 h-6" />
              </div>
              <p className="text-sm text-rose-300 font-medium mb-1">Error al cargar aplicaciones</p>
              <p className="text-xs text-neutral-400 max-w-xs mb-4">{error}</p>
              <button
                type="button"
                onClick={fetchApps}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-white font-medium border border-white/10 transition"
              >
                Reintentar
              </button>
            </div>
          ) : virtualRows.length === 0 ? (
            <div className="py-14 flex flex-col items-center justify-center text-center">
              <div className="p-3 rounded-2xl bg-white/5 border border-white/10 text-neutral-400 mb-3">
                <Search className="w-6 h-6" />
              </div>
              <p className="text-sm text-neutral-200 font-medium">
                Sin resultados para &quot;{debouncedQuery}&quot;
              </p>
            </div>
          ) : (
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative'
              }}
            >
              {rowVirtualizer.getVirtualItems().map((virtualItem) => {
                const row = virtualRows[virtualItem.index];
                return (
                  <div
                    key={row.key}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${virtualItem.size}px`,
                      transform: `translateY(${virtualItem.start}px)`
                    }}
                  >
                    {row.type === 'header' ? (
                      <div className="h-full flex items-end pb-2 px-1">
                        <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                          {row.title} ({row.count})
                        </span>
                      </div>
                    ) : (
                      <div
                        className="grid gap-2 h-full items-center"
                        style={{
                          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`
                        }}
                      >
                        {row.items.map((app) => (
                          <AppCard
                            key={app.bundleId}
                            app={app}
                            onSelect={onSelectApp}
                            disabled={disabled}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
