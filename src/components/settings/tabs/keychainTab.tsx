/** Settings → Keychain. */
import { KeyRound } from 'lucide-react';
import { SettingButton, StatusPill } from '../SettingControls';
import { ICON, type SettingTabBuildContext, type SettingTabDef } from './shared';

export function buildKeychainTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, sync } = c;
  /* ---------------- Keychain ---------------- */
  const keychain: SettingTabDef = {
    id: 'keychain',
    name: t('tab.keychain'),
    icon: <KeyRound size={ICON} />,
    section: 'options',
    groups: [
      {
        id: 'keychain-secrets',
        heading: t('keychain.secrets'),
        items: [
          {
            id: 'gdrive-session',
            name: t('keychain.gdrive'),
            desc: t('keychain.gdriveDesc'),
            aliases: ['oauth', 'google', 'session', 'token'],
            control: (
              <>
                <StatusPill tone={sync.isAuthenticated ? 'success' : 'neutral'}>
                  {sync.isAuthenticated ? t('keychain.connected') : t('keychain.notConnected')}
                </StatusPill>
                {sync.isAuthenticated ? (
                  <SettingButton onClick={() => sync.logout()}>{t('keychain.revoke')}</SettingButton>
                ) : (
                  <SettingButton onClick={() => sync.loginWithGoogle()}>
                    {sync.isAuthenticating ? t('sync.openAgain') : t('keychain.signIn')}
                  </SettingButton>
                )}
              </>
            ),
          },
        ],
      },
    ],
  };
  return keychain;
}
