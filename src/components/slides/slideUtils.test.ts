import { describe, expect, it } from 'vitest';
import { splitSlides } from './slideUtils';

describe('splitSlides', () => {
  it('splits at --- and skips empty slides', () => {
    expect(splitSlides('# Uno\n\n---\n\n---\r\nDos\n---\n')).toEqual(['# Uno', 'Dos']);
  });
  it('keeps --- inside code and math blocks, and table separators', () => {
    const text = '```yaml\n---\na: 1\n---\n```\n\n$$\n---\n$$\n\n| a |\n| --- |\n| 1 |';
    expect(splitSlides(text)).toEqual([text]);
  });
  it('always returns one slide', () => {
    expect(splitSlides('')).toEqual(['']);
  });
});
