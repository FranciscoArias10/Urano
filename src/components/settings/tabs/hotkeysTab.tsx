/** Settings → Hotkeys. */
import { Command } from 'lucide-react';
import { useSettingsStore } from '../../../stores/settingsStore';
import { HotkeyPill } from '../SettingControls';
import { HOTKEY_CATALOG, getActiveHotkeys } from '../../../services/hotkeyRegistry';
import { ICON, type SettingTabBuildContext, type SettingTabDef } from './shared';

export function buildHotkeysTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, ctx, language } = c;
  /* ---------------- Hotkeys ---------------- */
  const commandHotkeys = (ctx.commands ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    hotkey: c.shortcut,
  }));
  const hotkeysSetting = useSettingsStore.getState().settings.hotkeys;
  const isEs = (language || 'es').toLowerCase().startsWith('es');
  const catalogHotkeys = HOTKEY_CATALOG.map((c) => {
    const assigned = getActiveHotkeys(c.id, hotkeysSetting);
    return {
      id: c.id,
      name: isEs ? c.nameEs : c.nameEn,
      hotkey: assigned.join(', '),
    };
  });
  const allHotkeys = [
    ...catalogHotkeys,
    ...commandHotkeys.filter((c) => !catalogHotkeys.some((k) => k.id === c.id)),
  ];

  const hotkeys: SettingTabDef = {
    id: 'hotkeys',
    name: t('tab.hotkeys'),
    icon: <Command size={ICON} />,
    section: 'options',
    groups: [
      {
        id: 'hotkeys-list',
        className: 'mod-hotkeys',
        heading: t('hotkeys.showing', { count: allHotkeys.length }),
        items: allHotkeys.map((h) => ({
          id: `hotkey-${h.id}`,
          name: h.name,
          aliases: h.hotkey ? [h.hotkey] : [],
          control: (
            <div className="setting-command-hotkeys">
              <HotkeyPill hotkey={h.hotkey} emptyLabel={t('hotkeys.blank')} />
            </div>
          ),
        })),
      },
    ],
  };
  return hotkeys;
}
