// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { FileItem } from '../types';
import { changesFileList } from './useVaultFileWatcher';

const file = (path: string) => ({ name: path, path, isDir: false }) as FileItem;
const tree = [{ name: 'Sub', path: 'C:\\v\\Sub', isDir: true, children: [file('C:\\v\\Sub\\a.md')] } as FileItem];
const files = [file('C:\\v\\Sub\\a.md'), file('C:\\v\\x.zip')];
const check = (existing: string[], removed: string[] = []) =>
  changesFileList({ existing, removed }, tree, files);

describe('changesFileList', () => {
  it('ignores edits to known files and folders', () => {
    expect(check(['c:/v/sub/A.md', 'C:\\v\\Sub', 'C:\\v\\x.zip'])).toBe(false);
  });
  it('detects new and deleted entries', () => {
    expect(check(['C:\\v\\new.md'])).toBe(true);
    expect(check([], ['C:\\v\\Sub\\a.md'])).toBe(true);
  });
  it('ignores deletions Urano already applied', () => {
    expect(check([], ['C:\\v\\old.md'])).toBe(false);
  });
});
