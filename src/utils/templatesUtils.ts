import { FileItem } from '../types';
import { formatDailyNoteDate } from './dailyNotesUtils';
import { normalizePath } from './pathUtils';

export interface VaultTemplateFile {
  path: string;
  displayName: string;
  basename: string;
}

export type TemplateFolderResolution =
  | { status: 'no-folder' }
  | { status: 'invalid-folder' }
  | { status: 'not-found'; folderOption: string }
  | {
      status: 'ok';
      folderNode: FileItem;
      normalizedFolder: string;
      templates: VaultTemplateFile[];
    };

export interface TemplateVariableOptions {
  title: string;
  date?: Date;
  dateFormat?: string;
  timeFormat?: string;
  locale?: string;
}

export interface TemplateEditorChangeResult {
  changes: Array<{ from: number; to: number; insert: string }>;
  nextSelectionAnchor: number;
  error?: 'invalid-properties';
}

const DEFAULT_TEMPLATE_DATE_FORMAT = 'YYYY-MM-DD';
const DEFAULT_TEMPLATE_TIME_FORMAT = 'HH:mm';
const LEADING_FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const EMPTY_FRONTMATTER_RE = /^---\r?\n---(?:\r?\n|$)/;
const TOP_LEVEL_YAML_KEY_RE = /^([A-Za-z0-9_\-. ]+):/;

/**
 * Normalizes a user-configured template folder path (`\` -> `/`, collapsed and trimmed slashes).
 */
export function normalizeTemplateFolderPath(raw: string): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/+|\/+$/g, '');
}

function findDirBySegments(items: FileItem[], segments: string[]): FileItem | null {
  let currentLevel = items;
  let found: FileItem | null = null;
  for (const segment of segments) {
    const targetLower = segment.toLowerCase();
    const match = currentLevel.find(
      (item) => item.isDir && item.name.toLowerCase() === targetLower
    );
    if (!match) return null;
    found = match;
    currentLevel = match.children || [];
  }
  return found;
}

function findDirByFullPath(items: FileItem[], targetPath: string): FileItem | null {
  const normTarget = normalizePath(targetPath).toLowerCase();
  for (const item of items) {
    if (item.isDir && normalizePath(item.path).toLowerCase() === normTarget) {
      return item;
    }
    if (item.isDir && item.children?.length) {
      const nested = findDirByFullPath(item.children, targetPath);
      if (nested) return nested;
    }
  }
  return null;
}

function collectMarkdownTemplates(
  folderNode: FileItem,
  out: VaultTemplateFile[] = []
): VaultTemplateFile[] {
  const folderNorm = normalizePath(folderNode.path);
  const walk = (nodes: FileItem[]) => {
    for (const node of nodes) {
      if (node.name.startsWith('.')) continue;
      if (node.isDir) {
        if (node.children?.length) walk(node.children);
        continue;
      }
      if (!node.name.toLowerCase().endsWith('.md')) continue;
      const nodeNorm = normalizePath(node.path);
      const rel = nodeNorm.slice(folderNorm.length).replace(/^\/+/, '');
      const displayName = rel.replace(/\.md$/i, '');
      const basename = node.name.replace(/\.md$/i, '');
      out.push({
        path: node.path,
        displayName: displayName || basename,
        basename,
      });
    }
  };
  if (folderNode.children?.length) {
    walk(folderNode.children);
  }
  out.sort((a, b) =>
    a.displayName.localeCompare(b.displayName, undefined, { numeric: true, sensitivity: 'base' })
  );
  return out;
}

/**
 * Resolves the configured template folder in `fileTree` matching Obsidian's `onInsertTemplate` guards:
 * unconfigured -> `no-folder`, vault root -> `invalid-folder`, missing -> `not-found`, else `ok`.
 */
export function resolveTemplateFolder(
  fileTree: FileItem[],
  vaultPath: string | null,
  configuredFolder: string
): TemplateFolderResolution {
  const rawTrimmed = (configuredFolder || '').trim();
  if (!rawTrimmed) {
    return { status: 'no-folder' };
  }

  const normalized = normalizeTemplateFolderPath(rawTrimmed);
  if (
    rawTrimmed === '/' ||
    rawTrimmed === '\\' ||
    rawTrimmed === '.' ||
    rawTrimmed === './' ||
    normalized === '' ||
    normalized === '.'
  ) {
    return { status: 'invalid-folder' };
  }

  const segments = normalized.split('/').filter(Boolean);
  if (segments.some((s) => s === '.' || s === '..')) {
    return { status: 'invalid-folder' };
  }

  const cleanVault = normalizePath(vaultPath || '');
  let folderNode: FileItem | null = null;
  if (cleanVault) {
    folderNode = findDirByFullPath(fileTree, `${cleanVault}/${normalized}`);
  }
  if (!folderNode) {
    folderNode = findDirBySegments(fileTree, segments);
  }

  if (!folderNode) {
    return { status: 'not-found', folderOption: rawTrimmed };
  }

  const templates = collectMarkdownTemplates(folderNode);
  return {
    status: 'ok',
    folderNode,
    normalizedFolder: normalized,
    templates,
  };
}

function isOrderedSubsequence(haystack: string, needle: string): boolean {
  let ni = 0;
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack[hi] === needle[ni]) ni++;
  }
  return ni === needle.length;
}

function scoreTemplateMatch(displayName: string, queryLower: string): number {
  const lower = displayName.toLowerCase();
  if (lower.startsWith(queryLower)) return 0;
  const segments = lower.split(/[/\s_-]+/);
  if (segments.some((seg) => seg.startsWith(queryLower))) return 1;
  if (lower.includes(queryLower)) return 2;
  if (isOrderedSubsequence(lower, queryLower)) return 3;
  return -1;
}

/**
 * Filters and ranks vault templates against the fuzzy picker query.
 */
export function filterVaultTemplates(
  templates: VaultTemplateFile[],
  query: string
): VaultTemplateFile[] {
  const q = query.trim().toLowerCase();
  if (!q) return templates;
  const scored: Array<{ item: VaultTemplateFile; score: number; index: number }> = [];
  for (let i = 0; i < templates.length; i++) {
    const score = scoreTemplateMatch(templates[i].displayName, q);
    if (score >= 0) {
      scored.push({ item: templates[i], score, index: i });
    }
  }
  scored.sort((a, b) => a.score - b.score || a.index - b.index);
  return scored.map((entry) => entry.item);
}

/**
 * Replaces Obsidian core template variables (`{{title}}`, `{{date}}`, `{{date:FMT}}`, `{{time}}`, `{{time:FMT}}`).
 */
export function resolveTemplateVariables(
  templateContent: string,
  options: TemplateVariableOptions
): string {
  if (!templateContent) return '';
  const now = options.date ?? new Date();
  const defaultDateFormat = options.dateFormat?.trim() || DEFAULT_TEMPLATE_DATE_FORMAT;
  const defaultTimeFormat = options.timeFormat?.trim() || DEFAULT_TEMPLATE_TIME_FORMAT;

  let result = templateContent.replace(/\{\{\s*title\s*\}\}/gi, () => options.title);
  result = result.replace(
    /\{\{\s*(date|time)(?::([^}]*))?\s*\}\}/gi,
    (_full, rawKind: string, rawFmt?: string) => {
      const kind = rawKind.toLowerCase();
      const fmt = rawFmt && rawFmt.trim() ? rawFmt.trim() : undefined;
      if (kind === 'date') {
        return formatDailyNoteDate(now, fmt || defaultDateFormat, options.locale);
      }
      return formatDailyNoteDate(now, fmt || defaultTimeFormat, options.locale);
    }
  );
  return result;
}

/**
 * Formats the current date using the configured Templates date format.
 */
export function formatCurrentDateForTemplate(
  dateFormat?: string,
  locale?: string,
  date?: Date
): string {
  return formatDailyNoteDate(
    date ?? new Date(),
    dateFormat?.trim() || DEFAULT_TEMPLATE_DATE_FORMAT,
    locale
  );
}

/**
 * Formats the current time using the configured Templates time format.
 */
export function formatCurrentTimeForTemplate(
  timeFormat?: string,
  locale?: string,
  date?: Date
): string {
  return formatDailyNoteDate(
    date ?? new Date(),
    timeFormat?.trim() || DEFAULT_TEMPLATE_TIME_FORMAT,
    locale
  );
}

interface ParsedFrontmatter {
  yamlBlock: string;
  body: string;
  fullMatchLength: number;
  closingDelimiterIndex: number;
}

function parseLeadingFrontmatter(text: string): {
  status: 'none' | 'invalid' | 'ok';
  parsed?: ParsedFrontmatter;
} {
  if (!/^---\r?\n/.test(text) && text !== '---') {
    return { status: 'none' };
  }
  const emptyMatch = EMPTY_FRONTMATTER_RE.exec(text);
  if (emptyMatch) {
    const closingIdx = text.indexOf('---', 3);
    return {
      status: 'ok',
      parsed: {
        yamlBlock: '',
        body: text.slice(emptyMatch[0].length),
        fullMatchLength: emptyMatch[0].length,
        closingDelimiterIndex: closingIdx,
      },
    };
  }
  const match = LEADING_FRONTMATTER_RE.exec(text);
  if (!match) {
    return { status: 'invalid' };
  }
  const openingLen = /^---\r?\n/.exec(text)![0].length;
  const closingDelimiterIndex = openingLen + match[1].length + (text[openingLen + match[1].length] === '\r' ? 2 : 1);
  return {
    status: 'ok',
    parsed: {
      yamlBlock: match[1],
      body: text.slice(match[0].length),
      fullMatchLength: match[0].length,
      closingDelimiterIndex,
    },
  };
}

interface YamlTopLevelEntry {
  keyLower: string;
  block: string;
}

function parseTopLevelYamlEntries(yamlBlock: string): YamlTopLevelEntry[] | null {
  if (!yamlBlock.trim()) return [];
  const lines = yamlBlock.split(/\r?\n/);
  const entries: YamlTopLevelEntry[] = [];
  let currentKey: string | null = null;
  let currentLines: string[] = [];

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) {
      if (currentKey !== null) currentLines.push(line);
      continue;
    }
    const keyMatch = TOP_LEVEL_YAML_KEY_RE.exec(line);
    if (keyMatch && !/^\s/.test(line)) {
      if (currentKey !== null) {
        entries.push({ keyLower: currentKey, block: currentLines.join('\n') });
      }
      currentKey = keyMatch[1].trim().toLowerCase();
      currentLines = [line];
    } else if (/^\s/.test(line) && currentKey !== null) {
      currentLines.push(line);
    } else {
      return null;
    }
  }
  if (currentKey !== null) {
    entries.push({ keyLower: currentKey, block: currentLines.join('\n') });
  }
  return entries;
}

/**
 * Builds CodeMirror document changes for inserting a resolved template at `[selectionFrom, selectionTo]`.
 * Replicates Obsidian's cursor-0 vs mid-document YAML frontmatter merge behavior.
 */
export function buildTemplateEditorChanges(
  docText: string,
  selectionFrom: number,
  selectionTo: number,
  resolvedTemplate: string
): TemplateEditorChangeResult {
  if (selectionFrom === 0) {
    return {
      changes: [{ from: selectionFrom, to: selectionTo, insert: resolvedTemplate }],
      nextSelectionAnchor: selectionFrom + resolvedTemplate.length,
    };
  }

  const tplFm = parseLeadingFrontmatter(resolvedTemplate);
  if (tplFm.status === 'invalid') {
    return {
      changes: [],
      nextSelectionAnchor: selectionFrom,
      error: 'invalid-properties',
    };
  }
  if (tplFm.status === 'none' || !tplFm.parsed) {
    return {
      changes: [{ from: selectionFrom, to: selectionTo, insert: resolvedTemplate }],
      nextSelectionAnchor: selectionFrom + resolvedTemplate.length,
    };
  }

  const tplEntries = parseTopLevelYamlEntries(tplFm.parsed.yamlBlock);
  if (tplEntries === null) {
    return {
      changes: [],
      nextSelectionAnchor: selectionFrom,
      error: 'invalid-properties',
    };
  }

  const body = tplFm.parsed.body;
  if (tplEntries.length === 0) {
    return {
      changes: [{ from: selectionFrom, to: selectionTo, insert: body }],
      nextSelectionAnchor: selectionFrom + body.length,
    };
  }

  const docFm = parseLeadingFrontmatter(docText);
  if (docFm.status === 'ok' && docFm.parsed) {
    if (selectionFrom <= docFm.parsed.closingDelimiterIndex) {
      return {
        changes: [{ from: selectionFrom, to: selectionTo, insert: resolvedTemplate }],
        nextSelectionAnchor: selectionFrom + resolvedTemplate.length,
      };
    }

    const docEntries = parseTopLevelYamlEntries(docFm.parsed.yamlBlock) ?? [];
    const existingKeys = new Set(docEntries.map((e) => e.keyLower));
    const missingBlocks = tplEntries
      .filter((e) => !existingKeys.has(e.keyLower))
      .map((e) => e.block);

    if (missingBlocks.length === 0) {
      return {
        changes: [{ from: selectionFrom, to: selectionTo, insert: body }],
        nextSelectionAnchor: selectionFrom + body.length,
      };
    }

    const insertPos = docFm.parsed.closingDelimiterIndex;
    const prefixNewline =
      insertPos > 0 && docText[insertPos - 1] !== '\n' ? '\n' : '';
    const yamlInsert = `${prefixNewline}${missingBlocks.join('\n')}\n`;

    return {
      changes: [
        { from: insertPos, to: insertPos, insert: yamlInsert },
        { from: selectionFrom, to: selectionTo, insert: body },
      ],
      nextSelectionAnchor: selectionFrom + yamlInsert.length + body.length,
    };
  }

  const cleanedYaml = tplEntries.map((e) => e.block).join('\n');
  const headerInsert = `---\n${cleanedYaml}\n---\n`;
  return {
    changes: [
      { from: 0, to: 0, insert: headerInsert },
      { from: selectionFrom, to: selectionTo, insert: body },
    ],
    nextSelectionAnchor: headerInsert.length + selectionFrom + body.length,
  };
}

