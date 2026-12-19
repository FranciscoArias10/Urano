import { describe, expect, it } from 'vitest';
import {
  getCleanFileName,
  getRelativeVaultFolderSegments,
  getRelativeVaultPath,
  isPathExcluded,
  isSamePath,
  normalizePath,
} from './pathUtils';

describe('normalizePath', () => {
  it('unifies separators, collapses slashes and drops the trailing slash', () => {
    expect(normalizePath('C:\\Vault\\\\notes\\')).toBe('C:/Vault/notes');
    expect(normalizePath('')).toBe('');
  });
});

describe('getRelativeVaultPath', () => {
  it('strips the vault root and the note extension', () => {
    expect(getRelativeVaultPath('C:/Vault/notes/Idea.md', 'C:/Vault')).toBe('notes/Idea');
    expect(getRelativeVaultPath('C:/Vault/board.canvas', 'C:/Vault')).toBe('board');
  });

  it('compares the drive letter case-insensitively', () => {
    expect(getRelativeVaultPath('c:\\vault\\Idea.md', 'C:/Vault')).toBe('Idea');
  });

  it('does not treat a sibling folder with the same prefix as the vault', () => {
    expect(getRelativeVaultPath('C:/Vault2/Idea.md', 'C:/Vault')).toBe('Idea');
  });

  it('returns only the folder segments', () => {
    expect(getRelativeVaultFolderSegments('C:/Vault/a/b/Note.md', 'C:/Vault')).toEqual(['a', 'b']);
  });
});

describe('getCleanFileName', () => {
  it('removes folders and note extensions', () => {
    expect(getCleanFileName('C:/Vault/a/Plan.md')).toBe('Plan');
    expect(getCleanFileName('a/Board.canvas')).toBe('Board');
  });
});

describe('isPathExcluded', () => {
  const file = 'C:/Vault/Archive/2024/old.excalidraw.md';
  it('matches folder, wildcard and regex filters', () => {
    expect(isPathExcluded(file, ['Archive/'])).toBe(true);
    expect(isPathExcluded(file, ['*.excalidraw.md'])).toBe(true);
    expect(isPathExcluded(file, ['/20\\d\\d/'])).toBe(true);
  });
  it('ignores non-matching and invalid filters', () => {
    expect(isPathExcluded(file, ['Drafts/', '/([/'])).toBe(false);
    expect(isPathExcluded(file, [])).toBe(false);
  });
  it('ignores folders above the vault when given the vault path', () => {
    expect(isPathExcluded(file, ['Vault/'])).toBe(true);
    expect(isPathExcluded(file, ['Vault/'], 'C:/Vault')).toBe(false);
    expect(isPathExcluded(file, ['Archive/'], 'C:/Vault/')).toBe(true);
    expect(isPathExcluded('C:\\Vault\\Archive\\a.md', ['archive/'], 'c:/vault')).toBe(true);
  });
});

describe('isSamePath', () => {
  it('ignores separators and case', () => {
    expect(isSamePath('C:\\Vault\\Note.md', 'c:/vault/note.md')).toBe(true);
  });
  it('matches a relative path against an absolute one', () => {
    expect(isSamePath('sub/Note.md', 'C:/Vault/sub/Note.md')).toBe(true);
  });
  it('never confuses files with different extensions', () => {
    expect(isSamePath('Plan.md', 'Plan.canvas')).toBe(false);
    expect(isSamePath('Plan', 'Plan.canvas')).toBe(false);
  });
  it('lets a bare name match its markdown file', () => {
    expect(isSamePath('Plan', 'Plan.md')).toBe(true);
  });
});
