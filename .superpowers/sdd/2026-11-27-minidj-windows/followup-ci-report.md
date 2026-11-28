# Follow-up CI report

Worktree /home/user/MiniDJ/.claude/worktrees/agent-a1aa84f1a98cacf6f, branch worktree-agent-a1aa84f1a98cacf6f, base c5f6060.

Commits:
1. b7f988865006c1143a4ad166914f54d054352341 (a) scrub: own home becomes ~ first
2. cba4a41d245a38c4669e32dcf53efbc6d47efbef (b) HELPER BLOCKED -> HELPER LOST
3. 130ef2956e945435ba42fb8aa96c877b4d5e641b (c) README NO SPEAKERS row
4. (d) no commit: both details are in the run's logs, so docs/windows-proofs.md is unchanged.

## (a)
RED: new assertions in tests/unit/main/logFile.test.ts failed (expected "could not open ~/MiniDJ/x", got /home/<user>). GREEN after the change: 7/7.
scrub() now replaces the home (as given, plus its \ -> / and / -> \ forms, case-insensitive) by ~ first, then applies the C:\Users and /home rules. I added the backslash form of a slash-written home too.
Consequence of the ruling: three existing assertions used the same user as home and as the "other user" (home C:\Users\Alice Smith, C:\Users\Alice, /home/bob). Under the new rule those become ~. I kept their text and expected values verbatim and changed only the home argument to a different user (Carol, /home/carol), so they still test the generic rules. New tests cover homes under /home/<name> and C:\Users\<name>, both slash forms, mixed case.
NOT DONE: running hud.spec and routing.spec with HOME=/home/tester. The sandbox refuses every command that sets HOME (also via env) in this isolated session, so I did not run it and did not work around it. The unit tests cover a home under /home and under C:\Users; the app test passes here with HOME=/root.

## (b)
Replaced in format.ts, Hud.tsx (colour entry; the longest-word comment now names CHECK OUTPUT, which is longer), the README row, format.test.ts, routing.spec.ts, hud.spec.ts, and the Windows plan's amendment line (docs/superpowers/plans/2026-11-27-minidj-windows.md:60). Code name helper-blocked unchanged.
Margins before the meter here (temporary print, removed; the test asserts at least 4 px): CHECK OUTPUT 16.86, NO CABLE 51.89, NO SPEAKERS 29.00, MIC BLOCKED 29.77, NO GUARD 48.25, NOT SET UP 40.69, HELPER LOST 32.19. None is within 2 px. CHECK OUTPUT is the tightest and the one to watch on Windows fonts (the runner's fonts differ a lot from these); not shortened.

## (c)
README NO SPEAKERS row now also says MiniDJ lets go while it plays when the only other playback device goes away, switches the cable off, and Spotify plays on whatever Windows has left.

## (d)
Logs of run 46114354351, jobs 140885339827 (fresh) and 140885339863 (preinstalled), read by job id:
- Image version: "Image: windows-2025-vs2026" and "Version: 20261123.321.1" in the "Runner Image" group, both jobs.
- Tone at -12.0 dB on Scream, fresh: `[12.5s] with the cable off, the default playback device: Speakers (Scream (WDM))`, `[12.6s] test tone (...\minidj-e2e-tone\minidj-e2e-tone.exe) started`, `[14.6s] helper test listen --loopback Scream --hz 440 --seconds 2 -> exit 0: {"rmsDb":-15.01...,"toneDb":-12.0}`. Preinstalled: same lines at 12.3 s / 14.3 s, toneDb -12.0.

## Full check
typecheck clean; npm test 46 files, 388 tests passed; build ok; xvfb-run -a npm run test:app 60 passed (includes the routing.spec log test and hud.spec).
