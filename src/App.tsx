import React, { Suspense, useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  useVaultStore,
} from './stores/vaultStore';
import {
  TabHistoryEntry,
} from './utils/navHistoryUtils';
import { useSyncStore } from './stores/syncStore';
import { TabBar, TabItem } from './components/tabs/TabBar';
import { ViewHeader, ViewMode } from './components/layout/ViewHeader';
import { Editor, getActiveEditorView } from './components/editor/Editor';
import { EditorErrorBoundary } from './components/editor/EditorErrorBoundary';
import { ImageView } from './components/image/ImageView';
import { openExternalUrl } from './editor/liveMarkdown';
import { isImagePath } from './services/storageAdapter';
import {
  getRelativeVaultPath,
  getRelativeVaultFolderSegments,
  isSamePath,
  normalizePath,
} from './utils/pathUtils';
import { TemplateModal } from './components/templates/TemplateModal';
import type { NoteComposerModalRequest } from './components/noteComposer/NoteComposerModal';
import { MicrophoneModal } from './components/common/MicrophoneModal';
import { UpdateLinksModal } from './components/common/UpdateLinksModal';
import { URANO_REVEAL_FOLDER_EVENT } from './utils/bookmarksUtils';
import { BacklinksPanel, countNotesLinkingTo } from './components/backlinks/BacklinksPanel';
import { CommandPalette, CommandItem } from './components/palette/CommandPalette';
import { StatusBar } from './components/layout/StatusBar';
import {
  getConfigFolder,
  useSettingsStore,
} from './stores/settingsStore';
import { useLocaleStore, useT } from './stores/localeStore';
import { WindowControls } from './components/layout/WindowControls';
import { Ribbon } from './components/layout/Ribbon';
import { LeftSidebar, type SidebarTab } from './components/layout/LeftSidebar';
import { EmptyTabState } from './components/layout/EmptyTabState';
import { NoticeContainer, useNoticeStore } from './components/common/Notice';
import { VaultManagerModal } from './components/vault/VaultManagerModal';
import { VaultSwitcherPopover } from './components/vault/VaultSwitcherPopover';
import { PagePreviewPopover } from './components/preview/PagePreviewPopover';
import { ProgressBarScreen } from './components/common/ProgressBarScreen';
import { buildPaletteCommands } from './app/paletteCommands';
import {
  useGlobalShortcuts,
  createNoopShortcutHandlers,
  type ShortcutHandlers,
} from './app/useGlobalShortcuts';
import {
  useDriveAutoSync,
  useFileRecoveryTicker,
  useReloadFilesRewrittenElsewhere,
} from './app/useBackgroundTasks';
import { useVaultFileWatcher } from './app/useVaultFileWatcher';
import { useTabPersistence } from './app/useTabPersistence';
import { useMainWindowLifecycle } from './app/useMainWindowLifecycle';
import { useTabFileEvents } from './app/useTabFileEvents';
import { useStartupTasks } from './app/useStartupTasks';
import { useWindowAppearance } from './app/useWindowAppearance';
import { useTabNavigation } from './app/useTabNavigation';
import { useTabActions } from './app/useTabActions';
import { useTemplateActions } from './app/useTemplateActions';
import { useNoteCommands } from './app/useNoteCommands';
import { useWebViewerTabs } from './app/useWebViewerTabs';
import { useWorkspaces } from './app/useWorkspaces';
import { startRecording, stopRecording, useAudioRecorderStore } from './services/audioRecorder';
import { RecordingIndicator } from './components/audio/RecordingIndicator';
import type { WorkspaceTabState } from './app/workspaceTabs';
import { WhenOpened, lazyView } from './components/common/lazyView';

// Loaded when they are used for the first time, so they do not slow down the start
const GraphView = lazyView(() => import('./components/graph/GraphView'), 'GraphView');
const CanvasView = lazyView(() => import('./components/canvas/CanvasView'), 'CanvasView');
const BaseView = lazyView(() => import('./components/base/BaseView'), 'BaseView');
const WebViewerView = lazyView(() => import('./components/webviewer/WebViewerView'), 'WebViewerView');
const FileRecoveryModal = lazyView(() => import('./components/recovery/FileRecoveryModal'), 'FileRecoveryModal');
const MarkdownImporterModal = lazyView(() => import('./components/importer/MarkdownImporterModal'), 'MarkdownImporterModal');
const SlidesPresentation = lazyView(() => import('./components/slides/SlidesPresentation'), 'SlidesPresentation');
const WorkspacesModal = lazyView(() => import('./components/workspaces/WorkspacesModal'), 'WorkspacesModal');
const SyncConfigModal = lazyView(() => import('./components/sync/SyncConfigModal'), 'SyncConfigModal');
const SyncLogsModal = lazyView(() => import('./components/sync/SyncLogsModal'), 'SyncLogsModal');
const SettingsModal = lazyView(() => import('./components/settings/SettingsModal'), 'SettingsModal');
const SettingsWindow = lazyView(() => import('./components/settings/SettingsWindow'), 'SettingsWindow');
const NoteComposerModal = lazyView(() => import('./components/noteComposer/NoteComposerModal'), 'NoteComposerModal');

const isSettingsWindow =
  typeof window !== 'undefined' &&
  (new URLSearchParams(window.location.search).get('window') === 'settings' ||
    window.location.hash.includes('window=settings'));

const MainApp: React.FC = () => {
  // Tabs State (Urano Workspace Leaf Tabs)
  const [tabs, setTabs] = useState<TabItem[]>([]);
  const tabsRef = useRef<TabItem[]>(tabs);
  tabsRef.current = tabs;
  const [activeTabId, setActiveTabId] = useState<string>('');
  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId),
    [tabs, activeTabId]
  );

  // Per tab navigation history (Urano leaf history: historyStack + currentIndex)
  const [navHistory, setNavHistory] = useState<Record<string, TabHistoryEntry>>({});
  // Stack of recently closed tabs for `workspace:undo-close-tab` (Ctrl+Shift+T)
  const closedTabsStackRef = useRef<TabItem[]>([]);

  // Live Preview / Reading View (Urano "Toggle reading view", Ctrl+E)
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const s = useSettingsStore.getState().settings;
    if (s.defaultViewMode === 'preview') return 'reading';
    return s.livePreview ? 'live-preview' : 'source';
  });
  // Ctrl+E / header button: Reading View <-> the editing mode used before it
  const lastEditingModeRef = useRef<Exclude<ViewMode, 'reading'>>(
    useSettingsStore.getState().settings.livePreview ? 'live-preview' : 'source'
  );
  const toggleReadingView = () => {
    const activeView = getActiveEditorView();
    if (activeView) {
      const liveDoc = activeView.state.doc.toString();
      if (liveDoc !== useVaultStore.getState().fileContent) {
        useVaultStore.getState().updateContent(liveDoc);
      }
    }
    setViewMode((mode) => {
      if (mode === 'reading') return lastEditingModeRef.current;
      lastEditingModeRef.current = mode;
      return 'reading';
    });
  };

  // Live Preview <-> Source Mode (raw Markdown)
  const toggleSourceMode = () =>
    setViewMode((mode) => (mode === 'source' ? 'live-preview' : 'source'));

  const handleChangeViewMode = (targetMode: ViewMode) => {
    const activeView = getActiveEditorView();
    if (activeView) {
      const liveDoc = activeView.state.doc.toString();
      if (liveDoc !== useVaultStore.getState().fileContent) {
        useVaultStore.getState().updateContent(liveDoc);
      }
    }
    if (targetMode !== 'reading') {
      lastEditingModeRef.current = targetMode;
    }
    setViewMode(targetMode);
  };

  // Settings → Editor → "Default view for new tabs" / "Default editing mode": a tab
  // that did not exist before opens in those modes (read when it opens, so changing
  // the settings applies to the next new tab without restarting).
  const knownTabIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(tabs.map((tab) => tab.id));
    const known = knownTabIdsRef.current;
    if (known && activeTabId && ids.has(activeTabId) && !known.has(activeTabId)) {
      const s = useSettingsStore.getState().settings;
      const editingMode = s.livePreview ? 'live-preview' : 'source';
      lastEditingModeRef.current = editingMode;
      setViewMode(s.defaultViewMode === 'preview' ? 'reading' : editingMode);
    }
    knownTabIdsRef.current = ids;
  }, [tabs, activeTabId]);

  // When true the next activeFile change navigates the current tab instead of
  // opening a new one (Urano navigates the leaf in place).
  const reuseActiveTabRef = useRef(false);
  // Suppresses re-recording history while stepping backward/forward via navHistory.
  const skipHistoryRecordRef = useRef(false);

  const tabState: WorkspaceTabState = {
    tabs,
    tabsRef,
    activeTabId,
    activeTab,
    navHistory,
    setTabs,
    setActiveTabId,
    setNavHistory,
    closedTabsStackRef,
    reuseActiveTabRef,
    skipHistoryRecordRef,
  };

  // Latest shortcut handlers (kept in a ref so the global listener never goes stale)
  const shortcutsRef = useRef<ShortcutHandlers>(createNoopShortcutHandlers());
  const paletteCommandsRef = useRef<CommandItem[]>([]);

  // Left Sidebar State (Toggle + tabs: files, search, bookmarks, tags)
  const [showLeftSidebar, setShowLeftSidebar] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('files');

  // UI Panels Toggles
  const [showBacklinks, setShowBacklinks] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const isSettingsOpen = useSettingsStore((s) => s.isOpen);
  const isSyncConfigOpen = useSyncStore((s) => s.showConfigModal);

  // Command Palette & Quick Switcher
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMode, setPaletteMode] = useState<'commands' | 'files'>('commands');

  const {
    activeVault,
    vaultName,
    recentVaults,
    activeFile,
    activeFileName,
    fileContent,
    fileTree,
    files: vaultFiles,
    isDirty,
    notesIndex,
    setVault,
    refreshTree,
    selectFile,
    updateContent,
    saveCurrentFile,
    createUntitledNote,
    openOrCreateWikilink,
    pendingRenamePrompt,
    resolvePendingRename,
    embeddedBacklinksOverrides,
    toggleEmbeddedBacklinksForNote,
    clearEmbeddedBacklinksOverrides,
    isLoading,
    loadingMessage,
    closeActiveFile,
  } = useVaultStore();

  const { triggerSync, isSyncing } = useSyncStore();
  const { showNotice } = useNoticeStore();
  const t = useT();


  // Settings (Urano-style modal, Ctrl+, / ⚙) — persisted in localStorage + .urano/settings.json
  const settings = useSettingsStore((s) => s.settings);
  const openSettings = useSettingsStore((s) => s.openSettings);
  const toggleSettings = useSettingsStore((s) => s.toggleSettings);
  const loadSettingsFromVault = useSettingsStore((s) => s.loadFromVault);
  const corePlugins = settings.corePlugins;

  // Template Picker Modal & Templates commands (insert template / current date / time)
  const {
    showTemplateModal,
    setShowTemplateModal,
    availableTemplates,
    openTemplateModalRef,
    handleOpenTemplateModal,
    handleInsertCurrentDate,
    handleInsertCurrentTime,
    handleInsertTemplate,
  } = useTemplateActions({
    activeFile,
    activeVault,
    t,
    showNotice,
    createUntitledNote,
    updateContent,
    saveCurrentFile,
  });

  // Vault Switcher popover & VaultManagerModal
  const [showVaultManager, setShowVaultManager] = useState(false);
  const [noteComposerRequest, setNoteComposerRequest] =
    useState<NoteComposerModalRequest | null>(null);
  const [showFileRecoveryModal, setShowFileRecoveryModal] = useState(false);
  const [vaultSwitcherAnchor, setVaultSwitcherAnchor] = useState<{ top: number; left: number } | null>(null);

  // Sincronización inicial de idioma para el corrector nativo
  useEffect(() => {
    const currentLang = useLocaleStore.getState().locale || useSettingsStore.getState().language || 'en';
    invoke('set_spellcheck_language', {
      lang: currentLang,
      enabled: useSettingsStore.getState().settings.spellcheck,
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load per-vault settings (.urano/settings.json) and sync timestamps whenever the vault changes
  useEffect(() => {
    if (activeVault) loadSettingsFromVault(activeVault);
    useSyncStore.getState().syncVaultContext(activeVault ?? null);
  }, [activeVault, loadSettingsFromVault]);

  useEffect(() => {
    clearEmbeddedBacklinksOverrides();
  }, [settings.backlinkInDocument, clearEmbeddedBacklinksOverrides]);

  useEffect(() => {
    const isTabEnabled = (tab: SidebarTab) => {
      if (tab === 'files') return corePlugins['file-explorer'];
      if (tab === 'search') return corePlugins['global-search'];
      if (tab === 'tags') return corePlugins['tag-pane'];
      return corePlugins.bookmarks;
    };
    if (!isTabEnabled(sidebarTab)) {
      const fallback = (['files', 'search', 'bookmarks', 'tags'] as const).find(isTabEnabled);
      if (fallback) setSidebarTab(fallback);
    }
  }, [
    corePlugins['file-explorer'],
    corePlugins['global-search'],
    corePlugins.bookmarks,
    corePlugins['tag-pane'],
    sidebarTab,
  ]);

  // Community language packs (<configDir>/locales/*.json) of the active vault
  const loadVaultLocales = useLocaleStore((s) => s.loadVaultLocales);
  useEffect(() => {
    void loadVaultLocales(activeVault ?? null);
  }, [activeVault, settings.configFolderOverride, loadVaultLocales]);

  useEffect(() => {
    const onFocus = () => {
      if (useSettingsStore.getState().isOpen) {
        const currentVault = useVaultStore.getState().activeVault;
        if (currentVault) void useLocaleStore.getState().loadVaultLocales(currentVault);
      }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  // Settings → General → "Learn how to add a new language to Urano." → open the locales folder
  const handleOpenLocalesFolder = useCallback(async () => {
    if (!activeVault) {
      openExternalUrl('https://github.com/FranciscoArias10/Urano#languages');
      return;
    }
    const configDir = getConfigFolder(useSettingsStore.getState().settings);
    try {
      const dir = await invoke<string>('get_custom_locales_dir', {
        vaultPath: activeVault,
        configDir,
      });
      await invoke('open_path', { path: dir });
    } catch (err) {
      console.warn('[Urano] No se pudo abrir la carpeta de idiomas:', err);
      showNotice(`${activeVault.replace(/[\\/]+$/, '')}/${configDir}/locales`, 4000, 'info');
    }
  }, [activeVault, showNotice]);

  // Storage backend, appearance, theme, window title and frame style from Settings
  const mainWindowTitle = useWindowAppearance({ settings, activeVault, activeFileName, vaultName });

  // On mount: restore previous vault, Google auth status, and optional CLI / URI callbacks
  const { isStartupLoading, isStartupFading, startupMessage } = useStartupTasks({ t, setVault });

  // Google Drive auto-sync: push the vault when ready, then pull periodically
  useDriveAutoSync(corePlugins, activeVault, vaultName);

  // Keep tabs and history pointing at renamed files, prune deleted ones, open welcome notes in Live Preview
  useTabFileEvents({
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
  });

  // Flush pending dirty edits before closing or unloading the main window
  useMainWindowLifecycle();

  // Restore tabs from localStorage when vault is loaded, and save them per vault
  useTabPersistence({
    activeVault,
    vaultReady: !isStartupLoading,
    tabs,
    t,
    setTabs,
    setActiveTabId,
    setNavHistory,
    selectFile,
    closeActiveFile,
  });

  // Note Composer merge opener & global event listeners
  const openMergeModalForFile = useCallback((sourcePath: string) => {
    setNoteComposerRequest({
      mode: 'merge',
      fromPath: sourcePath,
      onMerged: (mergedFromPath, targetPath, targetTitle) => {
        const existingTargetTab = tabsRef.current.find((tab) =>
          isSamePath(tab.filePath, targetPath)
        );
        setTabs((prev) => {
          const hasTargetTab = prev.some((tab) => isSamePath(tab.filePath, targetPath));
          if (hasTargetTab) {
            return prev
              .filter((tab) => !isSamePath(tab.filePath, mergedFromPath))
              .map((tab) =>
                isSamePath(tab.filePath, targetPath) ? { ...tab, isDirty: false } : tab
              );
          }
          return prev.map((tab) =>
            isSamePath(tab.filePath, mergedFromPath)
              ? { ...tab, filePath: targetPath, title: targetTitle, isDirty: false }
              : tab
          );
        });
        if (existingTargetTab) {
          setActiveTabId(existingTargetTab.id);
        }
      },
    });
  }, []);

  useEffect(() => {
    const onOpenNoteComposer = (e: Event) => {
      const detail = (e as CustomEvent<NoteComposerModalRequest>).detail;
      if (detail) {
        setNoteComposerRequest(detail);
      }
    };
    const onMergeNoteComposer = (e: Event) => {
      const detail = (e as CustomEvent<{ sourcePath?: string }>).detail;
      const target = detail?.sourcePath || activeFile;
      if (target && target.toLowerCase().endsWith('.md')) {
        openMergeModalForFile(target);
      }
    };
    window.addEventListener('urano-note-composer-open', onOpenNoteComposer);
    window.addEventListener('urano-note-composer-merge', onMergeNoteComposer);
    return () => {
      window.removeEventListener('urano-note-composer-open', onOpenNoteComposer);
      window.removeEventListener('urano-note-composer-merge', onMergeNoteComposer);
    };
  }, [activeFile, openMergeModalForFile]);

  // Listen for refresh tree events (e.g. toggling detectAllFileExtensions)
  useEffect(() => {
    const onRefresh = () => {
      refreshTree().catch(() => {});
    };
    window.addEventListener('urano:refresh-tree', onRefresh);
    return () => window.removeEventListener('urano:refresh-tree', onRefresh);
  }, [refreshTree]);

  // Refresh FileTree when file-listing settings change (including from standalone SettingsWindow)
  useEffect(() => {
    if (!activeVault) return;
    refreshTree().catch(() => {});
  }, [activeVault, settings.detectAllFileExtensions, settings.configFolderOverride, refreshTree]);

  // Periodic File Recovery snapshot ticker (recordSnapshot enforces fileRecoveryInterval internally)
  useFileRecoveryTicker(corePlugins, activeVault);

  // Pick up files created, changed or deleted by other programs
  useVaultFileWatcher(activeVault);

  // Reload notes restored from File Recovery in the standalone Settings window
  useReloadFilesRewrittenElsewhere();

  // Opening files into tabs, tab <-> activeFile sync, and per-tab back / forward history
  const {
    recordVisit,
    handleOpenFile,
    handleNavigateBack,
    handleNavigateForward,
    canGoBack,
    canGoForward,
  } = useTabNavigation({
    tabState,
    activeFile,
    activeFileName,
    isDirty,
    fileTree,
    activeVault,
    t,
    selectFile,
  });

  // Global Keyboard Shortcuts (Urano matching)
  useGlobalShortcuts({
    activeVault,
    shortcutsRef,
    paletteCommandsRef,
    openTemplateModalRef,
    lastEditingModeRef,
    setShowLeftSidebar,
    setSidebarTab,
    setViewMode,
  });

  const handleVaultSwitcherClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setVaultSwitcherAnchor((prev) =>
      prev ? null : { top: rect.top, left: rect.left }
    );
  };

  const handleHelpClick = () => {
    showNotice(t('app.notices.shortcutsHelp'), 5000, 'info');
  };

  // Tab bar actions: open, select, close, pin, reopen and cycle tabs
  const {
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
  } = useTabActions({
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
  });

  // Core plugin "Web viewer": tabs with web pages
  const { handleOpenWebTab, handleWebTabUrlChange } = useWebViewerTabs(
    tabState,
    Boolean(corePlugins.webviewer),
    closeActiveFile
  );

  // Core plugin "Workspaces": named layouts
  const workspaces = useWorkspaces({
    tabState,
    knownTabIdsRef,
    activeVault,
    enabled: Boolean(corePlugins.workspaces),
    showLeftSidebar,
    sidebarTab,
    showBacklinks,
    viewMode,
    setShowLeftSidebar,
    setSidebarTab,
    setShowBacklinks,
    handleChangeViewMode,
    selectFile,
    closeActiveFile,
    showNotice,
    t,
  });

  // Core plugin "Slides": presents the note as it is in the editor, saved or not
  const [slides, setSlides] = useState<{ content: string; title: string } | null>(null);
  const handleStartSlides = () => {
    if (!activeFile || !/\.(md|markdown)$/i.test(activeFile)) {
      showNotice(t('slides.noNote'), 3000, 'info');
      return;
    }
    const view = getActiveEditorView();
    const content = view?.dom.isConnected ? view.state.doc.toString() : fileContent;
    setSlides({ content, title: activeFileTitle });
  };
  const closeSlides = useCallback(() => setSlides(null), []);

  // Core plugins "Markdown format importer" and "Audio recorder"
  const [showImporter, setShowImporter] = useState(false);
  const isRecording = useAudioRecorderStore((s) => s.status === 'recording');
  useEffect(() => {
    if (!corePlugins['audio-recorder']) void stopRecording();
  }, [corePlugins['audio-recorder']]);

  // Split views are not available in Urano yet
  const handleSplitUnavailable = () => {
    showNotice(t('app.notices.splitUnavailable'), 2500, 'info');
  };
  // Clean title of the active note (file name without extension)
  const activeFileTitle = useMemo(() => {
    const target = activeFile || (activeTab?.type !== 'empty' ? activeTab?.filePath : null);
    if (!target) return t('tabs.newTabLabel') || 'Nueva pestaña';
    const rel = getRelativeVaultPath(target, activeVault || '');
    const parts = rel.split('/').filter(Boolean);
    const fileName = parts.pop() || '';
    return fileName.replace(/\.(md|canvas|base)$/i, '') || fileName;
  }, [activeFile, activeTab, activeVault, t]);

  // Folder breadcrumb of the active note (relative to the vault root)
  const activeParentPath = useMemo(() => {
    const target = activeFile || (activeTab?.type !== 'empty' ? activeTab?.filePath : null);
    if (!target) return [];
    return getRelativeVaultFolderSegments(target, activeVault || '');
  }, [activeFile, activeTab, activeVault]);

  // Compute backlinks count for the active file
  const backlinksCount = useMemo(() => {
    if (!activeFile) return 0;
    const targetName = activeFileName || (activeTab?.title ? `${activeTab.title}.md` : '');
    if (!targetName) return 0;
    const name = targetName.replace(/\.(md|canvas|base)$/i, '');
    return countNotesLinkingTo(notesIndex, activeFile, name);
  }, [activeFile, activeFileName, activeTab, notesIndex]);

  // Note / file commands: create notes, view header actions on the active file, app commands
  const {
    handleOpenFolderDialog,
    handleCreateUntitledNote,
    handleCreateCanvas,
    handleCreateBase,
    handleOpenDailyNote,
    handleOpenPrevDailyNote,
    handleOpenNextDailyNote,
    handleCreateRootFolder,
    handleRenameFile,
    handleMoveFile,
    handleDuplicateFile,
    handleCopyLink,
    handleCopyPath,
    handleDeleteFile,
    handleToggleFullscreen,
    handleAdjustZoom,
    handleOpenInDefaultApp,
    handleOpenExternalFile,
    handleStartRenameActiveFile,
    dispatchEditorCommand,
    handleOpenRandomNote,
    handleCreateUniqueNote,
    handleShowProperties,
  } = useNoteCommands({
    activeVault,
    activeFile,
    activeFileName,
    activeFileTitle,
    activeTab,
    vaultFiles,
    viewMode,
    reuseActiveTabRef,
    lastEditingModeRef,
    handleChangeViewMode,
    handleOpenFile,
    setShowLeftSidebar,
    setSidebarTab,
    showNotice,
    t,
  });

  // Registered commands for Command Palette (Ctrl+P), Pinned Commands, and Hotkeys (0 no-ops)
  const paletteCommands: CommandItem[] = buildPaletteCommands({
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
    handleShowTags: () => {
      setShowLeftSidebar(true);
      setSidebarTab('tags');
    },
    handleManageWorkspaces: () => workspaces.setIsOpen(true),
    handleSaveWorkspace: workspaces.saveActive,
    handleStartSlides,
    handleImportMarkdown: () => setShowImporter(true),
    handleOpenWebTab,
  });

  const handleRevealInExplorer = useCallback((targetPath: string) => {
    if (!targetPath) return;
    (window as any).__uranoPendingRevealFolder = targetPath;
    setShowLeftSidebar(true);
    setSidebarTab('files');
    window.dispatchEvent(
      new CustomEvent(URANO_REVEAL_FOLDER_EVENT, { detail: { path: targetPath } })
    );
  }, []);

  const handleOpenBookmarkedSearch = useCallback((searchQuery: string) => {
    if (!searchQuery) return;
    if (!useSettingsStore.getState().settings.corePlugins['global-search']) {
      showNotice(t('tagPane.searchDisabled'), 3500, 'info');
      return;
    }
    (window as any).__uranoInitialSearchQuery = searchQuery;
    setShowLeftSidebar(true);
    setSidebarTab('search');
    window.dispatchEvent(
      new CustomEvent('urano-search', { detail: { query: searchQuery } })
    );
  }, [showNotice, t]);

  const normActiveFileForBacklinks = activeFile ? normalizePath(activeFile) : '';
  const isActiveMarkdown = Boolean(
    normActiveFileForBacklinks && normActiveFileForBacklinks.toLowerCase().endsWith('.md')
  );
  const isBacklinksInDocVisible =
    Boolean(corePlugins.backlink) &&
    isActiveMarkdown &&
    (normActiveFileForBacklinks in embeddedBacklinksOverrides
      ? embeddedBacklinksOverrides[normActiveFileForBacklinks]
      : settings.backlinkInDocument);

  const handleToggleBacklinksInDocument = () => {
    if (!corePlugins.backlink || !activeFile || !activeFile.toLowerCase().endsWith('.md')) return;
    toggleEmbeddedBacklinksForNote(activeFile, settings.backlinkInDocument);
  };

  // Keep the global shortcut listener and palette commands up to date
  shortcutsRef.current = {
    back: handleNavigateBack,
    forward: handleNavigateForward,
    newTab: () => handleCreateNewTab(),
    closeTab: () => handleCloseTab(activeTabId),
    toggleViewMode: toggleReadingView,
    toggleSourceMode: toggleSourceMode,
    openCommandPalette: () => {
      setPaletteMode('commands');
      setPaletteOpen(true);
    },
    openQuickSwitcher: () => {
      setPaletteMode('files');
      setPaletteOpen(true);
    },
    openGraph: handleOpenGraphTab,
    newNote: handleCreateUntitledNote,
    toggleSettings: toggleSettings,
    toggleLeftSidebar: () => setShowLeftSidebar((prev) => !prev),
    toggleBacklinks: () => setShowBacklinks((prev) => !prev),
    toggleBacklinksInDocument: handleToggleBacklinksInDocument,
    openHelp: handleHelpClick,
    openSearch: () => {
      setShowLeftSidebar(true);
      setSidebarTab('search');
    },
    openTemplates: handleOpenTemplateModal,
    reload: async () => {
      await stopRecording();
      const { isDirty: dirty, activeFile: currentFile, saveCurrentFile: flush } =
        useVaultStore.getState();
      if (dirty && currentFile) {
        await flush();
      }
      window.location.reload();
    },
  };
  paletteCommandsRef.current = paletteCommands;

  // If no active vault is defined, render VaultManagerModal in standalone full-window mode.
  // The main workspace cannot function without a valid vault folder.
  if (!activeVault) {
    return (
      <div className="urano-app h-full w-full overflow-hidden bg-urano-sidebar flex flex-col select-none">
        <VaultManagerModal
          isOpen={true}
          standalone={true}
          onClose={() => {}}
        />
        {isStartupLoading && (
          <ProgressBarScreen
            message={startupMessage || t('startUp.loadingVault')}
            isFadingOut={isStartupFading}
          />
        )}
        <NoticeContainer />
      </div>
    );
  }

  return (
    <div className="app-container flex flex-col h-full w-full bg-urano-bg text-urano-text overflow-hidden select-none">
      {/* Urano Custom Frame Titlebar (rendered in 'custom' / 'Marco de Urano' mode) */}
      {settings.windowFrameStyle === 'custom' && (
        <div
          className="titlebar"
          data-tauri-drag-region
        >
          <div className="titlebar-inner" data-tauri-drag-region>
            <div className="titlebar-text" data-tauri-drag-region>
              {mainWindowTitle}
            </div>
            <WindowControls />
          </div>
        </div>
      )}

      {/* Main Workspace Body */}
      <div className="flex flex-1 overflow-hidden">
        {/* ========================================================
            Urano Left Ribbon (.side-dock-ribbon)
            Configurable dynamic actions with dark tooltips
            ======================================================== */}
        {settings.showRibbon && (
          <Ribbon
            ribbonItems={settings.ribbonItems}
            corePlugins={corePlugins}
            showLeftSidebar={showLeftSidebar}
            activeTabId={activeTabId}
            isSyncing={isSyncing}
            isRecording={isRecording}
            onShowSidebar={() => setShowLeftSidebar(true)}
            onOpenQuickSwitcher={() => {
              setPaletteMode('files');
              setPaletteOpen(true);
            }}
            onOpenCommandPalette={() => {
              setPaletteMode('commands');
              setPaletteOpen(true);
            }}
            onOpenGraph={handleOpenGraphTab}
            onCreateCanvas={handleCreateCanvas}
            onOpenDailyNote={handleOpenDailyNote}
            onOpenTemplates={handleOpenTemplateModal}
            onCreateBase={handleCreateBase}
            onSyncNow={() => {
              if (activeVault) triggerSync(activeVault);
            }}
            onStartSlides={handleStartSlides}
            onManageWorkspaces={() => workspaces.setIsOpen(true)}
            onToggleRecording={() => void (isRecording ? stopRecording() : startRecording())}
            onImportMarkdown={() => setShowImporter(true)}
            onOpenWebViewer={() => handleOpenWebTab()}
            onOpenSettings={() => openSettings()}
          />
        )}

        {/* ========================================================
            Urano Left Collapsible Sidebar Dock
            Section A: Fila Superior del Panel Izquierdo (4 botones)
            ======================================================== */}
        {showLeftSidebar && (
          <LeftSidebar
            corePlugins={corePlugins}
            sidebarTab={sidebarTab}
            onSelectTab={setSidebarTab}
            onHide={() => setShowLeftSidebar(false)}
            fileTree={fileTree}
            vaultName={vaultName}
            onOpenFile={handleOpenFile}
            onOpenInNewTab={handleOpenInNewTab}
            onRevealFolder={handleRevealInExplorer}
            onOpenSearch={handleOpenBookmarkedSearch}
            onVaultSwitcherClick={handleVaultSwitcherClick}
            onHelpClick={handleHelpClick}
            onOpenSettings={() => openSettings()}
          />
        )}

        {/* ========================================================
            Center Main Workspace (Tabs + Editor / Graph / Canvas / Base)
            ======================================================== */}
        <main className="workspace-main flex-1 flex flex-col overflow-hidden bg-urano-bg min-w-0">
          {/* Urano TabBar */}
          <TabBar
            tabs={tabs}
            activeTabId={activeTabId}
            onSelectTab={handleSelectTab}
            onCloseTab={handleCloseTab}
            onCloseOtherTabs={handleCloseOtherTabs}
            onCloseAllTabs={handleCloseAllTabs}
            onNewTab={handleCreateNewTab}
            onTogglePin={handleTogglePin}
            onToggleRightSidebar={() => setShowBacklinks((prev) => !prev)}
            rightSidebarVisible={showBacklinks}
            onSplitRight={handleSplitUnavailable}
            onSplitDown={handleSplitUnavailable}
          />

          {/* Urano View Header (second row) */}
          {settings.showTabTitleBar && activeTab?.type !== 'webviewer' && (
            <ViewHeader
              title={activeFileTitle}
              parentPath={activeParentPath}
              canGoBack={canGoBack}
              canGoForward={canGoForward}
              onNavigateBack={handleNavigateBack}
              onNavigateForward={handleNavigateForward}
              viewMode={viewMode}
              onToggleViewMode={toggleReadingView}
              onChangeViewMode={handleChangeViewMode}
              onRename={handleRenameFile}
              onMoveFile={handleMoveFile}
              onDuplicateFile={handleDuplicateFile}
              onMergeFile={
                corePlugins['note-composer'] && activeFile?.toLowerCase().endsWith('.md')
                  ? () => openMergeModalForFile(activeFile)
                  : undefined
              }
              showBacklinksInDocument={isBacklinksInDocVisible}
              onToggleBacklinksInDocument={
                corePlugins.backlink && isActiveMarkdown
                  ? handleToggleBacklinksInDocument
                  : undefined
              }
              onDeleteFile={handleDeleteFile}
              onCopyLink={handleCopyLink}
              onCopyPath={handleCopyPath}
              onSplitRight={handleSplitUnavailable}
              onSplitDown={handleSplitUnavailable}
              hasActiveFile={Boolean(activeFile)}
            />
          )}

          {/* Tab Content Canvas */}
          <div className="workspace-main-content flex-1 overflow-hidden relative">
            <Suspense fallback={null}>
              {activeTabId === 'workspace-graph-view' || activeTab?.type === 'graph' ? (
                <GraphView onSelectNote={handleOpenFile} />
              ) : activeTab?.type === 'webviewer' ? (
                <WebViewerView
                  key={activeTab.id}
                  tabId={activeTab.id}
                  url={activeTab.url || ''}
                  enabled={Boolean(corePlugins.webviewer)}
                  onUrlChange={handleWebTabUrlChange}
                />
              ) : (activeFile ? activeFile.toLowerCase().endsWith('.canvas') : activeTab?.type === 'canvas') ? (
                // The open file decides the view; the tab type is only a fallback, because
                // right after activeFile changes the active tab can still be the previous one.
                <CanvasView filePath={activeFile || activeTab?.filePath || ''} />
              ) : (activeFile ? activeFile.toLowerCase().endsWith('.base') : activeTab?.type === 'base') ? (
                <BaseView filePath={activeFile || activeTab?.filePath || ''} />
              ) : (activeFile ? isImagePath(activeFile) : activeTab?.type === 'image') ? (
                <ImageView filePath={activeFile || activeTab?.filePath || ''} />
              ) : activeFile ? (
                <EditorErrorBoundary
                  fileKey={activeFile}
                  noteName={activeFileName || t('common.untitled')}
                  onOpenReadingMode={() => handleChangeViewMode('reading')}
                >
                  <Editor
                    onWikilinkClick={handleWikilinkClick}
                    onOpenInNewTab={handleOpenInNewTab}
                    onOpenToRight={handleOpenInNewTab}
                    viewMode={viewMode}
                  />
                </EditorErrorBoundary>
              ) : isLoading ? (
                <div className="flex-1 h-full flex flex-col items-center justify-center p-8 text-center bg-urano-bg select-none">
                  <div className="progress-bar" style={{ maxWidth: '400px' }}>
                    <div className="progress-bar-message">
                      {loadingMessage || t('startUp.loadingVault') || t('common.loading')}
                    </div>
                    <div className="progress-bar-indicator">
                      <div className="progress-bar-line" />
                      <div className="progress-bar-subline mod-increase" />
                      <div className="progress-bar-subline mod-decrease" />
                    </div>
                  </div>
                </div>
              ) : (
                <EmptyTabState
                  corePlugins={corePlugins}
                  onNewNote={() => {
                    reuseActiveTabRef.current = true;
                    handleCreateUntitledNote();
                  }}
                  onNewBase={() => {
                    reuseActiveTabRef.current = true;
                    handleCreateBase();
                  }}
                  onNewCanvas={() => {
                    reuseActiveTabRef.current = true;
                    handleCreateCanvas();
                  }}
                  onGoToFile={() => {
                    setPaletteMode('files');
                    setPaletteOpen(true);
                  }}
                />
              )}
            </Suspense>
          </div>
        </main>

        {/* ========================================================
            Right Sidebar: Backlinks & Outgoing Links Panel
            ======================================================== */}
        {showBacklinks && (corePlugins.backlink || corePlugins['outgoing-link']) && (
          <BacklinksPanel
            activeFile={activeFile}
            activeFileName={activeFileName}
            fileContent={fileContent}
            notesIndex={notesIndex}
            onOpenNote={(pathOrName) => openOrCreateWikilink(pathOrName)}
            onOpenPath={handleOpenFile}
            onClose={() => setShowBacklinks(false)}
          />
        )}
      </div>

      {/* ========================================================
          Urano Bottom Status Bar
          ======================================================== */}
      {settings.showStatusBar && (
        <StatusBar
          onToggleBacklinks={() => setShowBacklinks((prev) => !prev)}
          backlinksCount={backlinksCount}
          onOpenLogs={() => setShowLogs(true)}
          viewMode={viewMode}
          onToggleViewMode={toggleReadingView}
          onChangeViewMode={handleChangeViewMode}
        />
      )}

      {/* ========================================================
          Modals & Overlays
          ======================================================== */}
      {/* Command Palette & Quick Switcher (Ctrl+P / Ctrl+O) */}
      <CommandPalette
        isOpen={paletteOpen}
        mode={paletteMode}
        fileTree={fileTree}
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
        onSelectFile={handleOpenFile}
        onOpenInNewTab={handleOpenInNewTab}
      />

      {/* Template Selection Modal */}
      <TemplateModal
        isOpen={showTemplateModal}
        templates={availableTemplates}
        onClose={() => setShowTemplateModal(false)}
        onSelectTemplate={handleInsertTemplate}
      />

      {/* Note Composer Modal (extract selection/heading & merge notes) */}
      <WhenOpened isOpen={Boolean(noteComposerRequest)}>
        <NoteComposerModal
          request={noteComposerRequest}
          onClose={() => setNoteComposerRequest(null)}
        />
      </WhenOpened>

      {/* File Recovery Snapshots Modal */}
      <WhenOpened isOpen={showFileRecoveryModal}>
        <FileRecoveryModal
          isOpen={showFileRecoveryModal}
          onClose={() => setShowFileRecoveryModal(false)}
        />
      </WhenOpened>

      {/* Core plugins: workspaces, Markdown importer, slides and audio recorder */}
      <Suspense fallback={null}>
        {workspaces.isOpen && corePlugins.workspaces && (
          <WorkspacesModal
            data={workspaces.data}
            onClose={() => workspaces.setIsOpen(false)}
            onSave={(name) => void workspaces.save(name)}
            onLoad={(name) => void workspaces.load(name)}
            onDelete={(name) => void workspaces.remove(name)}
          />
        )}
        {showImporter && corePlugins['markdown-importer'] && (
          <MarkdownImporterModal onClose={() => setShowImporter(false)} />
        )}
        {slides && corePlugins.slides && (
          <SlidesPresentation
            content={slides.content}
            title={slides.title}
            onClose={closeSlides}
            onWikilinkClick={(target) => {
              closeSlides();
              void handleWikilinkClick(target);
            }}
          />
        )}
      </Suspense>
      <RecordingIndicator />

      {/* Settings modal (Urano .modal.mod-settings) — Ctrl+, / ⚙ */}
      <WhenOpened isOpen={isSettingsOpen}>
        <SettingsModal
          commands={paletteCommands}
          onOpenHelp={() => {
            handleHelpClick();
            openExternalUrl('https://github.com/FranciscoArias10/Urano#readme');
          }}
          onOpenSyncLogs={() => setShowLogs(true)}
          onOpenLocalesFolder={handleOpenLocalesFolder}
        />
      </WhenOpened>

      {/* Google Drive Sync Configuration Modal */}
      <WhenOpened isOpen={isSyncConfigOpen}>
        <SyncConfigModal />
      </WhenOpened>

      {/* Sync Logs & Telemetry Modal */}
      <WhenOpened isOpen={showLogs}>
        <SyncLogsModal isOpen={showLogs} onClose={() => setShowLogs(false)} />
      </WhenOpened>

      {/* Floating popover for Vault Switcher (theme-aware) */}
      {vaultSwitcherAnchor && (
        <VaultSwitcherPopover
          anchor={vaultSwitcherAnchor}
          setAnchor={setVaultSwitcherAnchor}
          activeVault={activeVault}
          recentVaults={recentVaults}
          setVault={setVault}
          onManageVaults={() => setShowVaultManager(true)}
          onVaultClosed={() => {
            setTabs([]);
            setActiveTabId('');
            setNavHistory({});
          }}
        />
      )}

      {/* Vault Manager Modal (Urano Starter 1:1) */}
      <VaultManagerModal
        isOpen={showVaultManager}
        onClose={() => setShowVaultManager(false)}
        standalone={false}
      />

      {/* Urano 1:1 "Update links" Modal */}
      {pendingRenamePrompt && (
        <UpdateLinksModal
          isOpen={true}
          totalLinks={pendingRenamePrompt.plan.totalLinks}
          totalFiles={pendingRenamePrompt.plan.totalFiles}
          onAlwaysUpdate={() => resolvePendingRename('always')}
          onJustOnce={() => resolvePendingRename('once')}
          onDoNotUpdate={() => resolvePendingRename('skip')}
        />
      )}

      <MicrophoneModal />

      {/* Urano Page Preview Hover Popover */}
      {corePlugins['page-preview'] && (
        <PagePreviewPopover onOpenNote={(target) => openOrCreateWikilink(target)} />
      )}

      {/* Urano Floating Notices */}
      <NoticeContainer />

      {/* Obsidian 1:1 Startup Loading Progress Bar */}
      {isStartupLoading && (
        <ProgressBarScreen
          message={startupMessage || t('startUp.loadingVault')}
          isFadingOut={isStartupFading}
        />
      )}
    </div>
  );
};

export const App: React.FC = () => {
  if (isSettingsWindow) {
    return (
      <Suspense fallback={null}>
        <SettingsWindow />
      </Suspense>
    );
  }
  return <MainApp />;
};
