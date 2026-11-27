// client/src/App.jsx
import React, { useState } from 'react';
import { Send, Square } from 'lucide-react';
import { useRemoteApi } from './hooks/useRemoteApi.js';
import { PinLock } from './components/PinLock.jsx';
import { Header } from './components/Header.jsx';
import { ChatFeed } from './components/ChatFeed.jsx';
import { QuickActionsBar } from './components/QuickActionsBar.jsx';
import { ConfirmModal } from './components/ConfirmModal.jsx';
import { AppsDrawer } from './components/AppsDrawer.jsx';
import { KillSwitch } from './components/KillSwitch.jsx';

export default function App() {
  const {
    isAuthenticated,
    isOnline,
    healthData,
    messages,
    chatLoading,
    actionLoading,
    authLoading,
    errorMsg,
    pendingConfirmation,
    screenSize,
    loginWithPin,
    logout,
    sendMessage,
    stopChat,
    stopAgent,
    executeAction,
    confirmAction,
    clearChat,
    takeInstantScreenshot
  } = useRemoteApi();

  const [inputText, setInputText] = useState('');
  const [isAppsOpen, setIsAppsOpen] = useState(false);

  const handleSelectApp = async (app) => {
    setIsAppsOpen(false);
    await executeAction('abrir_app_bundle', { bundleId: app.bundleId });
    // Refrescar automáticamente la pantalla tras 1 segundo
    setTimeout(() => {
      takeInstantScreenshot();
    }, 1000);
  };

  const handleSend = (e) => {
    e?.preventDefault();
    if (!inputText.trim() || chatLoading) return;
    sendMessage(inputText.trim());
    setInputText('');
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleTapClick = async ({ xNorm, yNorm, tipo = 'left' }) => {
    await executeAction('clic_en_coordenadas', { xNorm, yNorm, tipo });
    // Refrescar automáticamente 800ms después
    setTimeout(() => {
      takeInstantScreenshot();
    }, 800);
  };

  // Si no está autenticado, mostrar pantalla de bloqueo con PIN
  if (!isAuthenticated) {
    return (
      <PinLock
        onUnlock={loginWithPin}
        errorMsg={errorMsg}
        loading={authLoading}
      />
    );
  }

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#09090b] text-neutral-100 overflow-hidden select-none">
      {/* Cabecera con estado de conexión y acciones rápidas */}
      <Header
        isOnline={isOnline}
        healthData={healthData}
        onTakeScreenshot={takeInstantScreenshot}
        onClearChat={clearChat}
        onLogout={logout}
        actionLoading={actionLoading}
      />

      {/* Feed del chat y capturas */}
      <ChatFeed
        messages={messages}
        loading={chatLoading}
        screenSize={screenSize}
        onTapClick={handleTapClick}
        onRefreshScreenshot={takeInstantScreenshot}
      />

      {/* Barra horizontal de Quick Actions (no bloqueada por chatLoading) */}
      <QuickActionsBar
        onAction={executeAction}
        onOpenApps={() => setIsAppsOpen(true)}
        disabled={actionLoading || !isOnline}
      />

      {/* Área fija de entrada de texto (Bottom Safe Area Ergonomics) */}
      <div className="p-3 bg-black/60 backdrop-blur-xl border-t border-white/5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <form onSubmit={handleSend} className="relative flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Instrucción para Mac (ej. abre Safari)..."
            aria-label="Instrucción para Mac"
            disabled={chatLoading || !isOnline}
            className="w-full py-3 pl-4 pr-14 text-base rounded-2xl glass-panel text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500/50 transition"
          />

          {chatLoading ? (
            <button
              type="button"
              onClick={stopChat}
              aria-label="Detener solicitud"
              className="shrink-0 min-h-[44px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1.5 transition active:scale-95 shadow-md shadow-rose-500/20"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Detener</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!inputText.trim() || !isOnline}
              aria-label="Enviar mensaje"
              className="absolute right-1 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-30 disabled:hover:bg-blue-600 text-white transition active:scale-95 shadow-md shadow-blue-500/20"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </form>
      </div>

      {/* Kill switch flotante mientras el agente corre */}
      <KillSwitch visible={chatLoading} onStop={stopAgent} />

      {/* Modal de confirmación de 2 pasos para acciones sensibles */}
      <ConfirmModal
        pendingConfirmation={pendingConfirmation}
        onConfirm={confirmAction}
        loading={actionLoading}
      />

      {/* Cajón de Aplicaciones de macOS */}
      <AppsDrawer
        isOpen={isAppsOpen}
        onClose={() => setIsAppsOpen(false)}
        onSelectApp={handleSelectApp}
        disabled={actionLoading || !isOnline}
      />
    </div>
  );
}
