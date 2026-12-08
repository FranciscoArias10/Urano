import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';
import {
  useVaultStore,
  isNativeVaultFile,
  VAULT_WELCOME_OPENED_EVENT,
  VAULT_ITEM_DELETED_EVENT,
} from './stores/vaultStore';
import {
  TabHistoryEntry,
  pushHistoryEntry,
  stepHistory,
  renameHistoryEntries,
  pruneHistoryForTabs,
} from './utils/navHistoryUtils';
import { useSyncStore } from './stores/syncStore';
import { TabBar, TabItem } from './components/tabs/TabBar';
import { ViewHeader, ViewMode } from './components/layout/ViewHeader';
import { FileTree } from './components/vault/FileTree';
import { Editor, getActiveEditorView } from './components/editor/Editor';
import { EditorErrorBoundary } from './components/editor/EditorErrorBoundary';
import { GraphView } from './components/graph/GraphView';
import { CanvasView, flushActiveCanvasIfNeeded } from './components/canvas/CanvasView';
import { BaseView } from './components/base/BaseView';
import { ImageView } from './components/image/ImageView';
import { clearImageBlobUrlCache } from './editor/imageExtension';
import { openExternalUrl } from './editor/liveMarkdown';
import { isImagePath } from './services/storageAdapter';
import {
  getRelativeVaultPath,
  getRelativeVaultFolderSegments,
  getCleanFileName,
  isSamePath,
  resolveFilePathInVault,
  resolveVaultLinkTarget,
  parseLinkTargetParts,
  normalizePath,
} from './utils/pathUtils';
import { validateVaultRelativePath } from './utils/fileNameValidation';
import { confirmDialog } from './utils/confirmDialog';
import {
  resolveTemplateFolder,
  resolveTemplateVariables,
  buildTemplateEditorChanges,
  formatCurrentDateForTemplate,
  formatCurrentTimeForTemplate,
  type VaultTemplateFile,
} from './utils/templatesUtils';
import { FILE_RENAMED_EVENT, FileRenamedDetail } from './services/linkRefactorService';
import { TemplateModal } from './components/templates/TemplateModal';
import {
  NoteComposerModal,
  NoteComposerModalRequest,
} from './components/noteComposer/NoteComposerModal';
import { FileRecoveryModal } from './components/recovery/FileRecoveryModal';
import { UpdateLinksModal } from './components/common/UpdateLinksModal';
import { GlobalSearchPanel } from './components/search/GlobalSearchPanel';
import { URANO_EDITOR_JUMP_EVENT } from './components/search/searchEngine';
import { BookmarksPanel } from './components/bookmarks/BookmarksPanel';
import { URANO_REVEAL_FOLDER_EVENT } from './utils/bookmarksUtils';
import { Tooltip } from './components/common/Tooltip';
import { BacklinksPanel } from './components/backlinks/BacklinksPanel';
import { CommandPalette, CommandItem } from './components/palette/CommandPalette';
import { StatusBar } from './components/layout/StatusBar';
import { SyncConfigModal } from './components/sync/SyncConfigModal';
import { SyncLogsModal } from './components/sync/SyncLogsModal';
import { SettingsModal } from './components/settings/SettingsModal';
import { SettingsWindow } from './components/settings/SettingsWindow';
import { checkUranoUpdates } from './components/settings/settingsTabs';
import { MAIN_RELAUNCH_EVENT } from './services/relaunchService';
import {
  getConfigFolder,
  translate as translateSettings,
  useSettingsStore,
  URANO_ACCENT,
  flushSettingsVaultWrite,
} from './stores/settingsStore';
import { applyBaseTheme, themeService } from './services/themeService';
import { useLocaleStore, useT } from './stores/localeStore';
import { LocalAdapter, GoogleDriveAdapter, setStorageAdapter } from './services/storageAdapter';
import { UranoLogo } from './components/common/UranoLogo';
import { WindowControls } from './components/layout/WindowControls';
import { NoticeContainer, useNoticeStore } from './components/common/Notice';
import { VaultManagerModal } from './components/vault/VaultManagerModal';
import { PagePreviewPopover } from './components/preview/PagePreviewPopover';
import { ProgressBarScreen } from './components/common/ProgressBarScreen';
import { isCommandTriggered } from './services/hotkeyRegistry';
import {
  FolderOpen,
  FilePlus,
  FolderPlus,
  RotateCw,
  Search,
  GitFork,
  Settings,
  PanelLeftClose,
  PanelLeft,
  ArrowLeftRight,
  RefreshCw,
  ChevronDown,
  HelpCircle,
  FileSearch,
  Grid2X2,
  Calendar,
  Copy,
  Terminal,
  LayoutList,
  Folder,
  Bookmark,
  Vault,
  Check,
  BookOpen,
  Code,
  SquarePen,
  Table,
  LayoutGrid,
  FolderInput,
  Merge,
  History,
  FolderX,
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
} from 'lucide-react';
import { isPathExcluded } from './utils/pathUtils';

/** Stable, unique identifier for a workspace leaf (tab). */
let tabIdCounter = 0;
const makeTabId = () => {
  tabIdCounter += 1;
  return `tab_${Date.now()}_${tabIdCounter}`;
};

/** Background pull interval for Google Drive changes made on other devices. */
const BACKGROUND_SYNC_INTERVAL_MS = 5 * 60 * 1000;

function getTabMetaForPath(
  filePath: string,
  activeVault: string | null | undefined,
  fallbackTitle: string
): { type: TabItem['type']; title: string } {
  const lower = filePath.toLowerCase();
  let type: TabItem['type'] = 'note';
  let ext = '.md';
  if (lower.endsWith('.canvas')) {
    type = 'canvas';
    ext = '.canvas';
  } else if (lower.endsWith('.base')) {
    type = 'base';
    ext = '.base';
  } else if (isImagePath(filePath)) {
    type = 'image';
    ext = '';
  }
  const rel = getRelativeVaultPath(filePath, activeVault || '');
  const rawName = rel.split('/').filter(Boolean).pop() || '';
  const title =
    (ext ? rawName.replace(new RegExp(`\\${ext}$`, 'i'), '') : rawName) || fallbackTitle;
  return { type, title };
}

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

  // When true the next activeFile change navigates the current tab instead of
  // opening a new one (Urano navigates the leaf in place).
  const reuseActiveTabRef = useRef(false);
  // Suppresses re-recording history while stepping backward/forward via navHistory.
  const skipHistoryRecordRef = useRef(false);

  // Latest shortcut handlers (kept in a ref so the global listener never goes stale)
  const shortcutsRef = useRef<{
    back: () => void;
    forward: () => void;
    newTab: () => void;
    closeTab: () => void;
    toggleViewMode: () => void;
    toggleSourceMode: () => void;
    openCommandPalette: () => void;
    openQuickSwitcher: () => void;
    openGraph: () => void;
    newNote: () => void;
    toggleSettings: () => void;
    toggleLeftSidebar: () => void;
    toggleBacklinks: () => void;
    toggleBacklinksInDocument: () => void;
    openHelp: () => void;
    openSearch: () => void;
    openTemplates: () => void;
    reload: () => void;
  }>({
    back: () => {},
    forward: () => {},
    newTab: () => {},
    closeTab: () => {},
    toggleViewMode: () => {},
    toggleSourceMode: () => {},
    openCommandPalette: () => {},
    openQuickSwitcher: () => {},
    openGraph: () => {},
    newNote: () => {},
    toggleSettings: () => {},
    toggleLeftSidebar: () => {},
    toggleBacklinks: () => {},
    toggleBacklinksInDocument: () => {},
    openHelp: () => {},
    openSearch: () => {},
    openTemplates: () => {},
    reload: () => {},
  });
  const paletteCommandsRef = useRef<CommandItem[]>([]);

  // Left Sidebar State (Toggle + 3 Tabs: files, search, bookmarks)
  const [showLeftSidebar, setShowLeftSidebar] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<'files' | 'search' | 'bookmarks'>('files');

  // UI Panels Toggles
  const [showBacklinks, setShowBacklinks] = useState(false);
  const [showLogs, setShowLogs] = useState(false);

  // Command Palette & Quick Switcher
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMode, setPaletteMode] = useState<'commands' | 'files'>('commands');

  // Template Picker Modal
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [availableTemplates, setAvailableTemplates] = useState<VaultTemplateFile[]>([]);
  const openTemplateModalRef = useRef<() => void>(() => {});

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
    notesContentMap,
    setVault,
    refreshTree,
    selectFile,
    updateContent,
    saveCurrentFile,
    createNote,
    createUntitledNote,
    createUntitledCanvas,
    createUntitledBase,
    openTodayDailyNote,
    openAdjacentDailyNote,
    createUntitledFolder,
    openOrCreateWikilink,
    renameNoteWithLinkRefactor,
    moveItem,
    duplicateNote,
    deleteItem,
    pendingRenamePrompt,
    resolvePendingRename,
    embeddedBacklinksOverrides,
    toggleEmbeddedBacklinksForNote,
    clearEmbeddedBacklinksOverrides,
    isLoading,
    loadingMessage,
    closeActiveFile,
  } = useVaultStore();

  const { checkAuthStatus, triggerSync, isSyncing, notifyVaultChanged } = useSyncStore();
  const syncAuthenticated = useSyncStore((s) => s.isAuthenticated);
  const autoSyncEnabled = useSyncStore((s) => s.autoSyncEnabled);
  const syncOnline = useSyncStore((s) => s.isOnline);
  const { showNotice } = useNoticeStore();
  const t = useT();

  const [isStartupLoading, setIsStartupLoading] = useState(true);
  const [isStartupFading, setIsStartupFading] = useState(false);
  const [startupMessage, setStartupMessage] = useState<string>(() => t('startUp.loadingVault') || 'Cargando bóveda...');

  // Settings (Urano-style modal, Ctrl+, / ⚙) — persisted in localStorage + .urano/settings.json
  const settings = useSettingsStore((s) => s.settings);
  const openSettings = useSettingsStore((s) => s.openSettings);
  const toggleSettings = useSettingsStore((s) => s.toggleSettings);
  const loadSettingsFromVault = useSettingsStore((s) => s.loadFromVault);
  const markStartupComplete = useSettingsStore((s) => s.markStartupComplete);
  const corePlugins = settings.corePlugins;

  // Vault Switcher popover & VaultManagerModal
  const [showVaultManager, setShowVaultManager] = useState(false);
  const [noteComposerRequest, setNoteComposerRequest] =
    useState<NoteComposerModalRequest | null>(null);
  const [showFileRecoveryModal, setShowFileRecoveryModal] = useState(false);
  const [vaultSwitcherAnchor, setVaultSwitcherAnchor] = useState<{ top: number; left: number } | null>(null);
  const vaultSwitcherPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!vaultSwitcherAnchor) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        vaultSwitcherPopoverRef.current &&
        !vaultSwitcherPopoverRef.current.contains(e.target as Node)
      ) {
        setVaultSwitcherAnchor(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [vaultSwitcherAnchor]);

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
    const isTabEnabled = (tab: 'files' | 'search' | 'bookmarks') => {
      if (tab === 'files') return corePlugins['file-explorer'];
      if (tab === 'search') return corePlugins['global-search'];
      return corePlugins.bookmarks;
    };
    if (!isTabEnabled(sidebarTab)) {
      const fallback = (['files', 'search', 'bookmarks'] as const).find(isTabEnabled);
      if (fallback) setSidebarTab(fallback);
    }
  }, [
    corePlugins['file-explorer'],
    corePlugins['global-search'],
    corePlugins.bookmarks,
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

  // Storage adapter selected in Settings → Sync (Local / Google Drive)
  useEffect(() => {
    setStorageAdapter(settings.storageBackend === 'gdrive' ? new GoogleDriveAdapter() : new LocalAdapter());
  }, [settings.storageBackend]);

  // Apply Appearance / Editor settings to the document (CSS variables, zoom, theme)
  useEffect(() => {
    const root = document.documentElement;
    themeService.applyAccent(settings.accentColor || URANO_ACCENT);
    themeService.applyFonts({
      interfaceFont: settings.interfaceFontFamily,
      textFont: settings.textFontFamily,
      monoFont: settings.monospaceFontFamily,
      fontSize: settings.baseFontSize,
    });
    root.style.setProperty('--editor-font-size', `${settings.editorFontSize}px`);
    root.style.setProperty('--file-line-width', settings.readableLineLength ? '700px' : '100%');
    root.style.setProperty('--editor-tab-size', String(settings.tabSize));
    const zoomFactor = (settings.zoomLevel || 100) / 100;
    (root.style as CSSStyleDeclaration & { zoom?: string }).zoom =
      settings.zoomLevel === 100 ? '' : String(zoomFactor);
    document.body.style.zoom = '';
    document.body.classList.toggle('is-translucent', Boolean(settings.translucentWindow));
    // `lang` / `dir` del documento los gestiona el motor i18n (locales/i18n.ts)
    applyBaseTheme(settings.theme);
  }, [settings]);

  // Restore active custom theme & CSS snippets on startup, vault switch, or setting updates
  useEffect(() => {
    const vault = activeVault || '';
    void themeService.applyThemeByName(vault, settings.cssTheme || '');
    void themeService.applySnippets(vault, settings.enabledCssSnippets || []);
  }, [activeVault, settings.cssTheme, settings.enabledCssSnippets]);

  // Window title computed 1:1 with Urano: "<active_note> - <vault_name> - Urano"
  const mainWindowTitle = useMemo(() => {
    const noteName = activeFileName ? activeFileName.replace(/\.(md|canvas|base)$/i, '') : '';
    const vaultPart = vaultName || (activeVault ? activeVault.split(/[\\/]/).pop() : '') || 'Urano';
    return noteName ? `${noteName} - ${vaultPart} - Urano` : `${vaultPart} - Urano`;
  }, [activeFileName, vaultName, activeVault]);

  // Synchronize document title and Tauri window title
  useEffect(() => {
    document.title = mainWindowTitle;
    try {
      import('@tauri-apps/api/window')
        .then(({ getCurrentWindow }) => getCurrentWindow().setTitle(mainWindowTitle))
        .catch(() => {});
    } catch {}
  }, [mainWindowTitle]);

  // Synchronize CSS body classes with frameStyle
  useEffect(() => {
    document.body.classList.toggle('is-frameless', settings.windowFrameStyle !== 'native');
    document.body.classList.toggle('is-hidden-frameless', settings.windowFrameStyle === 'hidden');
  }, [settings.windowFrameStyle]);

  // Synchronize window decorations with windowFrameStyle
  useEffect(() => {
    const isNative = settings.windowFrameStyle === 'native';
    invoke('set_window_decorations', { decorations: isNative }).catch(() => {
      import('@tauri-apps/api/window')
        .then(({ getCurrentWindow }) => {
          getCurrentWindow().setDecorations(isNative).catch(() => {});
        })
        .catch(() => {});
    });
  }, [settings.windowFrameStyle]);

  // On mount: restore previous vault, Google auth status, and optional CLI / URI callbacks
  useEffect(() => {
    checkAuthStatus();

    const completeStartupTiming = () => {
      markStartupComplete();
      const ms = useSettingsStore.getState().startupMs;
      if (ms !== null && ms > 1500 && useSettingsStore.getState().settings.slowStartupCheck) {
        useNoticeStore
          .getState()
          .showNotice(translateSettings('general.startupTime', { ms }), 5000, 'warning');
      }
      if (useSettingsStore.getState().settings.autoUpdate) {
        void checkUranoUpdates().then((res) => {
          if (res.status === 'update-available' && res.latestVersion) {
            useNoticeStore
              .getState()
              .showNotice(
                translateSettings('general.updateAvailable', { version: res.latestVersion }),
                5000,
                'info'
              );
          }
        });
      }
    };

    const dispatchUranoUri = async (rawUri: string) => {
      if (!useSettingsStore.getState().settings.allowUriCallbacks) return;
      let parsed: URL;
      try {
        parsed = new URL(rawUri);
      } catch {
        return;
      }
      if (parsed.protocol.toLowerCase() !== 'urano:') return;

      const action = (parsed.hostname || parsed.pathname.replace(/^\/+/, '')).toLowerCase();
      const vaultParam = parsed.searchParams.get('vault')?.trim();
      const fileParam = (parsed.searchParams.get('file') || parsed.searchParams.get('name'))?.trim();
      const contentParam = parsed.searchParams.get('content');

      let st = useVaultStore.getState();
      if (vaultParam) {
        const matched = st.recentVaults.find(
          (v) =>
            isSamePath(v.path, vaultParam) ||
            v.name.toLowerCase() === vaultParam.toLowerCase()
        );
        const targetVaultPath = matched?.path ?? (vaultParam.includes('/') || vaultParam.includes('\\') ? vaultParam : null);
        if (targetVaultPath && (!st.activeVault || !isSamePath(st.activeVault, targetVaultPath))) {
          await st.setVault(targetVaultPath);
          st = useVaultStore.getState();
        }
      }

      if (!st.activeVault || !fileParam) return;
      if (
        !validateVaultRelativePath(fileParam, {
          baseDir: st.activeVault,
          allowExistingTarget: true,
        }).valid
      ) {
        return;
      }

      if (action === 'open') {
        const resolved = resolveVaultLinkTarget(fileParam, st.fileTree, st.activeVault);
        if (resolved) {
          await st.selectFile(resolved);
        }
      } else if (action === 'new') {
        await st.openOrCreateWikilink(fileParam);
        const after = useVaultStore.getState();
        if (contentParam !== null && after.activeFile) {
          await after.updateNoteContent(after.activeFile, contentParam);
        }
      }
    };

    const onUriEvent = (ev: Event) => {
      const uri = (ev as CustomEvent<string>).detail;
      if (typeof uri === 'string' && uri.trim()) {
        void dispatchUranoUri(uri.trim());
      }
    };
    window.addEventListener('urano:uri-callback', onUriEvent);

    const processStartupInputs = async () => {
      const queryUri = new URLSearchParams(window.location.search).get('uri');
      if (queryUri) {
        await dispatchUranoUri(queryUri);
      }
      try {
        const args = await invoke<string[]>('get_launch_args');
        const currentSettings = useSettingsStore.getState().settings;
        for (const arg of args) {
          const trimmed = arg.trim();
          if (!trimmed || trimmed.startsWith('-')) continue;
          if (/^urano:\/\//i.test(trimmed)) {
            await dispatchUranoUri(trimmed);
            break;
          }
          if (currentSettings.cli && (trimmed.includes('/') || trimmed.includes('\\'))) {
            await useVaultStore.getState().setVault(trimmed);
            break;
          }
        }
      } catch {
        // Ignore outside Tauri runtime
      }
    };

    const lastVault = localStorage.getItem('urano_last_vault');
    if (lastVault) {
      setStartupMessage(t('startUp.loadingVault') || 'Cargando bóveda...');
      setVault(lastVault, { isStartupRestore: true })
        .catch((e) => {
          console.warn('No se pudo restaurar la última bóveda:', e);
          useVaultStore.setState({ activeVault: null, vaultName: null });
          localStorage.removeItem('urano_last_vault');
        })
        .finally(() => {
          setStartupMessage(t('startUp.loadingWorkspace') || 'Cargando el espacio de trabajo...');
          setIsStartupFading(true);
          setTimeout(() => {
            setIsStartupLoading(false);
            completeStartupTiming();
            void processStartupInputs();
          }, 150);
        });
    } else {
      useVaultStore.setState({ activeVault: null, vaultName: null });
      setIsStartupLoading(false);
      completeStartupTiming();
      void processStartupInputs();
    }

    return () => {
      window.removeEventListener('urano:uri-callback', onUriEvent);
    };
  }, []);

  // Google Drive auto-sync: as soon as the session, the open vault and the connection are all
  // ready (sign-in, restored session at startup, vault switch, back online) the vault is pushed
  // to `Urano Vaults/<vaultName>` immediately, then a periodic background pull brings in edits
  // made on other devices (Drive has no push channel). Local edits are pushed by `vaultStore`
  // → `notifyVaultChanged` (3 s debounce).
  useEffect(() => {
    if (!corePlugins.sync || !syncAuthenticated || !autoSyncEnabled || !syncOnline || !activeVault) return;
    void triggerSync(activeVault, vaultName ?? undefined);
    const interval = setInterval(
      () => notifyVaultChanged(activeVault, vaultName ?? undefined),
      BACKGROUND_SYNC_INTERVAL_MS
    );
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [corePlugins.sync, syncAuthenticated, autoSyncEnabled, syncOnline, activeVault]);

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
      setTabs((prev) => {
        const isDeletedTab = (fp?: string) => {
          if (!fp) return false;
          if (isSamePath(fp, deletedPath)) return true;
          return normalizePath(fp).toLowerCase().startsWith(`${normDeleted}/`);
        };
        if (!prev.some((tab) => isDeletedTab(tab.filePath))) {
          return prev;
        }
        const remaining = prev.filter((tab) => !isDeletedTab(tab.filePath));
        if (remaining.length === 0) {
          const emptyId = makeTabId();
          setActiveTabId(emptyId);
          setNavHistory({});
          return [
            {
              id: emptyId,
              type: 'empty',
              title: t('tabs.newTabLabel') || 'Nueva pestaña',
            },
          ];
        }
        setNavHistory((hist) => pruneHistoryForTabs(hist, remaining.map((tab) => tab.id)));
        setActiveTabId((currId) => {
          if (remaining.some((tab) => tab.id === currId)) return currId;
          const next = remaining[remaining.length - 1];
          if (next.filePath && next.type !== 'empty' && next.type !== 'graph') {
            void selectFile(next.filePath);
          } else {
            void closeActiveFile();
          }
          return next.id;
        });
        return remaining;
      });
    };

    window.addEventListener(VAULT_WELCOME_OPENED_EVENT, onWelcomeOpened);
    window.addEventListener(VAULT_ITEM_DELETED_EVENT, onItemDeleted);
    return () => {
      window.removeEventListener(VAULT_WELCOME_OPENED_EVENT, onWelcomeOpened);
      window.removeEventListener(VAULT_ITEM_DELETED_EVENT, onItemDeleted);
    };
  }, [t, selectFile, closeActiveFile]);

  // Flush pending dirty edits before closing or unloading the main window
  useEffect(() => {
    const handleBeforeUnload = () => {
      void flushActiveCanvasIfNeeded();
      const { isDirty, activeFile, saveCurrentFile } = useVaultStore.getState();
      if (isDirty && activeFile) {
        void saveCurrentFile();
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    let disposed = false;
    let unlistenClose: (() => void) | undefined;
    let unlistenRequestClose: (() => void) | undefined;
    let unlistenRequestRelaunch: (() => void) | undefined;
    let isClosingAfterSave = false;

    const flushAndExitMain = async (exitCommand: 'close_main_and_exit' | 'relaunch_app' = 'close_main_and_exit') => {
      if (isClosingAfterSave) return;
      isClosingAfterSave = true;
      await flushActiveCanvasIfNeeded();
      const activeView = getActiveEditorView();
      if (activeView) {
        const liveDoc = activeView.state.doc.toString();
        if (liveDoc !== useVaultStore.getState().fileContent) {
          useVaultStore.getState().updateContent(liveDoc);
        }
      }
      const { isDirty, activeFile, saveCurrentFile } = useVaultStore.getState();
      if (isDirty && activeFile) {
        await saveCurrentFile();
      }
      await flushSettingsVaultWrite();
      await invoke(exitCommand).catch(() => {
        isClosingAfterSave = false;
      });
    };

    import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen('urano:request-main-close', () => {
          void flushAndExitMain();
        })
      )
      .then((fn) => {
        if (disposed) fn();
        else unlistenRequestClose = fn;
      })
      .catch(() => {});

    import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen(MAIN_RELAUNCH_EVENT, () => {
          void flushAndExitMain('relaunch_app');
        })
      )
      .then((fn) => {
        if (disposed) fn();
        else unlistenRequestRelaunch = fn;
      })
      .catch(() => {});

    import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => {
        if (disposed) return;
        const win = getCurrentWindow();
        if (win.label !== 'main') return;
        win
          .onCloseRequested(async (event) => {
            if (isClosingAfterSave) return;
            event.preventDefault();
            await flushAndExitMain();
          })
          .then((fn) => {
            if (disposed) {
              fn();
            } else {
              unlistenClose = fn;
            }
          })
          .catch(() => {});
      })
      .catch(() => {});

    return () => {
      disposed = true;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (unlistenClose) unlistenClose();
      if (unlistenRequestClose) unlistenRequestClose();
      if (unlistenRequestRelaunch) unlistenRequestRelaunch();
    };
  }, []);

  // Restore tabs from localStorage when vault is loaded
  useEffect(() => {
    if (!activeVault) return;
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
                  (tab) => !tab.filePath || tab.type === 'empty'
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
  }, [activeVault]);

  // Save tabs to localStorage per vault with normalized key
  useEffect(() => {
    if (!activeVault) return;
    try {
      const normKey = normalizePath(activeVault);
      if (tabs.length > 0) {
        localStorage.setItem(`urano_tabs_${normKey}`, JSON.stringify(tabs));
      } else {
        localStorage.removeItem(`urano_tabs_${normKey}`);
      }
    } catch {}
  }, [tabs, activeVault]);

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
  useEffect(() => {
    if (!activeVault || !corePlugins['file-recovery']) return;
    const timer = window.setInterval(() => {
      const { activeFile: curFile, fileContent: curContent } = useVaultStore.getState();
      if (curFile && !isImagePath(curFile)) {
        useSettingsStore.getState().recordSnapshot(curFile, curContent);
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [activeVault, corePlugins]);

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
        (activeTab && (!activeTab.filePath || activeTab.type === 'empty'));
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

    const existingInRef = tabsRef.current.find((t) => isSamePath(t.filePath, activeFile));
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

    let resolvedTargetTabId = '';
    setTabs((prev) => {
      const existing = prev.find((t) => isSamePath(t.filePath, activeFile));
      if (existing) {
        resolvedTargetTabId = existing.id;
        return prev.map((t) =>
          t.id === existing.id ? { ...t, title: fileName, type, isDirty } : t
        );
      }

      const curTab = prev.find((t) => t.id === activeTabId);
      const reusable =
        reuseActiveTab || (curTab && (!curTab.filePath || curTab.type === 'empty'))
          ? curTab
          : undefined;
      if (reusable) {
        resolvedTargetTabId = reusable.id;
        return prev.map((t) =>
          t.id === reusable.id
            ? { ...t, filePath: activeFile, title: fileName, type, isDirty }
            : t
        );
      }

      resolvedTargetTabId = makeTabId();
      return [
        ...prev,
        {
          id: resolvedTargetTabId,
          type,
          filePath: activeFile,
          title: fileName,
          isDirty,
        },
      ];
    });

    if (resolvedTargetTabId) {
      setActiveTabId(resolvedTargetTabId);
      recordVisit(resolvedTargetTabId, activeFile);
    }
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

  // Global Keyboard Shortcuts (Urano matching)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      // If user is typing in an input/textarea and no modifiers are pressed (except function keys like F1-F12),
      // don't intercept normal typing keystrokes
      const hasModifiers = e.ctrlKey || e.metaKey || e.altKey;
      const isFunctionKey = /^F\d{1,2}$/.test(e.key);
      if (isInput && !hasModifiers && !isFunctionKey) {
        return;
      }

      const { hotkeys: rawHotkeys, corePlugins: activePlugins } = useSettingsStore.getState().settings;
      const customHotkeys = rawHotkeys || {};

      if (activePlugins['command-palette'] && isCommandTriggered(e, 'command-palette:open', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.openCommandPalette();
        return;
      }
      if (activePlugins.switcher && isCommandTriggered(e, 'quick-switcher:open', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.openQuickSwitcher();
        return;
      }
      if (activePlugins.graph && isCommandTriggered(e, 'graph:open', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.openGraph();
        return;
      }
      if (activePlugins['file-explorer'] && isCommandTriggered(e, 'file-explorer:new-note', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.newNote();
        return;
      }
      if (isCommandTriggered(e, 'workspace:new-tab', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.newTab();
        return;
      }
      if (isCommandTriggered(e, 'workspace:close-tab', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.closeTab();
        return;
      }
      if (isCommandTriggered(e, 'markdown:toggle-preview', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.toggleViewMode();
        return;
      }
      if (isCommandTriggered(e, 'editor:toggle-source', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.toggleSourceMode();
        return;
      }
      if (isCommandTriggered(e, 'app:go-back', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.back();
        return;
      }
      if (isCommandTriggered(e, 'app:go-forward', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.forward();
        return;
      }
      if (isCommandTriggered(e, 'app:open-settings', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.toggleSettings();
        return;
      }
      if (isCommandTriggered(e, 'app:open-help', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.openHelp();
        return;
      }
      if (isCommandTriggered(e, 'workspace:toggle-left-sidebar', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.toggleLeftSidebar();
        return;
      }
      if (activePlugins.backlink && isCommandTriggered(e, 'workspace:toggle-backlinks', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.toggleBacklinks();
        return;
      }
      if (activePlugins.backlink && isCommandTriggered(e, 'backlink:toggle-in-document', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.toggleBacklinksInDocument();
        return;
      }
      if (activePlugins['global-search'] && isCommandTriggered(e, 'global-search:open', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.openSearch();
        return;
      }
      if (activePlugins.templates && isCommandTriggered(e, 'templates:insert', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.openTemplates();
        return;
      }
      if (isCommandTriggered(e, 'app:reload', customHotkeys)) {
        e.preventDefault();
        shortcutsRef.current.reload();
        return;
      }

      // Check remaining palette commands dynamically (avoid firing editor formatting shortcuts inside non-editor inputs)
      const isNonEditorInput = Boolean(isInput && !target?.closest('.cm-editor'));
      const matched = paletteCommandsRef.current.find((cmd) => {
        if (
          isNonEditorInput &&
          cmd.id.startsWith('editor:') &&
          cmd.id !== 'editor:save-file'
        ) {
          return false;
        }
        return isCommandTriggered(e, cmd.id, customHotkeys);
      });
      if (matched && matched.action) {
        e.preventDefault();
        matched.action();
        return;
      }
    };

    const handleUranoSearch = (e: Event) => {
      const detailQuery = (e as CustomEvent<{ query?: string }>).detail?.query;
      if (detailQuery !== undefined) {
        (window as any).__uranoInitialSearchQuery = detailQuery;
      }
      setShowLeftSidebar(true);
      setSidebarTab('search');
    };

    const handleUranoTemplates = () => {
      openTemplateModalRef.current();
    };

    const handleUranoEditorJump = () => {
      setViewMode((prev) => (prev === 'reading' ? lastEditingModeRef.current || 'live-preview' : prev));
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('urano-search', handleUranoSearch);
    window.addEventListener('urano-open-templates', handleUranoTemplates);
    window.addEventListener(URANO_EDITOR_JUMP_EVENT, handleUranoEditorJump);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('urano-search', handleUranoSearch);
      window.removeEventListener('urano-open-templates', handleUranoTemplates);
      window.removeEventListener(URANO_EDITOR_JUMP_EVENT, handleUranoEditorJump);
    };
  }, [activeVault]);

  // Folder open picker dialog
  const handleOpenFolderDialog = async () => {
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: t('app.dialogs.selectVaultFolder'),
      });
      if (selected && typeof selected === 'string') {
        await setVault(selected);
      }
    } catch (err) {
      console.error('Error al abrir carpeta:', err);
    }
  };

  // Create untitled note immediately without prompt
  const handleCreateUntitledNote = async () => {
    if (!activeVault) return;
    if (!activeTab || !activeTab.filePath || activeTab.type === 'empty') {
      reuseActiveTabRef.current = true;
    }
    await createUntitledNote(activeVault);
  };

  // Create canvas
  const handleCreateCanvas = async () => {
    if (!activeVault) return;
    if (!activeTab || !activeTab.filePath || activeTab.type === 'empty') {
      reuseActiveTabRef.current = true;
    }
    const { path } = await createUntitledCanvas(activeVault);
    if (path) {
      showNotice(t('app.notices.canvasCreated'), 2500, 'info');
    }
  };

  // Create base
  const handleCreateBase = async () => {
    if (!activeVault) return;
    if (!activeTab || !activeTab.filePath || activeTab.type === 'empty') {
      reuseActiveTabRef.current = true;
    }
    const { path } = await createUntitledBase(activeVault);
    if (path) {
      showNotice(t('app.notices.baseCreated'), 2500, 'info');
    }
  };

  // Open today's daily note (or previous/next existing daily note) without duplicate tabs
  const handleOpenDailyNote = async () => {
    if (!activeVault) return;
    if (!activeTab || !activeTab.filePath || activeTab.type === 'empty') {
      reuseActiveTabRef.current = true;
    }
    const path = await openTodayDailyNote();
    if (path) {
      handleOpenFile(path);
    }
  };

  const handleOpenPrevDailyNote = async () => {
    if (!activeVault) return;
    if (!activeTab || !activeTab.filePath || activeTab.type === 'empty') {
      reuseActiveTabRef.current = true;
    }
    const path = await openAdjacentDailyNote('prev');
    if (path) {
      handleOpenFile(path);
    }
  };

  const handleOpenNextDailyNote = async () => {
    if (!activeVault) return;
    if (!activeTab || !activeTab.filePath || activeTab.type === 'empty') {
      reuseActiveTabRef.current = true;
    }
    const path = await openAdjacentDailyNote('next');
    if (path) {
      handleOpenFile(path);
    }
  };

  const handleOpenTemplateModal = () => {
    const { fileTree: latestTree, activeVault: latestVault } = useVaultStore.getState();
    const { templatesFolder } = useSettingsStore.getState().settings;
    const resolution = resolveTemplateFolder(latestTree, latestVault, templatesFolder);

    if (resolution.status === 'no-folder') {
      showNotice(t('templates.notices.noFolderSet'), 4000, 'error');
      return;
    }
    if (resolution.status === 'invalid-folder') {
      showNotice(t('templates.notices.invalidFolder'), 4000, 'error');
      return;
    }
    if (resolution.status === 'not-found') {
      showNotice(
        t('templates.notices.folderNotFound', { folderOption: resolution.folderOption }),
        4000,
        'error'
      );
      return;
    }

    setAvailableTemplates(resolution.templates);
    setShowTemplateModal(true);
  };
  openTemplateModalRef.current = handleOpenTemplateModal;

  const insertPlainTextAtCursor = (text: string) => {
    const view = getActiveEditorView();
    if (!view || !activeFile || activeFile.endsWith('.canvas') || activeFile.endsWith('.base')) {
      showNotice(t('templates.notices.noActiveEditor'), 3000, 'info');
      return;
    }
    const from = view.state.selection.main.from;
    const to = view.state.selection.main.to;
    view.dispatch(
      view.state.update({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length },
        userEvent: 'input.template',
      })
    );
    view.focus();
  };

  const handleInsertCurrentDate = () => {
    const { templatesDateFormat } = useSettingsStore.getState().settings;
    const language = useLocaleStore.getState().language;
    insertPlainTextAtCursor(formatCurrentDateForTemplate(templatesDateFormat, language));
  };

  const handleInsertCurrentTime = () => {
    const { templatesTimeFormat } = useSettingsStore.getState().settings;
    const language = useLocaleStore.getState().language;
    insertPlainTextAtCursor(formatCurrentTimeForTemplate(templatesTimeFormat, language));
  };

  // Insert selected vault template into note (1:1 with Obsidian core Templates plugin)
  const handleInsertTemplate = async (template: VaultTemplateFile) => {
    setShowTemplateModal(false);

    const vaultState = useVaultStore.getState();
    let rawTemplate = vaultState.notesContentMap[template.path];
    if (rawTemplate === undefined) {
      try {
        rawTemplate = await invoke<string>('read_file', { filePath: template.path });
      } catch {
        showNotice(t('templates.notices.readError'), 4000, 'error');
        return;
      }
    }

    const currentSettings = useSettingsStore.getState().settings;
    const language = useLocaleStore.getState().language;
    const currentFile = vaultState.activeFile;
    const view = getActiveEditorView();

    if (view && currentFile && !currentFile.endsWith('.canvas') && !currentFile.endsWith('.base')) {
      const title = getCleanFileName(currentFile);
      const resolved = resolveTemplateVariables(rawTemplate, {
        title,
        date: new Date(),
        dateFormat: currentSettings.templatesDateFormat,
        timeFormat: currentSettings.templatesTimeFormat,
        locale: language,
      });
      const result = buildTemplateEditorChanges(
        view.state.doc.toString(),
        view.state.selection.main.from,
        view.state.selection.main.to,
        resolved
      );
      if (result.error === 'invalid-properties') {
        showNotice(t('templates.notices.invalidProperties'), 4000, 'error');
        return;
      }
      view.dispatch(
        view.state.update({
          changes: result.changes,
          selection: { anchor: result.nextSelectionAnchor },
          userEvent: 'input.template',
        })
      );
      view.focus();
      return;
    }

    if (currentFile && currentFile.toLowerCase().endsWith('.md')) {
      showNotice(t('templates.notices.noActiveEditor'), 3500, 'info');
      return;
    }

    const newNote = await createUntitledNote(activeVault || undefined);
    if (newNote?.path) {
      const resolved = resolveTemplateVariables(rawTemplate, {
        title: getCleanFileName(newNote.path),
        date: new Date(),
        dateFormat: currentSettings.templatesDateFormat,
        timeFormat: currentSettings.templatesTimeFormat,
        locale: language,
      });
      updateContent(resolved);
      await saveCurrentFile();
      showNotice(t('app.notices.noteCreatedWithTemplate'), 2500, 'info');
    }
  };

  const handleCreateRootFolder = async () => {
    if (!activeVault) return;
    await createUntitledFolder(activeVault);
  };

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

  // Split views are not available in Urano yet
  const handleSplitUnavailable = () => {
    showNotice(t('app.notices.splitUnavailable'), 2500, 'info');
  };

  /* --------------------------------------------------------------- *
   * View header actions (Urano "More options" menu)
   * --------------------------------------------------------------- */
  const handleRenameFile = async (newTitle: string) => {
    if (!activeFile) return;
    const result = await renameNoteWithLinkRefactor(activeFile, newTitle);
    if (!result.success) {
      showNotice(result.error || t('app.notices.renameFailed'), 3000, 'error');
    }
  };

  const handleMoveFile = async () => {
    if (!activeFile) return;
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: t('app.dialogs.moveFileTo'),
        defaultPath: activeVault || undefined,
      });
      if (selected && typeof selected === 'string') {
        await moveItem(activeFile, selected);
        showNotice(t('app.notices.fileMoved'), 2000, 'success');
      }
    } catch (err) {
      console.error('Error al mover el archivo:', err);
    }
  };

  const handleDuplicateFile = async () => {
    if (!activeFile) return;
    try {
      const newPath = await duplicateNote(activeFile);
      if (newPath) showNotice(t('app.notices.copyCreated'), 2000, 'success');
    } catch (err) {
      console.error('Error al duplicar el archivo:', err);
    }
  };

  const handleCopyLink = async () => {
    if (!activeFileTitle) return;
    try {
      await navigator.clipboard.writeText(`[[${activeFileTitle}]]`);
      showNotice(t('app.notices.linkCopied'), 2000, 'success');
    } catch {
      showNotice(t('app.notices.linkCopyFailed'), 3000, 'error');
    }
  };

  const handleCopyPath = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile);
      showNotice(t('app.notices.pathCopied'), 2000, 'success');
    } catch {
      showNotice(t('app.notices.pathCopyFailed'), 3000, 'error');
    }
  };

  const handleDeleteFile = async () => {
    if (!activeFile) return;
    const name = activeFileName || activeFile;
    if (useSettingsStore.getState().settings.confirmFileDeletion) {
      const confirmed = await confirmDialog(
        t('app.dialogs.confirmDelete', { name }),
        { kind: 'warning' }
      );
      if (!confirmed) return;
    }
    try {
      await deleteItem(activeFile);
      showNotice(t('app.notices.fileDeleted'), 2000, 'success');
    } catch (err) {
      console.error('Error al eliminar el archivo:', err);
    }
  };

  // Wikilinks navigate the current leaf in place (Urano behaviour)
  const handleWikilinkClick = async (name: string) => {
    reuseActiveTabRef.current = true;
    await openOrCreateWikilink(name);
    reuseActiveTabRef.current = false;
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
      setTabs((prev) => [
        ...prev,
        { id: tabId, type, filePath: directExisting.path, title },
      ]);
      recordVisit(tabId, directExisting.path);
      if (useSettingsStore.getState().settings.alwaysFocusNewTabs) {
        setActiveTabId(tabId);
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
    setTabs((prev) => [...prev, newTab]);
    recordVisit(tabId, targetPath);
    const alwaysFocus = useSettingsStore.getState().settings.alwaysFocusNewTabs;
    if (shouldCreateMissing) {
      if (alwaysFocus) {
        reuseActiveTabRef.current = false;
        setActiveTabId(tabId);
        void openOrCreateWikilink(filePathOrName);
      } else {
        void invoke('create_file', { filePath: targetPath })
          .then(() => useVaultStore.getState().refreshTree())
          .catch(() => {});
      }
    } else if (alwaysFocus) {
      setActiveTabId(tabId);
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
    const base = targetName.replace(/\.(md|canvas|base)$/i, '').toLowerCase();
    let count = 0;

    for (const [path, content] of Object.entries(notesContentMap)) {
      if (isSamePath(path, activeFile)) continue;
      const regex = /\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g;
      let m;
      while ((m = regex.exec(content)) !== null) {
        if (m[1].trim().toLowerCase() === base) {
          count++;
          break;
        }
      }
    }
    return count;
  }, [activeFile, activeFileName, activeTab, notesContentMap]);

  // Undo Close Tab (Ctrl+Shift+T)
  const handleUndoCloseTab = () => {
    const allIndexed = useVaultStore.getState().files;
    while (closedTabsStackRef.current.length > 0) {
      const popped = closedTabsStackRef.current.pop()!;
      if (popped.type === 'graph') {
        handleOpenGraphTab();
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

  // Toggle Fullscreen (F11)
  const handleToggleFullscreen = async () => {
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const win = getCurrentWindow();
      const full = await win.isFullscreen();
      await win.setFullscreen(!full);
    } catch {
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      } else {
        await document.documentElement.requestFullscreen?.().catch(() => {});
      }
    }
  };

  // Zoom In / Out / Reset (Ctrl+= / Ctrl+- / Ctrl+0)
  const handleAdjustZoom = (mode: 'in' | 'out' | 'reset') => {
    const store = useSettingsStore.getState();
    const cur = store.settings.zoomLevel || 100;
    const next =
      mode === 'reset'
        ? 100
        : mode === 'in'
        ? Math.min(200, cur + 10)
        : Math.max(50, cur - 10);
    store.setSetting('zoomLevel', next);
  };

  // Open current file (or vault folder) in OS default app
  const handleOpenInDefaultApp = async () => {
    const target = activeFile || activeVault;
    if (!target) return;
    try {
      await invoke('open_file_in_default_app', { filePath: target });
    } catch {
      await invoke('open_path', { path: target }).catch(() => {});
    }
  };

  // Open external file via native dialog
  const handleOpenExternalFile = async () => {
    try {
      const selected = await open({ multiple: false });
      if (selected && typeof selected === 'string') {
        const normSel = normalizePath(selected).toLowerCase();
        const normVault = activeVault ? normalizePath(activeVault).toLowerCase() : '';
        if (normVault && normSel.startsWith(`${normVault}/`) && isNativeVaultFile(selected)) {
          handleOpenFile(selected);
        } else {
          await invoke('open_file_in_default_app', { filePath: selected });
        }
      }
    } catch (err) {
      console.error('Error opening external file:', err);
    }
  };

  // Start renaming active file (focuses inline-title or triggers FileTree rename)
  const handleStartRenameActiveFile = () => {
    if (!activeFile) return;
    let handledInEditor = false;
    window.dispatchEvent(
      new CustomEvent('urano-editor-command', {
        detail: {
          command: 'focus-inline-title',
          onHandled: () => {
            handledInEditor = true;
          },
        },
      })
    );
    if (!handledInEditor) {
      setShowLeftSidebar(true);
      setSidebarTab('files');
      window.dispatchEvent(
        new CustomEvent('urano:start-rename', { detail: { path: activeFile } })
      );
    }
  };

  // Dispatch editor formatting / line / link command
  const dispatchEditorCommand = (command: string) => {
    window.dispatchEvent(new CustomEvent('urano-editor-command', { detail: { command } }));
  };

  // Open Random Note
  const handleOpenRandomNote = () => {
    const ignoreFilters = useSettingsStore.getState().settings.userIgnoreFilters || [];
    const normRoot = activeVault ? normalizePath(activeVault) : '';
    const mdNotes = vaultFiles.filter((f) => {
      if (f.isDir || !/\.(md|markdown)$/i.test(f.name)) return false;
      const rel =
        normRoot && normalizePath(f.path).toLowerCase().startsWith(`${normRoot.toLowerCase()}/`)
          ? normalizePath(f.path).slice(normRoot.length + 1)
          : f.name;
      return !isPathExcluded(rel, ignoreFilters);
    });
    if (mdNotes.length === 0) {
      showNotice(t('app.notices.noMarkdownNotes'), 2500, 'info');
      return;
    }
    const pool =
      mdNotes.length > 1 && activeFile
        ? mdNotes.filter((f) => !isSamePath(f.path, activeFile))
        : mdNotes;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    if (chosen) {
      handleOpenFile(chosen.path);
    }
  };

  // Create Unique Zettelkasten Note (YYYYMMDDHHmm.md)
  const handleCreateUniqueNote = async () => {
    if (!activeVault) return;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const baseStamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(
      now.getHours()
    )}${pad(now.getMinutes())}`;
    const existingLower = new Set(vaultFiles.map((f) => f.name.toLowerCase()));
    let candidate = `${baseStamp}.md`;
    let suffix = 1;
    while (existingLower.has(candidate.toLowerCase())) {
      candidate = `${baseStamp}-${suffix}.md`;
      suffix++;
    }
    if (!activeTab || !activeTab.filePath || activeTab.type === 'empty') {
      reuseActiveTabRef.current = true;
    }
    const created = await createNote(activeVault, candidate);
    if (created) {
      handleOpenFile(created);
    }
  };

  // Show File Properties
  const handleShowProperties = () => {
    const store = useSettingsStore.getState();
    if (store.settings.propertiesInDocument === 'hidden') {
      store.setSetting('propertiesInDocument', 'visible');
    }
    if (viewMode === 'reading') {
      handleChangeViewMode(lastEditingModeRef.current || 'live-preview');
    }
  };

  // Registered commands for Command Palette (Ctrl+P), Pinned Commands, and Hotkeys (0 no-ops)
  const paletteCommands: CommandItem[] = [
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
    if (cmd.id === 'workspace:toggle-backlinks' || cmd.id === 'backlink:toggle-in-document') {
      return corePlugins.backlink;
    }
    return true;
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
    (window as any).__uranoInitialSearchQuery = searchQuery;
    setShowLeftSidebar(true);
    setSidebarTab('search');
    window.dispatchEvent(
      new CustomEvent('urano-search', { detail: { query: searchQuery } })
    );
  }, []);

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
      const { isDirty: dirty, activeFile: currentFile, saveCurrentFile: flush } =
        useVaultStore.getState();
      if (dirty && currentFile) {
        await flush();
      }
      window.location.reload();
    },
  };
  paletteCommandsRef.current = paletteCommands;

  const renderRibbonAction = (itemId: string) => {
    switch (itemId) {
      case 'switcher':
        return corePlugins.switcher ? (
          <Tooltip key="switcher" content={t('app.ribbon.openQuickSwitcher')} shortcut="Ctrl+O" position="right">
            <button
              onClick={() => {
                setPaletteMode('files');
                setPaletteOpen(true);
              }}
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
              onClick={handleOpenGraphTab}
              className={`side-dock-ribbon-action ${activeTabId === 'workspace-graph-view' ? 'is-active' : ''}`}
            >
              <GitFork size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'canvas':
        return corePlugins.canvas ? (
          <Tooltip key="canvas" content={t('app.ribbon.createNewCanvas')} position="right">
            <button onClick={handleCreateCanvas} className="side-dock-ribbon-action">
              <Grid2X2 size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'daily-notes':
        return corePlugins['daily-notes'] ? (
          <Tooltip key="daily-notes" content={t('app.ribbon.openDailyNote')} position="right">
            <button onClick={handleOpenDailyNote} className="side-dock-ribbon-action">
              <Calendar size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'templates':
        return corePlugins.templates ? (
          <Tooltip key="templates" content={t('app.ribbon.insertTemplate')} position="right">
            <button onClick={handleOpenTemplateModal} className="side-dock-ribbon-action">
              <Copy size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'command-palette':
        return corePlugins['command-palette'] ? (
          <Tooltip key="command-palette" content={t('app.ribbon.openCommandPalette')} shortcut="Ctrl+P" position="right">
            <button
              onClick={() => {
                setPaletteMode('commands');
                setPaletteOpen(true);
              }}
              className="side-dock-ribbon-action"
            >
              <Terminal size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'bases':
        return corePlugins.bases ? (
          <Tooltip key="bases" content={t('app.ribbon.createNewBase')} position="right">
            <button onClick={handleCreateBase} className="side-dock-ribbon-action">
              <LayoutList size={18} />
            </button>
          </Tooltip>
        ) : null;
      case 'sync':
        return corePlugins.sync ? (
          <Tooltip key="sync" content={t('app.ribbon.syncNow')} position="right">
            <button
              onClick={() => {
                if (activeVault) triggerSync(activeVault);
              }}
              className="side-dock-ribbon-action hover:text-sky-400"
            >
              <RefreshCw size={17} className={isSyncing ? 'animate-spin text-sky-400' : ''} />
            </button>
          </Tooltip>
        ) : null;
      default:
        return null;
    }
  };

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
    <div className="flex flex-col h-full w-full bg-urano-bg text-urano-text overflow-hidden select-none">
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
        <div className="side-dock-ribbon">
          {/* Logo at the top */}
          <div className="mb-2 p-1 flex items-center justify-center">
            <UranoLogo size={22} className="hover:scale-105 transition-transform" />
          </div>

          {/* Toggle sidebar button if sidebar is currently collapsed */}
          {!showLeftSidebar && (
            <Tooltip content={t('app.ribbon.showSidebar')} position="right">
              <button
                onClick={() => setShowLeftSidebar(true)}
                className="side-dock-ribbon-action text-urano-muted hover:text-urano-text"
              >
                <PanelLeft size={18} />
              </button>
            </Tooltip>
          )}

          {/* Dynamic Ribbon Items according to user configuration and order */}
          {(settings.ribbonItems || [])
            .filter((item) => item.visible)
            .map((item) => renderRibbonAction(item.id))}

          <div className="flex-1" />

          {/* Settings (Ctrl+,) at Bottom of Ribbon — only shown when left sidebar is collapsed */}
          {!showLeftSidebar && (
            <Tooltip content={t('app.ribbon.settings')} shortcut="Ctrl+," position="right">
              <button
                onClick={() => openSettings()}
                aria-label={t('app.ribbon.settings')}
                className="side-dock-ribbon-action mb-1 text-urano-muted hover:text-urano-text"
              >
                <Settings size={18} />
              </button>
            </Tooltip>
          )}
        </div>
        )}

        {/* ========================================================
            Urano Left Collapsible Sidebar Dock
            Section A: Fila Superior del Panel Izquierdo (4 botones)
            ======================================================== */}
        {showLeftSidebar && (
          <aside className="w-64 bg-urano-sidebar border-r border-urano-border flex flex-col shrink-0">
            {/* A. Fila Superior del Panel Izquierdo (4 botones) */}
            <div className="h-10 px-2.5 border-b border-urano-border flex items-center justify-between bg-urano-sidebar shrink-0">
              {/* 1. Botón "Toggle Left Sidebar" */}
              <Tooltip content={t('app.ribbon.hideSidebar')} position="bottom">
                <button
                  onClick={() => setShowLeftSidebar(false)}
                  className="clickable-icon nav-action-button p-1 rounded"
                  aria-label={t('app.ribbon.hideSidebar')}
                >
                  <PanelLeftClose size={17} />
                </button>
              </Tooltip>

              {/* 2. Las 3 pestañas superiores del panel lateral */}
              <div className="flex items-center gap-1">
                {/* Archivos */}
                {corePlugins['file-explorer'] && (
                  <Tooltip content={t('app.sidebar.files')} position="bottom">
                    <button
                      onClick={() => setSidebarTab('files')}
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
                      onClick={() => setSidebarTab('search')}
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
                      onClick={() => setSidebarTab('bookmarks')}
                      className={`clickable-icon nav-action-button p-1 rounded ${
                        sidebarTab === 'bookmarks' ? 'is-active' : ''
                      }`}
                      aria-label={t('app.sidebar.bookmarks')}
                    >
                      <Bookmark size={17} />
                    </button>
                  </Tooltip>
                )}
              </div>
            </div>

            {/* Panel View Content */}
            <div className="flex-1 overflow-hidden flex flex-col min-h-0">
              {sidebarTab === 'files' && corePlugins['file-explorer'] && (
                <div className="flex-1 overflow-y-auto">
                  <FileTree items={fileTree} onOpenInNewTab={handleOpenInNewTab} onOpenFile={handleOpenFile} />
                </div>
              )}
              {sidebarTab === 'search' && corePlugins['global-search'] && (
                <div className="flex-1 overflow-hidden">
                  <GlobalSearchPanel onOpenFile={handleOpenFile} />
                </div>
              )}
              {sidebarTab === 'bookmarks' && corePlugins.bookmarks && (
                <div className="flex-1 overflow-hidden">
                  <BookmarksPanel
                    onOpenFile={handleOpenFile}
                    onOpenInNewTab={handleOpenInNewTab}
                    onRevealFolder={handleRevealInExplorer}
                    onOpenSearch={handleOpenBookmarkedSearch}
                  />
                </div>
              )}
            </div>

            {/* Urano Bottom Vault Switcher (⌄ prueba) & Action Icons (? y ⚙) */}
            <div className="p-2 border-t border-urano-border bg-urano-sidebar flex items-center justify-between text-xs text-urano-muted shrink-0">
              <button
                onClick={handleVaultSwitcherClick}
                className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-urano-hover hover:text-urano-text text-urano-text font-medium max-w-[145px] truncate transition-colors text-left"
                title={t('app.sidebar.vaultSwitcher')}
              >
                <ChevronDown size={14} className="text-orange-500 shrink-0" />
                <span className="truncate">{vaultName || t('app.vaultMenu.defaultVaultName')}</span>
              </button>

              <div className="flex items-center gap-0.5 text-urano-muted">
                <button
                  onClick={handleHelpClick}
                  title={t('app.sidebar.help')}
                  className="p-1.5 hover:text-urano-text hover:bg-urano-hover rounded transition-colors"
                >
                  <HelpCircle size={15} />
                </button>
                <button
                  onClick={() => openSettings()}
                  title={t('app.sidebar.settingsTitle')}
                  aria-label={t('app.ribbon.settings')}
                  className="p-1.5 hover:text-urano-text hover:bg-urano-hover rounded transition-colors"
                >
                  <Settings size={15} />
                </button>
              </div>
            </div>
          </aside>
        )}

        {/* ========================================================
            Center Main Workspace (Tabs + Editor / Graph / Canvas / Base)
            ======================================================== */}
        <main className="flex-1 flex flex-col overflow-hidden bg-urano-bg min-w-0">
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
          {settings.showTabTitleBar && (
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
          <div className="flex-1 overflow-hidden relative">
            {activeTabId === 'workspace-graph-view' || activeTab?.type === 'graph' ? (
              <GraphView onSelectNote={handleOpenFile} />
            ) : activeFile?.toLowerCase().endsWith('.canvas') || activeTab?.type === 'canvas' ? (
              <CanvasView filePath={activeFile || activeTab?.filePath || ''} />
            ) : activeFile?.toLowerCase().endsWith('.base') || activeTab?.type === 'base' ? (
              <BaseView filePath={activeFile || activeTab?.filePath || ''} />
            ) : (activeFile && isImagePath(activeFile)) || activeTab?.type === 'image' ? (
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
              <div className="flex-1 h-full flex flex-col items-center justify-center p-8 text-center bg-urano-bg select-none">
                <UranoLogo
                  size={68}
                  style={{ width: '68px', height: '68px', filter: 'drop-shadow(0 6px 16px rgba(249, 115, 22, 0.28))' }}
                />
                <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--text-normal)', marginTop: '12px' }}>
                  {t('app.emptyState.title')}
                </h2>
                <p style={{ fontSize: '13px', color: 'var(--text-muted)', maxWidth: '340px', textAlign: 'center', lineHeight: 1.5, marginTop: '6px', marginBottom: '24px' }}>
                  {t('app.emptyState.description')}
                </p>

                <div className="empty-state-action-list">
                  <button
                    type="button"
                    onClick={() => {
                      reuseActiveTabRef.current = true;
                      handleCreateUntitledNote();
                    }}
                    className="empty-state-action-btn"
                  >
                    <div className="empty-state-action-left">
                      <SquarePen size={16} />
                      <span>{t('app.emptyState.newNote')}</span>
                    </div>
                    <span className="empty-state-action-hotkey">Ctrl + N</span>
                  </button>

                  {corePlugins.bases && (
                    <button
                      type="button"
                      onClick={() => {
                        reuseActiveTabRef.current = true;
                        handleCreateBase();
                      }}
                      className="empty-state-action-btn"
                    >
                      <div className="empty-state-action-left">
                        <Table size={16} />
                        <span>{t('app.emptyState.newBase')}</span>
                      </div>
                    </button>
                  )}

                  {corePlugins.canvas && (
                    <button
                      type="button"
                      onClick={() => {
                        reuseActiveTabRef.current = true;
                        handleCreateCanvas();
                      }}
                      className="empty-state-action-btn"
                    >
                      <div className="empty-state-action-left">
                        <LayoutGrid size={16} />
                        <span>{t('app.emptyState.newCanvas')}</span>
                      </div>
                    </button>
                  )}

                  {corePlugins.switcher && (
                    <button
                      type="button"
                      onClick={() => {
                        setPaletteMode('files');
                        setPaletteOpen(true);
                      }}
                      className="empty-state-action-btn"
                    >
                      <div className="empty-state-action-left">
                        <Search size={16} />
                        <span>{t('app.emptyState.goToFile')}</span>
                      </div>
                      <span className="empty-state-action-hotkey">Ctrl + O</span>
                    </button>
                  )}
                </div>
              </div>
            )}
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
            notesContentMap={notesContentMap}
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
      <NoteComposerModal
        request={noteComposerRequest}
        onClose={() => setNoteComposerRequest(null)}
      />

      {/* File Recovery Snapshots Modal */}
      <FileRecoveryModal
        isOpen={showFileRecoveryModal}
        onClose={() => setShowFileRecoveryModal(false)}
      />

      {/* Settings modal (Urano .modal.mod-settings) — Ctrl+, / ⚙ */}
      <SettingsModal
        commands={paletteCommands}
        onOpenHelp={() => {
          handleHelpClick();
          openExternalUrl('https://github.com/FranciscoArias10/Urano#readme');
        }}
        onOpenSyncLogs={() => setShowLogs(true)}
        onOpenLocalesFolder={handleOpenLocalesFolder}
      />

      {/* Google Drive Sync Configuration Modal */}
      <SyncConfigModal />

      {/* Sync Logs & Telemetry Modal */}
      <SyncLogsModal
        isOpen={showLogs}
        onClose={() => setShowLogs(false)}
      />

      {/* Floating popover for Vault Switcher (theme-aware) */}
      {vaultSwitcherAnchor && (
        <div
          ref={vaultSwitcherPopoverRef}
          style={{
            background: 'var(--background-primary)',
            border: '1px solid var(--background-modifier-border)',
            borderRadius: '8px',
            padding: '4px',
            minWidth: '190px',
            boxShadow: '0 8px 24px var(--background-modifier-box-shadow)',
            zIndex: 300,
            position: 'fixed',
            bottom: `${window.innerHeight - vaultSwitcherAnchor.top + 6}px`,
            left: `${vaultSwitcherAnchor.left}px`,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {recentVaults.map((vault) => {
            const isActive = activeVault === vault.path;
            return (
              <button
                key={vault.path}
                type="button"
                onClick={async () => {
                  setVaultSwitcherAnchor(null);
                  if (vault.path !== activeVault) {
                    await setVault(vault.path);
                  }
                }}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[5px] text-[13px] transition-colors cursor-pointer text-left ${
                  isActive
                    ? 'text-urano-text bg-[var(--interactive-normal)]'
                    : 'text-urano-text hover:text-urano-text hover:bg-[var(--interactive-hover)]'
                }`}
              >
                <span className="truncate max-w-[150px]" title={vault.path}>
                  {vault.name}
                </span>
                {isActive && (
                  <Check size={15} className="text-[#e06c1b] shrink-0 ml-2" />
                )}
              </button>
            );
          })}

          <div style={{ borderTop: '1px solid var(--background-modifier-border)', margin: '4px 0' }} />

          <button
            type="button"
            onClick={() => {
              setVaultSwitcherAnchor(null);
              setShowVaultManager(true);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[5px] text-[13px] text-urano-text hover:text-urano-text hover:bg-[var(--interactive-hover)] transition-colors cursor-pointer text-left"
          >
            <Vault size={16} className="text-urano-muted shrink-0" />
            <span>{t('app.vaultMenu.manageVaults')}</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              setVaultSwitcherAnchor(null);
              await useVaultStore.getState().closeActiveFile();
              clearImageBlobUrlCache();
              useVaultStore.setState({
                activeVault: null,
                vaultName: null,
                fileTree: [],
                files: [],
                bookmarks: [],
                activeFile: null,
                activeFileName: null,
                fileContent: '',
                isDirty: false,
                notesContentMap: {},
                pendingRenamePrompt: null,
                embeddedBacklinksOverrides: {},
              });
              setTabs([]);
              setActiveTabId('');
              setNavHistory({});
              localStorage.removeItem('urano_last_vault');
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[5px] text-[13px] text-urano-muted hover:text-urano-text hover:bg-[var(--interactive-hover)] transition-colors cursor-pointer text-left"
          >
            <FolderX size={16} className="text-urano-muted shrink-0" />
            <span>{t('app.vaultMenu.closeVault')}</span>
          </button>
        </div>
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
    return <SettingsWindow />;
  }
  return <MainApp />;
};
