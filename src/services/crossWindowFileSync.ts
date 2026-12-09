/**
 * Tells the other Urano windows that a file was rewritten from this window, so they
 * can reload it instead of keeping (and later saving back) a stale copy.
 *
 * Used by File Recovery: its modal can run inside the standalone Settings window,
 * while the restored note is open in the main window. Windows share localStorage,
 * and a `storage` event only fires in the windows that did not write the key.
 */
const FILE_REWRITTEN_KEY = 'urano:file-rewritten';

export function announceFileRewritten(filePath: string): void {
  try {
    localStorage.setItem(FILE_REWRITTEN_KEY, JSON.stringify({ path: filePath, at: Date.now() }));
  } catch {
    // localStorage unavailable: other windows just keep their copy
  }
}

/** Calls `onRewritten` with the path each time another window announces a rewrite. */
export function subscribeToFileRewrites(onRewritten: (filePath: string) => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== FILE_REWRITTEN_KEY || !event.newValue) return;
    try {
      const { path } = JSON.parse(event.newValue) as { path?: unknown };
      if (typeof path === 'string' && path) onRewritten(path);
    } catch {
      // ignore malformed values
    }
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}
