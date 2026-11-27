// client/src/components/ChatFeed.jsx
import React, { useState, useEffect, useRef } from 'react';
import { Bot, User, ChevronDown, ChevronRight, CheckCircle2, AlertCircle, Sparkles } from 'lucide-react';
import { ScreenViewer } from './ScreenViewer.jsx';

export function ChatFeed({
  messages,
  loading,
  pin,
  screenSize,
  onTapClick,
  onRefreshScreenshot
}) {
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  if (messages.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none">
        <div className="w-14 h-14 rounded-3xl glass-panel flex items-center justify-center mb-4 shadow-xl border border-white/10">
          <Sparkles className="w-7 h-7 text-purple-400" />
        </div>
        <h2 className="text-base font-semibold text-white mb-1">
          Control Remoto con Gemini
        </h2>
        <p className="text-xs text-neutral-400 max-w-xs leading-relaxed mb-6">
          Envía comandos en lenguaje natural para controlar tu Mac desde cualquier lugar con Tailscale.
        </p>

        <div className="grid grid-cols-1 gap-2 w-full max-w-xs text-left">
          <div className="glass-card p-2.5 rounded-xl text-[11px] text-neutral-300">
            💬 "Enfoca Antigravity y dile: Crea un componente navbar"
          </div>
          <div className="glass-card p-2.5 rounded-xl text-[11px] text-neutral-300">
            📸 "Toma una captura de pantalla y dime qué tengo abierto"
          </div>
          <div className="glass-card p-2.5 rounded-xl text-[11px] text-neutral-300">
            ⌨️ "Guarda los cambios con Cmd+S y abre Safari"
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
      {messages.map((msg) => (
        <MessageBubble
          key={msg.id}
          msg={msg}
          pin={pin}
          screenSize={screenSize}
          onTapClick={onTapClick}
          onRefreshScreenshot={onRefreshScreenshot}
        />
      ))}

      {loading && (
        <div className="flex items-center gap-2.5 text-xs text-neutral-400 animate-pulse py-2">
          <div className="w-6 h-6 rounded-xl glass-panel flex items-center justify-center">
            <Bot className="w-3.5 h-3.5 text-purple-400 animate-spin" />
          </div>
          <span>Gemini ejecutando acciones en tu Mac...</span>
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  );
}

function MessageBubble({ msg, pin, screenSize, onTapClick, onRefreshScreenshot }) {
  const isUser = msg.role === 'user';
  const isSystem = msg.role === 'system';
  const [toolsOpen, setToolsOpen] = useState(false);

  if (isSystem) {
    return (
      <div className="flex justify-center my-2">
        <div className="glass-panel text-neutral-300 text-[11px] px-3 py-1.5 rounded-xl max-w-sm flex flex-col gap-1.5 border border-white/5">
          <span>{msg.text}</span>
          {msg.image && (
            <ScreenViewer
              imageUrl={msg.image}
              pin={pin}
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
    <div className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} space-y-1`}>
      <div className="flex items-center gap-1.5 text-[10px] text-neutral-400 px-1 font-mono">
        {isUser ? (
          <>
            <span>Tú</span>
            <User className="w-3 h-3 text-blue-400" />
          </>
        ) : (
          <>
            <Bot className="w-3 h-3 text-purple-400" />
            <span>Gemini AI</span>
          </>
        )}
      </div>

      <div
        className={`max-w-[88%] rounded-2xl p-3.5 text-xs leading-relaxed ${
          isUser
            ? 'bg-blue-600/90 text-white rounded-tr-sm shadow-lg shadow-blue-600/20'
            : 'glass-panel text-neutral-100 rounded-tl-sm border border-white/10'
        }`}
      >
        <p className="whitespace-pre-wrap">{msg.text}</p>

        {/* Visor de captura inline si se tomó captura */}
        {msg.image && (
          <ScreenViewer
            imageUrl={msg.image}
            pin={pin}
            screenSize={msg.screenSize || screenSize}
            inline={true}
            onTapClick={onTapClick}
            onRefresh={onRefreshScreenshot}
          />
        )}

        {/* Tool Execution Pills colapsables */}
        {msg.toolLogs && msg.toolLogs.length > 0 && (
          <div className="mt-2.5 pt-2 border-t border-white/10">
            <button
              onClick={() => setToolsOpen(!toolsOpen)}
              className="flex items-center gap-1 text-[10px] font-mono text-purple-300 hover:text-purple-200 transition"
            >
              {toolsOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              <span>
                {msg.toolLogs.length} {msg.toolLogs.length === 1 ? 'herramienta ejecutada' : 'herramientas ejecutadas'}
              </span>
            </button>

            {toolsOpen && (
              <div className="mt-2 space-y-1.5 animate-fadeIn">
                {msg.toolLogs.map((tool, idx) => (
                  <div
                    key={idx}
                    className="p-2 rounded-xl bg-black/40 border border-white/5 font-mono text-[10px]"
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-neutral-200">
                      {tool.status === 'success' ? (
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <AlertCircle className="w-3 h-3 text-amber-400" />
                      )}
                      <span>{tool.tool}</span>
                    </div>

                    {tool.args && Object.keys(tool.args).length > 0 && (
                      <div className="mt-1 text-neutral-400 text-[9px] truncate">
                        args: {JSON.stringify(tool.args)}
                      </div>
                    )}

                    {tool.output && (
                      <div className="mt-1 text-neutral-300 text-[9px] line-clamp-2">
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
