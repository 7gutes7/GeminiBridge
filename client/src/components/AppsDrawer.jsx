// client/src/components/AppsDrawer.jsx
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { LayoutGrid, Search, X, AppWindow, RefreshCw, Loader2, Sparkles } from 'lucide-react';

export function AppsDrawer({ isOpen, onClose, onSelectApp, pin, disabled }) {
  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef(null);

  const fetchApps = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/apps', {
        headers: {
          'x-access-pin': pin || ''
        }
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Error ${res.status}: no se pudieron cargar las aplicaciones`);
      }

      const data = await res.json();
      setApps(data.apps || []);
    } catch (err) {
      console.error('Error fetching apps:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Cargar apps al abrir el drawer si la lista está vacía
  useEffect(() => {
    if (isOpen) {
      if (apps.length === 0) {
        fetchApps();
      }
      // Foco en el buscador al abrir
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 150);
    } else {
      setSearchQuery('');
    }
  }, [isOpen]);

  // Filtrado en tiempo real según la búsqueda
  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return apps;
    return apps.filter((app) => app.toLowerCase().includes(q));
  }, [apps, searchQuery]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end">
      {/* Backdrop con desenfoque líquido */}
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-md transition-opacity animate-fade-in"
        onClick={onClose}
      />

      {/* Bottom Sheet Modal */}
      <div className="relative z-10 w-full max-h-[85dvh] flex flex-col rounded-t-[28px] bg-[#0e0e12]/95 border-t border-white/10 shadow-2xl backdrop-blur-2xl overflow-hidden animate-slide-up">
        {/* Barra superior / Drag indicator */}
        <div className="pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1 rounded-full bg-white/20" />
        </div>

        {/* Header con título, contador y botón de cerrar */}
        <div className="flex items-center justify-between px-4 py-2 border-b border-white/5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-500/15 border border-indigo-500/25 text-indigo-400">
              <LayoutGrid className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                Aplicaciones
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/10 text-neutral-300 font-normal">
                  {filteredApps.length} {filteredApps.length === 1 ? 'app' : 'apps'}
                </span>
              </h2>
              <p className="text-[11px] text-neutral-400">Toca para abrir en macOS</p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={fetchApps}
              disabled={loading}
              title="Refrescar lista"
              className="p-2 rounded-xl text-neutral-400 hover:text-white hover:bg-white/5 active:scale-95 transition"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-indigo-400' : ''}`} />
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-neutral-400 hover:text-white hover:bg-white/10 active:scale-95 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Barra de búsqueda interactiva */}
        <div className="p-3 border-b border-white/5 bg-black/20">
          <div className="relative flex items-center">
            <Search className="absolute left-3 w-4 h-4 text-neutral-400 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar aplicación (ej. Safari, Terminal, Slack)..."
              className="w-full pl-9 pr-9 py-2 text-xs rounded-xl glass-card text-white placeholder-neutral-500 focus:outline-none focus:border-indigo-500/50 focus:ring-1 focus:ring-indigo-500/30 transition"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 p-1 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Contenido principal: Grid de aplicaciones */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {loading && apps.length === 0 ? (
            <div className="py-16 flex flex-col items-center justify-center text-center">
              <Loader2 className="w-8 h-8 text-indigo-400 animate-spin mb-3" />
              <p className="text-xs text-neutral-400 font-medium">Leyendo aplicaciones de macOS...</p>
              <p className="text-[11px] text-neutral-600 mt-1">/Applications y /System/Applications</p>
            </div>
          ) : error ? (
            <div className="py-12 px-4 flex flex-col items-center justify-center text-center">
              <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 mb-3">
                <X className="w-6 h-6" />
              </div>
              <p className="text-xs text-rose-300 font-medium mb-1">Error al cargar aplicaciones</p>
              <p className="text-[11px] text-neutral-400 max-w-xs mb-4">{error}</p>
              <button
                onClick={fetchApps}
                className="glass-pill px-4 py-1.5 rounded-xl text-xs text-white font-medium hover:bg-white/10"
              >
                Reintentar
              </button>
            </div>
          ) : filteredApps.length === 0 ? (
            <div className="py-14 flex flex-col items-center justify-center text-center">
              <div className="p-3 rounded-2xl bg-white/5 border border-white/5 text-neutral-500 mb-3">
                <Search className="w-6 h-6" />
              </div>
              <p className="text-xs text-neutral-300 font-medium">No se encontraron aplicaciones</p>
              <p className="text-[11px] text-neutral-500 mt-1">
                No hay coincidencias para "{searchQuery}"
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
              {filteredApps.map((appName) => {
                // Generar un color sutil determinista para el icono
                const charCode = appName.charCodeAt(0) || 65;
                const colors = [
                  'from-blue-500/20 to-cyan-500/20 text-cyan-300 border-cyan-500/20',
                  'from-purple-500/20 to-indigo-500/20 text-purple-300 border-purple-500/20',
                  'from-emerald-500/20 to-teal-500/20 text-emerald-300 border-emerald-500/20',
                  'from-amber-500/20 to-orange-500/20 text-amber-300 border-amber-500/20',
                  'from-rose-500/20 to-pink-500/20 text-rose-300 border-rose-500/20',
                  'from-sky-500/20 to-blue-500/20 text-sky-300 border-sky-500/20'
                ];
                const colorClass = colors[charCode % colors.length];

                return (
                  <button
                    key={appName}
                    onClick={() => {
                      if (!disabled) {
                        onSelectApp(appName);
                      }
                    }}
                    disabled={disabled}
                    className="glass-card hover:bg-white/10 active:scale-[0.97] transition-all duration-150 p-2.5 rounded-2xl flex items-center gap-2.5 text-left border border-white/5 hover:border-white/20 group"
                  >
                    <div
                      className={`w-8 h-8 rounded-xl bg-gradient-to-br ${colorClass} border flex items-center justify-center font-bold text-xs shrink-0 shadow-sm transition-transform group-hover:scale-105`}
                    >
                      {appName.charAt(0).toUpperCase()}
                    </div>
                    <span className="text-xs font-medium text-neutral-200 truncate group-hover:text-white transition-colors">
                      {appName}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
