import React, { useMemo } from 'react';
import { ChevronsUpDown } from 'lucide-react';
import type { FileItem } from '../../types';
import { normalizePath } from '../../utils/pathUtils';
import { useSettingsVaultTree } from './useSettingsVaultTree';

export interface VaultNoteInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

function collectMarkdownNotes(items: FileItem[], vaultRoot: string, out: string[] = []): string[] {
  const normRoot = normalizePath(vaultRoot).replace(/\/+$/, '');
  for (const item of items) {
    const normItem = normalizePath(item.path);
    let rel = normItem;
    if (normRoot && normItem.toLowerCase().startsWith(`${normRoot.toLowerCase()}/`)) {
      rel = normItem.slice(normRoot.length + 1);
    }
    // Skip hidden dot-folders and dotfiles (1:1 with Obsidian)
    const relParts = rel.split('/');
    if (relParts.some((seg) => seg.startsWith('.'))) {
      continue;
    }
    if (item.isDir) {
      if (item.children?.length) {
        collectMarkdownNotes(item.children, vaultRoot, out);
      }
      continue;
    }
    if (item.name.toLowerCase().endsWith('.md')) {
      out.push(rel.replace(/\.md$/i, ''));
    }
  }
  return out;
}

/** Dropdown selector of Markdown notes inside the active vault (matches Obsidian Note Composer template picker). */
export const VaultNoteInput: React.FC<VaultNoteInputProps> = ({
  value,
  onChange,
  placeholder = '',
  disabled,
  ariaLabel,
}) => {
  const { tree: effectiveTree, vaultPath: resolvedVaultPath } = useSettingsVaultTree();

  const notes = useMemo(() => {
    const collected = collectMarkdownNotes(effectiveTree, resolvedVaultPath);
    return Array.from(new Set(collected)).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [effectiveTree, resolvedVaultPath]);

  const normalizedValue = useMemo(() => {
    const clean = normalizePath(value).trim().replace(/^\/+/, '').replace(/\.md$/i, '');
    if (!clean) return '';
    const match = notes.find((n) => n.toLowerCase() === clean.toLowerCase());
    return match ?? clean;
  }, [value, notes]);

  const options = useMemo(() => {
    if (!normalizedValue || notes.includes(normalizedValue)) return notes;
    return [normalizedValue, ...notes];
  }, [notes, normalizedValue]);

  return (
    <div className="dropdown-container vault-note-dropdown">
      <select
        className={`dropdown vault-note-select${!normalizedValue ? ' is-placeholder' : ''}`}
        value={normalizedValue}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{placeholder}</option>
        {options.map((noteRelPath) => (
          <option key={noteRelPath} value={noteRelPath}>
            {noteRelPath}
          </option>
        ))}
      </select>
      <span className="dropdown-icon" aria-hidden="true">
        <ChevronsUpDown size={14} strokeWidth={2} />
      </span>
    </div>
  );
};

