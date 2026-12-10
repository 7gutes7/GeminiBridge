// client/src/components/GraphTelemetryView.jsx
import React, { useEffect, useRef, useState } from 'react';
import { Send, Mic, MicOff, X, Trash2 } from 'lucide-react';
import { TelemetryNodeIcon } from './TelemetryNodeIcon.jsx';
import { useSpeechToText } from '../hooks/useSpeechToText.js';
import { useToasts } from './Toasts.jsx';

const NODE_PROMPTS = [
  'Estado y arquitectura real',
  'Alertas y riesgos',
  'Avances y cronograma',
  'Qué sigue para venderlo'
];

const GLOBAL_PROMPTS = [
  'Revisión ejecutiva (5 puntos)',
  'Alertas críticas hoy',
  'Prioridades de la semana'
];

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function GraphTelemetryView({
  messages,
  loading,
  isOnline,
  projects = [],
  onSendMessage,
  onClearChat
}) {
  const { pushToast } = useToasts();
  const iframeRef = useRef(null);
  const messagesEndRef = useRef(null);
  const projectsRef = useRef(projects);

  const [isOpen, setIsOpen] = useState(false);
  const [selectedNode, setSelectedNode] = useState(null);
  const [inputText, setInputText] = useState('');

  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, loading, isOpen]);

  const {
    isSupported: isVoiceSupported,
    isListening,
    stop: stopVoice,
    toggle: toggleVoice
  } = useSpeechToText({
    onTranscript: (transcript) => setInputText(transcript),
    onError: (msg) => pushToast({ type: 'error', text: msg })
  });

  // Observa el DOM del visor 3D (mismo origen) para detectar el nodo clicado en #panel
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return undefined;

    let observer = null;

    const syncFromGraphDom = () => {
      try {
        const doc = iframe.contentDocument;
        if (!doc) return;
        const panelEl = doc.getElementById('panel');
        const bodyEl = doc.getElementById('pBody');
        if (!panelEl || !bodyEl) return;

        if (!panelEl.classList.contains('open')) {
          setSelectedNode(null);
          return;
        }

        const heading = bodyEl.querySelector('h2')?.textContent?.trim();
        if (!heading) return;

        const normHeading = normalizeText(heading);
        const matched = projectsRef.current.find(
          (p) => normalizeText(p.nombre) === normHeading || normalizeText(p.id) === normHeading
        );

        setSelectedNode(
          matched
            ? {
                id: matched.id,
                nombre: matched.nombre,
                empresa: matched.empresa,
                tieneMaestro: matched.tieneMaestro
              }
            : {
                id: null,
                nombre: heading,
                empresa: 'Grafo ORUS',
                tieneMaestro: false
              }
        );
      } catch {
        // Ignorar si aún no carga el iframe
      }
    };

    const attachObserver = () => {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      try {
        const doc = iframe.contentDocument;
        if (!doc) return;
        const panelEl = doc.getElementById('panel');
        const bodyEl = doc.getElementById('pBody');
        if (!panelEl || !bodyEl) return;

        observer = new MutationObserver(syncFromGraphDom);
        observer.observe(panelEl, { attributes: true, attributeFilter: ['class'] });
        observer.observe(bodyEl, { childList: true });
        syncFromGraphDom();
      } catch {
        // Sin acceso si no ha cargado
      }
    };

    iframe.addEventListener('load', attachObserver);
    attachObserver();

    return () => {
      iframe.removeEventListener('load', attachObserver);
      if (observer) observer.disconnect();
    };
  }, []);

  const sendQuery = (text) => {
    if (!text.trim() || loading || !isOnline) return;
    onSendMessage(text.trim(), selectedNode?.id || null, selectedNode?.nombre || null);
  };

  const handleSubmit = (e) => {
    e?.preventDefault();
    if (isListening) stopVoice();
    if (!inputText.trim() || loading || !isOnline) return;
    sendQuery(inputText);
    setInputText('');
  };

  const quickPrompts = selectedNode ? NODE_PROMPTS : GLOBAL_PROMPTS;

  return (
    <div className="relative flex-1 min-h-0 bg-[#0b0c10] overflow-hidden">
      <iframe
        ref={iframeRef}
        src="/grafo.html"
        title="Grafo 3D Plan ORUS"
        className="w-full h-full border-0 block"
      />

      {/* Botón lanzador ligero con gráfico de 3 nodos conectados */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Abrir Telemetry en el grafo"
          className="absolute bottom-4 left-4 z-20 min-h-[44px] px-3.5 py-2 rounded-2xl bg-[#0b0c10]/85 backdrop-blur-[18px] border border-[#aa8bfb]/40 hover:border-[#aa8bfb]/70 text-white flex items-center gap-2.5 active:scale-95 transition"
        >
          <TelemetryNodeIcon active={loading} size={22} />
          <span className="font-display text-xs font-semibold tracking-tight">Telemetry</span>
          {selectedNode && (
            <span className="px-2 py-0.5 rounded-full bg-[#d9b963]/15 border border-[#d9b963]/40 text-[#d9b963] text-[11px] font-mono max-w-[140px] truncate">
              {selectedNode.nombre}
            </span>
          )}
        </button>
      )}

      {/* Panel flotante de Telemetry dentro del grafo */}
      {isOpen && (
        <aside
          role="dialog"
          aria-label="Chatbot Telemetry en Grafo"
          className="absolute bottom-4 left-4 z-30 w-[min(390px,calc(100vw-2rem))] max-h-[min(540px,74dvh)] rounded-2xl bg-[#0b0c10]/92 backdrop-blur-[18px] border border-white/10 flex flex-col overflow-hidden"
        >
          {/* Cabecera del widget Telemetry */}
          <div className="shrink-0 px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <TelemetryNodeIcon active={loading} size={22} className="shrink-0" />
              <div className="min-w-0">
                <h2 className="font-display text-sm font-semibold text-white leading-none">
                  Telemetry
                </h2>
                <p className="text-[11px] font-mono text-[#80b8ff] truncate mt-1">
                  {selectedNode
                    ? `${selectedNode.nombre} · ${selectedNode.empresa}`
                    : 'Clic en un nodo para enfocar'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={onClearChat}
                  disabled={loading}
                  aria-label="Limpiar chat de Telemetry"
                  title="Limpiar chat"
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-neutral-400 hover:text-white hover:bg-white/10 disabled:opacity-40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Minimizar Telemetry"
                title="Minimizar"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-neutral-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Prompts rápidos contextuales al nodo seleccionado */}
          <div className="shrink-0 px-3 py-2 border-b border-white/10 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {quickPrompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={loading || !isOnline}
                onClick={() => sendQuery(prompt)}
                className="shrink-0 px-2.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-[#aa8bfb]/20 border border-white/10 hover:border-[#aa8bfb]/40 text-[11px] font-normal text-neutral-200 transition disabled:opacity-40"
              >
                {prompt}
              </button>
            ))}
          </div>

          {/* Historial compacto */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4">
            {messages.length === 0 ? (
              <p className="text-xs font-normal text-neutral-300 leading-relaxed py-2">
                {selectedNode
                  ? `Nodo activo: ${selectedNode.nombre}. Pregunta cualquier detalle técnico, comercial, riesgos o siguiente paso y Telemetry responderá con Gemini.`
                  : 'Toca cualquier nodo del átomo o pregunta directo sobre el estado de tus empresas y proyectos.'}
              </p>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} gap-1`}
                  >
                    <div
                      className={`max-w-[92%] rounded-2xl px-3 py-2.5 text-xs font-normal leading-relaxed ${
                        isUser
                          ? 'bg-[#aa8bfb]/20 border border-[#aa8bfb]/40 text-white rounded-tr-sm'
                          : 'bg-white/[0.06] border border-white/10 text-neutral-100 rounded-tl-sm'
                      }`}
                    >
                      {!isUser && (msg.focusedProject || msg.provider === 'orus-gateway' || msg.model) && (
                        <div className="text-[10px] font-mono mb-1 flex items-center gap-1.5 flex-wrap">
                          {msg.focusedProject && (
                            <span className="text-[#d9b963]">{msg.focusedProject.nombre}</span>
                          )}
                          {msg.provider === 'orus-gateway' ? (
                            <span className="text-[#80b8ff]">ORUS</span>
                          ) : msg.model ? (
                            <span className="text-neutral-400">{msg.model}</span>
                          ) : null}
                        </div>
                      )}
                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    </div>
                  </div>
                );
              })
            )}

            {loading && (
              <div className="flex items-center gap-2 text-xs font-normal text-neutral-300">
                <TelemetryNodeIcon active={true} size={18} />
                <span>Consultando Gemini…</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Input de consulta */}
          <form onSubmit={handleSubmit} className="shrink-0 p-3 border-t border-white/10 flex items-center gap-1.5">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                isListening
                  ? 'Escuchando…'
                  : selectedNode
                    ? `Pregunta sobre ${selectedNode.nombre}…`
                    : 'Pregunta a Telemetry…'
              }
              aria-label="Pregunta para Telemetry en el grafo"
              readOnly={loading}
              className="flex-1 min-w-0 py-2.5 px-3 text-sm font-normal rounded-2xl bg-white/[0.06] border border-white/10 text-white placeholder-neutral-500 focus:outline-none focus:border-[#aa8bfb]/60"
            />

            <button
              type="button"
              onClick={() => !loading && toggleVoice(inputText)}
              aria-label={isListening ? 'Detener dictado' : 'Dictar pregunta'}
              title={isVoiceSupported ? 'Dictar por voz' : 'Voz no disponible'}
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-2xl transition ${
                isListening
                  ? 'bg-rose-600 text-white animate-pulse'
                  : 'bg-white/[0.06] border border-white/10 text-neutral-200 hover:bg-white/[0.12]'
              }`}
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <button
              type="submit"
              disabled={!inputText.trim() || loading || !isOnline}
              aria-label="Enviar a Telemetry"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-2xl bg-[#aa8bfb] hover:bg-[#9b78f8] disabled:opacity-30 text-[#0b0c10] font-semibold transition"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      )}
    </div>
  );
}
