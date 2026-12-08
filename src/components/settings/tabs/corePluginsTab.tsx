/** Settings → Core plugins list. */
import { ToyBrick, Settings as SettingsIcon, PlusCircle } from 'lucide-react';
import { CORE_PLUGIN_IDS } from '../../../stores/settingsStore';
import { Toggle, ExtraButton } from '../SettingControls';
import { CORE_PLUGIN_META, ICON, type SettingTabBuildContext, type SettingTabDef } from './shared';

export function buildCorePluginsTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, settings, toggleCorePlugin, setActiveTab, openHotkeysForPlugin, language } = c;
  /* ---------------- Core plugins ---------------- */
  const sortedCorePluginIds = [...CORE_PLUGIN_IDS].sort((a, b) =>
    t(CORE_PLUGIN_META[a].nameKey).localeCompare(t(CORE_PLUGIN_META[b].nameKey), language, {
      sensitivity: 'base',
    })
  );

  const corePlugins: SettingTabDef = {
    id: 'core-plugins',
    name: t('tab.corePlugins'),
    icon: <ToyBrick size={ICON} />,
    section: 'options',
    groups: [
      {
        id: 'core-plugins-list',
        className: 'mod-list',
        items: sortedCorePluginIds.map((id) => {
          const meta = CORE_PLUGIN_META[id];
          const name = t(meta.nameKey);
          const enabled = settings.corePlugins[id];
          return {
            id: `plugin-${id}`,
            name,
            desc: t(meta.descKey),
            className: 'mod-toggle',
            control: (
              <>
                {enabled && meta.hasHotkeys && (
                  <ExtraButton
                    icon={<PlusCircle size={ICON} />}
                    tooltip={t('corePlugins.hotkeys')}
                    onClick={() => openHotkeysForPlugin(`${name}:`)}
                  />
                )}
                {enabled && meta.hasSettings && meta.tabId && (
                  <ExtraButton
                    icon={<SettingsIcon size={ICON} />}
                    tooltip={t('corePlugins.options')}
                    onClick={() => setActiveTab(meta.tabId!)}
                  />
                )}
                <Toggle value={enabled} onChange={() => toggleCorePlugin(id)} ariaLabel={name} />
              </>
            ),
          };
        }),
      },
    ],
  };
  return corePlugins;
}
