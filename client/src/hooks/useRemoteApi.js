// client/src/hooks/useRemoteApi.js
import { useState, useEffect, useCallback, useRef } from 'react';
import { useToasts } from '../components/Toasts.jsx';

export function useRemoteApi() {
  const { pushToast } = useToasts();

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isOnline, setIsOnline] = useState(false);
  const [healthData, setHealthData] = useState(null);
  const [messages, setMessages] = useState([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] = useState(null);
  const [screenSize, setScreenSize] = useState({ width: 1440, height: 900 });
  const [latestScreenshotUrl, setLatestScreenshotUrl] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  const chatAbortRef = useRef(null);

  const getHeaders = useCallback(() => {
    return {
      'Content-Type': 'application/json'
    };
  }, []);

  const apiFetch = useCallback(async (url, opts = {}, timeoutMs = 15000) => {
    const controller = new AbortController();
    const externalSignal = opts.signal;
    let timedOut = false;

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      return await fetch(url, {
        ...opts,
        credentials: 'same-origin',
        signal: controller.signal
      });
    } catch (err) {
      if (err?.name === 'AbortError') {
        const abortErr = new Error(
          timedOut
            ? 'La solicitud excedió el tiempo de espera.'
            : 'Solicitud cancelada por el usuario.'
        );
        abortErr.isTimeout = timedOut;
        abortErr.isUserAbort = !timedOut;
        throw abortErr;
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }, []);

  // Polling de salud a /api/health (detecta si ya existe cookie de sesión válida)
  const checkHealth = useCallback(async () => {
    try {
      const res = await apiFetch('/api/health', {}, 15000);

      if (res.ok) {
        const data = await res.json();
        setHealthData(data);
        setIsOnline(true);
        setIsAuthenticated(true);
        setErrorMsg(null);
        return true;
      }

      setIsOnline(false);
      if (res.status === 401 || res.status === 429) {
        setIsAuthenticated(false);
        if (res.status === 429) {
          const err = await res.json().catch(() => ({}));
          setErrorMsg(err.error || 'Demasiados intentos fallidos. Acceso bloqueado temporalmente.');
        }
      }
      return false;
    } catch {
      setIsOnline(false);
      return false;
    }
  }, [apiFetch]);

  // Verificar sesión activa al montar
  useEffect(() => {
    checkHealth();
  }, [checkHealth]);

  // Intervalo de polling cada 15 segundos mientras hay sesión activa
  useEffect(() => {
    if (!isAuthenticated) return;
    const interval = setInterval(() => {
      checkHealth();
    }, 15000);
    return () => clearInterval(interval);
  }, [isAuthenticated, checkHealth]);

  // Iniciar sesión con PIN vía POST /api/login (recibe cookie HttpOnly)
  const loginWithPin = async (inputPin) => {
    setErrorMsg(null);
    setAuthLoading(true);
    try {
      const res = await apiFetch(
        '/api/login',
        {
          method: 'POST',
          headers: getHeaders(),
          body: JSON.stringify({ pin: inputPin })
        },
        15000
      );

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setIsAuthenticated(false);
        setErrorMsg(err.error || 'PIN incorrecto o acceso bloqueado.');
        return false;
      }

      await checkHealth();
      setIsAuthenticated(true);
      return true;
    } catch {
      setErrorMsg('No se pudo conectar con el servidor.');
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  // Cerrar sesión vía POST /api/logout
  const logout = async () => {
    if (chatAbortRef.current) {
      chatAbortRef.current.abort();
      chatAbortRef.current = null;
    }
    try {
      await apiFetch('/api/logout', { method: 'POST' }, 15000);
    } catch (err) {
      pushToast({ type: 'error', text: `Error al cerrar sesión: ${err.message}` });
    } finally {
      setIsAuthenticated(false);
      setIsOnline(false);
      setHealthData(null);
      setMessages([]);
      setPendingConfirmation(null);
      setChatLoading(false);
      setErrorMsg(null);
    }
  };

  // Detener solicitud activa de chat en el cliente
  const stopChat = useCallback(() => {
    if (chatAbortRef.current) {
      chatAbortRef.current.abort();
      chatAbortRef.current = null;
      setChatLoading(false);
      pushToast({ type: 'info', text: 'Solicitud detenida.' });
    }
  }, [pushToast]);

  // Enviar mensaje a Gemini (/api/chat) con timeout de 120 s
  const sendMessage = async (userText) => {
    if (!userText.trim() || chatLoading) return;

    const userMsgId = Date.now().toString();
    const newMsg = {
      id: userMsgId,
      role: 'user',
      text: userText,
      timestamp: new Date()
    };

    const controller = new AbortController();
    chatAbortRef.current = controller;

    setMessages((prev) => [...prev, newMsg]);
    setChatLoading(true);
    setErrorMsg(null);

    try {
      const res = await apiFetch(
        '/api/chat',
        {
          method: 'POST',
          headers: getHeaders(),
          body: JSON.stringify({ message: userText }),
          signal: controller.signal
        },
        120000
      );

      if (res.status === 401) {
        setIsAuthenticated(false);
        return;
      }

      const data = await res.json().catch(() => ({}));

      if (res.status === 409) {
        const msg = data.error || 'El agente está ocupado con otra instrucción.';
        pushToast({ type: 'info', text: msg });
        setMessages((prev) => [
          ...prev,
          {
            id: (Date.now() + 1).toString(),
            role: 'assistant',
            text: `⏳ ${msg}`,
            isError: true,
            timestamp: new Date()
          }
        ]);
        return;
      }

      if (!res.ok) {
        throw new Error(data.error || 'Error en el servidor');
      }

      if (data.image) {
        setLatestScreenshotUrl(data.image);
      }
      if (data.screenSize) {
        setScreenSize(data.screenSize);
      }
      if (data.pendingConfirmation) {
        setPendingConfirmation(data.pendingConfirmation);
      }

      const botMsg = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        text: data.reply,
        toolLogs: data.toolLogs || [],
        image: data.image,
        screenSize: data.screenSize,
        timestamp: new Date()
      };

      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      if (err?.isUserAbort) {
        setMessages((prev) => [
          ...prev,
          {
            id: (Date.now() + 1).toString(),
            role: 'system',
            text: '⏹ Solicitud detenida por el usuario.',
            timestamp: new Date()
          }
        ]);
        return;
      }

      pushToast({ type: 'error', text: err.message });
      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          text: `❌ Error: ${err.message}`,
          isError: true,
          timestamp: new Date()
        }
      ]);
    } finally {
      if (chatAbortRef.current === controller) {
        chatAbortRef.current = null;
      }
      setChatLoading(false);
    }
  };

  // Ejecutar acción directa (/api/action) con timeout de 15 s
  const executeAction = async (tool, args = {}) => {
    try {
      setActionLoading(true);
      const res = await apiFetch(
        '/api/action',
        {
          method: 'POST',
          headers: getHeaders(),
          body: JSON.stringify({ tool, args })
        },
        15000
      );

      if (res.status === 401) {
        setIsAuthenticated(false);
        return null;
      }

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || `Error ${res.status} al ejecutar ${tool}`);
      }

      if (data.requiresConfirmation) {
        setPendingConfirmation({
          actionId: data.actionId,
          tool,
          args,
          summary: data.summary,
          details: data.details
        });
        return data;
      }

      if (data.ok === false) {
        pushToast({ type: 'error', text: data.output || `No se pudo completar ${tool}.` });
      }

      if (data.image) {
        setLatestScreenshotUrl(data.image);
      }
      if (data.width && data.height) {
        setScreenSize({ width: data.width, height: data.height });
      }

      const actionMsg = {
        id: Date.now().toString(),
        role: 'system',
        text: data.output || `Acción ${tool} ejecutada.`,
        tool,
        toolLogs: [{ tool, args, output: data.output, status: data.ok ? 'success' : 'error' }],
        image: data.image,
        timestamp: new Date()
      };

      setMessages((prev) => [...prev, actionMsg]);
      return data;
    } catch (err) {
      pushToast({ type: 'error', text: `Error al ejecutar ${tool}: ${err.message}` });
      return null;
    } finally {
      setActionLoading(false);
    }
  };

  // Confirmar acción de dos pasos (/api/confirm)
  const confirmAction = async (actionId, approved) => {
    try {
      setActionLoading(true);
      const res = await apiFetch(
        '/api/confirm',
        {
          method: 'POST',
          headers: getHeaders(),
          body: JSON.stringify({ actionId, approved })
        },
        120000
      );

      if (res.status === 401) {
        setIsAuthenticated(false);
        return null;
      }

      const data = await res.json().catch(() => ({}));

      if (res.status === 409) {
        const msg = data.error || 'El agente está ocupado con otra instrucción.';
        pushToast({ type: 'info', text: msg });
        setMessages((prev) => [
          ...prev,
          {
            id: (Date.now() + 1).toString(),
            role: 'assistant',
            text: `⏳ ${msg}`,
            isError: true,
            timestamp: new Date()
          }
        ]);
        return null;
      }

      if (!res.ok) {
        setPendingConfirmation(null);
        const msg = data.error || 'Error al procesar la confirmación.';
        pushToast({ type: 'error', text: msg });
        setMessages((prev) => [
          ...prev,
          {
            id: (Date.now() + 1).toString(),
            role: 'assistant',
            text: `❌ Error: ${msg}`,
            isError: true,
            timestamp: new Date()
          }
        ]);
        return null;
      }

      setPendingConfirmation(null);

      if (data.image) {
        setLatestScreenshotUrl(data.image);
      }
      if (data.screenSize) {
        setScreenSize(data.screenSize);
      }
      if (data.pendingConfirmation) {
        setPendingConfirmation(data.pendingConfirmation);
      }

      const confirmMsg = data.reply
        ? {
            id: Date.now().toString(),
            role: 'assistant',
            text: data.reply,
            toolLogs: data.toolLogs || [],
            image: data.image,
            screenSize: data.screenSize,
            timestamp: new Date()
          }
        : {
            id: Date.now().toString(),
            role: 'system',
            text: approved
              ? `✓ Acción aprobada: ${data.output || 'Ejecutada con éxito.'}`
              : '✗ Acción cancelada por el usuario.',
            image: data.image,
            timestamp: new Date()
          };

      setMessages((prev) => [...prev, confirmMsg]);
      return data;
    } catch (err) {
      pushToast({ type: 'error', text: `Error en confirmación: ${err.message}` });
      return null;
    } finally {
      setActionLoading(false);
    }
  };

  // Reiniciar historial (/api/chat/reset)
  const clearChat = async () => {
    try {
      const res = await apiFetch(
        '/api/chat/reset',
        {
          method: 'POST',
          headers: getHeaders()
        },
        15000
      );
      if (res.status === 401) {
        setIsAuthenticated(false);
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'No se pudo reiniciar el historial');
      }
      setMessages([]);
      pushToast({ type: 'success', text: 'Conversación reiniciada.' });
    } catch (err) {
      pushToast({ type: 'error', text: `Error al reiniciar chat: ${err.message}` });
    }
  };

  // Captura instantánea
  const takeInstantScreenshot = () => {
    return executeAction('tomar_captura', {});
  };

  return {
    isAuthenticated,
    isOnline,
    healthData,
    messages,
    loading: chatLoading || actionLoading || authLoading,
    chatLoading,
    actionLoading,
    authLoading,
    errorMsg,
    pendingConfirmation,
    screenSize,
    latestScreenshotUrl,
    loginWithPin,
    logout,
    checkHealth,
    sendMessage,
    stopChat,
    executeAction,
    confirmAction,
    clearChat,
    takeInstantScreenshot
  };
}
