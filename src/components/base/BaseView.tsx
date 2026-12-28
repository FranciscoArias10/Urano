import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  Table,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  FileText,
  Folder,
  Tag,
  Clock,
  HardDrive,
  ExternalLink,
  Plus,
} from 'lucide-react';
import { useVaultStore } from '../../stores/vaultStore';
import { useT } from '../../stores/localeStore';
import { FileItem } from '../../types';
import { getCleanFileName } from '../../utils/pathUtils';
import {
  BaseColumnId,
  BaseConfig,
  BaseSortField,
  defaultBaseConfig,
  parseBaseConfig,
  serializeBaseConfig,
} from './baseConfig';

const SAVE_DEBOUNCE_MS = 400;

interface BaseViewProps {
  filePath: string;
}

/** Inline #tags of a note (ignoring markdown headings). */
export function extractInlineTags(content: string): string[] {
  const found = content.match(/(?:^|\s)#([a-zA-Z0-9_\-/]+)/g) || [];
  return Array.from(new Set(found.map((t) => t.trim().replace(/^#/, ''))));
}

interface NoteRow {
  path: string;
  name: string;
  folder: string;
  tags: string[];
  mtime: number;
  size: number;
}

export const BaseView: React.FC<BaseViewProps> = ({ filePath }) => {
  const { fileTree, notesIndex, selectFile, createUntitledNote } = useVaultStore();
  const t = useT();
  const [config, setConfig] = useState<BaseConfig>(() => defaultBaseConfig());
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');

  const configRef = useRef<BaseConfig>(config);
  const pendingSaveRef = useRef<{ path: string; content: string } | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushSave = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;
    try {
      await invoke('write_file', { filePath: pending.path, content: pending.content });
    } catch (err) {
      console.error('Error al guardar la base:', pending.path, err);
    }
  }, []);

  // Load .base content from disk whenever the file changes
  useEffect(() => {
    let cancelled = false;
    setLoadState('loading');

    (async () => {
      try {
        const raw = await invoke<string>('read_file', { filePath });
        if (cancelled) return;
        const parsed = parseBaseConfig(raw);
        configRef.current = parsed;
        setConfig(parsed);
        setLoadState('ready');
      } catch (err) {
        if (cancelled) return;
        console.error('Error al leer la base:', filePath, err);
        // Never overwrite a file we could not parse
        setLoadState('error');
      }
    })();

    return () => {
      cancelled = true;
      void flushSave();
    };
  }, [filePath, flushSave]);

  const updateConfig = useCallback(
    (patch: Partial<BaseConfig>) => {
      if (loadState !== 'ready') return;
      const next = { ...configRef.current, ...patch };
      configRef.current = next;
      setConfig(next);
      pendingSaveRef.current = { path: filePath, content: serializeBaseConfig(next) };
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => void flushSave(), SAVE_DEBOUNCE_MS);
    },
    [filePath, loadState, flushSave]
  );

  const filterQuery = config.query;
  const sortField: BaseSortField = config.sort[0]?.field ?? 'name';
  const sortDirection = config.sort[0]?.order ?? 'asc';
  const visibleColumns = useMemo(() => new Set<BaseColumnId>(config.columns), [config.columns]);

  // Flatten all files from fileTree
  const allNotes = useMemo(() => {
    const list: NoteRow[] = [];

    const traverse = (items: FileItem[], folderPath: string) => {
      for (const item of items) {
        if (item.isDir) {
          traverse(item.children || [], `${folderPath}/${item.name}`);
        } else {
          const content = notesIndex[item.path] || '';
          const tags = extractInlineTags(content);

          list.push({
            path: item.path,
            name: getCleanFileName(item.name),
            folder: folderPath || '/',
            tags,
            mtime: item.mtime ? item.mtime * 1000 : Date.now(),
            size: item.size || 0,
          });
        }
      }
    };

    traverse(fileTree, '');
    return list;
  }, [fileTree, notesIndex]);

  // Filtered & Sorted notes
  const displayedNotes = useMemo(() => {
    let result = allNotes;

    if (filterQuery.trim()) {
      const q = filterQuery.toLowerCase();
      result = result.filter(
        (n) =>
          n.name.toLowerCase().includes(q) ||
          n.folder.toLowerCase().includes(q) ||
          n.tags.some((t) => t.toLowerCase().includes(q))
      );
    }

    result = [...result].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'name') cmp = a.name.localeCompare(b.name, undefined, { numeric: true });
      else if (sortField === 'folder') cmp = a.folder.localeCompare(b.folder);
      else if (sortField === 'mtime') cmp = a.mtime - b.mtime;
      else if (sortField === 'size') cmp = a.size - b.size;

      return sortDirection === 'asc' ? cmp : -cmp;
    });

    return result;
  }, [allNotes, filterQuery, sortField, sortDirection]);

  const toggleSort = (field: BaseSortField) => {
    if (sortField === field) {
      updateConfig({ sort: [{ field, order: sortDirection === 'asc' ? 'desc' : 'asc' }] });
    } else {
      updateConfig({ sort: [{ field, order: 'asc' }] });
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  };

  const formatDate = (ms: number) => {
    const d = new Date(ms);
    return d.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const baseName = getCleanFileName(filePath) || t('base.defaultName');

  if (loadState === 'error') {
    return (
      <div className="flex flex-col items-center justify-center w-full h-full bg-urano-sidebar text-urano-muted text-xs gap-1">
        <span className="font-semibold text-urano-text">{baseName}</span>
        <span>{t('base.loadError')}</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col w-full h-full bg-urano-sidebar text-urano-text select-none overflow-hidden">
      {/* Base Header / Filter Bar */}
      <div className="px-6 py-4 border-b border-urano-border flex items-center justify-between gap-4 bg-urano-bg">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 bg-orange-500/15 text-orange-400 rounded-md border border-orange-500/30">
            <Table size={16} />
          </div>
          <div>
            <h1 className="text-sm font-semibold text-urano-text">{baseName}</h1>
            <p className="text-[11px] text-urano-muted">
              {t('base.indexedNotes', { shown: displayedNotes.length, total: allNotes.length })}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Search Filter */}
          <div className="flex items-center gap-2 bg-urano-sidebar px-2.5 py-1.5 rounded-md border border-urano-border text-xs">
            <Search size={13} className="text-urano-muted" />
            <input
              type="text"
              placeholder={t('base.filterPlaceholder')}
              value={filterQuery}
              onChange={(e) => updateConfig({ query: e.target.value })}
              className="bg-transparent text-urano-text outline-none w-64 placeholder-stone-500"
            />
          </div>

          {/* New Note Action */}
          <button
            onClick={() => createUntitledNote()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-orange-600 hover:bg-orange-500 text-white rounded-md transition-colors shadow-sm"
          >
            <Plus size={13} />
            <span>{t('base.newNote')}</span>
          </button>
        </div>
      </div>

      {/* Database Table Container */}
      <div className="flex-1 overflow-auto">
        <table className="w-full text-left text-xs border-collapse">
          {/* Table Headers */}
          <thead className="sticky top-0 bg-urano-sidebar border-b border-urano-border text-urano-muted z-10">
            <tr>
              {visibleColumns.has('name') && (
                <th
                  onClick={() => toggleSort('name')}
                  className="px-6 py-3 font-semibold cursor-pointer hover:text-urano-text transition-colors min-w-[220px]"
                >
                  <div className="flex items-center gap-1.5">
                    <FileText size={13} />
                    <span>{t('base.columns.name')}</span>
                    {sortField === 'name' ? (
                      sortDirection === 'asc' ? (
                        <ArrowUp size={12} className="text-orange-500" />
                      ) : (
                        <ArrowDown size={12} className="text-orange-500" />
                      )
                    ) : (
                      <ArrowUpDown size={11} className="opacity-30" />
                    )}
                  </div>
                </th>
              )}

              {visibleColumns.has('folder') && (
                <th
                  onClick={() => toggleSort('folder')}
                  className="px-4 py-3 font-semibold cursor-pointer hover:text-urano-text transition-colors min-w-[150px]"
                >
                  <div className="flex items-center gap-1.5">
                    <Folder size={13} />
                    <span>{t('base.columns.folder')}</span>
                    {sortField === 'folder' ? (
                      sortDirection === 'asc' ? (
                        <ArrowUp size={12} className="text-orange-500" />
                      ) : (
                        <ArrowDown size={12} className="text-orange-500" />
                      )
                    ) : (
                      <ArrowUpDown size={11} className="opacity-30" />
                    )}
                  </div>
                </th>
              )}

              {visibleColumns.has('tags') && (
                <th className="px-4 py-3 font-semibold min-w-[180px]">
                  <div className="flex items-center gap-1.5">
                    <Tag size={13} />
                    <span>{t('base.columns.tags')}</span>
                  </div>
                </th>
              )}

              {visibleColumns.has('mtime') && (
                <th
                  onClick={() => toggleSort('mtime')}
                  className="px-4 py-3 font-semibold cursor-pointer hover:text-urano-text transition-colors min-w-[160px]"
                >
                  <div className="flex items-center gap-1.5">
                    <Clock size={13} />
                    <span>{t('base.columns.modified')}</span>
                    {sortField === 'mtime' ? (
                      sortDirection === 'asc' ? (
                        <ArrowUp size={12} className="text-orange-500" />
                      ) : (
                        <ArrowDown size={12} className="text-orange-500" />
                      )
                    ) : (
                      <ArrowUpDown size={11} className="opacity-30" />
                    )}
                  </div>
                </th>
              )}

              {visibleColumns.has('size') && (
                <th
                  onClick={() => toggleSort('size')}
                  className="px-4 py-3 font-semibold cursor-pointer hover:text-urano-text transition-colors w-24"
                >
                  <div className="flex items-center gap-1.5">
                    <HardDrive size={13} />
                    <span>{t('base.columns.size')}</span>
                    {sortField === 'size' ? (
                      sortDirection === 'asc' ? (
                        <ArrowUp size={12} className="text-orange-500" />
                      ) : (
                        <ArrowDown size={12} className="text-orange-500" />
                      )
                    ) : (
                      <ArrowUpDown size={11} className="opacity-30" />
                    )}
                  </div>
                </th>
              )}
            </tr>
          </thead>

          {/* Table Body */}
          <tbody className="divide-y divide-[#262626]">
            {displayedNotes.length === 0 ? (
              <tr>
                <td colSpan={Math.max(visibleColumns.size, 1)} className="py-12 text-center text-urano-faint">
                  {t('base.noResults')}
                </td>
              </tr>
            ) : (
              displayedNotes.map((note) => (
                <tr
                  key={note.path}
                  data-page-preview-context="bases"
                  data-page-preview-target={note.path}
                  onClick={() => selectFile(note.path)}
                  className="hover:bg-[var(--interactive-hover)] cursor-pointer transition-colors group"
                >
                  {/* Name */}
                  {visibleColumns.has('name') && (
                    <td className="px-6 py-2.5 font-medium text-urano-text group-hover:text-orange-400 transition-colors flex items-center justify-between">
                      <span className="truncate">{note.name}</span>
                      <ExternalLink
                        size={12}
                        className="opacity-0 group-hover:opacity-60 text-orange-400 shrink-0 ml-2"
                      />
                    </td>
                  )}

                  {/* Folder */}
                  {visibleColumns.has('folder') && (
                    <td className="px-4 py-2.5 text-urano-muted truncate">
                      {note.folder}
                    </td>
                  )}

                  {/* Tags */}
                  {visibleColumns.has('tags') && (
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {note.tags.length > 0 ? (
                          note.tags.map((tag) => (
                            <span
                              key={tag}
                              className="bg-[var(--interactive-normal)] text-urano-text text-[10px] px-1.5 py-0.5 rounded border border-urano-border"
                            >
                              #{tag}
                            </span>
                          ))
                        ) : (
                          <span className="text-urano-faint">—</span>
                        )}
                      </div>
                    </td>
                  )}

                  {/* Mtime */}
                  {visibleColumns.has('mtime') && (
                    <td className="px-4 py-2.5 text-urano-muted text-[11px] font-mono">
                      {formatDate(note.mtime)}
                    </td>
                  )}

                  {/* Size */}
                  {visibleColumns.has('size') && (
                    <td className="px-4 py-2.5 text-urano-muted text-[11px] font-mono">
                      {formatSize(note.size)}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
