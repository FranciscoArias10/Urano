import { EditorSelection, Extension, Prec } from '@codemirror/state';
import { EditorView, Panel, showPanel } from '@codemirror/view';
import {
  cursorCharLeft,
  cursorCharRight,
  cursorDocEnd,
  cursorDocStart,
  cursorGroupBackward,
  cursorGroupForward,
  cursorLineBoundaryBackward,
  cursorLineBoundaryForward,
  cursorLineDown,
  cursorLineUp,
  redo,
  selectCharLeft,
  selectCharRight,
  selectDocEnd,
  selectDocStart,
  selectGroupBackward,
  selectGroupForward,
  selectLineBoundaryBackward,
  selectLineBoundaryForward,
  selectLineDown,
  selectLineUp,
  undo,
} from '@codemirror/commands';
import { useVaultStore } from '../stores/vaultStore';

type VimMode = 'normal' | 'insert' | 'visual';
type PendingPrefix = 'g' | 'd' | 'c' | 'y' | 'Z' | null;

interface VimViewState {
  mode: VimMode;
  pending: PendingPrefix;
  register: string;
  linewise: boolean;
  labelEl: HTMLElement | null;
  pendingEl: HTMLElement | null;
}

const vimStates = new WeakMap<EditorView, VimViewState>();

function getVimState(view: EditorView): VimViewState {
  let st = vimStates.get(view);
  if (!st) {
    st = {
      mode: 'normal',
      pending: null,
      register: '',
      linewise: false,
      labelEl: null,
      pendingEl: null,
    };
    vimStates.set(view, st);
  }
  return st;
}

function syncVimUi(view: EditorView, st: VimViewState): void {
  view.dom.classList.toggle('cm-vim-normal', st.mode === 'normal');
  view.dom.classList.toggle('cm-vim-insert', st.mode === 'insert');
  view.dom.classList.toggle('cm-vim-visual', st.mode === 'visual');
  if (st.labelEl) {
    st.labelEl.textContent = `-- ${st.mode.toUpperCase()} --`;
  }
  if (st.pendingEl) {
    st.pendingEl.textContent = st.pending ?? '';
  }
}

function firstNonWhitespacePos(view: EditorView, pos: number): number {
  const line = view.state.doc.lineAt(pos);
  const match = line.text.match(/^\s*/);
  return line.from + (match ? match[0].length : 0);
}

function createVimPanel(view: EditorView): Panel {
  const st = getVimState(view);
  const dom = document.createElement('div');
  dom.className = 'cm-vim-panel';

  const labelEl = document.createElement('span');
  labelEl.className = 'cm-vim-mode-label';
  const pendingEl = document.createElement('span');
  pendingEl.className = 'cm-vim-pending-label';

  dom.appendChild(labelEl);
  dom.appendChild(pendingEl);

  st.labelEl = labelEl;
  st.pendingEl = pendingEl;
  syncVimUi(view, st);

  return {
    dom,
    destroy() {
      view.dom.classList.remove('cm-vim-normal', 'cm-vim-insert', 'cm-vim-visual');
      st.labelEl = null;
      st.pendingEl = null;
    },
  };
}

const vimTheme = EditorView.theme({
  '.cm-vim-panel': {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '2px 12px',
    fontSize: '11px',
    fontFamily: 'var(--font-monospace)',
    color: 'var(--text-muted)',
    backgroundColor: 'var(--background-secondary)',
    borderTop: '1px solid var(--background-modifier-border)',
    userSelect: 'none',
  },
  '&.cm-vim-normal .cm-cursor': {
    borderLeftWidth: '0.55em',
    opacity: '0.75',
  },
});

export function createVimExtension(): Extension {
  return [
    vimTheme,
    showPanel.of(createVimPanel),
    Prec.highest(
      EditorView.domEventHandlers({
        keydown(event, view) {
          if (event.isComposing || view.state.readOnly) return false;
          const st = getVimState(view);

          const isCtrlBracket =
            event.ctrlKey && !event.altKey && !event.metaKey && event.key === '[';
          if (event.key === 'Escape' || isCtrlBracket) {
            if (st.mode !== 'normal' || st.pending !== null) {
              const sel = view.state.selection.main;
              if (!sel.empty) {
                view.dispatch({ selection: EditorSelection.cursor(sel.head) });
              }
              st.mode = 'normal';
              st.pending = null;
              syncVimUi(view, st);
              event.preventDefault();
              return true;
            }
            return false;
          }

          if (st.mode === 'insert') {
            return false;
          }

          // Allow Ctrl+r for redo in normal mode; pass all other Ctrl/Cmd/Alt shortcuts through
          if (event.ctrlKey || event.metaKey || event.altKey) {
            if (
              st.mode === 'normal' &&
              event.ctrlKey &&
              !event.metaKey &&
              !event.altKey &&
              event.key.toLowerCase() === 'r'
            ) {
              redo(view);
              event.preventDefault();
              return true;
            }
            return false;
          }

          const key = event.key;
          if (
            key === 'Shift' ||
            key === 'Control' ||
            key === 'Alt' ||
            key === 'Meta' ||
            key === 'CapsLock'
          ) {
            return false;
          }

          const sel = view.state.selection.main;
          const line = view.state.doc.lineAt(sel.head);

          // Multi-key sequences (gg, dd, cc, yy, ZZ)
          if (st.pending !== null) {
            const prefix = st.pending;
            st.pending = null;
            if (prefix === 'g' && key === 'g') {
              if (st.mode === 'visual') selectDocStart(view);
              else cursorDocStart(view);
            } else if (prefix === 'Z' && key === 'Z') {
              void useVaultStore.getState().saveCurrentFile();
            } else if (prefix === 'd' && key === 'd') {
              st.register = line.text;
              st.linewise = true;
              const from = line.from > 0 && line.to === view.state.doc.length ? line.from - 1 : line.from;
              const to = line.to < view.state.doc.length ? line.to + 1 : line.to;
              const nextCursor = Math.min(line.from, Math.max(0, view.state.doc.length - (to - from)));
              view.dispatch({
                changes: { from, to, insert: '' },
                selection: EditorSelection.cursor(nextCursor),
                scrollIntoView: true,
              });
            } else if (prefix === 'c' && key === 'c') {
              st.register = line.text;
              st.linewise = false;
              const indent = (line.text.match(/^\s*/) || [''])[0];
              view.dispatch({
                changes: { from: line.from, to: line.to, insert: indent },
                selection: EditorSelection.cursor(line.from + indent.length),
                scrollIntoView: true,
              });
              st.mode = 'insert';
            } else if (prefix === 'y' && key === 'y') {
              st.register = line.text;
              st.linewise = true;
            }
            syncVimUi(view, st);
            event.preventDefault();
            return true;
          }

          if (st.mode === 'visual') {
            let handled = true;
            switch (key) {
              case 'h':
              case 'ArrowLeft':
              case 'Backspace':
                selectCharLeft(view);
                break;
              case 'l':
              case 'ArrowRight':
                selectCharRight(view);
                break;
              case 'j':
              case 'ArrowDown':
              case 'Enter':
                selectLineDown(view);
                break;
              case 'Tab':
                // No-op in Vim; consumed so the editor's Tab keymap doesn't indent
                break;
              case 'k':
              case 'ArrowUp':
                selectLineUp(view);
                break;
              case 'w':
                selectGroupForward(view);
                break;
              case 'b':
                selectGroupBackward(view);
                break;
              case '0':
                selectLineBoundaryBackward(view);
                break;
              case '^':
                view.dispatch({
                  selection: EditorSelection.range(sel.anchor, firstNonWhitespacePos(view, sel.head)),
                  scrollIntoView: true,
                });
                break;
              case '$':
                selectLineBoundaryForward(view);
                break;
              case 'G':
                selectDocEnd(view);
                break;
              case 'g':
                st.pending = 'g';
                break;
              case 'v':
                view.dispatch({ selection: EditorSelection.cursor(sel.head) });
                st.mode = 'normal';
                break;
              case 'y':
                st.register = view.state.sliceDoc(sel.from, sel.to);
                st.linewise = false;
                view.dispatch({ selection: EditorSelection.cursor(sel.from) });
                st.mode = 'normal';
                break;
              case 'd':
              case 'x':
                st.register = view.state.sliceDoc(sel.from, sel.to);
                st.linewise = false;
                view.dispatch({
                  changes: { from: sel.from, to: sel.to, insert: '' },
                  selection: EditorSelection.cursor(sel.from),
                });
                st.mode = 'normal';
                break;
              case 'c':
                st.register = view.state.sliceDoc(sel.from, sel.to);
                st.linewise = false;
                view.dispatch({
                  changes: { from: sel.from, to: sel.to, insert: '' },
                  selection: EditorSelection.cursor(sel.from),
                });
                st.mode = 'insert';
                break;
              default:
                handled = key.length === 1;
                break;
            }
            if (handled) {
              syncVimUi(view, st);
              event.preventDefault();
              return true;
            }
            return false;
          }

          // Normal mode
          let handled = true;
          switch (key) {
            case 'h':
            case 'ArrowLeft':
            case 'Backspace':
              cursorCharLeft(view);
              break;
            case 'l':
            case 'ArrowRight':
              cursorCharRight(view);
              break;
            case 'j':
            case 'ArrowDown':
            case 'Enter':
              cursorLineDown(view);
              break;
            case 'Tab':
              // No-op in Vim; consumed so the editor's Tab keymap doesn't indent
              break;
            case 'k':
            case 'ArrowUp':
              cursorLineUp(view);
              break;
            case 'w':
              cursorGroupForward(view);
              break;
            case 'b':
              cursorGroupBackward(view);
              break;
            case '0':
              cursorLineBoundaryBackward(view);
              break;
            case '^':
              view.dispatch({
                selection: EditorSelection.cursor(firstNonWhitespacePos(view, sel.head)),
                scrollIntoView: true,
              });
              break;
            case '$':
              cursorLineBoundaryForward(view);
              break;
            case 'G':
              cursorDocEnd(view);
              break;
            case 'g':
            case 'd':
            case 'c':
            case 'y':
            case 'Z':
              st.pending = key;
              break;
            case 'i':
              st.mode = 'insert';
              break;
            case 'a':
              view.dispatch({
                selection: EditorSelection.cursor(Math.min(line.to, sel.head + 1)),
              });
              st.mode = 'insert';
              break;
            case 'I':
              view.dispatch({
                selection: EditorSelection.cursor(firstNonWhitespacePos(view, sel.head)),
              });
              st.mode = 'insert';
              break;
            case 'A':
              view.dispatch({ selection: EditorSelection.cursor(line.to) });
              st.mode = 'insert';
              break;
            case 'o': {
              const indent = (line.text.match(/^\s*/) || [''])[0];
              const ins = `\n${indent}`;
              view.dispatch({
                changes: { from: line.to, to: line.to, insert: ins },
                selection: EditorSelection.cursor(line.to + ins.length),
                scrollIntoView: true,
              });
              st.mode = 'insert';
              break;
            }
            case 'O': {
              const indent = (line.text.match(/^\s*/) || [''])[0];
              const ins = `${indent}\n`;
              view.dispatch({
                changes: { from: line.from, to: line.from, insert: ins },
                selection: EditorSelection.cursor(line.from + indent.length),
                scrollIntoView: true,
              });
              st.mode = 'insert';
              break;
            }
            case 'v':
              st.mode = 'visual';
              break;
            case 'x':
              if (sel.head < line.to) {
                st.register = view.state.sliceDoc(sel.head, sel.head + 1);
                st.linewise = false;
                view.dispatch({
                  changes: { from: sel.head, to: sel.head + 1, insert: '' },
                });
              }
              break;
            case 'D':
              st.register = view.state.sliceDoc(sel.head, line.to);
              st.linewise = false;
              view.dispatch({
                changes: { from: sel.head, to: line.to, insert: '' },
              });
              break;
            case 'C':
              st.register = view.state.sliceDoc(sel.head, line.to);
              st.linewise = false;
              view.dispatch({
                changes: { from: sel.head, to: line.to, insert: '' },
              });
              st.mode = 'insert';
              break;
            case 'p':
              if (st.register) {
                if (st.linewise) {
                  const ins = `\n${st.register}`;
                  view.dispatch({
                    changes: { from: line.to, to: line.to, insert: ins },
                    selection: EditorSelection.cursor(line.to + 1),
                    scrollIntoView: true,
                  });
                } else {
                  const at = Math.min(line.to, sel.head + 1);
                  view.dispatch({
                    changes: { from: at, to: at, insert: st.register },
                    selection: EditorSelection.cursor(at + Math.max(0, st.register.length - 1)),
                  });
                }
              }
              break;
            case 'P':
              if (st.register) {
                if (st.linewise) {
                  const ins = `${st.register}\n`;
                  view.dispatch({
                    changes: { from: line.from, to: line.from, insert: ins },
                    selection: EditorSelection.cursor(line.from),
                    scrollIntoView: true,
                  });
                } else {
                  view.dispatch({
                    changes: { from: sel.head, to: sel.head, insert: st.register },
                    selection: EditorSelection.cursor(
                      sel.head + Math.max(0, st.register.length - 1)
                    ),
                  });
                }
              }
              break;
            case 'u':
              undo(view);
              break;
            default:
              handled = key.length === 1;
              break;
          }

          if (handled) {
            syncVimUi(view, st);
            event.preventDefault();
            return true;
          }
          return false;
        },
      })
    ),
  ];
}
