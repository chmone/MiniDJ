import { recordTime } from '../../../shared/status';
import { Row } from '../controls';
import type { SectionProps, SettingsSection } from '../sections';

/** Start or stop, where the files go, their format, the last recording and why it stopped, if it failed. */
function RecordingSection({ state, send }: SectionProps) {
  const r = state?.record;
  const on = r?.on ?? false;
  return (
    <>
      <p className="intro">MiniDJ can record what it plays, to a file on this PC.</p>
      <div className="group">
        <div className="row record-row">
          <button type="button" className={on ? 'button record on' : 'button record'} data-testid="record-button" onClick={() => send({ cmd: on ? 'stopRecording' : 'startRecording' })}>
            {on ? 'Stop recording' : 'Start recording'}
          </button>
          {r?.file && <p className="record-last selectable" data-testid="record-last">{`${on ? 'Recording' : 'Last recording'}: ${r.file} (${recordTime(r.seconds)})`}</p>}
        </div>
        {r?.reason && <p className="status error" data-testid="record-reason">{r.reason}</p>}
        <Row label="Recordings go to Music › MiniDJ › Recordings.">
          <button type="button" className="button" data-testid="record-folder" onClick={() => send({ cmd: 'showRecordings' })}>Open the folder</button>
        </Row>
        <p className="status" data-testid="record-format">WAV, 48 kHz, 16-bit stereo: about 660 MB an hour. A recording longer than about five hours continues in a second file.</p>
      </div>
    </>
  );
}

export const recordingSection: SettingsSection = { id: 'recording', title: 'Recording', Component: RecordingSection };
