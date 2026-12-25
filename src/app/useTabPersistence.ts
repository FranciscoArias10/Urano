import React, { useEffect, useRef } from 'react';
import { useVaultStore, isNativeVaultFile } from '../stores/vaultStore';
import type { TabItem } from '../components/tabs/TabBar';
import type { useT } from '../stores/localeStore';
import { pushHistoryEntry, type TabHistoryEntry } from '../utils/navHistoryUtils';
import { isSamePath, normalizePath } from '../utils/pathUtils';
import { makeTabId, getTabMetaForPath, isReusableTab } from './tabUtils';

interface TabPersistenceOptions {
  activeVault: string | null;
  /** False while the last vault is still loading: its file list is needed to check the tabs. */
  vaultReady: boolean;
  tabs: TabItem[];
  t: ReturnType<typeof useT>;
  setTabs: React.Dispatch<React.SetStateAction<TabItem[]>>;
  setActiveTabId: React.Dispatch<React.SetStateAction<string>>;
  setNavHistory: React.Dispatch<React.SetStateAction<Record<string, TabHistoryEntry>>>;
  selectFile: (filePath: string) => unknown;
  closeActiveFile: () => unknown;
}

/** Restores the open tabs of a vault from localStorage when it loads, and saves them on every change. */
export function useTabPersistence({
  activeVault,
  vaultReady,
  tabs,
  t,
  setTabs,
  setActiveTabId,
  setNavHistory,
  selectFile,
  closeActiveFile,
}: TabPersistenceOptions): void {
  const restoredVaultRef = useRef<string | null>(null);

  // Restore tabs from localStorage when vault is loaded
  useEffect(() => {
    if (!activeVault || !vaultReady) return;
    restoredVaultRef.current = activeVault;
    const { files: currentVaultFiles, activeFile: currentActiveFile, activeFileName: currentActiveName } =
      useVaultStore.getState();
    const fileExistsInVault = (fp?: string) =>
      Boolean(fp && currentVaultFiles.some((f) => !f.isDir && isSamePath(f.path, fp)));

    try {
      const normKey = normalizePath(activeVault);
      const raw =
        localStorage.getItem(`urano_tabs_${normKey}`) ||
        localStorage.getItem(`urano_tabs_${activeVault}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const validTabs: TabItem[] = parsed.filter(
            (tab: TabItem) =>
              tab.type === 'empty' ||
              tab.type === 'graph' ||
              tab.type === 'webviewer' ||
              (Boolean(tab.filePath) &&
                isNativeVaultFile(tab.filePath!) &&
                fileExistsInVault(tab.filePath))
          );
          if (validTabs.length > 0) {
            if (currentActiveFile && fileExistsInVault(currentActiveFile)) {
              const matchingTab = validTabs.find((tab) =>
                isSamePath(tab.filePath, currentActiveFile)
              );
              if (matchingTab) {
                setTabs(validTabs);
                setActiveTabId(matchingTab.id);
              } else {
                const fallbackTitle = currentActiveName
                  ? currentActiveName.replace(/\.(md|markdown|canvas|base)$/i, '') ||
                    currentActiveName
                  : t('common.untitled');
                const { type, title } = getTabMetaForPath(
                  currentActiveFile,
                  activeVault,
                  fallbackTitle
                );
                const emptyIdx = validTabs.findIndex(
                  isReusableTab
                );
                let targetTabId: string;
                let updatedTabs: TabItem[];
                if (emptyIdx !== -1) {
                  targetTabId = validTabs[emptyIdx].id;
                  updatedTabs = validTabs.map((tab, idx) =>
                    idx === emptyIdx
                      ? { ...tab, type, filePath: currentActiveFile, title, isDirty: false }
                      : tab
                  );
                } else {
                  targetTabId = makeTabId();
                  updatedTabs = [
                    ...validTabs,
                    {
                      id: targetTabId,
                      type,
                      filePath: currentActiveFile,
                      title,
                      isDirty: false,
                    },
                  ];
                }
                setTabs(updatedTabs);
                setActiveTabId(targetTabId);
                setNavHistory({
                  [targetTabId]: pushHistoryEntry(undefined, currentActiveFile),
                });
              }
            } else {
              setTabs(validTabs);
              const fallbackTab = validTabs[validTabs.length - 1];
              setActiveTabId(fallbackTab.id);
              if (
                fallbackTab.filePath &&
                fallbackTab.type !== 'empty' &&
                fallbackTab.type !== 'graph'
              ) {
                void selectFile(fallbackTab.filePath);
              } else {
                void closeActiveFile();
              }
            }
            return;
          }
        }
      }
    } catch (e) {
      console.warn('Error al restaurar pestañas desde localStorage:', e);
    }

    // If setVault already opened an initial file (e.g. Bienvenido.md / Welcome.md), host it in the active tab
    if (currentActiveFile && fileExistsInVault(currentActiveFile)) {
      const fallbackTitle = currentActiveName
        ? currentActiveName.replace(/\.(md|markdown|canvas|base)$/i, '') || currentActiveName
        : t('common.untitled');
      const { type, title } = getTabMetaForPath(currentActiveFile, activeVault, fallbackTitle);
      const initialTabId = makeTabId();
      setTabs([
        {
          id: initialTabId,
          type,
          filePath: currentActiveFile,
          title,
          isDirty: false,
        },
      ]);
      setActiveTabId(initialTabId);
      setNavHistory({
        [initialTabId]: pushHistoryEntry(undefined, currentActiveFile),
      });
      return;
    }

    // Default to an empty in-memory tab if no tabs were saved ("Nueva pestaña" screensaver)
    const newTabId = makeTabId();
    setTabs([
      {
        id: newTabId,
        type: 'empty',
        title: t('tabs.newTabLabel') || 'Nueva pestaña',
      },
    ]);
    setActiveTabId(newTabId);
    closeActiveFile();
  }, [activeVault, vaultReady]);

  // Save tabs to localStorage per vault with normalized key
  useEffect(() => {
    // Until the saved tabs are read, `tabs` is empty or holds only the note opened at startup,
    // and writing it would erase them. Once restored there is always at least one tab.
    if (!activeVault || restoredVaultRef.current !== activeVault || tabs.length === 0) return;
    try {
      localStorage.setItem(`urano_tabs_${normalizePath(activeVault)}`, JSON.stringify(tabs));
    } catch {}
  }, [tabs, activeVault]);
}
