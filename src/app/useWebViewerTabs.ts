import { useCallback, useEffect } from 'react';
import type { TabItem } from '../components/tabs/TabBar';
import {
  isWebViewerSupported,
  OPEN_WEB_VIEWER_EVENT,
  WEB_VIEWER_NATIVE_EVENT,
  webViewerCall,
  type WebViewerNativeEvent,
} from '../services/webViewer';
import { makeTabId } from './tabUtils';
import type { WorkspaceTabState } from './workspaceTabs';

/** Opens web viewer tabs, keeps their title and address up to date and frees the closed ones. */
export function useWebViewerTabs(
  tabState: WorkspaceTabState,
  enabled: boolean,
  closeActiveFile: () => unknown
) {
  const { tabs, setTabs, setActiveTabId } = tabState;

  const handleOpenWebTab = useCallback(
    (url = '') => {
      const tab: TabItem = { id: makeTabId(), type: 'webviewer', title: '', url };
      setTabs((prev) => [...prev, tab]);
      setActiveTabId(tab.id);
      void closeActiveFile();
    },
    [setTabs, setActiveTabId, closeActiveFile]
  );

  const patchTab = useCallback(
    (id: string, patch: Partial<TabItem>) =>
      setTabs((prev) => prev.map((tab) => (tab.id === id ? { ...tab, ...patch } : tab))),
    [setTabs]
  );
  const handleWebTabUrlChange = useCallback(
    (id: string, url: string) => patchTab(id, { url }),
    [patchTab]
  );

  useEffect(() => {
    const onOpen = (e: Event) => {
      const url = (e as CustomEvent<{ url?: string }>).detail?.url;
      if (url) handleOpenWebTab(url);
    };
    window.addEventListener(OPEN_WEB_VIEWER_EVENT, onOpen);

    let disposed = false;
    let unlisten: (() => void) | undefined;
    import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen<WebViewerNativeEvent>(WEB_VIEWER_NATIVE_EVENT, ({ payload }) => {
          if (payload.kind === 'title') patchTab(payload.id, { title: payload.value });
          if (payload.kind === 'new-tab') handleOpenWebTab(payload.value);
        })
      )
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      window.removeEventListener(OPEN_WEB_VIEWER_EVENT, onOpen);
      unlisten?.();
    };
  }, [handleOpenWebTab, patchTab]);

  // Also runs with no tabs after a reload, which clears the pages of the previous session
  const openIds = tabs
    .filter((tab) => enabled && tab.type === 'webviewer')
    .map((tab) => tab.id)
    .join('|');
  useEffect(() => {
    if (!isWebViewerSupported()) return;
    void webViewerCall('retain', { ids: openIds ? openIds.split('|') : [] }).catch(() => {});
  }, [openIds]);

  return { handleOpenWebTab, handleWebTabUrlChange };
}
