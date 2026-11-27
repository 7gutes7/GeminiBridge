// client/src/components/QuickActionsBar.jsx
import React from 'react';
import { Camera, LayoutGrid, Terminal, Folder, CornerDownLeft, XCircle, Save, Lock, FileText } from 'lucide-react';

export function QuickActionsBar({ onAction, onOpenApps, disabled }) {
  const actions = [
    {
      id: 'capture',
      label: 'Captura',
      icon: Camera,
      tool: 'tomar_captura',
      args: {},
      color: 'text-blue-400'
    },
    {
      id: 'apps',
      label: 'Apps',
      icon: LayoutGrid,
      onClick: onOpenApps,
      color: 'text-indigo-400'
    },
    {
      id: 'antigravity',
      label: 'Antigravity',
      icon: Terminal,
      tool: 'abrir_app_bundle',
      args: { bundleId: 'com.google.antigravity-ide' },
      color: 'text-purple-400'
    },
    {
      id: 'read-antigravity',
      label: 'Leer Antigravity',
      ariaLabel: 'Leer respuesta de Antigravity',
      icon: FileText,
      tool: 'leer_respuesta_antigravity',
      args: {},
      color: 'text-violet-400'
    },
    {
      id: 'finder',
      label: 'Finder',
      icon: Folder,
      tool: 'abrir_app_bundle',
      args: { bundleId: 'com.apple.finder' },
      color: 'text-amber-400'
    },
    {
      id: 'enter',
      label: 'Enter',
      icon: CornerDownLeft,
      tool: 'atajo_teclado',
      args: { tecla: 'return' },
      color: 'text-emerald-400'
    },
    {
      id: 'escape',
      label: 'Esc',
      icon: XCircle,
      tool: 'atajo_teclado',
      args: { tecla: 'escape' },
      color: 'text-neutral-400'
    },
    {
      id: 'save',
      label: '⌘S Guardar',
      icon: Save,
      tool: 'atajo_teclado',
      args: { tecla: 's', modificadores: ['command'] },
      color: 'text-cyan-400'
    },
    {
      id: 'lock',
      label: 'Bloquear',
      icon: Lock,
      tool: 'bloquear_mac',
      args: {},
      color: 'text-rose-400'
    }
  ];

  return (
    <div className="w-full overflow-x-auto no-scrollbar py-2 px-3 border-t border-white/5 bg-black/40 backdrop-blur-md">
      <div className="flex items-center gap-2 min-w-max">
        {actions.map((act) => {
          const IconComponent = act.icon;
          return (
            <button
              key={act.id}
              type="button"
              onClick={() => {
                if (act.onClick) {
                  act.onClick();
                } else if (onAction) {
                  onAction(act.tool, act.args);
                }
              }}
              disabled={disabled}
              aria-label={act.ariaLabel || act.label}
              className="glass-pill flex items-center gap-1.5 px-3 py-2.5 min-h-[44px] rounded-xl text-xs font-medium text-neutral-200 active:scale-95 disabled:opacity-40 transition-all shadow-sm"
            >
              <IconComponent className={`w-3.5 h-3.5 ${act.color}`} />
              <span>{act.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
