/** Splits a note (without frontmatter) into slides at every `---` line outside code and math blocks. */
export function splitSlides(body: string): string[] {
  const slides: string[][] = [[]];
  let fence: string | null = null;
  for (const line of (body || '').replace(/\r\n/g, '\n').split('\n')) {
    const marker = /^\s*(```|~~~)/.exec(line)?.[1] ?? (line.trim() === '$$' ? '$$' : undefined);
    if (marker && (!fence || fence === marker)) fence = fence ? null : marker;
    if (!fence && /^-{3,}\s*$/.test(line)) slides.push([]);
    else slides[slides.length - 1].push(line);
  }
  const filled = slides.map((s) => s.join('\n').trim()).filter(Boolean);
  return filled.length > 0 ? filled : [''];
}
