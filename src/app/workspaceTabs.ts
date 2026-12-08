import type React from 'react';
import type { TabItem } from '../components/tabs/TabBar';
import type { TabHistoryEntry } from '../utils/navHistoryUtils';

type Setter<T> = React.Dispatch<React.SetStateAction<T>>;

/** Tab (workspace leaf) state of the main window, shared with the tab hooks in `src/app`. */
export interface WorkspaceTabState {
  tabs: TabItem[];
  /** Live copy of `tabs`, readable from callbacks created in earlier renders. */
  tabsRef: React.MutableRefObject<TabItem[]>;
  activeTabId: string;
  activeTab: TabItem | undefined;
  /** Per tab navigation history (Urano leaf history: historyStack + currentIndex). */
  navHistory: Record<string, TabHistoryEntry>;
  setTabs: Setter<TabItem[]>;
  setActiveTabId: Setter<string>;
  setNavHistory: Setter<Record<string, TabHistoryEntry>>;
  /** Stack of recently closed tabs for `workspace:undo-close-tab` (Ctrl+Shift+T). */
  closedTabsStackRef: React.MutableRefObject<TabItem[]>;
  /** When true the next activeFile change navigates the current tab instead of opening a new one. */
  reuseActiveTabRef: React.MutableRefObject<boolean>;
  /** Suppresses re-recording history while stepping backward/forward via navHistory. */
  skipHistoryRecordRef: React.MutableRefObject<boolean>;
}
