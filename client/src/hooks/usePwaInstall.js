// client/src/hooks/usePwaInstall.js
import { useState, useEffect, useCallback } from 'react';

let deferredInstallPrompt = null;
const listeners = new Set();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    listeners.forEach((fn) => fn(true));
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    listeners.forEach((fn) => fn(false));
  });
}

export function usePwaInstall() {
  const [canInstall, setCanInstall] = useState(() => Boolean(deferredInstallPrompt));

  useEffect(() => {
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator?.standalone === true;

    if (isStandalone) {
      setCanInstall(false);
      return undefined;
    }

    setCanInstall(Boolean(deferredInstallPrompt));
    const listener = (available) => setCanInstall(available);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredInstallPrompt) return false;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    listeners.forEach((fn) => fn(false));
    return outcome === 'accepted';
  }, []);

  return { canInstall, promptInstall };
}
