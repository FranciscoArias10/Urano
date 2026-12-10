/** Settings → Interface: ribbon, tab bar, zoom and window frame. */
import { Monitor, RotateCcw, ChevronRight } from 'lucide-react';
import {
  useSettingsStore,
  WindowFrameStyle,
  ZOOM_MIN,
  ZOOM_MAX,
  ZOOM_STEP,
} from '../../../stores/settingsStore';
import { useVaultStore } from '../../../stores/vaultStore';
import { invoke } from '@tauri-apps/api/core';
import { Toggle, Dropdown, Slider } from '../SettingControls';
import { ICON, type SettingTabBuildContext, type SettingTabDef } from './shared';

export function buildInterfaceTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, settings, setSetting, set } = c;
  /* ---------------- Interface ---------------- */
  const interfaceTab: SettingTabDef = {
    id: 'interface',
    name: t('tab.interface'),
    icon: <Monitor size={ICON} />,
    section: 'options',
    groups: [
      /* Tarjeta 1 — Opciones Superiores (Sin Título de Sección Encima) */
      {
        id: 'interface-general',
        items: [
          {
            id: 'show-tab-title-bar',
            name: t('interface.showTabTitleBar'),
            desc: t('interface.showTabTitleBarDesc'),
            control: (
              <Toggle
                value={settings.showTabTitleBar}
                onChange={set('showTabTitleBar')}
                ariaLabel={t('interface.showTabTitleBar')}
              />
            ),
          },
          {
            id: 'show-ribbon',
            name: t('interface.showRibbon'),
            desc: t('interface.showRibbonDesc'),
            control: (
              <Toggle
                value={settings.showRibbon}
                onChange={set('showRibbon')}
                ariaLabel={t('interface.showRibbon')}
              />
            ),
          },
          {
            id: 'ribbon-config',
            name: t('interface.ribbonConfig'),
            desc: t('interface.ribbonConfigDesc'),
            className: 'mod-clickable',
            onClick: () => {
              window.dispatchEvent(new CustomEvent('urano:open-ribbon-config'));
            },
            control: (
              <ChevronRight size={18} className="text-muted" />
            ),
          },
        ],
      },
      /* Tarjeta 2 — Sección Avanzado */
      {
        id: 'interface-advanced',
        heading: t('interface.advancedHeading'),
        items: [
          {
            id: 'zoom-level',
            name: t('interface.zoomLevel'),
            desc: t('interface.zoomLevelDesc'),
            control: (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="extra-setting-button clickable-icon flex items-center justify-center p-1 text-urano-muted hover:text-urano-text transition-colors rounded disabled:opacity-30 disabled:cursor-not-allowed"
                  aria-label={t('interface.resetZoom')}
                  title={t('interface.resetZoom')}
                  disabled={settings.zoomLevel === 100}
                  onClick={() => setSetting('zoomLevel', 100)}
                >
                  <RotateCcw size={15} />
                </button>
                <Slider
                  min={ZOOM_MIN}
                  max={ZOOM_MAX}
                  step={ZOOM_STEP}
                  value={settings.zoomLevel}
                  onChange={(v) => setSetting('zoomLevel', v)}
                  format={(v) => `${v}%`}
                  ariaLabel={t('interface.zoomLevel')}
                />
              </div>
            ),
          },
          {
            id: 'native-menus',
            name: t('interface.nativeMenus'),
            desc: t('interface.nativeMenusDesc'),
            control: (
              <Toggle
                value={settings.nativeMenus}
                onChange={set('nativeMenus')}
                ariaLabel={t('interface.nativeMenus')}
              />
            ),
          },
          {
            id: 'window-frame-style',
            name: t('interface.windowFrameStyle'),
            desc: t('interface.windowFrameStyleDesc'),
            control: (
              <Dropdown<WindowFrameStyle>
                value={settings.windowFrameStyle}
                options={[
                  { value: 'hidden', label: t('interface.frameHidden') },
                  { value: 'custom', label: t('interface.frameUrano') },
                  { value: 'native', label: t('interface.frameNative') },
                ]}
                onChange={set('windowFrameStyle')}
                ariaLabel={t('interface.windowFrameStyle')}
              />
            ),
          },
          {
            id: 'open-settings-new-window',
            name: t('interface.openSettingsInNewWindow'),
            desc: t('interface.openSettingsInNewWindowDesc'),
            control: (
              <Toggle
                value={settings.openSettingsInNewWindow}
                onChange={(val) => {
                  setSetting('openSettingsInNewWindow', val);
                  if (val) {
                    const isStandalone =
                      typeof window !== 'undefined' &&
                      (new URLSearchParams(window.location.search).get('window') === 'settings' ||
                        window.location.hash.includes('window=settings'));
                    if (!isStandalone) {
                      useSettingsStore.getState().closeSettings();
                      const vaultPath = useVaultStore.getState().activeVault;
                      const vaultName =
                        useVaultStore.getState().vaultName ||
                        (vaultPath ? vaultPath.split(/[\\/]/).pop() : '') ||
                        'Urano';
                      invoke('open_settings_window', {
                        tabId: 'interface',
                        vaultName,
                        frameStyle: settings.windowFrameStyle,
                      }).catch(() => {});
                    }
                  }
                }}
                ariaLabel={t('interface.openSettingsInNewWindow')}
              />
            ),
          },
        ],
      },
    ],
  };
  return interfaceTab;
}
