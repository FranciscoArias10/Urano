import { describe, expect, it } from 'vitest';
import { buildZettelIndex, convertMarkdown, DEFAULT_CONVERSIONS } from './markdownConverter';

const index = buildZettelIndex([
  'C:\\v\\202401011200 Mi nota.md',
  'C:\\v\\202401011300.md',
  'C:\\v\\202401011300 Otra.md',
]);
const run = (text: string, off: Partial<typeof DEFAULT_CONVERSIONS> = {}) =>
  convertMarkdown(text, { ...DEFAULT_CONVERSIONS, ...off }, index);

describe('convertMarkdown', () => {
  it('converts Roam syntax', () => {
    expect(run('^^hola mundo^^ #[[mi tag]] #[[uno/dos]]')).toBe('==hola mundo== #mi-tag #uno/dos');
    expect(run('- {{[[TODO]]}} a\n- {{DONE}} b')).toBe('- [ ] a\n- [x] b');
  });
  it('converts Bear highlights but not C++ scopes or emoji-like colons', () => {
    expect(run('un ::texto largo:: aquí')).toBe('un ==texto largo== aquí');
    expect(run('std::vector y std::map')).toBe('std::vector y std::map');
  });
  it('completes Zettelkasten links that have one target', () => {
    expect(run('[[202401011200]] [[202401011200#h|x]]')).toBe(
      '[[202401011200 Mi nota]] [[202401011200 Mi nota#h|x]]'
    );
    expect(run('[[202401011300]] [[209901010000]]')).toBe('[[202401011300]] [[209901010000]]');
  });
  it('leaves code, frontmatter and line endings alone', () => {
    const text = '---\r\na: ^^x^^\r\n---\r\n`^^x^^`\r\n```\r\n^^x^^\r\n```\r\n';
    expect(run(text)).toBe(text);
  });
  it('respects disabled conversions', () => {
    expect(run('^^a^^ ::b::', { roamHighlights: false })).toBe('^^a^^ ==b==');
  });
});
