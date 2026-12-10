// client/src/components/PinLock.jsx
import React, { useState, useEffect } from 'react';
import { Delete, ShieldAlert, Cpu, Download } from 'lucide-react';
import { usePwaInstall } from '../hooks/usePwaInstall.js';

export function PinLock({ onUnlock, errorMsg, loading }) {
  const { canInstall, promptInstall } = usePwaInstall();
  const [pinInput, setPinInput] = useState('');
  const [pinLength, setPinLength] = useState(6);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/config', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const len = Number(data.pinLength);
        if (Number.isInteger(len) && len >= 6 && len <= 10) {
          setPinLength(len);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const handleDigit = async (digit) => {
    if (loading || pinInput.length >= pinLength) return;
    const nextPin = pinInput + digit;
    setPinInput(nextPin);

    if (nextPin.length === pinLength) {
      const ok = await onUnlock(nextPin);
      if (!ok) {
        setPinInput('');
      }
    }
  };

  const handleDelete = () => {
    if (loading) return;
    setPinInput((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (loading) return;
    setPinInput('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0b0c10]/95 backdrop-blur-[20px] select-none">
      <div className="w-full max-w-xs flex flex-col items-center">
        {/* Icono de hardware / seguridad */}
        <div className="w-16 h-16 rounded-2xl glass-panel flex items-center justify-center mb-6 border border-[#d9b963]/30 relative">
          <Cpu className="w-8 h-8 text-[#aa8bfb] relative z-10" />
        </div>

        <h1 className="font-display text-xl font-semibold tracking-tight text-white mb-2">
          Mac Remote AI
        </h1>
        <p className="text-xs font-normal text-neutral-400 mb-6 text-center">
          Ingresa el PIN de seguridad de {pinLength} dígitos configurado en <span className="font-mono text-[#80b8ff]">.env</span>
        </p>

        {/* Indicadores de PIN (círculos) */}
        <div className="flex items-center justify-center gap-4 mb-8">
          {Array.from({ length: pinLength }).map((_, idx) => {
            const isFilled = pinInput.length > idx;
            return (
              <div
                key={idx}
                className={`w-3.5 h-3.5 rounded-full transition-all duration-200 ${
                  isFilled
                    ? 'bg-[#aa8bfb] scale-110'
                    : 'bg-white/10 border border-white/20'
                }`}
              />
            );
          })}
        </div>

        {/* Mensaje de error o bloqueo */}
        {errorMsg && (
          <div className="w-full mb-6 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center gap-2 text-xs font-normal text-rose-300">
            <ShieldAlert className="w-4 h-4 shrink-0 text-rose-400" />
            <span className="leading-tight">{errorMsg}</span>
          </div>
        )}

        {/* Teclado numérico estilo iOS */}
        <div className="grid grid-cols-3 gap-4 w-full mb-6">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
            <button
              key={num}
              onClick={() => handleDigit(num.toString())}
              disabled={loading}
              aria-label={`Dígito ${num}`}
              className="h-16 rounded-2xl glass-pill flex items-center justify-center text-2xl font-semibold text-white active:scale-95 transition-transform"
            >
              {num}
            </button>
          ))}

          {/* Botón Borrar todo */}
          <button
            onClick={handleClear}
            disabled={loading || pinInput.length === 0}
            aria-label="Limpiar PIN"
            className="h-16 rounded-2xl glass-pill flex items-center justify-center text-xs font-normal text-neutral-400 hover:text-white active:scale-95 transition"
          >
            Limpiar
          </button>

          {/* Dígito 0 */}
          <button
            onClick={() => handleDigit('0')}
            disabled={loading}
            aria-label="Dígito 0"
            className="h-16 rounded-2xl glass-pill flex items-center justify-center text-2xl font-semibold text-white active:scale-95 transition-transform"
          >
            0
          </button>

          {/* Botón Retroceso */}
          <button
            onClick={handleDelete}
            disabled={loading || pinInput.length === 0}
            aria-label="Borrar último dígito"
            className="h-16 rounded-2xl glass-pill flex items-center justify-center text-neutral-300 hover:text-white active:scale-95 transition"
          >
            <Delete className="w-6 h-6" />
          </button>
        </div>

        {canInstall && (
          <button
            type="button"
            onClick={promptInstall}
            aria-label="Instalar aplicación en el teléfono"
            className="w-full min-h-[44px] py-3 px-4 rounded-2xl bg-[#aa8bfb]/20 hover:bg-[#aa8bfb]/30 border border-[#aa8bfb]/40 text-white text-xs font-semibold flex items-center justify-center gap-2 active:scale-95 transition"
          >
            <Download className="w-4 h-4 text-[#80b8ff]" />
            <span>Instalar app en el teléfono</span>
          </button>
        )}
      </div>
    </div>
  );
}
