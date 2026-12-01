import { useState } from 'react';
import type { Settings } from '../../../shared/settings';
import { Choice, Row, Slider, Toggle } from '../controls';
import type { SectionProps, SettingsSection } from '../sections';

/** A corner, or the place the HUD was dragged to (offered only while it is there). */
type CornerChoice = Settings['hud']['corner'] | 'dragged';

const VIEWS: readonly { value: Settings['hud']['view']; label: string }[] = [{ value: 'compact', label: 'Compact' }, { value: 'large', label: 'Large' }];
const CORNERS: readonly { value: CornerChoice; label: string }[] = [{ value: 'bottom-left', label: 'Bottom left' }, { value: 'bottom-right', label: 'Bottom right' }];

const percent = (v: number) => `${Math.round(v * 100)} %`;

/** Starting with Windows, the keypad switch, the HUD, and copying the Corner HUD's settings when its file is there. */
function GeneralSection({ settings, info, patch, send }: SectionProps) {
  const [confirming, setConfirming] = useState(false);
  const { hud } = settings;
  // A dragged HUD is not in its corner: choosing any corner (its own too) puts it back there.
  const dragged = hud.x !== null && hud.y !== null;
  const corners = dragged ? [...CORNERS, { value: 'dragged' as const, label: 'Where you dragged it' }] : CORNERS;
  // The chosen monitor is offered even when it is not connected (the HUD then shows on the first one).
  const displays = info?.displays ?? [];
  const monitors = displays.map((label, i) => ({ value: String(i), label }));
  if (hud.monitor >= displays.length) monitors.push({ value: String(hud.monitor), label: `Monitor ${hud.monitor + 1}${info ? ' (not connected)' : ''}` });
  return (
    <>
      <div className="group">
        <Toggle label="Start MiniDJ with Windows" note={info && !info.windows ? 'Takes effect on Windows only.' : undefined} on={settings.startWithWindows} testId="general-start"
          onChange={(on) => patch({ startWithWindows: on })} />
        <Toggle label="Keypad keys" note="When this is off, MiniDJ leaves the keypad alone, whatever Num Lock says." on={settings.keypadSwitchOn} testId="general-keypad"
          onChange={(on) => patch({ keypadSwitchOn: on })} />
      </div>

      <h2>The HUD</h2>
      <div className="group">
        <Choice label="HUD view" value={hud.view} options={VIEWS} testId="general-view" onChange={(view) => patch({ hud: { view } })} />
        <Choice label="Corner" note={dragged ? 'Choose a corner to put the HUD back in it.' : 'You can also drag the HUD anywhere.'} value={dragged ? 'dragged' : hud.corner} options={corners}
          testId="general-corner" onChange={(corner) => { if (corner !== 'dragged') send({ cmd: 'setCorner', corner }); }} />
        <Choice label="Monitor" value={String(hud.monitor)} options={monitors} testId="general-monitor" onChange={(v) => send({ cmd: 'setMonitor', index: Number(v) })} />
        <Slider label="HUD opacity" value={hud.opacity} min={0.2} max={1} step={0.01} format={percent} testId="general-opacity" onChange={(opacity) => patch({ hud: { opacity } })} />
        <Toggle label="Show the keybind guide" note="The small window beside the HUD that lists what each key does." on={hud.guide} testId="general-guide" onChange={(guide) => patch({ hud: { guide } })} />
      </div>

      {info?.cornerHudFile && (
        <>
          <h2>Coming from the Corner HUD</h2>
          <div className="group">
            {confirming ? (
              <div className="row confirm">
                <p className="warning">This replaces your keys and the HUD's layout with the Corner HUD's.</p>
                <div className="row-control">
                  <button type="button" className="button" data-testid="general-corner-hud-confirm" onClick={() => { send({ cmd: 'importCornerHud' }); setConfirming(false); }}>Copy</button>
                  <button type="button" className="button" data-testid="general-corner-hud-cancel" onClick={() => setConfirming(false)}>Cancel</button>
                </div>
              </div>
            ) : (
              <Row label="The Corner HUD's settings are on this PC." note="MiniDJ can take your keys and the HUD's layout from them.">
                <button type="button" className="button" data-testid="general-corner-hud" onClick={() => setConfirming(true)}>Copy from the Corner HUD…</button>
              </Row>
            )}
          </div>
        </>
      )}
    </>
  );
}

export const generalSection: SettingsSection = { id: 'general', title: 'General', Component: GeneralSection };
