import { confirm as tauriConfirm } from '@tauri-apps/plugin-dialog';

export interface ConfirmDialogOptions {
  title?: string;
  kind?: 'info' | 'warning' | 'error';
  okLabel?: string;
  cancelLabel?: string;
}

/**
 * Awaits a confirmation dialog safely in both Tauri desktop and dev browser runtimes.
 *
 * `tauri-plugin-dialog` replaces `window.confirm` with an `async function` returning a
 * `Promise<boolean>`, so calling `!window.confirm(...)` synchronously always evaluates
 * `!Promise === false` and proceeds before the user answers. Always `await confirmDialog(...)`.
 */
export async function confirmDialog(
  message: string,
  options?: ConfirmDialogOptions
): Promise<boolean> {
  const tauriInternals =
    typeof window !== 'undefined'
      ? (window as unknown as { __TAURI_INTERNALS__?: { transformCallback?: unknown } })
          .__TAURI_INTERNALS__
      : undefined;
  const isNativeTauri = typeof tauriInternals?.transformCallback === 'function';

  if (isNativeTauri) {
    try {
      const confirmed = await tauriConfirm(message, {
        title: options?.title ?? 'Urano',
        kind: options?.kind ?? 'warning',
        ...(options?.okLabel ? { okLabel: options.okLabel } : {}),
        ...(options?.cancelLabel ? { cancelLabel: options.cancelLabel } : {}),
      });
      return Boolean(confirmed);
    } catch {
      // Fallback to awaited window.confirm if plugin dialog fails
    }
  }

  return Boolean(await Promise.resolve(window.confirm(message)));
}
