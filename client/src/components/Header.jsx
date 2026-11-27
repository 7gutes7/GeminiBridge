// client/src/components/Header.jsx
import React from 'react';
import { Camera, Trash2, Lock, Laptop, Download } from 'lucide-react';
import { usePwaInstall } from '../hooks/usePwaInstall.js';

export function Header({
  isOnline,
  healthData,
  onTakeScreenshot,
  onClearChat,
  onLogout,
  actionLoading
}) {
  const { canInstall, promptInstall } = usePwaInstall();
  const formatUptime = (seconds) => {
    if (!seconds) return '0m';
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  };

  return (
    <header className="glass-panel sticky top-0 z-40 px-4 py-2.5 border-b border-white/5 flex items-center justify-between">
      {/* Información del equipo y LED de estado */}
      <div className="flex items-center gap-3 min-w-0">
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
            <Laptop className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
            <span className="text-xs font-semibold text-neutral-100 truncate max-w-[140px]">
              {healthData?.hostname || 'MacBook'}
            </span>
          </div>
          <span className="text-xs text-neutral-400 font-mono truncate">
            {isOnline ? `Activo: ${formatUptime(healthData?.uptime)}` : 'Desconectado'}
          </span>
        </div>
      </div>

      {/* Botones de acción rápida en cabecera (>= 44x44 px) */}
      <div className="flex items-center gap-1.5 shrink-0">
        {canInstall && (
          <button
            type="button"
            onClick={promptInstall}
            aria-label="Instalar aplicación"
            title="Instalar aplicación en el teléfono"
            className="glass-pill min-w-[44px] min-h-[44px] flex items-center justify-center text-blue-300 hover:text-white rounded-xl active:scale-95"
          >
            <Download className="w-4 h-4 text-blue-400" />
          </button>
        )}

        <button
          type="button"
          onClick={onTakeScreenshot}
          disabled={actionLoading || !isOnline}
          aria-label="Tomar captura de pantalla"
          title="Tomar captura rápida sin Gemini"
          className="glass-pill min-w-[44px] min-h-[44px] flex items-center justify-center text-neutral-300 hover:text-white rounded-xl active:scale-95 disabled:opacity-40"
        >
          <Camera className="w-4 h-4 text-blue-400" />
        </button>

        <button
          type="button"
          onClick={onClearChat}
          disabled={actionLoading}
          aria-label="Limpiar conversación"
          title="Limpiar conversación"
          className="glass-pill min-w-[44px] min-h-[44px] flex items-center justify-center text-neutral-400 hover:text-white rounded-xl active:scale-95 disabled:opacity-40"
        >
          <Trash2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onLogout}
          aria-label="Cerrar sesión"
          title="Cerrar sesión de PIN"
          className="glass-pill min-w-[44px] min-h-[44px] flex items-center justify-center text-neutral-400 hover:text-rose-400 rounded-xl active:scale-95"
        >
          <Lock className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
