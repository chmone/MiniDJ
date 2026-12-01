# Keys held together: the keypad with other keys held, and two keypad keys at once

The owner asked: "I want to be able to use the keypad items while holding other keys. I also want to be able to use
two keypad items at once."

## What happens today

- The keyboard hook takes a keypad key only when the modifier keys held match its table entry exactly. A plain keypad
  key counts only with no Ctrl, Alt, Shift or Win held (and Num Lock off); with "macro keys" on, also with exactly Ctrl.
  So holding Shift to sprint or Ctrl to crouch in a game sends the keypad key to the game instead of to MiniDJ. Other
  held keys (W, A, S, D, Space) do not matter to the hook.
- The app's press tracker likewise counts a key as "alone" only with no modifier, or exactly Ctrl with macro keys on.
- Two keypad keys held at once: the hook and the press tracker already keep every held key on its own, and each control
  has its own hold, so two controls can move together. Nothing pins this in a test, and nothing proves it through the
  real hook on Windows.

## Rulings

- **K1. Modifiers no longer block the armed keypad.** While the keypad is armed (Num Lock off and the keypad switch
  on), a keypad key MiniDJ uses works the same with any mix of Ctrl, Shift and Alt held, and with any other keys held;
  it never reaches the program in front, as now. *Cost if wrong:* Alt+keypad shortcuts of other programs (Alt+Left as
  Back in a browser, Alt codes) do not work while the keypad is armed; Num Lock on gives them back.
- **K2. Win still lets the key through.** With Win held, a keypad key goes to Windows as today, also under the `*` and
  Enter layers. Windows opens the Start menu when Win is released with no other key seen in between, so a keypad key
  swallowed while Win is held would pop the Start menu open over a game; and Win's own keypad shortcuts (Magnifier on
  Win and + or -) keep working. *Cost if wrong:* holding Win stops the keypad from working.
- **K3. No keystroke of MiniDJ's own.** After an Alt press in which MiniDJ took a keypad key, Windows may treat the Alt
  release as a lone Alt press, and a desktop program's menu bar may take the focus (games are unaffected). MiniDJ does
  not send a "mask" keystroke to prevent it: injected keys can upset some games' anti-cheat. *Cost if wrong:* now and
  then a menu bar takes the focus after Alt and a keypad key in a desktop program; Alt or Esc leaves it.
- **K4. The key does what it always does.** The modifiers held are still reported with the key, but they no longer
  change what it does: its own action, or its layer's action under `*` or Enter. Macro keys (Ctrl+Home, F13 to F24)
  keep needing exactly their own modifiers, and the Ctrl alias that works with Num Lock on (macro keys on) keeps needing
  exactly Ctrl.
- **K5. Two keys at once each act on their own.** Two or more keypad keys held at once each do their own thing: two
  controls move together (for example treble up held while bass down is held), and a tap of one key while another is
  held acts as a tap. `*` and Enter stay layer keys: held, they change what the next key does. Both directions of one
  control held at once: the later press wins until it is released, as now.

## Build

1. **Helper** (`native/helper/src/decider.rs`): an armed keypad entry (Num Lock off) matches whatever Ctrl, Shift and
   Alt are held, but not Win; a layer takes keypad keys only without Win. The reported line keeps the real modifiers.
   Tests: each modifier and a mix, Win passing (also under a layer), Num Lock on unchanged, two keypad keys down together
   both swallowed and both reported, releases paired with their presses, either key's repeat swallowed and not reported.
   The existing test that expected Shift and Ctrl to pass changes with K1.
2. **App**: the press tracker counts Ctrl, Shift and Alt in any mix as the key alone, Win not; macro keys keep exact
   modifiers. The focused-window key source follows the same rule as the hook. Tests: the tracker with each modifier,
   and two keys at once (down, down, up, up, and the other orders); the key service with Num Lock off.
3. **Engine**: a unit test that two different controls held together both move at the hold rate (for example treble up
   and bass down for one second).
4. **Linux app test** (the fake helper): Shift held with keypad 9 raises the treble; keypad 9 and 3 held together for
   about two seconds raise treble and bass together.
5. **Runner proof P23**, through the real hook: with keypad 8 and 9 in the table, Shift held with keypad 9 is reported
   with Shift's mark and swallowed; Ctrl+Alt with keypad 9 likewise; Win with keypad 9 reaches the witness; keypad 8
   down, 9 down, 8 up, 9 up are all four reported and none reaches the witness. (The recording plan's letter-chord proof
   then takes the next free number, P24.)
6. **The installed app on the runner** (`windows-e2e.spec.ts`): with Notepad in front, Shift held with keypad 9 raises
   the treble and Notepad receives no keypad key; keypad 9 and 3 held together raise treble and bass.
7. **README** (the keys section) and **the preview checklist**, in plain words.

Not changed: Num Lock on still gives the keypad back for typing; the keypad switch; the layers' own keys.
