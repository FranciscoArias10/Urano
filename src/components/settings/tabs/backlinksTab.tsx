/** Settings → Backlinks plugin options. */
import { Toggle } from '../SettingControls';
import { type SettingTabBuildContext, type SettingTabDef, makePluginTab } from './shared';

export function buildBacklinksTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, settings, set } = c;
  const backlinks = makePluginTab(c, 'backlink', [
    {
      id: 'backlinks-options',
      items: [
        {
          id: 'backlinks-in-document',
          className: 'mod-toggle',
          name: t('backlinks.showInDocument'),
          desc: t('backlinks.showInDocumentDesc'),
          control: (
            <Toggle
              value={settings.backlinkInDocument}
              onChange={set('backlinkInDocument')}
              ariaLabel={t('backlinks.showInDocument')}
            />
          ),
        },
      ],
    },
  ]);
  return backlinks;
}
