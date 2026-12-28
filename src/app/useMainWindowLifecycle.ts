import { useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useVaultStore } from '../stores/vaultStore';
import { flushSettingsVaultWrite } from '../stores/settingsStore';
import { getActiveEditorView } from '../components/editor/Editor';
import { flushActiveCanvasIfNeeded } from '../components/canvas/canvasFlush';
import { stopRecording } from '../services/audioRecorder';
import { MAIN_RELAUNCH_EVENT } from '../services/relaunchService';

/**
 * Main-window close and relaunch: flushes the canvas, the live editor buffer, the dirty
 * note and pending settings writes before the window closes (`flushAndExitMain`), and
 * saves dirty edits on `beforeunload`.
 */
export function useMainWindowLifecycle(): void {

  // Flush pending dirty edits before closing or unloading the main window
  useEffect(() => {
    const handleBeforeUnload = () => {
      void flushActiveCanvasIfNeeded();
      const { isDirty, activeFile, saveCurrentFile } = useVaultStore.getState();
      if (isDirty && activeFile) {
        void saveCurrentFile();
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    let disposed = false;
    let unlistenClose: (() => void) | undefined;
    let unlistenRequestClose: (() => void) | undefined;
    let unlistenRequestRelaunch: (() => void) | undefined;
    let isClosingAfterSave = false;

    const flushAndExitMain = async (exitCommand: 'close_main_and_exit' | 'relaunch_app' = 'close_main_and_exit') => {
      if (isClosingAfterSave) return;
      isClosingAfterSave = true;
      await stopRecording(); // the recording is saved and linked before the note is flushed
      await flushActiveCanvasIfNeeded();
      const activeView = getActiveEditorView();
      if (activeView) {
        const liveDoc = activeView.state.doc.toString();
        if (liveDoc !== useVaultStore.getState().fileContent) {
          useVaultStore.getState().updateContent(liveDoc);
        }
      }
      const { isDirty, activeFile, saveCurrentFile } = useVaultStore.getState();
      if (isDirty && activeFile) {
        await saveCurrentFile();
      }
      await flushSettingsVaultWrite();
      await invoke(exitCommand).catch(() => {
        isClosingAfterSave = false;
      });
    };

    import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen('urano:request-main-close', () => {
          void flushAndExitMain();
        })
      )
      .then((fn) => {
        if (disposed) fn();
        else unlistenRequestClose = fn;
      })
      .catch(() => {});

    import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen(MAIN_RELAUNCH_EVENT, () => {
          void flushAndExitMain('relaunch_app');
        })
      )
      .then((fn) => {
        if (disposed) fn();
        else unlistenRequestRelaunch = fn;
      })
      .catch(() => {});

    import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => {
        if (disposed) return;
        const win = getCurrentWindow();
        if (win.label !== 'main') return;
        win
          .onCloseRequested(async (event) => {
            if (isClosingAfterSave) return;
            event.preventDefault();
            await flushAndExitMain();
          })
          .then((fn) => {
            if (disposed) {
              fn();
            } else {
              unlistenClose = fn;
            }
          })
          .catch(() => {});
      })
      .catch(() => {});

    return () => {
      disposed = true;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (unlistenClose) unlistenClose();
      if (unlistenRequestClose) unlistenRequestClose();
      if (unlistenRequestRelaunch) unlistenRequestRelaunch();
    };
  }, []);
}
