/** Settings → Note composer plugin options. */
import { NoteComposerAfterExtract } from '../../../stores/settingsStore';
import { Toggle, Dropdown } from '../SettingControls';
import { VaultNoteInput } from '../VaultNoteInput';
import { type SettingTabBuildContext, type SettingTabDef, makePluginTab } from './shared';

export function buildNoteComposerTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, settings, set } = c;
  const noteComposer = makePluginTab(c, 'note-composer', [
    {
      id: 'note-composer-options',
      items: [
        {
          id: 'note-composer-after-extract',
          name: t('noteComposer.afterExtract'),
          desc: t('noteComposer.afterExtractDesc'),
          control: (
            <Dropdown<NoteComposerAfterExtract>
              value={settings.noteComposerAfterExtract}
              onChange={set('noteComposerAfterExtract')}
              ariaLabel={t('noteComposer.afterExtract')}
              options={[
                { value: 'link', label: t('noteComposer.afterExtractOptions.link') },
                { value: 'embed', label: t('noteComposer.afterExtractOptions.embed') },
                { value: 'nothing', label: t('noteComposer.afterExtractOptions.nothing') },
              ]}
            />
          ),
        },
        {
          id: 'note-composer-template',
          name: t('noteComposer.templatePath'),
          desc: t('noteComposer.templatePathDesc'),
          control: (
            <VaultNoteInput
              value={settings.noteComposerTemplatePath}
              onChange={set('noteComposerTemplatePath')}
              placeholder={t('noteComposer.templatePathPlaceholder')}
              ariaLabel={t('noteComposer.templatePath')}
            />
          ),
        },
        {
          id: 'note-composer-confirm',
          name: t('noteComposer.confirmMerge'),
          desc: t('noteComposer.confirmMergeDesc'),
          control: (
            <Toggle
              value={settings.noteComposerConfirmMerge}
              onChange={set('noteComposerConfirmMerge')}
              ariaLabel={t('noteComposer.confirmMerge')}
            />
          ),
        },
      ],
    },
  ]);
  return noteComposer;
}
