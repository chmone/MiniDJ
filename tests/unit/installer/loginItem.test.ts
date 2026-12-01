import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const nsh = readFileSync(new URL('../../../installer/minidj.nsh', import.meta.url), 'utf8');
const macro = (name: string) => { const at = nsh.indexOf(`!macro ${name}`); return nsh.slice(at, nsh.indexOf('!macroend', at)); };

test("an uninstall that is not an upgrade removes MiniDJ's sign-in entry and its Task Manager switch; an upgrade keeps them", () => {
  const remove = macro('MiniDJ_RemoveLoginItem');
  expect(remove).toContain('DeleteRegValue HKCU "${MINIDJ_RUN_KEY}" "MiniDJ"');
  expect(remove).toContain('DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run" "MiniDJ"');
  const un = macro('customUnInstall'); const step2 = un.slice(un.indexOf('${If} $miniDJUnUpgrade == 1'), un.indexOf('${EndIf}', un.indexOf('${If} $miniDJUnUpgrade == 1')));
  const [upgrade, other] = step2.split('${Else}');
  expect(other).toContain('!insertmacro MiniDJ_RemoveLoginItem'); expect(other).toContain('!insertmacro MiniDJ_RemoveGuard'); expect(upgrade).not.toContain('MiniDJ_RemoveLoginItem');
});
