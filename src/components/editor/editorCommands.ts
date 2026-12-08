import type React from 'react';
import type { EditorView } from '@codemirror/view';
import { invoke } from '@tauri-apps/api/core';
import { setPendingTableFocus, findAllTables } from '../../editor/tableExtension';
import { procesarPegadoDeImagen } from '../../editor/imageExtension';
import { toUint8Array } from '../../services/storageAdapter';
import { getHeadingSectionAtPos } from '../../services/noteComposerService';
import { useVaultStore } from '../../stores/vaultStore';
import type { useT } from '../../stores/localeStore';
import type { useNoticeStore } from '../common/Notice';
import { isSamePath, normalizePath } from '../../utils/pathUtils';
import { getActiveEditorView } from './activeEditorView';

type Setter<T> = React.Dispatch<React.SetStateAction<T>>;

export interface EditorCommandsContext {
  viewRef: React.MutableRefObject<EditorView | null>;
  /** Last document pushed to the vault store by the editor (avoids echo re-syncs). */
  lastDispatchedDocRef: React.MutableRefObject<string>;
  activeFile: string | null;
  updateContent: (content: string) => void;
  saveCurrentFile: () => Promise<unknown>;
  showNotice: ReturnType<typeof useNoticeStore.getState>['showNotice'];
  t: ReturnType<typeof useT>;
  setShowSuggest: Setter<boolean>;
  setSuggestQuery: Setter<string>;
  setSuggestIndex: Setter<number>;
  setSuggestCoords: Setter<{ top: number; left: number }>;
}

/**
 * Editing commands of the Markdown editor (formatting toggles, highlights, inserts,
 * clipboard, links, Note Composer extraction, paragraph types). They act on the
 * editor's view, or on the active editor when it has none, and push the new document
 * to the vault store.
 */
export function createEditorCommands({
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
}: EditorCommandsContext) {
  // Intelligent Urano-like toggle formatting
  const toggleInlineFormatting = (delimiter: string, altDelimiter?: string) => {
    console.log('[Urano Menu] Ejecutando comando: Formato', delimiter);
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;

    const sel = view.state.selection.main;
    const len = delimiter.length;

    if (!sel.empty) {
      // 1. Text is selected
      const selectedText = view.state.sliceDoc(sel.from, sel.to);

      // Check if selectedText itself starts and ends with delimiter
      const isWrappedDirectly =
        selectedText.length >= len * 2 &&
        selectedText.startsWith(delimiter) &&
        selectedText.endsWith(delimiter);

      const isWrappedDirectlyAlt =
        altDelimiter &&
        selectedText.length >= altDelimiter.length * 2 &&
        selectedText.startsWith(altDelimiter) &&
        selectedText.endsWith(altDelimiter);

      if (isWrappedDirectly) {
        const unwrapped = selectedText.slice(len, -len);
        view.dispatch({
          changes: { from: sel.from, to: sel.to, insert: unwrapped },
          selection: { anchor: sel.from, head: sel.from + unwrapped.length },
        });
        const newDoc = view.state.doc.toString();
        lastDispatchedDocRef.current = newDoc;
        updateContent(newDoc);
        view.focus();
        return;
      }

      if (isWrappedDirectlyAlt && altDelimiter) {
        const altLen = altDelimiter.length;
        const unwrapped = selectedText.slice(altLen, -altLen);
        view.dispatch({
          changes: { from: sel.from, to: sel.to, insert: unwrapped },
          selection: { anchor: sel.from, head: sel.from + unwrapped.length },
        });
        const newDoc = view.state.doc.toString();
        lastDispatchedDocRef.current = newDoc;
        updateContent(newDoc);
        view.focus();
        return;
      }

      // Check if immediately surrounding characters in document match delimiter
      const before = view.state.sliceDoc(Math.max(0, sel.from - len), sel.from);
      const after = view.state.sliceDoc(sel.to, Math.min(view.state.doc.length, sel.to + len));

      if (before === delimiter && after === delimiter) {
        view.dispatch({
          changes: [
            { from: sel.to, to: sel.to + len, insert: '' },
            { from: sel.from - len, to: sel.from, insert: '' },
          ],
          selection: { anchor: sel.from - len, head: sel.to - len },
        });
        const newDoc = view.state.doc.toString();
        lastDispatchedDocRef.current = newDoc;
        updateContent(newDoc);
        view.focus();
        return;
      }

      // Check altDelimiter surrounding
      if (altDelimiter) {
        const altLen = altDelimiter.length;
        const beforeAlt = view.state.sliceDoc(Math.max(0, sel.from - altLen), sel.from);
        const afterAlt = view.state.sliceDoc(
          sel.to,
          Math.min(view.state.doc.length, sel.to + altLen)
        );
        if (beforeAlt === altDelimiter && afterAlt === altDelimiter) {
          view.dispatch({
            changes: [
              { from: sel.to, to: sel.to + altLen, insert: '' },
              { from: sel.from - altLen, to: sel.from, insert: '' },
            ],
            selection: { anchor: sel.from - altLen, head: sel.to - altLen },
          });
          const newDoc = view.state.doc.toString();
          lastDispatchedDocRef.current = newDoc;
          updateContent(newDoc);
          view.focus();
          return;
        }
      }

      // Not formatted -> wrap with delimiter
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: `${delimiter}${selectedText}${delimiter}` },
        selection: { anchor: sel.from + len, head: sel.to + len },
      });
      const newDoc = view.state.doc.toString();
      lastDispatchedDocRef.current = newDoc;
      updateContent(newDoc);
      view.focus();
    } else {
      // 2. Empty selection (cursor at single position)
      const pos = sel.head;
      const line = view.state.doc.lineAt(pos);
      const lineText = line.text;
      const relPos = pos - line.from;

      // Check if cursor is right inside delimiter (e.g., `|` or **|**)
      const beforeChar = view.state.sliceDoc(Math.max(0, pos - len), pos);
      const afterChar = view.state.sliceDoc(pos, Math.min(view.state.doc.length, pos + len));

      if (beforeChar === delimiter && afterChar === delimiter) {
        // Toggle off: remove empty delimiter pair
        view.dispatch({
          changes: { from: pos - len, to: pos + len, insert: '' },
          selection: { anchor: pos - len },
        });
        const newDoc = view.state.doc.toString();
        lastDispatchedDocRef.current = newDoc;
        updateContent(newDoc);
        view.focus();
        return;
      }

      // Check pairs on current line for primary delimiter and altDelimiter
      const checkPairs = (d: string) => {
        const dLen = d.length;
        let sIdx = 0;
        while (sIdx < lineText.length) {
          const open = lineText.indexOf(d, sIdx);
          if (open === -1) break;
          if (dLen === 1 && (lineText[open - 1] === d || lineText[open + 1] === d)) {
            sIdx = open + 1;
            continue;
          }
          const close = lineText.indexOf(d, open + dLen);
          if (close === -1) break;
          if (dLen === 1 && (lineText[close - 1] === d || lineText[close + 1] === d)) {
            sIdx = close + 1;
            continue;
          }

          if (relPos >= open && relPos <= close + dLen) {
            return { start: line.from + open, end: line.from + close + dLen, len: dLen };
          }
          sIdx = close + dLen;
        }
        return null;
      };

      const foundPair = checkPairs(delimiter) || (altDelimiter ? checkPairs(altDelimiter) : null);

      if (foundPair) {
        // Unwrap this existing token
        const fullToken = view.state.sliceDoc(foundPair.start, foundPair.end);
        const innerContent = fullToken.slice(foundPair.len, -foundPair.len);
        view.dispatch({
          changes: { from: foundPair.start, to: foundPair.end, insert: innerContent },
          selection: { anchor: Math.max(foundPair.start, pos - foundPair.len) },
        });
        const newDoc = view.state.doc.toString();
        lastDispatchedDocRef.current = newDoc;
        updateContent(newDoc);
        view.focus();
        return;
      }

      // If cursor is on or right after a word (e.g., user wrote "suu" and cursor is at "suu|", "s|uu", or after spaces "suu ")
      let targetWord: { from: number; to: number; text: string } | null = null;
      const wordAtPos = view.state.wordAt(pos);
      if (wordAtPos && wordAtPos.from >= line.from && wordAtPos.to <= line.to) {
        targetWord = {
          from: wordAtPos.from,
          to: wordAtPos.to,
          text: view.state.sliceDoc(wordAtPos.from, wordAtPos.to),
        };
      } else {
        // Look backwards on current line for the word right behind the cursor (ignoring trailing whitespace)
        const textBefore = lineText.slice(0, relPos);
        const match = textBefore.match(/([\p{L}\p{N}_]+)\s*$/u);
        if (match) {
          const word = match[1];
          const matchIndex = match.index ?? 0;
          const from = line.from + matchIndex;
          const to = from + word.length;
          targetWord = { from, to, text: word };
        }
      }

      if (targetWord && targetWord.text.length > 0) {
        // Check if targetWord is already wrapped with delimiter or altDelimiter
        const beforeTarget = view.state.sliceDoc(Math.max(0, targetWord.from - len), targetWord.from);
        const afterTarget = view.state.sliceDoc(
          targetWord.to,
          Math.min(view.state.doc.length, targetWord.to + len)
        );
        const isTargetWrapped = beforeTarget === delimiter && afterTarget === delimiter;

        const altLen = altDelimiter ? altDelimiter.length : 0;
        const beforeAlt = altDelimiter
          ? view.state.sliceDoc(Math.max(0, targetWord.from - altLen), targetWord.from)
          : '';
        const afterAlt = altDelimiter
          ? view.state.sliceDoc(
              targetWord.to,
              Math.min(view.state.doc.length, targetWord.to + altLen)
            )
          : '';
        const isTargetWrappedAlt = altDelimiter
          ? beforeAlt === altDelimiter && afterAlt === altDelimiter
          : false;

        if (isTargetWrapped) {
          // Unwrap target word
          view.dispatch({
            changes: [
              { from: targetWord.to, to: targetWord.to + len, insert: '' },
              { from: targetWord.from - len, to: targetWord.from, insert: '' },
            ],
            selection: {
              anchor: pos >= targetWord.to + len ? pos - len * 2 : Math.max(targetWord.from - len, pos - len),
            },
          });
        } else if (isTargetWrappedAlt && altDelimiter) {
          // Unwrap altDelimiter target word
          view.dispatch({
            changes: [
              { from: targetWord.to, to: targetWord.to + altLen, insert: '' },
              { from: targetWord.from - altLen, to: targetWord.from, insert: '' },
            ],
            selection: {
              anchor: pos >= targetWord.to + altLen ? pos - altLen * 2 : Math.max(targetWord.from - altLen, pos - altLen),
            },
          });
        } else {
          // Wrap target word with delimiter
          view.dispatch({
            changes: {
              from: targetWord.from,
              to: targetWord.to,
              insert: `${delimiter}${targetWord.text}${delimiter}`,
            },
            selection: {
              anchor: pos >= targetWord.to ? pos + len * 2 : pos + len,
            },
          });
        }

        const newDoc = view.state.doc.toString();
        lastDispatchedDocRef.current = newDoc;
        updateContent(newDoc);
        view.focus();
        return;
      }

      // Otherwise insert pair and place cursor in the middle
      view.dispatch({
        changes: { from: pos, insert: `${delimiter}${delimiter}` },
        selection: { anchor: pos + len },
      });
      const newDoc = view.state.doc.toString();
      lastDispatchedDocRef.current = newDoc;
      updateContent(newDoc);
      view.focus();
    }
  };

  const HIGHLIGHT_COLOR_EMOJI: Record<string, string> = {
    default: '',
    red: '🔴',
    orange: '🟠',
    yellow: '🟡',
    green: '🟢',
    blue: '🔵',
    purple: '🟣',
  };

  const applyHighlight = (
    color: 'default' | 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple'
  ) => {
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;
    const sel = view.state.selection.main;
    let from = sel.from;
    let to = sel.to;
    let selectedText = view.state.sliceDoc(from, to);

    const colorEmoji = HIGHLIGHT_COLOR_EMOJI[color] ?? '';

    // If cursor is collapsed, check if cursor is currently inside any highlight on this line
    if (from === to) {
      const line = view.state.doc.lineAt(from);
      const lineText = line.text;
      const offset = from - line.from;

      const hlPatterns = [
        /==(🔴|🟠|🟡|🟢|🔵|🟣)?([^=\n]+)==/g,
        /<mark class="hl-(?:red|orange|yellow|green|blue|purple)">([\s\S]*?)<\/mark>/gi,
        /==\[(?:red|orange|yellow|green|blue|purple)\]([\s\S]*?)==/gi,
      ];

      let found = false;
      for (const pat of hlPatterns) {
        let m: RegExpExecArray | null;
        while ((m = pat.exec(lineText)) !== null) {
          const mStart = m.index;
          const mEnd = mStart + m[0].length;
          if (offset >= mStart && offset <= mEnd) {
            from = line.from + mStart;
            to = line.from + mEnd;
            selectedText = m[0];
            found = true;
            break;
          }
        }
        if (found) break;
      }

      if (!found) {
        const word = view.state.wordAt(from);
        if (word && word.from >= line.from && word.to <= line.to) {
          from = word.from;
          to = word.to;
          selectedText = view.state.sliceDoc(from, to);
        } else {
          // Look backwards on current line for word behind cursor
          const textBefore = lineText.slice(0, offset);
          const match = textBefore.match(/([\p{L}\p{N}_]+)\s*$/u);
          if (match) {
            const wordStr = match[1];
            const matchIndex = match.index ?? 0;
            from = line.from + matchIndex;
            to = from + wordStr.length;
            selectedText = wordStr;
          }
        }
      }
    }

    const line = view.state.doc.lineAt(from);
    const lineText = line.text;
    const offsetInLineFrom = from - line.from;
    const offsetInLineTo = to - line.from;

    const beforeText = lineText.slice(0, offsetInLineFrom);
    const afterText = lineText.slice(offsetInLineTo);

    const surroundingRegexBefore = /==(🔴|🟠|🟡|🟢|🔵|🟣)?$/;
    const surroundingRegexAfter = /^==/;

    const markOpenRegex = /<mark class="hl-(?:red|orange|yellow|green|blue|purple)">$/i;
    const markCloseRegex = /^<\/mark>/i;

    const bracketOpenRegex = /==\[(?:red|orange|yellow|green|blue|purple)\]$/i;
    const bracketCloseRegex = /^==/;

    // Strip existing highlight delimiters and emoji from inside selectedText
    let cleanText = selectedText;
    cleanText = cleanText
      .replace(/^<mark class="hl-[a-z]+">/i, '')
      .replace(/<\/mark>$/i, '')
      .replace(/^==\[[a-z]+\]/i, '')
      .replace(/^==(🔴|🟠|🟡|🟢|🔵|🟣)?/, '')
      .replace(/==$/, '')
      .trim();

    let replaceFrom = from;
    let replaceTo = to;

    // Check if delimiters immediately surround the selection
    if (surroundingRegexBefore.test(beforeText) && surroundingRegexAfter.test(afterText)) {
      const matchBefore = beforeText.match(surroundingRegexBefore)!;
      replaceFrom = from - matchBefore[0].length;
      replaceTo = to + 2;
    } else if (markOpenRegex.test(beforeText) && markCloseRegex.test(afterText)) {
      const matchOpen = beforeText.match(markOpenRegex)!;
      replaceFrom = from - matchOpen[0].length;
      replaceTo = to + 7;
    } else if (bracketOpenRegex.test(beforeText) && bracketCloseRegex.test(afterText)) {
      const matchOpen = beforeText.match(bracketOpenRegex)!;
      replaceFrom = from - matchOpen[0].length;
      replaceTo = to + 2;
    }

    const hasContent = Boolean(cleanText);
    const newWrapped = `==${colorEmoji}${cleanText}==`;

    view.dispatch({
      changes: { from: replaceFrom, to: replaceTo, insert: newWrapped },
      selection: {
        anchor: hasContent
          ? replaceFrom + newWrapped.length
          : replaceFrom + 2 + colorEmoji.length,
      },
    });

    const newDoc = view.state.doc.toString();
    lastDispatchedDocRef.current = newDoc;
    updateContent(newDoc);
    view.focus();
  };

  const handleInsertFootnote = () => {
    console.log('[Urano Menu] Ejecutando comando: Nota al pie');
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;

    const doc = view.state.doc;
    const docText = doc.toString();

    // 1. Calcular el número más alto existente [^1], [^2], etc.
    const fnRegex = /\[\^(\d+)\]/g;
    let maxN = 0;
    let match: RegExpExecArray | null;
    while ((match = fnRegex.exec(docText)) !== null) {
      const val = parseInt(match[1], 10);
      if (!isNaN(val) && val > maxN) {
        maxN = val;
      }
    }
    const n = maxN + 1;

    // 2. Insertar [^n] en la posición actual del cursor (o justo después de la selección)
    const sel = view.state.selection.main;
    const insertPos = sel.empty ? sel.from : sel.to;
    const insertRef = `[^${n}]`;

    // 3. Al final del documento agregar una nueva línea con [^n]: 
    const docLen = doc.length;
    const docEndsWithNewline = docLen > 0 && doc.sliceString(docLen - 1, docLen) === '\n';
    const defPrefix = docEndsWithNewline ? '' : '\n';
    const defText = `${defPrefix}[^${n}]: `;

    if (insertPos >= docLen) {
      const fullInsert = `${insertRef}${defText}`;
      const targetPos = docLen + fullInsert.length;
      view.dispatch({
        changes: { from: docLen, to: docLen, insert: fullInsert },
        selection: { anchor: targetPos },
        scrollIntoView: true,
      });
    } else {
      const targetPos = docLen + insertRef.length + defText.length;
      view.dispatch({
        changes: [
          { from: insertPos, to: insertPos, insert: insertRef },
          { from: docLen, to: docLen, insert: defText },
        ],
        selection: { anchor: targetPos },
        scrollIntoView: true,
      });
    }

    const newDoc = view.state.doc.toString();
    lastDispatchedDocRef.current = newDoc;
    updateContent(newDoc);
    view.focus();
  };

  const handleInsertTable = () => {
    console.log('[Urano Menu] Ejecutando comando: Insertar Tabla 2x2 Limpia');
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;
    const sel = view.state.selection.main;

    const currentTables = findAllTables(view.state.doc);
    const enclosingTable = currentTables.find(
      (t) => sel.from >= t.from && sel.from <= t.to
    );

    let insertFrom = sel.from;
    let insertTo = sel.to;
    if (enclosingTable) {
      insertFrom = enclosingTable.to;
      insertTo = enclosingTable.to;
    }

    const docLen = view.state.doc.length;
    const textBefore = view.state.sliceDoc(0, insertFrom);
    const textAfter = view.state.sliceDoc(insertTo);

    let prefix = '';
    if (insertFrom > 0) {
      if (textBefore.endsWith('\n\n')) {
        prefix = '';
      } else if (textBefore.endsWith('\n')) {
        prefix = '\n';
      } else {
        prefix = '\n\n';
      }
    }

    let suffix = '\n';
    if (insertTo < docLen && !textAfter.startsWith('\n')) {
      suffix = '\n\n';
    }

    const tableMarkdown = '|  |  |\n| --- | --- |\n|  |  |';
    const insert = `${prefix}${tableMarkdown}${suffix}`;
    const targetPos = insertFrom + prefix.length;

    const prevTables = currentTables.filter((t) => t.from < insertFrom);
    const targetTableIndex = prevTables.length;

    setPendingTableFocus({ tableIndex: targetTableIndex, row: 0, col: 0 });

    view.dispatch({
      changes: { from: insertFrom, to: insertTo, insert },
      selection: { anchor: targetPos },
    });

    const newDoc = view.state.doc.toString();
    lastDispatchedDocRef.current = newDoc;
    updateContent(newDoc);
    view.focus();
  };

  const handleInsertCallout = () => {
    console.log('[Urano Menu] Ejecutando comando: Callout');
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;
    const sel = view.state.selection.main;
    const line = view.state.doc.lineAt(sel.from);
    const prefix = line.text.trim().length > 0 ? '\n' : '';
    const selected = view.state.sliceDoc(sel.from, sel.to);
    const content = selected ? selected : t('editor.insert.calloutContent');
    const calloutTitle = t('editor.insert.calloutTitle');
    const insert = `${prefix}> [!NOTE] ${calloutTitle}\n> ${content}\n`;
    const titleStart = sel.from + prefix.length + 10;
    const titleEnd = titleStart + calloutTitle.length;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert },
      selection: { anchor: titleStart, head: titleEnd },
    });
    const newDoc = view.state.doc.toString();
    lastDispatchedDocRef.current = newDoc;
    updateContent(newDoc);
    view.focus();
  };

  const handleInsertHr = () => {
    console.log('[Urano Menu] Ejecutando comando: Línea horizontal');
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;
    const sel = view.state.selection.main;
    const line = view.state.doc.lineAt(sel.from);
    const prefix = line.text.trim().length > 0 ? '\n' : '';
    const insertText = `${prefix}---\n\n`;
    const targetAnchor = sel.from + insertText.length;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: insertText },
      selection: { anchor: targetAnchor },
    });
    const newDoc = view.state.doc.toString();
    lastDispatchedDocRef.current = newDoc;
    updateContent(newDoc);
    view.focus();
  };

  const handleInsertCode = () => {
    console.log('[Urano Menu] Ejecutando comando: Bloque de código');
    const view = viewRef.current || getActiveEditorView();
    if (!view) {
      console.warn('[Urano Menu] EditorView no disponible');
      return;
    }
    const sel = view.state.selection.main;
    const line = view.state.doc.lineAt(sel.from);
    const prefix = line.text.trim().length > 0 ? '\n' : '';
    const selectedText = view.state.sliceDoc(sel.from, sel.to);
    const insertText = selectedText ? `${prefix}\`\`\`\n${selectedText}\n\`\`\`\n` : `${prefix}\`\`\`\n\n\`\`\`\n`;
    const targetAnchor = sel.from + prefix.length + 4;

    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: insertText },
      selection: { anchor: targetAnchor },
    });

    const newDoc = view.state.doc.toString();
    lastDispatchedDocRef.current = newDoc;
    updateContent(newDoc);
    view.focus();
  };

  const handleInsertMath = () => {
    console.log('[Urano Menu] Ejecutando comando: Bloque matemático');
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;
    const sel = view.state.selection.main;
    const line = view.state.doc.lineAt(sel.from);
    const selectedText = view.state.sliceDoc(sel.from, sel.to);
    const prefix = line.text.trim().length > 0 ? '\n' : '';
    const content = selectedText || '';
    const insertText = `${prefix}$$\n${content}\n$$\n`;
    const targetAnchor = sel.from + prefix.length + 3;

    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: insertText },
      selection: {
        anchor: targetAnchor,
        head: content ? targetAnchor + content.length : targetAnchor,
      },
    });
    const newDoc = view.state.doc.toString();
    lastDispatchedDocRef.current = newDoc;
    updateContent(newDoc);
    view.focus();
  };

  const handleInsertNewBase = async () => {
    console.log('[Urano Menu] Ejecutando comando: Nueva base');
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;

    try {
      const { createBaseFile, activeVault } = useVaultStore.getState();
      const normActive = activeFile ? normalizePath(activeFile) : '';
      const parentDir = normActive
        ? normActive.substring(0, normActive.lastIndexOf('/'))
        : activeVault || undefined;

      const res = await createBaseFile(parentDir);
      if (!res.fileName) return;

      const sel = view.state.selection.main;
      const insertText = `![[${res.fileName}]]`;

      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: insertText },
        selection: { anchor: sel.from + insertText.length },
      });

      const newDoc = view.state.doc.toString();
      lastDispatchedDocRef.current = newDoc;
      updateContent(newDoc);
      view.focus();
      showNotice(t('editor.notices.baseCreated', { name: res.fileName }), 3000, 'success');
    } catch (err) {
      console.error('Error al insertar nueva base:', err);
      showNotice(t('editor.notices.baseCreateFailed'), 3000, 'error');
    }
  };

  const handleCut = () => {
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;
    const sel = view.state.selection.main;
    const text = view.state.sliceDoc(sel.from, sel.to);
    if (text) {
      navigator.clipboard.writeText(text);
      view.dispatch({ changes: { from: sel.from, to: sel.to, insert: '' } });
      const newDoc = view.state.doc.toString();
      lastDispatchedDocRef.current = newDoc;
      updateContent(newDoc);
      view.focus();
    }
  };

  const handleCopy = () => {
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;
    const sel = view.state.selection.main;
    const text = view.state.sliceDoc(sel.from, sel.to);
    if (text) {
      navigator.clipboard.writeText(text);
    }
  };

  const handlePaste = async () => {
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;
    try {
      // 1. Intentar leer imagen del portapapeles nativo del SO vía Tauri/arboard
      try {
        const nativeBytes = toUint8Array(
          await invoke<ArrayBuffer | number[] | null>('read_clipboard_image')
        );
        if (nativeBytes && nativeBytes.length > 0) {
          const file = new File([nativeBytes], 'pasted_image.png', { type: 'image/png' });
          await procesarPegadoDeImagen(file, view);
          view.focus();
          return;
        }
      } catch (nativeErr) {
        console.warn('Native clipboard image read failed:', nativeErr);
      }

      // 2. Intentar leer imagen del portapapeles web
      if (navigator.clipboard && navigator.clipboard.read) {
        try {
          const clipboardItems = await navigator.clipboard.read();
          for (const item of clipboardItems) {
            for (const type of item.types) {
              if (type.startsWith('image/')) {
                const blob = await item.getType(type);
                const ext = type === 'image/jpeg' ? 'jpg' : type.split('/')[1] || 'png';
                const file = new File([blob], `clipboard_image.${ext}`, { type });
                await procesarPegadoDeImagen(file, view);
                view.focus();
                return;
              }
            }
          }
        } catch {
          // Ignorar y proceder a pegado de texto
        }
      }

      const text = await navigator.clipboard.readText();
      const sel = view.state.selection.main;
      view.dispatch({ changes: { from: sel.from, to: sel.to, insert: text } });
      const newDoc = view.state.doc.toString();
      lastDispatchedDocRef.current = newDoc;
      updateContent(newDoc);
      view.focus();
    } catch (err) {
      console.error('Clipboard paste failed:', err);
    }
  };

  const handlePastePlainText = async () => {
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;
    try {
      const text = await navigator.clipboard.readText();
      const plain = text.replace(/\r\n/g, '\n');
      const sel = view.state.selection.main;
      view.dispatch({ changes: { from: sel.from, to: sel.to, insert: plain } });
      const newDoc = view.state.doc.toString();
      lastDispatchedDocRef.current = newDoc;
      updateContent(newDoc);
      view.focus();
    } catch (err) {
      console.error('Clipboard paste plain text failed:', err);
    }
  };

  const handleSelectAll = () => {
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;
    view.dispatch({
      selection: { anchor: 0, head: view.state.doc.length },
    });
    view.focus();
  };

  const handleAddInternalLink = () => {
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;
    const sel = view.state.selection.main;
    if (!sel.empty) {
      const text = view.state.sliceDoc(sel.from, sel.to);
      const replacement = `[[${text}]]`;
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: replacement },
        selection: { anchor: sel.from + 2, head: sel.from + 2 + text.length },
      });
      const newDoc = view.state.doc.toString();
      lastDispatchedDocRef.current = newDoc;
      updateContent(newDoc);
      view.focus();
    } else {
      const pos = sel.from;
      view.dispatch({
        changes: { from: pos, to: pos, insert: '[[]]' },
        selection: { anchor: pos + 2, head: pos + 2 },
      });
      const newDoc = view.state.doc.toString();
      lastDispatchedDocRef.current = newDoc;
      updateContent(newDoc);
      view.focus();

      setTimeout(() => {
        const coords = view.coordsAtPos(pos + 2);
        if (coords) {
          setSuggestCoords({
            top: coords.bottom + 6,
            left: Math.max(20, Math.min(coords.left, window.innerWidth - 280)),
          });
          setSuggestQuery('');
          setSuggestIndex(0);
          setShowSuggest(true);
        }
      }, 50);
    }
  };

  const handleAddExternalLink = () => {
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;
    const sel = view.state.selection.main;
    if (!sel.empty) {
      const text = view.state.sliceDoc(sel.from, sel.to);
      const replacement = `[${text}](url)`;
      const urlStart = sel.from + 1 + text.length + 2;
      const urlEnd = urlStart + 3;
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: replacement },
        selection: { anchor: urlStart, head: urlEnd },
      });
      const newDoc = view.state.doc.toString();
      lastDispatchedDocRef.current = newDoc;
      updateContent(newDoc);
      view.focus();
    } else {
      const pos = sel.from;
      const replacement = '[](url)';
      view.dispatch({
        changes: { from: pos, to: pos, insert: replacement },
        selection: { anchor: pos + 1, head: pos + 1 },
      });
      const newDoc = view.state.doc.toString();
      lastDispatchedDocRef.current = newDoc;
      updateContent(newDoc);
      view.focus();
    }
  };

  const handleSearchSelection = (text: string) => {
    (window as any).__uranoInitialSearchQuery = text;
    window.dispatchEvent(new CustomEvent('urano-search', { detail: { query: text } }));
  };

  const handleExtractSelection = (
    selectedText: string,
    selFrom: number,
    selTo: number,
    initialQuery?: string
  ) => {
    const view = viewRef.current || getActiveEditorView();
    if (!view || !selectedText || !activeFile) return;

    const currentNotePath = activeFile;
    window.dispatchEvent(
      new CustomEvent('urano-note-composer-open', {
        detail: {
          mode: 'extract',
          fromPath: currentNotePath,
          extractedText: selectedText,
          initialQuery,
          onExtracted: (replacementText: string) => {
            const activeView = viewRef.current || getActiveEditorView();
            const currentVaultFile = useVaultStore.getState().activeFile;
            if (!activeView || !isSamePath(currentVaultFile, currentNotePath)) return;
            const docLen = activeView.state.doc.length;
            const clampedFrom = Math.max(0, Math.min(selFrom, docLen));
            const clampedTo = Math.max(clampedFrom, Math.min(selTo, docLen));
            activeView.dispatch({
              changes: { from: clampedFrom, to: clampedTo, insert: replacementText },
              selection: { anchor: clampedFrom + replacementText.length },
            });
            const newDoc = activeView.state.doc.toString();
            lastDispatchedDocRef.current = newDoc;
            updateContent(newDoc);
            void saveCurrentFile();
            activeView.focus();
          },
        },
      })
    );
  };

  const handleExtractHeading = (pos?: number) => {
    const view = viewRef.current || getActiveEditorView();
    if (!view || !activeFile) return;
    const targetPos = pos !== undefined ? pos : view.state.selection.main.head;
    const section = getHeadingSectionAtPos(view.state.doc.toString(), targetPos);
    if (!section || !section.content.trim()) {
      showNotice(t('noteComposer.noHeadingNotice'), 2500, 'warning');
      return;
    }
    handleExtractSelection(section.content, section.from, section.to, section.headingTitle);
  };

  const findLinkTargetAtCursor = (view: EditorView): string | null => {
    const pos = view.state.selection.main.head;
    const line = view.state.doc.lineAt(pos);
    const rel = pos - line.from;

    const wikiRe = /(?<!!)\[\[([^\]|\r\n]+)(?:\|[^\]\r\n]*)?\]\]/g;
    let m: RegExpExecArray | null;
    while ((m = wikiRe.exec(line.text)) !== null) {
      if (rel >= m.index && rel <= m.index + m[0].length) {
        return m[1].trim();
      }
    }

    const mdRe = /(?<!!)\[[^\]]*\]\(([^)\r\n]+)\)/g;
    while ((m = mdRe.exec(line.text)) !== null) {
      if (rel >= m.index && rel <= m.index + m[0].length) {
        return m[1].trim();
      }
    }
    return null;
  };

  const handleClearFormatting = () => {
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;
    const sel = view.state.selection.main;
    let from = sel.from;
    let to = sel.to;

    if (sel.empty) {
      const pos = sel.head;
      const line = view.state.doc.lineAt(pos);
      const lineText = line.text;
      const relPos = pos - line.from;

      const patterns = [
        /\*\*(.*?)\*\*/g,
        /__(.*?)__/g,
        /~~(.*?)~~/g,
        /==(?:[🔴🟠🟡🟢🔵🟣])?(.*?)==/g,
        /`([^`]+)`/g,
        /\$([^$]+)\$/g,
        /%%([\s\S]*?)%%/g,
        /\*([^*]+)\*/g,
        /_([^_]+)_/g,
        /<\/?mark[^>]*>.*?<\/mark>/gi,
      ];

      let found = false;
      for (const pat of patterns) {
        let m: RegExpExecArray | null;
        while ((m = pat.exec(lineText)) !== null) {
          const mStart = m.index;
          const mEnd = mStart + m[0].length;
          if (relPos >= mStart && relPos <= mEnd) {
            from = line.from + mStart;
            to = line.from + mEnd;
            found = true;
            break;
          }
        }
        if (found) break;
      }

      if (!found) {
        const word = view.state.wordAt(pos);
        if (word && word.from >= line.from && word.to <= line.to) {
          from = word.from;
          to = word.to;
        } else {
          const textBefore = lineText.slice(0, relPos);
          const match = textBefore.match(/([\p{L}\p{N}_]+)\s*$/u);
          if (match) {
            const matchIndex = match.index ?? 0;
            from = line.from + matchIndex;
            to = from + match[1].length;
          } else {
            return;
          }
        }
      }
    }

    const text = view.state.sliceDoc(from, to);
    const cleaned = text
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/__(.*?)__/g, '$1')
      .replace(/~~(.*?)~~/g, '$1')
      .replace(/==(?:[🔴🟠🟡🟢🔵🟣])?(.*?)==/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\$([^$]+)\$/g, '$1')
      .replace(/%%([\s\S]*?)%%/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/_([^_]+)_/g, '$1')
      .replace(/<\/?mark[^>]*>/gi, '');

    view.dispatch({
      changes: { from, to, insert: cleaned },
      selection: { anchor: from, head: from + cleaned.length },
    });
    const newDoc = view.state.doc.toString();
    lastDispatchedDocRef.current = newDoc;
    updateContent(newDoc);
    view.focus();
  };

  const applyParagraphPrefix = (
    type:
      | 'body'
      | 'h1'
      | 'h2'
      | 'h3'
      | 'h4'
      | 'h5'
      | 'h6'
      | 'bullet'
      | 'numbered'
      | 'todo'
      | 'quote'
  ) => {
    const view = viewRef.current || getActiveEditorView();
    if (!view) return;

    const { state } = view;
    const sel = state.selection.main;
    const startLine = state.doc.lineAt(sel.from);
    const endLine = state.doc.lineAt(sel.to);

    const prefixRegex = /^(?:#{1,6}\s+|>\s+|-\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+)/;

    const changes: { from: number; to: number; insert: string }[] = [];
    let itemIndex = 1;

    for (let lineNo = startLine.number; lineNo <= endLine.number; lineNo++) {
      const line = state.doc.line(lineNo);
      const text = line.text;
      const match = text.match(prefixRegex);
      const content = match ? text.slice(match[0].length) : text;

      let newPrefix = '';
      switch (type) {
        case 'body':
          newPrefix = '';
          break;
        case 'h1':
          newPrefix = '# ';
          break;
        case 'h2':
          newPrefix = '## ';
          break;
        case 'h3':
          newPrefix = '### ';
          break;
        case 'h4':
          newPrefix = '#### ';
          break;
        case 'h5':
          newPrefix = '##### ';
          break;
        case 'h6':
          newPrefix = '###### ';
          break;
        case 'bullet':
          newPrefix = '- ';
          break;
        case 'numbered':
          newPrefix = `${itemIndex}. `;
          itemIndex++;
          break;
        case 'todo':
          newPrefix = '- [ ] ';
          break;
        case 'quote':
          newPrefix = '> ';
          break;
      }

      changes.push({
        from: line.from,
        to: line.to,
        insert: `${newPrefix}${content}`,
      });
    }

    view.dispatch({ changes });
    const newDoc = view.state.doc.toString();
    lastDispatchedDocRef.current = newDoc;
    updateContent(newDoc);
    view.focus();
  };

  return {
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
  };
}
