import type { Text } from '@codemirror/state';

/**
 * Lines of the YAML frontmatter block at the top of a note: the opening `---` on
 * line 1 through the closing `---` or `...`. Returns null when the note has no
 * closed frontmatter (an unclosed `---` on line 1 is a horizontal rule, as in Obsidian).
 */
export function frontmatterLineRange(doc: Text): { fromLine: number; toLine: number } | null {
  if (doc.lines < 2 || doc.line(1).text.trimEnd() !== '---') return null;
  for (let n = 2; n <= doc.lines; n++) {
    const text = doc.line(n).text.trimEnd();
    if (text === '---' || text === '...') return { fromLine: 1, toLine: n };
  }
  return null;
}

/**
 * Where the cursor starts when a note opens: below its properties, since a cursor inside them
 * shows the raw YAML instead of the properties block.
 */
export function initialCursorPos(doc: Text): number {
  const range = frontmatterLineRange(doc);
  return range && range.toLine < doc.lines ? doc.line(range.toLine + 1).from : 0;
}
