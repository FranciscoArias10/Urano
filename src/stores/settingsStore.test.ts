// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, clampZoomLevel, mergeSettings } from './settingsStore';

describe('mergeSettings', () => {
  it('returns the defaults for missing or invalid input', () => {
    expect(mergeSettings(null).tabSize).toBe(DEFAULT_SETTINGS.tabSize);
    expect(mergeSettings('nope').theme).toBe(DEFAULT_SETTINGS.theme);
  });

  it('reads values saved under the old duplicate names', () => {
    const merged = mergeSettings({
      useTabs: false,
      smartIndent: false,
      indentGuides: false,
      backlinksInDocument: true,
      detectAllFileTypes: true,
      deletedFilesDestination: 'trash',
      fileRecoveryIntervalMinutes: 15,
      fileRecoveryHistoryDays: 30,
    });
    expect(merged.indentUsingTabs).toBe(false);
    expect(merged.smartIndentLists).toBe(false);
    expect(merged.showIndentationGuides).toBe(false);
    expect(merged.backlinkInDocument).toBe(true);
    expect(merged.detectAllFileExtensions).toBe(true);
    expect(merged.trashOption).toBe('local');
    expect(merged.fileRecoveryInterval).toBe(15);
    expect(merged.fileRecoveryHistoryLength).toBe(30);
  });

  it('does not write the old names back', () => {
    const merged = mergeSettings({ useTabs: false, deletedFilesDestination: 'permanent' }) as unknown as Record<string, unknown>;
    expect(merged).not.toHaveProperty('useTabs');
    expect(merged).not.toHaveProperty('deletedFilesDestination');
    expect(merged.trashOption).toBe('none');
  });

  it('prefers the current name when both are present', () => {
    expect(mergeSettings({ indentUsingTabs: true, useTabs: false }).indentUsingTabs).toBe(true);
  });

  it('clamps file recovery numbers and drops removed settings', () => {
    const merged = mergeSettings({ fileRecoveryInterval: 99999, communityRestrictedMode: true }) as unknown as Record<string, unknown>;
    expect(merged.fileRecoveryInterval).toBe(1440);
    expect(merged).not.toHaveProperty('communityRestrictedMode');
  });
});

describe('clampZoomLevel', () => {
  it('keeps the zoom inside the slider range and step', () => {
    expect(clampZoomLevel(160)).toBe(150);
    expect(clampZoomLevel(50)).toBe(70);
    expect(clampZoomLevel(112)).toBe(110);
    expect(mergeSettings({ zoomLevel: 200 }).zoomLevel).toBe(150);
  });
});
