import React, { useEffect } from 'react';
import { useSettingsStore } from '../stores/settingsStore';
import { isAnyCommandTriggered, isCommandTriggered } from '../services/hotkeyRegistry';
import { URANO_EDITOR_JUMP_EVENT } from '../components/search/searchEngine';
import type { SidebarTab } from '../components/layout/LeftSidebar';
import type { CommandItem } from '../components/palette/CommandPalette';
import type { ViewMode } from '../components/layout/ViewHeader';

/** Latest shortcut handlers (kept in a ref so the global listener never goes stale). */
export interface ShortcutHandlers {
  back: () => void;
  forward: () => void;
  newTab: () => void;
  closeTab: () => void;
  toggleViewMode: () => void;
  toggleSourceMode: () => void;
  openCommandPalette: () => void;
  openQuickSwitcher: () => void;
  openGraph: () => void;
  newNote: () => void;
  toggleSettings: () => void;
  toggleLeftSidebar: () => void;
  toggleBacklinks: () => void;
  toggleBacklinksInDocument: () => void;
  openHelp: () => void;
  openSearch: () => void;
  openTemplates: () => void;
  reload: () => void;
}

export const createNoopShortcutHandlers = (): ShortcutHandlers => ({
  back: () => {},
  forward: () => {},
  newTab: () => {},
  closeTab: () => {},
  toggleViewMode: () => {},
  toggleSourceMode: () => {},
  openCommandPalette: () => {},
  openQuickSwitcher: () => {},
  openGraph: () => {},
  newNote: () => {},
  toggleSettings: () => {},
  toggleLeftSidebar: () => {},
  toggleBacklinks: () => {},
  toggleBacklinksInDocument: () => {},
  openHelp: () => {},
  openSearch: () => {},
  openTemplates: () => {},
  reload: () => {},
});

interface GlobalShortcutsOptions {
  activeVault: string | null;
  shortcutsRef: React.MutableRefObject<ShortcutHandlers>;
  paletteCommandsRef: React.MutableRefObject<CommandItem[]>;
  openTemplateModalRef: React.MutableRefObject<() => void>;
  lastEditingModeRef: React.MutableRefObject<Exclude<ViewMode, 'reading'>>;
  setShowLeftSidebar: React.Dispatch<React.SetStateAction<boolean>>;
  setSidebarTab: React.Dispatch<React.SetStateAction<SidebarTab>>;
  setViewMode: React.Dispatch<React.SetStateAction<ViewMode>>;
}

/**
 * Global keyboard shortcuts (Urano matching) plus the window events that open search,
 * templates or leave Reading View when a search result jumps into the editor.
 */
export function useGlobalShortcuts({
  activeVault,
  shortcutsRef,
  paletteCommandsRef,
  openTemplateModalRef,
  lastEditingModeRef,
  setShowLeftSidebar,
  setSidebarTab,
  setViewMode,
}: GlobalShortcutsOptions): void {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      // If user is typing in an input/textarea and no modifiers are pressed (except function keys like F1-F12),
      // don't intercept normal typing keystrokes
      const hasModifiers = e.ctrlKey || e.metaKey || e.altKey;
      const isFunctionKey = /^F\d{1,2}$/.test(e.key);
      if (isInput && !hasModifiers && !isFunctionKey) {
        return;
      }

      const { hotkeys: rawHotkeys, corePlugins: activePlugins } = useSettingsStore.getState().settings;
      const customHotkeys = rawHotkeys || {};

      if (activePlugins['command-palette'] && isCommandTriggered(e, 'command-palette:open', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.openCommandPalette();
        return;
      }
      if (activePlugins.switcher && isCommandTriggered(e, 'quick-switcher:open', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.openQuickSwitcher();
        return;
      }
      if (activePlugins.graph && isCommandTriggered(e, 'graph:open', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.openGraph();
        return;
      }
      if (activePlugins['file-explorer'] && isCommandTriggered(e, 'file-explorer:new-note', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.newNote();
        return;
      }
      if (isCommandTriggered(e, 'workspace:new-tab', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.newTab();
        return;
      }
      if (isCommandTriggered(e, 'workspace:close-tab', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.closeTab();
        return;
      }
      if (isCommandTriggered(e, 'markdown:toggle-preview', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.toggleViewMode();
        return;
      }
      if (isCommandTriggered(e, 'editor:toggle-source', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.toggleSourceMode();
        return;
      }
      if (isCommandTriggered(e, 'app:go-back', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.back();
        return;
      }
      if (isCommandTriggered(e, 'app:go-forward', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.forward();
        return;
      }
      if (isCommandTriggered(e, 'app:open-settings', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.toggleSettings();
        return;
      }
      if (isCommandTriggered(e, 'app:open-help', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.openHelp();
        return;
      }
      if (isCommandTriggered(e, 'workspace:toggle-left-sidebar', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.toggleLeftSidebar();
        return;
      }
      if (activePlugins.backlink && isCommandTriggered(e, 'workspace:toggle-backlinks', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.toggleBacklinks();
        return;
      }
      if (activePlugins.backlink && isCommandTriggered(e, 'backlink:toggle-in-document', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.toggleBacklinksInDocument();
        return;
      }
      if (activePlugins['global-search'] && isCommandTriggered(e, 'global-search:open', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.openSearch();
        return;
      }
      if (activePlugins.templates && isCommandTriggered(e, 'templates:insert', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.openTemplates();
        return;
      }
      if (isCommandTriggered(e, 'app:reload', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.reload();
        return;
      }

      // Check remaining palette commands dynamically (avoid firing editor formatting shortcuts inside non-editor inputs)
      const isNonEditorInput = Boolean(isInput && !target?.closest('.cm-editor'));
      const matched = paletteCommandsRef.current.find((cmd) => {
        if (
          isNonEditorInput &&
          cmd.id.startsWith('editor:') &&
          cmd.id !== 'editor:save-file'
        ) {
          return false;
        }
        return isCommandTriggered(e, cmd.id, customHotkeys);
      });
      if (matched && matched.action) {
        e.preventDefault();
        matched.action();
        return;
      }

      // A hotkey of a command that is unavailable (its core plugin is off) does nothing,
      // instead of falling through to the webview's own shortcut (Ctrl+P prints,
      // Ctrl+O opens a file dialog, Ctrl+G finds...).
      if ((hasModifiers || isFunctionKey) && isAnyCommandTriggered(e, customHotkeys)) {
        e.preventDefault();
      }
    };

    const handleUranoSearch = (e: Event) => {
      const detailQuery = (e as CustomEvent<{ query?: string }>).detail?.query;
      if (detailQuery !== undefined) {
        (window as any).__uranoInitialSearchQuery = detailQuery;
      }
      setShowLeftSidebar(true);
      setSidebarTab('search');
    };

    const handleUranoTemplates = () => {
      openTemplateModalRef.current();
    };

    const handleUranoEditorJump = () => {
      setViewMode((prev) => (prev === 'reading' ? lastEditingModeRef.current || 'live-preview' : prev));
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('urano-search', handleUranoSearch);
    window.addEventListener('urano-open-templates', handleUranoTemplates);
    window.addEventListener(URANO_EDITOR_JUMP_EVENT, handleUranoEditorJump);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('urano-search', handleUranoSearch);
      window.removeEventListener('urano-open-templates', handleUranoTemplates);
      window.removeEventListener(URANO_EDITOR_JUMP_EVENT, handleUranoEditorJump);
    };
  }, [activeVault]);
}
