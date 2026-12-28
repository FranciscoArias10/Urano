import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useVaultStore } from '../stores/vaultStore';
import { isSamePath } from '../utils/pathUtils';

/**
 * Text of the notes, read from disk when it is needed. `useVaultStore().notesIndex` only
 * holds their outline (links and tags): never write it back to a file.
 */

/** Text of `paths`, by path. Notes that cannot be read are left out. */
export function readNotes(paths: string[]): Promise<Record<string, string>> {
  return paths.length === 0
    ? Promise.resolve({})
    : invoke<Record<string, string>>('read_notes', { paths });
}

/** Text of the notes that contain any of `needles`, ignoring case. */
export function searchNotes(vaultPath: string, needles: string[]): Promise<Record<string, string>> {
  return invoke<Record<string, string>>('search_notes', { vaultPath, needles });
}

const NOTE_TEXT_RE = /\.(md|markdown|canvas)$/i;

/**
 * Text of one note, kept up to date with changes on disk. `null` until it is loaded and when
 * it cannot be read, so callers can tell it from an empty note and never overwrite it.
 */
export function useNoteText(path: string): [string | null, (text: string) => void] {
  const revision = useVaultStore((s) => s.notesRevision);
  const [loaded, setLoaded] = useState<{ path: string; text: string } | null>(null);

  useEffect(() => {
    if (!NOTE_TEXT_RE.test(path)) return;
    let cancelled = false;
    invoke<string>('read_file', { filePath: path })
      .then((text) => {
        if (!cancelled) setLoaded({ path, text });
      })
      .catch(() => {
        if (!cancelled) setLoaded(null);
      });
    return () => {
      cancelled = true;
    };
  }, [path, revision]);

  const setText = useCallback((text: string) => setLoaded({ path, text }), [path]);
  return [loaded && isSamePath(loaded.path, path) ? loaded.text : null, setText];
}
