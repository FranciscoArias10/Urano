import { StateField, type EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { parseDocumentFrontmatter } from '../components/editor/ReadingView';
import { t } from '../locales/i18n';
import { frontmatterLineRange } from './frontmatter';

/*
 * Settings → Editor → Properties in document, in Live Preview:
 *  - "Visible": the YAML frontmatter is shown as a properties block (like the reading
 *    view). Clicking it, or moving the cursor into it, reveals the YAML to edit it.
 *  - "Source": the YAML is shown as plain text.
 * Either way the frontmatter is never styled as Markdown (the parser would otherwise
 * read its `---` lines as horizontal rules and its keys as a Setext heading).
 */

const frontmatterLine = Decoration.line({ class: 'cm-frontmatter-line' });

class PropertiesWidget extends WidgetType {
  constructor(
    readonly raw: string,
    readonly cursorPos: number
  ) {
    super();
  }

  eq(other: PropertiesWidget) {
    return other.raw === this.raw;
  }

  toDOM(view: EditorView) {
    // Spacing lives on this wrapper as padding: CodeMirror ignores block-widget
    // margins when measuring heights, which would misalign the line-number gutter
    const wrap = document.createElement('div');
    wrap.className = 'cm-properties-wrap';
    const box = document.createElement('div');
    box.className = 'metadata-container cm-properties-widget';
    wrap.appendChild(box);
    box.setAttribute('data-page-preview-area', 'properties');

    const heading = document.createElement('div');
    heading.className = 'cm-properties-heading';
    heading.textContent = t('readingView.properties');
    box.appendChild(heading);

    const { frontmatter } = parseDocumentFrontmatter(this.raw);
    for (const [key, value] of Object.entries(frontmatter ?? {})) {
      const row = document.createElement('div');
      row.className = 'cm-properties-row';
      const k = document.createElement('span');
      k.className = 'cm-properties-key';
      k.textContent = key;
      const v = document.createElement('span');
      v.className = 'cm-properties-value';
      for (const item of Array.isArray(value) ? value : [value]) {
        const pill = document.createElement('span');
        pill.className = Array.isArray(value) ? 'metadata-property-pill' : '';
        pill.textContent = String(item);
        v.appendChild(pill);
      }
      row.append(k, v);
      box.appendChild(row);
    }

    // Click to edit: put the cursor in the YAML, which reveals it as text
    box.addEventListener('mousedown', (e) => {
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.cursorPos } });
      view.focus();
    });
    return wrap;
  }

  ignoreEvent() {
    return false;
  }
}

function build(state: EditorState, showWidget: boolean): DecorationSet {
  const range = frontmatterLineRange(state.doc);
  if (!range) return Decoration.none;
  const first = state.doc.line(range.fromLine);
  const last = state.doc.line(range.toLine);
  const sel = state.selection.main;
  const cursorInside = sel.from <= last.to && sel.to >= first.from;

  if (showWidget && !cursorInside) {
    const raw = state.doc.sliceString(first.from, last.to);
    // Only render a block when the YAML has properties; otherwise show it as text
    if (Object.keys(parseDocumentFrontmatter(raw + '\n').frontmatter ?? {}).length > 0) {
      const cursorPos = state.doc.line(Math.min(range.fromLine + 1, range.toLine)).to;
      return Decoration.set([
        Decoration.replace({
          widget: new PropertiesWidget(raw + '\n', cursorPos),
          block: true,
        }).range(first.from, last.to),
      ]);
    }
  }

  const lines: Range<Decoration>[] = [];
  for (let n = range.fromLine; n <= range.toLine; n++) {
    lines.push(frontmatterLine.range(state.doc.line(n).from));
  }
  return Decoration.set(lines);
}

/** Live Preview frontmatter handling for "visible" (block) or "source" (plain YAML). */
export function createFrontmatterExtension(mode: 'visible' | 'source'): Extension {
  const showWidget = mode === 'visible';
  return StateField.define<DecorationSet>({
    create: (state) => build(state, showWidget),
    update(deco, tr) {
      return tr.docChanged || tr.selection ? build(tr.state, showWidget) : deco;
    },
    provide: (field) => EditorView.decorations.from(field),
  });
}
