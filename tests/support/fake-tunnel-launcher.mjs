// A stand-in for the helper's `tunnel run` (R-s7's fallback), for tests on any platform. The tunnel runs it as it runs
// the helper: `fake-tunnel-launcher.mjs tunnel run --parent <pid> --program <program> -- <the program's arguments>`,
// with this Node. Like the helper it prints {"pid": <the program's process id>} before the program can print
// anything, gives the program its own output and environment, ends with the program's exit code, and ends the
// program when its parent ends or when it is ended itself (as closing the helper's job does on Windows); a program
// it cannot start is reported as {"error": "...", "missing": true|false}.
//
//   FAKE_LAUNCHER_REFUSE   set: reports that Windows refused (missing: false) and exits 1, starting nothing.
import { spawn } from 'node:child_process';
import { existsSync, writeSync } from 'node:fs';

const argv = process.argv.slice(2);
const split = argv.indexOf('--');
const own = argv.slice(0, split);
const programArgs = argv.slice(split + 1);
const option = (name) => own[own.indexOf(name) + 1];
const parent = Number(option('--parent'));
const program = option('--program');
const report = (o) => writeSync(1, `${JSON.stringify(o)}\n`);

if (process.env.FAKE_LAUNCHER_REFUSE) {
  report({ error: 'AssignProcessToJobObject: Access is denied. (0x80070005)', missing: false });
  process.exit(1);
}
if (!existsSync(program)) {
  report({ error: 'CreateProcessW: The system cannot find the file specified. (0x80070002)', missing: true });
  process.exit(1);
}
const script = program.toLowerCase().endsWith('.mjs');
const child = spawn(script ? process.execPath : program, script ? [program, ...programArgs] : programArgs, { stdio: ['ignore', 'inherit', 'inherit'] });
report({ pid: child.pid });
const end = (code) => {
  try { child.kill('SIGKILL'); } catch { /* gone */ }
  process.exit(code);
};
child.on('exit', (code) => process.exit(code ?? 1));
process.on('SIGTERM', () => end(1));
setInterval(() => {
  try { process.kill(parent, 0); } catch { end(0); }
}, 200);
