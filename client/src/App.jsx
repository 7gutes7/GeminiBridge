// client/src/App.jsx
import React, { useState } from 'react';
import { Send, CornerDownLeft } from 'lucide-react';
import { useRemoteApi } from './hooks/useRemoteApi.js';
import { PinLock } from './components/PinLock.jsx';
import { Header } from './components/Header.jsx';
import { ChatFeed } from './components/ChatFeed.jsx';
import { QuickActionsBar } from './components/QuickActionsBar.jsx';
import { ConfirmModal } from './components/ConfirmModal.jsx';
import { AppsDrawer } from './components/AppsDrawer.jsx';

export default function App() {
  const {
    pin,
    isAuthenticated,
    isOnline,
    healthData,
    messages,
    loading,
    errorMsg,
    pendingConfirmation,
    screenSize,
    loginWithPin,
    logout,
    sendMessage,
    executeAction,
    confirmAction,
    clearChat,
    takeInstantScreenshot
  } = useRemoteApi();

  const [inputText, setInputText] = useState('');
  const [isAppsOpen, setIsAppsOpen] = useState(false);

  const handleSelectApp = async (appName) => {
    setIsAppsOpen(false);
    await executeAction('abrir_app', { nombre: appName });
    // Refrescar automáticamente la pantalla tras 1 segundo
    setTimeout(() => {
      takeInstantScreenshot();
    }, 1000);
  };

  const handleSend = (e) => {
    e?.preventDefault();
    if (!inputText.trim() || loading) return;
    sendMessage(inputText.trim());
    setInputText('');
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleTapClick = async (x, y) => {
    await executeAction('clic_en_coordenadas', { x, y, tipo: 'left' });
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
        loading={loading}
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
        loading={loading}
      />

      {/* Feed del chat y capturas */}
      <ChatFeed
        messages={messages}
        loading={loading}
        pin={pin}
        screenSize={screenSize}
        onTapClick={handleTapClick}
        onRefreshScreenshot={takeInstantScreenshot}
      />

      {/* Barra horizontal de Quick Actions */}
      <QuickActionsBar
        onAction={executeAction}
        onOpenApps={() => setIsAppsOpen(true)}
        disabled={loading || !isOnline}
      />

      {/* Área fija de entrada de texto (Bottom Safe Area Ergonomics) */}
      <div className="p-3 bg-black/60 backdrop-blur-xl border-t border-white/5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <form onSubmit={handleSend} className="relative flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Instrucción para Mac (ej. abre Safari o escribe a Antigravity)..."
            disabled={loading || !isOnline}
            className="w-full py-3 pl-4 pr-11 text-xs rounded-2xl glass-panel text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500/50 transition"
          />

          <button
            type="submit"
            disabled={!inputText.trim() || loading || !isOnline}
            className="absolute right-1.5 p-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-30 disabled:hover:bg-blue-600 text-white transition active:scale-95 shadow-md shadow-blue-500/20"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>

      {/* Modal de confirmación de 2 pasos para acciones sensibles */}
      <ConfirmModal
        pendingConfirmation={pendingConfirmation}
        onConfirm={confirmAction}
        loading={loading}
      />

      {/* Cajón de Aplicaciones de macOS */}
      <AppsDrawer
        isOpen={isAppsOpen}
        onClose={() => setIsAppsOpen(false)}
        onSelectApp={handleSelectApp}
        pin={pin}
        disabled={loading || !isOnline}
      />
    </div>
  );
}
