import { useEffect, useMemo } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { URANO_ACCENT, type UranoSettings } from '../stores/settingsStore';
import { applyBaseTheme, themeService } from '../services/themeService';
import { applyWindowTranslucency } from '../services/windowTranslucency';
import { LocalAdapter, GoogleDriveAdapter, setStorageAdapter } from '../services/storageAdapter';

interface WindowAppearanceOptions {
  settings: UranoSettings;
  activeVault: string | null;
  activeFileName: string | null;
  vaultName: string | null;
}

/**
 * Applies Settings to the document and the native window: storage backend, appearance
 * (CSS variables, zoom, theme, snippets), window title and frame style.
 * Returns the main window title.
 */
export function useWindowAppearance({
  settings,
  activeVault,
  activeFileName,
  vaultName,
}: WindowAppearanceOptions): string {
  // Storage adapter selected in Settings → Sync (Local / Google Drive)
  useEffect(() => {
    setStorageAdapter(settings.storageBackend === 'gdrive' ? new GoogleDriveAdapter() : new LocalAdapter());
  }, [settings.storageBackend]);

  // Apply Appearance / Editor settings to the document (CSS variables, zoom, theme)
  useEffect(() => {
    const root = document.documentElement;
    themeService.applyAccent(settings.accentColor || URANO_ACCENT);
    themeService.applyFonts({
      interfaceFont: settings.interfaceFontFamily,
      textFont: settings.textFontFamily,
      monoFont: settings.monospaceFontFamily,
      fontSize: settings.baseFontSize,
    });
    root.style.setProperty('--editor-font-size', `${settings.editorFontSize}px`);
    root.style.setProperty('--file-line-width', settings.readableLineLength ? '700px' : '100%');
    root.style.setProperty('--editor-tab-size', String(settings.tabSize));
    const zoomFactor = (settings.zoomLevel || 100) / 100;
    (root.style as CSSStyleDeclaration & { zoom?: string }).zoom =
      settings.zoomLevel === 100 ? '' : String(zoomFactor);
    document.body.style.zoom = '';
    // `lang` / `dir` del documento los gestiona el motor i18n (locales/i18n.ts)
    applyBaseTheme(settings.theme);
  }, [settings]);

  // Native translucent window effect (+ `is-translucent` body class)
  useEffect(() => {
    applyWindowTranslucency(Boolean(settings.translucentWindow), settings.theme);
  }, [settings.translucentWindow, settings.theme]);

  // Restore active custom theme & CSS snippets on startup, vault switch, or setting updates
  useEffect(() => {
    const vault = activeVault || '';
    void themeService.applyThemeByName(vault, settings.cssTheme || '');
    void themeService.applySnippets(vault, settings.enabledCssSnippets || []);
  }, [activeVault, settings.cssTheme, settings.enabledCssSnippets]);

  // Window title computed 1:1 with Urano: "<active_note> - <vault_name> - Urano"
  const mainWindowTitle = useMemo(() => {
    const noteName = activeFileName ? activeFileName.replace(/\.(md|canvas|base)$/i, '') : '';
    const vaultPart = vaultName || (activeVault ? activeVault.split(/[\\/]/).pop() : '') || 'Urano';
    return noteName ? `${noteName} - ${vaultPart} - Urano` : `${vaultPart} - Urano`;
  }, [activeFileName, vaultName, activeVault]);

  // Synchronize document title and Tauri window title
  useEffect(() => {
    document.title = mainWindowTitle;
    try {
      import('@tauri-apps/api/window')
        .then(({ getCurrentWindow }) => getCurrentWindow().setTitle(mainWindowTitle))
        .catch(() => {});
    } catch {}
  }, [mainWindowTitle]);

  // Synchronize CSS body classes with frameStyle
  useEffect(() => {
    document.body.classList.toggle('is-frameless', settings.windowFrameStyle !== 'native');
    document.body.classList.toggle('is-hidden-frameless', settings.windowFrameStyle === 'hidden');
  }, [settings.windowFrameStyle]);

  // Synchronize window decorations with windowFrameStyle
  useEffect(() => {
    const isNative = settings.windowFrameStyle === 'native';
    invoke('set_window_decorations', { decorations: isNative }).catch(() => {
      import('@tauri-apps/api/window')
        .then(({ getCurrentWindow }) => {
          getCurrentWindow().setDecorations(isNative).catch(() => {});
        })
        .catch(() => {});
    });
  }, [settings.windowFrameStyle]);

  return mainWindowTitle;
}
