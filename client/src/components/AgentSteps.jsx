// client/src/components/AgentSteps.jsx
import React, { useState, useEffect } from 'react';
import {
  Brain,
  Play,
  Shield,
  ShieldAlert,
  CheckCircle2,
  AlertCircle,
  Camera,
  Square,
  ChevronDown,
  ChevronRight
} from 'lucide-react';

const STEP_META = {
  thinking: { icon: Brain, color: 'text-purple-400' },
  action: { icon: Play, color: 'text-blue-400' },
  policy: { icon: Shield, color: 'text-cyan-400' },
  confirm: { icon: ShieldAlert, color: 'text-amber-400' },
  result: { icon: CheckCircle2, color: 'text-emerald-400' },
  verify: { icon: CheckCircle2, color: 'text-indigo-400' },
  screenshot: { icon: Camera, color: 'text-sky-400' },
  stopped: { icon: Square, color: 'text-rose-400' },
  error: { icon: AlertCircle, color: 'text-rose-400' }
};

export function AgentSteps({ steps = [], isRunning = false }) {
  const [expanded, setExpanded] = useState(isRunning);

  useEffect(() => {
    if (isRunning) {
      setExpanded(true);
    } else if (steps.length > 0) {
      setExpanded(false);
    }
  }, [isRunning, steps.length]);

  if (!Array.isArray(steps) || steps.length === 0) {
    return null;
  }

  return (
    <div className="mt-2.5 pt-2 border-t border-white/10">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="min-h-[44px] flex items-center gap-1.5 text-xs font-mono text-neutral-300 hover:text-white transition"
      >
        {expanded ? (
          <ChevronDown className="w-3.5 h-3.5 text-purple-300" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-purple-300" />
        )}
        <span>
          {isRunning
            ? `Ejecutando (${steps.length} ${steps.length === 1 ? 'paso' : 'pasos'})…`
            : `${steps.length} ${steps.length === 1 ? 'paso del agente' : 'pasos del agente'}`}
        </span>
      </button>

      {expanded && (
        <div className="mt-1.5 space-y-1.5">
          {steps.map((step, idx) => {
            const meta = STEP_META[step.type] || STEP_META.thinking;
            const Icon =
              step.type === 'result' && step.ok === false ? AlertCircle : meta.icon;
            const iconColor =
              step.type === 'result' && step.ok === false
                ? 'text-amber-400'
                : step.type === 'verify' && step.cumplido === false
                  ? 'text-amber-400'
                  : meta.color;

            return (
              <div
                key={idx}
                className="flex flex-col gap-1.5 p-2 rounded-xl bg-black/40 border border-white/5 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${iconColor}`} />
                  <span className="truncate text-neutral-200">{step.text || step.type}</span>
                </div>
                {step.image && (
                  <img
                    src={step.image}
                    alt="Miniatura del paso"
                    loading="lazy"
                    className="w-full max-h-24 object-contain bg-black rounded-lg border border-white/10"
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
