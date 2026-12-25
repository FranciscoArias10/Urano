import { Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { initialCursorPos } from './frontmatter';

const pos = (doc: string) => initialCursorPos(Text.of(doc.split('\n')));

describe('initialCursorPos', () => {
  it('starts below the properties', () => {
    expect(pos('---\na: 1\n---\n# T')).toBe('---\na: 1\n---\n'.length);
  });
  it('starts at the top otherwise', () => {
    expect(pos('# T\ntexto')).toBe(0);
    expect(pos('---\na: 1\n---')).toBe(0);
    expect(pos('')).toBe(0);
  });
});
