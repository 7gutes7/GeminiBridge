// client/src/components/TelemetryChat.jsx
import React, { useEffect, useRef, useState } from 'react';
import { Brain, Send, Mic, MicOff, User, X, Trash2, ArrowDown } from 'lucide-react';
import { NeuralCanvas } from './NeuralCanvas.jsx';
import { useSpeechToText } from '../hooks/useSpeechToText.js';
import { useToasts } from './Toasts.jsx';

const SUGGESTED_PROMPTS = [
  'Dame la revisión ejecutiva del Plan ORUS (los 5 puntos)',
  '¿Qué alertas activas tenemos hoy por empresa?',
  'Resumen de estado, avances y cronograma de SyborX y Vector Inside'
];

export function TelemetryChat({
  messages,
  loading,
  isOnline,
  indexCounts,
  focusedProject,
  onClearFocus,
  onSendMessage,
  onClearChat
}) {
  const { pushToast } = useToasts();
  const [inputText, setInputText] = useState('');
  const [showScrollButton, setShowScrollButton] = useState(false);
  const containerRef = useRef(null);
  const bottomRef = useRef(null);
  const isNearBottomRef = useRef(true);

  const {
    isSupported: isVoiceSupported,
    isListening,
    stop: stopVoice,
    toggle: toggleVoice
  } = useSpeechToText({
    onTranscript: (transcript) => setInputText(transcript),
    onError: (msg) => pushToast({ type: 'error', text: msg })
  });

  useEffect(() => {
    if (messages.length === 0) {
      isNearBottomRef.current = true;
      setShowScrollButton(false);
      return;
    }
    if (isNearBottomRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    } else {
      setShowScrollButton(true);
    }
  }, [messages, loading]);

  const handleScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distance < 120;
    isNearBottomRef.current = near;
    if (near) setShowScrollButton(false);
  };

  const scrollToBottom = () => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    isNearBottomRef.current = true;
    setShowScrollButton(false);
  };

  const handleSend = (e) => {
    e?.preventDefault();
    if (isListening && stopVoice) stopVoice();
    if (!inputText.trim() || loading || !isOnline) return;
    onSendMessage(inputText.trim(), focusedProject?.id || null);
    setInputText('');
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="relative flex-1 min-h-0 flex flex-col">
      <NeuralCanvas active={loading} />

      <div className="relative z-10 flex-1 min-h-0 flex flex-col">
        {messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none overflow-y-auto">
            <div className="w-16 h-16 rounded-2xl glass-panel flex items-center justify-center mb-6 border border-[#d9b963]/30">
              <Brain className="w-7 h-7 text-[#aa8bfb]" />
            </div>

            <h2 className="font-display text-lg font-semibold text-white mb-2">
              Telemetry
            </h2>
            <p className="text-xs font-normal text-neutral-300 max-w-sm leading-relaxed mb-4">
              Red neuronal de contexto vivo con todos los proyectos, alertas, avances y cronogramas del Plan ORUS.
            </p>

            {indexCounts && (
              <div className="flex flex-wrap items-center justify-center gap-2 mb-8 font-mono text-xs">
                <span className="glass-pill px-3 py-1.5 text-[#80b8ff]">
                  {indexCounts.total} proyectos
                </span>
                <span className="glass-pill px-3 py-1.5 text-[#aa8bfb]">
                  {indexCounts.conMaestro} maestros
                </span>
                <span className="glass-pill px-3 py-1.5 text-[#d9b963]">
                  {indexCounts.conAlertas} con alertas
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-6 w-full max-w-sm text-left">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => {
                    if (!loading && isOnline) {
                      onSendMessage(prompt, focusedProject?.id || null);
                    }
                  }}
                  className="glass-card p-4 rounded-2xl text-xs font-normal text-neutral-200 text-left hover:bg-white/10 active:scale-[0.98] transition min-h-[44px]"
                >
                  &quot;{prompt}&quot;
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="relative flex-1 min-h-0 flex flex-col">
            <div
              ref={containerRef}
              onScroll={handleScroll}
              className="flex-1 overflow-y-auto p-4 space-y-6"
            >
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} space-y-2`}
                  >
                    <div className="flex items-center gap-1.5 text-xs text-neutral-400 px-1 font-mono">
                      {isUser ? (
                        <>
                          <span>Tú</span>
                          <User className="w-3.5 h-3.5 text-[#d9b963]" />
                        </>
                      ) : (
                        <>
                          <Brain className="w-3.5 h-3.5 text-[#aa8bfb]" />
                          <span>Telemetry</span>
                          {msg.provider === 'orus-gateway' ? (
                            <span className="text-[#d9b963]">· ORUS</span>
                          ) : msg.model ? (
                            <span className="text-neutral-400">· {msg.model}</span>
                          ) : null}
                          {msg.focusedProject && (
                            <span className="text-[#80b8ff]">
                              · {msg.focusedProject.nombre}
                            </span>
                          )}
                        </>
                      )}
                    </div>

                    <div
                      className={`max-w-[90%] rounded-2xl p-4 text-[13px] font-normal leading-relaxed ${
                        isUser
                          ? 'bg-[#aa8bfb]/15 border border-[#aa8bfb]/40 text-neutral-100 rounded-tr-sm'
                          : 'glass-panel text-neutral-100 rounded-tl-sm'
                      }`}
                    >
                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    </div>
                  </div>
                );
              })}

              {loading && (
                <div className="flex items-center gap-2 text-xs font-normal text-neutral-300 py-2">
                  <div className="w-6 h-6 rounded-2xl glass-panel flex items-center justify-center border border-[#d9b963]/30">
                    <Brain className="w-3.5 h-3.5 text-[#aa8bfb] animate-pulse" />
                  </div>
                  <span>Telemetry consultando red de proyectos…</span>
                </div>
              )}

              <div ref={bottomRef} />
            </div>

            {showScrollButton && (
              <button
                type="button"
                onClick={scrollToBottom}
                aria-label="Ir a nuevos mensajes"
                className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 min-h-[44px] px-4 py-2 rounded-full bg-[#aa8bfb] hover:bg-[#9b78f8] text-[#0b0c10] text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition"
              >
                <span>Nuevos mensajes</span>
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Entrada fija de Telemetry */}
        <div className="shrink-0 relative z-20 p-4 bg-[#0b0c10]/80 backdrop-blur-[18px] border-t border-white/10 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {focusedProject && (
            <div className="mb-2 flex items-center justify-between gap-2 px-3 py-1.5 rounded-2xl bg-[#80b8ff]/10 border border-[#80b8ff]/30 text-xs">
              <span className="font-mono text-[#80b8ff] truncate">
                Foco: {focusedProject.nombre} · {focusedProject.empresa}
              </span>
              <button
                type="button"
                onClick={onClearFocus}
                aria-label="Quitar foco de proyecto"
                className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-xl text-neutral-300 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <form onSubmit={handleSend} className="relative flex items-center gap-2">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={onClearChat}
                disabled={loading}
                aria-label="Limpiar chat de Telemetry"
                title="Limpiar chat de Telemetry"
                className="shrink-0 glass-pill min-w-[44px] min-h-[44px] flex items-center justify-center text-neutral-400 hover:text-white rounded-2xl disabled:opacity-40"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            <div className="relative flex-1 flex items-center">
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  isListening
                    ? 'Escuchando tu voz…'
                    : !isOnline
                      ? 'Reconectando con tu Mac…'
                      : focusedProject
                        ? `Pregunta a Telemetry sobre ${focusedProject.nombre}…`
                        : 'Pregunta a Telemetry sobre cualquier proyecto…'
                }
                aria-label="Consulta para Telemetry"
                readOnly={loading}
                className={`w-full py-3 pl-4 pr-24 text-base font-normal rounded-2xl glass-panel text-white placeholder-neutral-500 select-text focus:outline-none transition ${
                  isListening
                    ? 'border-rose-500/70 ring-2 ring-rose-500/30'
                    : 'focus:border-[#aa8bfb]/60'
                }`}
              />

              <div className="absolute right-1.5 flex items-center gap-1.5">
                {toggleVoice && (
                  <button
                    type="button"
                    onClick={() => !loading && toggleVoice(inputText)}
                    aria-label={isListening ? 'Detener dictado por voz' : 'Dictar por voz'}
                    title={
                      !isVoiceSupported
                        ? 'Dictado por voz no disponible en este navegador'
                        : isListening
                          ? 'Detener dictado'
                          : 'Hablar para dictar a Telemetry'
                    }
                    className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl transition active:scale-95 ${
                      isListening
                        ? 'bg-rose-600 hover:bg-rose-500 text-white animate-pulse'
                        : 'bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-neutral-200'
                    }`}
                  >
                    {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                )}

                <button
                  type="submit"
                  disabled={!inputText.trim() || loading || !isOnline}
                  aria-label="Enviar consulta a Telemetry"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl bg-[#aa8bfb] hover:bg-[#9b78f8] disabled:opacity-30 disabled:hover:bg-[#aa8bfb] text-[#0b0c10] font-semibold transition active:scale-95"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
