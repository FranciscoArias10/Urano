import type { FileItem } from '../types';
import type { NewLinkFormat } from '../stores/settingsStore';
import { getRelativeVaultPath, isSamePath, normalizePath } from './pathUtils';

function encodeMarkdownHref(rawPath: string): string {
  return rawPath
    .split('/')
    .map((seg) =>
      seg === '.' || seg === '..'
        ? seg
        : seg
            .replace(/%/g, '%25')
            .replace(/ /g, '%20')
            .replace(/\(/g, '%28')
            .replace(/\)/g, '%29')
    )
    .join('/');
}

function computeRelativePathBetween(fromFileRel: string, toFileRel: string): string {
  const fromParts = fromFileRel.split('/').filter(Boolean);
  fromParts.pop(); // parent directory of source file
  const toParts = toFileRel.split('/').filter(Boolean);

  let common = 0;
  while (
    common < fromParts.length &&
    common < toParts.length - 1 &&
    fromParts[common].toLowerCase() === toParts[common].toLowerCase()
  ) {
    common++;
  }

  const upCount = fromParts.length - common;
  const relSegments = [...Array(upCount).fill('..'), ...toParts.slice(common)];
  return relSegments.join('/');
}

function countMatchingBaseNames(items: FileItem[], targetNameLower: string, stripMd: boolean): number {
  let count = 0;
  const walk = (nodes: FileItem[]) => {
    for (const item of nodes) {
      if (item.isDir) {
        if (item.children?.length) walk(item.children);
      } else {
        const cmp = stripMd
          ? item.name.replace(/\.(md|markdown)$/i, '').toLowerCase()
          : item.name.toLowerCase();
        if (cmp === targetNameLower) count++;
      }
    }
  };
  walk(items);
  return count;
}

export function formatVaultLink(params: {
  targetPath: string;
  activeFilePath?: string | null;
  vaultPath?: string | null;
  fileTree?: FileItem[];
  newLinkFormat: NewLinkFormat;
  useWikilinks: boolean;
  embed?: boolean;
}): string {
  const {
    targetPath,
    activeFilePath,
    vaultPath,
    fileTree = [],
    newLinkFormat,
    useWikilinks,
    embed = false,
  } = params;

  const normTarget = normalizePath(targetPath);
  const fileName = normTarget.split('/').pop() || normTarget;
  const isMd = /\.(md|markdown)$/i.test(fileName);
  const displayTitle = fileName.replace(/\.(md|markdown|canvas|base)$/i, '') || fileName;

  // `getRelativeVaultPath` drops `.md`/`.canvas`/`.base`: put the real extension back so
  // markdown links and links to canvases/bases point at the actual file.
  const strippedRel = vaultPath ? getRelativeVaultPath(normTarget, vaultPath) : fileName;
  const ext = fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.')) : '';
  const relFromVault =
    ext && !strippedRel.toLowerCase().endsWith(ext.toLowerCase()) ? `${strippedRel}${ext}` : strippedRel;
  const relTargetForWiki = isMd ? relFromVault.replace(/\.(md|markdown)$/i, '') : relFromVault;

  const isUniqueName = isMd
    ? countMatchingBaseNames(fileTree, displayTitle.toLowerCase(), true) <= 1
    : countMatchingBaseNames(fileTree, fileName.toLowerCase(), false) <= 1;

  let resolvedTarget: string;
  if (newLinkFormat === 'absolute') {
    resolvedTarget = useWikilinks ? relTargetForWiki : relFromVault;
  } else if (newLinkFormat === 'relative' && activeFilePath && vaultPath && !isSamePath(activeFilePath, normTarget)) {
    const activeRel = getRelativeVaultPath(normalizePath(activeFilePath), vaultPath);
    const relBetween = computeRelativePathBetween(activeRel, relFromVault);
    resolvedTarget = useWikilinks && isMd ? relBetween.replace(/\.(md|markdown)$/i, '') : relBetween;
  } else {
    // 'shortest'
    if (isUniqueName) {
      resolvedTarget = useWikilinks && isMd ? displayTitle : fileName;
    } else {
      resolvedTarget = useWikilinks ? relTargetForWiki : relFromVault;
    }
  }

  if (useWikilinks) {
    if (embed) return `![[${resolvedTarget}]]`;
    if (isMd && resolvedTarget !== displayTitle) {
      return `[[${resolvedTarget}|${displayTitle}]]`;
    }
    return `[[${resolvedTarget}]]`;
  }

  const encodedHref = encodeMarkdownHref(resolvedTarget);
  return embed ? `![${fileName}](${encodedHref})` : `[${displayTitle}](${encodedHref})`;
}

const SEMANTIC_HTML_RE =
  /<(?:h[1-6]|strong|b|em|i|del|s|strike|code|pre|a|img|ul|ol|li|blockquote|table|hr)\b/i;

export function hasRichHtmlToConvert(html: string): boolean {
  return Boolean(html && SEMANTIC_HTML_RE.test(html));
}

export function convertHtmlToMarkdown(html: string): string {
  if (typeof DOMParser === 'undefined' || !html.trim()) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');

  const walkChildren = (parent: Node, listIndent = ''): string =>
    Array.from(parent.childNodes)
      .map((child) => serializeNode(child, listIndent))
      .join('');

  const serializeNode = (node: Node, listIndent = ''): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node.textContent || '').replace(/\u00a0/g, ' ');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'meta' || tag === 'head') return '';

    if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag.charAt(1));
      const inner = walkChildren(el).trim().replace(/\s+/g, ' ');
      return inner ? `\n\n${'#'.repeat(level)} ${inner}\n\n` : '';
    }
    if (tag === 'strong' || tag === 'b') {
      const inner = walkChildren(el).trim();
      return inner ? `**${inner}**` : '';
    }
    if (tag === 'em' || tag === 'i') {
      const inner = walkChildren(el).trim();
      return inner ? `*${inner}*` : '';
    }
    if (tag === 'del' || tag === 's' || tag === 'strike') {
      const inner = walkChildren(el).trim();
      return inner ? `~~${inner}~~` : '';
    }
    if (tag === 'mark') {
      const inner = walkChildren(el).trim();
      return inner ? `==${inner}==` : '';
    }
    if (tag === 'pre') {
      const codeEl = el.querySelector('code');
      const langMatch = (codeEl?.className || el.className || '').match(/language-([\w-]+)/);
      const lang = langMatch ? langMatch[1] : '';
      const rawCode = (codeEl || el).textContent?.replace(/\n$/, '') || '';
      return `\n\n\`\`\`${lang}\n${rawCode}\n\`\`\`\n\n`;
    }
    if (tag === 'code') {
      const raw = el.textContent || '';
      return raw.includes('`') ? `\`\` ${raw} \`\`` : `\`${raw}\``;
    }
    if (tag === 'a') {
      const href = (el.getAttribute('href') || '').trim();
      const label = walkChildren(el).trim() || href;
      if (!href || /^javascript:/i.test(href)) return label;
      return `[${label}](${href})`;
    }
    if (tag === 'img') {
      const src = (el.getAttribute('src') || '').trim();
      const alt = (el.getAttribute('alt') || '').trim();
      return src ? `![${alt}](${src})` : '';
    }
    if (tag === 'br') return '\n';
    if (tag === 'hr') return '\n\n---\n\n';
    if (tag === 'blockquote') {
      const inner = walkChildren(el).trim();
      if (!inner) return '';
      return `\n\n${inner
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n')}\n\n`;
    }
    if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(el.children).filter((c) => c.tagName.toLowerCase() === 'li');
      const lines = items.map((li, idx) => {
        const prefix = tag === 'ol' ? `${idx + 1}. ` : '- ';
        const checkbox = li.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
        const taskPrefix = checkbox ? (checkbox.checked ? '[x] ' : '[ ] ') : '';
        const content = walkChildren(li, `${listIndent}  `).trim();
        return `${listIndent}${prefix}${taskPrefix}${content}`;
      });
      return listIndent ? `\n${lines.join('\n')}` : `\n\n${lines.join('\n')}\n\n`;
    }
    if (tag === 'input') return '';
    if (tag === 'table') {
      const rows = Array.from(el.querySelectorAll('tr'));
      if (rows.length === 0) return '';
      const matrix = rows.map((tr) =>
        Array.from(tr.querySelectorAll('th, td')).map((cell) =>
          walkChildren(cell).trim().replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')
        )
      );
      const colCount = Math.max(0, ...matrix.map((r) => r.length));
      if (colCount === 0) return '';
      const pad = (r: string[]) => Array.from({ length: colCount }, (_, i) => r[i] ?? '');
      const header = `| ${pad(matrix[0]).join(' | ')} |`;
      const sep = `| ${Array(colCount).fill('---').join(' | ')} |`;
      const body = matrix.slice(1).map((r) => `| ${pad(r).join(' | ')} |`);
      return `\n\n${[header, sep, ...body].join('\n')}\n\n`;
    }
    if (tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article') {
      const inner = walkChildren(el, listIndent).trim();
      return inner ? `\n\n${inner}\n\n` : '';
    }
    return walkChildren(el, listIndent);
  };

  return walkChildren(doc.body)
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * How to insert a suggested link when the cursor may be inside an existing `[[link]]`.
 * `textAfter` is the rest of the line; `consumed` is how much of it the link replaces.
 * The heading or alias of the existing link is kept.
 */
export function completeWikilink(
  formattedLink: string,
  textAfter: string
): { insert: string; consumed: number } {
  const rest = /^([^[\]|#]*)([|#][^[\]]*)?\]\]/.exec(textAfter);
  if (!rest) return { insert: formattedLink, consumed: 0 };
  if (rest[2] && /^\[\[[^|#]+\]\]$/.test(formattedLink)) {
    return { insert: formattedLink.slice(0, -2), consumed: rest[1].length };
  }
  return { insert: formattedLink, consumed: rest[0].length };
}
