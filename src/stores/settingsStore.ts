import { create } from 'zustand';
import { useCallback, useSyncExternalStore } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { t as translateKey, subscribe as subscribeI18n, getVersion as getI18nVersion } from '../locales/i18n';
import type { TranslateParams } from '../locales/i18n';
import { DEFAULT_LANGUAGE, detectSystemLanguage, normalizeLanguageCode } from '../locales/languages';
import { applyBaseTheme } from '../services/themeService';

/** Código de idioma BCP-47 en minúsculas (`en`, `es`, `pt-br`…). Ver `locales/languages.ts`. */
export type Language = string;
export type ThemeMode = 'dark' | 'light' | 'system';
export type DefaultFileToOpen = 'last-opened' | 'daily-note' | 'none';
export type NewFileLocation = 'root' | 'current' | 'folder';
export type AttachmentLocation = 'root' | 'folder' | 'current' | 'subfolder';
export type NewLinkFormat = 'shortest' | 'relative' | 'absolute';
export type DeleteAttachmentsWithFile = 'ask' | 'always' | 'never';
export type TrashOption = 'system' | 'local' | 'none';
export type DeletedFilesDestination = 'system' | 'trash' | 'permanent';
export type StorageBackend = 'local' | 'gdrive';
export type CanvasNewFileLocation = 'root' | 'current' | 'folder';
export type CanvasWheelBehavior = 'pan' | 'zoom';
export type CanvasCtrlDragBehavior = 'menu' | 'select';
export type CanvasCardLabel = 'always' | 'hover' | 'never';
export type NoteComposerAfterExtract = 'link' | 'embed' | 'nothing';

export interface FileSnapshot {
  id: string;
  path: string;
  content: string;
  timestamp: number;
}

export interface PagePreviewConfig {
  search: boolean;
  preview: boolean;
  editor: boolean;
  tabHeader: boolean;
  fileExplorer: boolean;
  properties: boolean;
  bookmarks: boolean;
  outline: boolean;
  bases: boolean;
  graph: boolean;
}

export type PagePreviewContextKey = keyof PagePreviewConfig;

export const DEFAULT_PAGE_PREVIEW_CONFIG: PagePreviewConfig = {
  search: true,
  preview: false,
  editor: true,
  tabHeader: true,
  fileExplorer: true,
  properties: true,
  bookmarks: true,
  outline: true,
  bases: true,
  graph: true,
};

export const CORE_PLUGIN_IDS = [
  'bases',
  'global-search',
  'canvas',
  'note-composer',
  'zk-prefixer',
  'slides',
  'backlink',
  'outgoing-link',
  'workspaces',
  'file-explorer',
  'markdown-importer',
  'audio-recorder',
  'bookmarks',
  'random-note',
  'daily-notes',
  'command-palette',
  'templates',
  'properties',
  'file-recovery',
  'word-count',
  'switcher',
  'sync',
  'tag-pane',
  'graph',
  'page-preview',
  'webviewer',
] as const;
export type CorePluginId = (typeof CORE_PLUGIN_IDS)[number];

export type WindowFrameStyle = 'hidden' | 'custom' | 'native';

export interface RibbonItemSetting {
  id: string;
  visible: boolean;
}

export const DEFAULT_RIBBON_ITEMS: RibbonItemSetting[] = [
  { id: 'switcher', visible: true },
  { id: 'graph', visible: true },
  { id: 'canvas', visible: true },
  { id: 'daily-notes', visible: true },
  { id: 'templates', visible: true },
  { id: 'command-palette', visible: true },
  { id: 'bases', visible: true },
  { id: 'sync', visible: true },
];

/** Everything Urano persists in `.urano/settings.json` (and mirrors in localStorage). */
export interface UranoSettings {
  // General
  autoUpdate: boolean;
  language: Language;
  slowStartupCheck: boolean;
  cli: boolean;
  hardwareAcceleration: boolean;

  // Appearance
  theme: ThemeMode;
  accentColor: string;
  cssTheme: string;
  enabledCssSnippets: string[];
  interfaceFontFamily: string;
  textFontFamily: string;
  monospaceFontFamily: string;
  baseFontSize: number;
  baseFontSizeAction: boolean;
  customIcon: string | null;
  editorFontSize: number;
  zoomLevel: number;

  // Interface
  showRibbon: boolean;
  showInlineTitle: boolean;
  showTabTitleBar: boolean;
  showStatusBar: boolean;
  ribbonItems: RibbonItemSetting[];
  windowFrameStyle: WindowFrameStyle;
  openSettingsInNewWindow: boolean;
  translucentWindow: boolean;
  nativeMenus: boolean;

  // Editor (CodeMirror 6)
  defaultViewMode: 'source' | 'preview';
  livePreview: boolean;
  showEditorStatus: boolean;
  spellcheck: boolean;
  customDictionary: string[];
  readableLineLength: boolean;
  strictLineBreaks: boolean;
  propertiesInDocument: 'visible' | 'hidden' | 'source';
  foldHeading: boolean;
  foldIndent: boolean;
  showLineNumbers: boolean;
  indentGuides: boolean;
  showIndentationGuides: boolean;
  rightToLeft: boolean;
  useTabs: boolean;
  indentUsingTabs: boolean;
  tabSize: number;
  smartIndent: boolean;
  smartIndentLists: boolean;
  autoPairBrackets: boolean;
  autoPairMarkdown: boolean;
  autoConvertHtml: boolean;
  vimMode: boolean;

  // Files and links
  defaultFileToOpen: DefaultFileToOpen;
  alwaysFocusNewTabs: boolean;
  newFileLocation: NewFileLocation;
  newFileFolderPath: string;
  attachmentLocation: AttachmentLocation;
  attachmentFolderPath: string;
  attachmentSubfolderPath: string;
  newLinkFormat: NewLinkFormat;
  alwaysUpdateLinks: boolean;
  useWikilinks: boolean;
  detectAllFileExtensions: boolean;
  detectAllFileTypes: boolean;
  confirmFileDeletion: boolean;
  deleteAttachmentsWithFile: DeleteAttachmentsWithFile;
  trashOption: TrashOption;
  deletedFilesDestination: DeletedFilesDestination;
  userIgnoreFilters: string[];
  configFolderOverride: string;
  allowUriCallbacks: boolean;

  // Sync / storage
  storageBackend: StorageBackend;

  // Core plugins
  corePlugins: Record<CorePluginId, boolean>;

  // Core plugin options
  backlinkInDocument: boolean;
  backlinksInDocument: boolean;
  canvasNewFileLocation: CanvasNewFileLocation;
  canvasDefaultFolder: string;
  canvasWheelBehavior: CanvasWheelBehavior;
  canvasCtrlDragBehavior: CanvasCtrlDragBehavior;
  canvasCardLabel: CanvasCardLabel;
  canvasSnapToGrid: boolean;
  canvasSnapToObjects: boolean;
  canvasZoomThreshold: number;
  pinnedCommands: string[];
  dailyNotesFormat: string;
  dailyNotesFolder: string;
  dailyNotesTemplatePath: string;
  dailyNotesOpenOnStartup: boolean;
  fileRecoveryIntervalMinutes: number;
  fileRecoveryHistoryDays: number;
  fileRecoveryInterval: number;
  fileRecoveryHistoryLength: number;
  noteComposerAfterExtract: NoteComposerAfterExtract;
  noteComposerTemplatePath: string;
  noteComposerConfirmMerge: boolean;
  pagePreviewRequireCtrl: PagePreviewConfig;
  quickSwitcherShowAttachments: boolean;
  quickSwitcherShowExistingOnly: boolean;
  templatesFolder: string;
  templatesDateFormat: string;
  templatesTimeFormat: string;
  communityRestrictedMode: boolean;
  hotkeys: Record<string, string[]>;
}

export const URANO_ACCENT = '#e06c1b';

export const DEFAULT_SETTINGS: UranoSettings = {
  autoUpdate: true,
  // Igual que Urano: idioma del sistema si está en el catálogo, si no inglés.
  language: detectSystemLanguage(),
  slowStartupCheck: false,
  cli: false,
  hardwareAcceleration: true,

  theme: 'dark',
  accentColor: URANO_ACCENT,
  cssTheme: '',
  enabledCssSnippets: [],
  interfaceFontFamily: '',
  textFontFamily: '',
  monospaceFontFamily: '',
  baseFontSize: 16,
  baseFontSizeAction: true,
  customIcon: null,
  editorFontSize: 16,
  zoomLevel: 100,

  showRibbon: true,
  showInlineTitle: true,
  showTabTitleBar: true,
  showStatusBar: true,
  ribbonItems: DEFAULT_RIBBON_ITEMS,
  windowFrameStyle: 'hidden',
  openSettingsInNewWindow: false,
  translucentWindow: false,
  nativeMenus: false,

  defaultViewMode: 'source',
  livePreview: true,
  showEditorStatus: true,
  spellcheck: true,
  customDictionary: [],
  readableLineLength: true,
  strictLineBreaks: false,
  propertiesInDocument: 'visible',
  foldHeading: true,
  foldIndent: true,
  showLineNumbers: false,
  indentGuides: true,
  showIndentationGuides: true,
  rightToLeft: false,
  useTabs: true,
  indentUsingTabs: true,
  tabSize: 4,
  smartIndent: true,
  smartIndentLists: true,
  autoPairBrackets: true,
  autoPairMarkdown: true,
  autoConvertHtml: true,
  vimMode: false,

  defaultFileToOpen: 'last-opened',
  alwaysFocusNewTabs: true,
  newFileLocation: 'root',
  newFileFolderPath: '',
  attachmentLocation: 'root',
  attachmentFolderPath: 'attachments',
  attachmentSubfolderPath: 'attachments',
  newLinkFormat: 'shortest',
  alwaysUpdateLinks: true,
  useWikilinks: true,
  detectAllFileExtensions: false,
  detectAllFileTypes: false,
  confirmFileDeletion: true,
  deleteAttachmentsWithFile: 'never',
  trashOption: 'system',
  deletedFilesDestination: 'system',
  userIgnoreFilters: [],
  configFolderOverride: '',
  allowUriCallbacks: false,

  storageBackend: 'local',

  corePlugins: {
    bases: true,
    'global-search': true,
    canvas: true,
    'note-composer': true,
    'zk-prefixer': false,
    slides: false,
    backlink: true,
    'outgoing-link': true,
    workspaces: false,
    'file-explorer': true,
    'markdown-importer': false,
    'audio-recorder': false,
    bookmarks: true,
    'random-note': false,
    'daily-notes': true,
    'command-palette': true,
    templates: true,
    properties: true,
    'file-recovery': true,
    'word-count': true,
    switcher: true,
    sync: true,
    'tag-pane': true,
    graph: true,
    'page-preview': true,
    webviewer: false,
  },

  backlinkInDocument: false,
  backlinksInDocument: false,
  canvasNewFileLocation: 'root',
  canvasDefaultFolder: '',
  canvasWheelBehavior: 'zoom',
  canvasCtrlDragBehavior: 'menu',
  canvasCardLabel: 'always',
  canvasSnapToGrid: true,
  canvasSnapToObjects: true,
  canvasZoomThreshold: 100,
  pinnedCommands: [],
  dailyNotesFormat: 'YYYY-MM-DD',
  dailyNotesFolder: '',
  dailyNotesTemplatePath: '',
  dailyNotesOpenOnStartup: false,
  fileRecoveryIntervalMinutes: 5,
  fileRecoveryHistoryDays: 7,
  fileRecoveryInterval: 5,
  fileRecoveryHistoryLength: 7,
  noteComposerAfterExtract: 'link',
  noteComposerTemplatePath: '',
  noteComposerConfirmMerge: true,
  pagePreviewRequireCtrl: { ...DEFAULT_PAGE_PREVIEW_CONFIG },
  quickSwitcherShowAttachments: true,
  quickSwitcherShowExistingOnly: false,
  templatesFolder: '',
  templatesDateFormat: 'YYYY-MM-DD',
  templatesTimeFormat: 'HH:mm',
  communityRestrictedMode: true,
  hotkeys: {},
};

const LOCAL_STORAGE_KEY = 'urano_settings';
const STARTUP_MS_STORAGE_KEY = 'urano_last_startup_ms';
/** Key read by `linkRefactorService.getAlwaysUpdateLinksPref()`; kept in sync. */
const LINKS_PREF_KEY = 'urano_always_update_links';

export function sanitizeConfigFolderOverride(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (trimmed === '.' || trimmed === '..' || /[/\\:*?"<>|\0]/.test(trimmed) || trimmed.includes('..')) {
    return '';
  }
  const normalized = trimmed.startsWith('.') ? trimmed : `.${trimmed}`;
  const clean = normalized.replace(/[.\s]+$/, '');
  if (!clean || clean === '.' || clean === '..') return '';
  return clean;
}

export function getConfigFolder(settings?: UranoSettings | null): string {
  return sanitizeConfigFolderOverride(settings?.configFolderOverride) || '.urano';
}

/** Normalizes pagePreviewRequireCtrl from persisted object or legacy boolean. */
function normalizePagePreviewConfig(raw: unknown): PagePreviewConfig {
  if (typeof raw === 'boolean') {
    return {
      ...DEFAULT_PAGE_PREVIEW_CONFIG,
      preview: raw,
    };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_PAGE_PREVIEW_CONFIG };
  }
  const obj = raw as Partial<Record<PagePreviewContextKey, unknown>>;
  const next: PagePreviewConfig = { ...DEFAULT_PAGE_PREVIEW_CONFIG };
  (Object.keys(DEFAULT_PAGE_PREVIEW_CONFIG) as PagePreviewContextKey[]).forEach((key) => {
    if (typeof obj[key] === 'boolean') {
      next[key] = obj[key] as boolean;
    }
  });
  return next;
}

/** Merges a partial/unknown object into the defaults, dropping unknown keys and bad types. */
function mergeSettings(raw: unknown): UranoSettings {
  const out: UranoSettings = {
    ...DEFAULT_SETTINGS,
    corePlugins: { ...DEFAULT_SETTINGS.corePlugins },
    pagePreviewRequireCtrl: { ...DEFAULT_PAGE_PREVIEW_CONFIG },
  };
  if (!raw || typeof raw !== 'object') return out;
  const src = raw as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof UranoSettings)[]) {
    const value = src[key];
    if (value === undefined) continue;
    if (key === 'corePlugins') {
      if (value && typeof value === 'object') {
        const obj = value as Record<string, unknown>;
        for (const id of CORE_PLUGIN_IDS) {
          const v = obj[id];
          if (typeof v === 'boolean') out.corePlugins[id] = v;
        }
        // Migrate legacy key `backlinks` -> `backlink`
        if (typeof obj.backlink !== 'boolean' && typeof obj.backlinks === 'boolean') {
          out.corePlugins.backlink = obj.backlinks;
        }
      }
      continue;
    }
    if (key === 'customDictionary') {
      if (Array.isArray(value)) {
        out.customDictionary = Array.from(
          new Set(
            value
              .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
              .map((w) => w.trim())
          )
        );
      }
      continue;
    }
    if (key === 'hotkeys') {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const clean: Record<string, string[]> = {};
        for (const [k, v] of Object.entries(value)) {
          if (Array.isArray(v)) {
            clean[k] = v.filter((item): item is string => typeof item === 'string');
          }
        }
        out.hotkeys = clean;
      }
      continue;
    }
    if (typeof value === typeof DEFAULT_SETTINGS[key]) {
      (out as unknown as Record<string, unknown>)[key] = value;
    }
  }
  out.spellcheck = src.spellcheck !== undefined ? Boolean(src.spellcheck) : true;
  out.language =
    typeof out.language === 'string' && out.language.trim()
      ? normalizeLanguageCode(out.language)
      : DEFAULT_LANGUAGE;
  if (!['dark', 'light', 'system'].includes(out.theme)) out.theme = 'dark';
  if (!['last-opened', 'daily-note', 'none'].includes(out.defaultFileToOpen)) out.defaultFileToOpen = 'last-opened';
  out.alwaysFocusNewTabs = src.alwaysFocusNewTabs !== undefined ? Boolean(src.alwaysFocusNewTabs) : true;
  if (!['root', 'current', 'folder'].includes(out.newFileLocation)) out.newFileLocation = 'root';
  out.newFileFolderPath = typeof src?.newFileFolderPath === 'string' ? src.newFileFolderPath : '';
  if (!['root', 'folder', 'current', 'subfolder'].includes(out.attachmentLocation)) out.attachmentLocation = 'root';
  out.attachmentFolderPath = typeof src?.attachmentFolderPath === 'string' && src.attachmentFolderPath.trim() ? src.attachmentFolderPath : 'attachments';
  out.attachmentSubfolderPath = typeof src?.attachmentSubfolderPath === 'string' && src.attachmentSubfolderPath.trim() ? src.attachmentSubfolderPath : 'attachments';
  if (!['shortest', 'relative', 'absolute'].includes(out.newLinkFormat)) out.newLinkFormat = 'shortest';

  if (typeof src.alwaysUpdateLinks === 'boolean') {
    out.alwaysUpdateLinks = src.alwaysUpdateLinks;
  } else if (typeof src.alwaysUpdateLinks === 'string') {
    out.alwaysUpdateLinks = src.alwaysUpdateLinks === 'always';
  } else {
    out.alwaysUpdateLinks = true;
  }

  out.useWikilinks = src.useWikilinks !== undefined ? Boolean(src.useWikilinks) : true;
  out.detectAllFileTypes = Boolean(src?.detectAllFileTypes);
  out.confirmFileDeletion = src.confirmFileDeletion !== undefined ? Boolean(src.confirmFileDeletion) : true;
  if (!['system', 'trash', 'permanent'].includes(out.deletedFilesDestination)) out.deletedFilesDestination = 'system';
  out.userIgnoreFilters = Array.isArray(src?.userIgnoreFilters) ? src.userIgnoreFilters.filter((x): x is string => typeof x === 'string') : [];
  if (!['local', 'gdrive'].includes(out.storageBackend)) out.storageBackend = 'local';
  if (!/^#[0-9a-fA-F]{6}$/.test(out.accentColor)) out.accentColor = URANO_ACCENT;
  out.cssTheme = typeof src?.cssTheme === 'string' ? src.cssTheme : '';
  out.enabledCssSnippets = Array.isArray(src?.enabledCssSnippets) ? src.enabledCssSnippets : [];
  out.interfaceFontFamily = typeof src?.interfaceFontFamily === 'string' ? src.interfaceFontFamily : '';
  out.textFontFamily = typeof src?.textFontFamily === 'string' ? src.textFontFamily : '';
  out.monospaceFontFamily = typeof src?.monospaceFontFamily === 'string' ? src.monospaceFontFamily : '';
  out.baseFontSize = typeof src?.baseFontSize === 'number' ? Math.min(30, Math.max(10, Math.round(src.baseFontSize))) : 16;
  out.baseFontSizeAction = src?.baseFontSizeAction !== undefined ? Boolean(src.baseFontSizeAction) : true;
  out.customIcon = typeof src?.customIcon === 'string' ? src.customIcon : null;
  out.showRibbon = src?.showRibbon !== undefined ? Boolean(src.showRibbon) : true;
  out.showInlineTitle = src?.showInlineTitle !== undefined ? Boolean(src.showInlineTitle) : true;
  out.showTabTitleBar = src?.showTabTitleBar !== undefined ? Boolean(src.showTabTitleBar) : true;
  out.showStatusBar = src?.showStatusBar !== undefined ? Boolean(src.showStatusBar) : true;
  out.translucentWindow = Boolean(src?.translucentWindow);
  out.nativeMenus = Boolean(src?.nativeMenus);
  out.windowFrameStyle =
    src?.windowFrameStyle === 'custom' || src?.windowFrameStyle === 'native'
      ? src.windowFrameStyle
      : 'hidden';
  out.openSettingsInNewWindow = Boolean(src?.openSettingsInNewWindow);

  if (Array.isArray(src?.ribbonItems)) {
    const rawItems = src.ribbonItems as { id?: string; visible?: boolean }[];
    const knownIds = new Set(DEFAULT_RIBBON_ITEMS.map((i) => i.id));
    const merged: RibbonItemSetting[] = [];
    const seen = new Set<string>();

    for (const item of rawItems) {
      if (item && typeof item.id === 'string' && knownIds.has(item.id) && !seen.has(item.id)) {
        merged.push({ id: item.id, visible: item.visible !== false });
        seen.add(item.id);
      }
    }
    for (const def of DEFAULT_RIBBON_ITEMS) {
      if (!seen.has(def.id)) {
        merged.push({ ...def });
      }
    }
    out.ribbonItems = merged;
  } else {
    out.ribbonItems = DEFAULT_RIBBON_ITEMS.map((item) => ({ ...item }));
  }

  if (typeof src?.zoomLevel === 'number') {
    const zl = src.zoomLevel <= 2 ? Math.round(src.zoomLevel * 100) : src.zoomLevel;
    out.zoomLevel = Math.min(150, Math.max(70, Math.round(zl / 5) * 5));
  } else {
    out.zoomLevel = 100;
  }
  if (typeof src?.tabSize === 'number') {
    out.tabSize = Math.min(8, Math.max(2, Math.round(src.tabSize)));
  } else {
    out.tabSize = 4;
  }
  out.defaultViewMode = src?.defaultViewMode === 'preview' ? 'preview' : 'source';
  out.livePreview = src?.livePreview !== undefined ? Boolean(src.livePreview) : true;
  out.showEditorStatus = src?.showEditorStatus !== undefined ? Boolean(src.showEditorStatus) : true;
  out.propertiesInDocument = ['visible', 'hidden', 'source'].includes(src?.propertiesInDocument as string)
    ? (src?.propertiesInDocument as 'visible' | 'hidden' | 'source')
    : 'visible';
  out.foldHeading = src?.foldHeading !== undefined ? Boolean(src.foldHeading) : true;
  out.foldIndent = src?.foldIndent !== undefined ? Boolean(src.foldIndent) : true;
  out.showLineNumbers = src?.showLineNumbers !== undefined ? Boolean(src.showLineNumbers) : false;

  const rawGuides = src?.showIndentationGuides ?? src?.indentGuides;
  out.showIndentationGuides = rawGuides !== undefined ? Boolean(rawGuides) : true;
  out.indentGuides = out.showIndentationGuides;

  out.rightToLeft = Boolean(src?.rightToLeft);

  const rawTabs = src?.indentUsingTabs ?? src?.useTabs;
  out.indentUsingTabs = rawTabs !== undefined ? Boolean(rawTabs) : true;
  out.useTabs = out.indentUsingTabs;

  const rawSmartIndent = src?.smartIndentLists ?? src?.smartIndent;
  out.smartIndentLists = rawSmartIndent !== undefined ? Boolean(rawSmartIndent) : true;
  out.smartIndent = out.smartIndentLists;
  out.autoPairBrackets = src?.autoPairBrackets !== undefined ? Boolean(src.autoPairBrackets) : true;
  out.autoPairMarkdown = src?.autoPairMarkdown !== undefined ? Boolean(src.autoPairMarkdown) : true;
  out.autoConvertHtml = src?.autoConvertHtml !== undefined ? Boolean(src.autoConvertHtml) : true;
  out.vimMode = Boolean(src?.vimMode);

  const detectAll = src?.detectAllFileExtensions ?? src?.detectAllFileTypes ?? false;
  out.detectAllFileExtensions = Boolean(detectAll);
  out.detectAllFileTypes = Boolean(detectAll);

  const rawTrash = String(src?.trashOption ?? (src?.deletedFilesDestination === 'trash' ? 'local' : src?.deletedFilesDestination === 'permanent' ? 'none' : 'system'));
  out.trashOption = (['system', 'local', 'none'].includes(rawTrash) ? rawTrash : 'system') as TrashOption;
  out.deletedFilesDestination = out.trashOption === 'local' ? 'trash' : out.trashOption === 'none' ? 'permanent' : 'system';

  const rawAtt = String(src?.deleteAttachmentsWithFile ?? '');
  out.deleteAttachmentsWithFile = (['ask', 'always', 'never'].includes(rawAtt) ? rawAtt : 'never') as DeleteAttachmentsWithFile;
  const rawConfig = typeof src?.configFolderOverride === 'string' ? src.configFolderOverride.trim() : '';
  out.configFolderOverride = rawConfig ? (rawConfig.startsWith('.') ? rawConfig : `.${rawConfig}`) : '';
  out.allowUriCallbacks = Boolean(src?.allowUriCallbacks);

  if (!['root', 'current', 'folder'].includes(out.canvasNewFileLocation)) {
    out.canvasNewFileLocation = 'root';
  }
  out.canvasDefaultFolder = typeof src?.canvasDefaultFolder === 'string' ? src.canvasDefaultFolder : '';
  if (!['pan', 'zoom'].includes(out.canvasWheelBehavior)) {
    out.canvasWheelBehavior = 'zoom';
  }
  if (!['menu', 'select'].includes(out.canvasCtrlDragBehavior)) {
    out.canvasCtrlDragBehavior = 'menu';
  }
  if (!['always', 'hover', 'never'].includes(out.canvasCardLabel)) {
    out.canvasCardLabel = 'always';
  }
  out.canvasSnapToGrid = src?.canvasSnapToGrid !== undefined ? Boolean(src.canvasSnapToGrid) : true;
  out.canvasSnapToObjects = src?.canvasSnapToObjects !== undefined ? Boolean(src.canvasSnapToObjects) : true;
  if (typeof src?.canvasZoomThreshold === 'number' && Number.isFinite(src.canvasZoomThreshold)) {
    // Migrar valores decimales antiguos (<= 1, ej. 0.5) al porcentaje por defecto 100%
    if (src.canvasZoomThreshold <= 1) {
      out.canvasZoomThreshold = 100;
    } else {
      out.canvasZoomThreshold = Math.min(100, Math.max(10, Math.round(src.canvasZoomThreshold)));
    }
  } else {
    out.canvasZoomThreshold = 100;
  }

  delete (out as unknown as Record<string, unknown>).noteComposerTextAfterExtraction;
  if (!['link', 'embed', 'nothing'].includes(out.noteComposerAfterExtract)) {
    out.noteComposerAfterExtract = 'link';
  }
  out.noteComposerTemplatePath =
    typeof src?.noteComposerTemplatePath === 'string' ? src.noteComposerTemplatePath.trim() : '';
  out.noteComposerConfirmMerge =
    src?.noteComposerConfirmMerge !== undefined ? Boolean(src.noteComposerConfirmMerge) : true;

  const rawBacklinkInDoc = src?.backlinkInDocument ?? src?.backlinksInDocument;
  out.backlinkInDocument = rawBacklinkInDoc !== undefined ? Boolean(rawBacklinkInDoc) : DEFAULT_SETTINGS.backlinkInDocument;
  out.backlinksInDocument = out.backlinkInDocument;

  out.dailyNotesFormat =
    typeof src?.dailyNotesFormat === 'string'
      ? src.dailyNotesFormat
      : DEFAULT_SETTINGS.dailyNotesFormat;
  out.dailyNotesFolder =
    typeof src?.dailyNotesFolder === 'string' ? src.dailyNotesFolder.trim() : '';
  out.dailyNotesTemplatePath =
    typeof src?.dailyNotesTemplatePath === 'string' ? src.dailyNotesTemplatePath.trim() : '';
  out.dailyNotesOpenOnStartup = Boolean(src?.dailyNotesOpenOnStartup);

  out.pinnedCommands = Array.isArray(src?.pinnedCommands)
    ? Array.from(
        new Set(
          src.pinnedCommands
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .map((id) => id.trim())
        )
      )
    : [];

  const rawRecoveryInterval = src?.fileRecoveryInterval ?? src?.fileRecoveryIntervalMinutes;
  out.fileRecoveryInterval =
    typeof rawRecoveryInterval === 'number' && Number.isFinite(rawRecoveryInterval)
      ? Math.min(1440, Math.max(1, Math.round(rawRecoveryInterval)))
      : DEFAULT_SETTINGS.fileRecoveryInterval;
  out.fileRecoveryIntervalMinutes = out.fileRecoveryInterval;

  const rawRecoveryHistory = src?.fileRecoveryHistoryLength ?? src?.fileRecoveryHistoryDays;
  out.fileRecoveryHistoryLength =
    typeof rawRecoveryHistory === 'number' && Number.isFinite(rawRecoveryHistory)
      ? Math.min(3650, Math.max(1, Math.round(rawRecoveryHistory)))
      : DEFAULT_SETTINGS.fileRecoveryHistoryLength;
  out.fileRecoveryHistoryDays = out.fileRecoveryHistoryLength;

  out.quickSwitcherShowExistingOnly =
    src?.quickSwitcherShowExistingOnly !== undefined
      ? Boolean(src.quickSwitcherShowExistingOnly)
      : DEFAULT_SETTINGS.quickSwitcherShowExistingOnly;
  out.quickSwitcherShowAttachments =
    src?.quickSwitcherShowAttachments !== undefined
      ? Boolean(src.quickSwitcherShowAttachments)
      : DEFAULT_SETTINGS.quickSwitcherShowAttachments;

  out.pagePreviewRequireCtrl = normalizePagePreviewConfig(src?.pagePreviewRequireCtrl);

  return out;
}

function readLocalSettings(): UranoSettings {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    const merged = mergeSettings(parsed);
    merged.spellcheck = parsed?.spellcheck ?? true;
    // Legacy key written by the "Update links" modal before the settings store existed
    const legacyLinks = localStorage.getItem(LINKS_PREF_KEY);
    if (!raw && (legacyLinks === 'always' || legacyLinks === 'never' || legacyLinks === 'prompt')) {
      merged.alwaysUpdateLinks = legacyLinks === 'always';
    }
    return merged;
  } catch {
    const fallback = mergeSettings(null);
    fallback.spellcheck = true;
    return fallback;
  }
}

function writeLocalSettings(settings: UranoSettings): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(settings));
    localStorage.setItem(LINKS_PREF_KEY, String(settings.alwaysUpdateLinks));
  } catch {
    // localStorage unavailable
  }
}

let vaultWriteTimer: ReturnType<typeof setTimeout> | null = null;
let pendingVaultWrite: { vaultPath: string; settings: UranoSettings } | null = null;

async function writeVaultSettings(vaultPath: string, settings: UranoSettings): Promise<void> {
  const configDir = getConfigFolder(settings);
  const folderPath = `${vaultPath.replace(/[\\/]+$/, '')}/${configDir}`;
  const filePath = `${folderPath}/settings.json`;
  await invoke('create_folder', { folderPath }).catch(() => {});
  await invoke('write_file', { filePath, content: JSON.stringify(settings, null, 2) }).catch((err) => {
    console.warn(`[Urano] No se pudo guardar ${configDir}/settings.json:`, err);
  });
}

function scheduleVaultWrite(vaultPath: string | null, settings: UranoSettings): void {
  if (!vaultPath) return;
  if (vaultWriteTimer) clearTimeout(vaultWriteTimer);
  pendingVaultWrite = { vaultPath, settings };
  vaultWriteTimer = setTimeout(() => {
    void flushSettingsVaultWrite();
  }, 300);
}

/** Writes any debounced `.urano/settings.json` change right away (before relaunch or exit). */
export async function flushSettingsVaultWrite(): Promise<void> {
  if (vaultWriteTimer) {
    clearTimeout(vaultWriteTimer);
    vaultWriteTimer = null;
  }
  const pending = pendingVaultWrite;
  pendingVaultWrite = null;
  if (pending) await writeVaultSettings(pending.vaultPath, pending.settings);
}

const SNAPSHOTS_STORAGE_KEY = 'urano_file_recovery_snapshots';

function normalizeVaultSnapshotRoot(vaultPath?: string | null): string {
  return (vaultPath || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase();
}

function getSnapshotsStorageKey(vaultPath?: string | null): string {
  const key = normalizeVaultSnapshotRoot(vaultPath);
  return key ? `${SNAPSHOTS_STORAGE_KEY}:${key}` : SNAPSHOTS_STORAGE_KEY;
}

export function isSnapshotInVault(snapPath: string, vaultPath?: string | null): boolean {
  const root = normalizeVaultSnapshotRoot(vaultPath);
  if (!root) return true;
  const normSnap = (snapPath || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .toLowerCase();
  return normSnap.startsWith(`${root}/`);
}

function sanitizeSnapshotList(raw: unknown, vaultPath?: string | null): FileSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const valid: FileSnapshot[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<FileSnapshot>;
    if (
      typeof rec.id === 'string' &&
      typeof rec.path === 'string' &&
      rec.path.trim().length > 0 &&
      typeof rec.content === 'string' &&
      typeof rec.timestamp === 'number' &&
      Number.isFinite(rec.timestamp)
    ) {
      const normalizedPath = rec.path.replace(/\\/g, '/');
      if (!isSnapshotInVault(normalizedPath, vaultPath)) continue;
      valid.push({
        id: rec.id,
        path: normalizedPath,
        content: rec.content,
        timestamp: rec.timestamp,
      });
    }
  }
  return valid;
}

function pruneExpiredSnapshots(snapshots: FileSnapshot[], historyDays: number): FileSnapshot[] {
  const days = Math.max(1, Number.isFinite(historyDays) ? historyDays : 7);
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  return snapshots.filter((s) => s.timestamp >= cutoff);
}

function readLocalSnapshots(historyDays: number, vaultPath?: string | null): FileSnapshot[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const key = getSnapshotsStorageKey(vaultPath);
    const raw =
      localStorage.getItem(key) ??
      (vaultPath ? localStorage.getItem(SNAPSHOTS_STORAGE_KEY) : null);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return pruneExpiredSnapshots(sanitizeSnapshotList(parsed, vaultPath), historyDays);
  } catch {
    return [];
  }
}

function writeLocalSnapshots(snapshots: FileSnapshot[], vaultPath?: string | null): void {
  if (typeof localStorage === 'undefined') return;
  const scoped = vaultPath
    ? snapshots.filter((s) => isSnapshotInVault(s.path, vaultPath))
    : snapshots;
  const key = getSnapshotsStorageKey(vaultPath);
  try {
    localStorage.setItem(key, JSON.stringify(scoped));
  } catch {
    // Retry with most recent subset if storage quota is tight
    try {
      const recent = scoped.slice(-100);
      localStorage.setItem(key, JSON.stringify(recent));
    } catch {
      // localStorage unavailable
    }
  }
}

let snapshotsVaultWriteTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSnapshotsVaultWrite(
  vaultPath: string | null,
  settings: UranoSettings,
  snapshots: FileSnapshot[]
): void {
  if (!vaultPath) return;
  if (snapshotsVaultWriteTimer) clearTimeout(snapshotsVaultWriteTimer);
  const scoped = snapshots.filter((s) => isSnapshotInVault(s.path, vaultPath));
  snapshotsVaultWriteTimer = setTimeout(() => {
    snapshotsVaultWriteTimer = null;
    const configDir = getConfigFolder(settings);
    const folderPath = `${vaultPath.replace(/[\\/]+$/, '')}/${configDir}`;
    const filePath = `${folderPath}/file-recovery.json`;
    invoke('create_folder', { folderPath }).catch(() => {});
    invoke('write_file', { filePath, content: JSON.stringify(scoped) }).catch((err) => {
      console.warn(`[Urano] No se pudo guardar ${configDir}/file-recovery.json:`, err);
    });
  }, 300);
}

export interface SettingsStoreState {
  settings: UranoSettings;
  /** Vault whose `.urano/settings.json` is the source of truth right now. */
  vaultPath: string | null;
  isOpen: boolean;
  activeTabId: string;
  /** Milliseconds from navigation start until the workspace mounted. */
  startupMs: number | null;
  /** Atajo al idioma activo */
  language: string;
  /** Atajo a si el corrector ortográfico está activo */
  spellcheck: boolean;

  openSettings: (tabId?: string) => void;
  closeSettings: () => void;
  toggleSettings: () => void;
  setActiveTab: (tabId: string) => void;
  hotkeySearchQuery: string;
  setHotkeySearchQuery: (query: string) => void;
  openHotkeysForPlugin: (query: string) => void;

  setSetting: <K extends keyof UranoSettings>(key: K, value: UranoSettings[K]) => void;
  setCorePluginEnabled: (id: CorePluginId, enabled: boolean) => void;
  toggleCorePlugin: (id: CorePluginId) => void;
  resetSetting: <K extends keyof UranoSettings>(key: K) => void;

  addWordToDictionary: (word: string) => Promise<void>;
  removeWordFromDictionary: (word: string) => Promise<void>;

  setHotkey: (commandId: string, hotkeys: string[]) => void;
  removeHotkey: (commandId: string, hotkey?: string) => void;
  resetHotkey: (commandId: string) => void;
  restoreAllHotkeys: () => void;

  pinCommand: (commandId: string) => void;
  unpinCommand: (commandId: string) => void;
  movePinnedCommand: (fromIndex: number, toIndex: number) => void;
  setPagePreviewRequireCtrl: (contextKey: PagePreviewContextKey, value: boolean) => void;

  fileSnapshots: FileSnapshot[];
  recordSnapshot: (path: string, content: string, force?: boolean) => void;
  clearAllSnapshots: () => void;

  loadFromVault: (vaultPath: string) => Promise<void>;
  markStartupComplete: () => void;
}

const initialSettings = readLocalSettings();
if (typeof window !== 'undefined') {
  applyBaseTheme(initialSettings.theme);
  if (initialSettings.translucentWindow) {
    document.body.classList.add('is-translucent');
  }
  const isFrameless = initialSettings.windowFrameStyle !== 'native';
  document.body.classList.toggle('is-frameless', isFrameless);
  document.body.classList.toggle('is-hidden-frameless', initialSettings.windowFrameStyle === 'hidden');
  const zoomFactor = (initialSettings.zoomLevel || 100) / 100;
  (document.documentElement.style as CSSStyleDeclaration & { zoom?: string }).zoom =
    initialSettings.zoomLevel === 100 ? '' : String(zoomFactor);
  document.body.style.zoom = '';
  document.documentElement.style.setProperty('--editor-tab-size', String(initialSettings.tabSize || 4));
}

export const useSettingsStore = create<SettingsStoreState>((set, get) => ({
  settings: initialSettings,
  language: initialSettings.language,
  spellcheck: initialSettings.spellcheck,
  vaultPath: null,
  isOpen: false,
  activeTabId: 'general',
  startupMs: (() => {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
    const isStandalone =
      new URLSearchParams(window.location.search).get('window') === 'settings' ||
      window.location.hash.includes('window=settings');
    if (!isStandalone) return null;
    const raw = Number(localStorage.getItem(STARTUP_MS_STORAGE_KEY));
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  })(),
  hotkeySearchQuery: '',
  fileSnapshots: readLocalSnapshots(
    initialSettings.fileRecoveryHistoryLength,
    typeof localStorage !== 'undefined' ? localStorage.getItem('urano_last_vault') : null
  ),

  openSettings: (tabId) => {
    const { settings } = get();
    const isStandaloneWindow =
      typeof window !== 'undefined' &&
      (new URLSearchParams(window.location.search).get('window') === 'settings' ||
        window.location.hash.includes('window=settings'));

    if (settings.openSettingsInNewWindow && !isStandaloneWindow) {
      const vPath =
        get().vaultPath ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('urano_last_vault') : null);
      const vaultName = vPath ? vPath.split(/[\\/]/).pop() || 'Urano' : 'Urano';
      invoke('open_settings_window', {
        tabId: tabId ?? null,
        vaultName,
        frameStyle: settings.windowFrameStyle,
      }).catch((err) => {
        console.warn('[Urano] No se pudo abrir ventana de ajustes, usando modal integrado:', err);
        set((state) => ({ isOpen: true, activeTabId: tabId ?? state.activeTabId }));
      });
      return;
    }
    set((state) => ({ isOpen: true, activeTabId: tabId ?? state.activeTabId }));
  },
  closeSettings: () => set({ isOpen: false }),
  toggleSettings: () => {
    const { isOpen, settings, openSettings, closeSettings } = get();
    if (settings.openSettingsInNewWindow) {
      openSettings();
      return;
    }
    if (isOpen) {
      closeSettings();
    } else {
      openSettings();
    }
  },
  setActiveTab: (tabId) =>
    set((state) => ({
      activeTabId: tabId,
      hotkeySearchQuery: tabId === 'hotkeys' ? state.hotkeySearchQuery : '',
    })),
  setHotkeySearchQuery: (query) => set({ hotkeySearchQuery: query }),
  openHotkeysForPlugin: (query) =>
    set({
      isOpen: true,
      activeTabId: 'hotkeys',
      hotkeySearchQuery: query,
    }),

  setSetting: (key, value) => {
    const next = { ...get().settings, [key]: value };
    if (key === 'detectAllFileExtensions') {
      next.detectAllFileTypes = Boolean(value);
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('urano:refresh-tree'));
    }
    if (key === 'detectAllFileTypes') {
      next.detectAllFileExtensions = Boolean(value);
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('urano:refresh-tree'));
    }
    if (key === 'trashOption') {
      next.deletedFilesDestination = value === 'local' ? 'trash' : value === 'none' ? 'permanent' : 'system';
    }
    if (key === 'deletedFilesDestination') {
      next.trashOption = value === 'trash' ? 'local' : value === 'permanent' ? 'none' : 'system';
    }
    if (key === 'showIndentationGuides') {
      next.indentGuides = Boolean(value);
    } else if (key === 'indentGuides') {
      next.showIndentationGuides = Boolean(value);
    }
    if (key === 'smartIndentLists') {
      next.smartIndent = Boolean(value);
    } else if (key === 'smartIndent') {
      next.smartIndentLists = Boolean(value);
    }
    if (key === 'indentUsingTabs') {
      next.useTabs = Boolean(value);
    } else if (key === 'useTabs') {
      next.indentUsingTabs = Boolean(value);
    }
    if (key === 'backlinkInDocument') {
      next.backlinksInDocument = Boolean(value);
    } else if (key === 'backlinksInDocument') {
      next.backlinkInDocument = Boolean(value);
    }
    if (key === 'tabSize') {
      next.tabSize = Math.min(8, Math.max(2, Math.round(Number(value) || 4)));
      if (typeof document !== 'undefined') {
        document.documentElement.style.setProperty('--editor-tab-size', String(next.tabSize));
      }
    }
    if (key === 'fileRecoveryInterval' || key === 'fileRecoveryIntervalMinutes') {
      const clamped = Math.min(1440, Math.max(1, Math.round(Number(value) || 5)));
      next.fileRecoveryInterval = clamped;
      next.fileRecoveryIntervalMinutes = clamped;
    }
    if (key === 'fileRecoveryHistoryLength' || key === 'fileRecoveryHistoryDays') {
      const clamped = Math.min(3650, Math.max(1, Math.round(Number(value) || 7)));
      next.fileRecoveryHistoryLength = clamped;
      next.fileRecoveryHistoryDays = clamped;
      const pruned = pruneExpiredSnapshots(get().fileSnapshots, clamped);
      if (pruned.length !== get().fileSnapshots.length) {
        writeLocalSnapshots(pruned);
        scheduleSnapshotsVaultWrite(get().vaultPath, next, pruned);
        set({ fileSnapshots: pruned });
      }
    }

    writeLocalSettings(next);
    scheduleVaultWrite(get().vaultPath, next);
    set({ settings: next, language: next.language, spellcheck: next.spellcheck });

    if (key === 'theme') {
      applyBaseTheme(value as ThemeMode);
    }

    if (key === 'translucentWindow' && typeof document !== 'undefined') {
      document.body.classList.toggle('is-translucent', Boolean(value));
    }

    if (key === 'zoomLevel' && typeof document !== 'undefined') {
      const zoomFactor = (Number(value) || 100) / 100;
      (document.documentElement.style as CSSStyleDeclaration & { zoom?: string }).zoom =
        value === 100 ? '' : String(zoomFactor);
      document.body.style.zoom = '';
    }

    if (key === 'windowFrameStyle') {
      const isNative = value === 'native';
      invoke('set_window_decorations', { decorations: isNative }).catch(() => {
        import('@tauri-apps/api/window')
          .then(({ getCurrentWindow }) => {
            getCurrentWindow().setDecorations(isNative).catch(() => {});
          })
          .catch(() => {});
      });
      if (typeof document !== 'undefined') {
        document.body.classList.toggle('is-frameless', !isNative);
        document.body.classList.toggle('is-hidden-frameless', value === 'hidden');
      }
    }

    if (key === 'language' || key === 'spellcheck') {
      invoke('set_spellcheck_language', {
        lang: next.language,
        enabled: next.spellcheck,
      }).catch(() => {});
    }

    if (key === 'hardwareAcceleration') {
      invoke('set_hardware_acceleration', { enabled: Boolean(value) }).catch(() => {});
    }
  },

  setCorePluginEnabled: (id, enabled) => {
    const current = get().settings;
    const next = { ...current, corePlugins: { ...current.corePlugins, [id]: enabled } };
    writeLocalSettings(next);
    scheduleVaultWrite(get().vaultPath, next);
    set({ settings: next, language: next.language, spellcheck: next.spellcheck });
  },

  toggleCorePlugin: (id) => {
    const current = get().settings;
    const nextEnabled = !current.corePlugins[id];
    const next = { ...current, corePlugins: { ...current.corePlugins, [id]: nextEnabled } };
    writeLocalSettings(next);
    scheduleVaultWrite(get().vaultPath, next);
    set({ settings: next, language: next.language, spellcheck: next.spellcheck });
  },

  resetSetting: (key) => {
    get().setSetting(key, DEFAULT_SETTINGS[key]);
  },

  addWordToDictionary: async (word: string) => {
    const cleanWord = word.trim();
    if (!cleanWord) return;
    const current = get().settings;
    const words = current.customDictionary || [];
    if (words.some((w) => w.toLowerCase() === cleanWord.toLowerCase())) return;

    const nextWords = [...words, cleanWord];
    const nextSettings = { ...current, customDictionary: nextWords };
    writeLocalSettings(nextSettings);
    scheduleVaultWrite(get().vaultPath, nextSettings);
    set({ settings: nextSettings });

    const vaultPath = get().vaultPath;
    if (vaultPath) {
      const configDir = getConfigFolder(get().settings);
      const folderPath = `${vaultPath.replace(/[\\/]+$/, '')}/${configDir}`;
      const dictFilePath = `${folderPath}/dictionary.txt`;
      invoke('create_folder', { folderPath }).catch(() => {});
      invoke('write_file', { filePath: dictFilePath, content: nextWords.join('\n') + '\n' }).catch((err) => {
        console.warn(`[Urano] No se pudo guardar ${configDir}/dictionary.txt:`, err);
      });
    }
  },

  removeWordFromDictionary: async (word: string) => {
    const cleanWord = word.trim().toLowerCase();
    const current = get().settings;
    const words = (current.customDictionary || []).filter((w) => w.toLowerCase() !== cleanWord);
    const nextSettings = { ...current, customDictionary: words };
    writeLocalSettings(nextSettings);
    scheduleVaultWrite(get().vaultPath, nextSettings);
    set({ settings: nextSettings });

    const vaultPath = get().vaultPath;
    if (vaultPath) {
      const configDir = getConfigFolder(get().settings);
      const folderPath = `${vaultPath.replace(/[\\/]+$/, '')}/${configDir}`;
      const dictFilePath = `${folderPath}/dictionary.txt`;
      invoke('create_folder', { folderPath }).catch(() => {});
      invoke('write_file', { filePath: dictFilePath, content: words.join('\n') + (words.length ? '\n' : '') }).catch(() => {});
    }
  },

  setHotkey: (commandId, hotkeys) => {
    const current = get().settings;
    const nextHotkeys = { ...(current.hotkeys || {}), [commandId]: hotkeys };
    const next = { ...current, hotkeys: nextHotkeys };
    writeLocalSettings(next);
    scheduleVaultWrite(get().vaultPath, next);
    set({ settings: next, language: next.language, spellcheck: next.spellcheck });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('urano:hotkeys-updated', { detail: nextHotkeys }));
    }
  },

  removeHotkey: (commandId, hotkey) => {
    const current = get().settings;
    const existing = current.hotkeys?.[commandId] ?? [];
    const updated = hotkey ? existing.filter((h) => h !== hotkey) : [];
    const nextHotkeys = { ...(current.hotkeys || {}), [commandId]: updated };
    const next = { ...current, hotkeys: nextHotkeys };
    writeLocalSettings(next);
    scheduleVaultWrite(get().vaultPath, next);
    set({ settings: next, language: next.language, spellcheck: next.spellcheck });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('urano:hotkeys-updated', { detail: nextHotkeys }));
    }
  },

  resetHotkey: (commandId) => {
    const current = get().settings;
    const nextHotkeys = { ...(current.hotkeys || {}) };
    delete nextHotkeys[commandId];
    const next = { ...current, hotkeys: nextHotkeys };
    writeLocalSettings(next);
    scheduleVaultWrite(get().vaultPath, next);
    set({ settings: next, language: next.language, spellcheck: next.spellcheck });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('urano:hotkeys-updated', { detail: nextHotkeys }));
    }
  },

  restoreAllHotkeys: () => {
    const current = get().settings;
    const next = { ...current, hotkeys: {} };
    writeLocalSettings(next);
    scheduleVaultWrite(get().vaultPath, next);
    set({ settings: next, language: next.language, spellcheck: next.spellcheck });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('urano:hotkeys-updated', { detail: {} }));
    }
  },

  pinCommand: (commandId) => {
    const cleanId = commandId.trim();
    if (!cleanId) return;
    const current = get().settings;
    const existing = current.pinnedCommands || [];
    if (existing.includes(cleanId)) return;
    const next = { ...current, pinnedCommands: [...existing, cleanId] };
    writeLocalSettings(next);
    scheduleVaultWrite(get().vaultPath, next);
    set({ settings: next, language: next.language, spellcheck: next.spellcheck });
  },

  unpinCommand: (commandId) => {
    const current = get().settings;
    const existing = current.pinnedCommands || [];
    if (!existing.includes(commandId)) return;
    const next = {
      ...current,
      pinnedCommands: existing.filter((id) => id !== commandId),
    };
    writeLocalSettings(next);
    scheduleVaultWrite(get().vaultPath, next);
    set({ settings: next, language: next.language, spellcheck: next.spellcheck });
  },

  movePinnedCommand: (fromIndex, toIndex) => {
    const current = get().settings;
    const existing = [...(current.pinnedCommands || [])];
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= existing.length ||
      toIndex >= existing.length
    ) {
      return;
    }
    const [moved] = existing.splice(fromIndex, 1);
    existing.splice(toIndex, 0, moved);
    const next = { ...current, pinnedCommands: existing };
    writeLocalSettings(next);
    scheduleVaultWrite(get().vaultPath, next);
    set({ settings: next, language: next.language, spellcheck: next.spellcheck });
  },

  setPagePreviewRequireCtrl: (contextKey, value) => {
    const current = get().settings;
    const normalized = normalizePagePreviewConfig(current.pagePreviewRequireCtrl);
    if (normalized[contextKey] === value) return;
    const next: UranoSettings = {
      ...current,
      pagePreviewRequireCtrl: {
        ...normalized,
        [contextKey]: value,
      },
    };
    writeLocalSettings(next);
    scheduleVaultWrite(get().vaultPath, next);
    set({ settings: next, language: next.language, spellcheck: next.spellcheck });
  },

  recordSnapshot: (path, content, force = false) => {
    const cleanPath = (path || '').trim().replace(/\\/g, '/');
    if (!cleanPath) return;
    const { settings, fileSnapshots, vaultPath } = get();
    if (!settings.corePlugins['file-recovery']) return;
    const effectiveVault =
      vaultPath ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('urano_last_vault') : null);
    if (effectiveVault && !isSnapshotInVault(cleanPath, effectiveVault)) return;

    const historyDays = settings.fileRecoveryHistoryLength || settings.fileRecoveryHistoryDays || 7;
    const pruned = pruneExpiredSnapshots(fileSnapshots, historyDays).filter((s) =>
      isSnapshotInVault(s.path, effectiveVault)
    );

    let latest: FileSnapshot | null = null;
    for (const snap of pruned) {
      if (snap.path.toLowerCase() === cleanPath.toLowerCase()) {
        if (!latest || snap.timestamp > latest.timestamp) {
          latest = snap;
        }
      }
    }

    const now = Date.now();
    const intervalMinutes = settings.fileRecoveryInterval || settings.fileRecoveryIntervalMinutes || 5;
    const intervalMs = Math.max(1, intervalMinutes) * 60 * 1000;

    if (latest) {
      if (latest.content === content) return;
      if (!force && now - latest.timestamp < intervalMs) return;
    }

    const newSnapshot: FileSnapshot = {
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      path: cleanPath,
      content,
      timestamp: now,
    };

    const nextSnapshots = [...pruned, newSnapshot];
    writeLocalSnapshots(nextSnapshots, effectiveVault);
    scheduleSnapshotsVaultWrite(effectiveVault, settings, nextSnapshots);
    set({ fileSnapshots: nextSnapshots });
  },

  clearAllSnapshots: () => {
    const { vaultPath, settings } = get();
    const effectiveVault =
      vaultPath ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('urano_last_vault') : null);
    writeLocalSnapshots([], effectiveVault);
    scheduleSnapshotsVaultWrite(effectiveVault, settings, []);
    set({ fileSnapshots: [] });
  },

  loadFromVault: async (vaultPath) => {
    const configDir = getConfigFolder(get().settings);
    const filePath = `${vaultPath.replace(/[\\/]+$/, '')}/${configDir}/settings.json`;
    const dictFilePath = `${vaultPath.replace(/[\\/]+$/, '')}/${configDir}/dictionary.txt`;
    let dictWords: string[] = [];
    try {
      const dictRaw = await invoke<string>('read_file', { filePath: dictFilePath });
      dictWords = dictRaw
        .split('\n')
        .map((w) => w.trim())
        .filter((w) => w.length > 0 && !w.startsWith('#'));
    } catch {
      // dictionary.txt not yet created
    }

    let loadedSettings = get().settings;
    try {
      let raw = '';
      try {
        raw = await invoke<string>('read_file', { filePath });
      } catch (e) {
        if (configDir !== '.urano') {
          raw = await invoke<string>('read_file', { filePath: `${vaultPath.replace(/[\\/]+$/, '')}/.urano/settings.json` });
        } else {
          throw e;
        }
      }
      const parsed = JSON.parse(raw);
      const merged = mergeSettings(parsed);
      merged.spellcheck = parsed?.spellcheck ?? true;
      if (dictWords.length > 0) {
        merged.customDictionary = Array.from(new Set([...merged.customDictionary, ...dictWords]));
      }
      loadedSettings = merged;
      writeLocalSettings(merged);
      applyBaseTheme(merged.theme);
      set({ settings: merged, language: merged.language, spellcheck: merged.spellcheck, vaultPath });
      invoke('set_spellcheck_language', {
        lang: merged.language,
        enabled: merged.spellcheck,
      }).catch(() => {});
      invoke('set_hardware_acceleration', {
        enabled: Boolean(merged.hardwareAcceleration),
      }).catch(() => {});
    } catch {
      // No settings file yet: seed the vault with the current (localStorage) settings
      const current = get().settings;
      if (dictWords.length > 0) {
        current.customDictionary = Array.from(new Set([...current.customDictionary, ...dictWords]));
      }
      loadedSettings = current;
      set({ vaultPath });
      scheduleVaultWrite(vaultPath, current);
      invoke('set_spellcheck_language', {
        lang: current.language,
        enabled: current.spellcheck,
      }).catch(() => {});
    }

    // Load and merge persisted file recovery snapshots scoped strictly to this vault
    const effectiveConfigDir = getConfigFolder(loadedSettings);
    const recoveryFilePath = `${vaultPath.replace(/[\\/]+$/, '')}/${effectiveConfigDir}/file-recovery.json`;
    const historyDays =
      loadedSettings.fileRecoveryHistoryLength || loadedSettings.fileRecoveryHistoryDays || 7;
    const localSnaps = readLocalSnapshots(historyDays, vaultPath);
    try {
      const recoveryRaw = await invoke<string>('read_file', { filePath: recoveryFilePath });
      const vaultSnaps = sanitizeSnapshotList(JSON.parse(recoveryRaw), vaultPath);
      const byId = new Map<string, FileSnapshot>();
      for (const s of localSnaps) byId.set(s.id, s);
      for (const s of vaultSnaps) byId.set(s.id, s);
      const combined = pruneExpiredSnapshots(Array.from(byId.values()), historyDays).sort(
        (a, b) => a.timestamp - b.timestamp
      );
      writeLocalSnapshots(combined, vaultPath);
      set({ fileSnapshots: combined });
    } catch {
      writeLocalSnapshots(localSnaps, vaultPath);
      set({ fileSnapshots: localSnaps });
    }
  },

  markStartupComplete: () => {
    if (get().startupMs !== null) return;
    const measured = Math.round(performance.now());
    set({ startupMs: measured });
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(STARTUP_MS_STORAGE_KEY, String(measured));
      } catch {
        // localStorage unavailable
      }
    }
  },
}));

// Cross-window reactivity: sync settings and snapshots when modified in another window
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === LOCAL_STORAGE_KEY && event.newValue) {
      try {
        const parsed = JSON.parse(event.newValue);
        const merged = mergeSettings(parsed);
        useSettingsStore.setState({
          settings: merged,
          language: merged.language,
          spellcheck: merged.spellcheck,
        });
        if (merged.theme) {
          applyBaseTheme(merged.theme);
        }
        if (typeof document !== 'undefined') {
          document.body.classList.toggle('is-translucent', Boolean(merged.translucentWindow));
          const isFrameless = merged.windowFrameStyle !== 'native';
          document.body.classList.toggle('is-frameless', isFrameless);
          document.body.classList.toggle('is-hidden-frameless', merged.windowFrameStyle === 'hidden');
          const zoomFactor = (Number(merged.zoomLevel) || 100) / 100;
          (document.documentElement.style as CSSStyleDeclaration & { zoom?: string }).zoom =
            merged.zoomLevel === 100 ? '' : String(zoomFactor);
          document.body.style.zoom = '';
        }
      } catch (err) {
        console.error('Error syncing settings from storage event:', err);
      }
    } else if (event.key === STARTUP_MS_STORAGE_KEY && event.newValue) {
      const raw = Number(event.newValue);
      if (Number.isFinite(raw) && raw > 0) {
        useSettingsStore.setState({ startupMs: raw });
      }
    } else if (
      event.key === getSnapshotsStorageKey(useSettingsStore.getState().vaultPath)
    ) {
      try {
        const activeVaultPath = useSettingsStore.getState().vaultPath;
        const historyDays =
          useSettingsStore.getState().settings.fileRecoveryHistoryLength || 7;
        const nextSnaps = event.newValue
          ? pruneExpiredSnapshots(
              sanitizeSnapshotList(JSON.parse(event.newValue), activeVaultPath),
              historyDays
            )
          : [];
        useSettingsStore.setState({ fileSnapshots: nextSnaps });
      } catch {
        // Ignore malformed snapshot storage event
      }
    }
  });
}

/* ------------------------------------------------------------------ *
 * Helpers used outside React (editor extensions, services)
 * ------------------------------------------------------------------ */

export function getSettings(): UranoSettings {
  return useSettingsStore.getState().settings;
}

/**
 * Resolves the directory where newly created notes should be placed,
 * following Settings → Files and links → "Default location for new notes".
 */
export function resolveNewFileDir(vaultPath: string, activeFile: string | null): string {
  const sep = vaultPath.includes('\\') ? '\\' : '/';
  const cleanVault = vaultPath.replace(/[\\/]+$/, '');
  const { newFileLocation, newFileFolderPath } = getSettings();

  if (newFileLocation === 'current' && activeFile) {
    const normalized = activeFile.replace(/\\/g, '/');
    const idx = normalized.lastIndexOf('/');
    return idx > 0 ? activeFile.slice(0, idx) : cleanVault;
  }
  if (newFileLocation === 'folder') {
    const folder = (newFileFolderPath || '').trim().replace(/^[\\/]+|[\\/]+$/g, '');
    return folder ? `${cleanVault}${sep}${folder.replace(/\//g, sep)}` : cleanVault;
  }
  return cleanVault;
}

/**
 * Resolves the directory where newly created canvas files should be placed,
 * following Settings → Canvas → "Default location for new canvas files".
 */
export function resolveNewCanvasDir(vaultPath: string, activeFile: string | null): string {
  const sep = vaultPath.includes('\\') ? '\\' : '/';
  const cleanVault = vaultPath.replace(/[\\/]+$/, '');
  const { canvasNewFileLocation, canvasDefaultFolder } = getSettings();

  if (canvasNewFileLocation === 'current' && activeFile) {
    const normalized = activeFile.replace(/\\/g, '/');
    const idx = normalized.lastIndexOf('/');
    return idx > 0 ? normalized.slice(0, idx).replace(/\//g, sep) : cleanVault;
  }
  if (canvasNewFileLocation === 'folder') {
    const folder = (canvasDefaultFolder || '').trim().replace(/^[\\/]+|[\\/]+$/g, '');
    return folder ? `${cleanVault}${sep}${folder.replace(/[\\/]/g, sep)}` : cleanVault;
  }
  return cleanVault;
}

/**
 * Directory where a new attachment (pasted/dropped image) should be written,
 * following the "Default location for new attachments" setting.
 */
export function resolveAttachmentDir(vaultPath: string, activeFile: string | null): string {
  const sep = vaultPath.includes('\\') ? '\\' : '/';
  const cleanVault = vaultPath.replace(/[\\/]+$/, '');
  const { attachmentLocation, attachmentFolderPath, attachmentSubfolderPath } = getSettings();

  if (attachmentLocation === 'current') {
    if (activeFile) {
      const normalized = activeFile.replace(/\\/g, '/');
      const idx = normalized.lastIndexOf('/');
      return idx > 0 ? activeFile.slice(0, idx) : cleanVault;
    }
    return cleanVault;
  }
  if (attachmentLocation === 'folder') {
    const folder = (attachmentFolderPath || 'attachments').trim().replace(/^[\\/]+|[\\/]+$/g, '');
    return folder ? `${cleanVault}${sep}${folder.replace(/\//g, sep)}` : cleanVault;
  }
  if (attachmentLocation === 'subfolder') {
    let parentDir = cleanVault;
    if (activeFile) {
      const normalized = activeFile.replace(/\\/g, '/');
      const idx = normalized.lastIndexOf('/');
      if (idx > 0) parentDir = activeFile.slice(0, idx);
    }
    const sub = (attachmentSubfolderPath || 'attachments').trim().replace(/^[\\/]+|[\\/]+$/g, '');
    return sub ? `${parentDir}${sep}${sub.replace(/\//g, sep)}` : parentDir;
  }
  return cleanVault;
}

/* ------------------------------------------------------------------ *
 * i18n (Ajustes)
 * ------------------------------------------------------------------ */

/**
 * Clave de la pestaña de Ajustes sin el prefijo `settings.` (`'general.language'`).
 * Los textos viven en `src/locales/<lang>.json` bajo `settings`.
 */
export type SettingsStringKey = string;
export type Translate = (key: SettingsStringKey, vars?: TranslateParams) => string;

/** Traduce una clave de Ajustes en el idioma activo del motor i18n. */
export function translate(key: SettingsStringKey, vars?: TranslateParams): string {
  return translateKey(`settings.${key}`, vars);
}

/**
 * Hook para la pestaña de Ajustes: `t('general.language')` ≡ `t('settings.general.language')`.
 * Se re-renderiza al cambiar el idioma o al cargar un diccionario nuevo.
 */
export function useT(): Translate {
  const version = useSyncExternalStore(subscribeI18n, getI18nVersion, getI18nVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useCallback<Translate>((key, vars) => translate(key, vars), [version]);
}
