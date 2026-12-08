import { describe, expect, it } from 'vitest';
import type { FileItem } from '../types';
import { formatVaultLink } from './linkFormatUtils';

const vault = 'C:/Vault';
const tree: FileItem[] = [
  { path: 'C:/Vault/Idea.md', name: 'Idea.md', isDir: false },
  {
    path: 'C:/Vault/projects',
    name: 'projects',
    isDir: true,
    children: [
      { path: 'C:/Vault/projects/Plan.md', name: 'Plan.md', isDir: false },
      { path: 'C:/Vault/projects/Idea.md', name: 'Idea.md', isDir: false },
      { path: 'C:/Vault/projects/Board.canvas', name: 'Board.canvas', isDir: false },
    ],
  },
];

describe('formatVaultLink', () => {
  it('uses the bare name for a unique note with the shortest format', () => {
    expect(
      formatVaultLink({ targetPath: 'C:/Vault/projects/Plan.md', vaultPath: vault, fileTree: tree, newLinkFormat: 'shortest', useWikilinks: true })
    ).toBe('[[Plan]]');
  });

  it('falls back to the vault path when the name is not unique', () => {
    expect(
      formatVaultLink({ targetPath: 'C:/Vault/projects/Idea.md', vaultPath: vault, fileTree: tree, newLinkFormat: 'shortest', useWikilinks: true })
    ).toBe('[[projects/Idea|Idea]]');
  });

  it('builds an absolute markdown link with an encoded href', () => {
    expect(
      formatVaultLink({ targetPath: 'C:/Vault/projects/Plan.md', vaultPath: vault, fileTree: tree, newLinkFormat: 'absolute', useWikilinks: false })
    ).toBe('[Plan](projects/Plan.md)');
  });

  it('keeps the .md extension in relative markdown links', () => {
    expect(
      formatVaultLink({
        targetPath: 'C:/Vault/projects/Plan.md',
        activeFilePath: 'C:/Vault/Idea.md',
        vaultPath: vault,
        fileTree: tree,
        newLinkFormat: 'relative',
        useWikilinks: false,
      })
    ).toBe('[Plan](projects/Plan.md)');
  });

  it('keeps the .canvas extension so the link does not point at a note', () => {
    expect(
      formatVaultLink({ targetPath: 'C:/Vault/projects/Board.canvas', vaultPath: vault, fileTree: tree, newLinkFormat: 'absolute', useWikilinks: true })
    ).toBe('[[projects/Board.canvas]]');
  });

  it('builds embeds', () => {
    expect(
      formatVaultLink({ targetPath: 'C:/Vault/projects/Plan.md', vaultPath: vault, fileTree: tree, newLinkFormat: 'shortest', useWikilinks: true, embed: true })
    ).toBe('![[Plan]]');
  });
});
