import React, { useMemo, useState } from 'react';
import { ArrowDownAZ, ArrowDownWideNarrow, ChevronDown, ChevronRight, Search, X } from 'lucide-react';
import { useT } from '../../stores/localeStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useVaultStore } from '../../stores/vaultStore';
import { buildTagTree, filterTagTree, type TagNode, type TagSortOrder } from '../../utils/tagUtils';

const SORT_STORAGE_KEY = 'urano_tag_pane_sort';

/** Core plugin "Tags view": every tag of the vault with the number of notes that use it. */
export const TagPanel: React.FC<{ onOpenSearch: (query: string) => void }> = ({ onOpenSearch }) => {
  const t = useT();
  const { notesContentMap, activeFile, activeVault, fileContent } = useVaultStore();
  const ignoreFilters = useSettingsStore((s) => s.settings.userIgnoreFilters);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [sort, setSort] = useState<TagSortOrder>(() =>
    localStorage.getItem(SORT_STORAGE_KEY) === 'name' ? 'name' : 'frequency'
  );

  const tree = useMemo(() => {
    const notes = activeFile ? { ...notesContentMap, [activeFile]: fileContent } : notesContentMap;
    return buildTagTree(notes, { ignoreFilters, vaultPath: activeVault, sort });
  }, [notesContentMap, activeFile, fileContent, ignoreFilters, activeVault, sort]);
  const visible = useMemo(() => filterTagTree(tree, query), [tree, query]);

  const toggleSort = () => {
    const next: TagSortOrder = sort === 'name' ? 'frequency' : 'name';
    localStorage.setItem(SORT_STORAGE_KEY, next);
    setSort(next);
  };
  const sortLabel = t(sort === 'name' ? 'tagPane.sortByFrequency' : 'tagPane.sortByName');

  const renderNode = (node: TagNode, depth: number): React.ReactNode => {
    const isCollapsed = Boolean(collapsed[node.tag]) && !query.trim();
    return (
      <React.Fragment key={node.tag}>
        <div
          role="button"
          tabIndex={0}
          title={`#${node.tag}`}
          onClick={() => onOpenSearch(`tag:#${node.tag}`)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onOpenSearch(`tag:#${node.tag}`);
          }}
          style={{ paddingInlineStart: 6 + depth * 14 }}
          className="flex items-center gap-1 pr-2 py-1 rounded cursor-pointer text-xs text-urano-text hover:bg-[var(--interactive-hover)]"
        >
          {node.children.length > 0 ? (
            <button
              type="button"
              aria-label={t(isCollapsed ? 'tagPane.expand' : 'tagPane.collapse')}
              onClick={(e) => {
                e.stopPropagation();
                setCollapsed((prev) => ({ ...prev, [node.tag]: !prev[node.tag] }));
              }}
              className="shrink-0 text-urano-muted hover:text-urano-text"
            >
              {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            </button>
          ) : (
            <span className="w-[13px] shrink-0" />
          )}
          <span className="truncate flex-1">
            <span className="text-urano-faint">#</span>
            {node.label}
          </span>
          <span className="text-[11px] text-urano-muted shrink-0">{node.count}</span>
        </div>
        {!isCollapsed && node.children.map((child) => renderNode(child, depth + 1))}
      </React.Fragment>
    );
  };

  return (
    <div className="flex flex-col h-full bg-urano-sidebar text-urano-text select-none overflow-hidden">
      <div className="p-3 border-b border-urano-border flex items-center gap-2">
        <div className="flex-1 min-w-0 flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-urano-border text-xs">
          <Search size={13} className="text-urano-muted shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('tagPane.filter')}
            className="w-full bg-transparent text-urano-text outline-none placeholder:text-urano-faint"
          />
          {query && (
            <button
              type="button"
              aria-label={t('common.clear')}
              onClick={() => setQuery('')}
              className="text-urano-muted hover:text-urano-text shrink-0"
            >
              <X size={12} />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={toggleSort}
          title={sortLabel}
          aria-label={sortLabel}
          className="clickable-icon nav-action-button p-1 rounded shrink-0"
        >
          {sort === 'name' ? <ArrowDownAZ size={16} /> : <ArrowDownWideNarrow size={16} />}
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2">
        {visible.length > 0 ? (
          visible.map((node) => renderNode(node, 0))
        ) : (
          <div className="p-4 text-center text-xs text-urano-faint">
            {t(query.trim() ? 'tagPane.noMatches' : 'tagPane.empty')}
          </div>
        )}
      </div>
    </div>
  );
};
