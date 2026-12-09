import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { FileItem } from '../../types';
import { useVaultStore } from '../../stores/vaultStore';
import { useSettingsStore } from '../../stores/settingsStore';

/**
 * File tree of the active vault for the folder / note pickers in Settings.
 *
 * In the main window this is `vaultStore.fileTree`. In the standalone Settings
 * window that tree is empty, so the vault is listed from disk instead, and listed
 * again whenever the window regains focus: notes and folders created in the main
 * window while Settings stays open then show up without reopening it.
 */
export function useSettingsVaultTree(): { tree: FileItem[]; vaultPath: string } {
  const fileTree = useVaultStore((s) => s.fileTree);
  const activeVault = useVaultStore((s) => s.activeVault);
  const settingsVaultPath = useSettingsStore((s) => s.vaultPath);
  const detectAll = useSettingsStore((s) => s.settings.detectAllFileExtensions);
  const configDir = useSettingsStore((s) => s.settings.configFolderOverride) || '.urano';

  const vaultPath = settingsVaultPath || activeVault || '';
  const [fallbackTree, setFallbackTree] = useState<FileItem[]>([]);
  const usesFallback = fileTree.length === 0 && Boolean(vaultPath);

  useEffect(() => {
    if (!usesFallback) return;
    let cancelled = false;
    const load = () => {
      invoke<FileItem[]>('list_vault_files', { vaultPath, detectAll, configDir })
        .then((items) => {
          if (!cancelled && Array.isArray(items)) setFallbackTree(items);
        })
        .catch(() => {});
    };
    load();
    window.addEventListener('focus', load);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', load);
    };
  }, [usesFallback, vaultPath, detectAll, configDir]);

  return { tree: usesFallback ? fallbackTree : fileTree, vaultPath };
}
