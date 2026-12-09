import React, { useEffect, useRef } from 'react';
import { Check, FolderX, Vault } from 'lucide-react';
import { useVaultStore, type RecentVault } from '../../stores/vaultStore';
import { useT } from '../../stores/localeStore';
import { clearImageBlobUrlCache } from '../../editor/imageExtension';

export interface VaultSwitcherAnchor {
  top: number;
  left: number;
}

interface VaultSwitcherPopoverProps {
  anchor: VaultSwitcherAnchor;
  setAnchor: React.Dispatch<React.SetStateAction<VaultSwitcherAnchor | null>>;
  activeVault: string | null;
  recentVaults: RecentVault[];
  setVault: (vaultPath: string) => Promise<unknown>;
  onManageVaults: () => void;
  /** Called after the vault state is cleared so the main window resets its tabs and history. */
  onVaultClosed: () => void;
}

/** Floating popover of the sidebar vault switcher (recent vaults, manage vaults, close vault). */
export const VaultSwitcherPopover: React.FC<VaultSwitcherPopoverProps> = ({
  anchor,
  setAnchor,
  activeVault,
  recentVaults,
  setVault,
  onManageVaults,
  onVaultClosed,
}) => {
  const t = useT();
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!anchor) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        setAnchor(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [anchor]);

  return (
    <div
      ref={popoverRef}
      style={{
        background: 'var(--background-primary)',
        border: '1px solid var(--background-modifier-border)',
        borderRadius: '8px',
        padding: '4px',
        minWidth: '190px',
        boxShadow: '0 8px 24px var(--background-modifier-box-shadow)',
        zIndex: 300,
        position: 'fixed',
        bottom: `${window.innerHeight - anchor.top + 6}px`,
        left: `${anchor.left}px`,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {recentVaults.map((vault) => {
        const isActive = activeVault === vault.path;
        return (
          <button
            key={vault.path}
            type="button"
            onClick={async () => {
              setAnchor(null);
              if (vault.path !== activeVault) {
                await setVault(vault.path);
              }
            }}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[5px] text-[13px] transition-colors cursor-pointer text-left ${
              isActive
                ? 'text-urano-text bg-[var(--interactive-normal)]'
                : 'text-urano-text hover:text-urano-text hover:bg-[var(--interactive-hover)]'
            }`}
          >
            <span className="truncate max-w-[150px]" title={vault.path}>
              {vault.name}
            </span>
            {isActive && (
              <Check size={15} className="text-[var(--interactive-accent)] shrink-0 ml-2" />
            )}
          </button>
        );
      })}

      <div style={{ borderTop: '1px solid var(--background-modifier-border)', margin: '4px 0' }} />

      <button
        type="button"
        onClick={() => {
          setAnchor(null);
          onManageVaults();
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[5px] text-[13px] text-urano-text hover:text-urano-text hover:bg-[var(--interactive-hover)] transition-colors cursor-pointer text-left"
      >
        <Vault size={16} className="text-urano-muted shrink-0" />
        <span>{t('app.vaultMenu.manageVaults')}</span>
      </button>

      <button
        type="button"
        onClick={async () => {
          setAnchor(null);
          await useVaultStore.getState().closeActiveFile();
          clearImageBlobUrlCache();
          useVaultStore.setState({
            activeVault: null,
            vaultName: null,
            fileTree: [],
            files: [],
            bookmarks: [],
            activeFile: null,
            activeFileName: null,
            fileContent: '',
            isDirty: false,
            notesContentMap: {},
            pendingRenamePrompt: null,
            embeddedBacklinksOverrides: {},
          });
          onVaultClosed();
          localStorage.removeItem('urano_last_vault');
        }}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[5px] text-[13px] text-urano-muted hover:text-urano-text hover:bg-[var(--interactive-hover)] transition-colors cursor-pointer text-left"
      >
        <FolderX size={16} className="text-urano-muted shrink-0" />
        <span>{t('app.vaultMenu.closeVault')}</span>
      </button>
    </div>
  );
};
