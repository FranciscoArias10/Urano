/** Settings → Quick switcher plugin options. */
import { Toggle } from '../SettingControls';
import { type SettingTabBuildContext, type SettingTabDef, makePluginTab } from './shared';

export function buildQuickSwitcherTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, settings, set } = c;
  const quickSwitcher = makePluginTab(c, 'switcher', [
    {
      id: 'switcher-options',
      items: [
        {
          id: 'switcher-existing',
          name: t('quickSwitcher.showExisting'),
          desc: t('quickSwitcher.showExistingDesc'),
          aliases: ['existing', 'existentes', 'unresolved', 'links', 'enlaces'],
          control: (
            <Toggle
              value={settings.quickSwitcherShowExistingOnly}
              onChange={set('quickSwitcherShowExistingOnly')}
              ariaLabel={t('quickSwitcher.showExisting')}
            />
          ),
        },
        {
          id: 'switcher-attachments',
          name: t('quickSwitcher.showAttachments'),
          desc: t('quickSwitcher.showAttachmentsDesc'),
          aliases: ['attachments', 'adjuntos', 'images', 'videos', 'pdf'],
          control: (
            <Toggle
              value={settings.quickSwitcherShowAttachments}
              onChange={set('quickSwitcherShowAttachments')}
              ariaLabel={t('quickSwitcher.showAttachments')}
            />
          ),
        },
      ],
    },
  ]);
  return quickSwitcher;
}
