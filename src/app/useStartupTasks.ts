import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { isNativeVaultFile, useVaultStore } from '../stores/vaultStore';
import { useSyncStore } from '../stores/syncStore';
import { translate as translateSettings, useSettingsStore } from '../stores/settingsStore';
import type { useT } from '../stores/localeStore';
import { useNoticeStore } from '../components/common/Notice';
import { checkUranoUpdates } from '../components/settings/settingsTabs';
import { validateVaultRelativePath } from '../utils/fileNameValidation';
import { isSamePath, normalizePath, resolveVaultLinkTarget } from '../utils/pathUtils';

const LAUNCH_ARGS_DONE_KEY = 'urano_launch_args_done';

interface StartupTasksOptions {
  t: ReturnType<typeof useT>;
  setVault: ReturnType<typeof useVaultStore.getState>['setVault'];
}

export interface StartupState {
  isStartupLoading: boolean;
  isStartupFading: boolean;
  startupMessage: string;
}

/**
 * On mount: restores the previous vault, checks the Google auth status, reports the
 * startup time / available updates, and handles `urano://` URI callbacks and CLI arguments.
 */
export function useStartupTasks({ t, setVault }: StartupTasksOptions): StartupState {
  const { checkAuthStatus } = useSyncStore();
  const markStartupComplete = useSettingsStore((s) => s.markStartupComplete);
  const [isStartupLoading, setIsStartupLoading] = useState(true);
  const [isStartupFading, setIsStartupFading] = useState(false);
  const [startupMessage, setStartupMessage] = useState<string>(() => t('startUp.loadingVault') || 'Cargando bóveda...');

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

    /** Opens a path given on the command line: a vault folder, or a file of a known vault. */
    const openLaunchPath = async (path: string) => {
      const notifyFailure = () =>
        useNoticeStore
          .getState()
          .showNotice(translateSettings('general.cliOpenFailed', { path }), 5000, 'error');

      if (!isNativeVaultFile(path)) {
        await setVault(path).catch(notifyFailure);
        return;
      }
      const { activeVault, recentVaults } = useVaultStore.getState();
      const target = normalizePath(path).toLowerCase();
      const vault = [activeVault, ...recentVaults.map((v) => v.path)].find(
        (v) => v && target.startsWith(`${normalizePath(v).replace(/\/+$/, '').toLowerCase()}/`)
      );
      if (!vault) {
        notifyFailure();
        return;
      }
      try {
        if (!isSamePath(activeVault, vault)) await setVault(vault);
        const file = useVaultStore.getState().files.find((f) => isSamePath(f.path, path));
        if (file) await useVaultStore.getState().selectFile(file.path);
        else notifyFailure();
      } catch {
        notifyFailure();
      }
    };

    const processStartupInputs = async () => {
      const queryUri = new URLSearchParams(window.location.search).get('uri');
      if (queryUri) {
        await dispatchUranoUri(queryUri);
      }
      try {
        // The process keeps its arguments, so a reload (Ctrl+R) would open them again over
        // whatever the user is working on. sessionStorage lasts exactly one run of the app.
        if (sessionStorage.getItem(LAUNCH_ARGS_DONE_KEY)) return;
        sessionStorage.setItem(LAUNCH_ARGS_DONE_KEY, '1');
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
            await openLaunchPath(trimmed);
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

  return { isStartupLoading, isStartupFading, startupMessage };
}
