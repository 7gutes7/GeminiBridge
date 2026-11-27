// client/src/hooks/useRemoteApi.js
import { useState, useEffect, useCallback, useRef } from 'react';

export function useRemoteApi() {
  const [pin, setPinState] = useState(() => sessionStorage.getItem('mac_remote_pin') || '');
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isOnline, setIsOnline] = useState(false);
  const [healthData, setHealthData] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] = useState(null);
  const [screenSize, setScreenSize] = useState({ width: 1440, height: 900 });
  const [latestScreenshotUrl, setLatestScreenshotUrl] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  const pinRef = useRef(pin);
  useEffect(() => {
    pinRef.current = pin;
  }, [pin]);

  // Headers con PIN
  const getHeaders = useCallback(() => {
    return {
      'Content-Type': 'application/json',
      'x-access-pin': pinRef.current
    };
  }, []);

  // Polling de salud a /api/health
  const checkHealth = useCallback(async (currentPin = pinRef.current) => {
    if (!currentPin) {
      setIsAuthenticated(false);
      setIsOnline(false);
      return false;
    }

    try {
      const res = await fetch('/api/health', {
        headers: {
          'x-access-pin': currentPin
        }
      });

      if (res.ok) {
        const data = await res.json();
        setHealthData(data);
        setIsOnline(true);
        setIsAuthenticated(true);
        setErrorMsg(null);
        return true;
      } else {
        const err = await res.json().catch(() => ({}));
        setIsOnline(false);
        if (res.status === 401 || res.status === 429) {
          setIsAuthenticated(false);
          setErrorMsg(err.error || 'PIN incorrecto o acceso bloqueado.');
        }
        return false;
      }
    } catch {
      setIsOnline(false);
      return false;
    }
  }, []);

  // Verificar PIN al cargar
  useEffect(() => {
    if (pin) {
      checkHealth(pin);
    }
  }, [pin, checkHealth]);

  // Intervalo de polling cada 15 segundos
  useEffect(() => {
    if (!isAuthenticated) return;
    const interval = setInterval(() => {
      checkHealth();
    }, 15000);
    return () => clearInterval(interval);
  }, [isAuthenticated, checkHealth]);

  // Guardar PIN
  const loginWithPin = async (inputPin) => {
    setErrorMsg(null);
    setLoading(true);
    const valid = await checkHealth(inputPin);
    setLoading(false);
    if (valid) {
      sessionStorage.setItem('mac_remote_pin', inputPin);
      setPinState(inputPin);
      return true;
    }
    return false;
  };

  // Cerrar sesión
  const logout = () => {
    sessionStorage.removeItem('mac_remote_pin');
    setPinState('');
    setIsAuthenticated(false);
    setMessages([]);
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
        headers: getHeaders(),
        body: JSON.stringify({ message: userText })
      });

      const data = await res.json();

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
        headers: getHeaders(),
        body: JSON.stringify({ tool, args })
      });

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
        headers: getHeaders(),
        body: JSON.stringify({ actionId, approved })
      });

      const data = await res.json();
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
      await fetch('/api/chat/reset', {
        method: 'POST',
        headers: getHeaders()
      });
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
    pin,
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
