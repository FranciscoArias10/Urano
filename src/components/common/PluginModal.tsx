import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useT } from '../../stores/localeStore';

interface PluginModalProps {
  title: string;
  icon: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}

/** Centred dialog shared by the core plugins (closes with Escape or by clicking outside). */
export const PluginModal: React.FC<PluginModalProps> = ({ title, icon, onClose, children }) => {
  const t = useT();
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 bg-[var(--background-modifier-cover)] backdrop-blur-[2px] flex items-start justify-center pt-[12vh] z-50 select-none animate-fadeIn"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-[560px] max-w-[94vw] max-h-[76vh] bg-urano-bg border border-urano-border rounded-xl shadow-2xl shadow-black/60 overflow-hidden flex flex-col text-urano-text"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-urano-border bg-urano-sidebar shrink-0">
          <span className="text-orange-500 shrink-0">{icon}</span>
          <h2 className="flex-1 text-sm font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="p-1 rounded text-urano-muted hover:text-urano-text hover:bg-[var(--interactive-hover)]"
          >
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

export const primaryButtonClass =
  'px-3 py-1.5 rounded-md text-xs font-medium bg-orange-600 text-white hover:bg-orange-500 disabled:opacity-40 disabled:pointer-events-none transition-colors';
export const secondaryButtonClass =
  'px-3 py-1.5 rounded-md text-xs font-medium border border-urano-border text-urano-text hover:bg-[var(--interactive-hover)] disabled:opacity-40 disabled:pointer-events-none transition-colors';
