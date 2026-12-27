import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';

/**
 * Microphone permission. On Windows Urano asks with its own dialog (`MicrophoneModal`) instead
 * of the WebView2 popup, which shows an internal address and ignores the app language. The
 * answer lives in the WebView2 profile (src-tauri/src/commands/microphone.rs). On other systems
 * the operating system asks.
 */
export const useMicrophoneStore = create<{
  allowed: boolean;
  /** Set while the dialog is open: call it with the user's answer. */
  answer: ((allow: boolean) => void) | null;
}>(() => ({ allowed: false, answer: null }));

export const asksForMicrophone =
  typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);

/** Reads the stored permission, which the user may have changed in another window. */
export async function refreshMicrophonePermission(): Promise<boolean> {
  let allowed = false;
  try {
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    allowed = status.state === 'granted';
  } catch {
    /* unknown: ask */
  }
  useMicrophoneStore.setState({ allowed });
  return allowed;
}

export async function setMicrophoneAllowed(allowed: boolean): Promise<void> {
  await invoke('set_microphone_allowed', { allowed });
  await refreshMicrophonePermission();
}

/** Asks the user the first time. False if they do not want to give access. */
export async function ensureMicrophoneAccess(): Promise<boolean> {
  if (!asksForMicrophone || (await refreshMicrophonePermission())) return true;
  const allow = await new Promise<boolean>((resolve) =>
    useMicrophoneStore.setState({ answer: resolve })
  );
  useMicrophoneStore.setState({ answer: null });
  if (!allow) return false;
  // If it cannot be stored (old WebView2), WebView2 asks by itself when recording starts
  await setMicrophoneAllowed(true).catch((err) =>
    console.warn('[Urano] No se pudo guardar el permiso del micrófono:', err)
  );
  return true;
}
