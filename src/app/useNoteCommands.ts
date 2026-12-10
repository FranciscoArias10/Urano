import React from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';
import { useVaultStore, isNativeVaultFile } from '../stores/vaultStore';
import { useSettingsStore, clampZoomLevel } from '../stores/settingsStore';
import type { useT } from '../stores/localeStore';
import type { useNoticeStore } from '../components/common/Notice';
import type { TabItem } from '../components/tabs/TabBar';
import type { ViewMode } from '../components/layout/ViewHeader';
import type { FileItem } from '../types';
import { confirmDialog } from '../utils/confirmDialog';
import { isPathExcluded, isSamePath, normalizePath } from '../utils/pathUtils';

interface NoteCommandsOptions {
  activeVault: string | null;
  activeFile: string | null;
  activeFileName: string | null;
  activeFileTitle: string;
  activeTab: TabItem | undefined;
  vaultFiles: FileItem[];
  viewMode: ViewMode;
  reuseActiveTabRef: React.MutableRefObject<boolean>;
  lastEditingModeRef: React.MutableRefObject<Exclude<ViewMode, 'reading'>>;
  handleChangeViewMode: (targetMode: ViewMode) => void;
  handleOpenFile: (filePath: string) => void;
  setShowLeftSidebar: React.Dispatch<React.SetStateAction<boolean>>;
  setSidebarTab: React.Dispatch<React.SetStateAction<'files' | 'search' | 'bookmarks'>>;
  showNotice: ReturnType<typeof useNoticeStore.getState>['showNotice'];
  t: ReturnType<typeof useT>;
}

/**
 * Note and file commands of the main window: create notes / canvases / bases / daily
 * notes, the view header "More options" actions on the active file, and app commands
 * (fullscreen, zoom, open externally, random note, unique note, properties).
 */
export function useNoteCommands({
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
}: NoteCommandsOptions) {
  const {
    setVault,
    createNote,
    createUntitledNote,
    createUntitledCanvas,
    createUntitledBase,
    openTodayDailyNote,
    openAdjacentDailyNote,
    createUntitledFolder,
    renameNoteWithLinkRefactor,
    moveItem,
    duplicateNote,
    deleteItem,
  } = useVaultStore();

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

  const handleCreateRootFolder = async () => {
    if (!activeVault) return;
    await createUntitledFolder(activeVault);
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
        t(useSettingsStore.getState().settings.trashOption === 'none' ? 'app.dialogs.confirmDelete' : 'app.dialogs.confirmDeleteToTrash', { name }),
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
    // Same range and step as the Settings slider, so the level survives a restart.
    const next = mode === 'reset' ? 100 : clampZoomLevel(mode === 'in' ? cur + 10 : cur - 10);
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

  return {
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
  };
}
