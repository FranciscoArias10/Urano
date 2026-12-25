import { describe, expect, it } from 'vitest';
import { buildTagTree, filterTagTree, findTags } from './tagUtils';
import { buildGlobalSearchResults } from '../components/search/searchEngine';

const tags = (text: string) => findTags(text).map((t) => t.tag);

describe('findTags', () => {
  it('finds inline tags with accents, nesting and hyphens', () => {
    expect(tags('Hola #niño y #proyecto/urano-2 fin.')).toEqual(['niño', 'proyecto/urano-2']);
  });

  it('ignores headings, numbers, code, links and URLs', () => {
    expect(
      tags('# Título\n#123 `#code` [[Nota #seccion]] https://x.com/#ancla\n```\n#no\n```\n#si')
    ).toEqual(['si']);
  });

  it('reads the frontmatter in its three forms', () => {
    expect(tags('---\ntags: [uno, "dos"]\n---\n')).toEqual(['uno', 'dos']);
    expect(tags('---\ntag: uno\naliases: [x]\n---\n')).toEqual(['uno']);
    expect(tags('---\ntags:\n  - uno\n  - "#dos"\naliases:\n  - x\n---\n#tres')).toEqual([
      'uno',
      'dos',
      'tres',
    ]);
  });

  it('reports the exact columns', () => {
    const [t] = findTags('ab #cd');
    expect('ab #cd'.slice(t.colStart, t.colEnd)).toBe('#cd');
  });
});

describe('buildTagTree', () => {
  const notes = {
    'C:/v/a.md': '#proyecto/urano #proyecto/urano #Idea',
    'C:/v/b.md': '#proyecto #idea',
    'C:/v/x/c.md': '#oculta',
    'C:/v/d.canvas': '#lienzo',
  };

  it('counts notes, not occurrences, and adds nested notes to the parent', () => {
    const tree = buildTagTree(notes, { ignoreFilters: ['x/'], vaultPath: 'C:/v' });
    expect(tree.map((n) => [n.tag, n.count])).toEqual([
      ['Idea', 2],
      ['proyecto', 2],
    ]);
    expect(tree[1].children.map((n) => [n.label, n.count])).toEqual([['urano', 1]]);
  });

  it('filters keeping the parents', () => {
    const tree = filterTagTree(buildTagTree(notes), '#uran');
    expect(tree.map((n) => n.tag)).toEqual(['proyecto']);
  });
});

describe('tag: search operator', () => {
  it('matches the tag and its nested tags only', () => {
    const res = buildGlobalSearchResults('tag:#proyecto', {
      'C:/v/a.md': 'x #proyecto/urano',
      'C:/v/b.md': 'proyecto #proyectos',
      'C:/v/c.md': '---\ntags: [proyecto]\n---\n',
    });
    expect(res.map((r) => [r.fileName, r.matches[0].match, r.matches[0].lineNum])).toEqual([
      ['a', '#proyecto/urano', 1],
      ['c', 'proyecto', 2],
    ]);
  });
});
