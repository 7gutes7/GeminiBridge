// client/src/components/ConfirmModal.jsx
import React, { useEffect, useRef, useState } from 'react';
import { ShieldAlert, Terminal, X, Check, Clock } from 'lucide-react';

export function ConfirmModal({ pendingConfirmation, onConfirm, loading }) {
  const cancelBtnRef = useRef(null);
  const previousFocusRef = useRef(null);
  const [secondsLeft, setSecondsLeft] = useState(120);

  useEffect(() => {
    if (!pendingConfirmation) return undefined;

    const updateRemaining = () => {
      const target = pendingConfirmation.expiresAt || Date.now() + 120000;
      const secs = Math.max(0, Math.ceil((target - Date.now()) / 1000));
      setSecondsLeft(secs);
    };

    updateRemaining();
    const interval = setInterval(updateRemaining, 1000);
    return () => clearInterval(interval);
  }, [pendingConfirmation]);

  useEffect(() => {
    if (!pendingConfirmation) return undefined;

    previousFocusRef.current = document.activeElement;
    const focusTimer = setTimeout(() => {
      cancelBtnRef.current?.focus();
    }, 50);

    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !loading) {
        onConfirm(pendingConfirmation.actionId, false);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, [pendingConfirmation, loading, onConfirm]);

  if (!pendingConfirmation) return null;

  const { actionId, tool, args, summary, details, reason, app } = pendingConfirmation;
  const actionTarget =
    args?.texto || args?.comando || args?.bundleId || args?.nombre || details || JSON.stringify(args, null, 2);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xl animate-fadeIn"
    >
      <div className="w-full max-w-md rounded-3xl glass-panel p-5 border border-amber-500/30 shadow-[0_20px_50px_rgba(0,0,0,0.8)] relative animate-slideUp">
        {/* Encabezado de alerta + contador */}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-amber-400" />
            </div>
            <div className="min-w-0">
              <h2 id="confirm-modal-title" className="text-sm font-bold text-white tracking-tight">
                Confirmación de 2 Pasos
              </h2>
              <p className="text-xs text-neutral-300 mt-0.5">
                {summary || `¿Deseas autorizar la acción "${tool}" en tu Mac?`}
              </p>
            </div>
          </div>

          <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-xs font-mono text-amber-300">
            <Clock className="w-3.5 h-3.5" />
            <span>{secondsLeft}s</span>
          </span>
        </div>

        {/* Motivo de política y aplicación destino */}
        {(reason || app) && (
          <div className="mb-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 px-3 py-2 text-xs text-amber-200 space-y-0.5">
            {app && (
              <div>
                <span className="font-semibold">Aplicación:</span>{' '}
                <span className="font-mono">{app}</span>
              </div>
            )}
            {reason && (
              <div>
                <span className="font-semibold">Motivo:</span> {reason}
              </div>
            )}
          </div>
        )}

        {/* Detalle del comando, texto o argumentos */}
        <div className="mb-5 bg-black/60 rounded-2xl p-3.5 border border-white/5 font-mono text-xs text-amber-300/90 overflow-x-auto max-h-48">
          <div className="flex items-center gap-1.5 text-xs text-neutral-400 mb-1.5 pb-1 border-b border-white/5">
            <Terminal className="w-3.5 h-3.5 text-neutral-400" />
            <span>Herramienta: {tool}</span>
          </div>
          <pre className="whitespace-pre-wrap break-all text-xs leading-relaxed">
            {typeof actionTarget === 'string' ? actionTarget : JSON.stringify(actionTarget, null, 2)}
          </pre>
        </div>

        {/* Advertencia de seguridad */}
        <p className="text-xs text-neutral-400 mb-5 leading-normal">
          ⚠️ Esta acción modifica el estado del sistema operativo o ejecuta comandos en tu Mac. Confirma solo si reconoces la instrucción.
        </p>

        {/* Botones de acción (48px) */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={() => onConfirm(actionId, false)}
            disabled={loading}
            className="w-full min-h-[48px] py-3 px-4 rounded-xl glass-pill text-neutral-300 hover:text-white font-medium text-xs flex items-center justify-center gap-1.5 active:scale-95"
          >
            <X className="w-4 h-4 text-neutral-400" />
            <span>Cancelar</span>
          </button>

          <button
            type="button"
            onClick={() => onConfirm(actionId, true)}
            disabled={loading}
            className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-600/25 active:scale-95 transition"
          >
            <Check className="w-4 h-4" />
            <span>{loading ? 'Ejecutando...' : 'Ejecutar en Mac'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
