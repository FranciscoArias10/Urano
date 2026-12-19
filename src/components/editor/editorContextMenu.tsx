import React, { useEffect } from 'react';
import type { EditorView } from '@codemirror/view';
import { invoke } from '@tauri-apps/api/core';
import {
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
import { useSettingsStore } from '../../stores/settingsStore';
import type { useVaultStore } from '../../stores/vaultStore';
import type { useT } from '../../stores/localeStore';
import type { useNoticeStore } from '../common/Notice';
import type { MenuItemData } from '../common/UranoMenu';
import { triggerSpellCheckEffect } from '../../editor/spellcheckExtension';
import { copyImageBlobToClipboard, loadImageBlobFromSource } from '../../editor/imageExtension';
import { getHeadingSectionAtPos } from '../../services/noteComposerService';
import { confirmDialog } from '../../utils/confirmDialog';
import { getActiveEditorView } from './activeEditorView';
import type { createEditorCommands } from './editorCommands';

export interface EditorContextMenuState {
  x: number;
  y: number;
  items: MenuItemData[];
}

type SetContextMenu = React.Dispatch<React.SetStateAction<EditorContextMenuState | null>>;
type ShowNotice = ReturnType<typeof useNoticeStore.getState>['showNotice'];

interface ImageContextMenuOptions {
  viewRef: React.MutableRefObject<EditorView | null>;
  onOpenInNewTab?: (noteName: string) => void;
  deleteItem: ReturnType<typeof useVaultStore.getState>['deleteItem'];
  showNotice: ShowNotice;
  t: ReturnType<typeof useT>;
  setContextMenu: SetContextMenu;
}

/** Listen for image-specific context menu events (1:1 with Urano). */
export function useImageContextMenu({
  viewRef,
  onOpenInNewTab,
  deleteItem,
  showNotice,
  t,
  setContextMenu,
}: ImageContextMenuOptions): void {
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
                t(useSettingsStore.getState().settings.trashOption === 'none' ? 'app.dialogs.confirmDelete' : 'app.dialogs.confirmDeleteToTrash', { name: fileName }),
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
}

interface EditorContextMenuContext {
  editorMode: 'live-preview' | 'reading' | 'source';
  viewRef: React.MutableRefObject<EditorView | null>;
  editorRef: React.RefObject<HTMLDivElement>;
  onWikilinkClick: (noteName: string) => void;
  onOpenInNewTab?: (noteName: string) => void;
  onOpenToRight?: (noteName: string) => void;
  showNotice: ShowNotice;
  t: ReturnType<typeof useT>;
  setContextMenu: SetContextMenu;
  commands: ReturnType<typeof createEditorCommands>;
}

/** Right-click context menu handler matching Urano specification. */
export function createEditorContextMenuHandler({
  editorMode,
  viewRef,
  editorRef,
  onWikilinkClick,
  onOpenInNewTab,
  onOpenToRight,
  showNotice,
  t,
  setContextMenu,
  commands,
}: EditorContextMenuContext) {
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
    handleClearFormatting,
    applyParagraphPrefix,
  } = commands;

  return async (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (editorMode === 'reading' || target?.closest('.markdown-reading-view')) return;
    if (!target || target.closest('.urano-table-editor') || target.closest('.cm-table-widget')) {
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
          ...(useSettingsStore.getState().settings.corePlugins.bases
            ? [
                {
                  title: t('editor.insert.newBase'),
                  icon: <TableProperties size={14} />,
                  action: handleInsertNewBase,
                },
              ]
            : []),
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
}
