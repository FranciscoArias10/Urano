/**
 * Settings tabs. Each tab is built by a `build…Tab` function in `./tabs/`; this hook reads the
 * stores once and passes the values to them. Shared types and helpers live in `./tabs/shared`.
 */
import { useState, useMemo, useEffect } from 'react';
import { useSettingsStore, useT, UranoSettings } from '../../stores/settingsStore';
import { useSyncStore } from '../../stores/syncStore';
import { useLocaleStore, useLanguageNeedsRelaunch } from '../../stores/localeStore';
import { useVaultStore } from '../../stores/vaultStore';
import { useNoticeStore } from '../common/Notice';
import { SettingTabBuildContext, SettingTabDef, SettingTabsContext, URANO_VERSION, getUranoVersion } from './tabs/shared';
import { buildGeneralTab } from './tabs/generalTab';
import { buildAppearanceTab } from './tabs/appearanceTab';
import { buildInterfaceTab } from './tabs/interfaceTab';
import { buildEditorTab } from './tabs/editorTab';
import { buildFilesTab } from './tabs/filesTab';
import { buildHotkeysTab } from './tabs/hotkeysTab';
import { buildKeychainTab } from './tabs/keychainTab';
import { buildCorePluginsTab } from './tabs/corePluginsTab';
import { buildBacklinksTab } from './tabs/backlinksTab';
import { buildCanvasTab } from './tabs/canvasTab';
import { buildCommandPaletteTab } from './tabs/commandPaletteTab';
import { buildDailyNotesTab } from './tabs/dailyNotesTab';
import { buildFileRecoveryTab } from './tabs/fileRecoveryTab';
import { buildNoteComposerTab } from './tabs/noteComposerTab';
import { buildAudioRecorderTab } from './tabs/audioRecorderTab';
import { buildPagePreviewTab } from './tabs/pagePreviewTab';
import { buildQuickSwitcherTab } from './tabs/quickSwitcherTab';
import { buildSyncTab } from './tabs/syncTab';
import { buildTemplatesTab } from './tabs/templatesTab';

export * from './tabs/shared';

export function useSettingTabs(ctx: SettingTabsContext = {}): SettingTabDef[] {
  const t = useT();
  const language = useLocaleStore((s) => s.language);
  const languages = useLocaleStore((s) => s.languages);
  const chooseLanguageForRelaunch = useLocaleStore((s) => s.chooseLanguageForRelaunch);
  const languageNeedsRelaunch = useLanguageNeedsRelaunch();
  const [relaunching, setRelaunching] = useState(false);
  const languageAliases = useMemo(
    () => languages.flatMap((l) => [l.name.toLowerCase(), l.nativeName.toLowerCase()]),
    [languages]
  );
  const settings = useSettingsStore((s) => s.settings);
  const setSetting = useSettingsStore((s) => s.setSetting);
  const toggleCorePlugin = useSettingsStore((s) => s.toggleCorePlugin);
  const setActiveTab = useSettingsStore((s) => s.setActiveTab);
  const openHotkeysForPlugin = useSettingsStore((s) => s.openHotkeysForPlugin);
  const startupMs = useSettingsStore((s) => s.startupMs);
  const [appVersion, setAppVersion] = useState(URANO_VERSION);
  useEffect(() => {
    let alive = true;
    void getUranoVersion().then((v) => {
      if (alive) setAppVersion(v);
    });
    return () => {
      alive = false;
    };
  }, []);
  const { showNotice } = useNoticeStore();

  const sync = useSyncStore();
  const { activeVault } = useVaultStore();
  const vaultPath = useSettingsStore((s) => s.vaultPath) || activeVault || '';

  const set = <K extends keyof UranoSettings>(key: K) => (value: UranoSettings[K]) =>
    setSetting(key, value);


  const c: SettingTabBuildContext = {
    t,
    ctx,
    settings,
    setSetting,
    set,
    toggleCorePlugin,
    setActiveTab,
    openHotkeysForPlugin,
    startupMs,
    showNotice,
    sync,
    activeVault,
    vaultPath,
    language,
    languages,
    languageAliases,
    chooseLanguageForRelaunch,
    languageNeedsRelaunch,
    relaunching,
    setRelaunching,
    appVersion,
  };
  const general = buildGeneralTab(c);
  const appearance = buildAppearanceTab(c);
  const interfaceTab = buildInterfaceTab(c);
  const editor = buildEditorTab(c);
  const files = buildFilesTab(c);
  const hotkeys = buildHotkeysTab(c);
  const keychain = buildKeychainTab(c);
  const corePlugins = buildCorePluginsTab(c);
  const audioRecorder = buildAudioRecorderTab(c);
  const backlinks = buildBacklinksTab(c);
  const canvas = buildCanvasTab(c);
  const commandPalette = buildCommandPaletteTab(c);
  const dailyNotes = buildDailyNotesTab(c);
  const fileRecovery = buildFileRecoveryTab(c);
  const noteComposer = buildNoteComposerTab(c);
  const pagePreview = buildPagePreviewTab(c);
  const quickSwitcher = buildQuickSwitcherTab(c);
  const syncTab = buildSyncTab(c);
  const templates = buildTemplatesTab(c);

  return [
    general,
    appearance,
    interfaceTab,
    editor,
    files,
    hotkeys,
    keychain,
    corePlugins,
    canvas,
    noteComposer,
    backlinks,
    audioRecorder,
    dailyNotes,
    commandPalette,
    templates,
    fileRecovery,
    quickSwitcher,
    syncTab,
    pagePreview,
  ];
}
