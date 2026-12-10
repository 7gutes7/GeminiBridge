// client/src/components/Header.jsx
import React from 'react';
import {
  Camera,
  Trash2,
  Lock,
  Laptop,
  Download,
  Sparkles,
  Orbit,
  Brain,
  LayoutList,
  Monitor
} from 'lucide-react';
import { usePwaInstall } from '../hooks/usePwaInstall.js';
import { PushToggle } from './PushToggle.jsx';

export function Header({
  isOnline,
  healthData,
  geminiStatus,
  geminiChecking,
  onPingGemini,
  onTakeScreenshot,
  onClearChat,
  onLogout,
  actionLoading,
  autonomyMode = 'full',
  limits = null,
  onChangeMode,
  agentRunning = false,
  activeView = 'telemetry',
  onChangeView,
  projectsCount = 0
}) {
  const { canInstall, promptInstall } = usePwaInstall();
  const formatUptime = (seconds) => {
    if (!seconds) return '0m';
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  };

  const geminiConfigured = Boolean(healthData?.geminiConfigured);
  const geminiFailed = geminiStatus && geminiStatus.ok === false;
  const geminiVerifiedOk = geminiStatus && geminiStatus.ok === true;
  const geminiBadgeClass = !geminiConfigured || geminiFailed
    ? 'border-[#d9b963]/40 bg-[#d9b963]/10 text-[#d9b963]'
    : geminiVerifiedOk
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
      : 'border-[#aa8bfb]/40 bg-[#aa8bfb]/15 text-[#aa8bfb]';

  const geminiLabel = geminiChecking
    ? 'Verificando…'
    : !geminiConfigured
      ? 'Sin API'
      : geminiFailed
        ? 'Gemini Error'
        : 'Gemini';

  const navItems = [
    { id: 'telemetry', label: 'Telemetry', icon: Brain },
    { id: 'index', label: 'Índice', icon: LayoutList, badge: projectsCount || null },
    { id: 'grafo', label: 'Grafo', icon: Orbit },
    { id: 'mac', label: 'Control Mac', icon: Monitor }
  ];

  return (
    <header className="shrink-0 bg-[#0b0c10]/85 backdrop-blur-[18px] sticky top-0 z-40 border-b border-white/10 select-none">
      <div className="px-4 py-2.5 flex items-center justify-between gap-2">
        {/* Información del equipo y LED de estado */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="relative flex items-center justify-center shrink-0">
            <div
              className={`w-2.5 h-2.5 rounded-full transition-colors duration-300 ${
                isOnline ? 'bg-emerald-400' : 'bg-rose-500'
              }`}
            />
            {isOnline && (
              <div className="absolute w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping opacity-75" />
            )}
          </div>

          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-1.5">
              <Laptop className="w-3.5 h-3.5 text-[#d9b963] shrink-0" />
              <span className="text-xs font-semibold text-neutral-100 truncate max-w-[120px]">
                {healthData?.hostname || 'MacBook'}
              </span>
            </div>
            <span className="text-xs text-[#80b8ff] font-mono truncate">
              {isOnline ? `Activo: ${formatUptime(healthData?.uptime)}` : 'Desconectado'}
            </span>
          </div>
        </div>

        {/* Botones de acción rápida en cabecera (>= 44x44 px) */}
        <div className="flex items-center gap-2 shrink-0">
          {onChangeMode && activeView === 'mac' && (
            <div
              role="group"
              aria-label="Modo de autonomía"
              title={
                limits
                  ? `${autonomyMode === 'strict' ? 'Estricto' : 'Libre'}: ${limits.maxActions} acciones · ${limits.maxSeconds} s`
                  : 'Modo de autonomía'
              }
              className={`flex items-center rounded-2xl border border-white/10 bg-white/[0.06] overflow-hidden text-[11px] font-semibold ${
                agentRunning || !isOnline ? 'opacity-50' : ''
              }`}
            >
              {[
                ['full', 'Libre'],
                ['strict', 'Estricto']
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => autonomyMode !== value && onChangeMode(value)}
                  disabled={agentRunning || !isOnline}
                  aria-pressed={autonomyMode === value}
                  className={`min-h-[44px] px-2.5 transition active:scale-95 ${
                    autonomyMode === value
                      ? value === 'full'
                        ? 'bg-[#aa8bfb]/20 text-[#aa8bfb]'
                        : 'bg-[#d9b963]/20 text-[#d9b963]'
                      : 'text-neutral-400 hover:text-white font-normal'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={onPingGemini}
            disabled={!isOnline || geminiChecking}
            aria-label="Verificar estado de Gemini"
            title={
              healthData?.geminiModel
                ? `Modelo: ${healthData.geminiModel} · Toca para verificar conexión`
                : 'Toca para verificar conexión con Gemini'
            }
            className={`min-h-[44px] px-3 rounded-2xl border text-xs font-semibold flex items-center gap-1.5 transition active:scale-95 disabled:opacity-50 ${geminiBadgeClass}`}
          >
            <Sparkles className={`w-3.5 h-3.5 shrink-0 ${geminiChecking ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{geminiLabel}</span>
          </button>

          <PushToggle />

          {canInstall && (
            <button
              type="button"
              onClick={promptInstall}
              aria-label="Instalar aplicación"
              title="Instalar aplicación en el teléfono"
              className="glass-pill min-w-[44px] min-h-[44px] flex items-center justify-center text-[#80b8ff] hover:text-white rounded-2xl active:scale-95"
            >
              <Download className="w-4 h-4 text-[#80b8ff]" />
            </button>
          )}

          {activeView === 'mac' && (
            <button
              type="button"
              onClick={onTakeScreenshot}
              disabled={actionLoading || !isOnline}
              aria-label="Tomar captura de pantalla"
              title="Tomar captura rápida sin Gemini"
              className="glass-pill min-w-[44px] min-h-[44px] flex items-center justify-center text-neutral-300 hover:text-white rounded-2xl active:scale-95 disabled:opacity-40"
            >
              <Camera className="w-4 h-4 text-[#80b8ff]" />
            </button>
          )}

          {activeView !== 'index' && activeView !== 'grafo' && (
            <button
              type="button"
              onClick={onClearChat}
              disabled={actionLoading}
              aria-label="Limpiar conversación"
              title="Limpiar conversación"
              className="glass-pill min-w-[44px] min-h-[44px] flex items-center justify-center text-neutral-400 hover:text-white rounded-2xl active:scale-95 disabled:opacity-40"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onLogout}
            aria-label="Cerrar sesión"
            title="Cerrar sesión de PIN"
            className="glass-pill min-w-[44px] min-h-[44px] flex items-center justify-center text-neutral-400 hover:text-rose-400 rounded-2xl active:scale-95"
          >
            <Lock className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Navegación principal: Telemetry, Índice, Control Mac y Grafo */}
      <nav
        aria-label="Vistas principales"
        className="px-4 pb-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeView?.(item.id)}
              aria-pressed={isActive}
              className={`shrink-0 min-h-[44px] px-3 rounded-2xl text-xs border flex items-center gap-1.5 transition active:scale-95 ${
                isActive
                  ? 'bg-[#aa8bfb]/20 border-[#aa8bfb]/50 text-[#aa8bfb] font-semibold'
                  : 'bg-white/[0.04] border-white/10 text-neutral-300 hover:text-white font-normal'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{item.label}</span>
              {item.badge !== null && item.badge !== undefined && (
                <span className="font-mono text-[11px] text-[#80b8ff]">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}

        <a
          href="/grafo.html"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Abrir Grafo 3D en pestaña nueva"
          title="Abrir visor 3D en pantalla completa"
          className="shrink-0 glass-pill min-h-[44px] px-3 rounded-2xl text-xs font-normal text-[#80b8ff] hover:text-white flex items-center gap-1.5 active:scale-95"
        >
          <Orbit className="w-3.5 h-3.5 shrink-0" />
          <span>Full</span>
        </a>
      </nav>
    </header>
  );
}
