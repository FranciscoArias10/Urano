/** Settings → Sync (Google Drive) options. */
import { Translate } from '../../../stores/settingsStore';
import { Toggle, SettingButton, StatusPill } from '../SettingControls';
import { type SettingTabBuildContext, type SettingTabDef, makePluginTab } from './shared';

export function buildSyncTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, ctx, sync, activeVault } = c;
  /* ---------------- Sync (Google Drive) ----------------
     Mirrors Urano's Sync tab (urano.asar/app.js `mie.display`): account / remote vault
     first, then "Sync status" with its Pause/Resume-style action, then "Activity log" → View
     (`optionSyncLog` + `buttonView`). */
  const syncStatusKey = `sync.status.${sync.isSyncing ? 'syncing' : sync.status}` as Parameters<Translate>[0];
  const syncStatusTone =
    sync.isSyncing
      ? 'active'
      : sync.status === 'synced'
      ? 'success'
      : sync.status === 'conflict'
      ? 'warning'
      : sync.status === 'error' || sync.status === 'offline'
      ? 'error'
      : 'neutral';

  const syncTab = makePluginTab(c, 'sync', [
    {
      id: 'sync-account-group',
      heading: t('sync.account'),
      items: [
        {
          id: 'sync-account',
          name: sync.isAuthenticated && sync.user ? sync.user.name : t('sync.account'),
          desc: sync.isAuthenticated && sync.user
            ? t('sync.connectedAs', { name: sync.user.name, email: sync.user.email })
            : t('sync.notConnected'),
          aliases: ['google', 'drive', 'login', 'sign in', 'account'],
          control: sync.isAuthenticated ? (
            <div className="flex items-center gap-2">
              {sync.userAvatar ? (
                <img
                  src={sync.userAvatar}
                  alt={sync.userName || 'Google'}
                  referrerPolicy="no-referrer"
                  className="w-6 h-6 rounded-full border border-urano-border"
                />
              ) : null}
              <SettingButton onClick={() => sync.logout()}>{t('sync.disconnect')}</SettingButton>
            </div>
          ) : (
            <SettingButton cta disabled={sync.isAuthenticating} onClick={() => sync.loginWithGoogle()}>
              {sync.isAuthenticating ? t('sync.connecting') : t('sync.connect')}
            </SettingButton>
          ),
        },
      ],
    },
    {
      id: 'sync-options-group',
      heading: t('sync.statusName'),
      items: [
        {
          id: 'sync-auto',
          name: t('sync.autoSync'),
          desc: t('sync.autoSyncDesc'),
          aliases: ['auto', 'automatic', 'real time'],
          control: (
            <Toggle
              value={sync.autoSyncEnabled}
              onChange={(enabled) => sync.setAutoSyncEnabled(enabled)}
              ariaLabel={t('sync.autoSync')}
            />
          ),
        },
        {
          id: 'sync-status',
          name: t('sync.statusName'),
          desc: activeVault
            ? sync.lastSynced
              ? t('sync.lastSynced', { time: sync.lastSynced })
              : t('sync.never')
            : t('sync.noVault'),
          control: (
            <>
              <StatusPill tone={syncStatusTone}>{t(syncStatusKey)}</StatusPill>
              <SettingButton
                cta
                disabled={!activeVault || sync.isSyncing || !sync.isAuthenticated || !sync.isOnline}
                onClick={() => activeVault && sync.triggerSync(activeVault)}
              >
                {t('sync.syncNow')}
              </SettingButton>
            </>
          ),
        },
        {
          id: 'sync-log',
          name: t('sync.activityLog'),
          desc: t('sync.activityLogDesc'),
          aliases: ['log', 'history'],
          control: <SettingButton onClick={ctx.onOpenSyncLogs}>{t('sync.viewLog')}</SettingButton>,
        },
        {
          id: 'sync-manage',
          name: t('sync.manage'),
          desc: t('sync.manageDesc'),
          aliases: ['drive', 'remote', 'download', 'vaults'],
          control: (
            <SettingButton disabled={!sync.isAuthenticated} onClick={() => sync.setShowConfigModal(true)}>
              {t('general.manage')}
            </SettingButton>
          ),
        },
      ],
    },
  ]);
  return syncTab;
}
