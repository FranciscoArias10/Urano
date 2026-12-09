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
  private themeRun = 0;
  private snippetsRun = 0;

  private constructor() {
    this.setupThemeElement();
    this.watchHeadOrder();
  }

  private isUserStyle(node: Node): boolean {
    return (
      node instanceof HTMLStyleElement &&
      (node.id === ACTIVE_THEME_STYLE_ID || node.classList.contains('urano-css-snippet'))
    );
  }

  /**
   * Moves the theme and then the snippets to the end of <head>, so they override the
   * app's own CSS at equal specificity (app CSS → theme → snippets, as in Obsidian).
   * Without this, styles Vite or lazy chunks add later would win over the theme.
   */
  private keepUserStylesLast(): void {
    const head = document.head;
    const theme = document.getElementById(ACTIVE_THEME_STYLE_ID);
    const snippets = Array.from(head.querySelectorAll<HTMLStyleElement>('style.urano-css-snippet'));
    const wanted = [theme, ...snippets].filter((el): el is HTMLElement => !!el);
    if (wanted.length === 0) return;
    const tail = Array.from(head.children).slice(-wanted.length);
    if (tail.every((el, i) => el === wanted[i])) return;
    for (const el of wanted) head.appendChild(el);
  }

  private watchHeadOrder(): void {
    if (typeof MutationObserver === 'undefined') return;
    new MutationObserver((mutations) => {
      const foreignAdded = mutations.some((m) =>
        Array.from(m.addedNodes).some((n) => n instanceof HTMLElement && !this.isUserStyle(n))
      );
      if (foreignAdded) this.keepUserStylesLast();
    }).observe(document.head, { childList: true });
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
    this.keepUserStylesLast();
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
   * Only the latest call applies: an older call that finishes later is ignored.
   */
  public async applyThemeByName(vaultPath: string, themeName: string): Promise<void> {
    const run = ++this.themeRun;
    if (!themeName) {
      this.setActiveThemeCss('');
      return;
    }
    if (!vaultPath) return;

    let css = '';
    try {
      const configDir = getConfigFolder(useSettingsStore.getState().settings);
      const { invoke } = await import('@tauri-apps/api/core');
      css = await invoke<string>('read_theme_css', { vaultPath, themeName, configDir });
    } catch (err) {
      console.warn(`[Urano Theme] Could not load theme "${themeName}":`, err);
    }
    if (run !== this.themeRun) return;
    this.setActiveThemeCss(css);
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
   * Injects active snippets into <style class="urano-css-snippet" data-snippet="..."> tags,
   * one per snippet. Only the latest call applies, so calls that overlap (for example the
   * startup settings and then the vault settings) cannot leave stale or duplicate tags.
   */
  public async applySnippets(vaultPath: string, enabledNames: string[]): Promise<void> {
    const run = ++this.snippetsRun;
    const activeSet = new Set(enabledNames);
    const kept = new Set<string>();
    document.querySelectorAll<HTMLStyleElement>('style.urano-css-snippet').forEach((el) => {
      const name = el.getAttribute('data-snippet');
      if (!name || !activeSet.has(name) || kept.has(name)) el.remove();
      else kept.add(name);
    });

    if (!vaultPath || enabledNames.length === 0) return;

    const findTag = (name: string) =>
      Array.from(document.querySelectorAll<HTMLStyleElement>('style.urano-css-snippet')).find(
        (el) => el.getAttribute('data-snippet') === name
      );

    try {
      const configDir = getConfigFolder(useSettingsStore.getState().settings);
      const { invoke } = await import('@tauri-apps/api/core');
      for (const name of enabledNames) {
        let css: string | null = null;
        try {
          css = await invoke<string>('read_snippet_css', {
            vaultPath,
            snippetName: name,
            configDir,
          });
        } catch (e) {
          console.warn(`[Urano Snippets] Failed to load snippet "${name}":`, e);
        }
        if (run !== this.snippetsRun) return;
        let el = findTag(name);
        if (css === null) {
          el?.remove();
          continue;
        }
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
      }
    } catch (err) {
      console.warn('[Urano Snippets] Error applying snippets:', err);
    }
    if (run === this.snippetsRun) this.keepUserStylesLast();
  }
}

export const themeService = ThemeService.getInstance();
