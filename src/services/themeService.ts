import { applyAccentColor, DEFAULT_ACCENT_COLOR } from '../utils/colorUtils';
import { getConfigFolder, useSettingsStore, type ThemeMode } from '../stores/settingsStore';

const ACTIVE_THEME_STYLE_ID = 'urano-active-theme';

let systemThemeMediaQuery: MediaQueryList | null = null;
let systemThemeListener: ((e: MediaQueryListEvent) => void) | null = null;

export function applyBaseTheme(theme: 'system' | 'dark' | 'light') {
  if (systemThemeMediaQuery && systemThemeListener) {
    systemThemeMediaQuery.removeEventListener('change', systemThemeListener);
    systemThemeMediaQuery = null;
    systemThemeListener = null;
  }

  const evaluateAndApply = () => {
    const isDark =
      theme === 'dark' ||
      (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

    document.body.classList.toggle('theme-dark', isDark);
    document.body.classList.toggle('theme-light', !isDark);
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  };

  evaluateAndApply();

  if (theme === 'system') {
    systemThemeMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    systemThemeListener = () => {
      evaluateAndApply();
    };
    systemThemeMediaQuery.addEventListener('change', systemThemeListener);
  }
}

export class ThemeService {
  private static instance: ThemeService | null = null;
  private currentBaseTheme: ThemeMode = 'dark';

  private constructor() {
    this.setupThemeElement();
  }

  public static getInstance(): ThemeService {
    if (!ThemeService.instance) {
      ThemeService.instance = new ThemeService();
    }
    return ThemeService.instance;
  }

  private setupThemeElement(): HTMLStyleElement {
    let el = document.getElementById(ACTIVE_THEME_STYLE_ID) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement('style');
      el.id = ACTIVE_THEME_STYLE_ID;
      el.type = 'text/css';
      document.head.appendChild(el);
    }
    return el;
  }

  public getBaseTheme(): ThemeMode {
    return this.currentBaseTheme;
  }

  /**
   * Applies the base theme mode (dark, light, system).
   */
  public applyBaseTheme(mode: ThemeMode): void {
    this.currentBaseTheme = mode;
    applyBaseTheme(mode);
  }

  /**
   * Updates the accent color across all Urano variables.
   */
  public applyAccent(hex: string): void {
    applyAccentColor(hex || DEFAULT_ACCENT_COLOR);
  }

  /**
   * Updates active font overrides and font size tokens.
   */
  public applyFonts(fonts: {
    interfaceFont?: string;
    textFont?: string;
    monoFont?: string;
    fontSize?: number;
  }): void {
    const root = document.documentElement;

    if (fonts.interfaceFont) {
      root.style.setProperty('--font-interface-override', `"${fonts.interfaceFont}", var(--font-default)`);
    } else {
      root.style.removeProperty('--font-interface-override');
    }

    if (fonts.textFont) {
      root.style.setProperty('--font-text-override', `"${fonts.textFont}", var(--font-default)`);
    } else {
      root.style.removeProperty('--font-text-override');
    }

    if (fonts.monoFont) {
      root.style.setProperty('--font-monospace-override', `"${fonts.monoFont}", var(--font-monospace-default)`);
    } else {
      root.style.removeProperty('--font-monospace-override');
    }

    if (fonts.fontSize) {
      const sizePx = `${fonts.fontSize}px`;
      root.style.setProperty('--font-text-size', sizePx);
      root.style.setProperty('--font-preferred-size', sizePx);
      root.style.setProperty('--editor-font-size', sizePx);
    }
  }

  /**
   * Injects CSS text into <style id="urano-active-theme">.
   */
  public setActiveThemeCss(css: string): void {
    const el = this.setupThemeElement();
    if (el.textContent !== css) {
      el.textContent = css;
    }
  }

  /**
   * Scans both .urano/themes and .urano/themes for installed themes.
   */
  public async listThemes(vaultPath: string): Promise<import('../types/theme').InstalledTheme[]> {
    if (!vaultPath) return [];
    try {
      const configDir = getConfigFolder(useSettingsStore.getState().settings);
      const themes = await import('@tauri-apps/api/core').then(({ invoke }) =>
        invoke<import('../types/theme').InstalledTheme[] | null>('list_installed_themes', {
          vaultPath,
          configDir,
        })
      );
      // The dev-mode Tauri mock (and a backend without the command) may resolve to null.
      return Array.isArray(themes) ? themes : [];
    } catch {
      return [];
    }
  }

  /**
   * Loads and applies an installed theme by name, or resets to default if empty.
   */
  public async applyThemeByName(vaultPath: string, themeName: string): Promise<void> {
    if (!themeName) {
      this.setActiveThemeCss('');
      return;
    }
    if (!vaultPath) return;

    try {
      const configDir = getConfigFolder(useSettingsStore.getState().settings);
      const { invoke } = await import('@tauri-apps/api/core');
      const css = await invoke<string>('read_theme_css', { vaultPath, themeName, configDir });
      this.setActiveThemeCss(css);
    } catch (err) {
      console.warn(`[Urano Theme] Could not load theme "${themeName}":`, err);
      this.setActiveThemeCss('');
    }
  }
  /**
   * Scans .urano/snippets and .urano/snippets for *.css snippets.
   */
  public async listSnippets(
    vaultPath: string,
    enabledNames: string[]
  ): Promise<import('../types/theme').CssSnippet[]> {
    if (!vaultPath) return [];
    try {
      const configDir = getConfigFolder(useSettingsStore.getState().settings);
      const { invoke } = await import('@tauri-apps/api/core');
      const all = await invoke<Array<{ name: string; source: 'urano' | 'urano'; path: string }>>(
        'list_css_snippets',
        { vaultPath, configDir }
      );
      const set = new Set(enabledNames);
      return all.map((s) => ({
        ...s,
        enabled: set.has(s.name),
      }));
    } catch {
      return [];
    }
  }

  /**
   * Injects active snippets into <style class="urano-css-snippet" data-snippet="..."> tags.
   */
  public async applySnippets(vaultPath: string, enabledNames: string[]): Promise<void> {
    const existing = document.querySelectorAll<HTMLStyleElement>('style.urano-css-snippet');
    const existingMap = new Map<string, HTMLStyleElement>();
    existing.forEach((el) => {
      const name = el.getAttribute('data-snippet');
      if (name) existingMap.set(name, el);
    });

    const activeSet = new Set(enabledNames);

    // Remove no longer enabled
    for (const [name, el] of existingMap.entries()) {
      if (!activeSet.has(name)) {
        el.remove();
        existingMap.delete(name);
      }
    }

    if (!vaultPath || enabledNames.length === 0) return;

    try {
      const configDir = getConfigFolder(useSettingsStore.getState().settings);
      const { invoke } = await import('@tauri-apps/api/core');
      for (const name of enabledNames) {
        try {
          const css = await invoke<string>('read_snippet_css', {
            vaultPath,
            snippetName: name,
            configDir,
          });
          let el = existingMap.get(name);
          if (!el) {
            el = document.createElement('style');
            el.className = 'urano-css-snippet';
            el.setAttribute('data-snippet', name);
            el.type = 'text/css';
            document.head.appendChild(el);
          }
          if (el.textContent !== css) {
            el.textContent = css;
          }
        } catch (e) {
          existingMap.get(name)?.remove();
          existingMap.delete(name);
          console.warn(`[Urano Snippets] Failed to load snippet "${name}":`, e);
        }
      }
    } catch (err) {
      console.warn('[Urano Snippets] Error applying snippets:', err);
    }
  }
}

export const themeService = ThemeService.getInstance();
