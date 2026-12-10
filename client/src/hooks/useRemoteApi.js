// client/src/hooks/useRemoteApi.js
import { useState, useEffect, useCallback, useRef } from 'react';
import { useToasts } from '../components/Toasts.jsx';

const RUN_STORAGE_KEY = 'nb_run';

function readSavedRun() {
  try {
    const raw = window.localStorage.getItem(RUN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.runId !== 'string' || !parsed.runId) return null;
    return {
      runId: parsed.runId,
      lastSeq: Number.isFinite(Number(parsed.lastSeq)) ? Number(parsed.lastSeq) : 0
    };
  } catch {
    return null;
  }
}

function writeSavedRun(runId, lastSeq = 0) {
  try {
    window.localStorage.setItem(
      RUN_STORAGE_KEY,
      JSON.stringify({ runId, lastSeq: Number(lastSeq) || 0 })
    );
  } catch {
    // Ignorar errores de cuota o modo privado
  }
}

function clearSavedRun() {
  try {
    window.localStorage.removeItem(RUN_STORAGE_KEY);
  } catch {
    // Ignorar errores de almacenamiento
  }
}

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
  const [geminiStatus, setGeminiStatus] = useState(null);
  const [geminiChecking, setGeminiChecking] = useState(false);
  const [autonomyMode, setAutonomyModeState] = useState('full');
  const [limits, setLimits] = useState(null);
  const [telemetryMessages, setTelemetryMessages] = useState([]);
  const [telemetryLoading, setTelemetryLoading] = useState(false);
  const [telemetryIndex, setTelemetryIndex] = useState(null);
  const [telemetryIndexLoading, setTelemetryIndexLoading] = useState(false);

  const chatAbortRef = useRef(null);
  const healthFailuresRef = useRef(0);
  const lastSeqRef = useRef(0);
  const activeRunIdRef = useRef(null);
  const activeBotMsgIdRef = useRef(null);
  const resumingRef = useRef(false);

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

    const timeoutId =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : null;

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
      if (timeoutId) clearTimeout(timeoutId);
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
        healthFailuresRef.current = 0;
        setHealthData(data);
        setIsOnline(true);
        setIsAuthenticated(true);
        setErrorMsg(null);
        return true;
      }

      if (res.status === 401 || res.status === 429) {
        healthFailuresRef.current = 0;
        setIsOnline(false);
        setIsAuthenticated(false);
        if (res.status === 429) {
          const err = await res.json().catch(() => ({}));
          setErrorMsg(err.error || 'Demasiados intentos fallidos. Acceso bloqueado temporalmente.');
        }
        return false;
      }

      healthFailuresRef.current += 1;
      if (healthFailuresRef.current >= 2) {
        setIsOnline(false);
      }
      return false;
    } catch {
      healthFailuresRef.current += 1;
      if (healthFailuresRef.current >= 2) {
        setIsOnline(false);
      }
      return false;
    }
  }, [apiFetch]);

  // Modo de autonomía del agente (Libre / Estricto)
  const fetchMode = useCallback(async () => {
    try {
      const res = await apiFetch('/api/agent/mode', {}, 15000);
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.mode) setAutonomyModeState(data.mode);
      if (data?.limits) setLimits(data.limits);
      return data;
    } catch {
      return null;
    }
  }, [apiFetch]);

  const setAutonomyMode = useCallback(
    async (mode) => {
      try {
        const res = await apiFetch(
          '/api/agent/mode',
          { method: 'POST', headers: getHeaders(), body: JSON.stringify({ mode }) },
          15000
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          pushToast({ type: 'error', text: data.error || 'No se pudo cambiar el modo.' });
          return null;
        }
        if (data?.mode) setAutonomyModeState(data.mode);
        if (data?.limits) setLimits(data.limits);
        else await fetchMode();
        return data;
      } catch (err) {
        pushToast({ type: 'error', text: `Error al cambiar modo: ${err.message}` });
        return null;
      }
    },
    [apiFetch, getHeaders, pushToast, fetchMode]
  );

  const fetchTelemetryIndex = useCallback(
    async (refresh = false) => {
      setTelemetryIndexLoading(true);
      try {
        const res = await apiFetch(
          `/api/telemetry/index${refresh ? '?refresh=1' : ''}`,
          {},
          15000
        );
        if (res.status === 401) {
          setIsAuthenticated(false);
          return null;
        }
        if (!res.ok) return null;
        const data = await res.json();
        setTelemetryIndex(data);
        return data;
      } catch {
        return null;
      } finally {
        setTelemetryIndexLoading(false);
      }
    },
    [apiFetch]
  );

  useEffect(() => {
    if (isAuthenticated && isOnline) {
      fetchMode();
      fetchTelemetryIndex(false);
    }
  }, [isAuthenticated, isOnline, fetchMode, fetchTelemetryIndex]);

  // Verificar bajo demanda que Gemini responde en vivo (/api/gemini/ping)
  const pingGemini = useCallback(async () => {
    if (geminiChecking) return null;
    setGeminiChecking(true);
    try {
      const res = await apiFetch('/api/gemini/ping', { method: 'POST', headers: getHeaders() }, 15000);
      if (res.status === 401) {
        setIsAuthenticated(false);
        return null;
      }
      const data = await res.json().catch(() => ({}));
      const nextStatus = { ...data, checkedAt: Date.now() };
      setGeminiStatus(nextStatus);
      if (data.ok) {
        pushToast({
          type: 'success',
          text: `Gemini activo (${data.model} · ${data.latencyMs}ms)`
        });
      } else {
        pushToast({
          type: 'error',
          text: data.error || 'Gemini no respondió correctamente.'
        });
      }
      return nextStatus;
    } catch (err) {
      const nextStatus = { ok: false, error: err.message, checkedAt: Date.now() };
      setGeminiStatus(nextStatus);
      pushToast({ type: 'error', text: `Error al verificar Gemini: ${err.message}` });
      return nextStatus;
    } finally {
      setGeminiChecking(false);
    }
  }, [apiFetch, geminiChecking, getHeaders, pushToast]);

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
      setTelemetryMessages([]);
      setTelemetryIndex(null);
      setPendingConfirmation(null);
      setChatLoading(false);
      setErrorMsg(null);
    }
  };

  // Detener agente mediante POST /api/agent/stop (normal o global)
  const stopAgent = useCallback(
    async (global = false) => {
      try {
        await apiFetch(
          '/api/agent/stop',
          {
            method: 'POST',
            headers: getHeaders(),
            body: JSON.stringify({ global })
          },
          15000
        );
        pushToast({
          type: 'info',
          text: global ? 'Parada global activada.' : 'Deteniendo agente…'
        });
      } catch (err) {
        if (chatAbortRef.current) {
          chatAbortRef.current.abort();
        }
        pushToast({ type: 'error', text: `Error al detener agente: ${err.message}` });
      }
    },
    [apiFetch, getHeaders, pushToast]
  );

  const stopChat = useCallback(() => {
    stopAgent(false);
  }, [stopAgent]);

  // Lectura compartida de streams SSE para /api/agent/run y /api/agent/runs/:runId/events
  const consumeAgentSseStream = useCallback(
    async (res, botMsgId) => {
      if (!res.body) {
        throw new Error('La respuesta no soporta streaming SSE.');
      }

      const updateBotMessage = (updater) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === botMsgId ? updater(m) : m))
        );
      };

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const handleSseEvent = (evt) => {
        if (!evt || typeof evt !== 'object') return;

        if (evt.type === 'run' && evt.runId) {
          activeRunIdRef.current = evt.runId;
          lastSeqRef.current = 0;
          writeSavedRun(evt.runId, 0);
          return;
        }

        if (typeof evt.seq === 'number') {
          if (evt.seq <= lastSeqRef.current) return;
          lastSeqRef.current = evt.seq;
          const runId = evt.runId || activeRunIdRef.current;
          if (runId) {
            writeSavedRun(runId, evt.seq);
          }
        }

        if (evt.type === 'screenshot' && evt.image) {
          setLatestScreenshotUrl(evt.image);
        }
        if (evt.type === 'confirm' && evt.pendingConfirmation) {
          setPendingConfirmation(evt.pendingConfirmation);
        }

        if (evt.type === 'final') {
          clearSavedRun();
          activeRunIdRef.current = null;
          if (evt.image) setLatestScreenshotUrl(evt.image);
          if (evt.screenSize) setScreenSize(evt.screenSize);
          updateBotMessage((m) => ({
            ...m,
            text: evt.text || m.text || '(Acción completada)',
            image: evt.image || m.image,
            screenSize: evt.screenSize || m.screenSize,
            toolLogs: evt.toolLogs || m.toolLogs,
            streaming: false
          }));
          return;
        }

        if (evt.type === 'stopped') {
          clearSavedRun();
          activeRunIdRef.current = null;
          updateBotMessage((m) => ({
            ...m,
            text: evt.text || 'Ejecución detenida.',
            steps: [...(m.steps || []), evt],
            streaming: false
          }));
          return;
        }

        if (evt.type === 'error') {
          clearSavedRun();
          activeRunIdRef.current = null;
          pushToast({ type: 'error', text: evt.text || 'Error del agente' });
          updateBotMessage((m) => ({
            ...m,
            text: `❌ Error: ${evt.text || 'Error desconocido'}`,
            steps: [...(m.steps || []), evt],
            isError: true,
            streaming: false
          }));
          return;
        }

        if (evt.type === 'confirm') {
          updateBotMessage((m) => ({
            ...m,
            text: evt.text || m.text,
            steps: [...(m.steps || []), evt],
            streaming: false
          }));
          return;
        }

        updateBotMessage((m) => ({
          ...m,
          steps: [...(m.steps || []), evt],
          ...(evt.image ? { image: evt.image } : {})
        }));
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() || '';

        for (const chunk of chunks) {
          const lines = chunk.split('\n');
          for (const line of lines) {
            if (!line || line.startsWith(':')) continue;
            if (line.startsWith('data:')) {
              const jsonStr = line.slice(5).trim();
              if (!jsonStr) continue;
              try {
                handleSseEvent(JSON.parse(jsonStr));
              } catch {
                // Ignorar fragmento inválido
              }
            }
          }
        }
      }

      updateBotMessage((m) => (m.streaming ? { ...m, streaming: false } : m));
    },
    [pushToast]
  );

  // Reanudar escucha SSE de un run guardado en localStorage (nb_run)
  const resumeRun = useCallback(async () => {
    if (resumingRef.current || chatAbortRef.current) return;
    const saved = readSavedRun();
    if (!saved?.runId) return;

    resumingRef.current = true;
    let controller = null;

    try {
      const activeRes = await apiFetch('/api/agent/runs/active', {}, 15000);
      if (activeRes.status === 401) {
        setIsAuthenticated(false);
        return;
      }

      const activeData = activeRes.ok ? await activeRes.json().catch(() => ({})) : {};
      const active = activeData?.run || null;
      const matchesActive = Boolean(active && active.runId === saved.runId);

      if (!matchesActive) {
        clearSavedRun();
      }

      const afterSeq = Math.max(lastSeqRef.current, saved.lastSeq || 0);
      controller = new AbortController();
      chatAbortRef.current = controller;

      const evRes = await apiFetch(
        `/api/agent/runs/${encodeURIComponent(saved.runId)}/events?after=${afterSeq}`,
        { signal: controller.signal },
        0
      );

      if (evRes.status === 401) {
        setIsAuthenticated(false);
        return;
      }
      if (evRes.status === 404 || !evRes.ok) {
        clearSavedRun();
        activeRunIdRef.current = null;
        return;
      }

      activeRunIdRef.current = saved.runId;
      lastSeqRef.current = afterSeq;

      let botMsgId = activeBotMsgIdRef.current;
      if (!botMsgId) {
        botMsgId = `run-${saved.runId}`;
        activeBotMsgIdRef.current = botMsgId;
      }

      setMessages((prev) => {
        if (prev.some((m) => m.id === botMsgId)) {
          return prev.map((m) => (m.id === botMsgId ? { ...m, streaming: true } : m));
        }
        return [
          ...prev,
          {
            id: botMsgId,
            role: 'assistant',
            text: '',
            steps: [],
            streaming: true,
            toolLogs: [],
            timestamp: new Date()
          }
        ];
      });

      setChatLoading(true);
      await consumeAgentSseStream(evRes, botMsgId);
    } catch (err) {
      if (!err?.isUserAbort) {
        // Si la red se cae al bloquear pantalla, mantener nb_run para reintentar al volver
      }
    } finally {
      if (controller && chatAbortRef.current === controller) {
        chatAbortRef.current = null;
      }
      setChatLoading(false);
      resumingRef.current = false;
    }
  }, [apiFetch, consumeAgentSseStream]);

  // Consultar confirmación pendiente y reanudar run (al abrir desde notificación push o ?run=)
  const openFromNotification = useCallback(
    async (runIdFromUrl = null) => {
      try {
        const res = await apiFetch('/api/confirm/pending', {}, 15000);
        if (res.status === 401) {
          setIsAuthenticated(false);
          return;
        }
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          if (data?.pendingConfirmation) {
            setPendingConfirmation(data.pendingConfirmation);
          }
        }
      } catch {
        // Ignorar fallo transitorio de red al consultar confirmación pendiente
      }

      if (runIdFromUrl) {
        const saved = readSavedRun();
        if (!saved || saved.runId !== runIdFromUrl) {
          writeSavedRun({ runId: runIdFromUrl, lastSeq: 0 });
        }
      }

      await resumeRun();
    },
    [apiFetch, resumeRun]
  );

  // Al cargar con ?run= en la URL o recibir mensaje 'nb-open' del Service Worker
  useEffect(() => {
    if (!isAuthenticated) return undefined;

    const cleanRunQueryParam = () => {
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has('run')) {
          url.searchParams.delete('run');
          const nextUrl = `${url.pathname}${url.search}${url.hash}`;
          window.history.replaceState({}, '', nextUrl);
        }
      } catch {
        // ignorar
      }
    };

    try {
      const params = new URLSearchParams(window.location.search);
      const runParam = params.get('run');
      if (runParam) {
        openFromNotification(runParam);
        cleanRunQueryParam();
      }
    } catch {
      // ignorar
    }

    const onSwMessage = (ev) => {
      if (ev?.data?.type !== 'nb-open') return;
      let runParam = null;
      if (typeof ev.data.url === 'string') {
        try {
          const parsed = new URL(ev.data.url, window.location.origin);
          runParam = parsed.searchParams.get('run');
        } catch {
          runParam = null;
        }
      }
      openFromNotification(runParam);
      cleanRunQueryParam();
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }

    return () => {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
    };
  }, [isAuthenticated, openFromNotification]);

  // Reconectar automáticamente al montar (si autenticado), volver a primer plano o recuperar red
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    resumeRun();

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        resumeRun();
      }
    };
    const onOnline = () => {
      resumeRun();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
    };
  }, [isAuthenticated, resumeRun]);

  // Enviar mensaje al orquestador con SSE (/api/agent/run)
  const sendMessage = async (userText) => {
    if (!userText.trim() || chatLoading) return;

    const now = Date.now();
    const newMsg = {
      id: now.toString(),
      role: 'user',
      text: userText,
      timestamp: new Date()
    };
    const botMsgId = (now + 1).toString();
    const initialBotMsg = {
      id: botMsgId,
      role: 'assistant',
      text: '',
      steps: [],
      streaming: true,
      toolLogs: [],
      timestamp: new Date()
    };

    const controller = new AbortController();
    chatAbortRef.current = controller;
    activeBotMsgIdRef.current = botMsgId;
    lastSeqRef.current = 0;

    setMessages((prev) => [...prev, newMsg, initialBotMsg]);
    setChatLoading(true);
    setErrorMsg(null);

    const updateBotMessage = (updater) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === botMsgId ? updater(m) : m))
      );
    };

    try {
      const res = await apiFetch(
        '/api/agent/run',
        {
          method: 'POST',
          headers: getHeaders(),
          body: JSON.stringify({ message: userText }),
          signal: controller.signal
        },
        0
      );

      if (res.status === 401) {
        setIsAuthenticated(false);
        setMessages((prev) => prev.filter((m) => m.id !== botMsgId));
        return;
      }

      if (res.status === 409) {
        const data = await res.json().catch(() => ({}));
        const msg = data.error || 'El agente está ocupado con otra instrucción.';
        pushToast({ type: 'info', text: msg });
        updateBotMessage((m) => ({
          ...m,
          text: `⏳ ${msg}`,
          isError: true,
          streaming: false
        }));
        return;
      }

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Error ${res.status} en el servidor`);
      }

      await consumeAgentSseStream(res, botMsgId);
    } catch (err) {
      if (err?.isUserAbort) {
        updateBotMessage((m) => ({
          ...m,
          text: m.text || '⏹ Solicitud detenida por el usuario.',
          streaming: false
        }));
        return;
      }

      // Si hay un run guardado, la desconexión puede ser por bloqueo de pantalla: no marcar error definitivo
      if (!readSavedRun()) {
        pushToast({ type: 'error', text: err.message });
        updateBotMessage((m) => ({
          ...m,
          text: `❌ Error: ${err.message}`,
          isError: true,
          streaming: false
        }));
      } else {
        updateBotMessage((m) => ({ ...m, streaming: false }));
      }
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
          details: data.details,
          expiresAt: Date.now() + 120000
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
        185000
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

      if (data.ok && data.runId) {
        if (!chatAbortRef.current) {
          resumeRun();
        }
        return data;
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

  // Telemetry: enviar consulta con contexto completo ORUS (y foco opcional desde Índice o Grafo)
  const sendTelemetryMessage = useCallback(
    async (userText, projectId = null, focusLabel = null) => {
      if (!userText?.trim() || telemetryLoading) return null;
      const now = Date.now();
      const userMsg = {
        id: `t-u-${now}`,
        role: 'user',
        text: userText.trim(),
        timestamp: new Date()
      };
      setTelemetryMessages((prev) => [...prev, userMsg]);
      setTelemetryLoading(true);

      try {
        const res = await apiFetch(
          '/api/telemetry/chat',
          {
            method: 'POST',
            headers: getHeaders(),
            body: JSON.stringify({ message: userText.trim(), projectId, focusLabel })
          },
          60000
        );
        if (res.status === 401) {
          setIsAuthenticated(false);
          return null;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok === false) {
          throw new Error(data.error || `Error ${res.status} en Telemetry.`);
        }
        setTelemetryMessages((prev) => [
          ...prev,
          {
            id: `t-a-${Date.now()}`,
            role: 'assistant',
            text: data.reply,
            provider: data.provider || 'gemini',
            model: data.model || null,
            focusedProject: data.focusedProject || null,
            timestamp: new Date()
          }
        ]);
        return data;
      } catch (err) {
        pushToast({ type: 'error', text: err.message });
        setTelemetryMessages((prev) => [
          ...prev,
          {
            id: `t-e-${Date.now()}`,
            role: 'assistant',
            text: `❌ Error en Telemetry: ${err.message}`,
            timestamp: new Date()
          }
        ]);
        return null;
      } finally {
        setTelemetryLoading(false);
      }
    },
    [apiFetch, getHeaders, pushToast, telemetryLoading]
  );

  // Telemetry: reiniciar historial
  const clearTelemetryChat = useCallback(async () => {
    try {
      const res = await apiFetch(
        '/api/telemetry/reset',
        { method: 'POST', headers: getHeaders() },
        15000
      );
      if (res.status === 401) {
        setIsAuthenticated(false);
        return;
      }
      setTelemetryMessages([]);
      pushToast({ type: 'success', text: 'Historial de Telemetry reiniciado.' });
    } catch (err) {
      pushToast({ type: 'error', text: `Error al reiniciar Telemetry: ${err.message}` });
    }
  }, [apiFetch, getHeaders, pushToast]);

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
    geminiStatus,
    geminiChecking,
    autonomyMode,
    limits,
    telemetryMessages,
    telemetryLoading,
    telemetryIndex,
    telemetryIndexLoading,
    fetchMode,
    setAutonomyMode,
    loginWithPin,
    logout,
    checkHealth,
    pingGemini,
    sendMessage,
    resumeRun,
    stopChat,
    stopAgent,
    executeAction,
    confirmAction,
    clearChat,
    takeInstantScreenshot,
    fetchTelemetryIndex,
    sendTelemetryMessage,
    clearTelemetryChat
  };
}
