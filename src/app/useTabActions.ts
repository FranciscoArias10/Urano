import { useCallback } from 'react';
import { flushSync } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { useVaultStore, isNativeVaultFile } from '../stores/vaultStore';
import { useSettingsStore } from '../stores/settingsStore';
import type { useT } from '../stores/localeStore';
import type { useNoticeStore } from '../components/common/Notice';
import type { TabItem } from '../components/tabs/TabBar';
import type { FileItem } from '../types';
import { pruneHistoryForTabs } from '../utils/navHistoryUtils';
import {
  isSamePath,
  normalizePath,
  parseLinkTargetParts,
  resolveFilePathInVault,
  resolveVaultLinkTarget,
} from '../utils/pathUtils';
import { validateVaultRelativePath } from '../utils/fileNameValidation';
import { makeTabId, getTabMetaForPath } from './tabUtils';
import type { WorkspaceTabState } from './workspaceTabs';

interface TabActionsOptions {
  tabState: WorkspaceTabState;
  activeFile: string | null;
  activeVault: string | null;
  fileTree: FileItem[];
  t: ReturnType<typeof useT>;
  showNotice: ReturnType<typeof useNoticeStore.getState>['showNotice'];
  selectFile: (filePath: string) => unknown;
  closeActiveFile: () => unknown;
  openOrCreateWikilink: (name: string) => Promise<unknown>;
  handleOpenFile: (filePath: string) => void;
  recordVisit: (tabId: string, filePath: string) => void;
}

/** Tab bar actions: open, select, close, pin, reopen and cycle tabs. */
export function useTabActions({
  tabState,
  activeFile,
  activeVault,
  fileTree,
  t,
  showNotice,
  selectFile,
  closeActiveFile,
  openOrCreateWikilink,
  handleOpenFile,
  recordVisit,
}: TabActionsOptions) {
  const {
    tabs,
    activeTabId,
    setTabs,
    setActiveTabId,
    setNavHistory,
    closedTabsStackRef,
    reuseActiveTabRef,
  } = tabState;

  // Close other tabs (Urano keeps pinned tabs open)
  const handleCloseOtherTabs = (tabId: string) => {
    const closed = tabs.filter((t) => t.id !== tabId && !t.pinned && t.type !== 'empty');
    if (closed.length > 0) {
      closedTabsStackRef.current.push(...closed);
    }
    const remaining = tabs.filter((t) => t.id === tabId || t.pinned);
    setTabs(remaining);
    setNavHistory((prev) => pruneHistoryForTabs(prev, remaining.map((t) => t.id)));
    if (!remaining.some((t) => t.id === activeTabId)) {
      const target = remaining.find((t) => t.id === tabId) ?? remaining[remaining.length - 1];
      if (target) {
        setActiveTabId(target.id);
        if (target.filePath && target.type !== 'empty' && target.type !== 'graph') {
          selectFile(target.filePath);
        } else {
          void closeActiveFile();
        }
      }
    }
  };

  // Close all tabs (Urano keeps pinned tabs open)
  const handleCloseAllTabs = () => {
    const closed = tabs.filter((t) => !t.pinned && t.type !== 'empty');
    if (closed.length > 0) {
      closedTabsStackRef.current.push(...closed);
    }
    const remaining = tabs.filter((t) => t.pinned);
    if (remaining.length === 0) {
      const newTabId = makeTabId();
      const emptyTab: TabItem = {
        id: newTabId,
        type: 'empty',
        title: t('tabs.newTabLabel') || 'Nueva pestaña',
      };
      setTabs([emptyTab]);
      setActiveTabId(newTabId);
      setNavHistory({});
      void closeActiveFile();
      return;
    }

    setTabs(remaining);
    setNavHistory((prev) => pruneHistoryForTabs(prev, remaining.map((t) => t.id)));
    if (!remaining.some((t) => t.id === activeTabId)) {
      const next = remaining[remaining.length - 1];
      setActiveTabId(next.id);
      if (next.filePath && next.type !== 'empty' && next.type !== 'graph') {
        selectFile(next.filePath);
      } else {
        void closeActiveFile();
      }
    }
  };

  // Pin / unpin a tab
  const handleTogglePin = (tabId: string) => {
    setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, pinned: !t.pinned } : t)));
  };

  // Wikilinks navigate the current leaf in place (Urano behaviour)
  const handleWikilinkClick = async (name: string) => {
    reuseActiveTabRef.current = true;
    await openOrCreateWikilink(name);
    reuseActiveTabRef.current = false;
  };

  /**
   * Adds a tab right away. Called from a native key handler, React would otherwise apply it after
   * the `selectFile` that follows, whose tab sync would not find it and activate a tab that
   * does not exist.
   */
  const addTab = (tab: TabItem, focus: boolean) => {
    flushSync(() => {
      setTabs((prev) => [...prev, tab]);
      if (focus) setActiveTabId(tab.id);
    });
  };

  // Open note in a new tab (or to the right), delegating non-native files (PDF, audio, video) to OS app without leaving phantom tabs
  const handleOpenInNewTab = (filePathOrName: string) => {
    if (!filePathOrName || !filePathOrName.trim()) return;

    // 1. Direct match against all indexed vault files (handles attachments not in `fileTree` and filenames containing `#`)
    const normCandidate = normalizePath(filePathOrName).toLowerCase();
    const allIndexedFiles = useVaultStore.getState().files;
    const directExisting = allIndexedFiles.find(
      (f) => !f.isDir && normalizePath(f.path).toLowerCase() === normCandidate
    );
    if (directExisting) {
      if (!isNativeVaultFile(directExisting.path)) {
        void selectFile(directExisting.path);
        return;
      }
      const { type, title } = getTabMetaForPath(
        directExisting.path,
        activeVault,
        t('common.untitled')
      );
      const tabId = `${directExisting.path}_tab_${Date.now()}`;
      const focusTab = useSettingsStore.getState().settings.alwaysFocusNewTabs;
      addTab({ id: tabId, type, filePath: directExisting.path, title }, focusTab);
      recordVisit(tabId, directExisting.path);
      if (focusTab) {
        void selectFile(directExisting.path);
      }
      return;
    }

    const parsed = parseLinkTargetParts(filePathOrName);
    if (!parsed.targetPath || parsed.isExternalUrl) return;

    const searchPool = allIndexedFiles.length > 0 ? allIndexedFiles : fileTree;
    const resolved = resolveVaultLinkTarget(filePathOrName, searchPool, activeVault);
    let targetPath = resolved || '';
    let shouldCreateMissing = false;

    if (!targetPath) {
      const normVault = activeVault ? normalizePath(activeVault) : '';
      let rel = parsed.targetPath;
      if (normVault && rel.toLowerCase().startsWith(`${normVault.toLowerCase()}/`)) {
        rel = rel.slice(normVault.length + 1);
      }
      rel = rel.replace(/^(\.\/)+/, '').replace(/^\/+/, '');
      if (!rel) return;

      const base = rel.split('/').pop() || '';
      const hasExt = base.lastIndexOf('.') > 0 && /\.[a-z0-9][a-z0-9_-]*$/i.test(base);
      if (hasExt && !isNativeVaultFile(rel)) {
        const externalTarget = resolveFilePathInVault(rel, searchPool, activeVault);
        void selectFile(externalTarget);
        return;
      }

      if (!normVault) return;
      const validation = validateVaultRelativePath(rel, {
        baseDir: normVault,
        defaultExtension: '.md',
        existingItems: fileTree,
      });
      if (!validation.valid) {
        showNotice(validation.error || t('editor.notices.invalidFileName'), 4000, 'error');
        return;
      }
      if (validation.warning) {
        showNotice(validation.warning, 4000, 'warning');
      }

      targetPath = validation.fullPath;
      shouldCreateMissing = true;
    }

    if (!isNativeVaultFile(targetPath)) {
      void selectFile(targetPath);
      return;
    }

    const { type, title } = getTabMetaForPath(targetPath, activeVault, t('common.untitled'));
    const tabId = `${targetPath}_tab_${Date.now()}`;
    const newTab: TabItem = {
      id: tabId,
      type,
      filePath: targetPath,
      title,
    };
    const alwaysFocus = useSettingsStore.getState().settings.alwaysFocusNewTabs;
    addTab(newTab, alwaysFocus);
    recordVisit(tabId, targetPath);
    if (shouldCreateMissing) {
      if (alwaysFocus) {
        reuseActiveTabRef.current = false;
        void openOrCreateWikilink(filePathOrName);
      } else {
        void invoke('create_file', { filePath: targetPath })
          .then(() => useVaultStore.getState().refreshTree())
          .catch(() => {});
      }
    } else if (alwaysFocus) {
      void selectFile(targetPath);
    }
  };

  // Open Graph View Tab
  const handleOpenGraphTab = () => {
    const graphTabId = 'workspace-graph-view';
    setTabs((prev) => {
      if (prev.some((t) => t.id === graphTabId)) return prev;
      // The label is resolved at render time from `type === 'graph'` (TabBar) so it follows the language
      return [...prev, { id: graphTabId, type: 'graph', title: t('tabs.graphView') }];
    });
    setActiveTabId(graphTabId);
    void closeActiveFile();
  };

  // Create New Tab (1:1 with Obsidian: empty leaf with "Nueva pestaña")
  const handleCreateNewTab = useCallback(() => {
    const newTabId = makeTabId();
    const emptyTab: TabItem = {
      id: newTabId,
      type: 'empty',
      title: t('tabs.newTabLabel') || 'Nueva pestaña',
    };
    setTabs((prev) => [...prev, emptyTab]);
    setActiveTabId(newTabId);
    void closeActiveFile();
  }, [t, closeActiveFile]);

  // Tab Selection (event-driven, 1:1 with Obsidian)
  const handleSelectTab = (tabId: string) => {
    setActiveTabId(tabId);
    const tab = tabs.find((t) => t.id === tabId);
    if (tab && tab.filePath && tab.type !== 'empty' && tab.type !== 'graph') {
      if (!activeFile || !isSamePath(activeFile, tab.filePath)) {
        selectFile(tab.filePath);
      }
    } else {
      void closeActiveFile();
    }
  };

  // Close Tab (pinned tabs cannot be closed directly)
  const handleCloseTab = (tabId: string) => {
    const targetTab = tabs.find((t) => t.id === tabId);
    if (!targetTab || targetTab.pinned) return;

    if (targetTab.type !== 'empty') {
      closedTabsStackRef.current.push(targetTab);
    }

    const remaining = tabs.filter((t) => t.id !== tabId);

    // If no tabs remain, maintain Obsidian's 1:1 behavior: open a "Nueva pestaña"
    if (remaining.length === 0) {
      const newTabId = makeTabId();
      const emptyTab: TabItem = {
        id: newTabId,
        type: 'empty',
        title: t('tabs.newTabLabel') || 'Nueva pestaña',
      };
      setTabs([emptyTab]);
      setActiveTabId(newTabId);
      setNavHistory({});
      void closeActiveFile();
      return;
    }

    setTabs(remaining);
    setNavHistory((prev) => pruneHistoryForTabs(prev, remaining.map((t) => t.id)));

    if (activeTabId === tabId) {
      const next = remaining[remaining.length - 1];
      setActiveTabId(next.id);
      if (next.filePath && next.type !== 'empty' && next.type !== 'graph') {
        selectFile(next.filePath);
      } else {
        void closeActiveFile();
      }
    }
  };

  // Undo Close Tab (Ctrl+Shift+T)
  const handleUndoCloseTab = () => {
    const allIndexed = useVaultStore.getState().files;
    while (closedTabsStackRef.current.length > 0) {
      const popped = closedTabsStackRef.current.pop()!;
      if (popped.type === 'graph') {
        handleOpenGraphTab();
        return;
      }
      if (popped.type === 'webviewer') {
        setTabs((prev) => [...prev, popped]);
        setActiveTabId(popped.id);
        void closeActiveFile();
        return;
      }
      if (
        popped.filePath &&
        isNativeVaultFile(popped.filePath) &&
        allIndexed.some((f) => !f.isDir && isSamePath(f.path, popped.filePath))
      ) {
        handleOpenFile(popped.filePath);
        return;
      }
    }
  };

  // Cycle Next / Previous Tab (Ctrl+Tab / Ctrl+Shift+Tab)
  const handleCycleTab = (delta: 1 | -1) => {
    if (tabs.length <= 1) return;
    const currentIdx = tabs.findIndex((t) => t.id === activeTabId);
    const baseIdx = currentIdx === -1 ? 0 : currentIdx;
    const nextIdx = (baseIdx + delta + tabs.length) % tabs.length;
    const target = tabs[nextIdx];
    if (target) {
      handleSelectTab(target.id);
    }
  };

  return {
    handleCloseOtherTabs,
    handleCloseAllTabs,
    handleTogglePin,
    handleWikilinkClick,
    handleOpenInNewTab,
    handleOpenGraphTab,
    handleCreateNewTab,
    handleSelectTab,
    handleCloseTab,
    handleUndoCloseTab,
    handleCycleTab,
  };
}
