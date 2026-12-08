import React from 'react';
import { LayoutGrid, Search, SquarePen, Table } from 'lucide-react';
import { UranoLogo } from '../common/UranoLogo';
import { useT } from '../../stores/localeStore';
import type { UranoSettings } from '../../stores/settingsStore';

interface EmptyTabStateProps {
  corePlugins: UranoSettings['corePlugins'];
  onNewNote: () => void;
  onNewBase: () => void;
  onNewCanvas: () => void;
  onGoToFile: () => void;
}

/** Content of an empty tab ("Nueva pestaña"): quick actions to create or open a file. */
export const EmptyTabState: React.FC<EmptyTabStateProps> = ({
  corePlugins,
  onNewNote,
  onNewBase,
  onNewCanvas,
  onGoToFile,
}) => {
  const t = useT();

  return (
    <div className="flex-1 h-full flex flex-col items-center justify-center p-8 text-center bg-urano-bg select-none">
      <UranoLogo
        size={68}
        style={{ width: '68px', height: '68px', filter: 'drop-shadow(0 6px 16px rgba(249, 115, 22, 0.28))' }}
      />
      <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--text-normal)', marginTop: '12px' }}>
        {t('app.emptyState.title')}
      </h2>
      <p style={{ fontSize: '13px', color: 'var(--text-muted)', maxWidth: '340px', textAlign: 'center', lineHeight: 1.5, marginTop: '6px', marginBottom: '24px' }}>
        {t('app.emptyState.description')}
      </p>

      <div className="empty-state-action-list">
        <button
          type="button"
          onClick={onNewNote}
          className="empty-state-action-btn"
        >
          <div className="empty-state-action-left">
            <SquarePen size={16} />
            <span>{t('app.emptyState.newNote')}</span>
          </div>
          <span className="empty-state-action-hotkey">Ctrl + N</span>
        </button>

        {corePlugins.bases && (
          <button
            type="button"
            onClick={onNewBase}
            className="empty-state-action-btn"
          >
            <div className="empty-state-action-left">
              <Table size={16} />
              <span>{t('app.emptyState.newBase')}</span>
            </div>
          </button>
        )}

        {corePlugins.canvas && (
          <button
            type="button"
            onClick={onNewCanvas}
            className="empty-state-action-btn"
          >
            <div className="empty-state-action-left">
              <LayoutGrid size={16} />
              <span>{t('app.emptyState.newCanvas')}</span>
            </div>
          </button>
        )}

        {corePlugins.switcher && (
          <button
            type="button"
            onClick={onGoToFile}
            className="empty-state-action-btn"
          >
            <div className="empty-state-action-left">
              <Search size={16} />
              <span>{t('app.emptyState.goToFile')}</span>
            </div>
            <span className="empty-state-action-hotkey">Ctrl + O</span>
          </button>
        )}
      </div>
    </div>
  );
};
