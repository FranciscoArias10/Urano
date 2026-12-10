import { describe, expect, it, vi } from 'vitest';
import { toNativeMenuItems } from './nativeMenu';

describe('toNativeMenuItems', () => {
  it('keeps items, submenus and checks, and trims stray separators', () => {
    const action = vi.fn();
    const out = toNativeMenuItems([
      { type: 'separator' },
      { title: 'Abrir', action },
      { type: 'separator' },
      { type: 'separator' },
      { title: 'Bloqueada', disabled: true },
      { title: 'Fijar', checked: true, action },
      { title: 'Más', submenu: [{ title: 'Copiar ruta', action }] },
      { type: 'separator' },
    ]);

    expect(out.map((i) => ('item' in i ? '---' : i.text.split('\t')[0]))).toEqual([
      'Abrir',
      '---',
      'Bloqueada',
      'Fijar',
      'Más',
    ]);
    expect(out[2]).toMatchObject({ enabled: false });
    expect(out[3]).toMatchObject({ checked: true });
    expect(out[4]).toMatchObject({ items: [{ text: 'Copiar ruta' }] });

    const first = out[0] as { action: () => void };
    first.action();
    expect(action).toHaveBeenCalledTimes(1);
  });
});
