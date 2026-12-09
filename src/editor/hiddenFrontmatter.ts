import { StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';

/*
 * Settings → Editor → Properties in document = "Hidden": in Live Preview the YAML
 * frontmatter block at the top of the note (from the opening `---` to the closing
 * `---` or `...`) is collapsed out of view. Source Mode keeps showing it.
 */

/** End offset of the frontmatter block (closing delimiter line included), or null. */
function frontmatterEnd(state: EditorState): number | null {
  const doc = state.doc;
  if (doc.lines < 2 || doc.line(1).text.trimEnd() !== '---') return null;
  for (let n = 2; n <= doc.lines; n++) {
    const text = doc.line(n).text.trimEnd();
    if (text === '---' || text === '...') {
      // Also swallow the line break after the block so no empty line is left behind.
      return n < doc.lines ? doc.line(n + 1).from : doc.line(n).to;
    }
  }
  return null;
}

function buildDecorations(state: EditorState): DecorationSet {
  const end = frontmatterEnd(state);
  if (end === null || end === 0) return Decoration.none;
  return Decoration.set([Decoration.replace({ block: true }).range(0, end)]);
}

const hiddenFrontmatterField = StateField.define<DecorationSet>({
  create: buildDecorations,
  update(decorations, tr) {
    return tr.docChanged ? buildDecorations(tr.state) : decorations;
  },
  provide: (field) => [
    EditorView.decorations.from(field),
    EditorView.atomicRanges.of((view) => view.state.field(field)),
  ],
});

export const hiddenFrontmatterExtension: Extension = hiddenFrontmatterField;
