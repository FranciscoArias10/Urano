import { create } from 'zustand';
import { t } from '../locales/i18n';
import { useVaultStore } from '../stores/vaultStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useNoticeStore } from '../components/common/Notice';
import { frontmatterLineRange } from '../editor/frontmatter';
import { ensureMicrophoneAccess } from './microphone';
import { getActiveEditorView } from '../components/editor/activeEditorView';
import { saveAttachmentToVault } from '../editor/imageExtension';
import { formatVaultLink } from '../utils/linkFormatUtils';

export type RecorderStatus = 'idle' | 'starting' | 'recording' | 'saving';

export const useAudioRecorderStore = create<{ status: RecorderStatus; startedAt: number }>(() => ({
  status: 'idle',
  startedAt: 0,
}));

let recorder: MediaRecorder | null = null;
let pendingSave: Promise<void> | null = null;

const notify = (key: string, type: 'error' | 'success' | 'info', params?: Record<string, string>) =>
  useNoticeStore.getState().showNotice(t(key, params), type === 'error' ? 5000 : 3000, type);

export async function startRecording(): Promise<void> {
  if (useAudioRecorderStore.getState().status !== 'idle') return;
  if (!useVaultStore.getState().activeVault) return;
  useAudioRecorderStore.setState({ status: 'starting' });
  let stream: MediaStream | null = null;
  try {
    if (!(await ensureMicrophoneAccess())) {
      useAudioRecorderStore.setState({ status: 'idle' });
      return;
    }
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const tracks = stream.getTracks();
    const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) =>
      MediaRecorder.isTypeSupported(m)
    );
    const active = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    active.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    pendingSave = new Promise<void>((resolve) => {
      // Fires on Stop and also if the microphone is unplugged: what was recorded is always kept
      active.onstop = async () => {
        useAudioRecorderStore.setState({ status: 'saving' });
        tracks.forEach((track) => track.stop());
        try {
          await saveRecording(new Blob(chunks, { type: active.mimeType }));
        } catch (err) {
          console.error('[Urano] No se pudo guardar la grabación:', err);
          notify('audioRecorder.saveFailed', 'error');
        } finally {
          recorder = null;
          useAudioRecorderStore.setState({ status: 'idle' });
          resolve();
        }
      };
    });
    active.start(1000);
    recorder = active;
    useAudioRecorderStore.setState({ status: 'recording', startedAt: Date.now() });
  } catch (err) {
    stream?.getTracks().forEach((track) => track.stop());
    pendingSave = null;
    useAudioRecorderStore.setState({ status: 'idle' });
    const name = (err as DOMException)?.name;
    notify(
      name === 'NotAllowedError'
        ? 'audioRecorder.permissionDenied'
        : name === 'NotFoundError'
        ? 'audioRecorder.noMicrophone'
        : 'audioRecorder.startFailed',
      'error'
    );
  }
}

/** Stops the recording, if any, and waits until its file is saved and inserted. */
export async function stopRecording(): Promise<void> {
  if (recorder && recorder.state !== 'inactive') recorder.stop();
  await pendingSave;
}

async function saveRecording(blob: Blob): Promise<void> {
  if (blob.size === 0) throw new Error('empty recording');
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const ext = blob.type.includes('mp4') ? 'm4a' : 'webm';
  const saved = await saveAttachmentToVault(
    `${t('audioRecorder.fileName')} ${stamp}.${ext}`,
    new Uint8Array(await blob.arrayBuffer())
  );

  const { activeFile, activeVault, fileTree, fileContent, updateContent } = useVaultStore.getState();
  if (activeFile && /\.(md|markdown)$/i.test(activeFile)) {
    const { newLinkFormat, useWikilinks } = useSettingsStore.getState().settings;
    const link = formatVaultLink({
      targetPath: saved.fullPath,
      activeFilePath: activeFile,
      vaultPath: activeVault,
      fileTree,
      newLinkFormat,
      useWikilinks,
      embed: true,
    });
    const view = getActiveEditorView();
    // Reading view keeps the editor mounted but hidden
    if (view && view.dom.offsetHeight > 0) {
      const { doc, selection } = view.state;
      // Never inside or before the properties: they only work at the very top of the note
      const properties = frontmatterLineRange(doc);
      const minPos = properties ? Math.min(doc.length, doc.line(properties.toLine).to + 1) : 0;
      const pos = Math.max(selection.main.to, minPos);
      const text = `${pos > doc.lineAt(pos).from ? '\n' : ''}${link}\n`;
      view.dispatch({
        changes: { from: pos, insert: text },
        selection: { anchor: pos + text.length },
      });
    } else {
      // Reading view has no cursor: add the recording at the end of the note
      updateContent(`${fileContent.replace(/\s*$/, '')}\n\n${link}\n`);
      await useVaultStore.getState().saveCurrentFile();
    }
  }
  notify('audioRecorder.saved', 'success', { name: saved.fileName });
}
