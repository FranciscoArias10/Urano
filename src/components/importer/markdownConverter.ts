import { getCleanFileName } from '../../utils/pathUtils';

export interface ConversionOptions {
  /** Roam `^^text^^` → `==text==` */
  roamHighlights: boolean;
  /** Roam `#[[my tag]]` → `#my-tag` */
  roamTags: boolean;
  /** Roam `{{[[TODO]]}}` / `{{[[DONE]]}}` → `[ ]` / `[x]` */
  roamTasks: boolean;
  /** Bear `::text::` → `==text==` */
  bearHighlights: boolean;
  /** Zettelkasten `[[202401011200]]` → `[[202401011200 Note title]]` */
  zettelLinks: boolean;
}

export const DEFAULT_CONVERSIONS: ConversionOptions = {
  roamHighlights: true,
  roamTags: true,
  roamTasks: true,
  bearHighlights: true,
  zettelLinks: true,
};

/** Maps the numeric id of each `UID title.md` note to its full name (ids used twice are left out). */
export function buildZettelIndex(paths: string[]): Map<string, string> {
  const index = new Map<string, string>();
  const skipped = new Set<string>();
  for (const path of paths) {
    const name = getCleanFileName(path);
    const uid = /^\d{8,14}(?!\d)/.exec(name)?.[0];
    if (!uid) continue;
    // A note called exactly like the id already resolves, and a repeated id is ambiguous
    if (name === uid || index.has(uid)) skipped.add(uid);
    else index.set(uid, name);
  }
  for (const uid of skipped) index.delete(uid);
  return index;
}

/** Converts one note. Code blocks, inline code and frontmatter are left untouched. */
export function convertMarkdown(
  content: string,
  options: ConversionOptions,
  zettelIndex: Map<string, string>
): string {
  const convertText = (text: string): string => {
    let out = text;
    if (options.roamTasks) {
      out = out
        .replace(/\{\{(?:\[\[)?TODO(?:\]\])?\}\}/g, '[ ]')
        .replace(/\{\{(?:\[\[)?DONE(?:\]\])?\}\}/g, '[x]');
    }
    if (options.roamHighlights) out = out.replace(/\^\^(?=\S)([^^\n]*[^^\s])\^\^/g, '==$1==');
    if (options.bearHighlights) {
      out = out.replace(/(^|[^:\w]):{2}(?=[^\s:])([^:\n]*[^\s:]):{2}(?![:\w])/g, '$1==$2==');
    }
    if (options.roamTags) {
      out = out.replace(/#\[\[([^\][|#]+)\]\]/g, (whole, name: string) => {
        const tag = name.trim().replace(/\s+/g, '-');
        return /^[\p{L}\p{M}\p{N}_/-]+$/u.test(tag) && /[^\d/]/.test(tag) ? `#${tag}` : whole;
      });
    }
    if (options.zettelLinks) {
      out = out.replace(/\[\[(\d{8,14})(?=[\]|#])/g, (whole, uid: string) => {
        const name = zettelIndex.get(uid);
        return name ? `[[${name}` : whole;
      });
    }
    return out;
  };

  const lines = content.split('\n');
  let start = 0;
  if (lines[0]?.trimEnd() === '---') {
    const end = lines.findIndex((l, i) => i > 0 && l.trimEnd() === '---');
    if (end > 0) start = end + 1;
  }
  let fence: string | null = null;
  return lines
    .map((line, i) => {
      if (i < start) return line;
      const marker = /^\s*(```|~~~)/.exec(line)?.[1];
      if (marker && (!fence || fence === marker)) {
        fence = fence ? null : marker;
        return line;
      }
      if (fence) return line;
      return line
        .split(/(`+[^`]*`+)/)
        .map((part, n) => (n % 2 === 1 ? part : convertText(part)))
        .join('');
    })
    .join('\n');
}
