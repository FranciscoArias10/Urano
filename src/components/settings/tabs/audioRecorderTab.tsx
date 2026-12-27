/** Settings → Audio recorder plugin options. */
import { useEffect } from 'react';
import { Toggle } from '../SettingControls';
import {
  asksForMicrophone,
  refreshMicrophonePermission,
  setMicrophoneAllowed,
  useMicrophoneStore,
} from '../../../services/microphone';
import { type SettingTabBuildContext, type SettingTabDef, makePluginTab } from './shared';

function MicrophoneToggle({
  label,
  onError,
}: {
  label: string;
  onError: (message: string) => void;
}) {
  const allowed = useMicrophoneStore((s) => s.allowed);
  useEffect(() => {
    void refreshMicrophonePermission();
  }, []);
  return (
    <Toggle
      value={allowed}
      onChange={(value) => void setMicrophoneAllowed(value).catch((err) => onError(String(err)))}
      ariaLabel={label}
    />
  );
}

export function buildAudioRecorderTab(c: SettingTabBuildContext): SettingTabDef {
  const { t, showNotice } = c;
  const tab = makePluginTab(c, 'audio-recorder', [
    {
      id: 'audio-recorder-options',
      items: [
        {
          id: 'audio-recorder-microphone',
          name: t('audioRecorder.microphone'),
          desc: t('audioRecorder.microphoneDesc'),
          aliases: ['mic', 'permission', 'micrófono', 'permiso'],
          control: (
            <MicrophoneToggle
              label={t('audioRecorder.microphone')}
              onError={(message) => showNotice(message, 5000, 'error')}
            />
          ),
        },
      ],
    },
  ]);
  return { ...tab, hidden: tab.hidden || !asksForMicrophone };
}
