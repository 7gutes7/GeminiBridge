// client/src/components/PushToggle.jsx
import React, { useEffect, useState } from 'react';
import { Bell, BellOff, BellRing } from 'lucide-react';
import { useToasts } from './Toasts.jsx';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

const IOS_INSTALL_TEXT =
  'Instala Next Bridge en inicio (Compartir → Agregar a inicio) para recibir notificaciones';

export function PushToggle() {
  const { pushToast } = useToasts();
  const [status, setStatus] = useState('idle');
  const [statusText, setStatusText] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
    if (isIos && navigator.standalone !== true) {
      setStatus('ios_install');
      setStatusText(IOS_INSTALL_TEXT);
      return;
    }

    if (!('PushManager' in window) || !('serviceWorker' in navigator) || !('Notification' in window)) {
      setStatus('unsupported');
      setStatusText('Notificaciones no soportadas');
      return;
    }

    if (Notification.permission === 'denied') {
      setStatus('denied');
      setStatusText('Permiso denegado');
      return;
    }

    if (Notification.permission === 'granted') {
      navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => {
          if (sub) {
            setStatus('enabled');
            setStatusText('Notificaciones activadas');
          }
        })
        .catch(() => {});
    }
  }, []);

  const handleEnable = async () => {
    if (busy) return;

    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
    if (isIos && navigator.standalone !== true) {
      setStatus('ios_install');
      setStatusText(IOS_INSTALL_TEXT);
      pushToast({ type: 'info', text: IOS_INSTALL_TEXT });
      return;
    }

    if (!('PushManager' in window) || !('serviceWorker' in navigator) || !('Notification' in window)) {
      setStatus('unsupported');
      setStatusText('Notificaciones no soportadas');
      pushToast({ type: 'info', text: 'Notificaciones no soportadas' });
      return;
    }

    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setStatus('denied');
        setStatusText('Permiso denegado');
        pushToast({ type: 'error', text: 'Permiso denegado' });
        return;
      }

      const keyRes = await fetch('/api/push/public-key', {
        credentials: 'include'
      });
      const keyData = await keyRes.json().catch(() => ({}));
      if (!keyRes.ok || !keyData.enabled || !keyData.publicKey) {
        const msg = 'Notificaciones no disponibles en el servidor';
        setStatus('server_disabled');
        setStatusText(msg);
        pushToast({ type: 'info', text: msg });
        return;
      }

      const applicationServerKey = urlBase64ToUint8Array(keyData.publicKey);
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey
      });

      const subRes = await fetch('/api/push/subscribe', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub.toJSON())
      });

      if (!subRes.ok) {
        throw new Error('No se pudo registrar la suscripción');
      }

      setStatus('enabled');
      setStatusText('Notificaciones activadas');
      pushToast({ type: 'success', text: 'Notificaciones activadas' });
    } catch (err) {
      pushToast({ type: 'error', text: err?.message || 'Error al activar notificaciones' });
    } finally {
      setBusy(false);
    }
  };

  if (status === 'ios_install') {
    return (
      <span
        role="status"
        title={IOS_INSTALL_TEXT}
        className="max-w-[220px] px-2.5 py-1.5 rounded-2xl border border-[#d9b963]/40 bg-[#d9b963]/10 text-[#d9b963] text-[11px] leading-tight"
      >
        {IOS_INSTALL_TEXT}
      </span>
    );
  }

  const label =
    status === 'enabled'
      ? 'Notificaciones activadas'
      : status === 'unsupported'
        ? 'Notificaciones no soportadas'
        : status === 'denied'
          ? 'Permiso denegado'
          : status === 'server_disabled'
            ? statusText
            : 'Activar notificaciones';

  const Icon =
    status === 'enabled' ? BellRing : status === 'denied' || status === 'unsupported' ? BellOff : Bell;

  const toneClass =
    status === 'enabled'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
      : status === 'denied' || status === 'unsupported'
        ? 'border-white/10 bg-white/[0.04] text-neutral-400'
        : 'border-white/10 bg-white/[0.06] text-neutral-200 hover:text-white';

  return (
    <button
      type="button"
      onClick={handleEnable}
      disabled={busy || status === 'unsupported'}
      aria-label={label}
      title={statusText || label}
      className={`min-h-[44px] px-3 rounded-2xl border text-xs font-semibold flex items-center gap-1.5 transition active:scale-95 disabled:opacity-50 ${toneClass}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
