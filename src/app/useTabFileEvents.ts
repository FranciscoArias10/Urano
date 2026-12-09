import React, { useEffect, useRef } from 'react';
import { VAULT_WELCOME_OPENED_EVENT, VAULT_ITEM_DELETED_EVENT } from '../stores/vaultStore';
import type { TabItem } from '../components/tabs/TabBar';
import type { ViewMode } from '../components/layout/ViewHeader';
import type { useT } from '../stores/localeStore';
import { FILE_RENAMED_EVENT, FileRenamedDetail } from '../services/linkRefactorService';
import { isImagePath } from '../services/storageAdapter';
import {
  renameHistoryEntries,
  pruneHistoryForTabs,
  type TabHistoryEntry,
} from '../utils/navHistoryUtils';
import { isSamePath, normalizePath } from '../utils/pathUtils';
import { makeTabId } from './tabUtils';

interface TabFileEventsOptions {
  t: ReturnType<typeof useT>;
  tabsRef: React.MutableRefObject<TabItem[]>;
  activeTabId: string;
  setTabs: React.Dispatch<React.SetStateAction<TabItem[]>>;
  setActiveTabId: React.Dispatch<React.SetStateAction<string>>;
  setNavHistory: React.Dispatch<React.SetStateAction<Record<string, TabHistoryEntry>>>;
  setViewMode: React.Dispatch<React.SetStateAction<ViewMode>>;
  lastEditingModeRef: React.MutableRefObject<Exclude<ViewMode, 'reading'>>;
  selectFile: (filePath: string) => unknown;
  closeActiveFile: () => unknown;
}

/** Keeps tabs and navigation history in step with renamed, deleted and welcome files. */
export function useTabFileEvents({
  t,
  tabsRef,
  activeTabId,
  setTabs,
  setActiveTabId,
  setNavHistory,
  setViewMode,
  lastEditingModeRef,
  selectFile,
  closeActiveFile,
}: TabFileEventsOptions): void {
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;

  // Keep tabs and navigation history pointing at the new path when a file is renamed
  // (sidebar inline rename, editor title rename, or folder rename). Runs before the store
  // re-points activeFile, so the tab sync effect below updates the existing tab instead of
  // opening a duplicate.
  useEffect(() => {
    const onRenamed = (e: Event) => {
      const detail = (e as CustomEvent<FileRenamedDetail>).detail;
      if (!detail) return;
      const { oldPath, newPath, newFileName, newBaseName } = detail;
      const title = isImagePath(newPath) ? newFileName : newBaseName;
      setTabs((prev) =>
        prev.map((t) => (isSamePath(t.filePath, oldPath) ? { ...t, filePath: newPath, title } : t))
      );
      setNavHistory((prev) => renameHistoryEntries(prev, oldPath, newPath));
    };
    window.addEventListener(FILE_RENAMED_EVENT, onRenamed);
    return () => window.removeEventListener(FILE_RENAMED_EVENT, onRenamed);
  }, []);

  // Ensure newly initialized welcome note opens in Live Preview mode, and prune tabs when files are deleted
  useEffect(() => {
    const onWelcomeOpened = () => {
      lastEditingModeRef.current = 'live-preview';
      setViewMode('live-preview');
    };
    const onItemDeleted = (e: Event) => {
      const deletedPath = (e as CustomEvent<{ path?: string }>).detail?.path;
      if (!deletedPath) return;
      const normDeleted = normalizePath(deletedPath).toLowerCase();
      const isDeletedTab = (fp?: string) => {
        if (!fp) return false;
        if (isSamePath(fp, deletedPath)) return true;
        return normalizePath(fp).toLowerCase().startsWith(`${normDeleted}/`);
      };

      // Decide here, not inside state updaters: React may run updaters later, and the
      // selectFile below must happen now, before callers (e.g. Note composer merge)
      // open their own file after deleteItem resolves.
      const current = tabsRef.current;
      if (!current.some((tab) => isDeletedTab(tab.filePath))) return;
      const remaining = current.filter((tab) => !isDeletedTab(tab.filePath));

      if (remaining.length === 0) {
        const emptyTab: TabItem = {
          id: makeTabId(),
          type: 'empty',
          title: t('tabs.newTabLabel') || 'Nueva pestaña',
        };
        setTabs((prev) => {
          const left = prev.filter((tab) => !isDeletedTab(tab.filePath));
          return left.length > 0 ? left : [emptyTab];
        });
        setActiveTabId(emptyTab.id);
        setNavHistory({});
        return;
      }

      setTabs((prev) => prev.filter((tab) => !isDeletedTab(tab.filePath)));
      setNavHistory((hist) => pruneHistoryForTabs(hist, remaining.map((tab) => tab.id)));
      if (remaining.some((tab) => tab.id === activeTabIdRef.current)) return;
      const next = remaining[remaining.length - 1];
      setActiveTabId(next.id);
      if (next.filePath && next.type !== 'empty' && next.type !== 'graph') {
        void selectFile(next.filePath);
      } else {
        void closeActiveFile();
      }
    };

    window.addEventListener(VAULT_WELCOME_OPENED_EVENT, onWelcomeOpened);
    window.addEventListener(VAULT_ITEM_DELETED_EVENT, onItemDeleted);
    return () => {
      window.removeEventListener(VAULT_WELCOME_OPENED_EVENT, onWelcomeOpened);
      window.removeEventListener(VAULT_ITEM_DELETED_EVENT, onItemDeleted);
    };
  }, [t, selectFile, closeActiveFile]);
}
