# Hidden dev/testing panel (stage 4)

A passphrase-protected panel for tweaking weather, lightning, sky/day, look and
track jumps without waiting for them to occur. It is closed by default and adds
no button, label or icon to normal play. It only drives the code that already
exists (`PolyTrackLightLook`, `PolyTrackRealism`); physics, timers, scores,
ghosts and multiplayer state are not touched.

## Open the prompt (in the garage)

- Touch or mouse: tap the **"Day N"** number 7 times quickly (all 7 within
  about 2.5 s).
- Desktop: press **Shift+D, Shift+E, Shift+V** quickly while the garage is up.

A small passphrase field appears at the top right. Type the passphrase and
press Enter or OK. A wrong passphrase shows "no", closes the field and waits
1 s before the next try (growing after five failures). Once unlocked, the same
gesture opens the panel directly on that device.

Files: `devgate.js` (salt, hash, iteration count and the gate),
`devpanel.js` (gesture, prompt, panel).

## Set the passphrase

```
node scripts/set-devpass.js <passphrase>
```

This writes a new random salt and a PBKDF2-SHA256 hash (210000 rounds) into
`devgate.js`; the passphrase itself is never stored. It is a one-file commit.
The shipped placeholder salt and hash are random and belong to no passphrase,
so the gate stays locked until the real passphrase is set.

To lock a device again, press **Lock** in the panel. The unlock lives in
`localStorage` under `polymania_dev` only; no gameplay key is written.

Honest note: the code is public. This hides the panel from normal play; it is
not true security.

## What the panel can do (while unlocked, on top of the garage or a track)

- **Weather**: force auto / clear / rain / storm / snow / blizzard / dust / off,
  seconds into the state, and sliders for wet, puddle, snow, ice, dust, rain
  particles and snow particles (live numbers from `stats()`).
- **Lightning**: "Strike now" (same flash path and decay as a scheduled
  strike) and a readout of flash, shown flash, afterglow and decay times.
- **Sky and day**: dawn / noon / afternoon / dusk / night, +/-30 s, +/-2 min,
  Auto clock, all on the existing held-clock preview (the Day save is not
  written). "Jump to Day N" writes the Day save (`polyrace_dayclock`), the same
  number normal play saves.
- **Look**: Realism level (off/low/medium/high/ultra through the existing
  Realism setting), theme preview (auto/summer/winter/desert), fallback ladder
  override (auto or step 1-10 with the existing step names), and a live
  `PolyTrackLightLook.stats()` readout (ladder step, lit lamps, in-shader
  lights, draw calls, weather values).
- **Track**: jump to a track through the game's own track select, or open the
  editor. The panel closes during a jump; use the gesture again to bring it
  back.

All settings reset on page reload (the day save changes only with the explicit
"Jump to Day N" button). `?weather=` and the other URL flags keep working.

To change it later, run `node scripts/set-devpass.js <passphrase>` again and push the new `devgate.js` (bump the script tag version in `index.html`).
