import type React from 'react';
import { EditorSelection, EditorState, Prec, RangeSetBuilder, type Extension } from '@codemirror/state';
import {
  EditorView,
  keymap,
  type Command,
  type KeyBinding,
  ViewPlugin,
  Decoration,
  DecorationSet,
  ViewUpdate,
} from '@codemirror/view';
import {
  defaultKeymap,
  historyKeymap,
  indentMore,
  indentLess,
  insertNewlineKeepIndent,
} from '@codemirror/commands';
import {
  indentUnit,
  codeFolding,
  foldGutter,
  foldService,
  foldNodeProp,
  LanguageSupport,
  type LanguageDescription,
} from '@codemirror/language';
import { markdown } from '@codemirror/lang-markdown';
import { getFencedCodeLineSet } from '../../editor/codeRangeUtils';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { liveMarkdownExtension } from '../../editor/liveMarkdown';
import { mathExtension } from '../../editor/mathExtension';
import { codeBlockExtension } from '../../editor/codeBlockExtension';
import { calloutExtension } from '../../editor/calloutExtension';
import { tableExtension } from '../../editor/tableExtension';
import { createWikilinksExtension } from '../../editor/wikilinks';
import { formattingClickExtension } from '../../editor/formattingClickExtension';
import { audioEmbedExtension } from '../../editor/audioEmbed';
import { createImageExtension, type ImageEmbedInfo } from '../../editor/imageExtension';
import { spellcheckExtension } from '../../editor/spellcheckExtension';
import { createVimExtension } from '../../editor/vimExtension';
import { hiddenFrontmatterExtension } from '../../editor/hiddenFrontmatter';
import { createFrontmatterExtension } from '../../editor/propertiesWidget';
import { useSettingsStore } from '../../stores/settingsStore';
import { isAnyCommandTriggered } from '../../services/hotkeyRegistry';

/*
 * Settings → Hotkeys: a key combination bound to an Urano command must reach the
 * app's global shortcut handler, not CodeMirror's default keymap for the same keys
 * (Ctrl+I select-parent-syntax, Ctrl+Enter insert-blank-line, Alt+←/→ cursor moves...).
 * CodeMirror calls preventDefault on keys it handles, which the global handler skips,
 * so the default bindings step aside (return false) when the key is an Urano hotkey.
 */
let lastEditorKeydown: KeyboardEvent | null = null;
const uranoHotkeyPriority = Prec.highest(
  EditorView.domEventHandlers({
    keydown(event) {
      lastEditorKeydown = event;
      return false;
    },
  })
);
const isUranoHotkeyEvent = () => {
  const e = lastEditorKeydown;
  if (!e || !(e.ctrlKey || e.metaKey || e.altKey)) return false;
  return isAnyCommandTriggered(e, useSettingsStore.getState().settings.hotkeys || {});
};
const yieldToUranoHotkeys = (bindings: readonly KeyBinding[]): KeyBinding[] =>
  bindings.map((b) => {
    const wrap = (cmd?: Command): Command | undefined =>
      cmd &&
      ((view) => {
        if (isUranoHotkeyEvent()) return false;
        return cmd(view) || Boolean(b.preventDefault);
      });
    return { ...b, run: wrap(b.run), shift: wrap(b.shift), preventDefault: false };
  });

/*
 * CodeMirror extensions of the Markdown editor. Each builder feeds one of the editor's
 * compartments, so Settings → Editor changes reconfigure the view without recreating it.
 */

/** Heading / indentation folding (Settings → Editor → Fold heading / Fold indent). */
/**
 * Markdown language without its own folding of headings and list items, so that
 * Settings → Editor → "Fold heading" and "Fold indent" each control their part
 * (buildFoldingExtensions adds the folds that are turned on).
 */
export const createMarkdownLanguage = (codeLanguages: readonly LanguageDescription[]) => {
  const md = markdown({
    codeLanguages,
    extensions: { props: [foldNodeProp.add({ ListItem: () => null })] },
  });
  // lang-markdown's support is [htmlTagSupport, headerIndent, ...]: headerIndent is its
  // heading fold service, which would keep headings foldable with "Fold heading" off.
  const support = Array.isArray(md.support) ? md.support.filter((_, i) => i !== 1) : md.support;
  return new LanguageSupport(md.language, support);
};

const HEADING_RE = /^(#{1,6})\s/;

/** Fold a heading's section: up to the next heading of the same or a higher level. */
const headingFoldService = foldService.of((state: EditorState, lineStart: number) => {
  const doc = state.doc;
  const line = doc.lineAt(lineStart);
  const match = HEADING_RE.exec(line.text);
  if (!match) return null;
  const codeLines = getFencedCodeLineSet(doc);
  if (codeLines.has(line.number)) return null;
  const level = match[1].length;
  let last = line.number;
  for (let n = line.number + 1; n <= doc.lines; n++) {
    const next = HEADING_RE.exec(doc.line(n).text);
    if (next && next[1].length <= level && !codeLines.has(n)) break;
    last = n;
  }
  // Leave the blank lines before the next heading visible
  while (last > line.number && !doc.line(last).text.trim()) last--;
  return last > line.number ? { from: line.to, to: doc.line(last).to } : null;
});

export const buildFoldingExtensions = (foldHeadingEnabled: boolean, foldIndentEnabled: boolean) => {
  if (!foldHeadingEnabled && !foldIndentEnabled) return [];
  const ext: any[] = [codeFolding(), foldGutter()];
  if (foldHeadingEnabled) ext.push(headingFoldService);
  if (foldIndentEnabled) {
    ext.push(
      foldService.of((state: EditorState, lineStart: number) => {
        const line = state.doc.lineAt(lineStart);
        const text = line.text;
        if (!text.trim()) return null;
        const match = text.match(/^\s*/);
        const currentIndent = match ? match[0].length : 0;

        let lastLine = line;
        for (let i = line.number + 1; i <= state.doc.lines; i++) {
          const nextLine = state.doc.line(i);
          if (!nextLine.text.trim()) continue;
          const nextIndent = (nextLine.text.match(/^\s*/) || [''])[0].length;
          if (nextIndent <= currentIndent) break;
          lastLine = nextLine;
        }
        if (lastLine.number > line.number) {
          return { from: line.to, to: lastLine.to };
        }
        return null;
      })
    );
  }
  return ext;
};

/** Readable line length (Settings → Editor). */
export const buildReadableLineLengthExtension = (readable: boolean) => [
  EditorView.theme({
    '.cm-content': {
      maxWidth: readable ? 'var(--file-line-width, 700px)' : '100%',
      marginLeft: readable ? 'auto' : '0',
      marginRight: readable ? 'auto' : '0',
    },
    '.cm-line': {
      maxWidth: readable ? 'var(--file-line-width, 700px)' : '100%',
    },
  }),
];

/** Indentation guides: marks the leading whitespace of indented lines. */
export const createIndentGuidesExtension = () =>
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = this.buildDeco(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged || update.geometryChanged) {
          this.decorations = this.buildDeco(update.view);
        }
      }
      buildDeco(view: EditorView) {
        const builder = new RangeSetBuilder<Decoration>();
        for (const { from, to } of view.visibleRanges) {
          let pos = from;
          while (pos <= to) {
            const line = view.state.doc.lineAt(pos);
            const match = line.text.match(/^(\s+)/);
            if (match && match[1].length > 1) {
              builder.add(
                line.from,
                line.from + match[1].length,
                Decoration.mark({ class: 'cm-indent-guide' })
              );
            }
            pos = line.to + 1;
          }
        }
        return builder.finish();
      }
    },
    {
      decorations: (v) => v.decorations,
    }
  );

export interface EditorSettingsOptions {
  tabSize: number;
  indentUsingTabs: boolean;
  spellcheck: boolean;
  language: string;
  autoPairBrackets: boolean;
  autoPairMarkdown: boolean;
  smartIndentLists: boolean;
  vimMode: boolean;
}

/**
 * Settings → Editor options: tab size and indent unit, Tab / Shift-Tab indentation,
 * Enter list continuation (smart lists) and code-fence exit, auto-pairing, spellcheck, Vim.
 */
/** A Markdown list item line: `- `, `* `, `+ `, `1. ` or `1) `, optionally indented. */
const LIST_ITEM_RE = /^\s*(?:[-*+]|\d+[.)])(?:\s|$)/;

/** Markdown syntax characters that wrap the selection when typed (Auto pair Markdown syntax). */
const MARKDOWN_PAIR_CHARS = new Set(['*', '_', '~', '=', '`']);

/**
 * Settings → Editor → Auto pair Markdown syntax: typing `*`, `_`, `~`, `=` or `` ` `` with
 * text selected wraps the selection instead of replacing it (e.g. `**word**` after two `*`).
 */
const markdownAutoPair = EditorView.inputHandler.of((view, from, to, text) => {
  if (!MARKDOWN_PAIR_CHARS.has(text) || from === to || view.state.readOnly) return false;
  if (view.state.selection.ranges.every((r) => r.empty)) return false;
  view.dispatch(
    view.state.changeByRange((range) =>
      range.empty
        ? {
            changes: { from: range.from, insert: text },
            range: EditorSelection.cursor(range.from + text.length),
          }
        : {
            changes: [
              { from: range.from, insert: text },
              { from: range.to, insert: text },
            ],
            range: EditorSelection.range(range.from + text.length, range.to + text.length),
          }
    ),
    { userEvent: 'input.type', scrollIntoView: true }
  );
  return true;
});

export const buildEditorSettingsExtensions = (s: EditorSettingsOptions) => [
  EditorState.tabSize.of(s.tabSize),
  indentUnit.of(s.indentUsingTabs ? '\t' : ' '.repeat(s.tabSize)),
  Prec.highest(
    keymap.of([
      {
        key: 'Tab',
        run: (view) => {
          if (view.state.readOnly) return false;
          if (view.state.selection.ranges.some((r) => !r.empty)) {
            return indentMore(view);
          }
          // Smart lists: Tab anywhere in a list item indents the whole item.
          if (
            s.smartIndentLists &&
            LIST_ITEM_RE.test(view.state.doc.lineAt(view.state.selection.main.head).text)
          ) {
            return indentMore(view);
          }
          const text = s.indentUsingTabs ? '\t' : ' '.repeat(s.tabSize);
          view.dispatch(view.state.replaceSelection(text));
          return true;
        },
      },
      {
        key: 'Shift-Tab',
        run: (view) => {
          if (view.state.readOnly) return false;
          return indentLess(view);
        },
      },
      {
        key: 'Enter',
        run: (view) => {
          if (view.state.readOnly) return false;
          const sel = view.state.selection.main;
          if (sel.empty) {
            const line = view.state.doc.lineAt(sel.head);
            if (line.text.startsWith('```') && sel.head === line.to) {
              if (line.number < view.state.doc.lines) {
                const nextLine = view.state.doc.line(line.number + 1);
                if (nextLine.text === '') {
                  view.dispatch({
                    selection: { anchor: nextLine.from, head: nextLine.from },
                    scrollIntoView: true,
                  });
                  return true;
                }
              }
            }

            if (s.smartIndentLists) {
              const listMatch = line.text.match(
                /^(\s*)(?:([-*+]\s+\[[ xX]\]\s+)|([-*+]\s+)|((\d+)\.\s+))(.*)$/
              );
              if (listMatch) {
                const indent = listMatch[1];
                const taskMarker = listMatch[2];
                const bulletMarker = listMatch[3];
                const numMarker = listMatch[4];
                const numDigits = listMatch[5];
                const marker = taskMarker || bulletMarker || numMarker;
                const markerEnd = line.from + indent.length + marker.length;

                if (sel.head >= markerEnd) {
                  const rest = listMatch[6];
                  if (rest.trim() === '') {
                    // Empty item: erase marker and break out of list
                    view.dispatch({
                      changes: { from: line.from, to: line.to, insert: '' },
                      selection: { anchor: line.from },
                      scrollIntoView: true,
                    });
                    return true;
                  }

                  let nextMarker = '';
                  if (taskMarker) {
                    const bulletChar = taskMarker.trim().charAt(0);
                    nextMarker = `${bulletChar} [ ] `;
                  } else if (bulletMarker) {
                    nextMarker = bulletMarker;
                  } else if (numMarker && numDigits) {
                    const nextNum = parseInt(numDigits, 10) + 1;
                    nextMarker = `${nextNum}. `;
                  }

                  if (nextMarker) {
                    const insertText = '\n' + indent + nextMarker;
                    view.dispatch({
                      changes: { from: sel.from, to: sel.to, insert: insertText },
                      selection: { anchor: sel.from + insertText.length },
                      scrollIntoView: true,
                    });
                    return true;
                  }
                }
              }
            } else if (LIST_ITEM_RE.test(line.text)) {
              // Smart lists off: plain new line (keeps indentation, no new marker).
              // Handled here so CodeMirror's Markdown keymap does not continue the list.
              return insertNewlineKeepIndent(view);
            }
          }
          return false;
        },
      },
    ])
  ),
  EditorView.contentAttributes.of({
    spellcheck: 'false',
    autocorrect: 'on',
    autocapitalize: 'on',
    lang: s.language || 'en',
    contenteditable: 'true',
  }),
  // closeBracketsKeymap: Backspace between an empty pair deletes both characters
  ...(s.autoPairBrackets ? [closeBrackets(), Prec.high(keymap.of(closeBracketsKeymap))] : []),
  ...(s.autoPairMarkdown ? [markdownAutoPair] : []),
  ...(s.spellcheck ? spellcheckExtension : []),
  ...(s.vimMode ? [createVimExtension()] : []),
  uranoHotkeyPriority,
];

/** Base keymap: Enter right after an opening ``` fence jumps to the empty line below. */
export const createBaseKeymap = () =>
  keymap.of([
    {
      key: 'Enter',
      run: (v) => {
        const sel = v.state.selection.main;
        if (sel.empty) {
          const line = v.state.doc.lineAt(sel.head);
          if (line.text.startsWith('```') && sel.head === line.to) {
            if (line.number < v.state.doc.lines) {
              const nextLine = v.state.doc.line(line.number + 1);
              if (nextLine.text === '') {
                v.dispatch({
                  selection: { anchor: nextLine.from, head: nextLine.from },
                  scrollIntoView: true,
                });
                return true;
              }
            }
          }
        }
        return false;
      },
    },
    ...yieldToUranoHotkeys([...defaultKeymap, ...historyKeymap]),
  ]);

export type LivePreviewMode = 'live-preview' | 'reading' | 'source';

export interface LivePreviewOptions {
  onWikilinkClick: (noteName: string) => void;
  onOpenInNewTab?: (noteName: string) => void;
  /** Latest lightbox opener (the extension is created once per note). */
  zoomHandlerRef: React.MutableRefObject<(info: ImageEmbedInfo, src: string) => void>;
  /** Settings → Editor → Properties in document ("hidden" collapses the frontmatter). */
  propertiesInDocument?: 'visible' | 'hidden' | 'source';
  /** Core plugin "Properties": when off the frontmatter is shown as YAML, as in the reading view. */
  propertiesPluginEnabled?: boolean;
}

// Every Live Preview decoration. Source Mode swaps this for `[]` so the raw
// Markdown is shown (Urano "Source mode"). Paste/drop handling is NOT part
// of this list: pasting an image must keep working in Source Mode.
export const buildLivePreviewExtensions = (
  mode: LivePreviewMode,
  {
    onWikilinkClick,
    onOpenInNewTab,
    zoomHandlerRef,
    propertiesInDocument,
    propertiesPluginEnabled = true,
  }: LivePreviewOptions
): Extension[] =>
  mode === 'source'
    ? [createWikilinksExtension({ onWikilinkClick, sourceMode: true })]
    : [
        liveMarkdownExtension,
        mathExtension, // KaTeX LaTeX math equations
        codeBlockExtension, // Code blocks with syntax highlighting & copy button
        calloutExtension, // Urano Callout boxes in Live Preview
        tableExtension, // Urano Markdown Tables in Live Preview
        createImageExtension({
          onOpenInNewTab,
          onZoomImage: (info, src) => zoomHandlerRef.current(info, src),
        }),
        audioEmbedExtension, // Audio players for ![[recording.webm]]
        formattingClickExtension,
        createWikilinksExtension({ onWikilinkClick, sourceMode: false }),
        propertiesInDocument === 'hidden'
          ? hiddenFrontmatterExtension
          : createFrontmatterExtension(
              propertiesInDocument === 'source' || !propertiesPluginEnabled ? 'source' : 'visible'
            ),
      ];
