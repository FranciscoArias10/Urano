/** Settings → General (about, account, advanced). */
import { CircleUser, Timer } from 'lucide-react';
import { useSyncStore } from '../../../stores/syncStore';
import { useLocaleStore } from '../../../stores/localeStore';
import { normalizeLanguageCode } from '../../../locales/languages';
import { requestAppRelaunch } from '../../../services/relaunchService';
import { LanguageDropdown } from '../LanguageDropdown';
import { useVaultStore } from '../../../stores/vaultStore';
import { openExternalUrl } from '../../../editor/liveMarkdown';
import { Toggle, SettingButton, ExtraButton, SettingLink } from '../SettingControls';
import { CheckForUpdatesButton, ICON, LOCALES_DOCS_URL, type SettingTabBuildContext, type SettingTabDef, URANO_LICENSE_URL, URANO_REPO } from './shared';

export function buildGeneralTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, ctx, settings, setSetting, set, startupMs, showNotice, sync, languages, languageAliases, chooseLanguageForRelaunch, languageNeedsRelaunch, relaunching, setRelaunching, appVersion } = c;
  /* ---------------- General ("about") ---------------- */
  const accountDesc = sync.isAuthenticated && sync.user
    ? t('general.yourAccountDesc', {
        name: sync.user.name || sync.user.email,
        email: sync.user.email,
      })
    : t('general.yourAccountDescNoLogin');

  const general: SettingTabDef = {
    id: 'general',
    name: t('tab.general'),
    icon: <CircleUser size={ICON} />,
    section: 'options',
    groups: [
      {
        id: 'general-app',
        items: [
          {
            id: 'version',
            name: t('general.version', { version: appVersion }),
            desc: (
              <SettingLink href={`https://github.com/${URANO_REPO}/releases`}>{t('general.readChangelog')}</SettingLink>
            ),
            descText: t('general.readChangelog'),
            control: <CheckForUpdatesButton t={t} />,
          },
          {
            id: 'auto-update',
            name: t('general.autoUpdate'),
            desc: t('general.autoUpdateDesc'),
            control: <Toggle value={settings.autoUpdate} onChange={set('autoUpdate')} ariaLabel={t('general.autoUpdate')} />,
          },
          {
            id: 'language',
            name: t('general.language'),
            desc: (
              <>
                {t('general.languageDesc')}
                {languageNeedsRelaunch && (
                  <>
                    <br />
                    <span className="mod-warning">{t('general.languageRelaunchNeeded')}</span>
                  </>
                )}
                <br />
                {ctx.onOpenLocalesFolder ? (
                  <SettingLink onClick={ctx.onOpenLocalesFolder}>{t('general.addLanguage')}</SettingLink>
                ) : (
                  <SettingLink href={LOCALES_DOCS_URL}>{t('general.addLanguage')}</SettingLink>
                )}
              </>
            ),
            descText: `${t('general.languageDesc')} ${t('general.addLanguage')}`,
            aliases: ['idioma', 'language', 'english', 'español', 'spanish', ...languageAliases],
            control: (
              <>
              {languageNeedsRelaunch && (
                <SettingButton
                  cta
                  loading={relaunching}
                  onClick={async () => {
                    setRelaunching(true);
                    try {
                      await requestAppRelaunch();
                    } catch (err) {
                      console.error('[Urano] No se pudo reiniciar:', err);
                      showNotice(t('general.relaunchFailed'), 4000, 'error');
                      setRelaunching(false);
                    }
                  }}
                >
                  {t('general.relaunch')}
                </SettingButton>
              )}
              <LanguageDropdown
                value={normalizeLanguageCode(settings.language)}
                languages={languages}
                ariaLabel={t('general.language')}
                onOpen={() => {
                  const v = useVaultStore.getState().activeVault;
                  if (v) void useLocaleStore.getState().loadVaultLocales(v);
                }}
                onChange={(code) => chooseLanguageForRelaunch(code)}
              />
              </>
            ),
          },
          {
            id: 'help',
            name: t('general.help'),
            desc: t('general.helpDesc'),
            control: <SettingButton onClick={ctx.onOpenHelp}>{t('general.open')}</SettingButton>,
          },
        ],
      },
      {
        id: 'general-account',
        heading: t('general.account'),
        items: [
          {
            id: 'your-account',
            name: t('general.yourAccount'),
            desc: accountDesc,
            aliases: ['google', 'drive', 'login', 'sync', 'sincronizar'],
            control: sync.isAuthenticated ? (
              <>
                <SettingButton onClick={() => sync.setShowConfigModal(true)}>{t('general.manage')}</SettingButton>
                <SettingButton onClick={() => sync.logout()}>{t('general.logOut')}</SettingButton>
              </>
            ) : (
              <>
                <SettingButton
                  loading={sync.isAuthenticating}
                  onClick={async () => {
                    const ok = await sync.loginWithGoogle();
                    if (!ok) {
                      const errMsg = useSyncStore.getState().errorMessage;
                      if (errMsg) showNotice(errMsg, 5000, 'error');
                    }
                  }}
                >
                  {t('general.logIn')}
                </SettingButton>
              </>
            ),
          },
          {
            id: 'license',
            name: t('general.license'),
            desc: t('general.licenseDesc'),
            aliases: ['mit', 'license', 'licencia', 'open source', 'código abierto'],
            control: (
              <SettingButton onClick={() => openExternalUrl(URANO_LICENSE_URL)}>
                {t('general.viewLicense')}
              </SettingButton>
            ),
          },
        ],
      },
      {
        id: 'general-advanced',
        heading: t('general.advanced'),
        items: [
          {
            id: 'slow-startup',
            name: t('general.slowStartup'),
            desc: t('general.slowStartupDesc'),
            control: (
              <>
                <ExtraButton
                  icon={<Timer size={ICON} />}
                  tooltip={t('general.checkStartup')}
                  onClick={() =>
                    showNotice(
                      t('general.startupTime', { ms: startupMs ?? Math.round(performance.now()) }),
                      4000,
                      'info'
                    )
                  }
                />
                <Toggle value={settings.slowStartupCheck} onChange={set('slowStartupCheck')} ariaLabel={t('general.slowStartup')} />
              </>
            ),
          },
          {
            id: 'cli',
            name: t('general.cli'),
            desc: t('general.cliDesc'),
            control: (
              <Toggle
                value={settings.cli}
                onChange={(v) => {
                  setSetting('cli', v);
                  showNotice(
                    t(v ? 'general.cliEnabledNotice' : 'general.cliDisabledNotice'),
                    3000,
                    'info'
                  );
                }}
                ariaLabel={t('general.cli')}
              />
            ),
          },
          {
            id: 'hardware-acceleration',
            name: t('general.hwAccel'),
            desc: (
              <>
                {t('general.hwAccelDesc')}{' '}
                <span className="mod-warning">
                  {t('general.hwAccelWarning')}
                </span>
              </>
            ),
            descText: `${t('general.hwAccelDesc')} ${t('general.hwAccelWarning')}`,
            aliases: ['gpu'],
            control: (
              <Toggle
                value={settings.hardwareAcceleration}
                onChange={(v) => {
                  setSetting('hardwareAcceleration', v);
                  showNotice(t('general.relaunchNeeded'), 3000, 'info');
                }}
                ariaLabel={t('general.hwAccel')}
              />
            ),
          },
        ],
      },
    ],
  };
  return general;
}
