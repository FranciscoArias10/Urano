import { useCallback, useEffect, useState } from 'react';
import type { ViewMode } from '../components/layout/ViewHeader';
import type { SidebarTab } from '../components/layout/LeftSidebar';
import type { useNoticeStore } from '../components/common/Notice';
import type { useT } from '../stores/localeStore';
import { getConfigFolder, useSettingsStore } from '../stores/settingsStore';
import { useVaultStore } from '../stores/vaultStore';
import {
  EMPTY_WORKSPACES,
  loadWorkspaces,
  restoreTabs,
  saveWorkspaces,
  serializeTabs,
  type WorkspacesData,
} from '../utils/workspacesUtils';
import { makeTabId } from './tabUtils';
import type { WorkspaceTabState } from './workspaceTabs';

interface WorkspacesOptions {
  tabState: WorkspaceTabState;
  /** Tab ids already seen by the "default view for new tabs" effect; reset so it keeps our mode. */
  knownTabIdsRef: React.MutableRefObject<Set<string> | null>;
  activeVault: string | null;
  enabled: boolean;
  showLeftSidebar: boolean;
  sidebarTab: SidebarTab;
  showBacklinks: boolean;
  viewMode: ViewMode;
  setShowLeftSidebar: (show: boolean) => void;
  setSidebarTab: (tab: SidebarTab) => void;
  setShowBacklinks: (show: boolean) => void;
  handleChangeViewMode: (mode: ViewMode) => void;
  selectFile: (filePath: string) => unknown;
  closeActiveFile: () => unknown;
  showNotice: ReturnType<typeof useNoticeStore.getState>['showNotice'];
  t: ReturnType<typeof useT>;
}

/** Core plugin "Workspaces": saves and restores named layouts of tabs and panels. */
export function useWorkspaces(o: WorkspacesOptions) {
  const { activeVault, enabled, tabState, showNotice, t } = o;
  const [data, setData] = useState<WorkspacesData>(EMPTY_WORKSPACES);
  const [isOpen, setIsOpen] = useState(false);
  const configDir = getConfigFolder(useSettingsStore((s) => s.settings));

  useEffect(() => {
    if (!activeVault || !enabled) return;
    let cancelled = false;
    void loadWorkspaces(activeVault, configDir).then((loaded) => {
      if (!cancelled) setData(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [activeVault, configDir, enabled, isOpen]);

  const persist = useCallback(
    async (next: WorkspacesData): Promise<boolean> => {
      if (!activeVault) return false;
      try {
        await saveWorkspaces(activeVault, configDir, next);
        setData(next);
        return true;
      } catch (err) {
        console.error('[Urano] No se pudo guardar workspaces.json:', err);
        showNotice(t('workspaces.saveFailed'), 4000, 'error');
        return false;
      }
    },
    [activeVault, configDir, showNotice, t]
  );

  const save = async (rawName: string) => {
    const name = rawName.trim();
    if (!name || !activeVault) return;
    const { tabs, activeTabId } = tabState;
    const layout = {
      tabs: serializeTabs(tabs, activeVault),
      activeIndex: Math.max(0, tabs.findIndex((tab) => tab.id === activeTabId)),
      showLeftSidebar: o.showLeftSidebar,
      sidebarTab: o.sidebarTab,
      showRightSidebar: o.showBacklinks,
      viewMode: o.viewMode,
    };
    if (await persist({ workspaces: { ...data.workspaces, [name]: layout }, active: name })) {
      showNotice(t('workspaces.saved', { name }), 2500, 'success');
    }
  };

  const load = async (name: string) => {
    const layout = data.workspaces[name];
    if (!layout || !activeVault) return;
    setIsOpen(false);

    // Flush the current note first: saving it later would bring its tab back into the new layout
    const vault = useVaultStore.getState();
    if (vault.isDirty && vault.activeFile) await vault.saveCurrentFile();

    const { tabs, activeId, missing } = restoreTabs(layout, vault.files, activeVault, makeTabId);
    o.handleChangeViewMode(layout.viewMode);
    o.knownTabIdsRef.current = null;
    tabState.setNavHistory({});
    tabState.setTabs(tabs);
    tabState.setActiveTabId(activeId);
    o.setShowLeftSidebar(layout.showLeftSidebar);
    o.setSidebarTab(layout.sidebarTab);
    o.setShowBacklinks(layout.showRightSidebar);
    const activePath = tabs.find((tab) => tab.id === activeId)?.filePath;
    if (activePath) o.selectFile(activePath);
    else void o.closeActiveFile();

    void persist({ ...data, active: name });
    if (missing > 0) showNotice(t('workspaces.missingFiles', { count: missing }), 4000, 'warning');
  };

  const remove = (name: string) => {
    const { [name]: _removed, ...workspaces } = data.workspaces;
    return persist({ workspaces, active: data.active === name ? '' : data.active });
  };

  /** Command "Save layout": updates the active workspace, or asks for a name if there is none. */
  const saveActive = () => (data.active ? void save(data.active) : setIsOpen(true));

  return { data, isOpen, setIsOpen, save, load, remove, saveActive };
}
