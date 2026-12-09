import React, { useEffect, useState, useMemo } from 'react';
import { Search, X, Download, Check, Palette, Loader2, RefreshCw } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { getConfigFolder, useSettingsStore, useT } from '../../../stores/settingsStore';
import { themeService } from '../../../services/themeService';
import { useNoticeStore } from '../../common/Notice';
import type { CommunityTheme, InstalledTheme } from '../../../types/theme';

const COMMUNITY_THEMES_URL =
  'https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-css-themes.json';

interface CommunityThemesModalProps {
  vaultPath: string;
  isOpen: boolean;
  onClose: () => void;
  onThemeInstalled?: (name: string) => void;
}

export const CommunityThemesModal: React.FC<CommunityThemesModalProps> = ({
  vaultPath,
  isOpen,
  onClose,
  onThemeInstalled,
}) => {
  const t = useT();
  const { showNotice } = useNoticeStore();
  const cssTheme = useSettingsStore((s) => s.settings.cssTheme);
  const setSetting = useSettingsStore((s) => s.setSetting);

  const [themes, setThemes] = useState<CommunityTheme[]>([]);
  const [installed, setInstalled] = useState<InstalledTheme[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [installingTheme, setInstallingTheme] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Cargar catálogo de temas e instalados
  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [themesRes, installedList] = await Promise.all([
        fetch(COMMUNITY_THEMES_URL).then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json() as Promise<CommunityTheme[]>;
        }),
        vaultPath ? themeService.listThemes(vaultPath) : Promise.resolve([]),
      ]);
      setThemes(themesRes);
      setInstalled(installedList);
    } catch (err: unknown) {
      console.error('Error al cargar temas de la comunidad:', err);
      setError(t('appearance.communityCatalogError'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void loadData();
    }
  }, [isOpen, vaultPath]);

  // Manejar tecla Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  const installedMap = useMemo(() => {
    const map = new Map<string, InstalledTheme>();
    for (const item of installed) {
      map.set(item.name.toLowerCase(), item);
    }
    return map;
  }, [installed]);

  const filteredThemes = useMemo(() => {
    if (!query.trim()) return themes;
    const q = query.toLowerCase();
    return themes.filter(
      (th) =>
        th.name.toLowerCase().includes(q) ||
        th.author.toLowerCase().includes(q) ||
        th.repo.toLowerCase().includes(q)
    );
  }, [themes, query]);

  const handleInstallAndUse = async (th: CommunityTheme) => {
    if (!vaultPath || installingTheme) return;
    setInstallingTheme(th.name);
    try {
      const branch = th.branch || 'HEAD';
      const configDir = getConfigFolder(useSettingsStore.getState().settings);
      await invoke('install_community_theme', {
        vaultPath,
        repo: th.repo,
        themeName: th.name,
        branch,
        configDir,
      });

      // Recargar instalados
      const updatedInstalled = await themeService.listThemes(vaultPath);
      setInstalled(updatedInstalled);

      // Activar el tema al instante
      setSetting('cssTheme', th.name);
      await themeService.applyThemeByName(vaultPath, th.name);

      showNotice(`${t('appearance.installed')}: ${th.name}`);
      window.dispatchEvent(new CustomEvent('urano:themes-changed'));
      onThemeInstalled?.(th.name);
    } catch (err: unknown) {
      console.error('Error al instalar tema:', err);
      showNotice(
        t('appearance.installThemeError', {
          name: th.name,
          error: err instanceof Error ? err.message : String(err),
        }),
        4000,
        'error'
      );
    } finally {
      setInstallingTheme(null);
    }
  };

  const handleApplyInstalled = async (name: string) => {
    setSetting('cssTheme', name);
    await themeService.applyThemeByName(vaultPath, name);
    showNotice(`${t('appearance.installed')}: ${name}`);
  };

  if (!isOpen) return null;

  return (
    <div
      className="urano-settings-root modal-container mod-dim"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="modal modal-community-themes modal-sub-dialog"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="modal-header flex items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Palette size={20} className="text-[var(--interactive-accent)]" />
            <h2 className="text-base font-semibold text-[var(--text-normal)] m-0">
              {t('appearance.communityGallery')}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="clickable-icon p-1.5 text-[var(--text-muted)] hover:text-[var(--text-normal)] transition-colors rounded"
              title={t('appearance.reloadCatalog')}
              onClick={() => void loadData()}
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              className="clickable-icon p-1.5 text-[var(--text-muted)] hover:text-[var(--text-normal)] transition-colors rounded"
              title={t('appearance.closeGallery')}
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Search Bar */}
        <div className="px-6 py-3 border-b border-[var(--background-modifier-border)] bg-[var(--background-primary)] flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('appearance.searchThemes')}
              className="w-full bg-[var(--background-modifier-form-field)] text-[var(--text-normal)] text-xs pl-9 pr-3 py-2 rounded-md border border-[var(--background-modifier-border)] focus:border-[var(--interactive-accent)] focus:outline-none placeholder-[var(--text-faint)]"
              autoFocus
            />
          </div>
          <span className="text-xs text-[var(--text-muted)] whitespace-nowrap">
            {filteredThemes.length} {t('appearance.themes')}
          </span>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {loading && themes.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 gap-3 text-urano-muted">
              <Loader2 size={32} className="animate-spin text-[var(--interactive-accent)]" />
              <p className="text-sm">{t('appearance.loadingCommunityThemes')}</p>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center h-64 gap-3 text-urano-muted text-center">
              <p className="text-sm text-[#e08a3c]">{error}</p>
              <button
                type="button"
                className="px-4 py-2 bg-[var(--interactive-normal)] text-urano-text text-xs rounded hover:bg-[var(--interactive-hover)]"
                onClick={() => void loadData()}
              >
                {t('appearance.retryCatalog')}
              </button>
            </div>
          ) : filteredThemes.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-urano-muted text-center">
              <Palette size={40} className="text-urano-faint mb-2" />
              <p className="text-sm">{t('appearance.noMatchingThemes')}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredThemes.map((th) => {
                const isInstalled = installedMap.has(th.name.toLowerCase());
                const isActive = cssTheme.toLowerCase() === th.name.toLowerCase();
                const isInstalling = installingTheme === th.name;

                const branch = th.branch || 'HEAD';
                const screenshotUrl = th.screenshot
                  ? `https://raw.githubusercontent.com/${th.repo}/${branch}/${th.screenshot}`
                  : null;

                return (
                  <div
                    key={th.repo}
                    className={`flex flex-col rounded-xl overflow-hidden bg-[var(--background-primary)] border transition-all duration-150 ${
                      isActive
                        ? 'border-[var(--interactive-accent)] ring-1 ring-[var(--interactive-accent)]'
                        : 'border-[var(--background-modifier-border)] hover:border-[var(--background-modifier-border-hover)]'
                    }`}
                  >
                    {/* Screenshot Preview */}
                    <div className="h-36 w-full bg-[var(--background-secondary)] overflow-hidden relative flex items-center justify-center">
                      {screenshotUrl ? (
                        <img
                          src={screenshotUrl}
                          alt={th.name}
                          loading="lazy"
                          className="w-full h-full object-cover object-top"
                          onError={(e) => {
                            (e.target as HTMLElement).style.display = 'none';
                          }}
                        />
                      ) : null}
                      <div className="absolute inset-0 bg-gradient-to-t from-[rgba(15,15,15,0.85)] to-transparent pointer-events-none" />
                      <div className="absolute bottom-2 left-3 right-3 flex items-center justify-between pointer-events-none">
                        <span className="text-xs font-semibold text-urano-text drop-shadow">
                          {th.name}
                        </span>
                        {isActive && (
                          <span className="flex items-center gap-1 text-[11px] bg-[var(--interactive-accent)] text-white px-2 py-0.5 rounded-full font-medium shadow">
                            <Check size={12} />
                            {t('appearance.themeInUse')}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Metadata & Actions */}
                    <div className="p-3.5 flex flex-col flex-1 justify-between gap-3">
                      <div>
                        <div className="text-xs text-[var(--text-muted)]">
                          {t('appearance.byAuthor', { author: th.author })}
                        </div>
                        {th.modes && th.modes.length > 0 && (
                          <div className="flex gap-1.5 mt-2">
                            {th.modes.map((mode) => (
                              <span
                                key={mode}
                                className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-[var(--background-modifier-hover)] text-[var(--text-muted)]"
                              >
                                {mode}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-[var(--background-modifier-border)] flex items-center justify-end">
                        {isActive ? (
                          <span className="text-xs text-[var(--interactive-accent)] font-medium py-1 px-2">
                            {t('appearance.installed')}
                          </span>
                        ) : isInstalled ? (
                          <button
                            type="button"
                            className="text-xs px-3 py-1.5 rounded-md bg-[var(--interactive-normal)] hover:bg-[var(--interactive-hover)] text-[var(--text-normal)] border border-[var(--background-modifier-border)] font-medium transition-colors"
                            onClick={() => void handleApplyInstalled(th.name)}
                          >
                            {t('appearance.useTheme')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isInstalling}
                            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md bg-[var(--interactive-accent)] hover:bg-[var(--interactive-accent-hover)] text-white font-medium transition-colors disabled:opacity-50"
                            onClick={() => void handleInstallAndUse(th)}
                          >
                            {isInstalling ? (
                              <>
                                <Loader2 size={13} className="animate-spin" />
                                {t('appearance.installingTheme')}
                              </>
                            ) : (
                              <>
                                <Download size={13} />
                                {t('appearance.installAndUse')}
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
