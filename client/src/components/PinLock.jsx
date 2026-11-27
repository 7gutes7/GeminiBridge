// client/src/components/PinLock.jsx
import React, { useState } from 'react';
import { Lock, Delete, ShieldAlert, Cpu } from 'lucide-react';

export function PinLock({ onUnlock, errorMsg, loading }) {
  const [pinInput, setPinInput] = useState('');

  const handleDigit = (digit) => {
    if (loading) return;
    if (pinInput.length < 8) {
      const nextPin = pinInput + digit;
      setPinInput(nextPin);
      if (nextPin.length === 4) {
        // Enviar automáticamente con 4 dígitos
        onUnlock(nextPin);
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

  const handleSubmit = (e) => {
    e?.preventDefault();
    if (pinInput.length > 0 && !loading) {
      onUnlock(pinInput);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#09090b]/95 backdrop-blur-2xl select-none">
      <div className="w-full max-w-xs flex flex-col items-center">
        {/* Icono de hardware / seguridad */}
        <div className="w-16 h-16 rounded-3xl glass-panel flex items-center justify-center mb-6 shadow-2xl border border-white/10 relative">
          <div className="absolute inset-0 rounded-3xl bg-blue-500/10 blur-xl"></div>
          <Cpu className="w-8 h-8 text-blue-400 relative z-10" />
        </div>

        <h1 className="text-xl font-bold tracking-tight text-white mb-1">
          Mac Remote AI
        </h1>
        <p className="text-xs text-neutral-400 mb-6 text-center">
          Ingresa el PIN de seguridad configurado en <span className="font-mono text-neutral-300">.env</span>
        </p>

        {/* Indicadores de PIN (círculos) */}
        <div className="flex items-center justify-center gap-3 mb-8">
          {[0, 1, 2, 3].map((idx) => {
            const isFilled = pinInput.length > idx;
            return (
              <div
                key={idx}
                className={`w-3.5 h-3.5 rounded-full transition-all duration-200 ${
                  isFilled
                    ? 'bg-blue-500 scale-110 shadow-[0_0_12px_rgba(59,130,246,0.6)]'
                    : 'bg-white/10 border border-white/20'
                }`}
              />
            );
          })}
        </div>

        {/* Mensaje de error o bloqueo */}
        {errorMsg && (
          <div className="w-full mb-6 p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center gap-2.5 text-xs text-rose-300">
            <ShieldAlert className="w-4 h-4 shrink-0 text-rose-400" />
            <span className="leading-tight">{errorMsg}</span>
          </div>
        )}

        {/* Teclado numérico estilo iOS */}
        <div className="grid grid-cols-3 gap-3.5 w-full mb-6">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
            <button
              key={num}
              onClick={() => handleDigit(num.toString())}
              disabled={loading}
              className="h-16 rounded-2xl glass-pill flex items-center justify-center text-2xl font-semibold text-white active:scale-95 transition-transform"
            >
              {num}
            </button>
          ))}

          {/* Botón Borrar todo */}
          <button
            onClick={handleClear}
            disabled={loading || pinInput.length === 0}
            className="h-16 rounded-2xl glass-pill flex items-center justify-center text-xs font-medium text-neutral-400 hover:text-white active:scale-95 transition"
          >
            Limpiar
          </button>

          {/* Dígito 0 */}
          <button
            onClick={() => handleDigit('0')}
            disabled={loading}
            className="h-16 rounded-2xl glass-pill flex items-center justify-center text-2xl font-semibold text-white active:scale-95 transition-transform"
          >
            0
          </button>

          {/* Botón Retroceso */}
          <button
            onClick={handleDelete}
            disabled={loading || pinInput.length === 0}
            className="h-16 rounded-2xl glass-pill flex items-center justify-center text-neutral-300 hover:text-white active:scale-95 transition"
          >
            <Delete className="w-6 h-6" />
          </button>
        </div>

        {/* Botón Entrar si el PIN tiene más de 4 dígitos */}
        {pinInput.length >= 4 && (
          <button
            onClick={handleSubmit}
            disabled={loading}
            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-medium text-sm flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25 active:scale-[0.98] transition"
          >
            <Lock className="w-4 h-4" />
            <span>{loading ? 'Verificando...' : 'Desbloquear'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
