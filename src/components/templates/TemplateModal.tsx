import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import { useT } from '../../stores/localeStore';
import {
  filterVaultTemplates,
  type VaultTemplateFile,
} from '../../utils/templatesUtils';

interface TemplateModalProps {
  isOpen: boolean;
  templates: VaultTemplateFile[];
  onClose: () => void;
  onSelectTemplate: (template: VaultTemplateFile) => void;
}

export const TemplateModal: React.FC<TemplateModalProps> = ({
  isOpen,
  templates,
  onClose,
  onSelectTemplate,
}) => {
  const t = useT();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeItemRef = useRef<HTMLDivElement | null>(null);

  const filteredTemplates = useMemo(
    () => filterVaultTemplates(templates, query),
    [templates, query]
  );

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    setSelectedIndex((prev) => {
      if (filteredTemplates.length === 0) return 0;
      return prev >= filteredTemplates.length ? 0 : prev;
    });
  }, [filteredTemplates.length]);

  useEffect(() => {
    if (!isOpen) return;
    const handleWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleWindowKeyDown, true);
    return () => window.removeEventListener('keydown', handleWindowKeyDown, true);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    activeItemRef.current?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, selectedIndex, filteredTemplates.length]);

  if (!isOpen) return null;

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredTemplates.length > 0) {
        setSelectedIndex((prev) => (prev + 1) % filteredTemplates.length);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredTemplates.length > 0) {
        setSelectedIndex(
          (prev) => (prev - 1 + filteredTemplates.length) % filteredTemplates.length
        );
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredTemplates[selectedIndex];
      if (target) {
        onSelectTemplate(target);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 bg-[var(--background-modifier-cover)] backdrop-blur-[2px] flex items-start justify-center pt-[14vh] z-50 select-none animate-fadeIn"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('templates.title')}
        className="prompt w-[620px] max-w-[94vw] bg-urano-bg border border-urano-border rounded-xl shadow-2xl shadow-black/90 overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-urano-border bg-urano-sidebar">
          <FileText size={16} className="text-orange-500 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            placeholder={t('templates.promptTypeTemplate')}
            className="flex-1 text-sm text-urano-text bg-transparent outline-none placeholder:text-urano-faint font-sans"
          />
        </div>

        <div className="max-h-[340px] overflow-y-auto p-1.5 flex flex-col gap-0.5">
          {filteredTemplates.length === 0 ? (
            <div className="p-8 text-center text-urano-faint text-xs">
              {t('templates.noTemplatesFound')}
            </div>
          ) : (
            filteredTemplates.map((tpl, index) => {
              const isSelected = index === selectedIndex;
              const lastSlash = tpl.displayName.lastIndexOf('/');
              const folderPrefix = lastSlash >= 0 ? tpl.displayName.slice(0, lastSlash) : '';
              const shortName = lastSlash >= 0 ? tpl.displayName.slice(lastSlash + 1) : tpl.displayName;

              return (
                <div
                  key={tpl.path}
                  ref={isSelected ? activeItemRef : null}
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() => onSelectTemplate(tpl)}
                  className={`flex items-center justify-between gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-orange-500/15 text-urano-text'
                      : 'text-urano-text hover:bg-[var(--interactive-hover)]'
                  }`}
                >
                  <div className="flex flex-col min-w-0">
                    <span className="text-xs font-medium truncate">{shortName}</span>
                    {folderPrefix && (
                      <span className="text-[11px] text-urano-faint truncate">
                        {folderPrefix}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-2 border-t border-urano-border bg-urano-sidebar text-[11px] text-urano-faint">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded bg-urano-hover text-[10px] font-mono">↑↓</kbd>
              <span>{t('templates.navigateHint')}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded bg-urano-hover text-[10px] font-mono">↵</kbd>
              <span>{t('templates.insertHint')}</span>
            </span>
          </div>
          <span className="flex items-center gap-1.5">
            <kbd className="px-1.5 py-0.5 rounded bg-urano-hover text-[10px] font-mono">Esc</kbd>
            <span>{t('templates.dismissHint')}</span>
          </span>
        </div>
      </div>
    </div>
  );
};
