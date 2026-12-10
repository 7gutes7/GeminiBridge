// client/src/components/ChatFeed.jsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Bot,
  User,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  ArrowDown
} from 'lucide-react';
import { ScreenViewer } from './ScreenViewer.jsx';
import { AgentSteps } from './AgentSteps.jsx';

export function ChatFeed({
  messages,
  loading,
  screenSize,
  onTapClick,
  onRefreshScreenshot,
  onSelectPrompt
}) {
  const containerRef = useRef(null);
  const bottomRef = useRef(null);
  const isNearBottomRef = useRef(true);
  const [showScrollButton, setShowScrollButton] = useState(false);

  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distanceToBottom < 120;
    isNearBottomRef.current = near;
    if (near) {
      setShowScrollButton(false);
    }
  }, []);

  const scrollToBottom = useCallback(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    isNearBottomRef.current = true;
    setShowScrollButton(false);
  }, []);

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

  if (messages.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none overflow-y-auto">
        <div className="w-16 h-16 rounded-2xl glass-panel flex items-center justify-center mb-6 border border-[#d9b963]/30">
          <Sparkles className="w-7 h-7 text-[#aa8bfb]" />
        </div>
        <h2 className="font-display text-lg font-semibold text-white mb-2">
          Control Remoto con Gemini
        </h2>
        <p className="text-xs font-normal text-neutral-400 max-w-xs leading-relaxed mb-8">
          Envía comandos en lenguaje natural para controlar tu Mac desde cualquier lugar con Tailscale.
        </p>

        <div className="grid grid-cols-1 gap-6 w-full max-w-xs text-left">
          {[
            { icon: '💬', text: 'Enfoca Antigravity y dile: Crea un componente navbar' },
            { icon: '📸', text: 'Toma una captura de pantalla y dime qué tengo abierto' },
            { icon: '⌨️', text: 'Guarda los cambios con Cmd+S y abre Safari' }
          ].map((item) => (
            <button
              key={item.text}
              type="button"
              onClick={() => onSelectPrompt?.(item.text)}
              className="glass-card p-4 rounded-2xl text-xs font-normal text-neutral-200 text-left hover:bg-white/10 active:scale-[0.98] transition min-h-[44px]"
            >
              {item.icon} &quot;{item.text}&quot;
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex-1 min-h-0 flex flex-col">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto p-4 space-y-6"
      >
        {messages.map((msg) => (
          <MessageBubble
            key={msg.id}
            msg={msg}
            screenSize={screenSize}
            onTapClick={onTapClick}
            onRefreshScreenshot={onRefreshScreenshot}
          />
        ))}

        {loading && (
          <div className="flex items-center gap-2 text-xs font-normal text-neutral-400 animate-pulse py-2">
            <div className="w-6 h-6 rounded-2xl glass-panel flex items-center justify-center">
              <Bot className="w-3.5 h-3.5 text-[#aa8bfb] animate-spin" />
            </div>
            <span>Gemini ejecutando acciones en tu Mac...</span>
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
  );
}

function MessageBubble({ msg, screenSize, onTapClick, onRefreshScreenshot }) {
  const isUser = msg.role === 'user';
  const isSystem = msg.role === 'system';
  const [toolsOpen, setToolsOpen] = useState(false);

  if (isSystem) {
    return (
      <div className="flex justify-center my-2">
        <div className="glass-panel text-neutral-300 text-xs font-normal px-4 py-3 rounded-2xl max-w-sm w-full flex flex-col gap-2">
          <span>{msg.text}</span>
          {msg.image && (
            <ScreenViewer
              imageUrl={msg.image}
              screenSize={screenSize}
              inline={true}
              onTapClick={onTapClick}
              onRefresh={onRefreshScreenshot}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} space-y-2`}>
      <div className="flex items-center gap-1.5 text-xs text-neutral-400 px-1 font-mono">
        {isUser ? (
          <>
            <span>Tú</span>
            <User className="w-3.5 h-3.5 text-[#d9b963]" />
          </>
        ) : (
          <>
            <Bot className="w-3.5 h-3.5 text-[#aa8bfb]" />
            <span>Gemini AI</span>
          </>
        )}
      </div>

      <div
        className={`max-w-[88%] rounded-2xl p-4 text-[13px] font-normal leading-relaxed ${
          isUser
            ? 'bg-[#aa8bfb]/15 border border-[#aa8bfb]/40 text-neutral-100 rounded-tr-sm'
            : 'glass-panel text-neutral-100 rounded-tl-sm'
        }`}
      >
        <p className="whitespace-pre-wrap break-words">{msg.text}</p>

        {/* Visor de captura inline si se tomó captura */}
        {msg.image && (
          <ScreenViewer
            imageUrl={msg.image}
            screenSize={msg.screenSize || screenSize}
            inline={true}
            onTapClick={onTapClick}
            onRefresh={onRefreshScreenshot}
          />
        )}

        {/* Pasos en vivo del orquestador (SSE) */}
        {msg.steps && msg.steps.length > 0 && (
          <AgentSteps steps={msg.steps} isRunning={Boolean(msg.streaming)} />
        )}

        {/* Tool Execution Pills colapsables */}
        {msg.toolLogs && msg.toolLogs.length > 0 && (
          <div className="mt-3 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={() => setToolsOpen(!toolsOpen)}
              className="min-h-[44px] flex items-center gap-1.5 text-xs font-mono text-[#80b8ff] hover:text-white transition"
            >
              {toolsOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              <span>
                {msg.toolLogs.length}{' '}
                {msg.toolLogs.length === 1 ? 'herramienta ejecutada' : 'herramientas ejecutadas'}
              </span>
            </button>

            {toolsOpen && (
              <div className="mt-2 space-y-2 animate-fadeIn">
                {msg.toolLogs.map((tool, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 font-mono text-xs"
                  >
                    <div className="flex items-center gap-2 font-semibold text-neutral-200">
                      {tool.status === 'success' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 text-[#d9b963] shrink-0" />
                      )}
                      <span>{tool.tool}</span>
                    </div>

                    {tool.args && Object.keys(tool.args).length > 0 && (
                      <div className="mt-1 text-[#80b8ff] text-xs truncate">
                        args: {JSON.stringify(tool.args)}
                      </div>
                    )}

                    {tool.output && (
                      <div className="mt-1 text-neutral-300 text-xs line-clamp-2">
                        {tool.output}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
