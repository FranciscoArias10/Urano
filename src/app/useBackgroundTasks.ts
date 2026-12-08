import { useEffect } from 'react';
import { useSyncStore } from '../stores/syncStore';
import { useVaultStore } from '../stores/vaultStore';
import { useSettingsStore, type UranoSettings } from '../stores/settingsStore';
import { isImagePath } from '../services/storageAdapter';

/** Background pull interval for Google Drive changes made on other devices. */
const BACKGROUND_SYNC_INTERVAL_MS = 5 * 60 * 1000;

export function useDriveAutoSync(
  corePlugins: UranoSettings['corePlugins'],
  activeVault: string | null,
  vaultName: string | null
): void {
  const { triggerSync, notifyVaultChanged } = useSyncStore();
  const syncAuthenticated = useSyncStore((s) => s.isAuthenticated);
  const autoSyncEnabled = useSyncStore((s) => s.autoSyncEnabled);
  const syncOnline = useSyncStore((s) => s.isOnline);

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
}

export function useFileRecoveryTicker(
  corePlugins: UranoSettings['corePlugins'],
  activeVault: string | null
): void {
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
}
