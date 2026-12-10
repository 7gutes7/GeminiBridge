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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-[#0b0c10]/85 backdrop-blur-[18px] animate-fadeIn"
    >
      <div className="w-full max-w-md rounded-2xl glass-panel p-6 border border-[#d9b963]/30 relative animate-slideUp">
        {/* Encabezado de alerta + contador */}
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#d9b963]/10 border border-[#d9b963]/30 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-[#d9b963]" />
            </div>
            <div className="min-w-0">
              <h2 id="confirm-modal-title" className="font-display text-sm font-semibold text-white tracking-tight">
                Confirmación de 2 Pasos
              </h2>
              <p className="text-xs font-normal text-neutral-300 mt-1">
                {summary || `¿Deseas autorizar la acción "${tool}" en tu Mac?`}
              </p>
            </div>
          </div>

          <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#d9b963]/15 border border-[#d9b963]/30 text-xs font-mono text-[#d9b963]">
            <Clock className="w-3.5 h-3.5" />
            <span>{secondsLeft}s</span>
          </span>
        </div>

        {/* Motivo de política y aplicación destino */}
        {(reason || app) && (
          <div className="mb-4 rounded-2xl bg-[#d9b963]/10 border border-[#d9b963]/20 px-4 py-2 text-xs font-normal text-neutral-200 space-y-1">
            {app && (
              <div>
                <span className="font-semibold">Aplicación:</span>{' '}
                <span className="font-mono text-[#80b8ff]">{app}</span>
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
        <div className="mb-6 bg-white/[0.04] rounded-2xl p-4 border border-white/10 font-mono text-xs text-[#80b8ff] overflow-x-auto max-h-48">
          <div className="flex items-center gap-2 text-xs text-neutral-400 mb-2 pb-1.5 border-b border-white/10">
            <Terminal className="w-3.5 h-3.5 text-neutral-400" />
            <span>Herramienta: {tool}</span>
          </div>
          <pre className="whitespace-pre-wrap break-all text-xs leading-relaxed">
            {typeof actionTarget === 'string' ? actionTarget : JSON.stringify(actionTarget, null, 2)}
          </pre>
        </div>

        {/* Advertencia de seguridad */}
        <p className="text-xs font-normal text-neutral-400 mb-6 leading-normal">
          ⚠️ Esta acción modifica el estado del sistema operativo o ejecuta comandos en tu Mac. Confirma solo si reconoces la instrucción.
        </p>

        {/* Botones de acción (48px) */}
        <div className="grid grid-cols-2 gap-2">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={() => onConfirm(actionId, false)}
            disabled={loading}
            className="w-full min-h-[48px] py-3 px-4 rounded-2xl glass-pill text-neutral-300 hover:text-white font-normal text-xs flex items-center justify-center gap-1.5 active:scale-95"
          >
            <X className="w-4 h-4 text-neutral-400" />
            <span>Cancelar</span>
          </button>

          <button
            type="button"
            onClick={() => onConfirm(actionId, true)}
            disabled={loading}
            className="w-full min-h-[48px] py-3 px-4 rounded-2xl bg-[#aa8bfb] hover:bg-[#9b78f8] text-[#0b0c10] font-semibold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition"
          >
            <Check className="w-4 h-4" />
            <span>{loading ? 'Ejecutando...' : 'Ejecutar en Mac'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
