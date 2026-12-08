/** Settings → Appearance: theme, fonts, zoom and window look. */
import { Palette, RotateCcw, ChevronRight } from 'lucide-react';
import { URANO_ACCENT, ThemeMode } from '../../../stores/settingsStore';
import { themeService } from '../../../services/themeService';
import { invoke, convertFileSrc } from '@tauri-apps/api/core';
import { open as openFileDialog } from '@tauri-apps/plugin-dialog';
import { ThemeSelectorControl, InstalledThemesRow } from '../appearance/ThemeSelectorControl';
import { Toggle, Dropdown, SettingButton, Slider } from '../SettingControls';
import { ICON, type SettingTabBuildContext, type SettingTabDef } from './shared';

export function buildAppearanceTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, settings, setSetting, set, vaultPath } = c;
  /* ---------------- Appearance ---------------- */
  const appearance: SettingTabDef = {
    id: 'appearance',
    name: t('tab.appearance'),
    icon: <Palette size={ICON} />,
    section: 'options',
    groups: [
      {
        id: 'appearance-theme',
        items: [
          {
            id: 'base-theme',
            name: t('appearance.baseTheme'),
            desc: t('appearance.baseThemeDesc'),
            aliases: ['dark', 'light', 'theme', 'tema', 'oscuro', 'claro', 'sistema'],
            control: (
              <Dropdown<ThemeMode>
                value={settings.theme}
                ariaLabel={t('appearance.baseTheme')}
                options={[
                  { value: 'system', label: t('appearance.themeSystem') },
                  { value: 'light', label: t('appearance.themeLight') },
                  { value: 'dark', label: t('appearance.themeDark') },
                ]}
                onChange={(mode) => {
                  setSetting('theme', mode);
                  themeService.applyBaseTheme(mode);
                }}
              />
            ),
          },
          {
            id: 'accent-color',
            name: t('appearance.accent'),
            desc: t('appearance.accentDesc'),
            aliases: ['color', 'naranja', 'orange', 'accent'],
            control: (
              <div className="flex items-center gap-2">
                {settings.accentColor.toLowerCase() !== URANO_ACCENT.toLowerCase() && (
                  <button
                    type="button"
                    className="extra-setting-button clickable-icon flex items-center justify-center p-1 text-urano-muted hover:text-urano-text transition-colors"
                    aria-label={t('appearance.restoreDefault')}
                    title={t('appearance.restoreDefault')}
                    onClick={() => {
                      setSetting('accentColor', URANO_ACCENT);
                      themeService.applyAccent(URANO_ACCENT);
                    }}
                  >
                    <RotateCcw size={15} />
                  </button>
                )}
                <div
                  className="setting-item-color-swatch-container"
                  style={{ backgroundColor: settings.accentColor }}
                >
                  <input
                    type="color"
                    value={settings.accentColor}
                    aria-label={t('appearance.accent')}
                    onChange={(e) => {
                      const col = e.target.value;
                      setSetting('accentColor', col);
                      themeService.applyAccent(col);
                    }}
                  />
                </div>
              </div>
            ),
          },
          {
            id: 'themes-row',
            name: t('appearance.themes'),
            desc: t('appearance.themesDesc'),
            aliases: ['themes', 'temas', 'theme', 'community'],
            control: (
              <ThemeSelectorControl
                vaultPath={vaultPath ?? ''}
                onOpenManage={() => {
                  window.dispatchEvent(new CustomEvent('urano:open-community-themes'));
                }}
              />
            ),
          },
          {
            id: 'installed-themes',
            name: t('appearance.installedThemes'),
            desc: '',
            vertical: true,
            control: <InstalledThemesRow vaultPath={vaultPath ?? ''} />,
          },
          {
            id: 'css-snippets',
            name: t('appearance.cssSnippets'),
            desc: t('appearance.cssSnippetsDesc'),
            aliases: ['snippets', 'css', 'fragmentos'],
            onClick: () => {
              window.dispatchEvent(new CustomEvent('urano:open-css-snippets'));
            },
            control: (
              <div
                className="flex items-center gap-1.5 text-xs text-urano-muted cursor-pointer"
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('urano:open-css-snippets'));
                }}
              >
                <span>
                  {settings.enabledCssSnippets.length === 0
                    ? t('appearance.enabledCountZero')
                    : settings.enabledCssSnippets.length === 1
                    ? t('appearance.enabledCountOne')
                    : t('appearance.enabledCount', { count: settings.enabledCssSnippets.length })}
                </span>
                <ChevronRight size={16} />
              </div>
            ),
          },
        ],
      },
      {
        id: 'appearance-font',
        heading: t('appearance.fontHeading'),
        items: [
          {
            id: 'interface-font',
            name: t('appearance.interfaceFont'),
            desc: t('appearance.interfaceFontDesc'),
            aliases: ['font', 'interface', 'fuente', 'interfaz'],
            onClick: () => {
              window.dispatchEvent(
                new CustomEvent('urano:open-font-picker', {
                  detail: { target: 'interfaceFontFamily' },
                })
              );
            },
            control: (
              <div
                className="flex items-center gap-1.5 text-xs text-urano-muted cursor-pointer"
                onClick={() => {
                  window.dispatchEvent(
                    new CustomEvent('urano:open-font-picker', {
                      detail: { target: 'interfaceFontFamily' },
                    })
                  );
                }}
              >
                {settings.interfaceFontFamily && (
                  <span className="text-urano-text font-medium">
                    {settings.interfaceFontFamily}
                  </span>
                )}
                <ChevronRight size={16} />
              </div>
            ),
          },
          {
            id: 'text-font',
            name: t('appearance.textFont'),
            desc: t('appearance.textFontDesc'),
            aliases: ['text', 'font', 'fuente', 'texto'],
            onClick: () => {
              window.dispatchEvent(
                new CustomEvent('urano:open-font-picker', {
                  detail: { target: 'textFontFamily' },
                })
              );
            },
            control: (
              <div
                className="flex items-center gap-1.5 text-xs text-urano-muted cursor-pointer"
                onClick={() => {
                  window.dispatchEvent(
                    new CustomEvent('urano:open-font-picker', {
                      detail: { target: 'textFontFamily' },
                    })
                  );
                }}
              >
                {settings.textFontFamily && (
                  <span className="text-urano-text font-medium">
                    {settings.textFontFamily}
                  </span>
                )}
                <ChevronRight size={16} />
              </div>
            ),
          },
          {
            id: 'monospace-font',
            name: t('appearance.monospaceFont'),
            desc: t('appearance.monospaceFontDesc'),
            aliases: ['mono', 'monospace', 'code', 'codigo'],
            onClick: () => {
              window.dispatchEvent(
                new CustomEvent('urano:open-font-picker', {
                  detail: { target: 'monospaceFontFamily' },
                })
              );
            },
            control: (
              <div
                className="flex items-center gap-1.5 text-xs text-urano-muted cursor-pointer"
                onClick={() => {
                  window.dispatchEvent(
                    new CustomEvent('urano:open-font-picker', {
                      detail: { target: 'monospaceFontFamily' },
                    })
                  );
                }}
              >
                {settings.monospaceFontFamily && (
                  <span className="text-urano-text font-medium">
                    {settings.monospaceFontFamily}
                  </span>
                )}
                <ChevronRight size={16} />
              </div>
            ),
          },
          {
            id: 'font-size',
            name: t('appearance.fontSize'),
            desc: t('appearance.fontSizeDesc'),
            aliases: ['size', 'tamano', 'px', 'font'],
            control: (
              <div className="flex items-center gap-2">
                {settings.baseFontSize !== 16 && (
                  <button
                    type="button"
                    className="extra-setting-button clickable-icon flex items-center justify-center p-1 text-urano-muted hover:text-urano-text transition-colors"
                    aria-label={t('appearance.restoreDefault')}
                    title={t('appearance.restoreDefault')}
                    onClick={() => {
                      setSetting('baseFontSize', 16);
                      setSetting('editorFontSize', 16);
                      themeService.applyFonts({
                        fontSize: 16,
                        interfaceFont: settings.interfaceFontFamily,
                        textFont: settings.textFontFamily,
                        monoFont: settings.monospaceFontFamily,
                      });
                    }}
                  >
                    <RotateCcw size={15} />
                  </button>
                )}
                <Slider
                  value={settings.baseFontSize}
                  min={10}
                  max={30}
                  step={1}
                  format={(v) => `${v}`}
                  onChange={(v) => {
                    setSetting('baseFontSize', v);
                    setSetting('editorFontSize', v);
                    themeService.applyFonts({
                      fontSize: v,
                      interfaceFont: settings.interfaceFontFamily,
                      textFont: settings.textFontFamily,
                      monoFont: settings.monospaceFontFamily,
                    });
                  }}
                  ariaLabel={t('appearance.fontSize')}
                />
              </div>
            ),
          },
          {
            id: 'font-size-action',
            name: t('appearance.fontSizeAction'),
            desc: t('appearance.fontSizeActionDesc'),
            aliases: ['wheel', 'ctrl', 'zoom', 'rueda', 'pellizcar'],
            control: (
              <Toggle
                value={settings.baseFontSizeAction}
                onChange={set('baseFontSizeAction')}
                ariaLabel={t('appearance.fontSizeAction')}
              />
            ),
          },
        ],
      },
      {
        id: 'appearance-advanced',
        heading: t('appearance.advancedHeading'),
        items: [
          {
            id: 'translucent-window',
            name: t('appearance.translucentWindow'),
            desc: t('appearance.translucentWindowDesc'),
            control: (
              <Toggle
                value={settings.translucentWindow}
                onChange={set('translucentWindow')}
                ariaLabel={t('appearance.translucentWindow')}
              />
            ),
          },
          {
            id: 'custom-icon',
            name: t('appearance.customIcon'),
            desc: (
              <div className="flex items-center gap-3">
                {settings.customIcon && (
                  <div className="w-8 h-8 rounded-md overflow-hidden bg-urano-sidebar border border-urano-border flex items-center justify-center p-0.5 shrink-0">
                    <img
                      src={
                        settings.customIcon.startsWith('http') ||
                        settings.customIcon.startsWith('data:')
                          ? settings.customIcon
                          : convertFileSrc(settings.customIcon)
                      }
                      alt="Icon"
                      className="w-full h-full object-contain"
                    />
                  </div>
                )}
                <span>{t('appearance.customIconDesc')}</span>
              </div>
            ),
            aliases: ['icon', 'icono', 'logo', 'app'],
            control: (
              <div className="flex items-center gap-2">
                {settings.customIcon && (
                  <button
                    type="button"
                    className="extra-setting-button clickable-icon flex items-center justify-center p-1 text-urano-muted hover:text-urano-text transition-colors"
                    aria-label={t('appearance.resetIcon')}
                    title={t('appearance.resetIcon')}
                    onClick={async () => {
                      setSetting('customIcon', null);
                      try {
                        await invoke('set_custom_window_icon', { iconPath: null });
                      } catch (err) {
                        console.warn('Error resetting window icon:', err);
                      }
                    }}
                  >
                    <RotateCcw size={15} />
                  </button>
                )}
                <SettingButton
                  onClick={async () => {
                    try {
                      const selected = await openFileDialog({
                        multiple: false,
                        directory: false,
                        title: t('appearance.customIcon'),
                        filters: [
                          {
                            name: 'Icon Image',
                            extensions: ['png', 'ico', 'svg', 'icns', 'webp'],
                          },
                        ],
                      });
                      if (selected && typeof selected === 'string') {
                        setSetting('customIcon', selected);
                        try {
                          await invoke('set_custom_window_icon', { iconPath: selected });
                        } catch (err) {
                          console.warn('Could not set custom window icon:', err);
                        }
                      }
                    } catch (err) {
                      console.error('Error selecting custom icon:', err);
                    }
                  }}
                >
                  {t('appearance.chooseIcon')}
                </SettingButton>
              </div>
            ),
          },
        ],
      },
    ],
  };
  return appearance;
}
