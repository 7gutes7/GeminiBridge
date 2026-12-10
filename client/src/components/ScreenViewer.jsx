// client/src/components/ScreenViewer.jsx
import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, X, MousePointer, RefreshCw, ZoomIn, ZoomOut } from 'lucide-react';

const CLICK_TYPES = [
  { id: 'left', label: 'Izq' },
  { id: 'double', label: 'Doble' },
  { id: 'right', label: 'Der' }
];

export function ScreenViewer({
  imageUrl,
  screenSize = { width: 1440, height: 900 },
  onTapClick,
  onRefresh,
  inline = false
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [tapToClick, setTapToClick] = useState(true);
  const [clickType, setClickType] = useState('left');
  const [zoomLevel, setZoomLevel] = useState(1);
  const [clickRipple, setClickRipple] = useState(null);
  const [statusMessage, setStatusMessage] = useState(null);
  const imgRef = useRef(null);

  if (!imageUrl) return null;

  const handleImageClick = (e) => {
    if (!tapToClick || !imgRef.current) return;

    const rect = imgRef.current.getBoundingClientRect();
    const naturalW = imgRef.current.naturalWidth || screenSize.width || 1440;
    const naturalH = imgRef.current.naturalHeight || screenSize.height || 900;
    const elemW = rect.width;
    const elemH = rect.height;

    // Relación de aspecto para compensar object-fit: contain
    const imgRatio = naturalW / naturalH;
    const elemRatio = elemW / elemH;

    let renderW, renderH, offsetX, offsetY;
    if (imgRatio > elemRatio) {
      renderW = elemW;
      renderH = elemW / imgRatio;
      offsetX = 0;
      offsetY = (elemH - renderH) / 2;
    } else {
      renderH = elemH;
      renderW = elemH * imgRatio;
      offsetX = (elemW - renderW) / 2;
      offsetY = 0;
    }

    const clickX = e.clientX - rect.left - offsetX;
    const clickY = e.clientY - rect.top - offsetY;

    if (clickX < 0 || clickX > renderW || clickY < 0 || clickY > renderH) return;

    const xNorm = Number(((clickX / renderW) * 1000).toFixed(1));
    const yNorm = Number(((clickY / renderH) * 1000).toFixed(1));

    // Efecto visual de onda táctil
    setClickRipple({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    setTimeout(() => setClickRipple(null), 600);

    setStatusMessage(`Clic (${clickType}) en ${xNorm}, ${yNorm}`);
    setTimeout(() => setStatusMessage(null), 2500);

    if (onTapClick) {
      onTapClick({ xNorm, yNorm, tipo: clickType });
    }
  };

  // Renderizado en línea en el chat
  if (inline) {
    return (
      <div className="relative mt-4 rounded-2xl overflow-hidden bg-[#0b0c10] group border border-white/10">
        <img
          src={imageUrl}
          alt="Captura de Mac"
          className="w-full h-auto max-h-56 object-contain bg-[#0b0c10] cursor-pointer"
          onClick={() => setIsOpen(true)}
          loading="lazy"
        />
        <div className="flex items-center justify-between px-4 py-2 bg-[#0b0c10]/90 border-t border-white/10">
          <span className="text-xs font-mono text-[#80b8ff]">
            {screenSize.width}×{screenSize.height}
          </span>
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            aria-label="Expandir pantalla completa"
            title="Expandir pantalla completa"
            className="min-w-[44px] min-h-[44px] -my-1 flex items-center justify-center rounded-2xl bg-white/[0.06] border border-white/10 text-white hover:bg-white/[0.12] transition active:scale-95"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>

        {isOpen && (
          <FullScreenModal
            imageUrl={imageUrl}
            tapToClick={tapToClick}
            setTapToClick={setTapToClick}
            clickType={clickType}
            setClickType={setClickType}
            zoomLevel={zoomLevel}
            setZoomLevel={setZoomLevel}
            clickRipple={clickRipple}
            statusMessage={statusMessage}
            imgRef={imgRef}
            handleImageClick={handleImageClick}
            onClose={() => setIsOpen(false)}
            onRefresh={onRefresh}
          />
        )}
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="glass-pill min-h-[44px] flex items-center gap-2 px-3 py-2 text-xs font-semibold text-neutral-300 rounded-2xl"
      >
        <Maximize2 className="w-3.5 h-3.5 text-[#80b8ff]" />
        <span>Ver Pantalla</span>
      </button>

      {isOpen && (
        <FullScreenModal
          imageUrl={imageUrl}
          tapToClick={tapToClick}
          setTapToClick={setTapToClick}
          clickType={clickType}
          setClickType={setClickType}
          zoomLevel={zoomLevel}
          setZoomLevel={setZoomLevel}
          clickRipple={clickRipple}
          statusMessage={statusMessage}
          imgRef={imgRef}
          handleImageClick={handleImageClick}
          onClose={() => setIsOpen(false)}
          onRefresh={onRefresh}
        />
      )}
    </>
  );
}

function FullScreenModal({
  imageUrl,
  tapToClick,
  setTapToClick,
  clickType,
  setClickType,
  zoomLevel,
  setZoomLevel,
  clickRipple,
  statusMessage,
  imgRef,
  handleImageClick,
  onClose,
  onRefresh
}) {
  const firstBtnRef = useRef(null);
  const previousFocusRef = useRef(null);

  useEffect(() => {
    previousFocusRef.current = document.activeElement;
    const focusTimer = setTimeout(() => {
      firstBtnRef.current?.focus();
    }, 50);

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, [onClose]);

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Visor de pantalla completa"
      className="fixed inset-0 z-50 flex flex-col bg-[#0b0c10]/95 select-none animate-fadeIn"
    >
      {/* Barra superior con controles */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-[#0b0c10]/90 backdrop-blur-[18px] border-b border-white/10 z-10">
        <div className="flex flex-wrap items-center gap-2">
          {/* Toggle Tap-to-Click */}
          <button
            ref={firstBtnRef}
            type="button"
            onClick={() => setTapToClick(!tapToClick)}
            aria-label={tapToClick ? 'Desactivar Tap-to-Click' : 'Activar Tap-to-Click'}
            className={`min-h-[44px] flex items-center gap-1.5 px-3 py-2 rounded-2xl text-xs font-semibold transition-all ${
              tapToClick
                ? 'bg-[#aa8bfb] text-[#0b0c10]'
                : 'bg-white/[0.06] border border-white/10 text-neutral-300 hover:text-white'
            }`}
          >
            <MousePointer className="w-3.5 h-3.5" />
            <span>Tap {tapToClick ? 'ON' : 'OFF'}</span>
          </button>

          {/* Selector de tipo de clic */}
          <div
            role="group"
            aria-label="Tipo de clic"
            className="flex items-center bg-white/[0.06] rounded-2xl border border-white/10 p-0.5"
          >
            {CLICK_TYPES.map((ct) => (
              <button
                key={ct.id}
                type="button"
                onClick={() => setClickType(ct.id)}
                className={`min-h-[40px] px-2.5 rounded-xl text-xs font-semibold transition ${
                  clickType === ct.id
                    ? 'bg-[#aa8bfb]/25 text-[#aa8bfb]'
                    : 'text-neutral-300 hover:text-white font-normal'
                }`}
              >
                {ct.label}
              </button>
            ))}
          </div>

          {statusMessage && (
            <span className="text-xs font-mono text-[#80b8ff] bg-[#80b8ff]/10 border border-[#80b8ff]/30 px-2.5 py-1.5 rounded-2xl">
              {statusMessage}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refrescar captura"
              title="Refrescar captura"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl bg-white/[0.06] border border-white/10 text-neutral-300 hover:text-white hover:bg-white/15 transition active:scale-95"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          )}

          <div className="flex items-center bg-white/[0.06] rounded-2xl border border-white/10 p-0.5">
            <button
              type="button"
              onClick={() => setZoomLevel((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
              aria-label="Alejar pantalla"
              title="Alejar"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-neutral-300 hover:text-white"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="text-xs font-mono px-2 text-[#80b8ff]">
              {Math.round(zoomLevel * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoomLevel((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
              aria-label="Acercar pantalla"
              title="Acercar"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-neutral-300 hover:text-white"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar visor de pantalla"
            title="Cerrar"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl bg-white/[0.06] border border-white/10 text-neutral-300 hover:text-white hover:bg-rose-500/30 transition active:scale-95"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Área interactiva del visor con scroll real por ancho */}
      <div className="relative flex-1 overflow-auto p-2 bg-[#0b0c10]">
        <div
          className="relative mx-auto"
          style={{ width: `${zoomLevel * 100}%`, maxWidth: 'none' }}
        >
          <img
            ref={imgRef}
            src={imageUrl}
            alt="Pantalla completa interactiva"
            onClick={handleImageClick}
            className={`w-full h-auto object-contain rounded-2xl ${
              tapToClick ? 'cursor-crosshair active:brightness-95' : 'cursor-default'
            }`}
          />

          {/* Onda expansiva de clic táctil */}
          {clickRipple && (
            <div
              className="absolute pointer-events-none w-8 h-8 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#aa8bfb] bg-[#aa8bfb]/30 animate-ping"
              style={{ left: clickRipple.x, top: clickRipple.y }}
            />
          )}
        </div>
      </div>

      {/* Indicador de ayuda inferior */}
      <div className="px-4 py-2 bg-[#0b0c10]/90 border-t border-white/10 text-center">
        <p className="text-xs font-normal text-neutral-400">
          {tapToClick
            ? 'Toca cualquier parte de la imagen para hacer clic en tu Mac. Se refrescará automáticamente.'
            : 'Modo navegación. Activa "Tap ON" arriba para interactuar.'}
        </p>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}
