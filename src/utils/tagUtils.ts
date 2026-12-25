import { isPathExcluded } from './pathUtils';

/** One `#tag` found in a note: 0-based line and column range (the `#` is included when written). */
export interface TagOccurrence {
  tag: string;
  line: number;
  colStart: number;
  colEnd: number;
}

const INLINE_TAG_RE = /(^|\s)#([\p{L}\p{M}\p{N}\p{Extended_Pictographic}\u200d\ufe0f_/-]+)/gu;
const FENCE_RE = /^\s*(```|~~~)/;
const TAGS_KEY_RE = /^(tags?)\s*:\s*(.*)$/i;

/** Tags need at least one character that is not a digit, and no empty nested level (`a//b`, `a/`). */
function cleanTag(raw: string): string {
  const tag = raw.replace(/^#+/, '').replace(/\/{2,}/g, '/').replace(/^\/|\/$/g, '');
  return tag && !/^[\d/]+$/.test(tag) ? tag : '';
}

/** Replaces inline code and `[[links]]` by spaces of the same length, so columns stay valid. */
function maskNonTagText(line: string): string {
  return line.replace(/(`+)[^`]*?\1|\[\[[^\]]*\]\]/g, (m) => ' '.repeat(m.length));
}

/**
 * Finds every tag of a note: inline `#tag` (outside code and links) and the `tags` / `tag`
 * properties of its frontmatter (scalar, `[a, b]` or list).
 */
export function findTags(content: string): TagOccurrence[] {
  const lines = (content || '').replace(/\r\n/g, '\n').split('\n');
  const found: TagOccurrence[] = [];
  let i = 0;

  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1);
    if (end > 0) {
      const addWords = (text: string, line: number, offset: number) => {
        for (const m of text.matchAll(/[^\s,[\]"']+/g)) {
          const tag = cleanTag(m[0]);
          const start = offset + m.index;
          if (tag) found.push({ tag, line, colStart: start, colEnd: start + m[0].length });
        }
      };
      let inTagList = false;
      for (let n = 1; n < end; n++) {
        const line = lines[n];
        const key = TAGS_KEY_RE.exec(line);
        if (key) {
          addWords(key[2], n, line.length - key[2].length);
          inTagList = !key[2].trim();
          continue;
        }
        const item = /^(\s*-\s+)(.*)$/.exec(line);
        if (inTagList && item) addWords(item[2], n, item[1].length);
        else if (line.trim()) inTagList = false;
      }
      i = end + 1;
    }
  }

  let fence: string | null = null;
  for (; i < lines.length; i++) {
    const marker = FENCE_RE.exec(lines[i])?.[1];
    if (marker && (!fence || fence === marker)) {
      fence = fence ? null : marker;
      continue;
    }
    if (fence) continue;
    for (const m of maskNonTagText(lines[i]).matchAll(INLINE_TAG_RE)) {
      const tag = cleanTag(m[2]);
      if (!tag) continue;
      const start = m.index + m[1].length;
      found.push({ tag, line: i, colStart: start, colEnd: start + 1 + m[2].length });
    }
  }
  return found;
}

/** True when `tag` is `query` or one of its nested tags (`project` matches `project/urano`). */
export function tagMatches(tag: string, query: string): boolean {
  const t = tag.toLowerCase();
  const q = query.toLowerCase();
  return t === q || t.startsWith(`${q}/`);
}

export interface TagNode {
  /** Full tag without `#` (`project/urano`). */
  tag: string;
  /** Last level (`urano`). */
  label: string;
  /** Notes that contain the tag or any tag nested in it. */
  count: number;
  children: TagNode[];
}

export type TagSortOrder = 'name' | 'frequency';

/** Builds the nested tag tree of the vault, counting notes (not occurrences). */
export function buildTagTree(
  notes: Record<string, string>,
  options: { ignoreFilters?: string[]; vaultPath?: string | null; sort?: TagSortOrder } = {}
): TagNode[] {
  const { ignoreFilters = [], vaultPath, sort = 'name' } = options;
  const nodes = new Map<string, TagNode>();
  const roots: TagNode[] = [];

  for (const [path, content] of Object.entries(notes)) {
    if (!/\.(md|markdown)$/i.test(path)) continue;
    if (ignoreFilters.length > 0 && isPathExcluded(path, ignoreFilters, vaultPath)) continue;
    const seen = new Set<string>();
    for (const { tag } of findTags(content)) {
      const levels = tag.split('/');
      let parent: TagNode | null = null;
      for (let n = 1; n <= levels.length; n++) {
        const full = levels.slice(0, n).join('/');
        const key = full.toLowerCase();
        let node = nodes.get(key);
        if (!node) {
          node = { tag: full, label: levels[n - 1], count: 0, children: [] };
          nodes.set(key, node);
          (parent ? parent.children : roots).push(node);
        }
        if (!seen.has(key)) {
          seen.add(key);
          node.count += 1;
        }
        parent = node;
      }
    }
  }

  const byName = (a: TagNode, b: TagNode) =>
    a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' });
  const compare =
    sort === 'frequency' ? (a: TagNode, b: TagNode) => b.count - a.count || byName(a, b) : byName;
  roots.sort(compare);
  for (const node of nodes.values()) node.children.sort(compare);
  return roots;
}

/** Keeps the tags whose full name contains `query`, plus the parents needed to reach them. */
export function filterTagTree(nodes: TagNode[], query: string): TagNode[] {
  const q = query.trim().replace(/^#/, '').toLowerCase();
  if (!q) return nodes;
  return nodes.flatMap((node) => {
    if (node.tag.toLowerCase().includes(q)) return [node];
    const children = filterTagTree(node.children, q);
    return children.length > 0 ? [{ ...node, children }] : [];
  });
}
