import { invoke } from '@tauri-apps/api/core';
import type { TabItem } from '../components/tabs/TabBar';
import type { ViewMode } from '../components/layout/ViewHeader';
import type { SidebarTab } from '../components/layout/LeftSidebar';
import { getVaultRelativePathWithExt } from '../components/search/searchEngine';
import { isSamePath, normalizePath } from './pathUtils';

/** Tab of a saved layout. Paths are relative to the vault, so layouts survive moving it. */
export interface SavedTab {
  type: TabItem['type'];
  title: string;
  file?: string;
  url?: string;
  pinned?: boolean;
}

export interface WorkspaceLayout {
  tabs: SavedTab[];
  activeIndex: number;
  showLeftSidebar: boolean;
  sidebarTab: SidebarTab;
  showRightSidebar: boolean;
  viewMode: ViewMode;
}

export interface WorkspacesData {
  workspaces: Record<string, WorkspaceLayout>;
  active: string;
}

export const EMPTY_WORKSPACES: WorkspacesData = { workspaces: {}, active: '' };

export function serializeTabs(tabs: TabItem[], vaultPath: string): SavedTab[] {
  return tabs.map(({ type, title, filePath, url, pinned }) => ({
    type,
    title,
    ...(filePath ? { file: getVaultRelativePathWithExt(filePath, vaultPath) } : {}),
    ...(url ? { url } : {}),
    ...(pinned ? { pinned } : {}),
  }));
}

/** Rebuilds the tabs of a layout. Notes that no longer exist are left out and counted in `missing`. */
export function restoreTabs(
  layout: WorkspaceLayout,
  files: { path: string; isDir?: boolean }[],
  vaultPath: string,
  makeId: () => string
): { tabs: TabItem[]; activeId: string; missing: number } {
  const root = normalizePath(vaultPath).replace(/\/+$/, '');
  const tabs: TabItem[] = [];
  let activeId = '';
  let missing = 0;
  layout.tabs.forEach((saved, i) => {
    let filePath: string | undefined;
    if (saved.file) {
      filePath = files.find((f) => !f.isDir && isSamePath(f.path, `${root}/${saved.file}`))?.path;
      if (!filePath) {
        missing += 1;
        return;
      }
    }
    // The graph has a fixed tab id
    const id = saved.type === 'graph' ? 'workspace-graph-view' : makeId();
    tabs.push({
      id,
      type: saved.type,
      title: saved.title,
      ...(filePath ? { filePath } : {}),
      ...(saved.url ? { url: saved.url } : {}),
      ...(saved.pinned ? { pinned: true } : {}),
    });
    if (i === layout.activeIndex) activeId = id;
  });
  if (tabs.length === 0) tabs.push({ id: makeId(), type: 'empty', title: '' });
  return { tabs, activeId: activeId || tabs[tabs.length - 1].id, missing };
}

const TAB_TYPES = ['note', 'graph', 'canvas', 'base', 'image', 'empty', 'webviewer'];

/** Reads `workspaces.json`, dropping anything that does not look like a layout. */
export function parseWorkspaces(raw: string): WorkspacesData {
  const parsed = JSON.parse(raw) as Partial<WorkspacesData> | null;
  const workspaces: Record<string, WorkspaceLayout> = {};
  for (const [name, layout] of Object.entries(parsed?.workspaces ?? {})) {
    if (!layout || !Array.isArray(layout.tabs)) continue;
    workspaces[name] = {
      tabs: layout.tabs.filter((tab) => tab && TAB_TYPES.includes(tab.type)),
      activeIndex: Number(layout.activeIndex) || 0,
      showLeftSidebar: layout.showLeftSidebar !== false,
      sidebarTab: (['files', 'search', 'bookmarks', 'tags'] as const).includes(layout.sidebarTab)
        ? layout.sidebarTab
        : 'files',
      showRightSidebar: Boolean(layout.showRightSidebar),
      viewMode: (['live-preview', 'reading', 'source'] as const).includes(layout.viewMode)
        ? layout.viewMode
        : 'live-preview',
    };
  }
  const active = String(parsed?.active ?? '');
  return { workspaces, active: active in workspaces ? active : '' };
}

const workspacesFile = (vaultPath: string, configDir: string) =>
  `${normalizePath(vaultPath).replace(/\/+$/, '')}/${configDir}/workspaces.json`;

export async function loadWorkspaces(vaultPath: string, configDir: string): Promise<WorkspacesData> {
  try {
    return parseWorkspaces(
      await invoke<string>('read_file', { filePath: workspacesFile(vaultPath, configDir) })
    );
  } catch {
    return EMPTY_WORKSPACES; // nothing saved yet
  }
}

export async function saveWorkspaces(
  vaultPath: string,
  configDir: string,
  data: WorkspacesData
): Promise<void> {
  await invoke('write_file', {
    filePath: workspacesFile(vaultPath, configDir),
    content: JSON.stringify(data, null, 2),
  });
}
