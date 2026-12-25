import React, { useState } from 'react';
import { LayoutDashboard, Trash2 } from 'lucide-react';
import { useT } from '../../stores/localeStore';
import type { WorkspacesData } from '../../utils/workspacesUtils';
import { PluginModal, primaryButtonClass, secondaryButtonClass } from '../common/PluginModal';

interface WorkspacesModalProps {
  data: WorkspacesData;
  onClose: () => void;
  onSave: (name: string) => void;
  onLoad: (name: string) => void;
  onDelete: (name: string) => void;
}

/** "Manage workspaces": save the current layout under a name, load or delete the saved ones. */
export const WorkspacesModal: React.FC<WorkspacesModalProps> = ({
  data,
  onClose,
  onSave,
  onLoad,
  onDelete,
}) => {
  const t = useT();
  const [name, setName] = useState('');
  const names = Object.keys(data.workspaces).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
  const exists = name.trim() in data.workspaces;

  return (
    <PluginModal title={t('workspaces.title')} icon={<LayoutDashboard size={16} />} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onSave(name);
          setName('');
        }}
        className="flex items-center gap-2 p-4 border-b border-urano-border shrink-0"
      >
        <input
          autoFocus
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('workspaces.namePlaceholder')}
          aria-label={t('workspaces.namePlaceholder')}
          className="flex-1 min-w-0 px-3 py-1.5 rounded-md border border-urano-border bg-urano-sidebar text-xs outline-none focus:border-orange-500 placeholder:text-urano-faint"
        />
        <button type="submit" disabled={!name.trim()} className={primaryButtonClass}>
          {t(exists ? 'workspaces.overwrite' : 'common.save')}
        </button>
      </form>
      <div className="overflow-y-auto p-2 flex flex-col gap-0.5">
        {names.length === 0 && (
          <p className="p-6 text-center text-xs text-urano-faint">{t('workspaces.empty')}</p>
        )}
        {names.map((item) => (
          <div
            key={item}
            className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-[var(--interactive-hover)]"
          >
            <div className="flex-1 min-w-0">
              <div className="text-xs font-medium truncate">
                {item}
                {item === data.active && (
                  <span className="ml-2 text-[10px] text-orange-500">{t('workspaces.active')}</span>
                )}
              </div>
              <div className="text-[11px] text-urano-faint truncate">
                {data.workspaces[item].tabs.map((tab) => tab.title).filter(Boolean).join(' · ')}
              </div>
            </div>
            <button type="button" onClick={() => onLoad(item)} className={secondaryButtonClass}>
              {t('workspaces.load')}
            </button>
            <button
              type="button"
              onClick={() => onDelete(item)}
              title={t('common.delete')}
              aria-label={`${t('common.delete')}: ${item}`}
              className="p-1.5 rounded text-urano-muted hover:text-red-400"
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}
      </div>
    </PluginModal>
  );
};
