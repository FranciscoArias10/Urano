import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  EditorState,
  EditorSelection,
  Compartment,
  Transaction,
} from '@codemirror/state';
import {
  EditorView,
  lineNumbers,
} from '@codemirror/view';
import {
  history,
  deleteLine,
} from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { useSettingsStore } from '../../stores/settingsStore';
import { languages } from '@codemirror/language-data';
import { uranoTheme, uranoSyntax } from '../../editor/theme';
import {
  createImageDropPasteHandler,
  copyImageBlobToClipboard,
  loadImageBlobFromSource,
  getImageWidgetState,
  type ImageEmbedInfo,
} from '../../editor/imageExtension';
import { triggerSpellCheckEffect } from '../../editor/spellcheckExtension';
import {
  clearPendingEditorJump,
  computeJumpSelectionInDoc,
  peekPendingEditorJump,
  PendingEditorJump,
  URANO_EDITOR_JUMP_EVENT,
} from '../search/searchEngine';
import { themeService } from '../../services/themeService';
import { invoke } from '@tauri-apps/api/core';
import { useVaultStore } from '../../stores/vaultStore';
import { FILE_RENAMED_EVENT } from '../../services/linkRefactorService';
import {
  normalizeFileNameInput,
  stripInlineTitleNewlines,
  validateFileName,
} from '../../utils/fileNameValidation';
import { confirmDialog } from '../../utils/confirmDialog';
import { getHeadingSectionAtPos } from '../../services/noteComposerService';
import { getRelativeVaultPath, isPathExcluded, isSamePath, normalizePath } from '../../utils/pathUtils';
import { formatVaultLink } from '../../utils/linkFormatUtils';
import { UranoMenu, MenuItemData } from '../common/UranoMenu';
import { useNoticeStore } from '../common/Notice';
import { useT } from '../../stores/localeStore';
import { ImageLightbox } from '../common/ImageLightbox';
import { FileItem } from '../../types';
import { ReadingView } from './ReadingView';
import { EmbeddedBacklinks } from '../backlinks/EmbeddedBacklinks';
import {
  externalSyncAnnotation,
  getActiveEditorView,
  setActiveEditorView,
  clearActiveEditorView,
} from './activeEditorView';
import {
  buildFoldingExtensions,
  buildReadableLineLengthExtension,
  createIndentGuidesExtension,
  buildEditorSettingsExtensions,
  createBaseKeymap,
  buildLivePreviewExtensions as createLivePreviewExtensions,
} from './editorExtensions';
import { createEditorCommands } from './editorCommands';
import {
  FileText,
  Highlighter,
  Bold,
  Italic,
  Strikethrough,
  Code,
  MessageSquare,
  Sigma,
  Link,
  ExternalLink,
  PlusCircle,
  Columns,
  Copy,
  Scissors,
  Table,
  Minus,
  Paintbrush,
  Pilcrow,
  ListPlus,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  List,
  ListOrdered,
  ListTodo,
  Quote,
  Search,
  FolderInput,
  Eraser,
  ClipboardCheck,
  ClipboardType,
  SquareDashed,
  FilePen,
  SquareSigma,
  TableProperties,
  FileImage,
  ImageMinus,
  Trash2,
  Repeat,
  BookPlus,
} from 'lucide-react';

interface EditorProps {
  onWikilinkClick: (noteName: string) => void;
  onOpenInNewTab?: (noteName: string) => void;
  onOpenToRight?: (noteName: string) => void;
  onStatsChange?: (stats: { words: number; chars: number }) => void;
  /** Controlled view mode (driven by the .view-header action button / Ctrl+E) */
  viewMode?: 'live-preview' | 'reading' | 'source';
}

export { getActiveEditorView };

export const Editor: React.FC<EditorProps> = ({
  onWikilinkClick,
  onOpenInNewTab,
  onOpenToRight,
  onStatsChange,
  viewMode,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const currentPathRef = useRef<string | null>(null);
  const inlineTitleRef = useRef<HTMLInputElement>(null);
  const lastDispatchedDocRef = useRef<string>('');
  const isRenamingTitleRef = useRef<boolean>(false);

  // Independent CodeMirror 6 Compartments for dynamic reconfiguration without recreating the view
  const livePreviewCompartment = useRef(new Compartment());
  const lineNumbersCompartment = useRef(new Compartment());
  const foldingCompartment = useRef(new Compartment());
  const readableLineLengthCompartment = useRef(new Compartment());
  const indentGuidesCompartment = useRef(new Compartment());
  const rtlCompartment = useRef(new Compartment());
  const editorSettingsCompartment = useRef(new Compartment());

  const showLineNumbers = useSettingsStore((st) => st.settings.showLineNumbers);
  const foldHeading = useSettingsStore((st) => st.settings.foldHeading);
  const foldIndent = useSettingsStore((st) => st.settings.foldIndent);
  const readableLineLength = useSettingsStore((st) => st.settings.readableLineLength);
  const showIndentationGuides = useSettingsStore(
    (st) => st.settings.showIndentationGuides
  );
  const rightToLeft = useSettingsStore((st) => st.settings.rightToLeft);
  const tabSize = useSettingsStore((st) => st.settings.tabSize);
  const indentUsingTabs = useSettingsStore(
    (st) => st.settings.indentUsingTabs
  );
  const smartIndentLists = useSettingsStore(
    (st) => st.settings.smartIndentLists
  );
  const spellcheck = useSettingsStore((st) => st.settings.spellcheck);
  const language = useSettingsStore((st) => st.settings.language);
  const customDictionary = useSettingsStore((st) => st.settings.customDictionary);
  const strictLineBreaks = useSettingsStore((st) => st.settings.strictLineBreaks);
  const showInlineTitle = useSettingsStore((st) => st.settings.showInlineTitle);
  const autoPairBrackets = useSettingsStore((st) => st.settings.autoPairBrackets);
  const autoPairMarkdown = useSettingsStore((st) => st.settings.autoPairMarkdown);
  const vimMode = useSettingsStore((st) => st.settings.vimMode);
  const propertiesInDocument = useSettingsStore((st) => st.settings.propertiesInDocument);
  const backlinkPluginEnabled = Boolean(
    useSettingsStore((st) => st.settings.corePlugins.backlink)
  );
  const backlinkInDocument = useSettingsStore((st) => st.settings.backlinkInDocument);

  const indentGuidesExtension = useMemo(() => createIndentGuidesExtension(), []);

  const editorMode = viewMode ?? 'live-preview';
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: MenuItemData[];
  } | null>(null);

  // Full-screen image lightbox state (Urano `showImage`)
  const [lightbox, setLightbox] = useState<{
    images: { src: string; alt?: string; filePath?: string }[];
    activeIndex: number;
  } | null>(null);

  // Latest lightbox opener, kept in a ref so the CodeMirror extension (created
  // once per note) always dispatches to the current handler without re-creating
  // the editor.
  const zoomHandlerRef = useRef<(info: ImageEmbedInfo, src: string) => void>(() => {});

  // Quick font size adjustment via Ctrl + Wheel when baseFontSizeAction is enabled
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if ((e.ctrlKey || e.metaKey) && useSettingsStore.getState().settings.baseFontSizeAction) {
        e.preventDefault();
        e.stopPropagation();
        const delta = e.deltaY < 0 ? 1 : -1;
        const current = useSettingsStore.getState().settings.baseFontSize || 16;
        const next = Math.max(10, Math.min(30, current + delta));
        if (next !== current) {
          useSettingsStore.getState().setSetting('baseFontSize', next);
          useSettingsStore.getState().setSetting('editorFontSize', next);
          const s = useSettingsStore.getState().settings;
          themeService.applyFonts({
            fontSize: next,
            interfaceFont: s.interfaceFontFamily,
            textFont: s.textFontFamily,
            monoFont: s.monospaceFontFamily,
          });
        }
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  // Every Live Preview decoration (Source Mode keeps only source-mode wikilinks)
  const buildLivePreviewExtensions = (mode: typeof editorMode) =>
    createLivePreviewExtensions(mode, { onWikilinkClick, onOpenInNewTab, zoomHandlerRef });

  // Floating [[ Wikilink suggestion autocompletion state
  const [showSuggest, setShowSuggest] = useState(false);
  const [suggestQuery, setSuggestQuery] = useState('');
  const [suggestIndex, setSuggestIndex] = useState(0);
  const [suggestCoords, setSuggestCoords] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  const {
    activeVault,
    activeFile,
    activeFileName,
    fileContent,
    fileTree,
    updateContent,
    isDirty,
    saveCurrentFile,
    deleteItem,
    renameNoteWithLinkRefactor,
    autoFocusTitle,
    setAutoFocusTitle,
    shouldSelectTitleOnOpen,
    setShouldSelectTitleOnOpen,
    embeddedBacklinksOverrides,
    isLoading,
  } = useVaultStore();

  const normActiveFile = activeFile ? normalizePath(activeFile) : '';
  const isMarkdownNote = Boolean(normActiveFile && normActiveFile.toLowerCase().endsWith('.md'));
  const showEmbeddedBacklinks =
    backlinkPluginEnabled &&
    isMarkdownNote &&
    (normActiveFile in embeddedBacklinksOverrides
      ? embeddedBacklinksOverrides[normActiveFile]
      : backlinkInDocument);

  const { showNotice, upsertNotice, removeNotice } = useNoticeStore();
  const t = useT();
  const skipNextTitleBlurRef = useRef(false);
  const INLINE_TITLE_NOTICE_ID = 'inline-title-validation';

  // Synchronize CodeMirror buffer immediately before or upon switching to 'reading' mode,
  // and request a layout measure when switching back to editing mode.
  useEffect(() => {
    if (editorMode === 'reading' && viewRef.current) {
      const liveDoc = viewRef.current.state.doc.toString();
      if (liveDoc !== fileContent) {
        lastDispatchedDocRef.current = liveDoc;
        updateContent(liveDoc);
      }
    } else if (editorMode !== 'reading' && viewRef.current) {
      viewRef.current.requestMeasure();
    }
  }, [editorMode]);

  // Handle task checklist toggling from reading mode
  const handleTaskToggle = (lineIndex: number, newChecked: boolean) => {
    const currentDoc = viewRef.current ? viewRef.current.state.doc.toString() : fileContent;
    const lines = currentDoc.split('\n');
    if (lineIndex >= 0 && lineIndex < lines.length) {
      const originalLine = lines[lineIndex];
      const updatedLine = originalLine.replace(
        /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])/,
        `$1${newChecked ? 'x' : ' '}$3`
      );
      if (updatedLine === originalLine) return;
      lines[lineIndex] = updatedLine;
      const newDoc = lines.join('\n');
      lastDispatchedDocRef.current = newDoc;
      updateContent(newDoc);
      if (viewRef.current) {
        viewRef.current.dispatch({
          changes: { from: 0, to: viewRef.current.state.doc.length, insert: newDoc },
          annotations: [externalSyncAnnotation.of(true)],
        });
      }
    }
  };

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

  // Compute available notes for autocompletion (respecting userIgnoreFilters & newLinkFormat)
  const userIgnoreFilters = useSettingsStore((s) => s.settings.userIgnoreFilters) || [];
  const availableNotes = useMemo(() => {
    const rawItems: Array<{ baseName: string; relPath: string; fullPath: string }> = [];
    const nameCounts = new Map<string, number>();
    const traverse = (items: FileItem[]) => {
      for (const item of items) {
        if (!item.isDir && /\.(md|markdown)$/i.test(item.name)) {
          if (!isPathExcluded(item.path, userIgnoreFilters)) {
            const baseName = item.name.replace(/\.(md|markdown)$/i, '');
            const relPath = activeVault
              ? getRelativeVaultPath(item.path, activeVault).replace(/\.(md|markdown)$/i, '')
              : baseName;
            rawItems.push({ baseName, relPath, fullPath: item.path });
            const key = baseName.toLowerCase();
            nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
          }
        }
        if (item.children) traverse(item.children);
      }
    };
    traverse(fileTree);
    const q = suggestQuery.toLowerCase();
    return rawItems
      .filter(
        (entry) =>
          entry.baseName.toLowerCase().includes(q) || entry.relPath.toLowerCase().includes(q)
      )
      .map((entry) => ({
        ...entry,
        label:
          (nameCounts.get(entry.baseName.toLowerCase()) || 0) > 1
            ? entry.relPath
            : entry.baseName,
      }));
  }, [fileTree, activeVault, suggestQuery, userIgnoreFilters]);

  // Report stats to parent / status bar
  useEffect(() => {
    const words = fileContent.trim() ? fileContent.trim().split(/\s+/).length : 0;
    const chars = fileContent.length;
    onStatsChange?.({ words, chars });
  }, [fileContent, onStatsChange]);

  // Silent automatic save with 1.2s debounce (Urano 1:1)
  useEffect(() => {
    if (!isDirty || !activeFile || !activeFile.trim()) return;
    const timer = setTimeout(() => {
      saveCurrentFile();
    }, 1200);
    return () => clearTimeout(timer);
  }, [fileContent, isDirty, activeFile, saveCurrentFile]);

  // Auto-focus y selección completa de "Untitled" en .inline-title al crear una nota nueva
  useEffect(() => {
    if ((shouldSelectTitleOnOpen || autoFocusTitle) && inlineTitleRef.current) {
      inlineTitleRef.current.focus();
      inlineTitleRef.current.select();
      setShouldSelectTitleOnOpen(false);
      setAutoFocusTitle(false);
    }
  }, [shouldSelectTitleOnOpen, autoFocusTitle, activeFile, setShouldSelectTitleOnOpen, setAutoFocusTitle]);

  // Keep currentPathRef synced on file renames so editor state and Ctrl+Z history survive rename
  useEffect(() => {
    const handleFileRenamed = (e: Event) => {
      const detail = (e as CustomEvent<{ oldPath?: string; newPath?: string }>).detail;
      if (!detail?.oldPath || !detail?.newPath) return;
      if (currentPathRef.current && isSamePath(currentPathRef.current, detail.oldPath)) {
        currentPathRef.current = detail.newPath;
      }
    };
    window.addEventListener(FILE_RENAMED_EVENT, handleFileRenamed);
    return () => window.removeEventListener(FILE_RENAMED_EVENT, handleFileRenamed);
  }, []);

  // Destroy CodeMirror instance on unmount
  useEffect(() => {
    return () => {
      if (viewRef.current) {
        const view = viewRef.current;
        clearActiveEditorView(view);
        view.destroy();
        viewRef.current = null;
        currentPathRef.current = null;
      }
    };
  }, []);

  // Create or switch editor document
  useEffect(() => {
    const destroyExistingView = () => {
      if (viewRef.current) {
        const prev = viewRef.current;
        clearActiveEditorView(prev);
        prev.destroy();
        viewRef.current = null;
      }
    };

    if (!editorRef.current || !activeFile) {
      destroyExistingView();
      currentPathRef.current = null;
      return;
    }

    if (isLoading) {
      if (
        viewRef.current &&
        currentPathRef.current &&
        !isSamePath(currentPathRef.current, activeFile)
      ) {
        destroyExistingView();
        currentPathRef.current = null;
      }
      return;
    }

    // If activeFile matches the already-mounted EditorView (e.g. after inline rename), keep state & Ctrl+Z history
    if (
      viewRef.current &&
      currentPathRef.current &&
      isSamePath(currentPathRef.current, activeFile)
    ) {
      currentPathRef.current = activeFile;
      return;
    }

    destroyExistingView();
    currentPathRef.current = activeFile;

    const state = EditorState.create({
      doc: fileContent,
      extensions: [
        history(),
        createBaseKeymap(),
        markdown({ codeLanguages: languages }),
        uranoTheme,
        uranoSyntax,
        // Dynamic Compartments for Live Preview, Line Numbers, Folding, Line Length, Indent Guides, RTL & Settings
        livePreviewCompartment.current.of(buildLivePreviewExtensions(editorMode)),
        lineNumbersCompartment.current.of(showLineNumbers ? [lineNumbers()] : []),
        foldingCompartment.current.of(buildFoldingExtensions(foldHeading, foldIndent)),
        readableLineLengthCompartment.current.of(
          buildReadableLineLengthExtension(readableLineLength)
        ),
        indentGuidesCompartment.current.of(
          showIndentationGuides ? [indentGuidesExtension] : []
        ),
        rtlCompartment.current.of(
          rightToLeft ? [EditorView.theme({ '&': { direction: 'rtl' } })] : []
        ),
        editorSettingsCompartment.current.of(
          buildEditorSettingsExtensions({
            tabSize,
            indentUsingTabs,
            spellcheck,
            language,
            autoPairBrackets,
            autoPairMarkdown,
            smartIndentLists,
            vimMode,
          })
        ),
        createImageDropPasteHandler(),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            const isExternalSync = update.transactions.some((tr) =>
              Boolean(tr.annotation(externalSyncAnnotation))
            );
            const newDoc = update.state.doc.toString();
            lastDispatchedDocRef.current = newDoc;
            if (!isExternalSync) {
              updateContent(newDoc);
            }
          }

          // Check [[ wikilink autocompletion only on doc/selection changes so async
          // decoration effects (e.g. spellcheck) never reset the active suggestion index.
          if (update.docChanged || update.selectionSet) {
            const sel = update.state.selection.main;
            if (sel.empty) {
              const pos = sel.head;
              const line = update.state.doc.lineAt(pos);
              const textBefore = line.text.slice(0, pos - line.from);
              const openIdx = textBefore.lastIndexOf('[[');

              if (openIdx !== -1 && !textBefore.slice(openIdx).includes(']]')) {
                const query = textBefore.slice(openIdx + 2);
                setSuggestQuery((prev) => {
                  if (prev !== query) {
                    setSuggestIndex(0);
                  }
                  return query;
                });
                setShowSuggest(true);

                const coords = update.view.coordsAtPos(pos);
                if (coords) {
                  setSuggestCoords({
                    top: coords.bottom + 6,
                    left: Math.max(20, Math.min(coords.left, window.innerWidth - 280)),
                  });
                }
              } else {
                setShowSuggest(false);
              }
            } else {
              setShowSuggest(false);
            }
          }
        }),
      ],
    });

    const view = new EditorView({
      state,
      parent: editorRef.current,
    });

    viewRef.current = view;
    setActiveEditorView(view);
    lastDispatchedDocRef.current = fileContent;

    const initialJump = peekPendingEditorJump(activeFile);
    if (initialJump) {
      requestAnimationFrame(() => {
        if (viewRef.current === view) {
          const { anchor, head } = computeJumpSelectionInDoc(view.state.doc, initialJump);
          clearPendingEditorJump(initialJump.requestId);
          view.dispatch({
            selection: { anchor, head },
            effects: EditorView.scrollIntoView(EditorSelection.range(anchor, head), {
              y: 'center',
            }),
          });
          view.focus();
        }
      });
    }
  }, [activeFile, isLoading]);

  // Jump to line/column when clicking a match in Global Search (same note or after leaving Reading View)
  useEffect(() => {
    const applyJump = (view: EditorView, jump: PendingEditorJump) => {
      const { anchor, head } = computeJumpSelectionInDoc(view.state.doc, jump);
      clearPendingEditorJump(jump.requestId);
      view.dispatch({
        selection: { anchor, head },
        effects: EditorView.scrollIntoView(EditorSelection.range(anchor, head), {
          y: 'center',
        }),
      });
      view.focus();
    };

    const onEditorJump = () => {
      if (isLoading || editorMode === 'reading' || !viewRef.current) return;
      const pending = peekPendingEditorJump(activeFile);
      if (!pending) return;
      applyJump(viewRef.current, pending);
    };

    window.addEventListener(URANO_EDITOR_JUMP_EVENT, onEditorJump);
    if (editorMode !== 'reading' && !isLoading && viewRef.current) {
      const pending = peekPendingEditorJump(activeFile);
      if (pending) {
        requestAnimationFrame(() => {
          if (viewRef.current) applyJump(viewRef.current, pending);
        });
      }
    }
    return () => window.removeEventListener(URANO_EDITOR_JUMP_EVENT, onEditorJump);
  }, [activeFile, isLoading, editorMode]);

  // Toggle Live Preview <-> Source Mode without recreating the editor:
  // reconfigures the compartment holding every Live Preview decoration.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: livePreviewCompartment.current.reconfigure(
        buildLivePreviewExtensions(editorMode)
      ),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorMode]);

  // Apply Settings → Editor changes live (CodeMirror 6 compartment reconfigure)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: [
        lineNumbersCompartment.current.reconfigure(showLineNumbers ? [lineNumbers()] : []),
        foldingCompartment.current.reconfigure(buildFoldingExtensions(foldHeading, foldIndent)),
        readableLineLengthCompartment.current.reconfigure(
          buildReadableLineLengthExtension(readableLineLength)
        ),
        indentGuidesCompartment.current.reconfigure(
          showIndentationGuides ? [indentGuidesExtension] : []
        ),
        rtlCompartment.current.reconfigure(
          rightToLeft ? [EditorView.theme({ '&': { direction: 'rtl' } })] : []
        ),
        editorSettingsCompartment.current.reconfigure(
          buildEditorSettingsExtensions({
            tabSize,
            indentUsingTabs,
            spellcheck,
            language,
            autoPairBrackets,
            autoPairMarkdown,
            smartIndentLists,
            vimMode,
          })
        ),
        triggerSpellCheckEffect.of(true),
      ],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    showLineNumbers,
    foldHeading,
    foldIndent,
    readableLineLength,
    showIndentationGuides,
    rightToLeft,
    tabSize,
    indentUsingTabs,
    smartIndentLists,
    spellcheck,
    language,
    autoPairBrackets,
    autoPairMarkdown,
    vimMode,
  ]);

  // Re-validate visible words when the custom dictionary changes (Settings → Editor,
  // "Add to dictionary" or edits to .urano/dictionary.txt)
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !spellcheck) return;
    view.dispatch({ effects: triggerSpellCheckEffect.of(true) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customDictionary]);

  // Synchronize doc if file content was changed externally (without polluting Ctrl+Z or marking dirty)
  useEffect(() => {
    if (
      isLoading ||
      !viewRef.current ||
      !activeFile ||
      !currentPathRef.current ||
      !isSamePath(currentPathRef.current, activeFile)
    ) {
      return;
    }
    const currentDoc = viewRef.current.state.doc.toString();
    if (currentDoc !== fileContent && lastDispatchedDocRef.current !== fileContent) {
      lastDispatchedDocRef.current = fileContent;
      viewRef.current.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: fileContent },
        annotations: [
          Transaction.addToHistory.of(false),
          externalSyncAnnotation.of(true),
        ],
      });
    }
  }, [fileContent, activeFile, isLoading]);

  // Insert autocompleted note link respecting newLinkFormat & useWikilinks
  const insertWikilink = (noteEntry: { baseName: string; relPath: string; fullPath: string }) => {
    const view = viewRef.current;
    if (!view) return;

    const pos = view.state.selection.main.head;
    const line = view.state.doc.lineAt(pos);
    const textBefore = line.text.slice(0, pos - line.from);
    const openIdx = textBefore.lastIndexOf('[[');

    if (openIdx !== -1) {
      const { newLinkFormat, useWikilinks } = useSettingsStore.getState().settings;
      const formattedLink = formatVaultLink({
        targetPath: noteEntry.fullPath,
        activeFilePath: activeFile,
        vaultPath: activeVault,
        fileTree,
        newLinkFormat,
        useWikilinks,
      });
      const from = line.from + openIdx;
      const textAfter = line.text.slice(pos - line.from);
      const closeOffset = textAfter.startsWith(']]') ? 2 : 0;
      const to = pos + closeOffset;

      view.dispatch({
        changes: { from, to, insert: formattedLink },
        selection: { anchor: from + formattedLink.length },
      });
      view.focus();
    }

    setShowSuggest(false);
  };

  // Keyboard navigation inside suggestion menu
  useEffect(() => {
    if (!showSuggest) return;

    const handleSuggestKeys = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSuggestIndex((prev) => (prev + 1) % Math.max(1, availableNotes.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSuggestIndex(
          (prev) => (prev - 1 + availableNotes.length) % Math.max(1, availableNotes.length)
        );
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        if (availableNotes.length > 0) {
          e.preventDefault();
          insertWikilink(availableNotes[suggestIndex]);
        }
      } else if (e.key === 'Escape') {
        setShowSuggest(false);
      }
    };

    window.addEventListener('keydown', handleSuggestKeys, true);
    return () => window.removeEventListener('keydown', handleSuggestKeys, true);
  }, [showSuggest, availableNotes, suggestIndex]);

  // Collect every image embed in the document and open the clicked one at its
  // index (1:1 with Urano's `showImage`).
  useEffect(() => {
    zoomHandlerRef.current = (_info: ImageEmbedInfo, src: string) => {
      const root = editorRef.current;
      if (!root) {
        setLightbox({ images: [{ src }], activeIndex: 0 });
        return;
      }

      const nodes = Array.from(root.querySelectorAll<HTMLElement>('.cm-image-embed'));
      const images = nodes
        .map((node) => {
          const state = getImageWidgetState(node);
          const widgetImg = state?.img ?? node.querySelector('img');
          if (!widgetImg || !widgetImg.src) return null;
          const entry: { src: string; alt?: string; filePath?: string } = {
            src: widgetImg.src,
            alt: state?.info.alt,
            filePath: state?.info.resolvedFilePath || state?.info.targetPathOrUrl,
          };
          return entry;
        })
        .filter((entry): entry is { src: string; alt?: string; filePath?: string } => entry !== null);

      if (images.length === 0) {
        setLightbox({ images: [{ src }], activeIndex: 0 });
        return;
      }

      const activeIndex = Math.max(
        0,
        images.findIndex((entry) => entry.src === src)
      );
      setLightbox({ images, activeIndex });
    };
  }, []);

  // Listen for table-specific context menu events (1:1 with Urano)
  useEffect(() => {
    const handleTableContextMenu = (e: Event) => {
      const customEvent = e as CustomEvent<{
        x: number;
        y: number;
        items: MenuItemData[];
      }>;
      if (customEvent.detail?.items) {
        setContextMenu({
          x: customEvent.detail.x,
          y: customEvent.detail.y,
          items: customEvent.detail.items,
        });
      }
    };

    window.addEventListener('urano-table-contextmenu', handleTableContextMenu);
    return () => {
      window.removeEventListener('urano-table-contextmenu', handleTableContextMenu);
    };
  }, []);

  // Listen for image-specific context menu events (1:1 with Urano)
  useEffect(() => {
    const handleImageContextMenu = (e: Event) => {
      const customEvent = e as CustomEvent<{
        x: number;
        y: number;
        filePath: string;
        src: string;
        alt: string;
        from: number;
        to: number;
        onOpenInNewTab?: (filePath: string) => void;
      }>;
      const { x, y, filePath, src, from, to, onOpenInNewTab: eventOnOpen } = customEvent.detail;

      const items: MenuItemData[] = [
        {
          title: t('editor.image.copyImage'),
          icon: <Copy size={14} />,
          action: async () => {
            try {
              const blob = await loadImageBlobFromSource(src, filePath);
              await copyImageBlobToClipboard(blob);
              showNotice(t('editor.notices.imageCopied'), 2000, 'success');
            } catch (err) {
              console.error('Error copying image:', err);
              showNotice(t('editor.notices.imageCopyFailed'), 2500, 'error');
            }
          },
        },
        {
          title: t('editor.contextMenu.openInNewTab'),
          icon: <FileImage size={14} />,
          action: () => {
            if (eventOnOpen) {
              eventOnOpen(filePath);
            } else if (onOpenInNewTab) {
              onOpenInNewTab(filePath);
            }
          },
        },
        { type: 'separator' },
        {
          title: t('editor.image.removeFromDocument'),
          icon: <ImageMinus size={14} />,
          action: () => {
            if (viewRef.current) {
              viewRef.current.dispatch({
                changes: { from, to, insert: '' },
              });
            }
          },
        },
        {
          title: t('editor.image.deleteFile'),
          icon: <Trash2 size={14} />,
          isWarning: true,
          action: async () => {
            if (useSettingsStore.getState().settings.confirmFileDeletion) {
              const fileName = filePath.replace(/\\/g, '/').split('/').pop() || filePath;
              const confirmed = await confirmDialog(
                t('app.dialogs.confirmDelete', { name: fileName }),
                { kind: 'warning' }
              );
              if (!confirmed) return;
            }
            await deleteItem(filePath);
            showNotice(t('editor.notices.fileDeleted'), 2000, 'info');
            if (viewRef.current) {
              viewRef.current.dispatch({
                changes: { from, to, insert: '' },
              });
            }
          },
        },
      ];

      setContextMenu({ x, y, items });
    };

    window.addEventListener('urano-image-contextmenu', handleImageContextMenu);
    return () => {
      window.removeEventListener('urano-image-contextmenu', handleImageContextMenu);
    };
  }, [onOpenInNewTab, deleteItem, showNotice, t]);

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

  // Formatting, insert, clipboard, link and Note Composer commands (see editorCommands.ts)
  const {
    toggleInlineFormatting,
    applyHighlight,
    handleInsertFootnote,
    handleInsertTable,
    handleInsertCallout,
    handleInsertHr,
    handleInsertCode,
    handleInsertMath,
    handleInsertNewBase,
    handleCut,
    handleCopy,
    handlePaste,
    handlePastePlainText,
    handleSelectAll,
    handleAddInternalLink,
    handleAddExternalLink,
    handleSearchSelection,
    handleExtractSelection,
    handleExtractHeading,
    findLinkTargetAtCursor,
    handleClearFormatting,
    applyParagraphPrefix,
  } = createEditorCommands({
    viewRef,
    lastDispatchedDocRef,
    activeFile,
    updateContent,
    saveCurrentFile,
    showNotice,
    t,
    setShowSuggest,
    setSuggestQuery,
    setSuggestIndex,
    setSuggestCoords,
  });

  const noteComposerHandlersRef = useRef({
    extractSelection: handleExtractSelection,
    extractHeading: handleExtractHeading,
  });
  noteComposerHandlersRef.current = {
    extractSelection: handleExtractSelection,
    extractHeading: handleExtractHeading,
  };

  const editorCommandsRef = useRef<{
    runCommand: (command: string, onHandled?: () => void) => void;
  }>({ runCommand: () => {} });
  editorCommandsRef.current = {
    runCommand: (command: string, onHandled?: () => void) => {
      switch (command) {
        case 'toggle-bold':
          toggleInlineFormatting('**', '__');
          onHandled?.();
          break;
        case 'toggle-italics':
          toggleInlineFormatting('*', '_');
          onHandled?.();
          break;
        case 'toggle-highlight-yellow':
          applyHighlight('yellow');
          onHandled?.();
          break;
        case 'toggle-highlight-blue':
          applyHighlight('blue');
          onHandled?.();
          break;
        case 'insert-link':
          handleAddExternalLink();
          onHandled?.();
          break;
        case 'delete-line': {
          const view = viewRef.current || getActiveEditorView();
          if (view) {
            deleteLine(view);
            const newDoc = view.state.doc.toString();
            lastDispatchedDocRef.current = newDoc;
            updateContent(newDoc);
            view.focus();
            onHandled?.();
          }
          break;
        }
        case 'open-link-in-new-tab': {
          const view = viewRef.current || getActiveEditorView();
          if (!view) break;
          const target = findLinkTargetAtCursor(view);
          if (!target) break;
          if (/^https?:\/\//i.test(target)) {
            void invoke('open_file_in_default_app', { filePath: target }).catch(() => {
              window.open(target, '_blank', 'noopener');
            });
          } else {
            onOpenInNewTab?.(target);
          }
          onHandled?.();
          break;
        }
        case 'focus-inline-title':
          if (editorMode !== 'reading' && showInlineTitle && inlineTitleRef.current) {
            inlineTitleRef.current.focus();
            inlineTitleRef.current.select();
            onHandled?.();
          }
          break;
      }
    },
  };

  useEffect(() => {
    const onExtractSelectionCommand = () => {
      const view = viewRef.current || getActiveEditorView();
      if (!view) return;
      const sel = view.state.selection.main;
      const selected = !sel.empty ? view.state.sliceDoc(sel.from, sel.to) : '';
      if (!selected.trim()) {
        showNotice(t('noteComposer.noSelectionNotice'), 2500, 'warning');
        return;
      }
      noteComposerHandlersRef.current.extractSelection(selected, sel.from, sel.to);
    };

    const onExtractHeadingCommand = () => {
      noteComposerHandlersRef.current.extractHeading();
    };

    const onEditorCommand = (e: Event) => {
      const detail = (e as CustomEvent<{ command?: string; onHandled?: () => void }>).detail;
      if (detail?.command) {
        editorCommandsRef.current.runCommand(detail.command, detail.onHandled);
      }
    };

    window.addEventListener('urano-note-composer-extract-selection', onExtractSelectionCommand);
    window.addEventListener('urano-note-composer-extract-heading', onExtractHeadingCommand);
    window.addEventListener('urano-editor-command', onEditorCommand);
    return () => {
      window.removeEventListener('urano-note-composer-extract-selection', onExtractSelectionCommand);
      window.removeEventListener('urano-note-composer-extract-heading', onExtractHeadingCommand);
      window.removeEventListener('urano-editor-command', onEditorCommand);
    };
  }, [showNotice, t]);

  // Right-click context menu handler matching Urano specification
  const handleContextMenu = async (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (editorMode === 'reading' || target?.closest('.markdown-reading-view')) return;
    if (!target || target.closest('.urano-table-editor') || target.closest('.cm-table-widget')) {
      return;
    }
    if (useSettingsStore.getState().settings.nativeMenus && !target.closest('.cm-wikilink')) {
      return;
    }
    e.preventDefault();

    const currentView = viewRef.current || getActiveEditorView();

    // Resolve DOM positions BEFORE moving the selection (moving selection can rebuild
    // Live Preview decorations under the pointer and detach target nodes)
    let clickedWikilink: string | null = null;
    const wikilinkEl = target.closest('.cm-wikilink');
    if (wikilinkEl && currentView) {
      const attrTarget = wikilinkEl.getAttribute('data-page-preview-target')?.trim();
      if (attrTarget) {
        clickedWikilink = attrTarget;
      } else {
        try {
          const pos = currentView.posAtDOM(wikilinkEl);
          const line = currentView.state.doc.lineAt(pos);
          const regex = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
          let match: RegExpExecArray | null;
          while ((match = regex.exec(line.text)) !== null) {
            const start = line.from + match.index;
            const end = start + match[0].length;
            if (pos >= start && pos <= end) {
              clickedWikilink = match[1].trim();
              break;
            }
          }
        } catch {
          // Ignorar si posAtDOM no resuelve
        }
      }
    }

    const spellErrorEl = target.closest('.cm-spell-error');
    const misspelledWord = spellErrorEl
      ? spellErrorEl.getAttribute('data-word') || spellErrorEl.textContent?.trim() || ''
      : '';
    let wordRange: { from: number; to: number } | null = null;
    if (spellErrorEl && misspelledWord && currentView) {
      try {
        const domPos = currentView.posAtDOM(spellErrorEl);
        const coordsPos = currentView.posAtCoords({ x: e.clientX, y: e.clientY }) ?? domPos;
        const line = currentView.state.doc.lineAt(domPos);
        const text = line.text;
        let idx = 0;
        while ((idx = text.indexOf(misspelledWord, idx)) !== -1) {
          const candidateFrom = line.from + idx;
          const candidateTo = candidateFrom + misspelledWord.length;
          if (
            (domPos >= candidateFrom && domPos <= candidateTo) ||
            (coordsPos >= candidateFrom && coordsPos <= candidateTo)
          ) {
            wordRange = { from: candidateFrom, to: candidateTo };
            break;
          }
          idx += Math.max(1, misspelledWord.length);
        }
      } catch {
        // Ignorar si posAtDOM no resuelve
      }
    }

    // If right-click is inside CodeMirror canvas outside active selection, move cursor
    if (currentView && editorRef.current?.contains(target)) {
      const sel = currentView.state.selection.main;
      const clickPos = currentView.posAtCoords({ x: e.clientX, y: e.clientY });
      if (clickPos !== null && (sel.empty || clickPos < sel.from || clickPos > sel.to)) {
        currentView.dispatch({
          selection: { anchor: clickPos, head: clickPos },
        });
      }
    }

    const activeSel = currentView ? currentView.state.selection.main : null;
    const hasSelection = Boolean(activeSel && !activeSel.empty);
    const selectedText =
      hasSelection && currentView
        ? currentView.state.sliceDoc(activeSel!.from, activeSel!.to)
        : '';

    const items: MenuItemData[] = [];

    // 0. Corrección ortográfica (Sugerencias nativas de enchant/spellbook + Añadir al diccionario)
    if (misspelledWord) {
      const currentLang = useSettingsStore.getState().settings.language || 'en';
      const suggestions: string[] = await invoke<string[]>('suggest_word', {
        word: misspelledWord,
        lang: currentLang,
      }).catch(() => []);

      if (suggestions.length === 0) {
        items.push({
          title: t('editor.contextMenu.noSuggestions'),
          disabled: true,
        });
      } else {
        for (const sug of suggestions) {
          items.push({
            title: sug,
            icon: <Repeat size={14} />,
            action: () => {
              if (currentView && wordRange) {
                currentView.dispatch({
                  changes: { from: wordRange.from, to: wordRange.to, insert: sug },
                  selection: { anchor: wordRange.from + sug.length },
                });
              }
            },
          });
        }
      }

      items.push({
        title: t('editor.contextMenu.addToDictionary'),
        icon: <BookPlus size={14} />,
        action: () => {
          void useSettingsStore.getState().addWordToDictionary(misspelledWord);
          if (currentView) {
            currentView.dispatch({ effects: triggerSpellCheckEffect.of(true) });
          }
        },
      });

      items.push({ type: 'separator' });
    }

    // Optional Wikilink Options if clicked specifically on a [[Wikilink]]
    if (clickedWikilink) {
      items.push(
        {
          title: t('editor.contextMenu.openLink'),
          icon: <ExternalLink size={14} />,
          action: () => onWikilinkClick(clickedWikilink!),
        },
        {
          title: t('editor.contextMenu.openInNewTab'),
          icon: <PlusCircle size={14} />,
          action: () => onOpenInNewTab?.(clickedWikilink!),
        },
        {
          title: t('editor.contextMenu.openToTheRight'),
          icon: <Columns size={14} />,
          action: () => onOpenToRight?.(clickedWikilink!),
        },
        {
          title: t('editor.contextMenu.copyUranoUrl'),
          icon: <Copy size={14} />,
          action: () => {
            navigator.clipboard.writeText(`[[${clickedWikilink}]]`);
            showNotice(t('editor.notices.linkCopied'), 2500, 'success');
          },
        },
        { type: 'separator' }
      );
    }

    // =========================================================================
    // BLOQUE 1 (Arriba - Enlaces + Bloque dinámico de selección)
    // =========================================================================
    items.push(
      {
        title: t('editor.contextMenu.addLink'),
        icon: <Link size={14} />,
        action: handleAddInternalLink,
      },
      {
        title: t('editor.contextMenu.addExternalLink'),
        icon: <ExternalLink size={14} />,
        action: handleAddExternalLink,
      }
    );

    const noteComposerEnabled = Boolean(
      useSettingsStore.getState().settings.corePlugins['note-composer']
    );
    const cursorHead = activeSel?.head ?? 0;
    const headingSection =
      noteComposerEnabled && currentView
        ? getHeadingSectionAtPos(currentView.state.doc.toString(), cursorHead)
        : null;

    if (hasSelection && selectedText.trim()) {
      const querySnippet =
        selectedText.trim().length > 25
          ? `${selectedText.trim().slice(0, 22)}...`
          : selectedText.trim();
      const safeTitle = querySnippet.replace(/\n+/g, ' ');

      items.push({
        title: t('editor.contextMenu.search', { query: safeTitle }),
        icon: <Search size={14} />,
        action: () => handleSearchSelection(selectedText.trim()),
      });

      if (noteComposerEnabled) {
        items.push({
          title: t('editor.contextMenu.extractSelection'),
          icon: <FolderInput size={14} />,
          action: () =>
            handleExtractSelection(
              selectedText,
              activeSel!.from,
              activeSel!.to
            ),
        });
      }
    }

    if (noteComposerEnabled && headingSection?.isHeadingLine) {
      items.push({
        title: t('editor.contextMenu.extractHeading'),
        icon: <FolderInput size={14} />,
        action: () => handleExtractHeading(cursorHead),
      });
    }

    items.push({ type: 'separator' });

    // =========================================================================
    // BLOQUE 2 (Centro - Los 3 Submenús en este orden exacto)
    // 1. Formato (Paintbrush con chevron >)
    // 2. Párrafo (Pilcrow ¶ con chevron >)
    // 3. Insertar (ListPlus con chevron >)
    // =========================================================================
    items.push(
      {
        title: t('editor.contextMenu.format'),
        icon: <Paintbrush size={14} />,
        submenu: [
          {
            title: t('editor.formatting.bold'),
            icon: <Bold size={14} />,
            action: () => toggleInlineFormatting('**', '__'),
          },
          {
            title: t('editor.formatting.italic'),
            icon: <Italic size={14} />,
            action: () => toggleInlineFormatting('*', '_'),
          },
          {
            title: t('editor.formatting.strikethrough'),
            icon: <Strikethrough size={14} />,
            action: () => toggleInlineFormatting('~~'),
          },
          {
            title: t('editor.formatting.highlight'),
            icon: <Highlighter size={14} />,
            submenu: [
              {
                title: t('editor.highlightColor.default'),
                icon: (
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block border border-yellow-600/40"
                    style={{ backgroundColor: 'rgba(255, 208, 0, 0.9)' }}
                  />
                ),
                action: () => applyHighlight('default'),
              },
              {
                title: t('editor.highlightColor.red'),
                icon: (
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block border border-red-600/40"
                    style={{ backgroundColor: '#ef4444' }}
                  />
                ),
                action: () => applyHighlight('red'),
              },
              {
                title: t('editor.highlightColor.orange'),
                icon: (
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block border border-orange-600/40"
                    style={{ backgroundColor: '#f97316' }}
                  />
                ),
                action: () => applyHighlight('orange'),
              },
              {
                title: t('editor.highlightColor.yellow'),
                icon: (
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block border border-yellow-600/40"
                    style={{ backgroundColor: '#eab308' }}
                  />
                ),
                action: () => applyHighlight('yellow'),
              },
              {
                title: t('editor.highlightColor.green'),
                icon: (
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block border border-green-600/40"
                    style={{ backgroundColor: '#22c55e' }}
                  />
                ),
                action: () => applyHighlight('green'),
              },
              {
                title: t('editor.highlightColor.blue'),
                icon: (
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block border border-blue-600/40"
                    style={{ backgroundColor: '#3b82f6' }}
                  />
                ),
                action: () => applyHighlight('blue'),
              },
              {
                title: t('editor.highlightColor.purple'),
                icon: (
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block border border-purple-600/40"
                    style={{ backgroundColor: '#a855f7' }}
                  />
                ),
                action: () => applyHighlight('purple'),
              },
            ],
          },
          { type: 'separator' },
          {
            title: t('editor.formatting.code'),
            icon: <Code size={14} />,
            action: () => toggleInlineFormatting('`'),
          },
          {
            title: t('editor.formatting.math'),
            icon: <Sigma size={14} />,
            action: () => toggleInlineFormatting('$'),
          },
          {
            title: t('editor.formatting.comment'),
            icon: <MessageSquare size={14} />,
            action: () => toggleInlineFormatting('%%'),
          },
          { type: 'separator' },
          {
            title: t('editor.formatting.clearFormatting'),
            icon: <Eraser size={14} />,
            action: handleClearFormatting,
          },
        ],
      },
      {
        title: t('editor.contextMenu.paragraph'),
        icon: <Pilcrow size={14} />,
        submenu: [
          {
            title: t('editor.paragraph.body'),
            icon: <Pilcrow size={14} />,
            action: () => applyParagraphPrefix('body'),
          },
          {
            title: t('editor.paragraph.heading', { level: 1 }),
            icon: <Heading1 size={14} />,
            action: () => applyParagraphPrefix('h1'),
          },
          {
            title: t('editor.paragraph.heading', { level: 2 }),
            icon: <Heading2 size={14} />,
            action: () => applyParagraphPrefix('h2'),
          },
          {
            title: t('editor.paragraph.heading', { level: 3 }),
            icon: <Heading3 size={14} />,
            action: () => applyParagraphPrefix('h3'),
          },
          {
            title: t('editor.paragraph.heading', { level: 4 }),
            icon: <Heading4 size={14} />,
            action: () => applyParagraphPrefix('h4'),
          },
          {
            title: t('editor.paragraph.heading', { level: 5 }),
            icon: <Heading5 size={14} />,
            action: () => applyParagraphPrefix('h5'),
          },
          {
            title: t('editor.paragraph.heading', { level: 6 }),
            icon: <Heading6 size={14} />,
            action: () => applyParagraphPrefix('h6'),
          },
          { type: 'separator' },
          {
            title: t('editor.paragraph.bulletList'),
            icon: <List size={14} />,
            action: () => applyParagraphPrefix('bullet'),
          },
          {
            title: t('editor.paragraph.numberedList'),
            icon: <ListOrdered size={14} />,
            action: () => applyParagraphPrefix('numbered'),
          },
          {
            title: t('editor.paragraph.taskList'),
            icon: <ListTodo size={14} />,
            action: () => applyParagraphPrefix('todo'),
          },
          {
            title: t('editor.paragraph.quote'),
            icon: <Quote size={14} />,
            action: () => applyParagraphPrefix('quote'),
          },
        ],
      },
      {
        title: t('editor.contextMenu.insert'),
        icon: <ListPlus size={14} />,
        submenu: [
          {
            title: t('editor.insert.footnote'),
            icon: <FilePen size={14} />,
            action: handleInsertFootnote,
          },
          {
            title: t('editor.insert.table'),
            icon: <Table size={14} />,
            action: handleInsertTable,
          },
          {
            title: t('editor.insert.callout'),
            icon: <Quote size={14} />,
            action: handleInsertCallout,
          },
          {
            title: t('editor.insert.horizontalRule'),
            icon: <Minus size={14} />,
            action: handleInsertHr,
          },
          { type: 'separator' },
          {
            title: t('editor.insert.codeBlock'),
            icon: <Code size={14} />,
            action: handleInsertCode,
          },
          {
            title: t('editor.insert.mathBlock'),
            icon: <SquareSigma size={14} />,
            action: handleInsertMath,
          },
          {
            title: t('editor.insert.newBase'),
            icon: <TableProperties size={14} />,
            action: handleInsertNewBase,
          },
        ],
      }
    );

    items.push({ type: 'separator' });

    // =========================================================================
    // BLOQUE 3 (Abajo - Portapapeles con iconos exactos y estado deshabilitado)
    // 1. Cortar (Scissors, deshabilitado si no hay selección)
    // 2. Copiar (Copy, deshabilitado si no hay selección)
    // 3. Pegar (ClipboardCheck)
    // 4. Pegar sin formato (ClipboardType)
    // 5. Seleccionar todo (SquareDashed)
    // =========================================================================
    items.push(
      {
        title: t('common.cut'),
        icon: <Scissors size={14} />,
        disabled: !hasSelection,
        action: handleCut,
      },
      {
        title: t('common.copy'),
        icon: <Copy size={14} />,
        disabled: !hasSelection,
        action: handleCopy,
      },
      {
        title: t('common.paste'),
        icon: <ClipboardCheck size={14} />,
        action: handlePaste,
      },
      {
        title: t('editor.contextMenu.pastePlainText'),
        icon: <ClipboardType size={14} />,
        action: handlePastePlainText,
      },
      {
        title: t('editor.contextMenu.selectAll'),
        icon: <SquareDashed size={14} />,
        action: handleSelectAll,
      }
    );

    setContextMenu({ x: e.clientX, y: e.clientY, items });
  };

  if (!activeFile) {
    if (isLoading) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center text-urano-muted p-8 text-center bg-urano-bg">
          <div className="w-8 h-8 border-2 border-orange-500 border-t-transparent rounded-full animate-spin mb-4" />
          <p className="text-sm text-urano-muted">{t('common.loading') || 'Cargando...'}</p>
        </div>
      );
    }
    return null;
  }

  return (
    <div
      onContextMenu={handleContextMenu}
      dir={rightToLeft ? 'rtl' : 'ltr'}
      style={{ direction: rightToLeft ? 'rtl' : 'ltr' }}
      data-properties-mode={propertiesInDocument}
      className={`flex-1 flex flex-col h-full bg-urano-bg overflow-hidden relative ${
        rightToLeft ? 'is-rtl' : ''
      } properties-${propertiesInDocument} ${
        showIndentationGuides ? 'show-indentation-guides' : ''
      }`}
    >
      {/* Clean Document Canvas */}
      <div className="flex-1 overflow-hidden relative flex flex-col">
        {isLoading && (
          <div className="absolute inset-0 bg-urano-bg/50 backdrop-blur-[1px] flex items-center justify-center z-20">
            <div className="animate-spin rounded-full h-6 w-6 border-2 border-orange-500 border-t-transparent" />
          </div>
        )}

        {/* Reading View Mode (1:1 con Obsidian) */}
        <div
          className={`h-full w-full overflow-hidden ${
            editorMode === 'reading' ? 'block' : 'hidden'
          }`}
          style={{ display: editorMode === 'reading' ? 'block' : 'none' }}
        >
          <ReadingView
            content={fileContent}
            title={cleanTitle}
            showInlineTitle={showInlineTitle}
            readableLineLength={readableLineLength}
            strictLineBreaks={strictLineBreaks}
            showIndentationGuides={showIndentationGuides}
            propertiesInDocument={propertiesInDocument}
            onWikilinkClick={onWikilinkClick}
            onTaskToggle={handleTaskToggle}
            footerContent={
              showEmbeddedBacklinks && activeFile ? (
                <EmbeddedBacklinks
                  activeFile={activeFile}
                  cleanTitle={cleanTitle}
                  readableLineLength={readableLineLength}
                />
              ) : undefined
            }
          />
        </div>

        {/* Live Preview / Source Mode (CodeMirror 6) */}
        <div
          className={`flex-1 flex flex-col h-full relative ${
            showEmbeddedBacklinks ? 'overflow-y-auto has-embedded-backlinks' : 'overflow-hidden'
          } ${editorMode === 'source' ? 'source-mode' : ''} ${
            editorMode === 'reading' ? 'hidden' : 'flex'
          }`}
          style={{ display: editorMode === 'reading' ? 'none' : 'flex' }}
        >
          {/* Inline Title (.inline-title) directly above the CodeMirror 6 canvas */}
          {showInlineTitle && (
            <div
              className={`w-full ${
                readableLineLength ? 'max-w-[var(--file-line-width,700px)] mx-auto' : ''
              } px-12 pt-6 shrink-0`}
            >
              <input
                ref={inlineTitleRef}
                type="text"
                className="inline-title"
                value={draftTitle}
                aria-invalid={hasInlineTitleError ? 'true' : undefined}
                spellCheck={spellcheck}
                autoCorrect="on"
                autoCapitalize="on"
                lang={language}
                onChange={handleTitleChange}
                onPaste={handleTitlePaste}
                onKeyDown={handleTitleKeyDown}
                onBlur={handleTitleBlur}
              />
            </div>
          )}

          {/* CodeMirror 6 Editor Canvas */}
          <div
            ref={editorRef}
            data-page-preview-area="editor"
            className={showEmbeddedBacklinks ? 'urano-cm-embedded-host shrink-0' : 'flex-1 min-h-0'}
          />

          {/* Embedded Backlinks at bottom of document when active */}
          {showEmbeddedBacklinks && activeFile && (
            <div className="px-12 w-full shrink-0">
              <EmbeddedBacklinks
                activeFile={activeFile}
                cleanTitle={cleanTitle}
                readableLineLength={readableLineLength}
              />
            </div>
          )}
        </div>
      </div>

      {/* Floating Urano [[ Wikilink Suggestion Dropdown */}
      {showSuggest && availableNotes.length > 0 && (
        <div
          className="fixed z-50 w-64 bg-urano-sidebar border border-orange-500/30 rounded-lg shadow-2xl shadow-black/80 overflow-hidden text-xs select-none animate-fadeIn"
          style={{ top: `${suggestCoords.top}px`, left: `${suggestCoords.left}px` }}
        >
          <div className="px-3 py-1.5 text-[10px] uppercase tracking-wider text-orange-400/80 border-b border-urano-border font-semibold bg-urano-sidebar">
            {t('editor.suggest.linkToNote')}
          </div>
          <div className="max-h-48 overflow-y-auto p-1 flex flex-col gap-0.5">
            {availableNotes.map((entry, idx) => (
              <div
                key={entry.fullPath}
                onClick={() => insertWikilink(entry)}
                onMouseEnter={() => setSuggestIndex(idx)}
                className={`flex items-center gap-2 px-2.5 py-1.5 rounded cursor-pointer transition-colors ${
                  idx === suggestIndex
                    ? 'bg-orange-600/25 text-white font-medium'
                    : 'text-urano-text hover:bg-[var(--interactive-hover)]'
                }`}
              >
                <FileText
                  size={12}
                  className={idx === suggestIndex ? 'text-orange-400' : 'text-urano-faint'}
                />
                <span className="truncate">{entry.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Urano Right-click Context Menu */}
      {contextMenu && (
        <UranoMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
        />
      )}

      {/* Full-screen image Lightbox (zoom button / Ctrl+click) */}
      {lightbox && (
        <ImageLightbox
          images={lightbox.images}
          activeIndex={lightbox.activeIndex}
          onClose={() => setLightbox(null)}
          onOpenInNewTab={onOpenInNewTab}
        />
      )}
    </div>
  );
};
