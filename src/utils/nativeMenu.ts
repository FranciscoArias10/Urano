/**
 * "Native menus" (Settings → Interface): shows Urano's context and dropdown
 * menus as operating-system menus instead of the themed HTML menu.
 */
import type { MenuItemData } from '../components/common/UranoMenu';

/** True inside the real desktop app (the browser preview's Tauri mock has no IPC callbacks). */
export function canShowNativeMenus(): boolean {
  if (typeof window === 'undefined') return false;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: { transformCallback?: unknown } })
    .__TAURI_INTERNALS__;
  return typeof internals?.transformCallback === 'function';
}

const IS_WINDOWS = typeof navigator !== 'undefined' && /win/i.test(navigator.platform || navigator.userAgent);

type NativeItemOption =
  | { item: 'Separator' }
  | { text: string; enabled: boolean; items: NativeItemOption[] }
  | { text: string; enabled: boolean; checked: boolean; action: () => void }
  | { text: string; enabled: boolean; action: () => void };

/** Converts Urano menu items into the option objects Tauri's `Menu.new` accepts. */
export function toNativeMenuItems(items: MenuItemData[]): NativeItemOption[] {
  const out: NativeItemOption[] = [];
  for (const item of items) {
    if (item.type === 'separator') {
      // Native menus draw leading, trailing and doubled separators, so drop them.
      if (out.length > 0 && !('item' in out[out.length - 1])) out.push({ item: 'Separator' });
      continue;
    }
    const title = item.title ?? '';
    // Windows shows the text after a tab right-aligned, like an accelerator.
    const text = IS_WINDOWS && item.shortcut ? `${title}\t${item.shortcut.replace(/\s*\+\s*/g, '+')}` : title;
    const enabled = !item.disabled;
    if (item.submenu && item.submenu.length > 0) {
      out.push({ text, enabled, items: toNativeMenuItems(item.submenu) });
    } else {
      const action = () => item.action?.();
      out.push(item.checked !== undefined ? { text, enabled, checked: item.checked, action } : { text, enabled, action });
    }
  }
  while (out.length > 0 && 'item' in out[out.length - 1]) out.pop();
  return out;
}

/**
 * Pops up `items` as a native menu at the mouse pointer and resolves once it is
 * dismissed. Item actions run on their own, through Tauri's menu events.
 */
export async function popupNativeMenu(items: MenuItemData[]): Promise<void> {
  const { Menu } = await import('@tauri-apps/api/menu');
  // Release the previous menus only now, while no native menu is on screen: on Windows,
  // destroying a menu while another popup is open freezes the app. Waiting until the
  // next popup also lets the previous menu's item click reach its action first.
  await Promise.all(menusToRelease.splice(0).map((m) => m.close().catch(() => {})));
  const menu = await Menu.new({ items: toNativeMenuItems(items) });
  menusToRelease.push(menu);
  await menu.popup();
}

const menusToRelease: Array<{ close(): Promise<void> }> = [];
