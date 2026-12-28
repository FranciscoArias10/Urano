import { describe, expect, it } from 'vitest';
import type { FileItem } from '../types';
import { createVaultLinkResolver, resolveVaultLinkTarget } from './pathUtils';

const V = 'C:/v';
const file = (path: string) => ({ name: path.split(/[\\/]/).pop(), path, isDir: false }) as FileItem;
const tree = [
  { name: 'Sub', path: 'C:/v\\Sub', isDir: true, children: [file('C:/v\\Sub\\Nota.md'), file('C:/v\\Sub\\Dos palabras.md')] } as FileItem,
  file('C:/v\\Plano.canvas'),
  file('C:/v\\Plano.md'),
  file('C:/v\\Nota.md'),
  file('C:/v\\foto.PNG'),
];
const resolve = (target: string) => resolveVaultLinkTarget(target, tree, V);

describe('resolveVaultLinkTarget', () => {
  it('prefers the path inside the vault, then the first file with that name', () => {
    expect(resolve('nota')).toBe('C:/v\\Nota.md');
    expect(resolve('Sub/Nota#Sección|alias')).toBe('C:/v\\Sub\\Nota.md');
    expect(resolve('Dos%20palabras.md')).toBe('C:/v\\Sub\\Dos palabras.md');
  });
  it('prefers notes over other documents, unless the extension is written', () => {
    expect(resolve('Plano')).toBe('C:/v\\Plano.md');
    expect(resolve('plano.canvas')).toBe('C:/v\\Plano.canvas');
    expect(resolve('foto.png')).toBe('C:/v\\foto.PNG');
  });
  it('never matches another folder, a missing file or a URL', () => {
    for (const target of ['Otra/Nota', 'Nada', 'https://a.com/Nota', '']) expect(resolve(target)).toBeNull();
  });
  it('resolves thousands of links quickly', () => {
    const big = Array.from({ length: 5000 }, (_, i) => file(`C:/v/C${i % 40}/Nota ${i}.md`));
    const start = performance.now();
    const resolver = createVaultLinkResolver(big, V);
    for (let i = 0; i < 5000; i++) expect(resolver(`Nota ${i}`)).toBe(big[i].path);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
