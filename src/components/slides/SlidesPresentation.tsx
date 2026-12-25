import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useT } from '../../stores/localeStore';
import { parseDocumentFrontmatter, ReadingView } from '../editor/ReadingView';
import { splitSlides } from './slideUtils';

interface SlidesPresentationProps {
  content: string;
  title: string;
  onClose: () => void;
  onWikilinkClick: (target: string) => void;
}

/** Puts the window in full screen while mounted and restores the previous state afterwards. */
function useFullscreenWhileMounted(): void {
  useEffect(() => {
    let cancelled = false;
    let restore: (() => void) | null = null;
    import('@tauri-apps/api/window')
      .then(async ({ getCurrentWindow }) => {
        const win = getCurrentWindow();
        if (cancelled || (await win.isFullscreen())) return;
        if (cancelled) return;
        restore = () => void win.setFullscreen(false).catch(() => {});
        await win.setFullscreen(true);
      })
      .catch(() => {}); // plain browser: the overlay still covers the whole page
    return () => {
      cancelled = true;
      restore?.();
    };
  }, []);
}

/** Core plugin "Slides": full screen presentation of a note whose slides are separated by `---`. */
export const SlidesPresentation: React.FC<SlidesPresentationProps> = ({
  content,
  title,
  onClose,
  onWikilinkClick,
}) => {
  const t = useT();
  const slides = useMemo(() => splitSlides(parseDocumentFrontmatter(content).body), [content]);
  const [index, setIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const last = slides.length - 1;
  useFullscreenWhileMounted();

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    rootRef.current?.focus();
    return () => previousFocus?.focus?.();
  }, []);

  useEffect(() => {
    // Capture phase: neither the editor nor the global hotkeys may react while presenting
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      switch (e.key) {
        case 'Escape':
          onClose();
          break;
        case 'ArrowRight':
        case 'ArrowDown':
        case 'PageDown':
        case 'Enter':
        case ' ':
          setIndex((i) => Math.min(last, i + 1));
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
        case 'PageUp':
        case 'Backspace':
          setIndex((i) => Math.max(0, i - 1));
          break;
        case 'Home':
          setIndex(0);
          break;
        case 'End':
          setIndex(last);
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [last, onClose]);

  const buttonClass =
    'p-2 rounded-lg text-urano-muted hover:text-urano-text hover:bg-[var(--interactive-hover)] disabled:opacity-30 disabled:pointer-events-none transition-colors';

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="urano-slides fixed inset-0 z-[300] bg-urano-bg text-urano-text outline-none"
    >
      <div key={index} className="urano-slide h-full w-full animate-fadeIn">
        <ReadingView
          content={slides[index]}
          title={title}
          showInlineTitle={false}
          readableLineLength={false}
          strictLineBreaks={false}
          showIndentationGuides={false}
          propertiesInDocument="hidden"
          onWikilinkClick={onWikilinkClick}
        />
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label={t('slides.exit')}
        title={`${t('slides.exit')} (Esc)`}
        className={`${buttonClass} absolute top-4 right-4`}
      >
        <X size={20} />
      </button>
      <div className="absolute bottom-4 right-4 flex items-center gap-1 select-none">
        <button
          type="button"
          onClick={() => setIndex(index - 1)}
          disabled={index === 0}
          aria-label={t('slides.previous')}
          title={t('slides.previous')}
          className={buttonClass}
        >
          <ChevronLeft size={20} />
        </button>
        <span className="text-xs text-urano-muted tabular-nums px-1">
          {index + 1} / {slides.length}
        </span>
        <button
          type="button"
          onClick={() => setIndex(index + 1)}
          disabled={index === last}
          aria-label={t('slides.next')}
          title={t('slides.next')}
          className={buttonClass}
        >
          <ChevronRight size={20} />
        </button>
      </div>
      <div
        className="absolute bottom-0 left-0 h-[3px] bg-orange-500 transition-[width]"
        style={{ width: `${((index + 1) / slides.length) * 100}%` }}
      />
    </div>
  );
};
