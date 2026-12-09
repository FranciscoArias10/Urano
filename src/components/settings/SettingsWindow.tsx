import React, { useEffect, useState, useMemo } from 'react';
import { SettingsModal } from './SettingsModal';
import { SyncLogsModal } from '../sync/SyncLogsModal';
import { SyncConfigModal } from '../sync/SyncConfigModal';
import { NoticeContainer, useNoticeStore } from '../common/Notice';
import { getConfigFolder, useSettingsStore, URANO_ACCENT } from '../../stores/settingsStore';
import { useVaultStore } from '../../stores/vaultStore';
import { useSyncStore } from '../../stores/syncStore';
import { applyBaseTheme, themeService } from '../../services/themeService';
import { applyWindowTranslucency } from '../../services/windowTranslucency';
import { useLocaleStore, useT } from '../../stores/localeStore';
import { openExternalUrl } from '../../editor/liveMarkdown';
import { invoke } from '@tauri-apps/api/core';
import { WindowControls } from '../layout/WindowControls';
import type { CommandItem } from '../palette/CommandPalette';
import {
  FilePlus,
  FileSearch,
  GitFork,
  Grid2X2,
  Calendar,
  Copy,
  PanelLeft,
  ArrowLeftRight,
  FolderPlus,
  RotateCw,
  RefreshCw,
  FolderOpen,
  Settings,
  BookOpen,
  Code,
  History,
  Clock,
} from 'lucide-react';

export const SettingsWindow: React.FC = () => {
  const t = useT();
  const settings = useSettingsStore((s) => s.settings);
  const activeVault = useVaultStore((s) => s.activeVault);
  const activeVaultName = useVaultStore((s) => s.vaultName);
  const [showLogs, setShowLogs] = useState(false);
  const showNotice = useNoticeStore((s) => s.showNotice);

  // Not memoized on `t`: useT() returns the same function in every language, so a memo
  // would keep the title from before the dictionary loaded ("Settings" instead of
  // "Preferencias"). useT() re-renders this component when the language changes.
  let vName = activeVaultName || (activeVault ? activeVault.split(/[\\/]/).filter(Boolean).pop() : '') || '';
  if (!vName && typeof window !== 'undefined') {
    vName = new URLSearchParams(window.location.search).get('vault') || '';
  }
  const baseTitle = t('settings.windowTitle');
  const settingsWindowTitle = vName ? `${baseTitle} - ${vName} - Urano` : `${baseTitle} - Urano`;

  // Window title synchronization
  useEffect(() => {
    document.title = settingsWindowTitle;
    try {
      import('@tauri-apps/api/window')
        .then(({ getCurrentWindow }) => getCurrentWindow().setTitle(settingsWindowTitle))
        .catch(() => {});
    } catch {}
  }, [settingsWindowTitle]);

  // Synchronize CSS body classes with frame style
  useEffect(() => {
    document.body.classList.toggle('is-frameless', settings.windowFrameStyle !== 'native');
    document.body.classList.toggle('is-hidden-frameless', settings.windowFrameStyle === 'hidden');
    document.body.classList.add('is-popout-modal');
  }, [settings.windowFrameStyle]);

  // Synchronize native decorations if frameStyle changes
  useEffect(() => {
    const isNative = settings.windowFrameStyle === 'native';
    invoke('set_window_decorations', { decorations: isNative }).catch(() => {
      import('@tauri-apps/api/window')
        .then(({ getCurrentWindow }) => getCurrentWindow().setDecorations(isNative))
        .catch(() => {});
    });
  }, [settings.windowFrameStyle]);

  // Synchronize CSS tokens, zoom level, translucent effect, and theme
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
    applyBaseTheme(settings.theme);
  }, [settings]);

  useEffect(() => {
    applyWindowTranslucency(Boolean(settings.translucentWindow), settings.theme);
  }, [settings.translucentWindow, settings.theme]);

  useEffect(() => {
    const vault = activeVault || useSettingsStore.getState().vaultPath || '';
    void themeService.applyThemeByName(vault, settings.cssTheme || '');
    void themeService.applySnippets(vault, settings.enabledCssSnippets || []);
  }, [activeVault, settings.cssTheme, settings.enabledCssSnippets]);

  // Restore Google Drive auth + active vault on mount, and react to vault switches in MainApp
  useEffect(() => {
    void useSyncStore.getState().checkAuthStatus();

    const applyVaultContext = (nextVault: string | null) => {
      const clean = nextVault?.trim() || null;
      const name = clean ? clean.split(/[\\/]/).filter(Boolean).pop() || null : null;
      useVaultStore.setState({ activeVault: clean, vaultName: name, fileTree: [] });
      useSyncStore.getState().syncVaultContext(clean);
      void useLocaleStore.getState().loadVaultLocales(clean);
      if (clean) {
        useSettingsStore.getState().loadFromVault(clean).catch(() => {});
      } else {
        useSettingsStore.setState({ vaultPath: null });
      }
    };

    const initialVault =
      (typeof localStorage !== 'undefined' ? localStorage.getItem('urano_last_vault') : null) ||
      useVaultStore.getState().activeVault;
    applyVaultContext(initialVault);

    const onStorage = (e: StorageEvent) => {
      if (e.key === 'urano_last_vault') {
        applyVaultContext(e.newValue);
      }
    };
    const onFocus = () => {
      const currentVault = useVaultStore.getState().activeVault;
      if (currentVault) {
        void useLocaleStore.getState().loadVaultLocales(currentVault);
      }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  useEffect(() => {
    void useLocaleStore.getState().loadVaultLocales(activeVault ?? null);
  }, [activeVault, settings.configFolderOverride]);

  const handleHelpClick = () => {
    showNotice(t('app.notices.shortcutsHelp'), 5000, 'info');
    openExternalUrl('https://github.com/FranciscoArias10/Urano#readme');
  };

  const handleOpenLocalesFolder = async () => {
    const vaultPath = useVaultStore.getState().activeVault;
    if (!vaultPath) {
      openExternalUrl('https://github.com/FranciscoArias10/Urano#languages');
      return;
    }
    const configDir = getConfigFolder(useSettingsStore.getState().settings);
    try {
      const dir = await invoke<string>('get_custom_locales_dir', { vaultPath, configDir });
      await invoke('open_path', { path: dir });
    } catch (err) {
      console.warn('[Urano] No se pudo abrir la carpeta de idiomas:', err);
      showNotice(`${vaultPath.replace(/[\\/]+$/, '')}/${configDir}/locales`, 4000, 'info');
    }
  };

  // Commands provided to the Hotkeys settings tab
  const commands: CommandItem[] = useMemo(
    () => [
      {
        id: 'file-explorer:new-note',
        name: t('commands.fileExplorer.newNote'),
        shortcut: 'Ctrl+N',
        icon: <FilePlus size={15} />,
        action: () => {},
      },
      {
        id: 'quick-switcher:open',
        name: t('commands.quickSwitcher.open'),
        shortcut: 'Ctrl+O',
        icon: <FileSearch size={15} />,
        action: () => {},
      },
      {
        id: 'graph:open',
        name: t('commands.graph.open'),
        shortcut: 'Ctrl+G',
        icon: <GitFork size={15} />,
        action: () => {},
      },
      {
        id: 'canvas:new',
        name: t('commands.canvas.new'),
        icon: <Grid2X2 size={15} />,
        action: () => {},
      },
      {
        id: 'daily-notes:today',
        name: t('commands.dailyNotes.today'),
        icon: <Calendar size={15} />,
        action: () => {},
      },
      {
        id: 'daily-notes:prev',
        name: t('commands.dailyNotes.prev'),
        icon: <Calendar size={15} />,
        action: () => {},
      },
      {
        id: 'daily-notes:next',
        name: t('commands.dailyNotes.next'),
        icon: <Calendar size={15} />,
        action: () => {},
      },
      {
        id: 'templates:insert',
        name: t('commands.templates.insert'),
        icon: <Copy size={15} />,
        action: () => {},
      },
      {
        id: 'templates:insert-current-date',
        name: t('commands.templates.insertCurrentDate'),
        icon: <Calendar size={15} />,
        action: () => {},
      },
      {
        id: 'templates:insert-current-time',
        name: t('commands.templates.insertCurrentTime'),
        icon: <Clock size={15} />,
        action: () => {},
      },
      {
        id: 'workspace:toggle-left-sidebar',
        name: t('commands.workspace.toggleLeftSidebar'),
        icon: <PanelLeft size={15} />,
        action: () => {},
      },
      {
        id: 'workspace:toggle-backlinks',
        name: t('commands.workspace.toggleBacklinks'),
        shortcut: 'Ctrl+Shift+B',
        icon: <ArrowLeftRight size={15} />,
        action: () => {},
      },
      {
        id: 'file-explorer:new-folder',
        name: t('commands.fileExplorer.newFolder'),
        icon: <FolderPlus size={15} />,
        action: () => {},
      },
      {
        id: 'file-explorer:refresh',
        name: t('commands.fileExplorer.refresh'),
        icon: <RotateCw size={15} />,
        action: () => {},
      },
      {
        id: 'sync:now',
        name: t('commands.sync.now'),
        icon: <RefreshCw size={15} />,
        action: () => {},
      },
      {
        id: 'app:open-vault',
        name: t('commands.app.openVault'),
        icon: <FolderOpen size={15} />,
        action: () => {},
      },
      {
        id: 'app:open-settings',
        name: t('commands.app.openSettings'),
        shortcut: 'Ctrl+,',
        icon: <Settings size={15} />,
        action: () => {},
      },
      {
        id: 'markdown:toggle-preview',
        name: t('commands.editor.toggleReadingView', { defaultValue: 'Markdown: Alternar vista de lectura' }),
        shortcut: 'Ctrl+E',
        icon: <BookOpen size={15} />,
        action: () => {},
      },
      {
        id: 'editor:toggle-source',
        name: t('commands.editor.toggleSourceMode', {
          defaultValue: 'Editor: Alternar código fuente / vista previa en vivo',
        }),
        icon: <Code size={15} />,
        action: () => {},
      },
      {
        id: 'file-recovery:open',
        name: t('commands.fileRecovery.open'),
        icon: <History size={15} />,
        action: () => window.dispatchEvent(new CustomEvent('urano:open-file-recovery')),
      },
    ],
    [t]
  );

  return (
    <div
      className="urano-app mod-settings-window h-full w-full overflow-hidden flex flex-col"
      style={{ backgroundColor: 'var(--background-primary, #1c1c1c)' }}
    >
      {settings.windowFrameStyle !== 'native' && (
        <div
          className="titlebar"
          data-tauri-drag-region
        >
          <div className="titlebar-inner" data-tauri-drag-region>
            <div className="titlebar-text" data-tauri-drag-region>
              {settingsWindowTitle}
            </div>
            <WindowControls />
          </div>
        </div>
      )}
      <div className="flex-1 overflow-hidden relative">
        <SettingsModal
          standalone={true}
          commands={commands}
          onOpenHelp={handleHelpClick}
          onOpenSyncLogs={() => setShowLogs(true)}
          onOpenLocalesFolder={handleOpenLocalesFolder}
        />
      </div>
      <SyncConfigModal />
      <SyncLogsModal isOpen={showLogs} onClose={() => setShowLogs(false)} />
      <NoticeContainer />
    </div>
  );
};
