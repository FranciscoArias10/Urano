// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { FileItem } from '../types';
import { buildGraphData } from '../components/graph/graphModel';
import { computeIncomingBacklinks, countNotesLinkingTo } from '../components/backlinks/BacklinksPanel';
import { extractInlineTags } from '../components/base/BaseView';
import { extractUnresolvedWikilinks } from '../stores/vaultStore';
import { buildTagTree } from './tagUtils';
import fixtures from './noteOutline.fixtures.json';

const V = 'C:/v';
const file = (rel: string) =>
  ({ name: rel.split('/').pop(), path: `${V}/${rel}`, isDir: false }) as FileItem;
const files = ['Nota A.md', 'Nota B.md', 'foto.png', 'carpeta/Nota F.md', 'n.md'].map(file);
const active = `${V}/Nota A.md`;

/** Everything Urano works out from the notes index, for a vault with one note. */
function derive(text: string) {
  const notes = { [`${V}/n.md`]: text };
  return {
    graph: buildGraphData(notes, files, V, [], { showTags: true, showAttachments: true }),
    tags: buildTagTree(notes, { vaultPath: V }),
    baseTags: extractInlineTags(text),
    linksHere: ['Nota A.md', 'Nota B.md'].map((name) =>
      computeIncomingBacklinks({
        activeFile: `${V}/${name}`,
        activeFileName: name,
        notesIndex: notes,
        fileTree: files,
        activeVault: V,
      }).map((n) => n.path)
    ),
    count: countNotesLinkingTo(notes, active, 'Nota A'),
    unresolved: extractUnresolvedWikilinks(notes, files, V),
  };
}

// The outlines come from Rust (`note_outline.rs`), which checks them against the same file
describe('note outline', () => {
  it.each(fixtures)('gives the same links and tags as the full text: $text', ({ text, outline }) => {
    expect(derive(outline)).toEqual(derive(text));
  });
});
