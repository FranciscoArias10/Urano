import { Annotation } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

/** Marks transactions that sync the document from outside (they must not mark the note dirty). */
export const externalSyncAnnotation = Annotation.define<boolean>();

// Module-level reference to the active EditorView
let globalActiveEditorView: EditorView | null = null;
export const getActiveEditorView = (): EditorView | null => {
  return globalActiveEditorView || (window as any).__uranoEditorView || null;
};

/** Makes `view` the active editor (module reference and `window.__uranoEditorView`). */
export const setActiveEditorView = (view: EditorView): void => {
  globalActiveEditorView = view;
  (window as any).__uranoEditorView = view;
};

/** Drops the active editor references that still point at `view`. */
export const clearActiveEditorView = (view: EditorView): void => {
  if (globalActiveEditorView === view) {
    globalActiveEditorView = null;
  }
  if ((window as any).__uranoEditorView === view) {
    (window as any).__uranoEditorView = null;
  }
};
