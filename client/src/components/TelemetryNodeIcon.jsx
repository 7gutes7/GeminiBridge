// client/src/components/TelemetryNodeIcon.jsx
import React from 'react';

export function TelemetryNodeIcon({ active = false, size = 24, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={`${active ? 'motion-safe:animate-pulse' : ''} ${className}`.trim()}
    >
      {/* 3 enlaces neuronales entre los 3 nodos */}
      <line
        x1="14"
        y1="5.5"
        x2="6"
        y2="20.5"
        stroke="#aa8bfb"
        strokeOpacity={active ? '0.9' : '0.55'}
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <line
        x1="14"
        y1="5.5"
        x2="22"
        y2="20.5"
        stroke="#80b8ff"
        strokeOpacity={active ? '0.9' : '0.55'}
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <line
        x1="6"
        y1="20.5"
        x2="22"
        y2="20.5"
        stroke="#d9b963"
        strokeOpacity={active ? '0.9' : '0.5'}
        strokeWidth="1.4"
        strokeLinecap="round"
      />

      {/* 3 nodos conectados */}
      <circle cx="14" cy="5.5" r="3" fill="#aa8bfb" />
      <circle cx="6" cy="20.5" r="2.7" fill="#80b8ff" />
      <circle cx="22" cy="20.5" r="2.7" fill="#d9b963" />
    </svg>
  );
}
