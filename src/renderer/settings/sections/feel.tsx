import { DEFAULT_FEEL, DEFAULT_STEPS, formatAmount } from '../../../shared/actions';
import { Slider } from '../controls';
import type { SectionProps, SettingsSection } from '../sections';

const seconds = (v: number) => `${formatAmount(v)} s`;
const decibels = (v: number) => `${formatAmount(v)} dB`;
const filterSteps = (v: number) => (v === 1 ? '1 step' : `${v} steps`);

/** The three timings and the six step sizes; restoring the default feel puts all nine back. */
function FeelSection({ settings, patch }: SectionProps) {
  const { feel, steps } = settings;
  return (
    <>
      <p className="intro">How quickly the keys act, and how far each press moves.</p>

      <h2>Timing</h2>
      <div className="group">
        <Slider label="Tap speed" note="How long a tap takes to make its smooth step. Shorter is snappier." value={feel.tapSeconds} min={0.01} max={0.5} step={0.01} format={seconds}
          testId="feel-tapSeconds" onChange={(v) => patch({ feel: { tapSeconds: v } })} />
        <Slider label="Hold delay" note="How long a key is held before it starts turning." value={feel.holdDelaySeconds} min={0.1} max={2} step={0.05} format={seconds}
          testId="feel-holdDelaySeconds" onChange={(v) => patch({ feel: { holdDelaySeconds: v } })} />
        <Slider label="Hold from the centre to an end" note="How long a held key takes to turn from the middle to either end." value={feel.holdSecondsCentreToEnd} min={1} max={30} step={0.5}
          format={seconds} testId="feel-holdSecondsCentreToEnd" onChange={(v) => patch({ feel: { holdSecondsCentreToEnd: v } })} />
      </div>

      <h2>Step sizes</h2>
      <p className="lead">How far one press moves.</p>
      <div className="group">
        <Slider label="EQ step" note="Bass, mids and highs." value={steps.eqDb} min={0.5} max={6} step={0.01} format={decibels} testId="steps-eqDb" onChange={(v) => patch({ steps: { eqDb: v } })} />
        <Slider label="Volume step" value={steps.volumeDb} min={0.5} max={6} step={0.01} format={decibels} testId="steps-volumeDb" onChange={(v) => patch({ steps: { volumeDb: v } })} />
        <Slider label="Filter step" value={steps.filter} min={1} max={3} step={1} format={filterSteps} testId="steps-filter" onChange={(v) => patch({ steps: { filter: v } })} />
      </div>

      <h2>Big moves</h2>
      <p className="lead">Hold * and press a key for a big move.</p>
      <div className="group">
        <Slider label="Big EQ move" value={steps.bigEqDb} min={1} max={12} step={0.5} format={decibels} testId="steps-bigEqDb" onChange={(v) => patch({ steps: { bigEqDb: v } })} />
        <Slider label="Big volume move" value={steps.bigVolumeDb} min={1} max={12} step={0.5} format={decibels} testId="steps-bigVolumeDb" onChange={(v) => patch({ steps: { bigVolumeDb: v } })} />
        <Slider label="Big filter move" value={steps.bigFilter} min={1} max={12} step={1} format={filterSteps} testId="steps-bigFilter" onChange={(v) => patch({ steps: { bigFilter: v } })} />
      </div>

      <div className="actions">
        <button type="button" className="button" data-testid="feel-restore" onClick={() => patch({ feel: { ...DEFAULT_FEEL }, steps: { ...DEFAULT_STEPS } })}>Restore the default feel</button>
        <p className="note">Puts the timing and every step back as MiniDJ first had them.</p>
      </div>
    </>
  );
}

export const feelSection: SettingsSection = { id: 'feel', title: 'Feel', Component: FeelSection };
