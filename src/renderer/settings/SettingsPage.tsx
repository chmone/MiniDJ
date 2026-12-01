import { useState } from 'react';
import { SECTIONS, type SectionProps, type SettingsSection } from './sections';

/**
 * The settings page: the sections down the left, the chosen one (the first at the start) on the right
 * under its title. Every control acts at once; there is no Save.
 */
export function SettingsPage({ sections = SECTIONS, ...props }: SectionProps & { sections?: readonly SettingsSection[] }) {
  const [chosenId, choose] = useState(() => sections[0]?.id ?? '');
  const chosen = sections.find((s) => s.id === chosenId) ?? sections[0];
  return (
    <div className="settings" data-testid="settings-root">
      <nav aria-label="Sections">
        <p className="brand">MiniDJ<span> · Settings</span></p>
        {sections.map((s) => (
          <button key={s.id} type="button" className={s === chosen ? 'on' : undefined} aria-current={s === chosen ? 'page' : undefined} data-testid={`section-${s.id}`}
            onClick={() => choose(s.id)}>
            {s.title}
          </button>
        ))}
        <p className="nav-note">Changes work at once: there is no Save button.</p>
      </nav>
      {/* Keyed by the section, so that each one opens scrolled to its top. */}
      <main key={chosen?.id} data-testid="section-body">
        {chosen && (
          <>
            <h1>{chosen.title}</h1>
            <chosen.Component {...props} />
          </>
        )}
      </main>
    </div>
  );
}
