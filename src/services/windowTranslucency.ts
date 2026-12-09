import { invoke } from '@tauri-apps/api/core';

/**
 * Settings → Appearance → Translucent window.
 * Toggles the `is-translucent` body class (CSS lets the effect show through the sidebars,
 * ribbon and title bar) and asks the backend to apply the native effect (Acrylic on Windows)
 * to every open window. With the option off the windows go back to an opaque background.
 */
export function applyWindowTranslucency(enabled: boolean, theme: 'system' | 'dark' | 'light') {
  if (typeof document === 'undefined') return;
  document.body.classList.toggle('is-translucent', enabled);
  const dark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches !== false);
  invoke('set_window_translucency', { enabled, dark }).catch(() => {});
}
