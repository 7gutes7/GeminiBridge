// client/src/hooks/useSpeechToText.js
import { useState, useRef, useCallback, useEffect } from 'react';

function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function useSpeechToText({ lang, onTranscript, onError } = {}) {
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef(null);
  const baseTextRef = useRef('');
  const onTranscriptRef = useRef(onTranscript);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const isSupported = Boolean(getSpeechRecognitionCtor());

  const stop = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      recognitionRef.current = null;
      try {
        rec.stop();
      } catch {
        // Ignorar si ya estaba detenido
      }
    }
    setIsListening(false);
  }, []);

  const start = useCallback(
    (initialText = '') => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        onErrorRef.current?.('Tu navegador no soporta dictado por voz (Web Speech API).');
        return false;
      }

      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        onErrorRef.current?.(
          'El micrófono requiere HTTPS (Tailscale Serve) o localhost.'
        );
        return false;
      }

      if (recognitionRef.current) {
        stop();
      }

      const rec = new Ctor();
      rec.lang = lang || (typeof navigator !== 'undefined' && navigator.language) || 'es-MX';
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      baseTextRef.current = initialText.trim();

      rec.onstart = () => {
        setIsListening(true);
      };

      rec.onresult = (event) => {
        let finalChunk = '';
        let interimChunk = '';

        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res?.[0]?.transcript || '';
          if (res.isFinal) {
            finalChunk += text;
          } else {
            interimChunk += text;
          }
        }

        const spoken = `${finalChunk}${interimChunk}`.trim();
        const combined = baseTextRef.current
          ? `${baseTextRef.current} ${spoken}`.trim()
          : spoken;

        onTranscriptRef.current?.(combined, Boolean(finalChunk && !interimChunk));
      };

      rec.onerror = (event) => {
        const code = event?.error;
        if (code === 'aborted') return;
        const messages = {
          'not-allowed':
            'Permiso de micrófono denegado. Actívalo en el navegador (requiere HTTPS).',
          'service-not-allowed':
            'El servicio de reconocimiento de voz fue bloqueado por el navegador.',
          'no-speech': 'No se detectó voz. Intenta hablar más cerca del micrófono.',
          'audio-capture': 'No se encontró un micrófono disponible.',
          network: 'Error de red con el servicio de reconocimiento de voz.'
        };
        onErrorRef.current?.(messages[code] || `Error de voz: ${code || 'desconocido'}`);
      };

      rec.onend = () => {
        if (recognitionRef.current === rec) {
          recognitionRef.current = null;
        }
        setIsListening(false);
      };

      try {
        recognitionRef.current = rec;
        rec.start();
        return true;
      } catch (err) {
        recognitionRef.current = null;
        setIsListening(false);
        onErrorRef.current?.(err?.message || 'No se pudo iniciar el micrófono.');
        return false;
      }
    },
    [lang, stop]
  );

  const toggle = useCallback(
    (initialText = '') => {
      if (isListening) {
        stop();
        return false;
      }
      return start(initialText);
    },
    [isListening, start, stop]
  );

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignorar error de limpieza
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  return {
    isSupported,
    isListening,
    start,
    stop,
    toggle
  };
}
