import React, { useEffect, useMemo, useState } from 'react';
import { FileInput } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { applyLinkChanges } from '../../services/linkRefactorService';
import { useT } from '../../stores/localeStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useVaultStore } from '../../stores/vaultStore';
import { getRelativeVaultPath } from '../../utils/pathUtils';
import { useNoticeStore } from '../common/Notice';
import { PluginModal, primaryButtonClass, secondaryButtonClass } from '../common/PluginModal';
import {
  buildZettelIndex,
  convertMarkdown,
  DEFAULT_CONVERSIONS,
  type ConversionOptions,
} from './markdownConverter';

const CONVERSIONS: { id: keyof ConversionOptions; from: string; to: string }[] = [
  { id: 'roamHighlights', from: '^^texto^^', to: '==texto==' },
  { id: 'roamTags', from: '#[[mi etiqueta]]', to: '#mi-etiqueta' },
  { id: 'roamTasks', from: '{{[[TODO]]}}', to: '[ ]' },
  { id: 'bearHighlights', from: '::texto::', to: '==texto==' },
  { id: 'zettelLinks', from: '[[202401011200]]', to: '[[202401011200 Nota]]' },
];

/** Core plugin "Markdown format importer": rewrites notes that come from other apps. */
export const MarkdownImporterModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const t = useT();
  const activeVault = useVaultStore((s) => s.activeVault);
  const files = useVaultStore((s) => s.files);
  const recoveryEnabled = useSettingsStore((s) => s.settings.corePlugins['file-recovery']);
  const [options, setOptions] = useState<ConversionOptions>(DEFAULT_CONVERSIONS);
  const [notes, setNotes] = useState<{ path: string; content: string }[] | null>(null);
  const [unreadable, setUnreadable] = useState(0);
  const [busy, setBusy] = useState(false);

  // Work on what is on disk right now, with the open note already saved
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { isDirty, activeFile, saveCurrentFile } = useVaultStore.getState();
      if (isDirty && activeFile) await saveCurrentFile();
      const paths = files.filter((f) => !f.isDir && /\.(md|markdown)$/i.test(f.path)).map((f) => f.path);
      const loaded: { path: string; content: string }[] = [];
      for (let i = 0; i < paths.length && !cancelled; i += 20) {
        const batch = await Promise.all(
          paths.slice(i, i + 20).map((path) =>
            invoke<string>('read_file', { filePath: path }).then(
              (content) => ({ path, content }),
              () => null
            )
          )
        );
        for (const note of batch) if (note) loaded.push(note);
      }
      if (cancelled) return;
      setUnreadable(paths.length - loaded.length);
      setNotes(loaded);
    })();
    return () => {
      cancelled = true;
    };
    // Read once per opening: the list must not change under the user's preview
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changes = useMemo(() => {
    if (!notes) return [];
    const index = buildZettelIndex(notes.map((n) => n.path));
    return notes.flatMap(({ path, content }) => {
      const newContent = convertMarkdown(content, options, index);
      return newContent === content ? [] : [{ filePath: path, originalContent: content, newContent, count: 1 }];
    });
  }, [notes, options]);

  const convert = async () => {
    setBusy(true);
    try {
      const { recordSnapshot } = useSettingsStore.getState();
      for (const change of changes) recordSnapshot(change.filePath, change.originalContent, true);
      await applyLinkChanges(changes);
      const { notesContentMap, refreshTree } = useVaultStore.getState();
      const failed = changes.filter((c) => notesContentMap[c.filePath] !== c.newContent).length;
      useNoticeStore
        .getState()
        .showNotice(
          failed > 0
            ? t('markdownImporter.partial', { done: changes.length - failed, failed })
            : t('markdownImporter.done', { count: changes.length }),
          4000,
          failed > 0 ? 'warning' : 'success'
        );
      void refreshTree().catch(() => {});
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <PluginModal
      title={t('markdownImporter.title')}
      icon={<FileInput size={16} />}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="p-4 flex flex-col gap-2 border-b border-urano-border shrink-0">
        <p className="text-xs text-urano-muted mb-1">{t('markdownImporter.intro')}</p>
        {CONVERSIONS.map(({ id, from, to }) => (
          <label key={id} className="flex items-center gap-2.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={options[id]}
              disabled={busy}
              onChange={(e) => setOptions((prev) => ({ ...prev, [id]: e.target.checked }))}
              className="accent-orange-500"
            />
            <span className="flex-1">{t(`markdownImporter.options.${id}`)}</span>
            <code className="text-[11px] text-urano-faint">
              {from} → {to}
            </code>
          </label>
        ))}
      </div>
      <div className="px-4 py-2 text-xs text-urano-muted border-b border-urano-border shrink-0">
        {!notes
          ? t('markdownImporter.scanning')
          : t('markdownImporter.affected', { count: changes.length, total: notes.length })}
        {unreadable > 0 && ` · ${t('markdownImporter.unreadable', { count: unreadable })}`}
      </div>
      <div className="flex-1 min-h-[60px] overflow-y-auto px-4 py-2">
        {changes.map((c) => (
          <div key={c.filePath} className="text-xs text-urano-text truncate py-0.5">
            {getRelativeVaultPath(c.filePath, activeVault || '')}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2 p-3 border-t border-urano-border bg-urano-sidebar shrink-0">
        <span className="flex-1 text-[11px] text-urano-faint">
          {t(recoveryEnabled ? 'markdownImporter.recoverable' : 'markdownImporter.notRecoverable')}
        </span>
        <button type="button" onClick={onClose} disabled={busy} className={secondaryButtonClass}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          onClick={() => void convert()}
          disabled={busy || changes.length === 0}
          className={primaryButtonClass}
        >
          {t('markdownImporter.convert', { count: changes.length })}
        </button>
      </div>
    </PluginModal>
  );
};
