import React from 'react';
import {
  FolderOpen,
  FilePlus,
  FolderPlus,
  RotateCw,
  Search,
  GitFork,
  Settings,
  PanelLeft,
  ArrowLeftRight,
  RefreshCw,
  HelpCircle,
  FileSearch,
  Grid2X2,
  Calendar,
  Copy,
  Terminal,
  LayoutList,
  Bookmark,
  BookOpen,
  Code,
  FolderInput,
  Merge,
  History,
  ZoomIn,
  ZoomOut,
  Maximize,
  ExternalLink,
  Bold,
  Italic,
  Highlighter,
  Link,
  Trash2,
  Shuffle,
  Sparkles,
  SlidersHorizontal,
  Edit2,
  PlusCircle,
  X,
  Undo2,
  ArrowLeft,
  ArrowRight,
  Save,
  Clock,
  Tags,
  LayoutDashboard,
  Presentation,
  FileInput,
  Mic,
  Square,
  Globe,
} from 'lucide-react';
import type { SidebarTab } from '../components/layout/LeftSidebar';
import { startRecording, stopRecording } from '../services/audioRecorder';
import type { CommandItem } from '../components/palette/CommandPalette';
import { useVaultStore } from '../stores/vaultStore';
import type { useT } from '../stores/localeStore';
import type { UranoSettings } from '../stores/settingsStore';
import type { useNoticeStore } from '../components/common/Notice';

type Setter<T> = React.Dispatch<React.SetStateAction<T>>;
type Action = () => void | Promise<unknown>;

/** Everything the command list needs from the main window (state, setters and handlers). */
export interface PaletteCommandContext {
  t: ReturnType<typeof useT>;
  settings: UranoSettings;
  corePlugins: UranoSettings['corePlugins'];
  activeFile: string | null;
  activeVault: string | null;
  activeTabId: string;
  shortcutsRef: React.MutableRefObject<{ reload: () => void }>;
  setPaletteMode: Setter<'commands' | 'files'>;
  setPaletteOpen: Setter<boolean>;
  setShowLeftSidebar: Setter<boolean>;
  setSidebarTab: Setter<SidebarTab>;
  setShowBacklinks: Setter<boolean>;
  setShowFileRecoveryModal: Setter<boolean>;
  showNotice: ReturnType<typeof useNoticeStore.getState>['showNotice'];
  openSettings: (tabId?: string) => void;
  refreshTree: () => Promise<unknown>;
  triggerSync: (vaultPath: string) => Promise<unknown> | void;
  saveCurrentFile: () => Promise<unknown>;
  toggleEmbeddedBacklinksForNote: (filePath: string, defaultVisible: boolean) => void;
  openMergeModalForFile: (sourcePath: string) => void;
  dispatchEditorCommand: (command: string) => void;
  toggleReadingView: () => void;
  toggleSourceMode: () => void;
  handleCreateUntitledNote: Action;
  handleOpenGraphTab: Action;
  handleCreateCanvas: Action;
  handleOpenDailyNote: Action;
  handleOpenPrevDailyNote: Action;
  handleOpenNextDailyNote: Action;
  handleOpenTemplateModal: Action;
  handleInsertCurrentDate: Action;
  handleInsertCurrentTime: Action;
  handleCreateBase: Action;
  handleCreateNewTab: Action;
  handleCloseTab: (tabId: string) => void;
  handleUndoCloseTab: Action;
  handleCycleTab: (delta: 1 | -1) => void;
  handleToggleFullscreen: Action;
  handleCreateRootFolder: Action;
  handleStartRenameActiveFile: Action;
  handleOpenFolderDialog: Action;
  handleHelpClick: Action;
  handleOpenInDefaultApp: Action;
  handleOpenExternalFile: Action;
  handleAdjustZoom: (mode: 'in' | 'out' | 'reset') => void;
  handleNavigateBack: Action;
  handleNavigateForward: Action;
  handleSplitUnavailable: Action;
  handleCreateUniqueNote: Action;
  handleOpenRandomNote: Action;
  handleShowProperties: Action;
  handleShowTags: Action;
  handleManageWorkspaces: Action;
  handleSaveWorkspace: Action;
  handleStartSlides: Action;
  handleImportMarkdown: Action;
  handleOpenWebTab: (url?: string) => void;
}

/**
 * Registered commands for the Command Palette (Ctrl+P), Pinned Commands and Hotkeys.
 * Commands owned by a disabled core plugin are filtered out.
 */
export function buildPaletteCommands(ctx: PaletteCommandContext): CommandItem[] {
  const {
    t,
    settings,
    corePlugins,
    activeFile,
    activeVault,
    activeTabId,
    shortcutsRef,
    setPaletteMode,
    setPaletteOpen,
    setShowLeftSidebar,
    setSidebarTab,
    setShowBacklinks,
    setShowFileRecoveryModal,
    showNotice,
    openSettings,
    refreshTree,
    triggerSync,
    saveCurrentFile,
    toggleEmbeddedBacklinksForNote,
    openMergeModalForFile,
    dispatchEditorCommand,
    toggleReadingView,
    toggleSourceMode,
    handleCreateUntitledNote,
    handleOpenGraphTab,
    handleCreateCanvas,
    handleOpenDailyNote,
    handleOpenPrevDailyNote,
    handleOpenNextDailyNote,
    handleOpenTemplateModal,
    handleInsertCurrentDate,
    handleInsertCurrentTime,
    handleCreateBase,
    handleCreateNewTab,
    handleCloseTab,
    handleUndoCloseTab,
    handleCycleTab,
    handleToggleFullscreen,
    handleCreateRootFolder,
    handleStartRenameActiveFile,
    handleOpenFolderDialog,
    handleHelpClick,
    handleOpenInDefaultApp,
    handleOpenExternalFile,
    handleAdjustZoom,
    handleNavigateBack,
    handleNavigateForward,
    handleSplitUnavailable,
    handleCreateUniqueNote,
    handleOpenRandomNote,
    handleShowProperties,
  } = ctx;

  return [
    {
      id: 'command-palette:open',
      name: t('commands.commandPalette.open'),
      shortcut: 'Ctrl+P',
      icon: <Terminal size={15} />,
      action: () => {
        setPaletteMode('commands');
        setPaletteOpen(true);
      },
    },
    {
      id: 'file-explorer:new-note',
      name: t('commands.fileExplorer.newNote'),
      shortcut: 'Ctrl+N',
      icon: <FilePlus size={15} />,
      action: handleCreateUntitledNote,
    },
    {
      id: 'quick-switcher:open',
      name: t('commands.quickSwitcher.open'),
      shortcut: 'Ctrl+O',
      icon: <FileSearch size={15} />,
      action: () => {
        setPaletteMode('files');
        setPaletteOpen(true);
      },
    },
    {
      id: 'global-search:open',
      name: t('commands.globalSearch.open'),
      shortcut: 'Ctrl+Shift+F',
      icon: <Search size={15} />,
      action: () => {
        setShowLeftSidebar(true);
        setSidebarTab('search');
      },
    },
    {
      id: 'graph:open',
      name: t('commands.graph.open'),
      shortcut: 'Ctrl+G',
      icon: <GitFork size={15} />,
      action: handleOpenGraphTab,
    },
    {
      id: 'canvas:new',
      name: t('commands.canvas.new'),
      icon: <Grid2X2 size={15} />,
      action: handleCreateCanvas,
    },
    {
      id: 'daily-notes:today',
      name: t('commands.dailyNotes.today'),
      icon: <Calendar size={15} />,
      action: handleOpenDailyNote,
    },
    {
      id: 'daily-notes:prev',
      name: t('commands.dailyNotes.prev'),
      icon: <Calendar size={15} />,
      action: handleOpenPrevDailyNote,
    },
    {
      id: 'daily-notes:next',
      name: t('commands.dailyNotes.next'),
      icon: <Calendar size={15} />,
      action: handleOpenNextDailyNote,
    },
    {
      id: 'templates:insert',
      name: t('commands.templates.insert'),
      icon: <Copy size={15} />,
      action: handleOpenTemplateModal,
    },
    {
      id: 'templates:insert-current-date',
      name: t('commands.templates.insertCurrentDate'),
      icon: <Calendar size={15} />,
      action: handleInsertCurrentDate,
    },
    {
      id: 'templates:insert-current-time',
      name: t('commands.templates.insertCurrentTime'),
      icon: <Clock size={15} />,
      action: handleInsertCurrentTime,
    },
    {
      id: 'bases:new',
      name: t('commands.bases.new'),
      icon: <LayoutList size={15} />,
      action: handleCreateBase,
    },
    {
      id: 'workspace:new-tab',
      name: t('commands.workspace.newTab'),
      shortcut: 'Ctrl+T',
      icon: <PlusCircle size={15} />,
      action: () => handleCreateNewTab(),
    },
    {
      id: 'workspace:close-tab',
      name: t('commands.workspace.closeTab'),
      shortcut: 'Ctrl+W',
      icon: <X size={15} />,
      action: () => handleCloseTab(activeTabId),
    },
    {
      id: 'workspace:undo-close-tab',
      name: t('commands.workspace.undoCloseTab'),
      shortcut: 'Ctrl+Shift+T',
      icon: <Undo2 size={15} />,
      action: handleUndoCloseTab,
    },
    {
      id: 'workspace:next-tab',
      name: t('commands.workspace.nextTab'),
      shortcut: 'Ctrl+Tab',
      icon: <ArrowRight size={15} />,
      action: () => handleCycleTab(1),
    },
    {
      id: 'workspace:previous-tab',
      name: t('commands.workspace.previousTab'),
      shortcut: 'Ctrl+Shift+Tab',
      icon: <ArrowLeft size={15} />,
      action: () => handleCycleTab(-1),
    },
    {
      id: 'workspace:toggle-fullscreen',
      name: t('commands.workspace.toggleFullscreen'),
      shortcut: 'F11',
      icon: <Maximize size={15} />,
      action: () => void handleToggleFullscreen(),
    },
    {
      id: 'workspace:toggle-left-sidebar',
      name: t('commands.workspace.toggleLeftSidebar'),
      icon: <PanelLeft size={15} />,
      action: () => setShowLeftSidebar((prev) => !prev),
    },
    {
      id: 'workspace:toggle-backlinks',
      name: t('commands.workspace.toggleBacklinks'),
      shortcut: 'Ctrl+Shift+B',
      icon: <ArrowLeftRight size={15} />,
      action: () => setShowBacklinks((prev) => !prev),
    },
    {
      id: 'backlink:toggle-in-document',
      name: t('commands.workspace.toggleBacklinksInDocument'),
      icon: <ArrowLeftRight size={15} />,
      action: () => {
        if (!corePlugins.backlink || !activeFile || !activeFile.toLowerCase().endsWith('.md')) return;
        toggleEmbeddedBacklinksForNote(activeFile, settings.backlinkInDocument);
      },
    },
    {
      id: 'outgoing-link:open',
      name: t('commands.outgoingLink.open'),
      icon: <ExternalLink size={15} />,
      action: () => setShowBacklinks(true),
    },
    {
      id: 'file-explorer:new-folder',
      name: t('commands.fileExplorer.newFolder'),
      icon: <FolderPlus size={15} />,
      action: handleCreateRootFolder,
    },
    {
      id: 'file-explorer:rename-file',
      name: t('commands.fileExplorer.renameFile'),
      shortcut: 'F2',
      icon: <Edit2 size={15} />,
      action: handleStartRenameActiveFile,
    },
    {
      id: 'file-explorer:refresh',
      name: t('commands.fileExplorer.refresh'),
      icon: <RotateCw size={15} />,
      action: () => refreshTree(),
    },
    {
      id: 'sync:now',
      name: t('commands.sync.now'),
      icon: <RefreshCw size={15} />,
      action: () => {
        if (activeVault) triggerSync(activeVault);
      },
    },
    {
      id: 'app:open-vault',
      name: t('commands.app.openVault'),
      icon: <FolderOpen size={15} />,
      action: handleOpenFolderDialog,
    },
    {
      id: 'app:open-settings',
      name: t('commands.app.openSettings'),
      shortcut: 'Ctrl+,',
      icon: <Settings size={15} />,
      action: () => openSettings(),
    },
    {
      id: 'app:open-help',
      name: t('commands.app.openHelp'),
      shortcut: 'F1',
      icon: <HelpCircle size={15} />,
      action: handleHelpClick,
    },
    {
      id: 'app:open-in-default-app',
      name: t('commands.app.openInDefaultApp'),
      icon: <ExternalLink size={15} />,
      action: () => void handleOpenInDefaultApp(),
    },
    {
      id: 'app:open-external-file',
      name: t('commands.app.openExternalFile'),
      icon: <FolderOpen size={15} />,
      action: () => void handleOpenExternalFile(),
    },
    {
      id: 'app:zoom-in',
      name: t('commands.app.zoomIn'),
      shortcut: 'Ctrl+=',
      icon: <ZoomIn size={15} />,
      action: () => handleAdjustZoom('in'),
    },
    {
      id: 'app:zoom-out',
      name: t('commands.app.zoomOut'),
      shortcut: 'Ctrl+-',
      icon: <ZoomOut size={15} />,
      action: () => handleAdjustZoom('out'),
    },
    {
      id: 'app:reset-zoom',
      name: t('commands.app.resetZoom'),
      shortcut: 'Ctrl+0',
      icon: <RotateCw size={15} />,
      action: () => handleAdjustZoom('reset'),
    },
    {
      id: 'app:reload',
      name: t('commands.app.reload'),
      shortcut: 'Ctrl+R',
      icon: <RotateCw size={15} />,
      action: () => shortcutsRef.current.reload(),
    },
    {
      id: 'app:go-back',
      name: t('commands.app.goBack'),
      shortcut: 'Alt+←',
      icon: <ArrowLeft size={15} />,
      action: handleNavigateBack,
    },
    {
      id: 'app:go-forward',
      name: t('commands.app.goForward'),
      shortcut: 'Alt+→',
      icon: <ArrowRight size={15} />,
      action: handleNavigateForward,
    },
    {
      id: 'markdown:toggle-preview',
      name: t('commands.editor.toggleReadingView', { defaultValue: 'Markdown: Alternar vista de lectura' }),
      shortcut: 'Ctrl+E',
      icon: <BookOpen size={15} />,
      action: toggleReadingView,
    },
    {
      id: 'editor:toggle-source',
      name: t('commands.editor.toggleSourceMode', { defaultValue: 'Editor: Alternar código fuente / vista previa en vivo' }),
      icon: <Code size={15} />,
      action: toggleSourceMode,
    },
    {
      id: 'editor:save-file',
      name: t('commands.editor.saveFile'),
      shortcut: 'Ctrl+S',
      icon: <Save size={15} />,
      action: () => void saveCurrentFile(),
    },
    {
      id: 'editor:toggle-bold',
      name: t('commands.editor.toggleBold'),
      shortcut: 'Ctrl+B',
      icon: <Bold size={15} />,
      action: () => dispatchEditorCommand('toggle-bold'),
    },
    {
      id: 'editor:toggle-italics',
      name: t('commands.editor.toggleItalics'),
      shortcut: 'Ctrl+I',
      icon: <Italic size={15} />,
      action: () => dispatchEditorCommand('toggle-italics'),
    },
    {
      id: 'editor:toggle-highlight-yellow',
      name: t('commands.editor.toggleHighlightYellow'),
      icon: <Highlighter size={15} />,
      action: () => dispatchEditorCommand('toggle-highlight-yellow'),
    },
    {
      id: 'editor:toggle-highlight-blue',
      name: t('commands.editor.toggleHighlightBlue'),
      icon: <Highlighter size={15} />,
      action: () => dispatchEditorCommand('toggle-highlight-blue'),
    },
    {
      id: 'editor:insert-link',
      name: t('commands.editor.insertLink'),
      shortcut: 'Ctrl+K',
      icon: <Link size={15} />,
      action: () => dispatchEditorCommand('insert-link'),
    },
    {
      id: 'editor:delete-line',
      name: t('commands.editor.deleteLine'),
      shortcut: 'Ctrl+D',
      icon: <Trash2 size={15} />,
      action: () => dispatchEditorCommand('delete-line'),
    },
    {
      id: 'editor:open-link-in-new-tab',
      name: t('commands.editor.openLinkInNewTab'),
      shortcut: 'Ctrl+Enter',
      icon: <PlusCircle size={15} />,
      action: () => dispatchEditorCommand('open-link-in-new-tab'),
    },
    {
      id: 'editor:open-link-split',
      name: t('commands.editor.openLinkSplit'),
      shortcut: 'Ctrl+Alt+Enter',
      icon: <ArrowLeftRight size={15} />,
      action: handleSplitUnavailable,
    },
    {
      id: 'app:sync-config',
      name: t('commands.app.syncConfig'),
      icon: <Settings size={15} />,
      action: () => openSettings('sync'),
    },
    {
      id: 'note-composer:extract',
      name: t('commands.noteComposer.extract'),
      icon: <FolderInput size={15} />,
      action: () => window.dispatchEvent(new CustomEvent('urano-note-composer-extract-selection')),
    },
    {
      id: 'note-composer:extract-heading',
      name: t('commands.noteComposer.extractHeading'),
      icon: <FolderInput size={15} />,
      action: () => window.dispatchEvent(new CustomEvent('urano-note-composer-extract-heading')),
    },
    {
      id: 'note-composer:merge',
      name: t('commands.noteComposer.merge'),
      icon: <Merge size={15} />,
      action: () => {
        if (activeFile && activeFile.toLowerCase().endsWith('.md')) {
          openMergeModalForFile(activeFile);
        }
      },
    },
    {
      id: 'zk-prefixer:open',
      name: t('commands.zkPrefixer.open'),
      icon: <Sparkles size={15} />,
      action: () => void handleCreateUniqueNote(),
    },
    {
      id: 'random-note:open',
      name: t('commands.randomNote.open'),
      icon: <Shuffle size={15} />,
      action: handleOpenRandomNote,
    },
    {
      id: 'properties:open',
      name: t('commands.properties.open'),
      icon: <SlidersHorizontal size={15} />,
      action: handleShowProperties,
    },
    {
      id: 'file-recovery:open',
      name: t('commands.fileRecovery.open'),
      icon: <History size={15} />,
      action: () => setShowFileRecoveryModal(true),
    },
    {
      id: 'bookmarks:open',
      name: t('commands.bookmarks.open'),
      icon: <Bookmark size={15} />,
      action: () => {
        const { activeFile: curFile, activeFileName: curName, isBookmarked: checkBm, toggleBookmark: toggleBm } =
          useVaultStore.getState();
        if (curFile) {
          const wasBookmarked = checkBm(curFile, 'file');
          const cleanName = (curName || '').replace(/\.(md|markdown|canvas|base)$/i, '') || undefined;
          toggleBm({ type: 'file', path: curFile, title: cleanName });
          showNotice(
            wasBookmarked
              ? t('fileTree.notices.bookmarkRemoved')
              : t('fileTree.notices.bookmarkAdded'),
            2000,
            'info'
          );
        } else {
          setShowLeftSidebar(true);
          setSidebarTab('bookmarks');
        }
      },
    },
    {
      id: 'tag-pane:open',
      name: t('commands.tagPane.open'),
      icon: <Tags size={15} />,
      action: ctx.handleShowTags,
    },
    {
      id: 'workspaces:open',
      name: t('commands.workspaces.open'),
      icon: <LayoutDashboard size={15} />,
      action: ctx.handleManageWorkspaces,
    },
    {
      id: 'workspaces:save',
      name: t('commands.workspaces.save'),
      icon: <Save size={15} />,
      action: ctx.handleSaveWorkspace,
    },
    {
      id: 'slides:start',
      name: t('commands.slides.start'),
      icon: <Presentation size={15} />,
      action: ctx.handleStartSlides,
    },
    {
      id: 'markdown-importer:open',
      name: t('commands.markdownImporter.open'),
      icon: <FileInput size={15} />,
      action: ctx.handleImportMarkdown,
    },
    {
      id: 'audio-recorder:start',
      name: t('commands.audioRecorder.start'),
      icon: <Mic size={15} />,
      action: () => void startRecording(),
    },
    {
      id: 'audio-recorder:stop',
      name: t('commands.audioRecorder.stop'),
      icon: <Square size={15} />,
      action: () => void stopRecording(),
    },
    {
      id: 'webviewer:open',
      name: t('commands.webviewer.open'),
      icon: <Globe size={15} />,
      action: () => ctx.handleOpenWebTab(),
    },
  ].filter((cmd) => {
    // Commands owned by a disabled core plugin disappear (Urano behaviour)
    if (cmd.id.startsWith('canvas:')) return corePlugins.canvas;
    if (cmd.id.startsWith('daily-notes:')) return corePlugins['daily-notes'];
    if (cmd.id.startsWith('templates:')) return corePlugins.templates;
    if (cmd.id.startsWith('quick-switcher:')) return corePlugins.switcher;
    if (cmd.id.startsWith('global-search:')) return corePlugins['global-search'];
    if (cmd.id.startsWith('sync:')) return corePlugins.sync;
    if (cmd.id.startsWith('graph:')) return corePlugins.graph;
    if (cmd.id.startsWith('bases:')) return corePlugins.bases;
    if (cmd.id.startsWith('command-palette:')) return corePlugins['command-palette'];
    if (cmd.id.startsWith('file-explorer:')) return corePlugins['file-explorer'];
    if (cmd.id.startsWith('note-composer:')) return corePlugins['note-composer'];
    if (cmd.id.startsWith('zk-prefixer:')) return corePlugins['zk-prefixer'];
    if (cmd.id.startsWith('random-note:')) return corePlugins['random-note'];
    if (cmd.id.startsWith('properties:')) return corePlugins.properties;
    if (cmd.id.startsWith('outgoing-link:')) return corePlugins['outgoing-link'] && corePlugins.backlink;
    if (cmd.id.startsWith('file-recovery:')) return corePlugins['file-recovery'];
    if (cmd.id.startsWith('bookmarks:')) return corePlugins.bookmarks;
    if (cmd.id.startsWith('tag-pane:')) return corePlugins['tag-pane'];
    if (cmd.id.startsWith('workspaces:')) return corePlugins.workspaces;
    if (cmd.id.startsWith('slides:')) return corePlugins.slides;
    if (cmd.id.startsWith('markdown-importer:')) return corePlugins['markdown-importer'];
    if (cmd.id.startsWith('audio-recorder:')) return corePlugins['audio-recorder'];
    if (cmd.id.startsWith('webviewer:')) return corePlugins.webviewer;
    if (cmd.id === 'workspace:toggle-backlinks' || cmd.id === 'backlink:toggle-in-document') {
      return corePlugins.backlink;
    }
    return true;
  });
}
