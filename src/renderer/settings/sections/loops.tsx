import type { LoopEndSetting } from '../../../shared/settings';
import { Choice, Toggle } from '../controls';
import type { SectionProps, SettingsSection } from '../sections';

const LOOP_ENDS: readonly { value: LoopEndSetting; label: string }[] = [
  { value: 'rejoin', label: 'Rejoin Spotify' },
  { value: 'continue', label: 'Carry on from the loop' },
];

/**
 * What a loop's end does, and whether a quick double press keeps a hold effect on. Each control sends what
 * the HUD menu's item for it sends (`setLoopEnd`, `setHoldLatch`), so a change made here reaches the loop
 * deck the same way.
 */
function LoopsSection({ settings, send }: SectionProps) {
  return (
    <>
      <p className="intro">Hold Enter and press a key for a loop, a roll or an effect. The Keys section shows which key does what.</p>
      <div className="group">
        <Choice label="When a loop ends" note="Rejoin Spotify jumps back to where the song is now. Carry on from the loop plays on from the loop, a little behind the song."
          value={settings.loopEnd} options={LOOP_ENDS} testId="loops-end" onChange={(end) => send({ cmd: 'setLoopEnd', end })} />
        <Toggle label="Hold effects stay on after a double press"
          note="Effects such as echo and reverb last while you hold their key. With this on, press the key twice quickly and the effect stays on after you let go, until you press the key again."
          on={settings.holdLatch} testId="loops-latch" onChange={(on) => send({ cmd: 'setHoldLatch', on })} />
      </div>
    </>
  );
}

export const loopsSection: SettingsSection = { id: 'loops', title: 'Loops and effects', Component: LoopsSection };
