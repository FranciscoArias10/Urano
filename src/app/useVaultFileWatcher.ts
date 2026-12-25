import { useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useVaultStore } from '../stores/vaultStore';
import { useSettingsStore } from '../stores/settingsStore';
import { isImagePath } from '../services/storageAdapter';
import type { FileItem } from '../types';
import { isSamePath, normalizePath } from '../utils/pathUtils';

export interface VaultChanges {
  vault: string;
  existing: string[];
  removed: string[];
}

/** Above this many changed notes, reloading them all at once is cheaper than one by one. */
const MAX_SINGLE_RELOADS = 20;

const pathKey = (path: string) => normalizePath(path).toLowerCase();

function collectKnownPaths(items: FileItem[], known = new Set<string>()): Set<string> {
  for (const item of items) {
    known.add(pathKey(item.path));
    if (item.children) collectKnownPaths(item.children, known);
  }
  return known;
}

/** Whether a batch adds or removes entries. Urano's own changes are already in the tree. */
export function changesFileList(
  changes: Pick<VaultChanges, 'existing' | 'removed'>,
  fileTree: FileItem[],
  files: FileItem[]
): boolean {
  const known = collectKnownPaths(files, collectKnownPaths(fileTree));
  return (
    changes.existing.some((p) => !known.has(pathKey(p))) ||
    changes.removed.some((p) => known.has(pathKey(p)))
  );
}

/** Shows the version on disk of the open file, unless it has unsaved edits. */
async function reloadActiveFile(changedPaths: string[]): Promise<void> {
  const { activeFile, fileContent, isDirty } = useVaultStore.getState();
  if (!activeFile || isDirty || isImagePath(activeFile)) return;
  if (!changedPaths.some((p) => isSamePath(p, activeFile))) return;

  const onDisk = await invoke<string>('read_file', { filePath: activeFile });
  if (onDisk === fileContent) return;
  // The user may have typed or switched notes while the file was being read
  const now = useVaultStore.getState();
  if (!isSamePath(now.activeFile, activeFile) || now.isDirty || now.fileContent !== fileContent) return;

  useSettingsStore.getState().recordSnapshot(activeFile, fileContent);
  useVaultStore.setState({ fileContent: onDisk });
}

/** Updates the in-memory copy of notes used by search, backlinks, tags and the graph. */
async function reloadNotes(changedPaths: string[]): Promise<void> {
  const notes = changedPaths.filter((p) => /\.(md|markdown)$/i.test(p));
  if (notes.length === 0) return;
  if (notes.length > MAX_SINGLE_RELOADS) {
    await useVaultStore.getState().loadAllNotesContent();
    return;
  }
  const contents = await Promise.all(
    notes.map((filePath) => invoke<string>('read_file', { filePath }).catch(() => null))
  );
  const current = useVaultStore.getState().notesContentMap;
  const updates: Record<string, string> = {};
  notes.forEach((path, i) => {
    const content = contents[i];
    const key = Object.keys(current).find((k) => isSamePath(k, path)) ?? path;
    if (content !== null && current[key] !== content) updates[key] = content;
  });
  if (Object.keys(updates).length > 0) {
    useVaultStore.setState((s) => ({ notesContentMap: { ...s.notesContentMap, ...updates } }));
  }
}

async function applyVaultChanges(changes: VaultChanges): Promise<void> {
  const { activeVault, fileTree, files, refreshTree } = useVaultStore.getState();
  if (!activeVault || !isSamePath(activeVault, changes.vault)) return;

  if (changesFileList(changes, fileTree, files)) {
    await refreshTree(); // also reloads the content of every note
  } else {
    await reloadNotes(changes.existing);
  }
  await reloadActiveFile(changes.existing);
}

/** Keeps the open vault up to date with files changed by other programs. */
export function useVaultFileWatcher(activeVault: string | null): void {
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    // One batch at a time, so an older read never lands after a newer one
    let queue = Promise.resolve();
    listen<VaultChanges>('urano:vault-files-changed', ({ payload }) => {
      queue = queue
        .then(() => applyVaultChanges(payload))
        .catch((err) => console.warn('No se pudieron aplicar los cambios externos:', err));
    })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => {
        // Not running inside Tauri
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    invoke('watch_vault', { vaultPath: activeVault }).catch((err) =>
      console.warn('No se pudo vigilar la bóveda:', err)
    );
  }, [activeVault]);
}
