/**
 * Shared pieces of the Settings tabs: item/tab types, small controls, version check and
 * the context every `build…Tab` function receives.
 */
import React, { useState, useEffect } from 'react';
import { LayoutGrid, Terminal, Calendar, History, Merge, ScanEye, FileSearch, RefreshCw, Files, Search, LayoutList, FilePlus2, Presentation, ArrowUpRight, AppWindow, FolderTree, FileInput, Mic, Bookmark, Dices, SlidersHorizontal, Type, Tags, GitFork, Globe } from 'lucide-react';
import { useSettingsStore, Translate, UranoSettings, CorePluginId, sanitizeConfigFolderOverride } from '../../../stores/settingsStore';
import { asksForMicrophone } from '../../../services/microphone';
import { useSyncStore } from '../../../stores/syncStore';
import { useLocaleStore } from '../../../stores/localeStore';
import { useVaultStore } from '../../../stores/vaultStore';
import { useNoticeStore } from '../../common/Notice';
import { getVersion } from '@tauri-apps/api/app';
import { type CommandItem } from '../../palette/CommandPalette';
import { SettingButton } from '../SettingControls';


export const ConfigFolderOverrideInput: React.FC<{
  value: string;
  placeholder: string;
  ariaLabel: string;
  onCommit: (next: string) => void;
}> = ({ value, placeholder, ariaLabel, onCommit }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);

  const commit = () => {
    const clean = sanitizeConfigFolderOverride(draft);
    setDraft(clean);
    if (clean !== value) {
      onCommit(clean);
    }
  };

  return (
    <input
      type="text"
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      className="setting-override-config-input"
    />
  );
};

export const ClampedNumberInput: React.FC<{
  value: number;
  min: number;
  max: number;
  ariaLabel: string;
  onCommit: (next: number) => void;
}> = ({ value, min, max, ariaLabel, onCommit }) => {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const clampAndCommit = (raw: string) => {
    const parsed = Number(raw);
    const next =
      raw.trim() === '' || !Number.isFinite(parsed)
        ? value
        : Math.min(max, Math.max(min, Math.round(parsed)));
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };

  return (
    <input
      type="number"
      min={min}
      max={max}
      value={draft}
      aria-label={ariaLabel}
      onChange={(e) => {
        const nextRaw = e.target.value;
        setDraft(nextRaw);
        if (nextRaw.trim() !== '') {
          const n = Number(nextRaw);
          if (Number.isFinite(n) && n >= min && n <= max) {
            onCommit(Math.round(n));
          }
        }
      }}
      onBlur={() => clampAndCommit(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          clampAndCommit(draft);
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
    />
  );
};

/* ----------------------------------------------------------------------------
 * Declarative tab definitions (mirrors Urano's `SettingTab.getSettingDefinitions`)
 * ------------------------------------------------------------------------- */

export interface SettingItemDef {
  id: string;
  name: string;
  desc?: React.ReactNode;
  /** Plain text used by the search index when `desc` is a React node. */
  descText?: string;
  icon?: React.ReactNode;
  control?: React.ReactNode;
  vertical?: boolean;
  className?: string;
  onClick?: () => void;
  /** Extra search terms (Urano `aliases`). */
  aliases?: string[];
}

export interface SettingGroupDef {
  id: string;
  heading?: string;
  headingControl?: React.ReactNode;
  className?: string;
  items: SettingItemDef[];
}

export type SettingsSection = 'options' | 'core-plugins';

export interface SettingTabDef {
  id: string;
  name: string;
  icon: React.ReactNode;
  section: SettingsSection;
  groups: SettingGroupDef[];
  /** Hidden from the sidebar (e.g. disabled core plugin) but still searchable=false. */
  hidden?: boolean;
}

export interface SettingTabsContext {
  commands?: CommandItem[];
  onOpenHelp?: () => void;
  onOpenSyncLogs?: () => void;
  /** "Learn how to add a new language to Urano." → abre `.urano/locales` (o la documentación). */
  onOpenLocalesFolder?: () => void;
}

/** App version baked in at build time from package.json (see vite.config.ts). */
export const URANO_VERSION: string = __URANO_VERSION__;

export const URANO_REPO = 'FranciscoArias10/Urano';
export const URANO_DEFAULT_BRANCH = 'master';
export const URANO_LICENSE_URL = `https://github.com/${URANO_REPO}/blob/${URANO_DEFAULT_BRANCH}/LICENSE`;

let runtimeVersionPromise: Promise<string> | null = null;

/**
 * Version reported by Tauri for the running binary (tauri.conf.json → package.json).
 * Falls back to the build-time version outside Tauri (e.g. `vite dev` in a browser).
 */
export function getUranoVersion(): Promise<string> {
  if (!runtimeVersionPromise) {
    runtimeVersionPromise = getVersion()
      .then((v) => (typeof v === 'string' && v.trim() ? v.trim() : URANO_VERSION))
      .catch(() => URANO_VERSION);
  }
  return runtimeVersionPromise;
}
/** Documentación para añadir un idioma (cuando no hay bóveda abierta). */
export const LOCALES_DOCS_URL = 'https://github.com/FranciscoArias10/Urano#languages';

export const ICON = 16;

/** Enlace con flecha entrante (`links-coming-in` de Obsidian) para "Enlaces entrantes". */
export const LinksComingInIcon: React.FC<{ size?: number }> = ({ size = ICON }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M8.70467 12C8.21657 11.6404 7.81269 11.1817 7.52044 10.6549C7.22819 10.1281 7.0544 9.54553 7.01086 8.94677C6.96732 8.348 7.05504 7.74701 7.26808 7.18456C7.48112 6.62212 7.81449 6.11138 8.24558 5.68697L10.7961 3.17516C11.5978 2.41258 12.6716 1.99062 13.7861 2.00016C14.9007 2.0097 15.9668 2.44997 16.755 3.22615C17.5431 4.00234 17.9902 5.05233 17.9998 6.14998C18.0095 7.24763 17.5811 8.30511 16.8067 9.09467L15.9014 10" />
    <path d="M11.2953 8C11.7834 8.35957 12.1873 8.81831 12.4796 9.34512C12.7718 9.87192 12.9456 10.4545 12.9891 11.0532C13.0327 11.652 12.945 12.253 12.7319 12.8154C12.5189 13.3779 12.1855 13.8886 11.7544 14.313L9.20392 16.8248C8.40221 17.5874 7.32844 18.0094 6.21389 17.9998C5.09933 17.9903 4.03318 17.55 3.24504 16.7738C2.4569 15.9977 2.00985 14.9477 2.00016 13.85C1.99047 12.7524 2.41893 11.6949 3.19326 10.9053L4.09859 10" />
    <path d="M17 21L14 18L17 15" />
    <path d="M21 18H14" />
  </svg>
);

export interface CorePluginMeta {
  tabId?: string;
  nameKey: Parameters<Translate>[0];
  descKey: Parameters<Translate>[0];
  icon: React.ReactNode;
  hasSettings?: boolean;
  hasHotkeys?: boolean;
}

export const CORE_PLUGIN_META: Record<CorePluginId, CorePluginMeta> = {
  bases: {
    nameKey: 'tab.bases',
    descKey: 'plugin.bases.desc',
    icon: <LayoutList size={ICON} />,
  },
  'global-search': {
    nameKey: 'tab.globalSearch',
    descKey: 'plugin.globalSearch.desc',
    icon: <Search size={ICON} />,
  },
  canvas: {
    tabId: 'canvas',
    nameKey: 'tab.canvas',
    descKey: 'plugin.canvas.desc',
    icon: <LayoutGrid size={ICON} />,
    hasSettings: true,
    hasHotkeys: true,
  },
  'note-composer': {
    tabId: 'note-composer',
    nameKey: 'tab.noteComposer',
    descKey: 'plugin.noteComposer.desc',
    icon: <Merge size={ICON} />,
    hasSettings: true,
    hasHotkeys: true,
  },
  'zk-prefixer': {
    nameKey: 'tab.zkPrefixer',
    descKey: 'plugin.zkPrefixer.desc',
    icon: <FilePlus2 size={ICON} />,
    hasHotkeys: true,
  },
  slides: {
    nameKey: 'tab.slides',
    descKey: 'plugin.slides.desc',
    icon: <Presentation size={ICON} />,
    hasHotkeys: true,
  },
  backlink: {
    tabId: 'backlinks',
    nameKey: 'tab.backlinks',
    descKey: 'plugin.backlinks.desc',
    icon: <LinksComingInIcon size={ICON} />,
    hasSettings: true,
    hasHotkeys: true,
  },
  'outgoing-link': {
    nameKey: 'tab.outgoingLink',
    descKey: 'plugin.outgoingLink.desc',
    icon: <ArrowUpRight size={ICON} />,
    hasHotkeys: true,
  },
  workspaces: {
    nameKey: 'tab.workspaces',
    descKey: 'plugin.workspaces.desc',
    icon: <AppWindow size={ICON} />,
    hasHotkeys: true,
  },
  'file-explorer': {
    nameKey: 'tab.fileExplorer',
    descKey: 'plugin.fileExplorer.desc',
    icon: <FolderTree size={ICON} />,
    hasHotkeys: true,
  },
  'markdown-importer': {
    nameKey: 'tab.markdownImporter',
    descKey: 'plugin.markdownImporter.desc',
    icon: <FileInput size={ICON} />,
    hasHotkeys: true,
  },
  'audio-recorder': {
    tabId: 'audio-recorder',
    nameKey: 'tab.audioRecorder',
    descKey: 'plugin.audioRecorder.desc',
    icon: <Mic size={ICON} />,
    hasSettings: asksForMicrophone,
    hasHotkeys: true,
  },
  bookmarks: {
    nameKey: 'tab.bookmarks',
    descKey: 'plugin.bookmarks.desc',
    icon: <Bookmark size={ICON} />,
    hasHotkeys: true,
  },
  'random-note': {
    nameKey: 'tab.randomNote',
    descKey: 'plugin.randomNote.desc',
    icon: <Dices size={ICON} />,
    hasHotkeys: true,
  },
  'daily-notes': {
    tabId: 'daily-notes',
    nameKey: 'tab.dailyNotes',
    descKey: 'plugin.dailyNotes.desc',
    icon: <Calendar size={ICON} />,
    hasSettings: true,
    hasHotkeys: true,
  },
  'command-palette': {
    tabId: 'command-palette',
    nameKey: 'tab.commandPalette',
    descKey: 'plugin.commandPalette.desc',
    icon: <Terminal size={ICON} />,
    hasSettings: true,
    hasHotkeys: true,
  },
  templates: {
    tabId: 'templates',
    nameKey: 'tab.templates',
    descKey: 'plugin.templates.desc',
    icon: <Files size={ICON} />,
    hasSettings: true,
    hasHotkeys: true,
  },
  properties: {
    nameKey: 'tab.properties',
    descKey: 'plugin.properties.desc',
    icon: <SlidersHorizontal size={ICON} />,
    hasHotkeys: true,
  },
  'file-recovery': {
    tabId: 'file-recovery',
    nameKey: 'tab.fileRecovery',
    descKey: 'plugin.fileRecovery.desc',
    icon: <History size={ICON} />,
    hasSettings: true,
    hasHotkeys: true,
  },
  'word-count': {
    nameKey: 'tab.wordCount',
    descKey: 'plugin.wordCount.desc',
    icon: <Type size={ICON} />,
  },
  switcher: {
    tabId: 'switcher',
    nameKey: 'tab.quickSwitcher',
    descKey: 'plugin.quickSwitcher.desc',
    icon: <FileSearch size={ICON} />,
    hasSettings: true,
    hasHotkeys: true,
  },
  sync: {
    tabId: 'sync',
    nameKey: 'tab.sync',
    descKey: 'plugin.sync.desc',
    icon: <RefreshCw size={ICON} />,
    hasSettings: true,
    hasHotkeys: true,
  },
  'tag-pane': {
    nameKey: 'tab.tagPane',
    descKey: 'plugin.tagPane.desc',
    icon: <Tags size={ICON} />,
    hasHotkeys: true,
  },
  graph: {
    nameKey: 'tab.graph',
    descKey: 'plugin.graph.desc',
    icon: <GitFork size={ICON} />,
    hasHotkeys: true,
  },
  'page-preview': {
    tabId: 'page-preview',
    nameKey: 'tab.pagePreview',
    descKey: 'plugin.pagePreview.desc',
    icon: <ScanEye size={ICON} />,
    hasSettings: true,
  },
  webviewer: {
    nameKey: 'tab.webviewer',
    descKey: 'plugin.webviewer.desc',
    icon: <Globe size={ICON} />,
  },
};

/* --- Small stateful controls ------------------------------------------------ */

export function parseSemverTuple(raw: string): [number, number, number] | null {
  const clean = raw.trim().replace(/^v/i, '').split('-')[0];
  const parts = clean.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

export function isNewerSemver(remote: string, current: string): boolean {
  const r = parseSemverTuple(remote);
  const c = parseSemverTuple(current);
  if (!r || !c) return false;
  for (let i = 0; i < 3; i++) {
    if (r[i] !== c[i]) return r[i] > c[i];
  }
  return false;
}

export async function checkUranoUpdates(): Promise<{
  status: 'up-to-date' | 'update-available' | 'error';
  latestVersion?: string;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { status: 'error' };
  }
  const currentVersion = await getUranoVersion();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    try {
      const releaseResp = await fetch(
        `https://api.github.com/repos/${URANO_REPO}/releases/latest`,
        {
          headers: { Accept: 'application/vnd.github+json' },
          signal: controller.signal,
        }
      );
      if (releaseResp.ok) {
        const data = (await releaseResp.json()) as { tag_name?: string; name?: string };
        const remoteVer = (data.tag_name || data.name || '').trim().replace(/^v/i, '');
        if (remoteVer && isNewerSemver(remoteVer, currentVersion)) {
          return { status: 'update-available', latestVersion: remoteVer };
        }
        return { status: 'up-to-date' };
      }
    } catch {
      // Fall back to raw package.json when GitHub REST API is unreachable or rate-limited
    }

    const pkgResp = await fetch(
      `https://raw.githubusercontent.com/${URANO_REPO}/${URANO_DEFAULT_BRANCH}/package.json`,
      { signal: controller.signal }
    );
    if (pkgResp.ok) {
      const pkg = (await pkgResp.json()) as { version?: string };
      const remoteVer = (pkg.version || '').trim().replace(/^v/i, '');
      if (remoteVer && isNewerSemver(remoteVer, currentVersion)) {
        return { status: 'update-available', latestVersion: remoteVer };
      }
      return { status: 'up-to-date' };
    }
    return { status: 'error' };
  } catch {
    return { status: 'error' };
  } finally {
    clearTimeout(timer);
  }
}

export const CheckForUpdatesButton: React.FC<{ t: Translate }> = ({ t }) => {
  const [loading, setLoading] = useState(false);
  const { showNotice } = useNoticeStore();
  return (
    <SettingButton
      loading={loading}
      onClick={async () => {
        setLoading(true);
        const res = await checkUranoUpdates();
        setLoading(false);
        if (res.status === 'update-available' && res.latestVersion) {
          showNotice(t('general.updateAvailable', { version: res.latestVersion }), 4500, 'info');
        } else if (res.status === 'error') {
          showNotice(t('general.updateCheckFailed'), 3500, 'error');
        } else {
          showNotice(t('general.upToDate'), 2500, 'info');
        }
      }}
    >
      {t('general.checkForUpdates')}
    </SettingButton>
  );
};

export const RebuildVaultCacheButton: React.FC<{ t: Translate }> = ({ t }) => {
  const [loading, setLoading] = useState(false);
  const { showNotice } = useNoticeStore();
  return (
    <button
      type="button"
      className={`mod-button${loading ? ' mod-loading' : ''}`}
      disabled={loading}
      onClick={async () => {
        setLoading(true);
        try {
          const { rebuildVaultCache } = useVaultStore.getState();
          await rebuildVaultCache();
          showNotice(t('files.reindexSuccess'), 3000, 'success');
        } catch (err) {
          console.error(err);
          showNotice(String(err), 3000, 'error');
        } finally {
          setLoading(false);
        }
      }}
    >
      {t('files.reindexButton')}
    </button>
  );
};

/* --- Hook building every tab -------------------------------------------------- */


/* --- Context passed to every tab builder ------------------------------------- */

type SettingsStoreState = ReturnType<typeof useSettingsStore.getState>;
type SyncStoreState = ReturnType<typeof useSyncStore.getState>;
type NoticeStoreState = ReturnType<typeof useNoticeStore.getState>;
type VaultStoreState = ReturnType<typeof useVaultStore.getState>;
type LocaleStoreState = ReturnType<typeof useLocaleStore.getState>;

/** Values read from stores and local state in `useSettingTabs`, shared by every tab builder. */
export interface SettingTabBuildContext {
  t: Translate;
  ctx: SettingTabsContext;
  settings: UranoSettings;
  setSetting: SettingsStoreState['setSetting'];
  set: <K extends keyof UranoSettings>(key: K) => (value: UranoSettings[K]) => void;
  toggleCorePlugin: SettingsStoreState['toggleCorePlugin'];
  setActiveTab: SettingsStoreState['setActiveTab'];
  openHotkeysForPlugin: SettingsStoreState['openHotkeysForPlugin'];
  startupMs: SettingsStoreState['startupMs'];
  showNotice: NoticeStoreState['showNotice'];
  sync: SyncStoreState;
  activeVault: VaultStoreState['activeVault'];
  vaultPath: string;
  language: string;
  languages: LocaleStoreState['languages'];
  languageAliases: string[];
  chooseLanguageForRelaunch: LocaleStoreState['chooseLanguageForRelaunch'];
  languageNeedsRelaunch: boolean;
  relaunching: boolean;
  setRelaunching: (value: boolean) => void;
  appVersion: string;
}

/** Tab of a core plugin: hidden from the sidebar while the plugin is disabled. */
export function makePluginTab(
  c: Pick<SettingTabBuildContext, 't' | 'settings'>,
  id: CorePluginId,
  groups: SettingGroupDef[]
): SettingTabDef {
  const { t, settings } = c;
  return {
    id: CORE_PLUGIN_META[id].tabId ?? id,
    name: t(CORE_PLUGIN_META[id].nameKey),
    icon: CORE_PLUGIN_META[id].icon,
    section: 'core-plugins',
    hidden: !settings.corePlugins[id],
    groups,
  };
}
