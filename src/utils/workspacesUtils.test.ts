import { describe, expect, it } from 'vitest';
import { parseWorkspaces, restoreTabs, serializeTabs, type WorkspaceLayout } from './workspacesUtils';

const layout = (over: Partial<WorkspaceLayout>): WorkspaceLayout => ({
  tabs: [],
  activeIndex: 0,
  showLeftSidebar: true,
  sidebarTab: 'files',
  showRightSidebar: false,
  viewMode: 'live-preview',
  ...over,
});
let n = 0;
const makeId = () => `t${++n}`;

describe('workspaces', () => {
  it('saves relative paths and restores them in another vault folder', () => {
    const saved = serializeTabs(
      [
        { id: 'a', type: 'note', title: 'uno', filePath: 'C:\\v\\x\\uno.md', isDirty: true },
        { id: 'b', type: 'webviewer', title: 'Web', url: 'https://a.com', pinned: true },
        { id: 'workspace-graph-view', type: 'graph', title: 'Graph' },
      ],
      'C:\\v'
    );
    expect(saved[0]).toEqual({ type: 'note', title: 'uno', file: 'x/uno.md' });
    const res = restoreTabs(
      layout({ tabs: saved, activeIndex: 2 }),
      [{ path: 'D:\\w\\x\\uno.md' }],
      'D:\\w',
      makeId
    );
    expect(res.tabs[0].filePath).toBe('D:\\w\\x\\uno.md');
    expect(res.tabs[1]).toMatchObject({ url: 'https://a.com', pinned: true });
    expect(res).toMatchObject({ activeId: 'workspace-graph-view', missing: 0 });
  });

  it('skips deleted notes and never leaves the window without tabs', () => {
    const res = restoreTabs(
      layout({ tabs: [{ type: 'note', title: 'x', file: 'x.md' }] }),
      [],
      'C:/v',
      makeId
    );
    expect(res.missing).toBe(1);
    expect(res.tabs).toHaveLength(1);
    expect(res.tabs[0].type).toBe('empty');
    expect(res.activeId).toBe(res.tabs[0].id);
  });

  it('ignores malformed layouts', () => {
    const data = parseWorkspaces(
      '{"workspaces":{"a":{"tabs":[{"type":"raro"},null]},"b":3},"active":"b"}'
    );
    expect(Object.keys(data.workspaces)).toEqual(['a']);
    expect(data.workspaces.a.tabs).toEqual([]);
    expect(data.active).toBe('');
  });
});
