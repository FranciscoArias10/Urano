/** Settings → Page preview plugin options. */
import { useSettingsStore, PagePreviewContextKey } from '../../../stores/settingsStore';
import { Toggle } from '../SettingControls';
import { type SettingTabBuildContext, type SettingTabDef, makePluginTab } from './shared';

export function buildPagePreviewTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, settings } = c;
  const pagePreviewContextKeys: PagePreviewContextKey[] = [
    'search',
    'preview',
    'editor',
    'tabHeader',
    'fileExplorer',
    'properties',
    'bookmarks',
    'outline',
    'bases',
    'graph',
  ];

  const pagePreview = makePluginTab(c, 'page-preview', [
    {
      id: 'page-preview-options',
      heading: t('pagePreview.heading'),
      items: pagePreviewContextKeys.map((contextKey) => {
        const label = t(`pagePreview.${contextKey}`);
        return {
          id: `page-preview-${contextKey}`,
          name: label,
          aliases: ['ctrl', 'hover', 'preview', 'vista previa', contextKey],
          control: (
            <Toggle
              value={Boolean(settings.pagePreviewRequireCtrl?.[contextKey])}
              onChange={(val) =>
                useSettingsStore.getState().setPagePreviewRequireCtrl(contextKey, val)
              }
              ariaLabel={label}
            />
          ),
        };
      }),
    },
  ]);
  return pagePreview;
}
