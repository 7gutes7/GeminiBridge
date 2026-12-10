// client/src/components/NeuralCanvas.jsx
import React, { useEffect, useRef } from 'react';

const NODE_COLORS = ['#aa8bfb', '#80b8ff', '#d9b963'];

export function NeuralCanvas({ active = false }) {
  const canvasRef = useRef(null);
  const activeRef = useRef(active);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const createNodes = (w, h) => {
      const count = w >= 768 ? 50 : 28;
      const list = [];
      for (let i = 0; i < count; i++) {
        const speedBase = w >= 768 ? 0.22 : 0.16;
        const angle = (i * 2.39996) % (Math.PI * 2);
        list.push({
          x: Math.random() * w,
          y: Math.random() * h,
          vx: Math.cos(angle) * speedBase * (0.5 + Math.random() * 0.6),
          vy: Math.sin(angle) * speedBase * (0.5 + Math.random() * 0.6),
          r: i % 7 === 0 ? 2.2 : 1.4 + Math.random() * 0.9,
          color: i % 9 === 0 ? NODE_COLORS[2] : i % 3 === 0 ? NODE_COLORS[1] : NODE_COLORS[0]
        });
      }
      return list;
    };

    let nodes = createNodes(width, height);
    const pulses = [];

    const resize = () => {
      const nextW = window.innerWidth;
      const nextH = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(nextW * dpr);
      canvas.height = Math.floor(nextH * dpr);
      canvas.style.width = `${nextW}px`;
      canvas.style.height = `${nextH}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (Math.abs(nextW - width) > 120) {
        nodes = createNodes(nextW, nextH);
        pulses.length = 0;
      }
      width = nextW;
      height = nextH;
    };

    resize();
    window.addEventListener('resize', resize);

    let rafId = null;
    let lastTime = performance.now();

    const drawFrame = (now) => {
      const dt = Math.min(40, now - lastTime) / 16.67;
      lastTime = now;

      const isActive = activeRef.current;
      const maxDist = width >= 768 ? 148 : 112;
      const maxDistSq = maxDist * maxDist;
      const speedMult = isActive ? 2.1 : 1.0;

      ctx.clearRect(0, 0, width, height);

      // Actualizar posiciones si el usuario permite movimiento
      if (!reducedMotion) {
        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];
          n.x += n.vx * speedMult * dt;
          n.y += n.vy * speedMult * dt;

          if (n.x < 12) {
            n.x = 12;
            n.vx = Math.abs(n.vx);
          } else if (n.x > width - 12) {
            n.x = width - 12;
            n.vx = -Math.abs(n.vx);
          }
          if (n.y < 12) {
            n.y = 12;
            n.vy = Math.abs(n.vy);
          } else if (n.y > height - 12) {
            n.y = height - 12;
            n.vy = -Math.abs(n.vy);
          }
        }
      }

      // Dibujar sinapsis y recolectar enlaces elegibles para pulsos
      const edges = [];
      ctx.lineWidth = 0.75;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distSq = dx * dx + dy * dy;
          if (distSq > maxDistSq) continue;

          const ratio = 1 - Math.sqrt(distSq) / maxDist;
          const baseAlpha = isActive ? 0.26 : 0.14;
          const alpha = (ratio * baseAlpha).toFixed(3);
          ctx.strokeStyle =
            (i + j) % 3 === 0
              ? `rgba(128, 184, 255, ${alpha})`
              : `rgba(170, 139, 251, ${alpha})`;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();

          if (ratio > 0.35) {
            edges.push([i, j]);
          }
        }
      }

      // Pulsos sinápticos (dorado y morado)
      if (!reducedMotion && edges.length > 0) {
        const targetPulses = isActive ? 14 : 4;
        while (pulses.length < targetPulses) {
          const edge = edges[Math.floor(Math.random() * edges.length)];
          pulses.push({
            from: edge[0],
            to: edge[1],
            t: Math.random() * 0.2,
            speed: (isActive ? 0.028 : 0.012) + Math.random() * 0.012,
            gold: Math.random() < (isActive ? 0.65 : 0.4)
          });
        }

        for (let p = pulses.length - 1; p >= 0; p--) {
          const pulse = pulses[p];
          pulse.t += pulse.speed * dt;
          if (pulse.t >= 1 || !nodes[pulse.from] || !nodes[pulse.to]) {
            pulses.splice(p, 1);
            continue;
          }
          const a = nodes[pulse.from];
          const b = nodes[pulse.to];
          const px = a.x + (b.x - a.x) * pulse.t;
          const py = a.y + (b.y - a.y) * pulse.t;

          ctx.fillStyle = pulse.gold
            ? 'rgba(217, 185, 99, 0.85)'
            : 'rgba(170, 139, 251, 0.85)';
          ctx.beginPath();
          ctx.arc(px, py, isActive ? 2.1 : 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Dibujar nodos neuronales
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        ctx.globalAlpha = isActive ? 0.72 : 0.45;
        ctx.fillStyle = n.color;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (!reducedMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    if (reducedMotion) {
      drawFrame(performance.now());
    } else {
      rafId = requestAnimationFrame(drawFrame);
    }

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none z-0"
    />
  );
}
