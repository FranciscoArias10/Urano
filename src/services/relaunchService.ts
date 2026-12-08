/**
 * Reinicio de la app (p. ej. tras cambiar el idioma, como Obsidian).
 *
 * La ventana que lo pide guarda primero su configuración pendiente; luego Rust avisa a la
 * ventana principal (`urano:request-main-relaunch`), que guarda la nota/lienzo abiertos y
 * llama a `relaunch_app`. Si la ventana principal no existe, Rust reinicia directamente.
 */
import { invoke } from '@tauri-apps/api/core';
import { flushSettingsVaultWrite } from '../stores/settingsStore';

export const MAIN_RELAUNCH_EVENT = 'urano:request-main-relaunch';

export async function requestAppRelaunch(): Promise<void> {
  await flushSettingsVaultWrite();
  await invoke('request_app_relaunch');
}
