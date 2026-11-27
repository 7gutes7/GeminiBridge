// client/src/hooks/useRemoteApi.js
import { useState, useEffect, useCallback } from 'react';

export function useRemoteApi() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isOnline, setIsOnline] = useState(false);
  const [healthData, setHealthData] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] = useState(null);
  const [screenSize, setScreenSize] = useState({ width: 1440, height: 900 });
  const [latestScreenshotUrl, setLatestScreenshotUrl] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  const getHeaders = useCallback(() => {
    return {
      'Content-Type': 'application/json'
    };
  }, []);

  // Polling de salud a /api/health (detecta si ya existe cookie de sesión válida)
  const checkHealth = useCallback(async () => {
    try {
      const res = await fetch('/api/health', {
        credentials: 'same-origin'
      });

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
  }, []);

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
    setLoading(true);
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: getHeaders(),
        body: JSON.stringify({ pin: inputPin })
      });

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
      setLoading(false);
    }
  };

  // Cerrar sesión vía POST /api/logout
  const logout = async () => {
    try {
      await fetch('/api/logout', {
        method: 'POST',
        credentials: 'same-origin'
      });
    } catch (err) {
      console.error('Error al cerrar sesión:', err);
    } finally {
      setIsAuthenticated(false);
      setIsOnline(false);
      setHealthData(null);
      setMessages([]);
      setPendingConfirmation(null);
      setErrorMsg(null);
    }
  };

  // Enviar mensaje a Gemini (/api/chat)
  const sendMessage = async (userText) => {
    if (!userText.trim() || loading) return;

    const userMsgId = Date.now().toString();
    const newMsg = {
      id: userMsgId,
      role: 'user',
      text: userText,
      timestamp: new Date()
    };

    setMessages((prev) => [...prev, newMsg]);
    setLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        credentials: 'same-origin',
        headers: getHeaders(),
        body: JSON.stringify({ message: userText })
      });

      if (res.status === 401) {
        setIsAuthenticated(false);
        return;
      }

      const data = await res.json().catch(() => ({}));

      if (res.status === 409) {
        setMessages((prev) => [
          ...prev,
          {
            id: (Date.now() + 1).toString(),
            role: 'assistant',
            text: `⏳ ${data.error || 'El agente está ocupado con otra instrucción.'}`,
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
      const errorBotMsg = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        text: `❌ Error: ${err.message}`,
        isError: true,
        timestamp: new Date()
      };
      setMessages((prev) => [...prev, errorBotMsg]);
    } finally {
      setLoading(false);
    }
  };

  // Ejecutar acción directa (/api/action)
  const executeAction = async (tool, args = {}) => {
    try {
      setLoading(true);
      const res = await fetch('/api/action', {
        method: 'POST',
        credentials: 'same-origin',
        headers: getHeaders(),
        body: JSON.stringify({ tool, args })
      });

      if (res.status === 401) {
        setIsAuthenticated(false);
        return null;
      }

      const data = await res.json();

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
      setErrorMsg(`Error al ejecutar ${tool}: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // Confirmar acción de dos pasos (/api/confirm)
  const confirmAction = async (actionId, approved) => {
    try {
      setLoading(true);
      const res = await fetch('/api/confirm', {
        method: 'POST',
        credentials: 'same-origin',
        headers: getHeaders(),
        body: JSON.stringify({ actionId, approved })
      });

      if (res.status === 401) {
        setIsAuthenticated(false);
        return null;
      }

      const data = await res.json().catch(() => ({}));

      if (res.status === 409) {
        setMessages((prev) => [
          ...prev,
          {
            id: (Date.now() + 1).toString(),
            role: 'assistant',
            text: `⏳ ${data.error || 'El agente está ocupado con otra instrucción.'}`,
            isError: true,
            timestamp: new Date()
          }
        ]);
        return null;
      }

      if (!res.ok) {
        setPendingConfirmation(null);
        setMessages((prev) => [
          ...prev,
          {
            id: (Date.now() + 1).toString(),
            role: 'assistant',
            text: `❌ Error: ${data.error || 'Error al procesar la confirmación.'}`,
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
              : `✗ Acción cancelada por el usuario.`,
            image: data.image,
            timestamp: new Date()
          };

      setMessages((prev) => [...prev, confirmMsg]);
      return data;
    } catch (err) {
      setErrorMsg(`Error en confirmación: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // Reiniciar historial (/api/chat/reset)
  const clearChat = async () => {
    try {
      const res = await fetch('/api/chat/reset', {
        method: 'POST',
        credentials: 'same-origin',
        headers: getHeaders()
      });
      if (res.status === 401) {
        setIsAuthenticated(false);
        return;
      }
      setMessages([]);
    } catch (err) {
      console.error('Error al reiniciar chat:', err);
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
    loading,
    errorMsg,
    pendingConfirmation,
    screenSize,
    latestScreenshotUrl,
    loginWithPin,
    logout,
    checkHealth,
    sendMessage,
    executeAction,
    confirmAction,
    clearChat,
    takeInstantScreenshot
  };
}
