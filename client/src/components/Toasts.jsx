// client/src/components/Toasts.jsx
import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

const ToastsContext = createContext(null);

const MAX_TOASTS = 3;
const AUTO_CLOSE_MS = 5000;

export function ToastsProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timersRef = useRef(new Map());

  const dismissToast = useCallback((id) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    ({ type = 'info', text }) => {
      if (!text) return;
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      setToasts((prev) => {
        const next = [...prev, { id, type, text }];
        if (next.length > MAX_TOASTS) {
          const removed = next.slice(0, next.length - MAX_TOASTS);
          for (const item of removed) {
            const t = timersRef.current.get(item.id);
            if (t) {
              clearTimeout(t);
              timersRef.current.delete(item.id);
            }
          }
          return next.slice(-MAX_TOASTS);
        }
        return next;
      });

      const timer = setTimeout(() => {
        dismissToast(id);
      }, AUTO_CLOSE_MS);
      timersRef.current.set(id, timer);
    },
    [dismissToast]
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  return (
    <ToastsContext.Provider value={{ pushToast, dismissToast }}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-x-0 z-50 pointer-events-none flex flex-col items-center gap-2 px-3"
        style={{ bottom: 'calc(5.25rem + env(safe-area-inset-bottom))' }}
      >
        {toasts.map((toast) => {
          const styles =
            toast.type === 'error'
              ? 'bg-rose-950/95 border-rose-500/40 text-rose-100'
              : toast.type === 'success'
                ? 'bg-emerald-950/95 border-emerald-500/40 text-emerald-100'
                : 'bg-[#0b0c10]/95 backdrop-blur-[18px] border-white/10 text-neutral-100';

          const Icon =
            toast.type === 'error'
              ? AlertCircle
              : toast.type === 'success'
                ? CheckCircle2
                : Info;

          const iconColor =
            toast.type === 'error'
              ? 'text-rose-400'
              : toast.type === 'success'
                ? 'text-emerald-400'
                : 'text-[#80b8ff]';

          return (
            <div
              key={toast.id}
              className={`pointer-events-auto w-full max-w-md rounded-2xl border px-4 py-2 flex items-center gap-2.5 text-xs font-normal ${styles}`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} />
              <span className="flex-1 leading-snug break-words">{toast.text}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Cerrar notificación"
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-xl text-neutral-300 hover:text-white active:scale-95 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastsContext.Provider>
  );
}

export function useToasts() {
  const ctx = useContext(ToastsContext);
  if (!ctx) {
    return { pushToast: () => {}, dismissToast: () => {} };
  }
  return ctx;
}
