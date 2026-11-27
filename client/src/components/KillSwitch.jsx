// client/src/components/KillSwitch.jsx
import React, { useRef, useState } from 'react';
import { OctagonX } from 'lucide-react';

const LONG_PRESS_MS = 800;

export function KillSwitch({ visible, onStop }) {
  const timerRef = useRef(null);
  const longPressFiredRef = useRef(false);
  const [holding, setHolding] = useState(false);

  if (!visible) return null;

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setHolding(false);
  };

  const handlePointerDown = () => {
    longPressFiredRef.current = false;
    setHolding(true);
    timerRef.current = setTimeout(() => {
      longPressFiredRef.current = true;
      setHolding(false);
      onStop?.(true);
    }, LONG_PRESS_MS);
  };

  const handlePointerUp = () => {
    const firedGlobal = longPressFiredRef.current;
    clearTimer();
    if (!firedGlobal) {
      onStop?.(false);
    }
  };

  return (
    <button
      type="button"
      aria-label="Detener agente"
      title="Toca para detener · Mantén 0.8s para parada global"
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerLeave={clearTimer}
      onPointerCancel={clearTimer}
      className={`fixed right-4 z-40 min-w-[44px] min-h-[44px] px-3.5 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold tracking-wide flex items-center gap-1.5 shadow-xl shadow-rose-900/50 border border-rose-400/40 active:scale-95 transition ${
        holding ? 'ring-4 ring-rose-400/50 scale-95' : ''
      }`}
      style={{ bottom: 'calc(5.5rem + env(safe-area-inset-bottom))' }}
    >
      <OctagonX className="w-4 h-4 shrink-0" />
      <span>DETENER</span>
    </button>
  );
}
