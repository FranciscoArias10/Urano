// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { findAudioEmbeds, isAudioPath } from './audioEmbed';

describe('audio embeds', () => {
  it('recognises audio files only', () => {
    expect(isAudioPath('Grabación 1.WEBM|x')).toBe(true);
    expect(isAudioPath('foto.png')).toBe(false);
    expect(isAudioPath('nota webm')).toBe(false);
  });
  it('finds wikilink and markdown embeds outside inline code', () => {
    expect(
      findAudioEmbeds('a ![[x y.mp3]] `![[z.mp3]]` ![t](audio/a%20b.wav) [[no.mp3]]').map((e) => e.target)
    ).toEqual(['x y.mp3', 'audio/a b.wav']);
  });
});
