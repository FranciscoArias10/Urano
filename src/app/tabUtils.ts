import { TabItem } from '../components/tabs/TabBar';
import { isImagePath } from '../services/storageAdapter';
import { getRelativeVaultPath } from '../utils/pathUtils';

/** Stable, unique identifier for a workspace leaf (tab). */
let tabIdCounter = 0;
export const makeTabId = () => {
  tabIdCounter += 1;
  return `tab_${Date.now()}_${tabIdCounter}`;
};

/** A new file may replace the content of these tabs; the graph and web pages keep theirs. */
export const isReusableTab = (tab: TabItem | undefined): boolean =>
  !tab || tab.type === 'empty' || (!tab.filePath && tab.type !== 'graph' && tab.type !== 'webviewer');

export function getTabMetaForPath(
  filePath: string,
  activeVault: string | null | undefined,
  fallbackTitle: string
): { type: TabItem['type']; title: string } {
  const lower = filePath.toLowerCase();
  let type: TabItem['type'] = 'note';
  let ext = '.md';
  if (lower.endsWith('.canvas')) {
    type = 'canvas';
    ext = '.canvas';
  } else if (lower.endsWith('.base')) {
    type = 'base';
    ext = '.base';
  } else if (isImagePath(filePath)) {
    type = 'image';
    ext = '';
  }
  const rel = getRelativeVaultPath(filePath, activeVault || '');
  const rawName = rel.split('/').filter(Boolean).pop() || '';
  const title =
    (ext ? rawName.replace(new RegExp(`\\${ext}$`, 'i'), '') : rawName) || fallbackTitle;
  return { type, title };
}
