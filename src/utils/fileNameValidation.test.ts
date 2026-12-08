import { describe, expect, it } from 'vitest';
import {
  getAvailableUntitledName,
  isWindowsReservedFileName,
  sanitizeAutoFileName,
  validateFileName,
} from './fileNameValidation';

describe('validateFileName', () => {
  it('accepts a normal name and appends the extension', () => {
    const r = validateFileName('Meeting notes', { extension: '.md' });
    expect(r.valid).toBe(true);
    expect(r.fullFileName).toBe('Meeting notes.md');
  });

  it('rejects empty names, forbidden characters and dotfiles', () => {
    expect(validateFileName('   ').errorCode).toBe('empty');
    expect(validateFileName('a/b').errorCode).toBe('invalid_chars');
    expect(validateFileName('what?').errorCode).toBe('invalid_chars');
    expect(validateFileName('.hidden').errorCode).toBe('dotfile');
  });
});

describe('isWindowsReservedFileName', () => {
  it('detects reserved device names regardless of case or extension', () => {
    expect(isWindowsReservedFileName('con')).toBe(true);
    expect(isWindowsReservedFileName('LPT1')).toBe(true);
    expect(isWindowsReservedFileName('console')).toBe(false);
  });
});

describe('sanitizeAutoFileName', () => {
  it('replaces unsafe characters and trims dots and spaces', () => {
    expect(sanitizeAutoFileName('Notas: 1/2?')).toBe('Notas 1 2');
    expect(sanitizeAutoFileName('...hidden.. ')).toBe('hidden');
  });
  it('falls back when nothing usable is left', () => {
    expect(sanitizeAutoFileName('???', 'Sin título')).toBe('Sin título');
    expect(sanitizeAutoFileName('NUL')).toBe('Untitled');
  });
  it('caps the length at 250 characters', () => {
    expect(sanitizeAutoFileName('a'.repeat(400)).length).toBe(250);
  });
});

describe('getAvailableUntitledName', () => {
  it('numbers the name until it is free, ignoring case', () => {
    const taken = new Set(['untitled.md', 'untitled 1.md']);
    expect(getAvailableUntitledName('Untitled', taken, '.md')).toEqual({
      fullName: 'Untitled 2.md',
      baseName: 'Untitled 2',
    });
  });
});
