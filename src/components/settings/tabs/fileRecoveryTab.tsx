/** Settings → File recovery plugin options. */
import { ClampedNumberInput, type SettingTabBuildContext, type SettingTabDef, makePluginTab } from './shared';

export function buildFileRecoveryTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, settings, setSetting } = c;
  const fileRecovery = makePluginTab(c, 'file-recovery', [
    {
      id: 'file-recovery-options',
      items: [
        {
          id: 'file-recovery-interval',
          name: t('fileRecovery.interval'),
          desc: t('fileRecovery.intervalDesc'),
          aliases: ['snapshot', 'interval', 'intervalo', 'captura', 'minutos'],
          control: (
            <ClampedNumberInput
              min={1}
              max={1440}
              value={settings.fileRecoveryInterval}
              onCommit={(n) => setSetting('fileRecoveryInterval', n)}
              ariaLabel={t('fileRecovery.interval')}
            />
          ),
        },
        {
          id: 'file-recovery-history',
          name: t('fileRecovery.history'),
          desc: t('fileRecovery.historyDesc'),
          aliases: ['history', 'historial', 'longitud', 'días', 'days'],
          control: (
            <ClampedNumberInput
              min={1}
              max={3650}
              value={settings.fileRecoveryHistoryLength}
              onCommit={(n) => setSetting('fileRecoveryHistoryLength', n)}
              ariaLabel={t('fileRecovery.history')}
            />
          ),
        },
        {
          id: 'file-recovery-snapshots',
          name: t('fileRecovery.snapshots'),
          desc: t('fileRecovery.snapshotsDesc'),
          aliases: ['snapshots', 'capturas', 'ver', 'recuperar', 'recover'],
          control: (
            <button
              type="button"
              className="mod-cta-secondary"
              onClick={() => window.dispatchEvent(new CustomEvent('urano:open-file-recovery'))}
            >
              {t('fileRecovery.view')}
            </button>
          ),
        },
        {
          id: 'file-recovery-clear',
          name: t('fileRecovery.clearHistory'),
          desc: t('fileRecovery.clearHistoryDesc'),
          aliases: ['clear', 'limpiar', 'historial', 'delete', 'borrar'],
          control: (
            <button
              type="button"
              className="mod-warning"
              onClick={() => window.dispatchEvent(new CustomEvent('urano:confirm-clear-file-recovery'))}
            >
              {t('fileRecovery.clear')}
            </button>
          ),
        },
      ],
    },
  ]);
  return fileRecovery;
}
