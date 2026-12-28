/**
 * Shared pieces of the Settings tabs: item/tab types, small controls, version check and
 * the context every `build…Tab` function receives.
 */
import React, { useState, useEffect } from 'react';
import { LayoutGrid, Terminal, Calendar, History, Merge, ScanEye, FileSearch, RefreshCw, Files, Search, LayoutList, FilePlus2, Presentation, ArrowDownLeft, ArrowUpRight, AppWindow, FolderTree, FileInput, Mic, Bookmark, Dices, SlidersHorizontal, Type, Tags, GitFork, Globe } from 'lucide-react';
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

/** Flecha que entra, pareja de la que sale (`ArrowUpRight`) de "Enlaces salientes". */
export const LinksComingInIcon: React.FC<{ size?: number }> = ({ size = ICON }) => (
  <ArrowDownLeft size={size} aria-hidden="true" />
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
