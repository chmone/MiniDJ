import { useEffect, useState } from 'react';
import { SETTLE_MS, Toggle } from '../controls';
import type { SectionProps, SettingsSection } from '../sections';

const NOT_SET_UP = 'MiniDJ is not using VB-CABLE on this PC. Run MiniDJ Setup again to use it.';

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const isMiniDJ = (exe: string) => same(exe, 'MiniDJ.exe');
const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

interface AppRow { exe: string; note: 'Playing' | 'Quiet' | 'Not running' | null }

/**
 * The routing switch, then the apps making sound and the chosen ones that are not, each with a tick
 * box. MiniDJ itself is never listed: its own sound must never go into the cable it records.
 */
function AppsSection({ settings, info, state, patch, send }: SectionProps) {
  const notSetUp = state?.routing.problem === 'not-set-up';
  const routed = settings.routedApps;
  // The list as the hand just ticked it, shown until the stored list is the same (a tick box would
  // otherwise spring back until the settings come), or for SETTLE_MS if they never are.
  const [ticked, setTicked] = useState<readonly string[] | null>(null);
  useEffect(() => {
    if (ticked !== null && sameList(ticked, routed)) setTicked(null);
  }, [ticked, routed]);
  useEffect(() => {
    if (ticked === null) return;
    const settle = setTimeout(() => setTicked(null), SETTLE_MS);
    return () => clearTimeout(settle);
  }, [ticked]);
  const chosen = ticked ?? routed;

  const rows: AppRow[] = [];
  const listed = (exe: string) => rows.some((r) => same(r.exe, exe));
  for (const app of info?.apps ?? []) if (!isMiniDJ(app.exe) && !listed(app.exe)) rows.push({ exe: app.exe, note: app.playing ? 'Playing' : 'Quiet' });
  // Without a list of the apps making sound, whether a chosen app runs is not known, so nothing is said.
  for (const exe of routed) if (!isMiniDJ(exe) && !listed(exe)) rows.push({ exe, note: info?.appsListable ? 'Not running' : null });

  const tick = (exe: string, on: boolean) => {
    const others = chosen.filter((a) => !same(a, exe));
    const next = on ? [...others, exe] : others;
    setTicked(next);
    patch({ routedApps: next });
  };
  return (
    <>
      <p className="intro">The apps you tick play through MiniDJ on their way to your speakers, so its keys can mix them.</p>
      <div className="group">
        <Toggle label="Send apps through MiniDJ" note={notSetUp ? NOT_SET_UP : 'When this is off, every app plays straight to your speakers.'} on={settings.routingOn && !notSetUp} disabled={notSetUp}
          testId="apps-routing" onChange={(on) => send({ cmd: 'setRouting', on })} />
      </div>

      <h2>Apps to send</h2>
      {info !== null && !info.appsListable && <p className="lead" data-testid="apps-unlisted">This PC cannot list the apps making sound.</p>}
      {rows.length > 0 && (
        <div className={settings.routingOn && !notSetUp ? 'group' : 'group dim'}>
          {rows.map((r) => (
            <div className="row app" key={r.exe.toLowerCase()}>
              <label className="app-name">
                <input type="checkbox" checked={chosen.some((a) => same(a, r.exe))} data-testid={`app-${r.exe}`} onChange={(e) => tick(r.exe, e.target.checked)} />
                <span>{r.exe}</span>
              </label>
              {r.note && <span className={r.note === 'Playing' ? 'app-state playing' : 'app-state'} data-testid={`app-${r.exe}-note`}>{r.note}</span>}
            </div>
          ))}
        </div>
      )}
      {rows.length === 0 && info?.appsListable && <p className="lead">No app is making sound right now. Play something and it shows here.</p>}
    </>
  );
}

export const appsSection: SettingsSection = { id: 'apps', title: 'Apps', Component: AppsSection };
