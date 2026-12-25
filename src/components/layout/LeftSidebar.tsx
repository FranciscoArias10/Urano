import React from 'react';
import {
  Bookmark,
  ChevronDown,
  Folder,
  HelpCircle,
  PanelLeftClose,
  Search,
  Settings,
  Tags,
} from 'lucide-react';
import { Tooltip } from '../common/Tooltip';
import { FileTree } from '../vault/FileTree';
import { GlobalSearchPanel } from '../search/GlobalSearchPanel';
import { BookmarksPanel } from '../bookmarks/BookmarksPanel';
import { TagPanel } from '../tags/TagPanel';
import { useT } from '../../stores/localeStore';
import type { UranoSettings } from '../../stores/settingsStore';
import type { FileItem } from '../../types';

export type SidebarTab = 'files' | 'search' | 'bookmarks' | 'tags';

interface LeftSidebarProps {
  corePlugins: UranoSettings['corePlugins'];
  sidebarTab: SidebarTab;
  onSelectTab: (tab: SidebarTab) => void;
  onHide: () => void;
  fileTree: FileItem[];
  vaultName: string | null;
  onOpenFile: (filePath: string) => void;
  onOpenInNewTab: (filePathOrName: string) => void;
  onRevealFolder: (targetPath: string) => void;
  onOpenSearch: (searchQuery: string) => void;
  onVaultSwitcherClick: (e: React.MouseEvent) => void;
  onHelpClick: () => void;
  onOpenSettings: () => void;
}

/** Urano left collapsible sidebar dock: Files / Search / Bookmarks / Tags panels and the vault switcher. */
export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  corePlugins,
  sidebarTab,
  onSelectTab,
  onHide,
  fileTree,
  vaultName,
  onOpenFile,
  onOpenInNewTab,
  onRevealFolder,
  onOpenSearch,
  onVaultSwitcherClick,
  onHelpClick,
  onOpenSettings,
}) => {
  const t = useT();

  return (
    <aside className="w-64 bg-urano-sidebar border-r border-urano-border flex flex-col shrink-0">
      {/* A. Fila Superior del Panel Izquierdo (4 botones) */}
      <div className="h-10 px-2.5 border-b border-urano-border flex items-center justify-between bg-urano-sidebar shrink-0">
        {/* 1. Botón "Toggle Left Sidebar" */}
        <Tooltip content={t('app.ribbon.hideSidebar')} position="bottom">
          <button
            onClick={onHide}
            className="clickable-icon nav-action-button p-1 rounded"
            aria-label={t('app.ribbon.hideSidebar')}
          >
            <PanelLeftClose size={17} />
          </button>
        </Tooltip>

        {/* 2. Las pestañas superiores del panel lateral */}
        <div className="flex items-center gap-1">
          {/* Archivos */}
          {corePlugins['file-explorer'] && (
            <Tooltip content={t('app.sidebar.files')} position="bottom">
              <button
                onClick={() => onSelectTab('files')}
                className={`clickable-icon nav-action-button p-1 rounded ${
                  sidebarTab === 'files' ? 'is-active' : ''
                }`}
                aria-label={t('app.sidebar.files')}
              >
                <Folder size={17} />
              </button>
            </Tooltip>
          )}

          {/* Buscar */}
          {corePlugins['global-search'] && (
            <Tooltip content={t('app.sidebar.search')} position="bottom">
              <button
                onClick={() => onSelectTab('search')}
                className={`clickable-icon nav-action-button p-1 rounded ${
                  sidebarTab === 'search' ? 'is-active' : ''
                }`}
                aria-label={t('app.sidebar.search')}
              >
                <Search size={17} />
              </button>
            </Tooltip>
          )}

          {/* Marcadores / Bookmarks */}
          {corePlugins.bookmarks && (
            <Tooltip content={t('app.sidebar.bookmarks')} position="bottom">
              <button
                onClick={() => onSelectTab('bookmarks')}
                className={`clickable-icon nav-action-button p-1 rounded ${
                  sidebarTab === 'bookmarks' ? 'is-active' : ''
                }`}
                aria-label={t('app.sidebar.bookmarks')}
              >
                <Bookmark size={17} />
              </button>
            </Tooltip>
          )}

          {/* Etiquetas */}
          {corePlugins['tag-pane'] && (
            <Tooltip content={t('app.sidebar.tags')} position="bottom">
              <button
                onClick={() => onSelectTab('tags')}
                className={`clickable-icon nav-action-button p-1 rounded ${
                  sidebarTab === 'tags' ? 'is-active' : ''
                }`}
                aria-label={t('app.sidebar.tags')}
              >
                <Tags size={17} />
              </button>
            </Tooltip>
          )}
        </div>
      </div>

      {/* Panel View Content */}
      <div className="flex-1 overflow-hidden flex flex-col min-h-0">
        {sidebarTab === 'files' && corePlugins['file-explorer'] && (
          <div className="flex-1 overflow-y-auto">
            <FileTree items={fileTree} onOpenInNewTab={onOpenInNewTab} onOpenFile={onOpenFile} />
          </div>
        )}
        {sidebarTab === 'search' && corePlugins['global-search'] && (
          <div className="flex-1 overflow-hidden">
            <GlobalSearchPanel onOpenFile={onOpenFile} />
          </div>
        )}
        {sidebarTab === 'bookmarks' && corePlugins.bookmarks && (
          <div className="flex-1 overflow-hidden">
            <BookmarksPanel
              onOpenFile={onOpenFile}
              onOpenInNewTab={onOpenInNewTab}
              onRevealFolder={onRevealFolder}
              onOpenSearch={onOpenSearch}
            />
          </div>
        )}
        {sidebarTab === 'tags' && corePlugins['tag-pane'] && (
          <div className="flex-1 overflow-hidden">
            <TagPanel onOpenSearch={onOpenSearch} />
          </div>
        )}
      </div>

      {/* Urano Bottom Vault Switcher (⌄ prueba) & Action Icons (? y ⚙) */}
      <div className="p-2 border-t border-urano-border bg-urano-sidebar flex items-center justify-between text-xs text-urano-muted shrink-0">
        <button
          onClick={onVaultSwitcherClick}
          className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-urano-hover hover:text-urano-text text-urano-text font-medium max-w-[145px] truncate transition-colors text-left"
          title={t('app.sidebar.vaultSwitcher')}
        >
          <ChevronDown size={14} className="text-orange-500 shrink-0" />
          <span className="truncate">{vaultName || t('app.vaultMenu.defaultVaultName')}</span>
        </button>

        <div className="flex items-center gap-0.5 text-urano-muted">
          <button
            onClick={onHelpClick}
            title={t('app.sidebar.help')}
            className="p-1.5 hover:text-urano-text hover:bg-urano-hover rounded transition-colors"
          >
            <HelpCircle size={15} />
          </button>
          <button
            onClick={onOpenSettings}
            title={t('app.sidebar.settingsTitle')}
            aria-label={t('app.ribbon.settings')}
            className="p-1.5 hover:text-urano-text hover:bg-urano-hover rounded transition-colors"
          >
            <Settings size={15} />
          </button>
        </div>
      </div>
    </aside>
  );
};
