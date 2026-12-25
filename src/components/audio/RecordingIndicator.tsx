import React, { useEffect, useState } from 'react';
import { Square } from 'lucide-react';
import { useT } from '../../stores/localeStore';
import { stopRecording, useAudioRecorderStore } from '../../services/audioRecorder';

/** Floating pill with the elapsed time and the stop button while the microphone is being recorded. */
export const RecordingIndicator: React.FC = () => {
  const t = useT();
  const { status, startedAt } = useAudioRecorderStore();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (status !== 'recording') return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [status]);

  if (status !== 'recording' && status !== 'saving') return null;
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <div
      role="status"
      className="fixed bottom-10 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 pl-4 pr-2 py-1.5 rounded-full border border-urano-border bg-urano-sidebar text-urano-text text-xs shadow-xl select-none"
    >
      <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
      <span className="tabular-nums">
        {status === 'saving' ? t('audioRecorder.saving') : `${t('audioRecorder.recording')} ${time}`}
      </span>
      <button
        type="button"
        disabled={status === 'saving'}
        onClick={() => void stopRecording()}
        title={t('audioRecorder.stop')}
        aria-label={t('audioRecorder.stop')}
        className="p-1.5 rounded-full text-red-400 hover:bg-[var(--interactive-hover)] disabled:opacity-40"
      >
        <Square size={13} className="fill-current" />
      </button>
    </div>
  );
};
