/** Settings → Templates plugin options. */
import { TextInput } from '../SettingControls';
import { VaultFolderInput } from '../VaultFolderInput';
import { type SettingTabBuildContext, type SettingTabDef, makePluginTab } from './shared';

export function buildTemplatesTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, settings, set } = c;
  const templates = makePluginTab(c, 'templates', [
    {
      id: 'templates-options',
      items: [
        {
          id: 'templates-folder',
          name: t('templates.folder'),
          desc: t('templates.folderDesc'),
          aliases: ['templates', 'folder', 'plantillas', 'carpeta'],
          control: (
            <VaultFolderInput
              value={settings.templatesFolder}
              placeholder={t('templates.folderPlaceholder')}
              onChange={set('templatesFolder')}
              ariaLabel={t('templates.folder')}
              emptyText={t('templates.noFoldersFound')}
            />
          ),
        },
        {
          id: 'templates-date',
          name: t('templates.dateFormat'),
          desc: t('templates.dateFormatDesc'),
          aliases: ['date', 'fecha', 'YYYY-MM-DD'],
          control: (
            <TextInput
              value={settings.templatesDateFormat}
              placeholder="YYYY-MM-DD"
              onChange={set('templatesDateFormat')}
              ariaLabel={t('templates.dateFormat')}
            />
          ),
        },
        {
          id: 'templates-time',
          name: t('templates.timeFormat'),
          desc: t('templates.timeFormatDesc'),
          aliases: ['time', 'hora', 'HH:mm'],
          control: (
            <TextInput
              value={settings.templatesTimeFormat}
              placeholder="HH:mm"
              onChange={set('templatesTimeFormat')}
              ariaLabel={t('templates.timeFormat')}
            />
          ),
        },
      ],
    },
  ]);

  // Orden exacto: Grupo 1 "Opciones" (9) y Grupo 2 "Complementos principales" (10, orden alfabético).
  return templates;
}
