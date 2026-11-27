// client/src/components/ScreenViewer.jsx
import React, { useState, useRef } from 'react';
import { Maximize2, X, MousePointer, RefreshCw, ZoomIn, ZoomOut } from 'lucide-react';

export function ScreenViewer({
  imageUrl,
  screenSize = { width: 1440, height: 900 },
  pin,
  onTapClick,
  onRefresh,
  inline = false
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [tapToClick, setTapToClick] = useState(true);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [clickRipple, setClickRipple] = useState(null);
  const [statusMessage, setStatusMessage] = useState(null);
  const imgRef = useRef(null);

  if (!imageUrl) return null;

  // Asegurar que la URL incluya el PIN para autorización
  const authenticatedUrl = imageUrl.includes('pin=')
    ? imageUrl
    : `${imageUrl}${imageUrl.includes('?') ? '&' : '?'}pin=${encodeURIComponent(pin || '')}`;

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

    const macW = screenSize.width || 1440;
    const macH = screenSize.height || 900;

    const targetX = Math.round((clickX / renderW) * macW);
    const targetY = Math.round((clickY / renderH) * macH);

    // Efecto visual de onda táctil
    setClickRipple({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    setTimeout(() => setClickRipple(null), 600);

    setStatusMessage(`Clic en (${targetX}, ${targetY})`);
    setTimeout(() => setStatusMessage(null), 2500);

    if (onTapClick) {
      onTapClick(targetX, targetY);
    }
  };

  // Renderizado en línea en el chat
  if (inline) {
    return (
      <div className="relative mt-2.5 rounded-2xl overflow-hidden glass-card group border border-white/10 shadow-lg">
        <img
          src={authenticatedUrl}
          alt="Captura de Mac"
          className="w-full h-auto max-h-56 object-cover cursor-pointer transition-transform duration-300 group-hover:scale-[1.01]"
          onClick={() => setIsOpen(true)}
          loading="lazy"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-between p-3 pointer-events-none">
          <span className="text-xs font-mono text-neutral-300 bg-black/60 px-2 py-1 rounded-lg backdrop-blur-md">
            {screenSize.width}x{screenSize.height}
          </span>
          <button
            onClick={() => setIsOpen(true)}
            className="pointer-events-auto p-2 rounded-xl bg-white/10 backdrop-blur-md text-white hover:bg-white/20 transition active:scale-95"
            title="Expandir pantalla completa"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>

        {isOpen && (
          <FullScreenModal
            authenticatedUrl={authenticatedUrl}
            screenSize={screenSize}
            tapToClick={tapToClick}
            setTapToClick={setTapToClick}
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
        onClick={() => setIsOpen(true)}
        className="glass-pill flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-300 rounded-xl"
      >
        <Maximize2 className="w-3.5 h-3.5 text-blue-400" />
        <span>Ver Pantalla</span>
      </button>

      {isOpen && (
        <FullScreenModal
          authenticatedUrl={authenticatedUrl}
          screenSize={screenSize}
          tapToClick={tapToClick}
          setTapToClick={setTapToClick}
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
  authenticatedUrl,
  screenSize,
  tapToClick,
  setTapToClick,
  zoomLevel,
  setZoomLevel,
  clickRipple,
  statusMessage,
  imgRef,
  handleImageClick,
  onClose,
  onRefresh
}) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/95 backdrop-blur-2xl select-none animate-fadeIn">
      {/* Barra superior con controles */}
      <div className="flex items-center justify-between px-4 py-3 bg-neutral-900/80 border-b border-white/10 z-10">
        <div className="flex items-center gap-2">
          {/* Toggle Tap-to-Click */}
          <button
            onClick={() => setTapToClick(!tapToClick)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
              tapToClick
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30'
                : 'bg-white/10 text-neutral-400 hover:text-white'
            }`}
          >
            <MousePointer className="w-3.5 h-3.5" />
            <span>Tap-to-Click {tapToClick ? 'ACTIVO' : 'OFF'}</span>
          </button>

          {/* Estado momentáneo */}
          {statusMessage && (
            <span className="text-[11px] font-mono text-emerald-400 bg-emerald-950/70 border border-emerald-800 px-2 py-1 rounded-lg animate-pulse">
              {statusMessage}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {onRefresh && (
            <button
              onClick={onRefresh}
              className="p-2 rounded-xl bg-white/10 text-neutral-300 hover:text-white hover:bg-white/20 transition active:scale-95"
              title="Refrescar captura"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          )}

          <div className="flex items-center bg-white/5 rounded-xl border border-white/10 p-0.5">
            <button
              onClick={() => setZoomLevel((z) => Math.max(0.75, z - 0.25))}
              className="p-1.5 text-neutral-400 hover:text-white"
              title="Alejar"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[10px] font-mono px-1.5 text-neutral-300">
              {Math.round(zoomLevel * 100)}%
            </span>
            <button
              onClick={() => setZoomLevel((z) => Math.min(2.5, z + 0.25))}
              className="p-1.5 text-neutral-400 hover:text-white"
              title="Acercar"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 text-neutral-300 hover:text-white hover:bg-rose-500/30 transition active:scale-95 ml-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Área interactiva del visor */}
      <div className="relative flex-1 overflow-auto flex items-center justify-center p-2 bg-[#050507]">
        <div
          className="relative inline-block"
          style={{ transform: `scale(${zoomLevel})`, transformOrigin: 'center center' }}
        >
          <img
            ref={imgRef}
            src={authenticatedUrl}
            alt="Pantalla completa interactiva"
            onClick={handleImageClick}
            className={`max-w-[95vw] max-h-[82vh] object-contain rounded-lg shadow-2xl transition-all ${
              tapToClick ? 'cursor-crosshair active:brightness-95' : 'cursor-default'
            }`}
          />

          {/* Onda expansiva de clic táctil */}
          {clickRipple && (
            <div
              className="absolute pointer-events-none w-8 h-8 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-blue-400 bg-blue-500/30 animate-ping"
              style={{ left: clickRipple.x, top: clickRipple.y }}
            />
          )}
        </div>
      </div>

      {/* Indicador de ayuda inferior */}
      <div className="px-4 py-2 bg-neutral-900/90 border-t border-white/5 text-center">
        <p className="text-[11px] text-neutral-400">
          {tapToClick
            ? '💡 Toca cualquier parte de la imagen para hacer clic en tu Mac. Se refrescará automáticamente.'
            : 'Modo navegación. Activa "Tap-to-Click" arriba para interactuar.'}
        </p>
      </div>
    </div>
  );
}
