import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Search, X, FileText, ChevronRight, ChevronDown, Bookmark } from 'lucide-react';
import { useVaultStore } from '../../stores/vaultStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useT } from '../../stores/localeStore';
import { useNoticeStore } from '../common/Notice';
import { readNotes, searchNotes } from '../../services/vaultNotes';
import { findTags, tagMatches } from '../../utils/tagUtils';
import {
  buildGlobalSearchResults,
  FileSearchResult,
  parseTagQuery,
  requestEditorJump,
  SearchMatchSnippet,
} from './searchEngine';

const SEARCH_DELAY_MS = 150;
/** Matches added to the list each time its end is reached. */
const MATCHES_PER_PAGE = 200;
const NO_RESULTS: FileSearchResult[] = [];
const NO_FILTERS: string[] = [];

/** Reads the notes that can match `query`: tags come from the index, text from disk. */
function findNotesForQuery(
  query: string,
  vaultPath: string,
  notesIndex: Record<string, string>
): Promise<Record<string, string>> {
  const tagQuery = parseTagQuery(query);
  if (!tagQuery) return searchNotes(vaultPath, [query]);
  const paths = Object.keys(notesIndex).filter((path) =>
    findTags(notesIndex[path]).some(({ tag }) => tagMatches(tag, tagQuery))
  );
  return readNotes(paths);
}

interface GlobalSearchPanelProps {
  onOpenFile?: (filePath: string) => void;
}

export const GlobalSearchPanel: React.FC<GlobalSearchPanelProps> = ({ onOpenFile }) => {
  const t = useT();
  const {
    notesRevision,
    activeVault,
    activeFile,
    fileContent,
    selectFile,
    isBookmarked,
    toggleBookmark,
  } = useVaultStore();
  const { showNotice } = useNoticeStore();
  const userIgnoreFilters = useSettingsStore((s) => s.settings.userIgnoreFilters) || NO_FILTERS;
  const bookmarksEnabled = useSettingsStore((s) => s.settings.corePlugins.bookmarks);
  const [query, setQuery] = useState(() => (window as any).__uranoInitialSearchQuery || '');
  const trimmedQuery: string = query.trim();
  const isCurrentSearchBookmarked = Boolean(
    trimmedQuery && isBookmarked(`search:${trimmedQuery}`, 'search')
  );
  const [collapsedFiles, setCollapsedFiles] = useState<Record<string, boolean>>({});
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const handleSearchEvent = (e: Event) => {
      const customEvent = e as CustomEvent<{ query?: string }>;
      if (customEvent.detail?.query !== undefined) {
        setQuery(customEvent.detail.query);
        (window as any).__uranoInitialSearchQuery = customEvent.detail.query;
      }
      setTimeout(() => inputRef.current?.focus(), 0);
    };
    window.addEventListener('urano-search', handleSearchEvent);
    return () => window.removeEventListener('urano-search', handleSearchEvent);
  }, []);

  const [found, setFound] = useState<{ query: string; results: FileSearchResult[] } | null>(null);
  useEffect(() => {
    if (!trimmedQuery || !activeVault) {
      setFound(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      findNotesForQuery(trimmedQuery, activeVault, useVaultStore.getState().notesIndex)
        .then((notes) => {
          if (cancelled) return;
          const results = buildGlobalSearchResults(trimmedQuery, notes, {
            activeVault,
            activeFile,
            activeFileContent: fileContent,
            ignoreFilters: userIgnoreFilters,
          });
          setFound({ query: trimmedQuery, results });
        })
        .catch((err) => console.warn('No se pudo buscar en la bóveda:', err));
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmedQuery, notesRevision, activeVault, activeFile, fileContent, userIgnoreFilters]);
  // The previous results stay on screen until the new ones are ready
  const searchResults = found?.results ?? NO_RESULTS;

  // A common word can have 100,000 matches: only the ones scrolled to are drawn
  const [shownMatches, setShownMatches] = useState(MATCHES_PER_PAGE);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setShownMatches(MATCHES_PER_PAGE);
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [found?.query]);
  const visibleResults = useMemo(() => {
    const visible: { result: FileSearchResult; matches: SearchMatchSnippet[] }[] = [];
    let left = shownMatches;
    for (const result of searchResults) {
      if (left <= 0) break;
      // A collapsed file only takes one row
      const matches = collapsedFiles[result.filePath] ? [] : result.matches.slice(0, left);
      visible.push({ result, matches });
      left -= Math.max(1, matches.length);
    }
    return visible;
  }, [searchResults, shownMatches, collapsedFiles]);
  const showMoreNearEnd = (e: React.UIEvent<HTMLDivElement>) => {
    const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
    if (scrollHeight - scrollTop - clientHeight > 600 || shownMatches >= totalMatches) return;
    setShownMatches((n) => n + MATCHES_PER_PAGE);
  };

  const toggleCollapse = (filePath: string) => {
    setCollapsedFiles((prev) => ({
      ...prev,
      [filePath]: !prev[filePath],
    }));
  };

  const handleMatchClick = (filePath: string, match: SearchMatchSnippet) => {
    // Queue jump BEFORE opening so newly mounted or already-open Editor jumps to the exact match
    requestEditorJump({
      filePath,
      lineNum: match.lineNum,
      colStart: match.colStart,
      colEnd: match.colEnd,
    });
    if (onOpenFile) {
      onOpenFile(filePath);
    } else {
      void selectFile(filePath);
    }
  };

  const totalMatches = useMemo(() => {
    return searchResults.reduce((acc, curr) => acc + curr.matches.length, 0);
  }, [searchResults]);

  return (
    <div className="flex flex-col h-full bg-urano-sidebar text-urano-text select-none overflow-hidden">
      {/* Search Input Box */}
      <div className="p-3 border-b border-urano-border bg-urano-sidebar">
        <div className="flex items-center gap-2 bg-urano-sidebar px-2.5 py-1.5 rounded-md border border-urano-border text-xs">
          <Search size={13} className="text-urano-muted shrink-0" />
          <input
            ref={inputRef}
            type="text"
            placeholder={t('search.placeholder')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              (window as any).__uranoInitialSearchQuery = e.target.value;
            }}
            className="w-full bg-transparent text-urano-text outline-none placeholder-stone-500"
          />
          {trimmedQuery && bookmarksEnabled && (
            <button
              type="button"
              onClick={() => {
                const wasBookmarked = isCurrentSearchBookmarked;
                toggleBookmark({
                  type: 'search',
                  path: `search:${trimmedQuery}`,
                  title: trimmedQuery,
                  query: trimmedQuery,
                });
                showNotice(
                  wasBookmarked
                    ? t('fileTree.notices.bookmarkRemoved')
                    : t('fileTree.notices.bookmarkAdded'),
                  2000,
                  'info'
                );
              }}
              title={
                isCurrentSearchBookmarked ? t('search.removeBookmark') : t('search.addBookmark')
              }
              aria-label={
                isCurrentSearchBookmarked ? t('search.removeBookmark') : t('search.addBookmark')
              }
              className={`shrink-0 transition-colors ${
                isCurrentSearchBookmarked
                  ? 'text-orange-500 hover:text-orange-400'
                  : 'text-urano-muted hover:text-urano-text'
              }`}
            >
              <Bookmark
                size={12}
                className={isCurrentSearchBookmarked ? 'fill-orange-500' : ''}
              />
            </button>
          )}
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                (window as any).__uranoInitialSearchQuery = '';
                inputRef.current?.focus();
              }}
              className="text-urano-muted hover:text-urano-text shrink-0"
            >
              <X size={12} />
            </button>
          )}
        </div>

        {trimmedQuery && found && (
          <div className="mt-2 text-[11px] text-urano-muted flex items-center justify-between">
            <span>
              {t('search.summary', {
                matches: t(totalMatches === 1 ? 'search.matchOne' : 'search.matchOther', {
                  count: totalMatches,
                }),
                files: t(searchResults.length === 1 ? 'search.fileOne' : 'search.fileOther', {
                  count: searchResults.length,
                }),
              })}
            </span>
          </div>
        )}
      </div>

      {/* Results List */}
      <div
        ref={listRef}
        onScroll={showMoreNearEnd}
        className="flex-1 overflow-y-auto p-2 space-y-1"
      >
        {!query.trim() ? (
          <div className="p-4 text-center text-xs text-urano-faint">
            {t('search.emptyHint')}
          </div>
        ) : !found ? null : searchResults.length === 0 ? (
          <div className="p-4 text-center text-xs text-urano-faint">
            {t('search.noMatches', { query: found.query })}
          </div>
        ) : (
          visibleResults.map(({ result: res, matches }) => {
            const isCollapsed = Boolean(collapsedFiles[res.filePath]);

            return (
              <div
                key={res.filePath}
                className="rounded-md overflow-hidden bg-urano-sidebar/60 border border-urano-border"
              >
                {/* File Header */}
                <div
                  data-page-preview-context="search"
                  data-page-preview-target={res.filePath}
                  onClick={() => toggleCollapse(res.filePath)}
                  className="flex items-center justify-between px-2.5 py-1.5 cursor-pointer hover:bg-[var(--interactive-hover)] text-xs text-urano-text font-medium gap-2"
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    {isCollapsed ? (
                      <ChevronRight size={13} className="shrink-0" />
                    ) : (
                      <ChevronDown size={13} className="shrink-0" />
                    )}
                    <FileText size={13} className="text-orange-400 shrink-0" />
                    <span className="truncate">{res.fileName}</span>
                    {res.folderPath && (
                      <span className="text-[10px] text-urano-faint truncate">
                        {res.folderPath}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] bg-[var(--interactive-normal)] text-urano-muted px-1.5 py-0.2 rounded-full border border-urano-border font-mono shrink-0">
                    {res.matches.length}
                  </span>
                </div>

                {/* Snippets */}
                {!isCollapsed && (
                  <div className="divide-y divide-white/5 border-t border-urano-border">
                    {matches.map((m, idx) => (
                      <div
                        key={`${m.lineNum}-${m.colStart}-${idx}`}
                        data-page-preview-context="search"
                        data-page-preview-target={res.filePath}
                        onClick={() => handleMatchClick(res.filePath, m)}
                        className="px-3 py-1.5 hover:bg-orange-500/10 cursor-pointer text-[11px] text-urano-muted transition-colors break-words"
                      >
                        <span className="text-urano-faint font-mono mr-1.5">
                          {t('search.lineNumber', { line: m.lineNum })}
                        </span>
                        <span>
                          {m.hasLeadingEllipsis ? '...' : ''}
                          {m.before}
                        </span>
                        <span className="text-orange-400 font-semibold bg-orange-500/20 px-0.5 rounded">
                          {m.match}
                        </span>
                        <span>
                          {m.after}
                          {m.hasTrailingEllipsis ? '...' : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
