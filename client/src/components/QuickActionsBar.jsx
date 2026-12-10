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
      color: 'text-[#80b8ff]'
    },
    {
      id: 'apps',
      label: 'Apps',
      icon: LayoutGrid,
      onClick: onOpenApps,
      color: 'text-neutral-300'
    },
    {
      id: 'antigravity',
      label: 'Antigravity',
      icon: Terminal,
      tool: 'abrir_app_bundle',
      args: { bundleId: 'com.google.antigravity-ide' },
      color: 'text-[#d9b963]'
    },
    {
      id: 'read-antigravity',
      label: 'Leer Antigravity',
      ariaLabel: 'Leer respuesta de Antigravity',
      icon: FileText,
      tool: 'leer_respuesta_antigravity',
      args: {},
      color: 'text-[#80b8ff]'
    },
    {
      id: 'finder',
      label: 'Finder',
      icon: Folder,
      tool: 'abrir_app_bundle',
      args: { bundleId: 'com.apple.finder' },
      color: 'text-neutral-300'
    },
    {
      id: 'enter',
      label: 'Enter',
      icon: CornerDownLeft,
      tool: 'atajo_teclado',
      args: { tecla: 'return' },
      color: 'text-neutral-300'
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
      color: 'text-neutral-300'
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
    <div className="shrink-0 w-full overflow-x-auto no-scrollbar py-2 px-4 border-t border-white/10 bg-[#0b0c10]/80 backdrop-blur-[18px] select-none">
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
              className="glass-pill flex items-center gap-2 px-3 py-2 min-h-[44px] rounded-2xl text-xs font-semibold text-neutral-200 active:scale-95 disabled:opacity-40 transition-all"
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
