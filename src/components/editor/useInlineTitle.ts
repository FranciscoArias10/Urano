import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import type { useVaultStore } from '../../stores/vaultStore';
import type { useT } from '../../stores/localeStore';
import type { useNoticeStore } from '../common/Notice';
import type { FileItem } from '../../types';
import {
  normalizeFileNameInput,
  stripInlineTitleNewlines,
  validateFileName,
} from '../../utils/fileNameValidation';
import { getRelativeVaultPath, normalizePath } from '../../utils/pathUtils';

type NoticeStore = ReturnType<typeof useNoticeStore.getState>;

interface InlineTitleOptions {
  activeFile: string | null;
  activeVault: string | null;
  activeFileName: string | null;
  fileTree: FileItem[];
  renameNoteWithLinkRefactor: ReturnType<typeof useVaultStore.getState>['renameNoteWithLinkRefactor'];
  upsertNotice: NoticeStore['upsertNotice'];
  removeNotice: NoticeStore['removeNotice'];
  t: ReturnType<typeof useT>;
  viewRef: React.MutableRefObject<EditorView | null>;
  inlineTitleRef: React.RefObject<HTMLInputElement>;
}

/**
 * The note's inline title (.inline-title): a draft edited without renaming on every
 * keystroke, live file-name validation, and rename on Enter / Tab / ArrowDown / blur.
 */
export function useInlineTitle({
  activeFile,
  activeVault,
  activeFileName,
  fileTree,
  renameNoteWithLinkRefactor,
  upsertNotice,
  removeNotice,
  t,
  viewRef,
  inlineTitleRef,
}: InlineTitleOptions) {
  const isRenamingTitleRef = useRef<boolean>(false);
  const skipNextTitleBlurRef = useRef(false);
  const INLINE_TITLE_NOTICE_ID = 'inline-title-validation';

  const cleanTitle = useMemo(() => {
    if (activeFile) {
      const rel = getRelativeVaultPath(activeFile, activeVault || '');
      const parts = rel.split('/').filter(Boolean);
      const name = parts.pop() || '';
      return name.replace(/\.(md|canvas|base)$/i, '') || name;
    }
    return activeFileName ? activeFileName.replace(/\.(md|canvas|base)$/i, '') : t('common.untitled');
  }, [activeFile, activeVault, activeFileName, t]);

  const activeNoteExtension = useMemo(() => {
    if (!activeFile) return '.md';
    const norm = normalizePath(activeFile);
    const last = norm.split('/').pop() || '';
    const dot = last.lastIndexOf('.');
    return dot > 0 ? last.slice(dot) : '.md';
  }, [activeFile]);

  // Estado local para edición de título sin renombrar en cada pulsación
  const [draftTitle, setDraftTitle] = useState(cleanTitle);
  const [hasInlineTitleError, setHasInlineTitleError] = useState(false);

  // Sincronización bidireccional: si el archivo se renombra o cambia la nota activa, actualizar draftTitle y limpiar avisos
  useEffect(() => {
    setDraftTitle(cleanTitle);
    setHasInlineTitleError(false);
    removeNotice(INLINE_TITLE_NOTICE_ID);
  }, [cleanTitle, activeFile, removeNotice]);

  const updateInlineTitleLiveFeedback = (rawVal: string) => {
    if (!activeFile || !activeFile.trim()) return;
    const live = validateFileName(rawVal, {
      allowEmpty: true,
      extension: activeNoteExtension,
      currentPath: activeFile,
      existingItems: fileTree,
    });
    if (!live.valid && live.error) {
      setHasInlineTitleError(true);
      upsertNotice(INLINE_TITLE_NOTICE_ID, live.error, 4000, 'error');
    } else if (live.warning) {
      setHasInlineTitleError(false);
      upsertNotice(INLINE_TITLE_NOTICE_ID, live.warning, 4000, 'warning');
    } else {
      setHasInlineTitleError(false);
      removeNotice(INLINE_TITLE_NOTICE_ID);
    }
  };

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVal = stripInlineTitleNewlines(e.target.value);
    setDraftTitle(nextVal);
    updateInlineTitleLiveFeedback(nextVal);
  };

  const handleTitlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData?.getData('text/plain') ?? '';
    if (/[\r\n]/.test(pasted)) {
      e.preventDefault();
      const input = e.currentTarget;
      const start = input.selectionStart ?? draftTitle.length;
      const end = input.selectionEnd ?? draftTitle.length;
      const cleanPaste = stripInlineTitleNewlines(pasted);
      const nextVal = `${draftTitle.slice(0, start)}${cleanPaste}${draftTitle.slice(end)}`;
      setDraftTitle(nextVal);
      updateInlineTitleLiveFeedback(nextVal);
      const caret = start + cleanPaste.length;
      requestAnimationFrame(() => {
        input.setSelectionRange(caret, caret);
      });
    }
  };

  const commitInlineTitleRename = async (): Promise<boolean> => {
    if (!activeFile || !activeFile.trim() || isRenamingTitleRef.current) return true;
    const newTitle = normalizeFileNameInput(draftTitle);

    // Si el usuario deja el nombre vacío al renombrar, revertir silenciosamente al nombre anterior
    if (!newTitle) {
      removeNotice(INLINE_TITLE_NOTICE_ID);
      setHasInlineTitleError(false);
      setDraftTitle(cleanTitle);
      return true;
    }

    if (newTitle === cleanTitle) {
      removeNotice(INLINE_TITLE_NOTICE_ID);
      setHasInlineTitleError(false);
      if (draftTitle !== cleanTitle) {
        setDraftTitle(cleanTitle);
      }
      return true;
    }

    const preCheck = validateFileName(newTitle, {
      extension: activeNoteExtension,
      currentPath: activeFile,
      existingItems: fileTree,
    });
    if (!preCheck.valid) {
      upsertNotice(
        INLINE_TITLE_NOTICE_ID,
        preCheck.error || t('editor.notices.invalidFileName'),
        4000,
        'error'
      );
      setHasInlineTitleError(false);
      setDraftTitle(cleanTitle);
      return false;
    }

    isRenamingTitleRef.current = true;
    try {
      const result = await renameNoteWithLinkRefactor(activeFile, newTitle);
      if (!result.success) {
        upsertNotice(
          INLINE_TITLE_NOTICE_ID,
          result.error || t('editor.notices.invalidFileName'),
          4000,
          'error'
        );
        setHasInlineTitleError(false);
        setDraftTitle(cleanTitle);
        return false;
      }
      setHasInlineTitleError(false);
      if (!preCheck.warning) {
        removeNotice(INLINE_TITLE_NOTICE_ID);
      }
      return true;
    } finally {
      isRenamingTitleRef.current = false;
    }
  };

  // Handle .inline-title keyboard events (Enter / Tab / ArrowDown / Escape)
  const handleTitleKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!activeFile || !activeFile.trim() || e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' || e.key === 'Tab' || e.key === 'ArrowDown') {
      e.preventDefault();
      const ok = await commitInlineTitleRename();
      if (!ok) return;

      // Smoothly transition focus to beginning of CodeMirror 6 editor without double-committing on blur
      skipNextTitleBlurRef.current = true;
      if (viewRef.current) {
        viewRef.current.focus();
        viewRef.current.dispatch({
          selection: { anchor: 0, head: 0 },
          scrollIntoView: true,
        });
      }
      setTimeout(() => {
        skipNextTitleBlurRef.current = false;
      }, 0);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      skipNextTitleBlurRef.current = true;
      removeNotice(INLINE_TITLE_NOTICE_ID);
      setHasInlineTitleError(false);
      setDraftTitle(cleanTitle);
      if (viewRef.current) {
        viewRef.current.focus();
      } else {
        inlineTitleRef.current?.blur();
      }
      setTimeout(() => {
        skipNextTitleBlurRef.current = false;
      }, 0);
    }
  };

  // Handle .inline-title onBlur (auto-commit rename or revert cleanly)
  const handleTitleBlur = async () => {
    if (skipNextTitleBlurRef.current) {
      skipNextTitleBlurRef.current = false;
      return;
    }
    await commitInlineTitleRename();
  };

  return {
    cleanTitle,
    draftTitle,
    hasInlineTitleError,
    handleTitleChange,
    handleTitlePaste,
    handleTitleKeyDown,
    handleTitleBlur,
  };
}
