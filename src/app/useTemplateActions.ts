import { useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useVaultStore } from '../stores/vaultStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useLocaleStore, type useT } from '../stores/localeStore';
import type { useNoticeStore } from '../components/common/Notice';
import { getActiveEditorView } from '../components/editor/Editor';
import { getCleanFileName } from '../utils/pathUtils';
import {
  resolveTemplateFolder,
  resolveTemplateVariables,
  buildTemplateEditorChanges,
  formatCurrentDateForTemplate,
  formatCurrentTimeForTemplate,
  type VaultTemplateFile,
} from '../utils/templatesUtils';

type VaultState = ReturnType<typeof useVaultStore.getState>;

interface TemplateActionsOptions {
  activeFile: string | null;
  activeVault: string | null;
  t: ReturnType<typeof useT>;
  showNotice: ReturnType<typeof useNoticeStore.getState>['showNotice'];
  createUntitledNote: VaultState['createUntitledNote'];
  updateContent: VaultState['updateContent'];
  saveCurrentFile: VaultState['saveCurrentFile'];
}

/** Template Picker Modal state and the Templates core plugin commands. */
export function useTemplateActions({
  activeFile,
  activeVault,
  t,
  showNotice,
  createUntitledNote,
  updateContent,
  saveCurrentFile,
}: TemplateActionsOptions) {
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [availableTemplates, setAvailableTemplates] = useState<VaultTemplateFile[]>([]);
  const openTemplateModalRef = useRef<() => void>(() => {});

  const handleOpenTemplateModal = () => {
    const { fileTree: latestTree, activeVault: latestVault } = useVaultStore.getState();
    const { templatesFolder } = useSettingsStore.getState().settings;
    const resolution = resolveTemplateFolder(latestTree, latestVault, templatesFolder);

    if (resolution.status === 'no-folder') {
      showNotice(t('templates.notices.noFolderSet'), 4000, 'error');
      return;
    }
    if (resolution.status === 'invalid-folder') {
      showNotice(t('templates.notices.invalidFolder'), 4000, 'error');
      return;
    }
    if (resolution.status === 'not-found') {
      showNotice(
        t('templates.notices.folderNotFound', { folderOption: resolution.folderOption }),
        4000,
        'error'
      );
      return;
    }

    setAvailableTemplates(resolution.templates);
    setShowTemplateModal(true);
  };
  openTemplateModalRef.current = handleOpenTemplateModal;

  const insertPlainTextAtCursor = (text: string) => {
    const view = getActiveEditorView();
    if (!view || !activeFile || activeFile.endsWith('.canvas') || activeFile.endsWith('.base')) {
      showNotice(t('templates.notices.noActiveEditor'), 3000, 'info');
      return;
    }
    const from = view.state.selection.main.from;
    const to = view.state.selection.main.to;
    view.dispatch(
      view.state.update({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length },
        userEvent: 'input.template',
      })
    );
    view.focus();
  };

  const handleInsertCurrentDate = () => {
    const { templatesDateFormat } = useSettingsStore.getState().settings;
    const language = useLocaleStore.getState().language;
    insertPlainTextAtCursor(formatCurrentDateForTemplate(templatesDateFormat, language));
  };

  const handleInsertCurrentTime = () => {
    const { templatesTimeFormat } = useSettingsStore.getState().settings;
    const language = useLocaleStore.getState().language;
    insertPlainTextAtCursor(formatCurrentTimeForTemplate(templatesTimeFormat, language));
  };

  // Insert selected vault template into note (1:1 with Obsidian core Templates plugin)
  const handleInsertTemplate = async (template: VaultTemplateFile) => {
    setShowTemplateModal(false);

    const vaultState = useVaultStore.getState();
    let rawTemplate = vaultState.notesContentMap[template.path];
    if (rawTemplate === undefined) {
      try {
        rawTemplate = await invoke<string>('read_file', { filePath: template.path });
      } catch {
        showNotice(t('templates.notices.readError'), 4000, 'error');
        return;
      }
    }

    const currentSettings = useSettingsStore.getState().settings;
    const language = useLocaleStore.getState().language;
    const currentFile = vaultState.activeFile;
    const view = getActiveEditorView();

    if (view && currentFile && !currentFile.endsWith('.canvas') && !currentFile.endsWith('.base')) {
      const title = getCleanFileName(currentFile);
      const resolved = resolveTemplateVariables(rawTemplate, {
        title,
        date: new Date(),
        dateFormat: currentSettings.templatesDateFormat,
        timeFormat: currentSettings.templatesTimeFormat,
        locale: language,
      });
      const result = buildTemplateEditorChanges(
        view.state.doc.toString(),
        view.state.selection.main.from,
        view.state.selection.main.to,
        resolved
      );
      if (result.error === 'invalid-properties') {
        showNotice(t('templates.notices.invalidProperties'), 4000, 'error');
        return;
      }
      view.dispatch(
        view.state.update({
          changes: result.changes,
          selection: { anchor: result.nextSelectionAnchor },
          userEvent: 'input.template',
        })
      );
      view.focus();
      return;
    }

    if (currentFile && currentFile.toLowerCase().endsWith('.md')) {
      showNotice(t('templates.notices.noActiveEditor'), 3500, 'info');
      return;
    }

    const newNote = await createUntitledNote(activeVault || undefined);
    if (newNote?.path) {
      const resolved = resolveTemplateVariables(rawTemplate, {
        title: getCleanFileName(newNote.path),
        date: new Date(),
        dateFormat: currentSettings.templatesDateFormat,
        timeFormat: currentSettings.templatesTimeFormat,
        locale: language,
      });
      updateContent(resolved);
      await saveCurrentFile();
      showNotice(t('app.notices.noteCreatedWithTemplate'), 2500, 'info');
    }
  };

  return {
    showTemplateModal,
    setShowTemplateModal,
    availableTemplates,
    openTemplateModalRef,
    handleOpenTemplateModal,
    handleInsertCurrentDate,
    handleInsertCurrentTime,
    handleInsertTemplate,
  };
}
