import React from 'react';
import {
  Calendar,
  Copy,
  FileInput,
  FileSearch,
  GitFork,
  Globe,
  Grid2X2,
  LayoutDashboard,
  LayoutList,
  Mic,
  PanelLeft,
  Presentation,
  RefreshCw,
  Settings,
  Terminal,
} from 'lucide-react';
import { Tooltip } from '../common/Tooltip';
import { UranoLogo } from '../common/UranoLogo';
import { useT } from '../../stores/localeStore';
import type { UranoSettings } from '../../stores/settingsStore';

interface RibbonProps {
  ribbonItems: UranoSettings['ribbonItems'];
  corePlugins: UranoSettings['corePlugins'];
  showLeftSidebar: boolean;
  activeTabId: string;
  isSyncing: boolean;
  isRecording: boolean;
  onShowSidebar: () => void;
  onOpenQuickSwitcher: () => void;
  onOpenCommandPalette: () => void;
  onOpenGraph: () => void;
  onCreateCanvas: () => void;
  onOpenDailyNote: () => void;
  onOpenTemplates: () => void;
  onCreateBase: () => void;
  onSyncNow: () => void;
  onStartSlides: () => void;
  onManageWorkspaces: () => void;
  onToggleRecording: () => void;
  onImportMarkdown: () => void;
  onOpenWebViewer: () => void;
  onOpenSettings: () => void;
}

/** Urano Left Ribbon (.side-dock-ribbon): configurable actions with dark tooltips. */
export const Ribbon: React.FC<RibbonProps> = ({
  ribbonItems,
  corePlugins,
  showLeftSidebar,
  activeTabId,
  isSyncing,
  isRecording,
  onShowSidebar,
  onOpenQuickSwitcher,
  onOpenCommandPalette,
  onOpenGraph,
  onCreateCanvas,
  onOpenDailyNote,
  onOpenTemplates,
  onCreateBase,
  onSyncNow,
  onStartSlides,
  onManageWorkspaces,
  onToggleRecording,
  onImportMarkdown,
  onOpenWebViewer,
  onOpenSettings,
}) => {
  const t = useT();

  const renderRibbonAction = (itemId: string) => {
    switch (itemId) {
      case 'switcher':
        return corePlugins.switcher ? (
          <Tooltip key="switcher" content={t('app.ribbon.openQuickSwitcher')} shortcut="Ctrl+O" position="right">
            <button
              onClick={onOpenQuickSwitcher}
              className="side-dock-ribbon-action"
            >
              <FileSearch size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'graph':
        return corePlugins.graph ? (
          <Tooltip key="graph" content={t('app.ribbon.openGraphView')} shortcut="Ctrl+G" position="right">
            <button
              onClick={onOpenGraph}
              className={`side-dock-ribbon-action ${activeTabId === 'workspace-graph-view' ? 'is-active' : ''}`}
            >
              <GitFork size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'canvas':
        return corePlugins.canvas ? (
          <Tooltip key="canvas" content={t('app.ribbon.createNewCanvas')} position="right">
            <button onClick={onCreateCanvas} className="side-dock-ribbon-action">
              <Grid2X2 size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'daily-notes':
        return corePlugins['daily-notes'] ? (
          <Tooltip key="daily-notes" content={t('app.ribbon.openDailyNote')} position="right">
            <button onClick={onOpenDailyNote} className="side-dock-ribbon-action">
              <Calendar size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'templates':
        return corePlugins.templates ? (
          <Tooltip key="templates" content={t('app.ribbon.insertTemplate')} position="right">
            <button onClick={onOpenTemplates} className="side-dock-ribbon-action">
              <Copy size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'command-palette':
        return corePlugins['command-palette'] ? (
          <Tooltip key="command-palette" content={t('app.ribbon.openCommandPalette')} shortcut="Ctrl+P" position="right">
            <button
              onClick={onOpenCommandPalette}
              className="side-dock-ribbon-action"
            >
              <Terminal size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'bases':
        return corePlugins.bases ? (
          <Tooltip key="bases" content={t('app.ribbon.createNewBase')} position="right">
            <button onClick={onCreateBase} className="side-dock-ribbon-action">
              <LayoutList size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'sync':
        return corePlugins.sync ? (
          <Tooltip key="sync" content={t('app.ribbon.syncNow')} position="right">
            <button
              onClick={onSyncNow}
              className="side-dock-ribbon-action hover:text-sky-400"
            >
              <RefreshCw size={17} className={isSyncing ? 'animate-spin text-sky-400' : ''} />
            </button>
          </Tooltip>
        ) : null;
      case 'slides':
        return corePlugins.slides ? (
          <Tooltip key="slides" content={t('app.ribbon.startSlides')} position="right">
            <button onClick={onStartSlides} className="side-dock-ribbon-action">
              <Presentation size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'workspaces':
        return corePlugins.workspaces ? (
          <Tooltip key="workspaces" content={t('app.ribbon.manageWorkspaces')} position="right">
            <button onClick={onManageWorkspaces} className="side-dock-ribbon-action">
              <LayoutDashboard size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'markdown-importer':
        return corePlugins['markdown-importer'] ? (
          <Tooltip key="markdown-importer" content={t('app.ribbon.importMarkdown')} position="right">
            <button onClick={onImportMarkdown} className="side-dock-ribbon-action">
              <FileInput size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'webviewer':
        return corePlugins.webviewer ? (
          <Tooltip key="webviewer" content={t('app.ribbon.openWebViewer')} position="right">
            <button onClick={onOpenWebViewer} className="side-dock-ribbon-action">
              <Globe size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'audio-recorder':
        return corePlugins['audio-recorder'] ? (
          <Tooltip
            key="audio-recorder"
            content={t(isRecording ? 'audioRecorder.stop' : 'app.ribbon.recordAudio')}
            position="right"
          >
            <button
              onClick={onToggleRecording}
              className={`side-dock-ribbon-action ${isRecording ? 'is-active text-red-400' : ''}`}
            >
              <Mic size={18} />
            </button>
          </Tooltip>
        ) : null;
      default:
        return null;
    }
  };

  return (
    <div className="side-dock-ribbon">
      {/* Logo at the top */}
      <div className="mb-2 p-1 flex items-center justify-center">
        <UranoLogo size={22} className="hover:scale-105 transition-transform" />
      </div>

      {/* Toggle sidebar button if sidebar is currently collapsed */}
      {!showLeftSidebar && (
        <Tooltip content={t('app.ribbon.showSidebar')} position="right">
          <button
            onClick={onShowSidebar}
            className="side-dock-ribbon-action text-urano-muted hover:text-urano-text"
          >
            <PanelLeft size={18} />
          </button>
        </Tooltip>
      )}

      {/* Dynamic Ribbon Items according to user configuration and order */}
      {(ribbonItems || [])
        .filter((item) => item.visible)
        .map((item) => renderRibbonAction(item.id))}

      <div className="flex-1" />

      {/* Settings (Ctrl+,) at Bottom of Ribbon — only shown when left sidebar is collapsed */}
      {!showLeftSidebar && (
        <Tooltip content={t('app.ribbon.settings')} shortcut="Ctrl+," position="right">
          <button
            onClick={onOpenSettings}
            aria-label={t('app.ribbon.settings')}
            className="side-dock-ribbon-action mb-1 text-urano-muted hover:text-urano-text"
          >
            <Settings size={18} />
          </button>
        </Tooltip>
      )}
    </div>
  );
};
