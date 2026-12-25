import { invoke } from '@tauri-apps/api/core';
import { useSettingsStore } from '../stores/settingsStore';

/** Asks the main window to open `detail.url` in a web viewer tab. */
export const OPEN_WEB_VIEWER_EVENT = 'urano:open-web-viewer';
/** Tauri event sent by the native view: `{ id, kind, value }`. */
export const WEB_VIEWER_NATIVE_EVENT = 'urano:webviewer';

export interface WebViewerNativeEvent {
  id: string;
  kind: 'new-tab' | 'loading' | 'loaded' | 'title';
  value: string;
}

/** The native view (src-tauri/src/commands/webviewer.rs) only exists on Windows. */
export function isWebViewerSupported(): boolean {
  return typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);
}

export function isWebViewerEnabled(): boolean {
  return isWebViewerSupported() && Boolean(useSettingsStore.getState().settings.corePlugins.webviewer);
}

/** Opens a website link in a tab when the plugin is on. Returns false if the caller must open it. */
export function openInWebViewer(url: string): boolean {
  if (!/^https?:\/\//i.test(url) || !isWebViewerEnabled()) return false;
  window.dispatchEvent(new CustomEvent(OPEN_WEB_VIEWER_EVENT, { detail: { url } }));
  return true;
}

/** Turns what was typed in the address bar into a URL: an address, or a web search. */
export function resolveAddress(input: string): string {
  const text = input.trim();
  if (!text) return '';
  if (/^https?:\/\//i.test(text)) return text;
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?([/?#]|$)/i.test(text)) return `http://${text}`;
  if (/^[^\s/?#:@]+\.[^\s/?#:@.\d]{2,}(:\d+)?([/?#]\S*)?$/.test(text)) return `https://${text}`;
  return `https://duckduckgo.com/?q=${encodeURIComponent(text)}`;
}

// Calls run one at a time and in order: hiding a view must never overtake the call that opens it
let queue: Promise<unknown> = Promise.resolve();
export function webViewerCall<T = void>(command: string, args: Record<string, unknown>): Promise<T> {
  const run = queue.then(() => invoke<T>(`webviewer_${command}`, args));
  queue = run.catch(() => {});
  return run;
}
