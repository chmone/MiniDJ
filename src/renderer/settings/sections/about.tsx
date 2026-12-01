import type { SectionProps, SettingsSection } from '../sections';

/** The version, the credits (VB-CABLE's address opens in the browser through the main process; cloudflared makes the Go Live link) and where the log is. */
function AboutSection({ info, send }: SectionProps) {
  return (
    <>
      <p className="version" data-testid="about-version">{info ? `MiniDJ ${info.version}` : 'MiniDJ'}</p>

      <h2>Credits</h2>
      <div className="group">
        <p className="line">
          VB-CABLE is made by VB-Audio. It is donationware:{' '}
          <button type="button" className="link" data-testid="about-vb-cable" onClick={() => send({ cmd: 'openVbCable' })}>www.vb-cable.com</button>
        </p>
        <p className="line" data-testid="about-cloudflared">The Go Live link uses cloudflared by Cloudflare, under the Apache License 2.0.</p>
      </div>

      <h2>If something goes wrong</h2>
      <div className="group">
        <p className="line">
          <span className="selectable" data-testid="about-log">{"MiniDJ's log is %APPDATA%\\MiniDJ\\minidj.log."}</span>
          <span className="note">It says what MiniDJ did. Send it along when you ask for help.</span>
        </p>
      </div>
    </>
  );
}

export const aboutSection: SettingsSection = { id: 'about', title: 'About', Component: AboutSection };
