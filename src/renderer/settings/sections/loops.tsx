import { lookAheadOn, type LookAheadBars } from '../../../shared/lookAhead';
import type { LoopEnd } from '../../../shared/settings';
import { Choice, Toggle } from '../controls';
import type { SectionProps, SettingsSection } from '../sections';

const BARS: readonly { value: `${LookAheadBars}`; label: string }[] = [
  { value: '1', label: '1 bar' },
  { value: '2', label: '2 bars' },
  { value: '4', label: '4 bars' },
];

const LOOP_ENDS: readonly { value: LoopEnd; label: string }[] = [
  { value: 'rejoin', label: 'Rejoin Spotify' },
  { value: 'continue', label: 'Carry on from the loop' },
];

/**
 * What a loop's end does, and whether a quick double press keeps a hold effect on. Each control sends what
 * the HUD menu's item for it sends (`setLoopEnd`, `setHoldLatch`), so a change made here reaches the loop
 * deck the same way.
 */
function LoopsSection({ settings, state, send, patch }: SectionProps) {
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
      <h2>Look-ahead</h2>
      <div className="group">
        <Toggle label="Look-ahead"
          note="Plays Spotify a few bars late on purpose and shows the coming bars at the top of the HUD, so you can time a move to land where the picture changes. Switching it on plays the last bars again once, on the beat. It is off each time MiniDJ starts."
          on={lookAheadOn(state?.engine)} disabled={!state?.engine} testId="loops-lookahead" onChange={(on) => send({ cmd: 'setLookAhead', on })} />
        <Choice label="How far ahead" note="A new length takes effect the next time you switch look-ahead on."
          value={String(settings.lookAhead.bars) as `${LookAheadBars}`} options={BARS} testId="loops-lookahead-bars"
          onChange={(v) => patch({ lookAhead: { bars: Number(v) as LookAheadBars } })} />
      </div>
    </>
  );
}

export const loopsSection: SettingsSection = { id: 'loops', title: 'Loops and effects', Component: LoopsSection };
