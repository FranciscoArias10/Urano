/** Settings → Command palette plugin options. */
import { type SettingTabBuildContext, type SettingTabDef, makePluginTab } from './shared';

export function buildCommandPaletteTab(c: SettingTabBuildContext): SettingTabDef {
  const { t } = c;
  const commandPalette = makePluginTab(c, 'command-palette', [
    {
      id: 'command-palette-pinned',
      heading: t('commandPalette.pinned'),
      items: [
        {
          id: 'command-palette-pinned-info',
          name: t('commandPalette.pinned'),
          desc: `${t('commandPalette.pinnedDesc')} ${t('commandPalette.noCommandsFound')}`,
          aliases: ['pinned', 'fijados', 'fijar', 'command', 'comando', 'ctrl+p'],
        },
      ],
    },
  ]);
  return commandPalette;
}
