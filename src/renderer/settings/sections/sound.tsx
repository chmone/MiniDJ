import { listensToCable } from '../../../shared/settings';
import { Choice } from '../controls';
import type { SectionProps, SettingsSection } from '../sections';

/** The input setting that finds the cable's recording side, whatever Windows numbers it. */
const CABLE_MATCH = 'CABLE Output';

/**
 * Where the music comes from and where it plays; the cable is offered as an input only, by its short name. With
 * another input, MiniDJ sends nothing into the cable (src/main/routing.ts), and the page says what that means.
 */
function SoundSection({ settings, info, state, patch }: SectionProps) {
  const inputs = [{ value: CABLE_MATCH, label: 'VB-CABLE (CABLE Output)' }];
  for (const name of info?.inputs ?? []) if (!listensToCable(name)) inputs.push({ value: name, label: name });
  if (!inputs.some((o) => o.value === settings.musicInputMatch)) inputs.push({ value: settings.musicInputMatch, label: settings.musicInputMatch });
  const otherInput = !listensToCable(settings.musicInputMatch);

  // A chosen output that is not there is still offered, as itself; it is said to be missing only once the
  // window knows the devices. One that is there but stopped working is said to be so: the Windows default plays.
  const chosen = settings.outputDevice;
  const listed = info?.outputs ?? [];
  const missing = chosen !== null && info !== null && (info.outputMissing || !listed.includes(chosen));
  const failed = chosen !== null && info !== null && !missing && info.outputFailed;
  const outputLabel = (name: string) => (name !== chosen ? name : missing ? `${name} (not connected)` : failed ? `${name} (not working)` : name);
  const outputs = [{ value: '', label: 'Windows default' }, ...listed.map((name) => ({ value: name, label: outputLabel(name) }))];
  if (chosen !== null && !listed.includes(chosen)) outputs.push({ value: chosen, label: outputLabel(chosen) });

  const inUse = state?.engine?.input.label;
  return (
    <>
      <p className="intro">Where MiniDJ hears the music, and where it plays it.</p>
      {state?.routing.problem === 'not-set-up' && (
        <p className="notice" data-testid="sound-no-cable">MiniDJ is not using VB-CABLE on this PC. Run MiniDJ Setup again to use it.</p>
      )}
      <div className="group devices">
        <Choice label="Music comes from" note="Normally VB-CABLE: it brings your apps' sound to MiniDJ." value={settings.musicInputMatch} options={inputs} testId="sound-input"
          onChange={(v) => patch({ musicInputMatch: v })} />
        {otherInput && (
          <p className="status warning" data-testid="sound-input-note">
            With this input, Spotify plays straight to your speakers, not through MiniDJ, and MiniDJ plays what comes from this input. Choose VB-CABLE to send Spotify through MiniDJ again.
          </p>
        )}
        <p className="status" data-testid="sound-in-use">Now in use: {inUse ? <span className="value">{inUse}</span> : 'nothing yet'}</p>
        <Choice label="Play on" note="Where you hear MiniDJ." value={chosen ?? ''} options={outputs} testId="sound-output" onChange={(v) => patch({ outputDevice: v === '' ? null : v })} />
        {missing && <p className="status warning" data-testid="sound-output-note">Playing on the Windows default until it is back.</p>}
        {failed && (
          <p className="status warning" data-testid="sound-output-note">
            Playing on the Windows default because this device stopped working. MiniDJ tries it again when a sound device is plugged in or out.
          </p>
        )}
      </div>
    </>
  );
}

export const soundSection: SettingsSection = { id: 'sound', title: 'Sound', Component: SoundSection };
