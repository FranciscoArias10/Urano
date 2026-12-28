import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { placeSubmenu } from './menuPosition';

describe('placeSubmenu', () => {
  beforeEach(() => void vi.stubGlobal('window', { innerWidth: 1000, innerHeight: 600 }));
  afterEach(() => void vi.unstubAllGlobals());

  it('opens to the right of the row', () => {
    expect(placeSubmenu({ left: 100, right: 300, top: 50 }, 200, 100)).toEqual({ left: 296, top: 50 });
  });
  it('opens to the left when there is no room on the right', () => {
    expect(placeSubmenu({ left: 700, right: 900, top: 50 }, 200, 100)).toEqual({ left: 504, top: 50 });
  });
  it('moves up to stay inside the window', () => {
    expect(placeSubmenu({ left: 100, right: 300, top: 550 }, 200, 300).top).toBe(292);
  });
});
