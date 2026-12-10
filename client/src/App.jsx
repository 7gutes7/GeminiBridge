// client/src/App.jsx
import React, { useState, useRef } from 'react';
import { Send, Square, Mic, MicOff } from 'lucide-react';
import { useRemoteApi } from './hooks/useRemoteApi.js';
import { useSpeechToText } from './hooks/useSpeechToText.js';
import { useToasts } from './components/Toasts.jsx';
import { PinLock } from './components/PinLock.jsx';
import { Header } from './components/Header.jsx';
import { ChatFeed } from './components/ChatFeed.jsx';
import { TelemetryChat } from './components/TelemetryChat.jsx';
import { ProjectIndexView } from './components/ProjectIndexView.jsx';
import { GraphTelemetryView } from './components/GraphTelemetryView.jsx';
import { QuickActionsBar } from './components/QuickActionsBar.jsx';
import { ConfirmModal } from './components/ConfirmModal.jsx';
import { AppsDrawer } from './components/AppsDrawer.jsx';
import { KillSwitch } from './components/KillSwitch.jsx';

export default function App() {
  const { pushToast } = useToasts();
  const {
    isAuthenticated,
    isOnline,
    healthData,
    geminiStatus,
    geminiChecking,
    autonomyMode,
    limits,
    telemetryMessages,
    telemetryLoading,
    telemetryIndex,
    telemetryIndexLoading,
    setAutonomyMode,
    messages,
    chatLoading,
    actionLoading,
    authLoading,
    errorMsg,
    pendingConfirmation,
    screenSize,
    loginWithPin,
    logout,
    pingGemini,
    sendMessage,
    stopChat,
    stopAgent,
    executeAction,
    confirmAction,
    clearChat,
    takeInstantScreenshot,
    fetchTelemetryIndex,
    sendTelemetryMessage,
    clearTelemetryChat
  } = useRemoteApi();

  const [activeView, setActiveView] = useState('telemetry');
  const [focusedProject, setFocusedProject] = useState(null);
  const [inputText, setInputText] = useState('');
  const [isAppsOpen, setIsAppsOpen] = useState(false);
  const inputRef = useRef(null);

  const {
    isSupported: isVoiceSupported,
    isListening,
    stop: stopVoice,
    toggle: toggleVoice
  } = useSpeechToText({
    onTranscript: (transcript) => {
      setInputText(transcript);
    },
    onError: (msg) => {
      pushToast({ type: 'error', text: msg });
    }
  });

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
    if (isListening) {
      stopVoice();
    }
    if (!inputText.trim() || chatLoading || !isOnline) return;
    sendMessage(inputText.trim());
    setInputText('');
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleToggleVoice = () => {
    if (chatLoading) return;
    toggleVoice(inputText);
  };

  const handleTapClick = async ({ xNorm, yNorm, tipo = 'left' }) => {
    await executeAction('clic_en_coordenadas', { xNorm, yNorm, tipo });
    // Refrescar automáticamente 800ms después
    setTimeout(() => {
      takeInstantScreenshot();
    }, 800);
  };

  const handleAskTelemetry = (project) => {
    setFocusedProject(project);
    setActiveView('telemetry');
  };

  const handleClearActiveChat = () => {
    if (activeView === 'telemetry') {
      clearTelemetryChat();
    } else if (activeView === 'mac') {
      clearChat();
    }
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
    <div className="h-[100dvh] w-full flex flex-col bg-[#0b0c10] text-neutral-100 overflow-hidden">
      {/* Cabecera con estado de conexión, Gemini y navegación principal */}
      <Header
        isOnline={isOnline}
        healthData={healthData}
        geminiStatus={geminiStatus}
        geminiChecking={geminiChecking}
        onPingGemini={pingGemini}
        onTakeScreenshot={takeInstantScreenshot}
        onClearChat={handleClearActiveChat}
        onLogout={logout}
        actionLoading={actionLoading}
        autonomyMode={autonomyMode}
        limits={limits}
        onChangeMode={setAutonomyMode}
        agentRunning={chatLoading}
        activeView={activeView}
        onChangeView={setActiveView}
        projectsCount={telemetryIndex?.counts?.total || healthData?.telemetryProjectsCount || 0}
      />

      {activeView === 'telemetry' ? (
        <TelemetryChat
          messages={telemetryMessages}
          loading={telemetryLoading}
          isOnline={isOnline}
          indexCounts={telemetryIndex?.counts || null}
          focusedProject={focusedProject}
          onClearFocus={() => setFocusedProject(null)}
          onSendMessage={sendTelemetryMessage}
          onClearChat={clearTelemetryChat}
        />
      ) : activeView === 'index' ? (
        <ProjectIndexView
          indexData={telemetryIndex}
          loading={telemetryIndexLoading}
          onRefresh={fetchTelemetryIndex}
          onAskTelemetry={handleAskTelemetry}
        />
      ) : activeView === 'grafo' ? (
        <GraphTelemetryView
          messages={telemetryMessages}
          loading={telemetryLoading}
          isOnline={isOnline}
          projects={telemetryIndex?.projects || []}
          onSendMessage={sendTelemetryMessage}
          onClearChat={clearTelemetryChat}
        />
      ) : (
        <>
          {/* Feed del chat y capturas */}
          <ChatFeed
            messages={messages}
            loading={chatLoading}
            screenSize={screenSize}
            onTapClick={handleTapClick}
            onRefreshScreenshot={takeInstantScreenshot}
            onSelectPrompt={(prompt) => {
              if (!chatLoading && isOnline) {
                sendMessage(prompt);
              }
            }}
          />

          {/* Barra horizontal de Quick Actions (no bloqueada por chatLoading) */}
          <QuickActionsBar
            onAction={executeAction}
            onOpenApps={() => setIsAppsOpen(true)}
            disabled={actionLoading || !isOnline}
          />

          {/* Área fija de entrada de texto y dictado por voz (Bottom Safe Area Ergonomics) */}
          <div className="shrink-0 relative z-20 p-4 bg-[#0b0c10]/85 backdrop-blur-[18px] border-t border-white/10 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <form onSubmit={handleSend} className="relative flex items-center gap-2">
              <input
                ref={inputRef}
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  isListening
                    ? 'Escuchando tu voz…'
                    : !isOnline
                      ? 'Reconectando con tu Mac…'
                      : 'Instrucción para Gemini / Mac…'
                }
                aria-label="Instrucción para Mac"
                readOnly={chatLoading}
                className={`w-full py-3 pl-4 pr-24 text-base font-normal rounded-2xl glass-panel text-white placeholder-neutral-500 select-text focus:outline-none transition ${
                  isListening
                    ? 'border-rose-500/70 ring-2 ring-rose-500/30'
                    : 'focus:border-[#aa8bfb]/60'
                }`}
              />

              {chatLoading ? (
                <button
                  type="button"
                  onClick={stopChat}
                  aria-label="Detener solicitud"
                  className="shrink-0 min-h-[44px] px-4 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1.5 transition active:scale-95"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Detener</span>
                </button>
              ) : (
                <div className="absolute right-1.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleToggleVoice}
                    aria-label={isListening ? 'Detener dictado por voz' : 'Dictar por voz'}
                    title={
                      !isVoiceSupported
                        ? 'Dictado por voz no disponible en este navegador'
                        : isListening
                          ? 'Detener dictado'
                          : 'Hablar para dictar al chat'
                    }
                    className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl transition active:scale-95 ${
                      isListening
                        ? 'bg-rose-600 hover:bg-rose-500 text-white animate-pulse'
                        : 'bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-neutral-200'
                    }`}
                  >
                    {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>

                  <button
                    type="submit"
                    disabled={!inputText.trim() || !isOnline}
                    aria-label="Enviar mensaje"
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl bg-[#aa8bfb] hover:bg-[#9b78f8] disabled:opacity-30 disabled:hover:bg-[#aa8bfb] text-[#0b0c10] font-semibold transition active:scale-95"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              )}
            </form>
          </div>
        </>
      )}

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
