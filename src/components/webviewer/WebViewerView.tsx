import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink, Globe, RotateCw } from 'lucide-react';
import { listen } from '@tauri-apps/api/event';
import { useT } from '../../stores/localeStore';
import { openExternalUrl } from '../../editor/liveMarkdown';
import {
  isWebViewerSupported,
  resolveAddress,
  WEB_VIEWER_NATIVE_EVENT,
  webViewerCall,
  type WebViewerNativeEvent,
} from '../../services/webViewer';

interface WebViewerViewProps {
  tabId: string;
  url: string;
  enabled: boolean;
  onUrlChange: (tabId: string, url: string) => void;
}

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The native page is drawn above the HTML, so it must hide while a menu or dialog covers it. */
function isCovered(host: HTMLElement, rect: DOMRect): boolean {
  for (const popup of document.querySelectorAll('.menu, [role="dialog"], [role="menu"], .prompt')) {
    const r = popup.getBoundingClientRect();
    if (
      r.width > 0 &&
      r.left < rect.right &&
      r.right > rect.left &&
      r.top < rect.bottom &&
      r.bottom > rect.top
    ) {
      return true;
    }
  }
  for (const fx of [0.05, 0.35, 0.65, 0.95]) {
    for (const fy of [0.05, 0.35, 0.65, 0.95]) {
      const top = document.elementFromPoint(rect.left + rect.width * fx, rect.top + rect.height * fy);
      if (top && !host.contains(top) && !top.closest('.notice-container')) return true;
    }
  }
  return false;
}

/** Core plugin "Web viewer": address bar plus the area where the native page is placed. */
export const WebViewerView: React.FC<WebViewerViewProps> = ({
  tabId,
  url,
  enabled,
  onUrlChange,
}) => {
  const t = useT();
  const hostRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef(url);
  urlRef.current = url;
  const openedRef = useRef(false);
  const [address, setAddress] = useState(url);
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState({ back: false, forward: false });
  const [error, setError] = useState('');
  const available = enabled && isWebViewerSupported();
  const hasUrl = Boolean(url);

  // Follow the page address, except while the user is typing another one
  useEffect(() => {
    if (document.activeElement !== inputRef.current) setAddress(url);
  }, [url]);

  useEffect(() => {
    if (!url) inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshState = useCallback(async () => {
    if (!openedRef.current) return;
    try {
      const [current, back, forward] = await webViewerCall<[string, boolean, boolean]>('state', {
        id: tabId,
      });
      if (!openedRef.current) return;
      setHistory((h) => (h.back === back && h.forward === forward ? h : { back, forward }));
      if (/^https?:/i.test(current) && current !== urlRef.current) onUrlChange(tabId, current);
    } catch {
      // the view was closed meanwhile
    }
  }, [tabId, onUrlChange]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    listen<WebViewerNativeEvent>(WEB_VIEWER_NATIVE_EVENT, ({ payload }) => {
      if (payload.id !== tabId) return;
      if (payload.kind === 'loading') setLoading(true);
      if (payload.kind === 'loaded') setLoading(false);
      if (payload.kind !== 'new-tab') void refreshState();
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [tabId, refreshState]);

  // Create (or show again) the native page, and keep it exactly over its area
  useEffect(() => {
    const host = hostRef.current;
    if (!available || !hasUrl || !host) return;
    let last: Bounds | null = null;
    let visible = true;
    let failed = false;

    const sync = () => {
      const rect = host.getBoundingClientRect();
      if (failed || rect.width < 1 || rect.height < 1) return;
      const scale = window.devicePixelRatio || 1;
      const bounds: Bounds = {
        x: rect.left * scale,
        y: rect.top * scale,
        width: rect.width * scale,
        height: rect.height * scale,
      };
      if (!last) {
        last = bounds;
        webViewerCall('open', { id: tabId, url: urlRef.current, bounds })
          .then(() => {
            openedRef.current = true;
            void refreshState();
          })
          .catch((err) => {
            failed = true;
            setError(String(err));
          });
        return;
      }
      const prev = last;
      if ((Object.keys(bounds) as (keyof Bounds)[]).some((k) => Math.abs(bounds[k] - prev[k]) > 0.5)) {
        last = bounds;
        void webViewerCall('set_bounds', { id: tabId, bounds }).catch(() => {});
      }
      const shouldShow = !isCovered(host, rect);
      if (shouldShow !== visible) {
        visible = shouldShow;
        void webViewerCall('set_visible', { id: tabId, visible }).catch(() => {});
      }
    };

    setError('');
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(host);
    const layoutTimer = window.setInterval(sync, 100);
    const stateTimer = window.setInterval(() => void refreshState(), 1000);
    return () => {
      observer.disconnect();
      window.clearInterval(layoutTimer);
      window.clearInterval(stateTimer);
      openedRef.current = false;
      void webViewerCall('set_visible', { id: tabId, visible: false }).catch(() => {});
    };
  }, [tabId, available, hasUrl, refreshState]);

  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const target = resolveAddress(address);
    if (!target) return;
    setAddress(target);
    inputRef.current?.blur();
    if (openedRef.current) void webViewerCall('navigate', { id: tabId, url: target }).catch(() => {});
    onUrlChange(tabId, target);
  };
  const act = (action: 'back' | 'forward' | 'reload') =>
    void webViewerCall('action', { id: tabId, action }).then(refreshState, () => {});

  const buttonClass = 'clickable-icon p-1 rounded disabled:opacity-30 disabled:pointer-events-none';
  const message = !isWebViewerSupported()
    ? t('webviewer.unsupported')
    : !enabled
    ? t('webviewer.disabled')
    : error
    ? t('webviewer.failed', { error })
    : hasUrl
    ? ''
    : t('webviewer.empty');

  return (
    <div className="h-full w-full flex flex-col bg-urano-bg">
      <form
        onSubmit={go}
        className="h-10 shrink-0 flex items-center gap-1 px-2 border-b border-urano-border"
      >
        <button type="button" disabled={!available || !history.back} onClick={() => act('back')} title={t('webviewer.back')} aria-label={t('webviewer.back')} className={buttonClass}>
          <ArrowLeft size={16} />
        </button>
        <button type="button" disabled={!available || !history.forward} onClick={() => act('forward')} title={t('webviewer.forward')} aria-label={t('webviewer.forward')} className={buttonClass}>
          <ArrowRight size={16} />
        </button>
        <button type="button" disabled={!available || !hasUrl} onClick={() => act('reload')} title={t('webviewer.reload')} aria-label={t('webviewer.reload')} className={buttonClass}>
          <RotateCw size={15} className={loading && hasUrl ? 'animate-spin' : ''} />
        </button>
        <input
          ref={inputRef}
          type="text"
          value={address}
          disabled={!available}
          spellCheck={false}
          onChange={(e) => setAddress(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={() => setAddress((a) => (a.trim() ? a : url))}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setAddress(url);
              e.currentTarget.blur();
            }
          }}
          placeholder={t('webviewer.addressPlaceholder')}
          aria-label={t('webviewer.addressPlaceholder')}
          className="flex-1 min-w-0 mx-1 px-3 py-1 rounded-md border border-urano-border bg-urano-sidebar text-xs text-urano-text outline-none focus:border-orange-500 placeholder:text-urano-faint"
        />
        <button type="button" disabled={!hasUrl} onClick={() => openExternalUrl(url)} title={t('webviewer.openInBrowser')} aria-label={t('webviewer.openInBrowser')} className={buttonClass}>
          <ExternalLink size={15} />
        </button>
      </form>
      <div ref={hostRef} className="flex-1 min-h-0 flex flex-col items-center justify-center gap-3 text-urano-faint">
        <Globe size={32} />
        {message && <p className="text-xs text-center max-w-sm px-6">{message}</p>}
      </div>
    </div>
  );
};
