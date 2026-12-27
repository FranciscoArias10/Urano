import React, { useEffect } from 'react';
import { Mic, X } from 'lucide-react';
import { useT } from '../../stores/localeStore';
import { useMicrophoneStore } from '../../services/microphone';

/** Asks for the microphone the first time the user records (see `ensureMicrophoneAccess`). */
export const MicrophoneModal: React.FC = () => {
  const t = useT();
  const answer = useMicrophoneStore((s) => s.answer);

  useEffect(() => {
    if (!answer) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      answer(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [answer]);

  if (!answer) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[var(--background-modifier-cover)] backdrop-blur-[1px]"
      onClick={() => answer(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-microphone-title"
        onClick={(e) => e.stopPropagation()}
        className="relative w-[440px] max-w-[92vw] bg-urano-bg border border-urano-border rounded-[8px] p-6 text-urano-text shadow-[0_20px_25px_-5px_rgba(0,0,0,0.7),0_10px_10px_-5px_rgba(0,0,0,0.5)] select-none animate-in fade-in zoom-in-95 duration-100"
      >
        <button
          onClick={() => answer(false)}
          title={t('microphone.close')}
          aria-label={t('microphone.close')}
          className="absolute top-4 right-4 p-1 text-urano-muted hover:text-urano-text hover:bg-urano-hover rounded transition-colors outline-none cursor-pointer"
        >
          <X size={16} />
        </button>
        <h2
          id="modal-microphone-title"
          className="flex items-center gap-2 text-[17px] font-semibold text-urano-text tracking-tight mb-2.5 pr-6"
        >
          <Mic size={18} className="text-[var(--interactive-accent)]" />
          {t('microphone.title')}
        </h2>
        <div className="space-y-2 text-sm leading-relaxed">
          <p className="text-urano-text">{t('microphone.reason')}</p>
          <p className="text-urano-muted">{t('microphone.hint')}</p>
        </div>
        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            autoFocus
            onClick={() => answer(true)}
            className="px-3.5 py-1.5 bg-[var(--interactive-accent)] hover:bg-[var(--interactive-accent-hover)] text-white text-xs font-medium rounded transition-colors shadow-sm outline-none cursor-pointer focus-visible:ring-2 focus-visible:ring-[var(--interactive-accent)]"
          >
            {t('microphone.allow')}
          </button>
          <button
            onClick={() => answer(false)}
            className="px-3.5 py-1.5 bg-[var(--interactive-normal)] hover:bg-[var(--interactive-hover)] text-urano-text border border-urano-border text-xs font-medium rounded transition-colors outline-none cursor-pointer focus-visible:ring-2 focus-visible:ring-[var(--background-modifier-border-focus)]"
          >
            {t('microphone.notNow')}
          </button>
        </div>
      </div>
    </div>
  );
};
