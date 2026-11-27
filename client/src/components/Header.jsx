// client/src/components/Header.jsx
import React from 'react';
import { Camera, Trash2, Lock, Laptop } from 'lucide-react';

export function Header({
  isOnline,
  healthData,
  onTakeScreenshot,
  onClearChat,
  onLogout,
  loading
}) {
  const formatUptime = (seconds) => {
    if (!seconds) return '0m';
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  };

  return (
    <header className="glass-panel sticky top-0 z-40 px-4 py-3 border-b border-white/5 flex items-center justify-between">
      {/* Información del equipo y LED de estado */}
      <div className="flex items-center gap-3">
        <div className="relative flex items-center justify-center">
          <div
            className={`w-2.5 h-2.5 rounded-full transition-colors duration-300 ${
              isOnline ? 'bg-emerald-400' : 'bg-rose-500'
            }`}
          />
          {isOnline && (
            <div className="absolute w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping opacity-75" />
          )}
        </div>

        <div className="flex flex-col">
          <div className="flex items-center gap-1.5">
            <Laptop className="w-3.5 h-3.5 text-neutral-400" />
            <span className="text-xs font-semibold text-neutral-100 truncate max-w-[130px]">
              {healthData?.hostname || 'MacBook'}
            </span>
          </div>
          <span className="text-[10px] text-neutral-400 font-mono">
            {isOnline ? `Activo: ${formatUptime(healthData?.uptime)}` : 'Desconectado'}
          </span>
        </div>
      </div>

      {/* Botones de acción rápida en cabecera */}
      <div className="flex items-center gap-1.5">
        {/* Captura instantánea de pantalla */}
        <button
          onClick={onTakeScreenshot}
          disabled={loading || !isOnline}
          className="glass-pill p-2 text-neutral-300 hover:text-white rounded-xl active:scale-95 disabled:opacity-40"
          title="Tomar captura rápida sin Gemini"
        >
          <Camera className="w-4 h-4 text-blue-400" />
        </button>

        {/* Limpiar chat */}
        <button
          onClick={onClearChat}
          disabled={loading}
          className="glass-pill p-2 text-neutral-400 hover:text-white rounded-xl active:scale-95"
          title="Limpiar conversación"
        >
          <Trash2 className="w-4 h-4" />
        </button>

        {/* Bloquear sesión / Cambiar PIN */}
        <button
          onClick={onLogout}
          className="glass-pill p-2 text-neutral-400 hover:text-rose-400 rounded-xl active:scale-95"
          title="Cerrar sesión de PIN"
        >
          <Lock className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
