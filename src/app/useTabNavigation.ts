import { useCallback, useEffect } from 'react';
import { isNativeVaultFile } from '../stores/vaultStore';
import type { TabItem } from '../components/tabs/TabBar';
import type { useT } from '../stores/localeStore';
import type { FileItem } from '../types';
import { pushHistoryEntry, stepHistory } from '../utils/navHistoryUtils';
import { isSamePath, resolveFilePathInVault } from '../utils/pathUtils';
import { makeTabId, getTabMetaForPath, isReusableTab } from './tabUtils';
import type { WorkspaceTabState } from './workspaceTabs';

interface TabNavigationOptions {
  tabState: WorkspaceTabState;
  activeFile: string | null;
  activeFileName: string | null;
  isDirty: boolean;
  fileTree: FileItem[];
  activeVault: string | null;
  t: ReturnType<typeof useT>;
  selectFile: (filePath: string) => unknown;
}

/**
 * Opening files into tabs, keeping the tabs in step with the active file, and per-tab
 * back / forward history.
 */
export function useTabNavigation({
  tabState,
  activeFile,
  activeFileName,
  isDirty,
  fileTree,
  activeVault,
  t,
  selectFile,
}: TabNavigationOptions) {
  const {
    tabsRef,
    activeTab,
    activeTabId,
    navHistory,
    setTabs,
    setActiveTabId,
    setNavHistory,
    reuseActiveTabRef,
    skipHistoryRecordRef,
  } = tabState;

  // Registers a file in the history of a leaf (Urano leaf history)
  const recordVisit = useCallback((tabId: string, filePath: string) => {
    if (skipHistoryRecordRef.current) {
      skipHistoryRecordRef.current = false;
      return;
    }
    setNavHistory((prev) => {
      const current = prev[tabId];
      const next = pushHistoryEntry(current, filePath);
      if (next === current) return prev;
      return { ...prev, [tabId]: next };
    });
  }, []);

  // Unidirectional direct file open & tab focus (event-driven, zero ping-pong)
  const handleOpenFile = useCallback(
    (filePath: string) => {
      if (!filePath) return;
      const resolved = resolveFilePathInVault(filePath, fileTree, activeVault) || filePath;

      // Non-native files (e.g. PDF, audio, video) open in the OS app without leaving a phantom tab
      if (!isNativeVaultFile(resolved)) {
        reuseActiveTabRef.current = false;
        selectFile(resolved);
        return;
      }

      // 1. If already open in an existing tab (checked against live tabsRef), focus it and open immediately
      const existing = tabsRef.current.find((t) => isSamePath(t.filePath, resolved));
      if (existing) {
        reuseActiveTabRef.current = false;
        setActiveTabId(existing.id);
        if (!activeFile || !isSamePath(activeFile, resolved)) {
          selectFile(resolved);
        }
        recordVisit(existing.id, resolved);
        return;
      }

      // 2. Check if active tab is empty or marked for reuse
      const shouldReuse =
        reuseActiveTabRef.current ||
        (activeTab && isReusableTab(activeTab));
      reuseActiveTabRef.current = false;

      const { type, title: fileName } = getTabMetaForPath(
        resolved,
        activeVault,
        t('common.untitled')
      );

      if (shouldReuse && activeTab) {
        setTabs((prev) => {
          const already = prev.find((t) => isSamePath(t.filePath, resolved));
          if (already) {
            setActiveTabId(already.id);
            recordVisit(already.id, resolved);
            return prev;
          }
          return prev.map((t) =>
            t.id === activeTab.id
              ? { ...t, filePath: resolved, title: fileName, type, isDirty: false }
              : t
          );
        });
        setActiveTabId(activeTab.id);
        recordVisit(activeTab.id, resolved);
      } else {
        const newTabId = makeTabId();
        const newTab: TabItem = {
          id: newTabId,
          type,
          filePath: resolved,
          title: fileName,
          isDirty: false,
        };
        let targetTabId = newTabId;
        setTabs((prev) => {
          const already = prev.find((t) => isSamePath(t.filePath, resolved));
          if (already) {
            targetTabId = already.id;
            return prev;
          }
          return [...prev, newTab];
        });
        setActiveTabId(targetTabId);
        recordVisit(targetTabId, resolved);
      }

      // 3. Immediately select/open file synchronously
      selectFile(resolved);
    },
    [activeTab, activeFile, fileTree, activeVault, t, recordVisit, selectFile]
  );

  // Synchronize tabs when activeFile changes externally (e.g. daily notes, external triggers)
  useEffect(() => {
    if (!activeFile) return;

    const fallbackName = activeFileName
      ? activeFileName.replace(/\.(md|markdown|canvas|base)$/i, '') || activeFileName
      : t('common.untitled');
    const { type, title: fileName } = getTabMetaForPath(activeFile, activeVault, fallbackName);

    // The same note can be open in two tabs: the current one wins
    const findOpenTab = (list: TabItem[]) => {
      const matches = list.filter((t) => isSamePath(t.filePath, activeFile));
      return matches.find((t) => t.id === activeTabId) ?? matches[0];
    };
    const existingInRef = findOpenTab(tabsRef.current);
    if (existingInRef && existingInRef.id === activeTabId) {
      if (
        existingInRef.title === fileName &&
        existingInRef.isDirty === isDirty &&
        existingInRef.type === type
      ) {
        return;
      }
    }

    const reuseActiveTab = reuseActiveTabRef.current;
    reuseActiveTabRef.current = false;

    // Decide the target leaf outside the setTabs updater: React may run the updater
    // lazily (during the next render), so an id assigned inside it is not reliably
    // available here, and the new tab would then never become active.
    const newTabId = makeTabId();
    const pickTarget = (list: TabItem[]): { id: string; mode: 'existing' | 'reuse' | 'new' } => {
      const existing = findOpenTab(list);
      if (existing) return { id: existing.id, mode: 'existing' };
      const curTab = list.find((t) => t.id === activeTabId);
      if (curTab && (reuseActiveTab || isReusableTab(curTab))) {
        return { id: curTab.id, mode: 'reuse' };
      }
      return { id: newTabId, mode: 'new' };
    };
    const target = pickTarget(tabsRef.current);

    setTabs((prev) => {
      const { id, mode } = pickTarget(prev);
      if (mode === 'existing') {
        return prev.map((t) => (t.id === id ? { ...t, title: fileName, type, isDirty } : t));
      }
      if (mode === 'reuse') {
        return prev.map((t) =>
          t.id === id ? { ...t, filePath: activeFile, title: fileName, type, isDirty } : t
        );
      }
      return [...prev, { id, type, filePath: activeFile, title: fileName, isDirty }];
    });

    setActiveTabId(target.id);
    recordVisit(target.id, activeFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFile, activeFileName, isDirty]);

  // Back / forward navigation within the active leaf without jumping tabs
  const navigateTabHistory = useCallback(
    (delta: -1 | 1) => {
      const res = stepHistory(navHistory[activeTabId], delta);
      if (!res) return;
      const { nextEntry, targetPath } = res;
      const resolved = resolveFilePathInVault(targetPath, fileTree, activeVault) || targetPath;
      if (!isNativeVaultFile(resolved)) {
        void selectFile(resolved);
        return;
      }

      setNavHistory((prev) => ({ ...prev, [activeTabId]: nextEntry }));
      skipHistoryRecordRef.current = true;
      reuseActiveTabRef.current = false;

      const { type, title } = getTabMetaForPath(resolved, activeVault, t('common.untitled'));
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === activeTabId
            ? { ...tab, filePath: resolved, title, type, isDirty: false }
            : tab
        )
      );
      selectFile(resolved);
    },
    [navHistory, activeTabId, fileTree, activeVault, t, selectFile]
  );

  // Back / forward navigation (Alt+Left / Alt+Right)
  const handleNavigateBack = useCallback(() => {
    navigateTabHistory(-1);
  }, [navigateTabHistory]);

  const handleNavigateForward = useCallback(() => {
    navigateTabHistory(1);
  }, [navigateTabHistory]);

  const canGoBack = (navHistory[activeTabId]?.index ?? -1) > 0;
  const canGoForward =
    (() => {
      const history = navHistory[activeTabId];
      if (!history) return false;
      return history.index < history.stack.length - 1;
    })();

  return {
    recordVisit,
    handleOpenFile,
    handleNavigateBack,
    handleNavigateForward,
    canGoBack,
    canGoForward,
  };
}
