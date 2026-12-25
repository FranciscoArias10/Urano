// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { resolveAddress } from './webViewer';

describe('resolveAddress', () => {
  it.each([
    ['https://a.com/x', 'https://a.com/x'],
    ['example.com', 'https://example.com'],
    ['es.wikipedia.org/wiki/Urano?a=1', 'https://es.wikipedia.org/wiki/Urano?a=1'],
    ['localhost:3000/x', 'http://localhost:3000/x'],
    ['192.168.1.1', 'http://192.168.1.1'],
    ['qué es urano', 'https://duckduckgo.com/?q=qu%C3%A9%20es%20urano'],
    ['javascript:alert(1)', 'https://duckduckgo.com/?q=javascript%3Aalert(1)'],
    ['3.14', 'https://duckduckgo.com/?q=3.14'],
    ['  ', ''],
  ])('%s', (input, expected) => expect(resolveAddress(input)).toBe(expected));
});
