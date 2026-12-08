/** Settings → Daily notes plugin options. */
import { Toggle, Dropdown, TextInput } from '../SettingControls';
import { VaultFolderInput } from '../VaultFolderInput';
import { VaultNoteInput } from '../VaultNoteInput';
import { DAILY_NOTE_PRESET_FORMATS, formatDailyNoteDate } from '../../../utils/dailyNotesUtils';
import { type SettingTabBuildContext, type SettingTabDef, makePluginTab } from './shared';

export function buildDailyNotesTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, settings, setSetting, set, language } = c;
  const dailyNotesSampleDate = new Date();
  const effectiveDailyFormat = settings.dailyNotesFormat.trim() || 'YYYY-MM-DD';
  const dailyFormatDropdownValue = (DAILY_NOTE_PRESET_FORMATS as readonly string[]).includes(
    effectiveDailyFormat
  )
    ? effectiveDailyFormat
    : 'custom';

  const dailyNotes = makePluginTab(c, 'daily-notes', [
    {
      id: 'daily-notes-options',
      items: [
        {
          id: 'daily-notes-format',
          name: t('dailyNotes.format'),
          desc: t('dailyNotes.formatDesc'),
          aliases: ['format', 'formato', 'date', 'fecha', 'YYYY-MM-DD'],
          control: (
            <Dropdown<string>
              value={dailyFormatDropdownValue}
              ariaLabel={t('dailyNotes.format')}
              options={[
                ...DAILY_NOTE_PRESET_FORMATS.map((fmt) => ({
                  value: fmt,
                  label: formatDailyNoteDate(dailyNotesSampleDate, fmt, language),
                })),
                { value: 'custom', label: t('dailyNotes.customFormatOption') },
              ]}
              onChange={(val) => {
                if (val === 'custom') {
                  document
                    .querySelector<HTMLInputElement>('#setting-daily-notes-custom-format input')
                    ?.focus();
                  return;
                }
                setSetting('dailyNotesFormat', val);
              }}
            />
          ),
        },
        {
          id: 'daily-notes-custom-format',
          name: t('dailyNotes.customFormat'),
          desc: (
            <>
              {t('dailyNotes.customFormatDescPrefix')}
              <a
                href="https://momentjs.com/docs/#/displaying/format/"
                target="_blank"
                rel="noreferrer"
                className="setting-link"
              >
                {t('dailyNotes.customFormatReferenceLink')}
              </a>
              <br />
              {t('dailyNotes.customFormatSyntaxPreview')}
              <span
                className="daily-notes-format-preview"
                style={{ color: 'var(--interactive-accent)', fontWeight: 500 }}
              >
                {formatDailyNoteDate(
                  dailyNotesSampleDate,
                  settings.dailyNotesFormat || 'YYYY-MM-DD',
                  language
                )}
              </span>
            </>
          ),
          descText: `${t('dailyNotes.customFormatDescPrefix')}${t('dailyNotes.customFormatReferenceLink')} ${t('dailyNotes.customFormatSyntaxPreview')}`,
          aliases: ['custom', 'personalizado', 'moment', 'YYYY-MM-DD', 'syntax'],
          control: (
            <TextInput
              commitOnBlur={false}
              value={settings.dailyNotesFormat}
              placeholder="YYYY-MM-DD"
              onChange={(val) => setSetting('dailyNotesFormat', val)}
              ariaLabel={t('dailyNotes.customFormat')}
            />
          ),
        },
        {
          id: 'daily-notes-folder',
          name: t('dailyNotes.folder'),
          desc: t('dailyNotes.folderDesc'),
          aliases: ['folder', 'carpeta', 'location', 'ubicación', 'archivo'],
          control: (
            <VaultFolderInput
              value={settings.dailyNotesFolder}
              placeholder={t('dailyNotes.folderPlaceholder')}
              onChange={set('dailyNotesFolder')}
              ariaLabel={t('dailyNotes.folder')}
              emptyText={t('templates.noFoldersFound')}
            />
          ),
        },
        {
          id: 'daily-notes-template',
          name: t('dailyNotes.template'),
          desc: t('dailyNotes.templateDesc'),
          aliases: ['template', 'plantilla', 'ubicación'],
          control: (
            <VaultNoteInput
              value={settings.dailyNotesTemplatePath}
              placeholder={t('dailyNotes.noTemplateSelected')}
              onChange={set('dailyNotesTemplatePath')}
              ariaLabel={t('dailyNotes.template')}
            />
          ),
        },
        {
          id: 'daily-notes-open-on-startup',
          name: t('dailyNotes.openOnStartup'),
          desc: t('dailyNotes.openOnStartupDesc'),
          aliases: ['startup', 'inicio', 'iniciar', 'abrir', 'open', 'daily'],
          control: (
            <Toggle
              value={Boolean(settings.dailyNotesOpenOnStartup)}
              onChange={set('dailyNotesOpenOnStartup')}
              ariaLabel={t('dailyNotes.openOnStartup')}
            />
          ),
        },
      ],
    },
  ]);
  return dailyNotes;
}
